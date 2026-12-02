"""Write data/profiles.js: the real colours along each side of every flag.

    uv run --with numpy --with pillow python tools/edge_profiles.py

Each flag is drawn as the app draws it (its tile in data/tiles when it has one, otherwise the
flag stretched to 3:2; shaped flags such as Nepal keep their proportions against the left side),
and each side is read as PROFILE_SAMPLES colours, at two depths: DEPTHS[0] and DEPTHS[1] of the
width (or height) in from the border. Each sample is the mean colour of its stretch of the side,
over a band two pixels deep.

The app compares these strips to score how well two sides match (core.sideScore). Samples are
stored as base64 RGB; for shaped flags, transparent samples are listed separately (alpha).
"""
import base64
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TILE = (480, 320)
PROFILE_SAMPLES = 40
DEPTHS = (0.015, 0.03)


def tile_of(code: str, f: dict) -> np.ndarray:
    file = f.get("image", code)
    if f.get("tile"):
        img = Image.open(ROOT / "data" / "tiles" / f"{file}.png").convert("RGBA")
        return np.asarray(img.resize(TILE, Image.LANCZOS)).astype(np.float32)
    img = Image.open(ROOT / "data" / "flags" / f"{file}.png").convert("RGBA")
    box = img.getchannel("A").point(lambda a: 255 if a >= 128 else 0).getbbox()
    if box:
        img = img.crop(box)
    if not f.get("shaped"):
        return np.asarray(img.resize(TILE, Image.LANCZOS)).astype(np.float32)
    w = min(TILE[0], round(img.width * TILE[1] / img.height))
    canvas = Image.new("RGBA", TILE, (0, 0, 0, 0))
    canvas.paste(img.resize((w, TILE[1]), Image.LANCZOS), (0, 0))
    return np.asarray(canvas).astype(np.float32)


def side_samples(a: np.ndarray, side: str, depth: float):
    h, w = a.shape[:2]
    if side in ("top", "bottom"):
        d = max(0, int(round(depth * h)))
        rows = a[d:d + 2] if side == "top" else a[h - d - 2:h - d]
        line = rows.mean(0)                       # w x 4
    else:
        d = max(0, int(round(depth * w)))
        cols = a[:, d:d + 2] if side == "left" else a[:, w - d - 2:w - d]
        line = cols.mean(1)                       # h x 4
    n = len(line)
    edges = np.linspace(0, n, PROFILE_SAMPLES + 1).round().astype(int)
    out, alpha = [], []
    for i in range(PROFILE_SAMPLES):
        seg = line[edges[i]:edges[i + 1]]
        opaque = seg[seg[:, 3] >= 128]
        alpha.append(len(opaque) >= len(seg) / 2)
        out.append(opaque[:, :3].mean(0) if len(opaque) else np.zeros(3))
    return np.clip(np.round(out), 0, 255).astype(np.uint8), alpha


def main() -> None:
    prefix = "window.MEGAFLAG_DB = "
    db = json.loads((ROOT / "data" / "db.js").read_text(encoding="utf-8")[len(prefix):].rstrip().rstrip(";"))
    profiles = {}
    for code, f in sorted(db["flags"].items()):
        a = tile_of(code, f)
        p = {}
        for side in ("top", "right", "bottom", "left"):
            p[side] = []
            for depth in DEPTHS:
                rgb, alpha = side_samples(a, side, depth)
                entry = base64.b64encode(rgb.tobytes()).decode("ascii")
                p[side].append(entry if all(alpha) else [entry, "".join("1" if x else "0" for x in alpha)])
        profiles[code] = p
    out = {"samples": PROFILE_SAMPLES, "depths": DEPTHS, "flags": profiles}
    (ROOT / "data" / "profiles.js").write_text(
        "window.MEGAFLAG_PROFILES = " + json.dumps(out, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{len(profiles)} flags, {(ROOT / 'data' / 'profiles.js').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
