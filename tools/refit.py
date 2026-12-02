"""Bring a flag to the 3:2 tile without distorting its emblems.

Instead of stretching the whole flag, plain background is widened or narrowed:
only columns (or rows) that repeat their neighbour exactly are duplicated or
dropped, and never those crossing an emblem (a shape that does not touch the
flag's border, like Switzerland's cross or the Vatican's keys). Duplicating or
dropping a column that equals its neighbour changes nothing but the proportions
of the plain parts, so emblems keep their real shape.

When a flag has a pattern across that direction (Qatar's zigzag, the Union Jack's
diagonals, a hoist triangle) or not enough plain background (it may shrink to
half or grow to two and a half times its size), the flag is stretched as a whole, as before.
"""
import numpy as np
from PIL import Image

TILE = (480, 320)
SAME = 32            # two pixels are the same when no channel differs by more than this
SAME_SHARE = 0.004   # two lines are the same when at most this share of their pixels differ
MIN_EMBLEM = 0.0005  # emblems smaller than this share of the flag are ignored
SCALE_MIN, SCALE_MAX = 0.5, 2.5  # how much the plain parts may shrink or grow
PATTERN_MAX = 0.06   # lines that are neither plain nor emblem (diagonals, zigzags): above this
                     # share the flag is a pattern along that axis and is stretched instead
NEAR = 0.02          # flags this close to 3:2 are just stretched


def _labels(cls: np.ndarray) -> np.ndarray:
    """4-connected components of equal class values (label propagation)."""
    h, w = cls.shape
    lab = np.arange(h * w).reshape(h, w)
    for _ in range(4000):
        new = lab.copy()
        for a, b in ((np.s_[1:, :], np.s_[:-1, :]), (np.s_[:-1, :], np.s_[1:, :]),
                     (np.s_[:, 1:], np.s_[:, :-1]), (np.s_[:, :-1], np.s_[:, 1:])):
            same = cls[a] == cls[b]
            new[a] = np.where(same, np.minimum(new[a], lab[b]), new[a])
        new = new.reshape(-1)[new.reshape(-1)].reshape(h, w)  # pointer jumping
        if np.array_equal(new, lab):
            break
        lab = new
    return lab


def emblem_spans(cls: np.ndarray):
    """Column and row spans (as fractions) of the shapes that do not touch the border."""
    lab = _labels(cls)
    h, w = lab.shape
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])).tolist())
    ids, counts = np.unique(lab, return_counts=True)
    cols, rows = [], []
    for i, n in zip(ids.tolist(), counts.tolist()):
        if i in border or n < MIN_EMBLEM * h * w:
            continue
        ys, xs = np.nonzero(lab == i)
        cols.append((xs.min() / w, (xs.max() + 1) / w))
        rows.append((ys.min() / h, (ys.max() + 1) / h))
    return cols, rows


def _flexible(arr: np.ndarray, spans):
    """Columns of arr (H x W x C) that equal a neighbour and cross no emblem,
    and the share of columns that are neither (the flag's pattern)."""
    h, w = arr.shape[:2]
    diff = (np.abs(arr[:, 1:].astype(int) - arr[:, :-1].astype(int)).max(-1) > SAME).mean(0) <= SAME_SHARE
    flex = np.zeros(w, bool)
    flex[1:] |= diff
    flex[:-1] |= diff
    x = (np.arange(w) + 0.5) / w
    emblem = np.zeros(w, bool)
    for a, b in spans:
        emblem |= (x >= a) & (x <= b)
    flex &= ~emblem
    return flex, float((~flex & ~emblem).mean())


def _resample(arr: np.ndarray, flex: np.ndarray, new_w: int, scale: float) -> np.ndarray:
    widths = np.where(flex, scale, 1.0)
    ends = np.cumsum(widths)
    ends *= new_w / ends[-1]
    centres = np.arange(new_w) + 0.5
    src = np.searchsorted(ends, centres)
    return arr[:, np.clip(src, 0, arr.shape[1] - 1)]


def refit(img: Image.Image, classify):
    """Return (tile image at TILE size, how) where how is 'cols', 'rows' or None
    (None: plain stretching is as good, or the only option)."""
    img = img.convert("RGBA")
    arr = np.asarray(img)
    h, w = arr.shape[:2]
    aspect = w / h
    target = TILE[0] / TILE[1]
    if abs(np.log(aspect / target)) < NEAR:
        return None, None
    small = img.resize((240, max(2, round(240 / aspect))), Image.NEAREST)
    sarr = np.asarray(small)
    cls = np.where(sarr[..., 3] < 128, -1, classify(sarr[..., :3]))
    cspans, rspans = emblem_spans(cls)

    options = []
    # columns: keep the height, change the width to target * h
    flex, pattern = _flexible(arr, cspans)
    need = round(target * h) - w
    if flex.sum() > 0 and pattern <= PATTERN_MAX:
        s = (flex.sum() + need) / flex.sum()
        if SCALE_MIN <= s <= SCALE_MAX:
            options.append((abs(np.log(s)), "cols", flex, s, round(target * h)))
    # rows: keep the width, change the height to w / target
    tarr = arr.transpose(1, 0, 2)
    rflex, rpattern = _flexible(tarr, rspans)
    rneed = round(w / target) - h
    if rflex.sum() > 0 and rpattern <= PATTERN_MAX:
        s = (rflex.sum() + rneed) / rflex.sum()
        if SCALE_MIN <= s <= SCALE_MAX:
            options.append((abs(np.log(s)), "rows", rflex, s, round(w / target)))
    if not options:
        return None, None
    _, how, f, s, n = min(options, key=lambda o: o[0])
    out = _resample(arr, f, n, s) if how == "cols" else _resample(tarr, f, n, s).transpose(1, 0, 2)
    return Image.fromarray(np.ascontiguousarray(out)).resize(TILE, Image.LANCZOS), how
