"""Read every visible spine in a single original-resolution shelf photograph."""
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageOps
from mlx_vlm import generate, load
from mlx_vlm.prompt_utils import apply_chat_template

image = ImageOps.exif_transpose(Image.open(sys.stdin.buffer)).convert('RGB')
model, processor = load(str(Path(sys.argv[1]).parent / 'Qwen3.5-2B-4bit'))
items = []
seen = set()
for area in ('上半部','下半部','全部区域'):
    instruction = f'请识别照片{area}所有清楚可见的书。按顺序输出不重复的书名清单，每行格式为“1. 书名”。只写书名（含卷号），不要作者、出版社或说明。读完就停止。'
    if area == '全部区域':
        instruction += '前两遍已记录以下书名，请只补充漏读的书，优先检查两侧、细窄与遮挡书脊：' + '；'.join(item['title'] for item in items)
    prompt = apply_chat_template(processor, model.config, instruction, num_images=1, enable_thinking=False)
    response = generate(model, processor, prompt, image=[image], max_tokens=1600, temperature=0,
                        repetition_penalty=1.12, verbose=False)
    for line in response.text.splitlines():
        match = re.match(r'^\s*(?:[-*]|\d+[、.．):：])\s*(.+)',line)
        if not match:
            continue
        title = match[1].strip().strip('《》').strip()
        if not title or len(title)>100 or title in seen:
            continue
        seen.add(title)
        items.append(dict(title=title, text=title, supported=True))
print(json.dumps(items, ensure_ascii=False))
