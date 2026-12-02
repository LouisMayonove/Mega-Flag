"""Copy the data of the Python mega_flag project into this web app.

    python tools/build_data.py "C:/path/to/mega_flag"

Writes
  data/flags/<code>.png   flag images (aliases such as cp -> fr resolved)
  data/db.js              flags.json, minified, as  window.MEGAFLAG_DB = {...}

The data is shipped as .js files (not fetched JSON) so that index.html also
works when it is opened straight from disk (file://).
Only the standard library is used.
"""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data"


def main(src: Path) -> None:
    db = json.loads((src / "data" / "flags.json").read_text(encoding="utf-8"))
    flags_dir = OUT / "flags"
    flags_dir.mkdir(parents=True, exist_ok=True)

    copied = 0
    for code, f in db["flags"].items():
        image = f.get("alias_of", code)
        f["image"] = image
        source = src / "data" / "raw" / f"{image}.png"
        if not source.exists():
            print(f"warning: no image for {code} ({source})")
            continue
        target = flags_dir / f"{image}.png"
        if not target.exists() or target.stat().st_size != source.stat().st_size:
            shutil.copyfile(source, target)
            copied += 1

    (OUT / "db.js").write_text(
        "window.MEGAFLAG_DB = " + json.dumps(db, separators=(",", ":"), ensure_ascii=False) + ";\n",
        encoding="utf-8")

    print(f"{len(db['flags'])} flags, {copied} images copied -> {OUT}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "../mega_flag"))
