# Spike TV (Zen Board TV): relatório

Data: 2026-12-13. TV: Samsung QN55Q80R (2019), sempre acessada pela rede. Código descartável em `spikes/tv/`.
Estado: **concluído**. Os dois caminhos de instalação funcionaram com o mesmo certificado. O vídeo funciona por MJPEG; AVPlay só com HLS-TS (ver Vídeo).

## Passo a passo que funcionou (caminho 1: Tizen Studio, só pela linha de comando)

1. Baixar `web-cli_Tizen_Studio_6.1_windows-64.exe` de `download.tizen.org/sdk/Installer/tizen-studio_6.1/` (295 MB, assinado pela Samsung).
   Instalar com `--accept-license C:\tizen-studio`. **Pede elevação (UAC).**
2. Pacotes: `package-manager-cli.exe install --accept-license --no-java-check Certificate-Manager,cert-add-on,TV-SAMSUNG-Public-WebAppDevelopment,TV-SAMSUNG-Extension-Tools`.
   - Também pede elevação. **Pare o `sdb` antes** (`sdb kill-server`), porque ele trava arquivos e a atualização falha com "Cannot install updates".
   - A extensão de TV traz junto a `WebIDE` (Eclipse). Ela fica instalada, mas não precisa ser aberta.
3. Modo desenvolvedor na TV: Apps → 1 2 3 4 5 → Host PC IP = IP do PC → reiniciar tirando da tomada.
   - A TV já estava com o modo ligado, apontando para `.23`.
   - Os números pelo teclado da tela e pelo `remote.send_command` do HA **não abriram** o menu. O usuário trocou o IP por conta própria.
   - Para conferir sem ir à TV: `https://<tv>:8002/api/v2/` mostra `developerMode` e `developerIP`.
4. `sdb connect 192.168.68.60` → `sdb shell 0 getduid` → DUID `KLCKEBBVMI4HY`.
   Esse é o formato que o certificado pede. O `uuid:…` que o HA mostra é outro formato.
5. Certificate Manager: **não abria** com o JDK 8 que vem junto, porque o `eclipse.ini` traz `--add-modules=ALL-SYSTEM`, que o Java 8 não aceita. Tirei a linha (o original está em `eclipse.ini.orig`).
   Também funciona abrir direto: `jdk\bin\javaw -jar plugins/org.eclipse.equinox.launcher_*.jar` (pasta `tools\certificate-manager`).
   O usuário criou o perfil Samsung/TV `zenboard`, com login na conta Samsung pelo navegador. Ocupa ~300 MB de RAM.
6. `node build.mjs` → `tizen package -t wgt -s zenboard -- <app>` (18 s) → `tizen install -n HATSpike.wgt -t QN55Q80RAGXZD` (32 s) → `tizen run -p HATspike01.HATSpike`.
7. DevTools remoto: `sdb shell 0 debug HATspike01.HATSpike` → porta → `sdb forward tcp:P tcp:P` → `node cdp.mjs P`.

## Certificado

