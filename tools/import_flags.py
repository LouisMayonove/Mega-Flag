"""Add more flags from Wikidata and Wikimedia Commons.

    python tools/import_flags.py                  list what would be added, group by group
    python tools/import_flags.py --write          download the flags and add them to data/db.js
    python tools/import_flags.py --write signals  only some groups

Groups (each is also a flag set in the app):
  regions     regions of France and Italy, states of Germany (by ISO 3166-2 code),
              historic counties of the United Kingdom (their flags are registered by the Flag Institute)
  regions2    more European regions: Spain, Switzerland, Austria, Belgium, the Netherlands, Poland,
              Sweden, Norway, Finland, Portugal, Czechia (set "regions")
  provinces   states and provinces of Canada, Australia, Brazil, Mexico, Argentina, Japan, Russia
  unrecognised  states with limited recognition, and micronations
  signals     maritime signal flags (International Code of Signals) and motor racing flags
  orgs        international organisations
  pride       pride flags
  historical  flags of former countries

Each flag is downloaded from Commons as a 640 px wide PNG into data/flags; its Commons
page, licence and author go into its entry ("credit"). New flags also join the set "all".
Then read them like every other flag:
    uv run python tools/read_flags.py       (in the flag pipeline folder, see that file)
    uv run --with numpy --with pillow python tools/edge_profiles.py
    node tools/score_table.js
Only the standard library is used.
"""
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UA = {"User-Agent": "MegaFlag-data-import/1.0 (static site build script; Python urllib)"}
PREFIX = "window.MEGAFLAG_DB = "
WIDTH = 640

# ------------------------------------------------------------------ what to add
ISO = {"fr": r"^FR-([A-Z]{3}|20R)$", "de": r"^DE-[A-Z]{2}$", "it": r"^IT-\d\d$"}
ES_COMMUNITIES = "AN AR AS CB CE CL CM CN CT EX GA IB MC MD ML NC PV RI VC".split()
ISO_MORE = {"es": rf"^ES-({'|'.join(ES_COMMUNITIES)})$", "ch": r"^CH-[A-Z]{2}$", "at": r"^AT-\d$",
            "be": r"^BE-[A-Z]{3}$", "nl": r"^NL-(DR|FL|FR|GE|GR|LI|NB|NH|OV|UT|ZE|ZH)$", "pl": r"^PL-\d\d$",
            "se": r"^SE-[A-Z]{1,2}$", "no": r"^NO-\d\d$", "fi": r"^FI-\d\d$", "pt": r"^PT-\d\d$", "cz": r"^CZ-\d\d$"}
ISO_WORLD = {"ca": r"^CA-[A-Z]{2}$", "au": r"^AU-[A-Z]{2,3}$", "br": r"^BR-[A-Z]{2}$", "mx": r"^MX-[A-Z]{3}$",
             "ar": r"^AR-[A-Z]$", "jp": r"^JP-\d\d$", "ru": r"^RU-[A-Z]{2,3}$"}
COUNTRY_NAME = {"be": "Belgium", "nl": "Netherlands", "es": "Spain", "ar": "Argentina", "fr": "France", "de": "Germany", "it": "Italy"}
UNRECOGNISED_EXTRA = [("unrec-abkhazia", "Abkhazia", ["Flag of the Republic of Abkhazia.svg", "Flag of Abkhazia.svg"])]
# states with limited recognition (and unrecognised ones), micronations
UNRECOGNISED = ["Q10711424", "Q1179466"]   # state with limited recognition, de facto regime
MICRONATIONS = ["Q188443"]
# historic counties of England, of the United Kingdom; shires and counties of Scotland
UK_CLASSES = ["Q1138494", "Q67376938", "Q1350181"]
# where Wikidata gives several flags: the one to use
PREFER = {"DE-BY": "Flag of Bavaria (lozengy).svg", "FR-PDL": "Flag of Pays de la Loire.svg"}

LETTERS = ("Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November "
           "Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu").split()
