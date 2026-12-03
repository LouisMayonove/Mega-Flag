"""Read every flag again from the images in data/flags and rewrite the flag data.

    cd path/to/flag-pipeline        (the folder with flag_db.py and its Python environment)
    uv run python path/to/Mega-Flag/tools/read_flags.py

For each flag, flag_db.analyse reads the colours, the edges and the small pixel grid,
with this app's colour rules (classify below), and writes them into data/db.js.
Flags that are not 3:2 are first brought to a 3:2 tile by tools/refit.py, which widens
or narrows plain background and keeps emblems in shape; those tiles go to data/tiles and
are what the app shows and what the edges are read from. Other flags are stretched.

It also reads every edge a second time at half the inset, with no minimum run length,
into data/shallow.js: the app compares both readings to drop corner wedges
(runs that narrow towards a corner, like the rays of the Seychelles flag).
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent

# Hue boundaries in degrees. Green / blue is at pure cyan (180): teal greens such as
# Mozambique's (175) and Sri Lanka's (176) are green, the lightest blues
# (Kazakhstan 187, Bahamas 189) blue.
HUE = {"orange": 15, "yellow": 42, "green": 72, "blue": 180, "purple": 265, "red": 330}


def make_classify(flag_db):
    NAMES = flag_db.NAMES

    def classify(rgb):
        c = rgb.astype(np.float32) / 255.0
        r, g, b = c[..., 0], c[..., 1], c[..., 2]
        mx, mn = c.max(-1), c.min(-1)
        v = mx
        delta = mx - mn
        s = np.where(mx > 0, delta / np.maximum(mx, 1e-6), 0)
        d = np.maximum(delta, 1e-6)
        h = np.zeros_like(mx)
        h = np.where(mx == r, ((g - b) / d) % 6, h)
        h = np.where(mx == g, (b - r) / d + 2, h)
        h = np.where(mx == b, (r - g) / d + 4, h)
        h = h * 60.0
        idx = np.full(mx.shape, NAMES.index("red"), dtype=np.int8)
        idx = np.where((h >= HUE["orange"]) & (h < HUE["yellow"]), NAMES.index("orange"), idx)
        idx = np.where((h >= HUE["yellow"]) & (h < HUE["green"]), NAMES.index("yellow"), idx)
        idx = np.where((h >= HUE["green"]) & (h < HUE["blue"]), NAMES.index("green"), idx)
        idx = np.where((h >= HUE["blue"]) & (h < HUE["purple"]), NAMES.index("blue"), idx)
        idx = np.where((h >= HUE["purple"]) & (h < HUE["red"]), NAMES.index("purple"), idx)
        luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
        blue, red = NAMES.index("blue"), NAMES.index("red")
        idx = np.where((idx == blue) & (luminance > 0.45), NAMES.index("lightblue"), idx)
        idx = np.where((idx == red) & (v < 0.635), NAMES.index("maroon"), idx)
        idx = np.where((idx == red) & (v >= 0.75) & (s < 0.6), NAMES.index("pink"), idx)
        grey = s < 0.22
        idx = np.where(grey & (v >= 0.55), NAMES.index("white"), idx)
        idx = np.where(grey & (v < 0.55), NAMES.index("black"), idx)
        idx = np.where(v < 0.22, NAMES.index("black"), idx)
        return idx

    return classify


def main() -> None:
    sys.path.insert(0, str(Path.cwd()))
    import flag_db
    from PIL import Image

    import refit
    flag_db.classify = make_classify(flag_db)
    tiles = ROOT / "data" / "tiles"
    tiles.mkdir(exist_ok=True)
    for old in tiles.glob("*.png"):
        old.unlink()
    fitted = {}
    prefix = "window.MEGAFLAG_DB = "
    db = json.loads((ROOT / "data" / "db.js").read_text(encoding="utf-8")[len(prefix):].rstrip().rstrip(";"))
    inset, min_run = flag_db.EDGE_INSET, flag_db.MIN_RUN
    shallow, changed = {}, []
    for code, f in sorted(db["flags"].items()):
        file = f.get("image", code)
        img = Image.open(ROOT / "data" / "flags" / f"{file}.png")
        aspect = round(img.width / img.height, 3)
        if file not in fitted:
            fix = ROOT / "data" / "fixed" / f"{file}.png"         # a tile chosen in review (tools/apply_review.py)
            if fix.exists():
                tile = Image.open(fix).convert("RGBA")
            else:
                tile, how = (None, None) if flag_db.is_shaped(flag_db.trim(img.convert("RGBA"))) else refit.refit(img, flag_db.classify)
            if tile is not None:
                tile.save(tiles / f"{file}.png", optimize=True)
            fitted[file] = tile
        f.pop("tile", None)
        if fitted[file] is not None:
            img = fitted[file]
            f["tile"] = True
        flag_db.EDGE_INSET, flag_db.MIN_RUN = inset, min_run
        new = flag_db.analyse(img)
        new["original_aspect"] = aspect
        if new["edges"] != f.get("edges"):
            changed.append(code)
        f.update(new)
        if not new["shaped"]:
            flag_db.EDGE_INSET, flag_db.MIN_RUN = inset / 2, 0
            shallow[code] = flag_db.analyse(img)["edges"]
    flag_db.EDGE_INSET, flag_db.MIN_RUN = inset, min_run
    (ROOT / "data" / "db.js").write_text(prefix + json.dumps(db, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")
    (ROOT / "data" / "shallow.js").write_text(
        "window.MEGAFLAG_SHALLOW = " + json.dumps(shallow, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{len(db['flags'])} flags read, {sum(t is not None for t in fitted.values())} refitted; "
          f"edges changed for {len(changed)}: {' '.join(changed)}")


if __name__ == "__main__":
    main()
