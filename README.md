# Zen Board

Home Assistant em TVs Samsung (Tizen). O usuário desenha o dashboard da TV no próprio Home Assistant, pelo PC, e a TV mostra e obedece.

- **Zen Board TV**: app web Tizen que roda na TV.
- **Zen Board HA**: integração (HACS) com uma aba no menu lateral, mais um add-on que instala o app na TV pela rede.

Status: MVP funcionando numa TV de verdade; caminho para a v1 em [docs/plano-base.md](docs/plano-base.md).

## Pastas

| Pasta | O que é |
|---|---|
| [`custom_components/zenboard/`](custom_components/zenboard/) | Integração do HA (HACS): aba, link por código, perfis e dashboards das TVs |
| [`integration/`](integration/) | Testes e ferramentas da integração |
| [`core/`](core/) | Desenhista de cards (TypeScript), usado pelo app da TV |
| [`tv/`](tv/) | App web Tizen |
| [`docs/`](docs/) | Plano, protocolo e relatórios |
| [`spikes/`](spikes/) | Testes de viabilidade (histórico) |

O CI (GitHub Actions) roda o `tsc`, os testes do núcleo, o build do `.wgt` sem assinatura, o pytest da
integração com o HA, o hassfest e a validação do HACS.

## Licença e aviso

Apache-2.0, ver [LICENSE](LICENSE). Projeto independente, sem afiliação com a Open Home Foundation, o Home Assistant ou a Samsung.