DIGITS = "Zero One Two Three Four Five Six Seven Eight Niner".split()
SIGNALS = ([(f"sig-{w[0].lower()}", f"Signal flag {w[0]} ({w})", [f"ICS {w}.svg", f"ICS {w.replace('-', '')}.svg"]) for w in LETTERS] +
           [(f"sig-{i}", f"Signal flag {i} ({w})", [f"ICS {w}.svg"]) for i, w in enumerate(DIGITS)] +
           [(f"race-{k}", f"Racing: {n}", [f"Auto Racing {f}.svg"]) for k, n, f in [
               ("yellow", "yellow flag", "Yellow"), ("green", "green flag", "Green"), ("blue", "blue flag", "Blue"),
               ("black", "black flag", "Black"), ("white-black", "black and white flag", "White Black"),
               ("oil", "slippery track", "Oil"), ("meatball", "mechanical problem", "Orange Circle"),
               ("code-60", "code 60", "Code 60 flag"), ("yellow-chevron", "yellow chevron", "Yellow Chevron")]])
ORG_EXTRA = [("org-olympic", "Olympic flag", ["Olympic flag.svg"]),
             ("org-red-cross", "Red Cross", ["Flag of the Red Cross.svg"]),
             ("org-red-crescent", "Red Crescent", ["Flag of the Red Crescent.svg"]),
             ("org-paralympic", "Paralympic flag", ["Paralympic flag.svg", "Flag of the Paralympic Games.svg"])]
PRIDE = [(f"pride-{n.lower().replace(' ', '-')}", f"{n} pride flag", files) for n, files in [
    ("Bisexual", ["Bisexual Pride Flag.svg"]), ("Pansexual", ["Pansexuality Pride Flag.svg"]),
    ("Asexual", ["Asexual Pride Flag.svg"]), ("Non-binary", ["Nonbinary flag.svg", "Nonbinary flag 2022.svg"]),
    ("Lesbian", ["Lesbian Pride Flag 2019.svg"]), ("Intersex", ["Intersex Pride Flag.svg"]),
    ("Genderfluid", ["Genderfluidity Pride-Flag.svg", "Genderfluid Pride Flag.svg"]),
    ("Agender", ["Agender pride flag.svg", "Agender Pride Flag.svg"]), ("Aromantic", ["Aromantic Pride Flag.svg"]),
    ("Progress", ["LGBTQ+ rainbow flag Quasar \"Progress\" variant.svg", "Progress Pride Flag.svg"]),
    ("Gay men", ["Gay Men Pride Flag.svg", "Gay men pride flag 2019.svg"]),
    ("Demisexual", ["Demisexual Pride Flag.svg"]), ("Polyamory", ["Polyamory Pride Flag (Tricolor).svg", "Polyamory Pride Flag.svg"]),
    ("Philadelphia", ["Philly Pride Flag.svg", "Philadelphia Pride Flag.svg"]), ("Bear", ["Bear Brotherhood flag.svg"])]]
# flags not to add, whatever the query returns
EXCLUDE = {"Q7318"}            # Nazi Germany: its flag is banned in Germany and elsewhere
# wrongly classed by the queries: current countries, regions already added, not an organisation of states,
# and flags drawn long after the fact
# images cropped by hand after download (kept, as files are not downloaded again): the Sasanian
# flag without its fringe, the Republic of China's first flag only (Commons shows both)
RENAME = {"hist-republic-of-china": "Republic of China (1912–1928)"}
SKIP = {"hist-eswatini", "hist-kingdom-of-the-netherlands", "hist-cornwall", "hist-brittany", "org-muslim-brotherhood",
        "hist-xiongnu", "hist-goguryeo", "hist-rashidun-caliphate", "hist-kingdom-of-iberia",
        # excluded in review (tools/review_decisions.json): pennants too long to tile
        "fi-02", "fi-09", "fi-19", "hist-kingdom-of-leon"}
MIN_LINKS = {"orgs": 40, "historical": 60, "unrecognised": 10, "micronations": 8}     # only items with this many Wikipedia articles


