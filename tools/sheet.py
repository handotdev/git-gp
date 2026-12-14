from PIL import Image, ImageDraw
from pathlib import Path
import sys

root = Path(sys.argv[1])
w = int(sys.argv[2])
nc = int(sys.argv[3])
files = [root / (s + ".jpg") for s in sys.argv[4:]] or sorted(
    root.glob("*.jpg"), key=lambda p: float(p.stem)
)
first = Image.open(files[0])
h = round(first.height * w / first.width)
result = Image.new("RGB", (nc * w, (h + 18) * ((len(files) + nc - 1) // nc)), "#161c1e")
draw = ImageDraw.Draw(result)
for i, f in enumerate(files):
    x, y = (i % nc) * w, (i // nc) * (h + 18)
    result.paste(Image.open(f).resize((w, h), Image.Resampling.LANCZOS), (x, y))
    draw.text((x + 5, y + h + 1), f.stem, fill="white")
result.save(root / "sheet.png")
