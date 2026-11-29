"""Turns the frames from frontend/e2e/clip.mjs into one small GIF (needs: pip install pillow)."""

import sys
from pathlib import Path

from PIL import Image

folder, target = Path(sys.argv[1]), Path(sys.argv[2])
files = sorted(folder.glob("*.jpg"))
times = [int(f.stem.split("-")[1]) for f in files]
kept, waits = [], []
for i, f in enumerate(files):
    if kept and times[i] - times[kept[-1]] < 75:  # about 13 pictures a second
        continue
    if kept:
        waits.append(min(900, times[i] - times[kept[-1]]))
    kept.append(i)
waits.append(1500)
frames = [Image.open(files[i]).convert("RGB") for i in kept]
size = (300, round(frames[0].height * 300 / frames[0].width))
frames = [f.resize(size, Image.LANCZOS).quantize(64, dither=0) for f in frames]
frames[0].save(
    target, save_all=True, append_images=frames[1:], duration=waits, loop=0, optimize=True
)
print(target, len(frames), "frames", target.stat().st_size // 1024, "kB")
