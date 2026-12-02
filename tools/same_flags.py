"""Find flags that are the same flag under different names, and group them.

    uv run --with numpy --with pillow python tools/same_flags.py          list the groups
    uv run --with numpy --with pillow python tools/same_flags.py --write  store them in data/db.js

Every flag is drawn as the app draws it (tools/edge_profiles.tile_of) at 60 x 40 and compared
with every other: two flags are the same when almost no pixel differs by more than a shade
(images from different sources differ slightly in colour and drawing). Each group gets one
main flag, the first by the order of SET_RANK (a country before a region, before a historical
flag...); data/db.js gets "same": {main flag: [the others]}. In a flag set, the app keeps one
flag of each group: the first of them, in that order, that the set holds.
Pairs that look alike but are different flags (emblem details too small to see here) can be
kept apart in DIFFERENT.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from edge_profiles import ROOT, tile_of  # noqa: E402

PREFIX = "window.MEGAFLAG_DB = "
SIZE = (60, 40)
# the same flag: at most MAX_DIFF of the pixels in another named colour and an RGB difference (sum)
# of at most MAX_MEAN on average (shades differ from one source to another); or nearly identical
# images (MAX_MEAN_EXACT), whatever the named colours say
MAX_DIFF = 0.015
MAX_MEAN = 70
MAX_MEAN_EXACT = 5
SET_RANK = ["countries", "iso", "emoji", "regions", "orgs", "pride", "signals", "historical", "all"]
DIFFERENT = set()   # {frozenset({"a", "b"})} pairs that are not the same flag
SAME = {frozenset({"hist-empire-of-japan", "jp"})}   # the same flag, drawn a little differently


def main(write: bool) -> None:
    db = json.loads((ROOT / "data" / "db.js").read_text(encoding="utf-8")[len(PREFIX):].rstrip().rstrip(";"))
    codes = sorted(db["flags"])
    pal = np.array(list(db["palette"].values()), dtype=np.float32)
    named, rgb = [], []
    for c in codes:
        a = tile_of(c, db["flags"][c])
        x = np.asarray(Image.fromarray(a.astype(np.uint8), "RGBA").resize(SIZE, Image.BOX)).astype(np.float32)
        # each pixel as its nearest named colour: shades of one colour from different sources agree
        k = ((x[..., None, :3] - pal) ** 2).sum(-1).argmin(-1)
        k[x[..., 3] < 128] = -1                                # transparent
        named.append(k)
        rgb.append(x[..., :3])
    K, X = np.stack(named), np.stack(rgb)
    n = len(codes)
    pairs = []
    for i in range(n):
        share = (K[i + 1:] != K[i]).mean((1, 2))
        mean = np.abs(X[i + 1:] - X[i]).sum(-1).mean((1, 2))
        for j in np.nonzero(share <= 0.05)[0]:
            pairs.append((float(mean[j]), float(share[j]), codes[i], codes[i + 1 + j]))
    for pair in SAME:
        a, b = sorted(pair)
        pairs.append((0.0, 0.0, a, b))
    pairs.sort()                                          # the closest first
    name = lambda c: db["flags"][c]["name"]
    country = lambda c: "countries" in db["flags"][c].get("sets", [])
    # groups: union of the pairs, the closest first. Two current countries are never put together
    # unless their images are identical (Chad and Romania, Monaco and Indonesia differ in shade or shape)
    parent = {c: c for c in codes}
    members = {c: {c} for c in codes}
    def root(c):
        while parent[c] != c:
            parent[c] = parent[parent[c]]
            c = parent[c]
        return c
    for mean, share, a, b in pairs:
        pair = frozenset((a, b))
        ra, rb = root(a), root(b)
        two_countries = sum(1 for c in members[ra] | members[rb] if country(c)) > 1 and mean > 0.5
        alike = (share <= MAX_DIFF and mean <= MAX_MEAN) or mean <= MAX_MEAN_EXACT
        same = pair in SAME or (alike and pair not in DIFFERENT and not two_countries)
        if ra == rb:
            continue
        if same or mean <= MAX_MEAN * 1.5:
            print(f"{'same' if same else '    '} {share:.3f} {mean:5.1f}  {name(a)} = {name(b)}")
        if same:
            parent[ra] = rb
            members[rb] |= members.pop(ra)
    groups = {}
    for c in codes:
        groups.setdefault(root(c), []).append(c)
    def rank(c):
        sets = db["flags"][c].get("sets", [])
        if sets == ["all"]:                       # US states, Northern Ireland: like regions
            sets = ["regions"]
        return (min((SET_RANK.index(s) for s in sets if s in SET_RANK), default=99), "credit" in db["flags"][c], c)
    groups = [sorted(g, key=rank) for g in groups.values() if len(g) > 1]
    print(f"\n{len(groups)} groups:")
    for g in sorted(groups, key=lambda g: name(g[0])):
        print("  " + name(g[0]) + ": " + ", ".join(name(c) for c in g[1:]))
    if not write:
        return
    for f in db["flags"].values():
        f.pop("same_as", None)
    # main flag -> the others, in order: a flag set keeps the first of these it holds
    db["same"] = {g[0]: g[1:] for g in sorted(groups)}
    (ROOT / "data" / "db.js").write_text(PREFIX + json.dumps(db, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")
    print(f"written: {sum(len(g) - 1 for g in groups)} flags marked as the same as another")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main("--write" in sys.argv)
