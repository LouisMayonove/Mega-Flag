"""Read every flag's edges a second time, at half the usual inset, for the
"drop corner wedges" option of the web app.

    cd C:/path/to/mega_flag
    uv run python C:/path/to/Mega-Flag/tools/shallow_edges.py .

Uses mega_flag's own flag_db.analyse (same classification) with EDGE_INSET
halved and no minimum run length, on the images in this app's data/flags.
Writes data/shallow.js:  window.MEGAFLAG_SHALLOW = {code: {level: {side: runs}}}

The web app compares these with the normal edges: a short run at the end of
an edge that narrows (or vanishes) closer to the border is a wedge converging
on the corner, like the rays of the Seychelles flag, and is dropped.
Shaped flags (Nepal) are skipped: they use their own inset.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main(mega_flag: Path) -> None:
    sys.path.insert(0, str(mega_flag))
    import flag_db
    from PIL import Image

    db = json.loads((mega_flag / "data" / "flags.json").read_text(encoding="utf-8"))
    normal_inset, normal_min_run = flag_db.EDGE_INSET, flag_db.MIN_RUN
    out, checked, differ = {}, 0, []
    for code, f in sorted(db["flags"].items()):
        if f["shaped"]:
            continue
        img = Image.open(ROOT / "data" / "flags" / f"{f.get('alias_of', code)}.png")
        # sanity check: the normal reading of this image is the database's
        flag_db.EDGE_INSET = normal_inset
        if flag_db.analyse(img)["edges"] != f["edges"]:
            differ.append(code)
        checked += 1
        # raw runs (no minimum length): the cleanup would merge a vanishing wedge into
        # the next one and hide that both narrowed
        flag_db.EDGE_INSET, flag_db.MIN_RUN = normal_inset / 2, 0
        out[code] = flag_db.analyse(img)["edges"]
        flag_db.MIN_RUN = normal_min_run
    flag_db.EDGE_INSET = normal_inset
    (ROOT / "data" / "shallow.js").write_text(
        "window.MEGAFLAG_SHALLOW = " + json.dumps(out, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{len(out)} flags read at inset {normal_inset / 2} -> data/shallow.js")
    if differ:
        print(f"warning: {len(differ)} of {checked} images do not reproduce the database edges: {' '.join(differ)}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "."))
