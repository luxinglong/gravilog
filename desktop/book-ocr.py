"""Recognize a single book image on Apple Silicon, using installed local weights."""
import io
import json
import re
import sys

from PIL import Image
from mlx_vlm import generate, load
from mlx_vlm.prompt_utils import apply_chat_template

image = Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB")
model, processor = load(sys.argv[1])
prompt = apply_chat_template(processor, model.config, "OCR:", num_images=1)
text = generate(model, processor, prompt, image=[image], temperature=0,
                max_tokens=1024, verbose=False).text.strip()
lines = [line.strip(" #*") for line in text.splitlines() if line.strip(" #*")]


def field(pattern):
    match = re.search(pattern, text, flags=re.I | re.M)
    return match.group(1).strip() if match else ""


isbn = field(r"(?:ISBN(?:-1[03])?\s*[:：]?\s*)((?:[\dXx][ -]*){9,12}[\dXx])")
isbn = re.sub(r"[ -]", "", isbn).upper()
if len(isbn) == 13 and isbn.isdigit():
    valid = sum(int(n) * (3 if i % 2 else 1) for i, n in enumerate(isbn)) % 10 == 0
elif len(isbn) == 10 and isbn[:9].isdigit():
    valid = sum((10-i) * (10 if n == 'X' else int(n)) for i, n in enumerate(isbn)) % 11 == 0
else:
    valid = False
author = field(r"(?:作者|著者|Author)\s*[:：]\s*([^\n]+)") or field(r"^(.{2,35}?)\s+[著编]\s*$")
title = field(r"(?:书名|書名|Title)\s*[:：]\s*([^\n]+)") or next((line for line in lines if not re.search(r"ISBN|出版社|版权|著作权", line, re.I)), "")
edition = " · ".join(filter(None, [field(r"([^\n：:]{2,24}出版社)"), field(r"(第\s*[〇一二三四五六七八九十\d]+\s*版)")]))
print(json.dumps(dict(engine="PaddleOCR-VL 1.8", text=text, title=title, author=author,
                      edition=edition, isbn=isbn if valid else ""), ensure_ascii=False))
