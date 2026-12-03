"""Find and remove outlines drawn around flag images (a thin black line so that a white flag
shows on a white page): in the app they show as a dark border on every tile.

    uv run --with numpy --with pillow python tools/outlines.py              list the candidates
    uv run --with numpy --with pillow python tools/outlines.py --fix a b    remove the outline of a, b

A candidate has a frame of one colour, at most 2% of the flag thick, all round. Some are not
outlines but part of the flag (a wide border, a field reaching the edge): look before fixing.
Fixing rewrites data/flags/<image>.png: every pixel within the frame's thickness plus two of
the outside (the image edge, or transparency, so a swallowtail's outline goes too; the two for
the soft grey edge of the line) takes the colour just inside it, half-transparent ones too. Then
run apply_review.py (if the flag has a fixed tile) and read_flags.py onwards.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PREFIX = "window.MEGAFLAG_DB = "
# fixed so far: python tools/outlines.py --fix <these> (kept here as a record)
FIXED = ["it-55", "micro-conch-republic", "org-mercosur", "pl-30", "sig-0", "sig-6", "sig-a", "sig-b",
         "sig-f", "sig-m", "sig-s", "sig-v", "sig-w", "sig-x", "sig-y"]


def box(a: np.ndarray):
    ys, xs = np.nonzero(a[..., 3] >= 128)
    return (ys.min(), ys.max() + 1, xs.min(), xs.max() + 1) if len(ys) else None


def frame(a: np.ndarray):
    """(thickness, colour) of a frame of one colour on all four sides, or None"""
    b = box(a)
    if b is None:
        return None
    a = a[b[0]:b[1], b[2]:b[3], :3].astype(int)
    h, w = a.shape[:2]
    lim = max(2, round(min(h, w) * 0.02))
    lines = lambda k: [a[k, k:w - k], a[h - 1 - k, k:w - k], a[k:h - k, k], a[k:h - k, w - 1 - k]]
    col = np.median(np.concatenate(lines(0)), axis=0)
    same = lambda l: (np.abs(l - col).sum(1) <= 60).mean() >= 0.97
    if not all(same(l) for l in lines(0)):
        return None
    k = 1
    while k < lim and all(same(l) for l in lines(k)):
        k += 1
    if k >= lim or sum(not same(l) for l in lines(k + 1)) < 2:
        return None
    return k, col


def remove(a: np.ndarray, k: int) -> np.ndarray:
    a = a.copy()
    h, w = a.shape[:2]
    outside = np.pad(a[..., 3] < 128, 1, constant_values=True)
    near = outside.copy()
    for _ in range(k + 2):                       # within k + 2 pixels of the outside
        g = near.copy()
        g[1:] |= near[:-1]; g[:-1] |= near[1:]; g[:, 1:] |= near[:, :-1]; g[:, :-1] |= near[:, 1:]
        near = g
    near = near[1:-1, 1:-1]
    todo = near & (a[..., 3] > 0)
    # fill from the pixels next to them that are not to be replaced, a ring at a time
    while todo.any():
        done = (a[..., 3] >= 128) & ~todo
        acc = np.zeros((h, w, 3)); n = np.zeros((h, w))
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            src = np.roll(np.roll(done, dy, 0), dx, 1)
            val = np.roll(np.roll(a[..., :3], dy, 0), dx, 1)
            m = todo & src
            acc[m] += val[m]; n[m] += 1
        m = n > 0
        if not m.any():
            break
        a[m, :3] = (acc[m] / n[m][:, None]).round().astype(np.uint8)
        todo &= ~m
    return a


def main(args: list) -> None:
    db = json.loads((ROOT / "data" / "db.js").read_text(encoding="utf-8")[len(PREFIX):].rstrip().rstrip(";"))
    fix = args[args.index("--fix") + 1:] if "--fix" in args else None
    for code, f in sorted(db["flags"].items()):
        if fix is not None and code not in fix:
            continue
        path = ROOT / "data" / "flags" / f"{f.get('image', code)}.png"
        a = np.asarray(Image.open(path).convert("RGBA"))
        r = frame(a)
        if not r:
            continue
        k, col = r
        print(f"{code:28} {f['name'][:38]:38} {k}px {tuple(int(v) for v in col)}")
        if fix is not None:
            Image.fromarray(remove(a, k), "RGBA").save(path, optimize=True)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
