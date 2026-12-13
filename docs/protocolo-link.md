# Protocolo de link: TV ↔ integração Zen Board

Sessão F da onda 2. Código: `integration/custom_components/zenboard/` (`logic.py` tem as regras, `__init__.py` as rotas).
Simulador da TV: `integration/tools/tv_sim.py`.

## Ideia

A TV não tem conta nem senha. Ela pede um código ao HA, mostra o código na tela, e o usuário digita esse código
na aba Zen Board, no PC. Aí a integração cria uma credencial só daquela TV e entrega para ela.

## Como a TV acha o HA

A TV precisa saber o endereço do HA (ex.: `http://192.168.68.250:8123`) antes de tudo.
No MVP ele vem na configuração do app (instalado à mão). Na v1 o add-on instalador grava o endereço no `.wgt` ao instalar.
A TV não descobre o HA sozinha (o app web não faz mDNS).

## Passo a passo

```
TV                                        HA (integração)                     Usuário no PC (aba Zen Board)
 | POST /api/zenboard/pair  (sem auth)  ->|
 |   {device_id, name, profile}           | guarda pendente (10 min)
 |<- {pair_id, secret, code, expires_in,  |
 |    poll_interval}                      |
 | mostra "ABC-DEF"                       |
 | POST /api/zenboard/pair/status ------->|   (a cada 2 s)
 |<- {status: "pending"}                  |
 |                                        |<-- WS zenboard/link {code, name?} ---| digita o código
 |                                        | cria usuário + token da TV           |
 |                                        |--- resultado: TV linkada ----------->|
 | POST /api/zenboard/pair/status ------->|
 |<- {status: "linked", tv_id,            | entrega uma vez e esquece
 |    access_token}                       |
 | WS /api/websocket com o token          |
 | zenboard/profile -> perfil + dashboard |
```

### 1. `POST /api/zenboard/pair` (sem autenticação)

Corpo (JSON; a TV deve mandar `Content-Type: text/plain` para o pedido não precisar de *preflight* CORS):

```json
{
  "device_id": "DUID ou outro id estável da TV",
  "name": "Sala",
  "profile": {
    "model": "QN55Q80R", "tizen": "5.0", "firmware": "...", "chromium": 63,
    "resolution": [1920, 1080], "memory_mb": 2560,
    "zoom": 1.0, "safe_area": 0.05, "max_live_video": 1,
    "cards": ["heading", "tile", "..."], "codecs": ["h264", "hevc"]
  }
}
```

Todos os campos do perfil são opcionais. O HA guarda só os conhecidos, com limites (texto até 64 caracteres,
resolução entre 320×240 e 7680×4320, zoom 0,5 a 4, borda 0 a 20%, listas curtas). O que falta vem do padrão
(`logic.DEFAULTS`: 1920×1080, zoom 1, borda 5%, 1 vídeo ao vivo, os cards do MVP).

Resposta `200`:

```json
{"pair_id": "...", "secret": "...", "code": "K7MP3Q", "expires_in": 600, "poll_interval": 2}
```

A TV mostra o código como `K7M-P3Q`. O alfabeto não tem `0 O 1 I L` (lido de longe).
`400` se o corpo for inválido; `429` se houver pendentes demais.

### 2. `POST /api/zenboard/pair/status` (sem autenticação)

Corpo: `{"pair_id": "...", "secret": "..."}`. Respostas:

| `status` | Significa | A TV faz |
|---|---|---|
| `pending` | ninguém digitou ainda (`expires_in` = segundos restantes) | continua perguntando |
| `linked` | traz `tv_id` e `access_token` | guarda o token, para de perguntar, conecta |
| `expired` | código venceu, `secret` errado, ou o token já foi entregue | pede um código novo (passo 1) |

### 3. Na aba: WS `zenboard/link` (só admin)

`{"type": "zenboard/link", "code": "k7m-p3q", "name": "Sala"}`. Maiúsculas, espaço e hífen tanto faz.
Erros: `bad_code` (errado ou vencido), `locked` (muitos errados seguidos).

### 4. A TV usa o token

WebSocket normal do HA (`/api/websocket`, `{"type": "auth", "access_token": ...}`), como no spike da TV.
Depois, `{"type": "zenboard/profile"}` sem `tv` devolve o perfil efetivo da própria TV e o `dashboard` dela
(`url_path`, ou `null` se ainda não foi criado). Com o `url_path`, a TV lê `lovelace/config` e desenha.

## A credencial

- **Um usuário do HA por TV**, chamado `Zen Board · <nome>`: grupo "Usuários" (não admin), **só rede local**
  (`local_only`), sem senha (não aparece na tela de login).
- **Token de longa duração** (10 anos) desse usuário. Foi o que funcionou no spike da TV, e evita a TV chamar
  `/auth/token` (que tem CORS fechado no HA). O prazo longo não é a proteção: a proteção é desfazer o link.
- **Desfazer o link** (botão na aba, WS `zenboard/unlink`) apaga o usuário. O HA invalida o token e fecha a conexão
  WebSocket aberta da TV na hora (o simulador mostra isso).
- **Linkar de novo a mesma TV** (mesmo `device_id`, ex.: app reinstalado) troca o usuário e o token e mantém o
  nome, o dashboard e o que o usuário sobrescreveu.
- **Remover a integração** desfaz o link de todas as TVs (apaga os usuários) e apaga o armazenamento.

## Segurança