- Autor e distribuidor valem **1 ano** (emitidos em 13/12/2026, válidos até 13/12/2027).
- O distribuidor tem SAN `URN:tizen:deviceid=KLCKEBBVMI4HY`, ou seja, **só esta TV**. TV nova = novo distribuidor.
- O distribuidor leva o e-mail da conta Samsung.
- Arquivos em `%USERPROFILE%\SamsungCertificate\zenboard\` (`author.p12`, `distributor.p12`, `device-profile.xml`). Senhas no `profiles.xml` do `tizen-studio-data`.
- Exige login Samsung humano uma vez. Depois disso, empacotar e instalar é 100% CLI.

## Perfil medido da TV

| Item | Valor |
|---|---|
| Resolução lógica | `innerWidth/Height` 1920×1080, `screen` 1920×1080, `devicePixelRatio` 1 (o painel é 3840×2160) |
| systeminfo DISPLAY | 1920×1080, 316 dpi |
| Tizen | 5.0 (build `TIZEN-5.0-TRUNK2019-MuseM-HOTFIX-RELEASE_20260727.2`) |
| Chromium | 63.0.3239 (V8 6.3). **O user agent não mostra `Chrome/`**: a versão só aparece em `/json/version` do DevTools |
| Memória | 2,0 GB no total, ~185 MB livres com o app aberto |
| Armazenamento | 4,4 GB, ~1 GB livre |
| CPU | armv7 |
| Rede | Wi-Fi (Ethernet desconectada) |
| AVPlay | versão 4.1 |
| MSE | H.264 sim, HEVC sim, VP9 sim, AV1 não |
| `webapis.productinfo` | **todas as chamadas falham** com `NotSupportedError … pepper plugin`. Use `tizen.systeminfo` (BUILD dá o modelo) |

## Teclas (`tvinputdevice`)

- `getSupportedKeys` traz 46 teclas.
- `registerKey` deu ok em todas as que pedimos: 0 a 9, as quatro coloridas, todas as de mídia, Canal ±, Info, Guide, Caption, Tools, Search, Exit.
- Recebidas com o controle de verdade: Red 403, Green 404, Yellow 405, Blue 406, MediaPlayPause 10252, setas 37 a 40, Enter 13, Back 10009.
- **Teclas mandadas pelo HA (`remote.sala`, samsungtv) não chegaram ao app.**

## WebSocket com o HA

- Funcionou com `home-assistant-js-websocket` e token de longa duração, por HTTP na LAN.
- Conexão em 42 a 76 ms, ping de 147 ms, 2303 entidades em `subscribeEntities`, HA 2026.12.2.

## Vídeo

| Caminho | Resultado |
|---|---|
| AVPlay + HLS do HA (`camera/stream`: LL-HLS fMP4, H.264 High 2560×1920 a 20 fps + AAC) | **Falha**: `PLAYER_ERROR_NOT_SUPPORTED_FILE` |
| AVPlay + HLS fMP4 de referência (Apple) | **Falha** igual: o AVPlay do Tizen 5 não aceita HLS fMP4 |
| AVPlay + HLS com segmentos TS (Apple bipbop) | **Toca** em 2,4 s |
| hls.js 1.7.5 + `<video>` (MSE) com o HLS do HA | **Não toca**: lê o manifesto e não baixa segmentos. Sem o modo de baixa latência, o HA responde 400 a `_HLS_msn` |
| MJPEG do HA (`/api/camera_proxy_stream/<câmera>?token=<access_token da entidade>`) em `<img>` | **Funciona**: primeiro quadro em 45 ms (Interfone 640×480, Jardim de Verão 896×512). O usuário viu a imagem se mexer, mas com **poucos quadros por segundo** (taxa de detecção do Frigate) |

- Sem abrir porta nenhuma no HA, o vídeo possível hoje é o MJPEG: lento, mas funciona.
- Para vídeo fluido: AVPlay tocando o RTSP do go2rtc (porta 8554 do add-on Frigate) ou o HLS-TS dele. **Não testado**: o usuário pôs isso no nice-to-have do plano-base.
- As portas do Frigate/go2rtc (1984, 8554, 5000, 8971) não estão expostas no host do HA.

## Print pelo DevTools

- `Runtime.evaluate` funciona: dá para ler o DOM, os logs e o relatório sem ninguém olhar a TV.
- **Print não funciona**: `Page.captureScreenshot` não responde e `Page.startScreencast` não manda quadros.
- Testes visuais ainda dependem do usuário.

## Outros achados

- O esbuild com `target chrome63` converte a sintaxe, mas **não adiciona APIs que faltam** (ex.: `Object.fromEntries`). Rode `tsc --lib es2017,dom` para pegar isso.
- A TV entra em standby e o HA não a acorda (`media_player.turn_on`), porque ela está no Wi-Fi. É um risco para a campainha.
- Disco (medido):
  - `C:\tizen-studio`: **3,5 GB**, 31 mil arquivos, por causa da IDE e dos perfis que vêm como dependência.
  - Instalador: 295 MB (pode apagar).
  - Clone do Samstream: 62 MB.
  - `node_modules` do spike: 76 MB.
  - `tizen-studio-data`: 4 KB.
- Para desinstalar:
  1. Rodar `C:\tizen-studio\package-manager\uninstaller.exe` (pede UAC).
  2. Apagar `C:\tizen-studio-data` e `%USERPROFILE%\Downloads\tizen-installer`.
  3. Guardar antes uma cópia de `%USERPROFILE%\SamsungCertificate\zenboard`: ela vale até 13/12/2027 e serve ao caminho Samstream.

## Caminho 2: Samstream (Python, sem Tizen Studio)

- Script `spikes/tv/samstream_path.py`. Ele carrega só os módulos `sdb`, `signing`, `apps`, `const` e `exceptions` do clone (`%USERPROFILE%\Downloads\samstream-src`, commit `f151b42`).
- O pacote inteiro exige Python ≥ 3.14 (usa `except A, B:`), mas esses módulos rodam no 3.12 só com a dependência `cryptography`.
- **O mesmo certificado serve.** `SigningIdentity.from_p12` abriu o `author.p12` e o `distributor.p12` do Tizen Studio. As senhas foram digitadas pelo usuário num terminal (`getpass`).
- Resultado: conexão em 0,19 s, `getduid` = `KLCKEBBVMI4HY`, assinatura em 0,14 s, instalação por `vd_appinstall` em **2,4 a 3,1 s**.
- Tizen 5.0 não precisou de `device-profile.xml`.
- O `sdbd` da TV aceita **uma conexão por vez**: com o servidor `sdb` do Tizen ligado, o cliente Python é recusado. Pare o servidor (`sdb kill-server`) antes.
- O cliente usa uma chave RSA própria (`.sdbkey.pem`, fora do git). A TV aceitou sem pedir nada.
- Não testado: emitir o certificado pelo fluxo do Samstream (`samsung_cert.py`: login no navegador + CA da Samsung). Aqui o certificado veio do Certificate Manager.

## Comparação dos dois caminhos

| | Tizen Studio (CLI) | Samstream (Python) |
|---|---|---|
| Instalar a ferramenta | 295 MB de instalador + pacotes, Java 8, duas vezes UAC, IDE vem junto | Clone + `cryptography` |
| Login Samsung | Certificate Manager (janela Eclipse, ~300 MB RAM, precisou de correção no `eclipse.ini`) | Navegador + callback em `localhost:4794` (não testado aqui) |
| Certificado | Gera os `.p12` | Usa os mesmos `.p12` (testado) ou emite os seus |
| Empacotar e assinar | `tizen package`: 18 s | `sign_wgt`: 0,14 s |
| Instalar | `tizen install`: 32 s | `vd_appinstall` por sdb: 2,4 a 3,1 s |
| Depurar (DevTools) | `sdb shell 0 debug` + `sdb forward` | Não implementado no cliente (o `sdb` do Tizen continua útil para isso) |
| Serve para o add-on | Pesado (Java, centenas de MB) | **Sim**: leve, sem GUI, roda no host do HA |

Conclusão: para o add-on, o caminho Samstream. No desenvolvimento, Tizen Studio só para o certificado e para o DevTools.

## Pendências deste spike

1. Vídeo fluido: RTSP ou HLS-TS do go2rtc no AVPlay (nice-to-have no plano-base).
2. Emitir o certificado pelo fluxo do Samstream, sem Certificate Manager.
3. Por que as teclas mandadas pelo HA (`remote.send_command`) não chegam ao app.
4. O token do HA está embutido no `.wgt` instalado (só para o spike). Apague o token no HA depois.
