"""Mark the flags to look at by hand: those that are not rectangles, and those stretched a lot.

    python tools/review_flags.py          list them
    python tools/review_flags.py --write  store the reason in data/db.js ("review"), shown in the app

Run it after tools/read_flags.py, which says which flags are shaped (not a rectangle: Nepal,
swallowtails, pennants, fringes or margins left in the image) and which get a tile where only the
background is widened or narrowed ("tile"). The others are stretched as a whole to 3:2: by more
than STRETCH (in either direction), their emblems and patterns look distorted.
Flags already decided on in the review app (tools/review_decisions.json) are not marked again.
Only the standard library is used.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PREFIX = "window.MEGAFLAG_DB = "
STRETCH = 1.4          # a square flag is stretched 1.5 times, a 2:1 flag 1.33 times


def reason(f: dict) -> str:
    if f.get("shaped"):
        return "not a rectangle: drawn at its own proportions, the rest of the tile empty"
    a = f.get("original_aspect", 1.5)
    factor = max(a / 1.5, 1.5 / a)
    if not f.get("tile") and factor >= STRETCH:
        return f"{'narrowed' if a > 1.5 else 'widened'} {factor:.1f} times to 3:2, emblem and all"
    return ""


def main(write: bool) -> None:
    path = ROOT / "data" / "db.js"
    db = json.loads(path.read_text(encoding="utf-8")[len(PREFIX):].rstrip().rstrip(";"))
    decided_file = ROOT / "tools" / "review_decisions.json"
    decided = json.loads(decided_file.read_text(encoding="utf-8")) if decided_file.exists() else {}
    marked = []
    for code, f in sorted(db["flags"].items()):
        r = "" if (decided.get(code) or {}).get("action") else reason(f)
        f.pop("review", None)
        if r:
            f["review"] = r
            marked.append((code, f["name"], r))
    for code, name, r in marked:
        print(f"{code:28} {name[:40]:40} {r}")
    print(f"\n{len(marked)} flags to review")
    if write:
        path.write_text(PREFIX + json.dumps(db, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main("--write" in sys.argv)
