"""Fail if Portuguese slips into the repo (docs, comments, strings).

    python scripts/check_english.py [paths...]   # default: every file git tracks

Flags accented letters and common Portuguese words. Allowed: pt-BR translation files, and lines
holding the marker `lang-ok` (e.g. test data that must be in Portuguese).
"""

import re
import subprocess
import sys
from pathlib import Path

SKIP = re.compile(r"(^|/)(LICENSE|package-lock\.json|check_english\.py)$|\.(png|jpe?g|gif|ico|wgt|svg)$|(^|/)i18n/pt-BR\.|pt-BR\.(json|ts|js)$")
ACCENT = re.compile(r"[áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÇ]")
WORDS = re.compile(
    r"\b(não|nao|também|tambem|então|entao|porque|quando|isso|esse|essa|este|esta|pelo|pela|para|uma|você|voce|"
    r"aqui|onde|depois|antes|cada|mesmo|fazer|feito|feita|tela|botão|codigo|código|falta|ainda|agora|só|sem|mais|"
    r"que|ou|ele|ela|eles|seu|sua|nos|nas|dos|das|pelos|pelas|ao|aos|à|às|também|até|já|está|estão|são|foi|"
    r"tem|têm|ser|vai|como|muito|pouco|novo|nova|sobre|entre|desde|lista|teste|testes|abrir|ligar|usuário|"
    r"em|da|nada|tudo|onda|ondas|pode|deve|fica|ficam|quem|assim|outro|outra|nenhum|nenhuma|mesma|sozinho|sozinha|"
    r"segredos|arquivo|arquivos|pasta|dele|dela|aqueles|isto|pronto|certo|errado|"
    r"meu|minha|perfil|aba|vale|conectado|conectada|linkada|linkado|desfazer|salvar|criar|apagar|erro|aviso|avisos|"
    r"digite|voltar|tentar|achei|consegui|simulada|simulado|fictício|fictícia|mostra|mostrar|precisa|usar|depois|fora|faixa|campo|desconhecido|desconhecida|enviado|carregando)\b",
    re.IGNORECASE,
)


def main(argv):
    files = argv or subprocess.run(["git", "ls-files"], capture_output=True, text=True, check=True).stdout.split()
    bad = 0
    for name in files:
        if SKIP.search(name.replace("\\", "/")):
            continue
        try:
            lines = Path(name).read_text(encoding="utf-8").splitlines()
        except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
            continue
        for n, line in enumerate(lines, 1):
            if "lang-ok" in line:
                continue
            m = ACCENT.search(line) or WORDS.search(line)
            if m:
                bad += 1
                print(f"{name}:{n}: {m.group(0)!r}: {line.strip()[:120]}")
    if bad:
        print(f"\n{bad} line(s) look Portuguese. Translate them, or mark intended ones with `lang-ok`.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
