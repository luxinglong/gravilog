#!/bin/sh
set -eu
runtime="$HOME/Library/Application Support/Gravilog OCR"
mkdir -p "$runtime"
"${PYTHON:-python3}" -m venv "$runtime/venv"
"$runtime/venv/bin/pip" install mlx-vlm==0.8.4 opencv-python==5.1.0.95 scipy==1.17.1
"$runtime/venv/bin/hf" download mlx-community/PaddleOCR-VL-1.8-6bit --revision 1dd76e1d0dcf768898c3b7fc362ffe949bd7c8d2 --local-dir "$runtime/model"
"$runtime/venv/bin/hf" download mlx-community/Qwen3.5-2B-4bit --revision 674aaa7240b91e8012fcad5d791b7dfe5ba90207 --local-dir "$runtime/Qwen3.5-2B-4bit"
