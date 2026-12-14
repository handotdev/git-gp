from pathlib import Path
import math, subprocess, sys, os
import imageio_ffmpeg as ff

f = Path(sys.argv[1])
root = Path(os.environ.get("GALLERY", f.parent)) / (f.stem + "-frames")
root.mkdir(parents=True, exist_ok=True)
step = float(sys.argv[2])
if not math.isfinite(step) or step <= 0:
    raise ValueError("Frame interval must be positive")
capture = subprocess.run(
    [
        ff.get_ffmpeg_exe(),
        "-loglevel",
        "error",
        "-nostats",
        "-progress",
        "pipe:1",
        "-y",
        "-i",
        str(f),
        "-vf",
        # Keep the first frame at or after each requested timestamp.
        # Resampling to a low fps can move a cut half an interval early.
        f"select='gte(t+0.000001,selected_n*{step})',scale=720:-2",
        "-fps_mode",
        "passthrough",
        "-q:v",
        "2",
        "-start_number",
        "0",
        str(root / "%d.jpg"),
    ],
    check=True,
    capture_output=True,
    text=True,
)
# A second look at an edit with a longer interval can leave more files
# on disk than there are samples. Include only this pass in the contact sheet.
frame_count = [int(s[6:]) for s in capture.stdout.splitlines() if s.startswith("frame=")][-1]
if frame_count < 1:
    raise ValueError("The selected interval produced no frames")
subprocess.run(
    [
        sys.executable,
        str(Path(__file__).with_name("sheet.py")),
        str(root),
        sys.argv[3],
        sys.argv[4],
        *(str(i) for i in range(frame_count)),
    ],
    env={**os.environ, "FRAME_STEP": str(step)},
    check=True,
)
print(root / "sheet.png")