# ------------------------------------------------------------------ web
def get(url: str, tries: int = 5) -> bytes:
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if i == tries - 1 or e.code not in (429, 500, 502, 503, 504):
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 5 * (i + 1))
        except OSError:
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))


def sparql(q: str) -> list:
    time.sleep(1)
    return json.loads(get("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)))["results"]["bindings"]


def val(r: dict, k: str) -> str:
    return r[k]["value"] if k in r else ""


def file_of(url: str) -> str:
    return urllib.parse.unquote(url.rsplit("/", 1)[-1]).replace("_", " ")


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ------------------------------------------------------------------ the groups: [(code, name, [files])]
def iso_regions(codes: dict) -> list:
    """the flags of the subdivisions whose ISO 3166-2 code matches, one per code (not dissolved ones)"""
    out = []
    for cc, pat in codes.items():
        rows = sparql(f"""SELECT ?iso ?itemLabel ?flag WHERE {{ ?item wdt:P300 ?iso . FILTER(STRSTARTS(?iso, "{cc.upper()}-"))
          ?item wdt:P41 ?flag . FILTER NOT EXISTS {{ ?item wdt:P576 [] }}
          SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul,es,pt,nb". }} }}""")
        by = {}
        for r in rows:
            if re.match(pat, val(r, "iso")):
                by.setdefault(val(r, "iso"), (val(r, "itemLabel"), []))[1].append(file_of(val(r, "flag")))
        for iso, (label, files) in sorted(by.items()):
            first = PREFER.get(iso) if PREFER.get(iso) in files else sorted(files)[0]
            out.append((iso.lower(), label, [first]))
    # the same name in two countries (Limburg): with the country's name
    names = [n for _, n, _ in out]
    return [(c, f"{n} ({COUNTRY_NAME[c[:2]]})" if names.count(n) > 1 else n, fs) for c, n, fs in out]


def regions() -> list:
    out = iso_regions(ISO)
    by = {}
    for q in UK_CLASSES:
        for r in sparql(f"""SELECT ?item ?itemLabel ?flag WHERE {{ ?item wdt:P31 wd:{q} ; wdt:P41 ?flag .
            SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul,es,pt,nb". }} }}"""):
            by.setdefault(val(r, "item"), (val(r, "itemLabel"), set()))[1].add(file_of(val(r, "flag")))
    seen = set()
    for _, (label, files) in sorted(by.items(), key=lambda kv: kv[1][0]):
        name = re.sub(r"^County ", "", re.sub(r"shire of Scotland|\(historic\)|historic county", "", label)).strip()
        code = "gb-" + slug(name)
        if code in seen or re.match(r"^Q\d+$", label):
            continue
        seen.add(code)
        out.append((code, name, [sorted(files)[0]]))
    return out


def by_class(group: str, prefix: str, classes: list, current: bool = False) -> list:
    values = " ".join(f"wd:{q}" for q in classes)
    rows = sparql(f"""SELECT ?item ?itemLabel ?flag ?n WHERE {{ VALUES ?cls {{ {values} }} ?item wdt:P31 ?cls ; wdt:P41 ?flag ;
      wikibase:sitelinks ?n . FILTER(?n >= {MIN_LINKS[group]})
      {"FILTER NOT EXISTS { ?item wdt:P576 [] }" if current else ""}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul,es,pt,nb". }} }}""")
    by = {}
    for r in rows:
        q = val(r, "item").rsplit("/", 1)[-1]
        if q not in EXCLUDE:
            by.setdefault(q, (val(r, "itemLabel"), int(val(r, "n")), []))[2].append(file_of(val(r, "flag")))
    out, seen = [], set()
    for q, (label, n, files) in sorted(by.items(), key=lambda kv: -kv[1][1]):
        code = f"{prefix}-{slug(label)}"
        if code not in seen and not re.match(r"^Q\d+$", label):
            seen.add(code)
            out.append((code, label, [sorted(files)[0]]))
    return out


# group -> (label, the flags, the flag set they join: the group itself unless named here)
GROUPS = {
    "regions": ("European regions", regions),
    "regions2": ("More European regions", lambda: iso_regions(ISO_MORE)),
    "provinces": ("States and provinces", lambda: iso_regions(ISO_WORLD)),
    "unrecognised": ("Unrecognised states and micronations",
                     lambda: UNRECOGNISED_EXTRA + by_class("unrecognised", "unrec", UNRECOGNISED, True) + by_class("micronations", "micro", MICRONATIONS, True)),
    "signals": ("Signal and racing flags", lambda: SIGNALS),
    "orgs": ("Organisations", lambda: ORG_EXTRA + by_class("orgs", "org", ["Q245065", "Q484652"])),
    "pride": ("Pride flags", lambda: PRIDE),
    "historical": ("Historical flags", lambda: by_class("historical", "hist", ["Q3024240", "Q1250464", "Q417175"])),
}


SET_OF = {"regions2": "regions"}


def commons(files: list) -> dict:
    """file -> {url, page, licence, artist}, for the files that exist"""
    info = {}
    for i in range(0, len(files), 40):
        part = files[i:i + 40]
        q = urllib.parse.urlencode({"action": "query", "format": "json", "prop": "imageinfo", "redirects": 1,
                                    "iiprop": "url|extmetadata", "iiurlwidth": WIDTH,
                                    "titles": "|".join("File:" + f for f in part)})
        data = json.loads(get("https://commons.wikimedia.org/w/api.php?" + q))
        back = {}
        for k in ("normalized", "redirects"):
            for n in data["query"].get(k, []):
                back[n["to"]] = back.get(n["from"], n["from"])
        for p in data["query"]["pages"].values():
            if "imageinfo" not in p:
                continue
            ii, meta = p["imageinfo"][0], p["imageinfo"][0].get("extmetadata", {})
            title = back.get(p["title"], p["title"])
            title = back.get(title, title)[5:]
            artist = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", meta.get("Artist", {}).get("value", ""))).strip()
            info[title] = {"url": ii.get("thumburl") or ii["url"], "page": ii.get("descriptionurl", ""),
                           "licence": meta.get("LicenseShortName", {}).get("value", ""), "artist": artist[:120]}
        time.sleep(1)
    return info


def main(write: bool, only: list) -> None:
    db = json.loads((ROOT / "data" / "db.js").read_text(encoding="utf-8")[len(PREFIX):].rstrip().rstrip(";"))
    known = {f["name"].lower() for c, f in db["flags"].items() if "credit" not in f}
    total = 0
    for group, (label, find) in GROUPS.items():
        if only and group not in only:
            continue
        found = [(c, n, fs) for c, n, fs in find() if n.lower() not in known and c not in SKIP]
        info = commons(sorted({f for *_, fs in found for f in fs}))
        added, missing = [], []
        for code, name, files in found:
            f = next((f for f in files if f in info), None)
            (added.append((code, name, f, info[f])) if f else missing.append(f"{name} ({' / '.join(files)})"))
        print(f"\n== {label} ({len(added)}): " + ", ".join(n for _, n, _, _ in added))
        if missing:
            print("   not on Commons: " + "; ".join(missing))
        if not write:
            continue
        for code, name, file, meta in added:
            target = ROOT / "data" / "flags" / f"{code}.png"
            if not target.exists():
                target.write_bytes(get(meta["url"]))
                time.sleep(0.5)
            f = db["flags"].setdefault(code, {})
            name = RENAME.get(code, name)
            f.update({"name": name, "image": code,
                      "credit": {"file": file, "page": meta["page"], "licence": meta["licence"], "artist": meta["artist"]}})
            f["sets"] = sorted(set(f.get("sets", [])) | {SET_OF.get(group, group), "all"})
            for k in f["sets"]:
                if code not in db["sets"].setdefault(k, []):
                    db["sets"][k].append(code)
        known |= {n.lower() for _, n, _, _ in added}
        total += len(added)
        (ROOT / "data" / "db.js").write_text(PREFIX + json.dumps(db, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")
    if write:
        print(f"\n{total} flags written")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    main("--write" in args, [a for a in args if a in GROUPS])
