#!/bin/bash
# pdf-to-epub の実行環境を作る（YomiToku の venv と epubcheck）。何度実行してもよい。
set -euo pipefail
VENV="$HOME/.local/share/pdf-to-epub/venv"
if [ ! -x "$VENV/bin/python" ]; then
  mkdir -p "$(dirname "$VENV")"
  uv venv -p 3.12 "$VENV"
fi
VIRTUAL_ENV="$VENV" uv pip install -q yomitoku pillow
command -v pdfimages >/dev/null || echo "poppler が無い: brew install poppler" >&2
command -v epubcheck >/dev/null || echo "epubcheck が無い: brew install epubcheck" >&2
echo "ok: $VENV"
