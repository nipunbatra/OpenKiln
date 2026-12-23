"""Labelled grid of pictures.   python3 satellite/world/sheet.py layout.json sheet.jpg

layout: {"cell": 480, "columns": ["..."], "rows": [["row title", ["a.png", "b.png"]], ...], "boxes": true}
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def font(size):
    try:  # matplotlib is optional
        from matplotlib import font_manager
        return ImageFont.truetype(font_manager.findfont("DejaVu Sans"), size)
    except Exception:
        return ImageFont.load_default(size)


def main(spec, out):
    cell, gap, left, top = spec.get("cell", 480), 8, 150, 40
    rows, cols = spec["rows"], spec["columns"]
    sheet = Image.new("RGB", (left + len(cols) * (cell + gap), top + len(rows) * (cell + gap)), "white")
    d, f = ImageDraw.Draw(sheet), font(19)
    for j, t in enumerate(cols):
        d.text((left + j * (cell + gap) + cell / 2, top / 2), t, fill="#222", font=f, anchor="mm")
    for i, (title, files) in enumerate(rows):
        d.multiline_text((left - 12, top + i * (cell + gap) + cell / 2), title, fill="#222", font=font(17), anchor="rm", align="right", spacing=6)
        for j, name in enumerate(files):
            im = Image.open(name).convert("RGB")
            n = im.width
            im = im.resize((cell, cell), Image.NEAREST if n * 2 < cell else Image.LANCZOS)
            lab = Path(name).with_suffix(".txt")
            if spec.get("boxes") and lab.exists():
                q = ImageDraw.Draw(im)
                for line in filter(None, lab.read_text().splitlines()):
                    v = [float(x) * cell for x in line.split()[1:]]
                    q.polygon(v, outline="#00e5ff", width=2)
            sheet.paste(im, (left + j * (cell + gap), top + i * (cell + gap)))
    sheet.save(out, quality=90)


if __name__ == "__main__":
    main(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2])