| Risco | Defesa |
|---|---|
| Adivinhar o código | Só se digita o código na aba, que exige admin logado. 31⁶ ≈ 887 milhões de códigos. Depois de 5 códigos errados seguidos, o link trava por 1 minuto |
| Código antigo usado depois | Vence em 10 minutos. Depois de digitado não vale mais; a TV tem 2 minutos para buscar o token |
| Outro aparelho pegar o token da TV | O token só sai para quem tem `pair_id` + `secret` (aleatórios, 128 e 256 bits), que só a TV recebeu. Sai uma vez só. Comparação em tempo constante |
| Encher o HA de pedidos | No máximo 3 pendentes por IP (o mais velho cai: uma TV que reinicia não fica presa) e 20 no total (`429`). Tudo em memória, some com o reinício do HA |
| TV mandar perfil malicioso | Só campos conhecidos, com tipo e limite. O painel escapa o nome e os textos da TV antes de mostrar |
| Token vazar | Usuário sem admin, só rede local; desfazer o link revoga |
| Endpoint sem autenticação na internet (Nabu Casa) | Ele só cria pendentes; sem o admin digitar o código, nada acontece. Ver "Fica para depois" |

O token viaja por HTTP na LAN, como todo o HA sem TLS. Quem usa HTTPS local tem HTTPS aqui também.

## Perfil e sobrescritas

- Guardado no `Store` do HA (`.storage/zenboard.tvs`, entra no backup): `name`, `device_id`, `user_id`, `profile`
  (o que a TV disse), `overrides` (o que o usuário mudou), `dashboard`, `linked_at`.
- Perfil efetivo = padrão < o que a TV disse < o que o usuário pôs na aba (`logic.effective_profile`).
- Sobrescritas na aba: **proporção** (`16:9`, `16:10`, `21:9`, `4:3`; mantém a largura e recalcula a altura),
  **zoom** e **borda segura**. Campo vazio volta ao valor da TV.
- A view de TV (`custom:zenboard-tv-view`) pede `zenboard/profile` com o `tv` da view e desenha a moldura com o
  perfil efetivo. Se a view tiver `zenboard.zoom`/`safe_area` no próprio YAML, esses ganham (veio do spike).

## Dashboard por TV

Botão "Criar dashboard" na aba: cria `zenboard-<id>` (ex.: `zenboard-sala`) pelo WebSocket público do HA
(`lovelace/dashboards/create` + `lovelace/config/save`), sem `require_admin` (o usuário da TV não é admin),
com uma view `custom:zenboard-tv-view` e um título. Se já existir um com esse nome, a aba pergunta se é para usar
ele sem mexer. Ao desfazer o link, a aba pergunta se apaga o dashboard também.

## Testado no HA de produção (2026-12-13, HA 2026.12.2)

Com o simulador (`python integration/tools/tv_sim.py http://<ha>:8123`) e a aba no navegador, como admin:

| Passo | Resultado |
|---|---|
| Perfil inválido no `/pair` (zoom 99) | `400`, com `Access-Control-Allow-Origin: *` |
| Código errado na aba | "Código errado ou expirado" |
| Código certo, digitado em minúsculas com hífen | TV linkada; a aba mostra modelo, Tizen, Chromium, resolução, memória |
| TV pega o token e conecta no WebSocket | `auth_ok`; `zenboard/profile` sem `tv` devolve o perfil dela |
| Código sem uso por 10 min | o simulador recebe `expired` |
| Zoom 1.25 e borda 8% na aba, depois "Criar dashboard" | `/zenboard-sala-teste` criado; a view de TV desenha a tela de 1536×864 com 8% de borda (perfil real, sem o fictício) |
| Linkar de novo a mesma TV | o HA fecha a conexão do token velho; a nova recebe o `dashboard` e as sobrescritas |
| Desfazer link (e apagar o dashboard) | o HA fecha a conexão da TV na hora; nenhum usuário "Zen Board", TV ou dashboard sobra |

Não testado: remover a integração (apaga os usuários das TVs) e um app de TV de verdade (CORS do Tizen).

## Como instalar no HA OS sem Samba/SSH

As ferramentas MCP do HA não gravam em `custom_components`. O que funcionou: a API do add-on **File editor**
(`core_configurator`) pelo ingress: `POST /api/newfolder` (`path`, `name`) e `POST /api/save` (`filename`, `text`,
formulário `x-www-form-urlencoded`; escapar `%`, `&` e `+`), conferindo com `GET /api/file?filename=...`.
Depois: reiniciar o HA uma vez (integração nova) e criar a entrada (Configurações → Integrações → Zen Board,
ou o config flow pelo MCP). Mudanças só em `www/` não pedem reinício (recarregar a página; a versão vai no `?v=`).

## Fica para depois

- Depois de linkar de novo uma TV que já tem dashboard, a aba ainda diz "crie o dashboard dela" (texto).
- Confirmar na aba o modelo/IP da TV antes de linkar (hoje o código basta).
- Limite de pedidos por IP no tempo (hoje é por pendentes) e bloquear o endpoint de fora da LAN.
- Renomear a TV na aba (o WS `zenboard/update` aceita `name`, falta o campo) e acompanhar o nome no usuário do HA.
- A view atualizar sozinha quando o perfil muda (hoje: recarregar a página).
- Mostrar na aba se a TV está conectada agora.
- Refresh token em vez de token longo, se o app da TV conseguir falar com `/auth/token`.
