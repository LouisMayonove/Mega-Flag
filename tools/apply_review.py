"""Apply the decisions taken in the review app (tools/review_app.py, tools/review_decisions.json).

    uv run --with numpy --with pillow python tools/apply_review.py

  keep      nothing to do (review_flags.py no longer marks the flag)
  pad       its own proportions, centred on a 3:2 tile, the edge colours carried out to the sides
            (a note "extend with white" carries white out instead)
  crop      the middle 3:2 part of the flag
  stretch   the whole image stretched to 3:2, transparent parts included
  fill      transparent parts take the colour a little inside the flag on their left, then 3:2
  exclude   the flag is removed from data/db.js and its image deleted (add it to SKIP in
            tools/import_flags.py so an import does not bring it back)

The fixed tiles go to data/fixed/<image>.png: tools/read_flags.py uses them in place of its own
tile. Then run the rest of the pipeline (read_flags, edge_profiles, score_table, same_flags,
review_flags).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PREFIX = "window.MEGAFLAG_DB = "
W, H = 600, 400


def trimmed(img: Image.Image) -> Image.Image:
    box = img.getchannel("A").point(lambda a: 255 if a >= 128 else 0).getbbox()
    return img.crop(box) if box else img


def pad(img: Image.Image, white: bool) -> Image.Image:
    a = img.width / img.height
    out = np.zeros((H, W, 4), np.uint8)
    if a < 1.5:                                       # tall or square: centred, left and right carried out
        w = round(H * a)
        x0 = (W - w) // 2
        out[:, x0:x0 + w] = np.asarray(img.resize((w, H), Image.LANCZOS))
        left, right = out[:, x0 + 1:x0 + 2], out[:, x0 + w - 2:x0 + w - 1]
        if white:
            left = right = np.full((H, 1, 4), 255, np.uint8)
        out[:, :x0 + 1] = left
        out[:, x0 + w - 1:] = right
    else:                                             # long: centred, top and bottom carried out
        h = round(W / a)
        y0 = (H - h) // 2
        out[y0:y0 + h] = np.asarray(img.resize((W, h), Image.LANCZOS))
        top, bottom = out[y0 + 1:y0 + 2], out[y0 + h - 2:y0 + h - 1]
        if white:
            top = bottom = np.full((1, W, 4), 255, np.uint8)
        out[:y0 + 1] = top
        out[y0 + h - 1:] = bottom
    return Image.fromarray(out, "RGBA")


def crop(img: Image.Image) -> Image.Image:
    w, h = img.size
    if w / h > 1.5:
        nw = round(h * 1.5)
        img = img.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = round(w / 1.5)
        img = img.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return img.resize((W, H), Image.LANCZOS)


def fill(img: Image.Image) -> Image.Image:
    a = np.asarray(img).copy()
    opaque = a[..., 3] >= 128
    back = max(2, round(img.width / 60))
    for y in range(a.shape[0]):
        xs = np.nonzero(opaque[y])[0]
        if not len(xs):
            if y:
                a[y] = a[y - 1]
            continue
        first, last = xs[0], -1
        for x in range(a.shape[1]):
            if opaque[y, x]:
                last = x
                continue
            if last < 0:
                k = min(first + back, a.shape[1] - 1)
                a[y, x] = a[y, k if opaque[y, k] else first]
                continue
            k = max(first, last - back)
            while k < last and not opaque[y, k]:
                k += 1
            a[y, x] = a[y, k]
        a[y, :, 3] = 255
    return Image.fromarray(a, "RGBA").resize((W, H), Image.LANCZOS)


def main() -> None:
    decisions = json.loads((ROOT / "tools" / "review_decisions.json").read_text(encoding="utf-8"))
    path = ROOT / "data" / "db.js"
    db = json.loads(path.read_text(encoding="utf-8")[len(PREFIX):].rstrip().rstrip(";"))
    fixed = ROOT / "data" / "fixed"
    fixed.mkdir(exist_ok=True)
    done = {}
    for code, d in sorted(decisions.items()):
        action, note = d.get("action"), (d.get("note") or "").lower()
        if code not in db["flags"] or action in (None, "keep", "shapedkeep"):
            continue
        f = db["flags"][code]
        file = f.get("image", code)
        if action == "exclude":
            del db["flags"][code]
            for k in db["sets"]:
                db["sets"][k] = [c for c in db["sets"][k] if c != code]
            (ROOT / "data" / "flags" / f"{file}.png").unlink(missing_ok=True)
        else:
            img = trimmed(Image.open(ROOT / "data" / "flags" / f"{file}.png").convert("RGBA"))
            tile = {"pad": lambda: pad(img, "white" in note), "crop": lambda: crop(img),
                    "stretch": lambda: img.resize((W, H), Image.LANCZOS), "fill": lambda: fill(img)}[action]()
            tile.save(fixed / f"{file}.png", optimize=True)
        done.setdefault(action, []).append(code)
    path.write_text(PREFIX + json.dumps(db, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")
    for action, codes in done.items():
        print(f"{action:8} {len(codes):3}  {' '.join(codes)}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
