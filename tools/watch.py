from pathlib import Path
import subprocess, sys, os
import imageio_ffmpeg as ff

f = Path(sys.argv[1])
root = Path(os.environ.get("GALLERY", f.parent)) / (f.stem + "-frames")
root.mkdir(parents=True, exist_ok=True)
step = float(sys.argv[2])
subprocess.run(
    [
        ff.get_ffmpeg_exe(),
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(f),
        "-vf",
        "fps=1/" + str(step) + ":start_time=0,scale=720:-2",
        "-q:v",
        "2",
        "-start_number",
        "0",
        str(root / "%d.jpg"),
    ],
    check=True,
)
subprocess.run(
    [sys.executable, str(Path(__file__).with_name("sheet.py")), str(root), sys.argv[3], sys.argv[4]],
    check=True,
)
print(root / "sheet.png")
