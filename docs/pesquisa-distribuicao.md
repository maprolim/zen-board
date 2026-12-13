# Pesquisa de distribuição do HAT

Sessão C da onda 1. Pesquisa na web em 2026-12-13, sem código. Legenda: **[confirmado]** vem de página oficial ou do código-fonte lido; **[relato]** vem de fórum/usuário; **[incerto]** não achei fonte, é inferência.

## Resumo

- É **viável** assinar e instalar um `.wgt` a partir de um add-on Linux sem Tizen Studio. O projeto Samstream já faz isso (cliente `sdb` e assinatura em Python puro, certificado emitido pelo servidor da Samsung). O único passo humano é **um login Samsung no navegador**.
- A **loja Samsung** não serve para o Brasil como pessoa física comum: o vendedor público só publica nos EUA. Fica como nice-to-have, dependente de contrato com a Samsung.
- A **marca**: sem política de nomes clara publicada. "HA Tizen" é o nome de maior risco; "HAT" sozinho é mais seguro. Perguntar à Open Home Foundation.
- **Não existe** (que eu tenha achado) outro app web de dashboard do HA em TV Tizen. O Samstream é o vizinho mais próximo (câmera, notificação, controle remoto), e é a principal fonte de lições.

---

## 1. Certificado de desenvolvedor Samsung

