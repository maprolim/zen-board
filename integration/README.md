# integration

Testes e ferramentas da integração do HA. O código fica em
[`custom_components/zenboard/`](../custom_components/zenboard/), na raiz do repositório, que é onde o
HACS e o hassfest a procuram. Protocolo do link: [docs/protocolo-link.md](../docs/protocolo-link.md).

## Testar

```sh
python -m pytest integration/tests          # test_logic.py roda sem HA; test_init.py é pulado
```

O teste com o HA (`test_init.py`) precisa do `pytest-homeassistant-custom-component` (Python 3.14,
`integration/requirements-test.txt`) e roda no CI, que também passa o hassfest e a validação do HACS.

## Instalar

HACS (repositório personalizado, categoria Integração) ou copiar `custom_components/zenboard/` para a
pasta `config/custom_components/` do HA e reiniciar. Sem Samba/SSH: ver o fim de `docs/protocolo-link.md`.

`tools/tv_sim.py`: uma TV de mentira para testar o link sem a TV (`pip install websockets`).