**Validade.** A Samsung não declara o prazo na página de criação de certificados ([doc oficial](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html)). O Samstream documenta que o certificado "dura um ano" e avisa antes de expirar ([repo](https://github.com/Mrslimon/samstream), docs de setup) **[relato de projeto, não da Samsung]**. Um usuário de fórum também cita certificado com DUID e expiração a 1 ano ([fórum Samsung](https://forum.developer.samsung.com/t/smart-tv-certificaate-issue/22914?page=2)) **[relato]**. Conclusão de trabalho: **~1 ano [incerto, não oficial]**. O código do Samstream (`samsung_cert.py`) não fixa prazo, só lê `not_after` do certificado emitido.

**Dois certificados.** O de *autor* (identidade do desenvolvedor, a chave que deve ser a mesma em atualizações: "must be signed with the same author certificate as the original application") e o de *distribuidor* (lista os DUIDs das TVs autorizadas). TV Samsung exige o certificado Samsung, não o genérico do Tizen ([fórum](https://forum.developer.samsung.com/t/smart-tv-certificaate-issue/22914?page=2)) **[relato]**. Mas o guia do Jellyfin diz que um certificado Tizen comum funciona em alguns casos e o Samsung é o plano B ([jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen)); em TVs recentes, o TizenBrew exige o login Samsung a partir da Tizen 7 ([docs](https://github.com/reisxd/TizenBrew/blob/main/docs/README.md)). A TV do autor (Tizen 5) é antiga; **qual caminho vale nela só o spike TV diz**.

**Limite de DUIDs.** Não está na doc oficial lida. Relatos conflitam: "até 10 dispositivos por perfil" ([issue tizen-docs#1695](https://github.com/Samsung/tizen-docs/issues/1695)) e "máx. 50 DUIDs por arquivo de lista" (resposta atribuída à Samsung em fórum, vista só num resumo de busca). **[incerto]** Para o HAT: um lar tem poucas TVs; o limite só importa se um certificado for compartilhado por muitos usuários (não vai ser, ver item 2).

**O que acontece ao expirar / modo desenvolvedor desligar.** **Nenhuma fonte lida responde.** A pergunta existe na issue [tizen-docs#1695](https://github.com/Samsung/tizen-docs/issues/1695) sem resposta; o Samstream também não documenta. **[incerto]** O que se sabe:
- Mesmo sem certificado válido, o app instalado tem assinatura embutida; se o app *para de abrir* na expiração é o ponto a testar. Não afirmo nada.
- Reset de fábrica da TV apaga apps de desenvolvedor e o modo desenvolvedor **[inferência razoável]**; o plano já prevê reinstalar pelo add-on.
- Relatos do TizenBrew: instalação pelo gerenciador de dispositivos dura só 30 dias ("30-day install") enquanto a por CLI é permanente (resumo de busca; as docs lidas não explicam o porquê) **[incerto]**.

**Ação para o spike A:** registrar a data de emissão e de expiração do certificado real e, depois que expirar (ou adiantando o relógio da TV, se possível), observar se o app abre. Isso fecha a dúvida.

## 2. Assinar e instalar `.wgt` a partir de um add-on (Linux, sem GUI)

**Resposta: sim, com um único login Samsung humano.**

### Caminho A: CLI oficial do Tizen (`tizen`, `sdb`)
- Funciona em Linux sem GUI: `tizen package -t wgt -s <perfil> -- <pasta>`, `tizen security-profiles add` (importa um `.p12`), `tizen install -n app.wgt -t <TV>`, `sdb connect <ip>` ([docs Tizen CLI](https://docs.tizen.org/application/tizen-studio/common-tools/command-line-interface/), [gist de uso](https://gist.github.com/joselcvarela/0f3f2d27fdd2b61f0f2285f0b1f31eca)). O Jellyfin usa exatamente isso ([jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen)).
- **Criar** o certificado Samsung é fluxo de GUI (Certificate Manager) com login na conta Samsung ([doc](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html)). Não achei criação Samsung 100% por CLI. Mas uma vez criado, o `.p12` pode ser **importado** no perfil headless.
- Contras para add-on: o Tizen Studio/CLI é pesado (Java, vários centenas de MB), instalador próprio, e há relatos de erro de senha de autor em Docker ([fórum](https://forum.developer.samsung.com/t/solved-cant-package-tv-app-using-docker/22987)) **[relato]**.

### Caminho B: reimplementação própria (provada pelo Samstream)
O [Samstream](https://github.com/Mrslimon/samstream) (Apache-2.0) mostra que dá para evitar o Tizen Studio por completo. Lido no código (`lib/aiosamstream/src/aiosamstream/`, **[confirmado no código, não testado por mim]**; o README da lib diz "skeleton", mas os módulos têm lógica):
- **Login Samsung:** o add-on gera um código; o usuário roda no PC `npx samstream-signin <url-do-HA> <código>`, que abre `account.samsung.com` no navegador e recebe o callback em `http://localhost:4794/signin/callback` (a Samsung só aceita esse redirect), repassando o token ao HA. É por isso que precisa de um passo no PC.
- **Certificados:** com o token, o código chama o servidor de CA da Samsung (`svdca.samsungqbe.com`: `/apis/v3/authors`, `/apis/v1/distributors`, `/apis/v3/distributors`) com `developer_type=Individual`, nível `public`, e CSRs gerados localmente. O DUID da TV entra no certificado de distribuidor.
- **Assinatura:** `signing.py` reescreve o zip com `author-signature.xml` e `signature1.xml` (W3C widget signature, SHA-512, RSA). Sem `tizen` CLI.
- **Instalação:** `sdb.py` é um cliente `sdb` em Python (porta TCP 26101, enquadramento estilo ADB); obtém o DUID (`getduid`), envia o `.wgt` por `sync:` e instala com `vd_appinstall`.
- **Risco:** são endpoints **não documentados** da Samsung; podem mudar. Os valores (client id etc.) são do comportamento do Apps2Samsung/Tizen Studio.

### O que exige login Samsung e o que automatiza
| Passo | Login Samsung? | Automatizável no add-on? |
|---|---|---|
| Emitir certificado de autor/distribuidor | **Sim, uma vez** (navegador do usuário) | Só o relay/callback; o clique é humano |
| Guardar `.p12`/chaves | Não | Sim (armazenamento persistente do add-on, com exportar/importar) |
| Pegar DUID da TV | Não | Sim (`getduid` via sdb) |
| Assinar o `.wgt` | Não | Sim (CLI Tizen ou código próprio) |
| Instalar/atualizar na TV | Não | Sim (sdb, com modo desenvolvedor ligado) |
| TV nova | **Sim, novo certificado de distribuidor** (o Samstream manda "entrar de novo") | Parcial |

**Requisitos de rede e TV** (do Samstream, **[relato do projeto]**): modo desenvolvedor ligado; o IP do host do desenvolvedor na TV deve ser o do **host do add-on** (só um IP, e a TV precisa de reinício completo ao trocar); add-on com rede do host; relógio da TV certo (erro "Invalid format of certificate in signature" pode ser relógio em 1970 por bloqueio de DNS de hora); integração Samsung nativa do HA causa pop-ups "Permitir?". O Samstream reporta funcionar numa Q80 2019 e numa RU7020 (Tizen 5), "nem tudo foi testado".

**Recomendação do item:** para o MVP, Tizen Studio à mão (como no plano). Para o add-on v1, **copiar a abordagem do Samstream (caminho B)** ou, se não quisermos depender de endpoints não documentados, empacotar a CLI do Tizen e exigir que o usuário gere e importe o `.p12`. Antes de reaproveitar código, ler a licença (Apache-2.0, exige aviso) e o `tizen-sdb` (MIT) que ele cita.

## 3. Ferramentas comunitárias

| Ferramenta | Como funciona | Serve ao HAT? |
|---|---|---|
| **Jellyfin Tizen** ([repo](https://github.com/jellyfin/jellyfin-tizen)) | Não está na loja. Cada um compila, assina com certificado próprio e instala via `tizen install`/`sdb`. | É o modelo "manual". Serve de documentação de fallback (HA sem add-on). |
| **Samsung-Jellyfin-Installer** ([repo](https://github.com/skelzer/Samsung-Jellyfin-Installer)) | App desktop (Win/Linux/macOS), baseado no Apps2Samsung: detecta TV, trata certificado, instala. Não li a wiki; se pede conta Samsung é **[incerto]**. | Referência de UX. Roda no PC, não no HA. |
| **Jellyfin-for-Tizen-installer em Docker** ([Docker Hub](https://hub.docker.com/r/e7db/jellyfin-for-tizen-installer)) | `docker run --network=host ... TV_IP`. Como assina **[incerto, não documentado]**; imagem com ~4 anos, provavelmente pré-Tizen 7. | Prova de conceito de instalador em contêiner, mas desatualizado. |
| **TizenBrew** ([docs](https://github.com/reisxd/TizenBrew/blob/main/docs/README.md)) | App Tizen que roda "módulos" (sites/mods) dentro da TV. Instalado por instalador desktop ou CLI; Tizen 7+ pede login Samsung para criar certificado; TV 2024+ (Tizen 8+) pode exigir recompilar. | **Pouco.** Roda sites remotos, não resolve a distribuição do nosso `.wgt`. Pode ser alternativa de fallback para quem não quiser o add-on (abrir o HA como site num módulo), mas perde `tvinputdevice`/AVPlay completos **[incerto]**. |
| **AeroTizen** ([repo](https://github.com/helalaou/AeroTizen), MIT) | CLI desktop: `certs` (abre login Samsung no navegador), `install` (baixa, assina, instala; aceita `.wgt` local). Tizen 5+. | Mostra que o fluxo "login no navegador + assinar + sdb" é padrão na comunidade. Referência de manter os certificados para atualizar. |
| **Samstream** | Ver item 2 e 6. | **O melhor modelo para o add-on.** |

**Lição geral:** não existe caminho sem modo desenvolvedor + certificado Samsung. A diferença entre as ferramentas é só quanto elas escondem isso. O HAT deve esconder tudo atrás da aba/add-on, deixando ao usuário: ligar modo desenvolvedor com o IP do HA, e um login Samsung.

## 4. Loja Samsung (TV Seller Office)

Fontes: [tornar-se membro](https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html), [FAQ de membros](https://developer.samsung.com/tv-seller-office/faq/tv-seller-office-membership.html), [processo de publicação](https://developer.samsung.com/tv-seller-office/guides/applications/tv-app-publication-process.html), [FAQ certificação](https://developer.samsung.com/tv-seller-office/faq/certification-process.html), [classificação etária](https://developer.samsung.com/tv-seller-office/checklists-for-distribution/age-rating.html).

- **Pessoa física:** existe o tipo de conta "Individual", sem número de registro **[confirmado]**. O cadastro usa conta Samsung, e-mail, país. Nada exige CNPJ.
- **Brasil:** o vendedor novo é **Public Seller** e "só pode lançar nos Estados Unidos" ([guia](https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html)). Para outros países é preciso virar **Partner**, com **contrato offline** com a Samsung ([FAQ](https://developer.samsung.com/tv-seller-office/faq/tv-seller-office-membership.html)). O Brasil não é citado em lugar nenhum nessas páginas. **Logo, para um brasileiro pessoa física, a loja no Brasil depende de contrato com a Samsung [conclusão minha; não achei confirmação específica]**.
- **Custo:** nenhuma taxa citada nas páginas lidas **[não declarado, não é prova de gratuidade]**. Termos comerciais: falar com o Content Manager da Samsung.
- **Revisão:** envio do pacote (WGT), ficha do app, escolha de grupos de modelos de TV, teste da Samsung, notificação. **Prazo não declarado**; depende de testadores e rodadas de correção; dá para pedir expedição por ticket "1:1 Q&A".
- **Exigências relevantes ao HAT:**
  - O app deve acessar conteúdo de servidor **real**; não envie app que só acessa servidores de teste.
  - App com login precisa fornecer credenciais de teste; falta ou recurso não testável é **falha crítica**.
  - **Servidor local (LAN):** não tratado nas páginas **[incerto]**. Inferência: o revisor não alcança o HA do usuário. Seria preciso um HA de demonstração público para a Samsung testar. Risco real de reprovação.
  - Classificação etária: autoavaliação sujeita à aprovação. O certificado MJ/DEJUS citado se refere a **jogos**; para apps comuns a página não o menciona.
  - Atualizar app exige a mesma chave de autor.
- **Conclusão:** loja é caminho longo, burocrático e com chance de reprovação por causa do servidor local. Mantém-se como **nice-to-have**; abrir um ticket 1:1 só quando houver interesse.

## 5. Marca "Home Assistant"

Fontes: [Name and logo (contributors)](https://contributors.home-assistant.io/brand/name-and-logo/), [README do logo](https://github.com/home-assistant/assets/blob/master/logo/README.md), [pedido de marca nos EUA, Justia](https://trademarks.justia.com/794/32/home-79432098.html), [repo de brands](https://github.com/home-assistant/brands), [guia Works with HA](https://works-with.home-assistant.io/resources/wwha-compliance-guide/).

- **Titular:** a Open Home Foundation (OHF) é dona do nome e do logo; há pedido de registro de marca "HOME ASSISTANT" ([Justia](https://trademarks.justia.com/794/32/home-79432098.html)).
- **Logo:** é marca da OHF, "não disponível para uso comercial sem permissão escrita". Uso comercial = divulgar produto/serviço **à venda** (README do logo). O repo de brands diz que integrações customizadas **não** devem usar imagens com marca do HA, para não confundir o usuário.
- **Nome:** **não achei regra publicada** sobre usar "Home Assistant" no nome de projeto de terceiros **[incerto]**. A página `home-assistant.io/trademark-policy/` não existe (404). A licença Apache-2.0 do HA não concede uso de marcas.
- **Prática da comunidade [observação, não é política]:** há muitos projetos "para Home Assistant" gratuitos; a OHF reage a casos comerciais (há discussão sobre produto ESPHome numa campanha de financiamento coletivo, [fórum](https://community.home-assistant.io/t/esphome-studio-on-kickstarter-in-violation-of-open-home-foundation-trademark-rights/977029)).
- **"HA Tizen" / "HAT":**
  - "HA" sozinho não é a marca, mas "HA Tizen" é lido como "Home Assistant Tizen" e sugere projeto oficial. **Risco médio.**
  - "HAT" é neutro, mas as pessoas vão explicá-lo como "Home Assistant Tizen". O nome em si não menciona a marca.
  - Frases descritivas ("painel para Home Assistant em TVs Samsung") são o uso mais defensável. Evitar o logo da casa e evitar sugerir endosso.
- **Recomendação:** adotar um nome próprio distinto (ou só "HAT") com a descrição "para Home Assistant"; não usar o logo; incluir aviso "não afiliado à Open Home Foundation nem à Samsung"; e **perguntar por e-mail à OHF** (contato geral listado: `hello@openhomefoundation.org`, [GitHub da OHF](https://github.com/OpenHomeFoundation); contato específico de marca **não confirmado**) antes de lançar publicamente. Uso gratuito e open source reduz o risco; cobrar aumenta.
- **Samsung:** "Samsung", "Tizen" também são marcas. Evitar "Samsung" no nome do app; usar só descritivamente ("para TVs Samsung Tizen") **[boa prática, sem fonte lida]**.

## 6. Projetos existentes

Nenhum projeto que eu tenha achado entrega um **dashboard do HA como app web `.wgt` na TV**. Os mais próximos:

- **Samstream** ([repo](https://github.com/Mrslimon/samstream), Apache-2.0; [post na comunidade](https://community.home-assistant.io/t/i-made-a-samsung-tv-integration-that-knock-off-smartthing-and-control-it-fully-local-puts-your-cameras-and-alerts-on-the-screen-with-reverse-engineered-local-control/1036593)): integração HA (HACS/Marketplace) que instala um app Tizen na TV, mostra **câmeras**, mensagens em tela cheia, notificações, controle remoto. Exige HA 2026.5+. É o mesmo desenho do HAT (integração + instalação pela rede). Testado em 2023 QN800C e 2024 Frame (Tizen 9), relatos em 2019 (Tizen 5). Sem áudio nas câmeras durante Netflix/YouTube. **Não é um dashboard desenhável pelo usuário**, e a integração local pode brigar com o app SmartThings ("enquanto ligado, o SmartThings não controla essa TV").
- **ha-samsungtv-smart / integração oficial Samsung:** controlam a TV a partir do HA; não colocam painel na TV.
- **HAGearS3 / Tizen-HA:** HA em relógios Tizen; não TV.

**O que aprender com o Samstream:**
1. Fluxo de login Samsung por código + relay no PC é aceitável para o usuário final.
2. Guardar certificado e chaves persistidas, com exportar/importar; avisar antes de expirar.
3. Um certificado de distribuidor cobre só as TVs para as quais foi emitido; TV nova pede novo login.
4. Erros comuns a documentar de saída: modo desenvolvedor com o IP certo, reinício total da TV, relógio da TV, `118` na instalação.
5. Rede do host no add-on; a TV só deve poder chamar de volta o IP do HA.
6. Reaproveitar ou ao menos comparar com o `aiosamstream` antes de escrever o nosso instalador. Perguntar ao autor se há interesse em colaborar, em vez de duplicar (diferencial do HAT: dashboard desenhável, perfil de TV, cards).
7. Não li as pastas `ca/`, `tv.py`, `ocf/` e o CHANGELOG; e não testei nada **[lacuna]**.

---

## Recomendação (curta)

1. **MVP:** instalar à mão com Tizen Studio, certificado Samsung do autor. Anotar data de emissão e expiração do certificado e testar o que acontece ao expirar.
2. **v1 / add-on:** seguir o modelo Samstream: login Samsung uma vez no PC (relay), certificados guardados no add-on (com backup), assinatura e `sdb` dentro do add-on. Avaliar usar/contribuir com o `aiosamstream` (Apache-2.0) em vez de reescrever. Plano B: CLI oficial do Tizen com `.p12` importado pelo usuário.
3. **Fora do add-on (Core/Docker):** documentar o caminho manual (CLI do Tizen, como o Jellyfin). TizenBrew só como menção, não como alvo.
4. **Loja Samsung:** adiar. Como pessoa física, só publica nos EUA; Brasil exige contrato; app que fala com servidor local tem risco de reprovação. Reavaliar na onda 4.
5. **Nome:** não usar "Home Assistant" nem o logo no nome; "HAT" com a descrição "para Home Assistant" e aviso de não afiliação. Enviar e-mail à OHF antes de publicar o repositório.
6. **Riscos abertos a validar:** (a) o que acontece ao app quando o certificado expira; (b) limite de DUIDs; (c) se os endpoints da CA da Samsung usados pelo Samstream continuam estáveis e permitidos; (d) comportamento em Tizen 5 (TV do autor).
