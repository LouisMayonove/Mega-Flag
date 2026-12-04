/* Mega Flag: the page. The search is in core.js, the made-up flags for the gaps in fictional.js. */
(() => {
"use strict";

const DB = window.MEGAFLAG_DB;
const core = MegaFlagCore();
const { SIDES } = core;
const ALL_CODES = Object.keys(DB.flags);
const PAL = DB.palette;                                    // colour name -> [r, g, b]
// the colour groups the made-up flags in the gaps are designed with (matching uses the scores)
const LEVEL = "loose";
const GAP = "#dfe2e7";
// The same flag under different names (a country and a historical state, a region and a
// signal flag...), found by tools/same_flags.py: each flag set keeps one of each group, the
// first it holds, so a mega flag never shows the same flag twice
const SAME_GROUP = {};                                     // code -> [its group, the main flag first]
for (const [main, others] of Object.entries(DB.same || {})) {
  const g = [main, ...others].filter(c => DB.flags[c]);
  for (const c of g) SAME_GROUP[c] = g;
}
/** the flags of a list, one of each group of the same flag */
function oncePerFlag(codes) {
  const set = new Set(codes);
  return codes.filter(c => !SAME_GROUP[c] || SAME_GROUP[c].find(o => set.has(o)) === c);
}
const sameFlagAs = c => (SAME_GROUP[c] || []).filter(o => o !== c);
// Flag categories: every flag is in exactly one. A mega flag uses the flags of the categories
// chosen, the same flag under different names only once.
// [key, pill label, full label], in groups shown under a heading. Places are sorted by
// continent with one rule, the UN geoscheme (so Turkey, Cyprus and the Caucasus are in Asia,
// Russia in Europe); a region (state, province, county…) goes with its country.
const CATEGORY_GROUPS = [
  ["Countries", [["africa", "Africa", "Countries in Africa"], ["americas", "Americas", "Countries in the Americas"],
    ["asia", "Asia", "Countries in Asia"], ["europe", "Europe", "Countries in Europe"], ["oceania", "Oceania", "Countries in Oceania"]]],
  ["Regions", []],                                  // a pill per country: filled in below
  ["Other places", [["territories", "Territories", "Territories"], ["disputed", "Disputed states", "Disputed states"],
    ["micronations", "Micronations", "Micronations"], ["historical", "Historical", "Historical"]]],
  ["Symbols", [["orgs", "Organisations", "Organisations"], ["pride", "Pride", "Pride"],
    ["signals", "Signal flags", "Signal flags"], ["racing", "Racing flags", "Racing flags"], ["other", "Other", "Other flags"]]],
];
const DEFAULT_CATEGORIES = ["africa", "americas", "asia", "europe", "oceania", "territories"];
const CONTINENTS = ["africa", "americas", "asia", "europe", "oceania"];
// the continent of each country, by its ISO code
const CONTINENT = {};
for (const [k, list] of Object.entries({
  africa: "ao bf bi bj bw cd cf cg ci cm cv dj dz eg er et ga gh gm gn gq gw ke km lr ls ly ma mg ml mr mu mw mz na ne ng rw sc sd sl sn so ss st sz td tg tn tz ug za zm zw",
  americas: "ag ar bb bo br bs bz ca cl co cr cu dm do ec gd gt gy hn ht jm kn lc mx ni pa pe py sr sv tt us uy vc ve",
  asia: "ae af am az bd bh bn bt cn cy ge id il in iq ir jo jp kg kh kp kr kw kz la lb lk mm mn mv my np om ph pk ps qa sa sg sy th tj tl tm tr uz vn ye",
  europe: "ad al at ba be bg by ch cz de dk ee es fi fr gb gr hr hu ie is it li lt lu lv mc md me mk mt nl no pl pt ro rs ru se si sk sm ua va",
  oceania: "au fj fm ki mh nr nz pg pw sb to tv vu ws",
})) for (const c of list.split(" ")) CONTINENT[c] = k;
// Regions: a pill per country, by continent then by name ("regions-fr": the regions of France)
const SHORT_NAME = { gb: "UK", us: "US", cz: "Czechia", nl: "Netherlands" };
const REGION_COUNTRIES = [...new Set(Object.keys(DB.flags).map(c => c.split("-")[0]).filter(p => CONTINENT[p] && Object.keys(DB.flags).some(c => c.startsWith(p + "-"))))]
  .sort((a, b) => CONTINENTS.indexOf(CONTINENT[a]) - CONTINENTS.indexOf(CONTINENT[b]) || (SHORT_NAME[a] || DB.flags[a].name).localeCompare(SHORT_NAME[b] || DB.flags[b].name));
CATEGORY_GROUPS[1][1].push(...REGION_COUNTRIES.map(p => ["regions-" + p, SHORT_NAME[p] || DB.flags[p].name, `Regions of ${DB.flags[p].name.replace(/^United/, "the United").replace(/^Netherlands/, "the Netherlands")}`]));
const CATEGORIES = CATEGORY_GROUPS.flatMap(([, items]) => items);
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map(([k, , long]) => [k, long]));
const CATEGORY_OF = { eu: "orgs", un: "orgs", rainbow: "pride", transgender: "pride", checkered: "racing",
  tw: "disputed", xk: "disputed", ic: "regions-es", ea: "regions-es",
  black: "other", white: "other", pirate: "other", triangular: "other" };
const CATEGORY_OF_PREFIX = { hist: "historical", unrec: "disputed", micro: "micronations", org: "orgs", pride: "pride", sig: "signals", race: "racing" };
function categoryOf(c) {
  if (CATEGORY_OF[c]) return CATEGORY_OF[c];
  if (!c.includes("-")) return CONTINENT[c] || "territories";
  const p = c.split("-")[0];
  return CATEGORY_OF_PREFIX[p] || (CONTINENT[p] ? "regions-" + p : "other");
}
const SIDE_TEXT = { top: "↑ Above it", bottom: "↓ Under it", left: "← Left of it", right: "→ Right of it" };
const SIDE_ARROW = { top: "↑", right: "→", bottom: "↓", left: "←" };
const STEP = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

/* ------------------------------------------------------------------ helpers */
const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(k));
  return e;
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = n => n.toLocaleString("en-US");
function canvas(w, hgt) { const c = document.createElement("canvas"); c.width = w; c.height = hgt; return c; }
function rafThrottle(fn) {
  let queued = false;
  return () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fn(); }); };
}
function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const tip = $("#tooltip");
const DETAIL = $("#detail");           // the flag detail of Explore, moved inside the grid
function showTip(html, ev) {
  tip.innerHTML = html;
  tip.classList.add("show");
  const pad = 14, r = tip.getBoundingClientRect();
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
function hideTip() { tip.classList.remove("show"); }

/* ------------------------------------------------------------------ settings */
const opt = {
  // set: the flag categories and colours chosen (see applyChoice)
  set: "", rows: 5, cols: 5, time: 15, nolimit: false, start: "",
  simplicity: 0.3, cantons: true, watch: false, slow: 0, threshold: 70,
  marks: false,         // dashed marks on weak joins and on filled-in gaps
  rotate: false,        // the search may turn flags upside down
};
const OPT_DEFAULTS = { ...opt };
// Settings are not kept between visits: every visit starts from these. (Earlier versions kept
// them in localStorage under this key: it is cleared.)
try { localStorage.removeItem("megaflag-settings"); } catch (e) { /* no storage */ }

/* ------------------------------------------------------------------ flag data */
/* Edges with the corner wedges dropped (see core.dropCornerWedges): data/shallow.js holds
   every edge read a second time, closer to the border. */
const SHALLOW = window.MEGAFLAG_SHALLOW || {};
const FLAGS = {};
for (const [c, f] of Object.entries(DB.flags)) {
  if (!SHALLOW[c]) { FLAGS[c] = f; continue; }
  const edges = {};
  for (const l of Object.keys(f.edges)) {
    edges[l] = {};
    for (const s of Object.keys(f.edges[l])) edges[l][s] = core.dropCornerWedges(f.edges[l][s], SHALLOW[c][l] && SHALLOW[c][l][s]);
  }
  FLAGS[c] = { ...f, edges };
}
const edgesOf = (c, lvl) => FLAGS[c].edges[lvl];

/* ------------------------------------------------------------------ flags upside down */
// With the option on, each flag whose sides change when turned gets a twin "<code>@180": its
// sides are the opposite ones read backwards. The twins are not in any flag set: the search
// gets them next to their flags, and never uses a flag and its twin both.
const TURNED = "@180";
const isTurned = c => typeof c === "string" && c.endsWith(TURNED);
const unturned = c => isTurned(c) ? c.slice(0, -TURNED.length) : c;
let rotData = null, rotPromise = null;
/** data/scores_rot.js, loaded the first time the option is used; registers the twins */
function loadRot() {
  if (!rotPromise) rotPromise = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = "data/scores_rot.js?v=2026-12-03v";
    sc.onload = () => {
      const data = window.MEGAFLAG_SCORES_ROT;
      data.has = new Set(data.codes);
      const flipRuns = runs => runs && runs.map(([col, a, b]) => [col, +(1 - b).toFixed(3), +(1 - a).toFixed(3)]).reverse();
      for (const c of data.codes) {
        const f = DB.flags[c], t = c + TURNED, OPP = { top: "bottom", bottom: "top", left: "right", right: "left" };
        DB.flags[t] = { ...f, name: `${f.name} (upside down)`, turned: c, sets: [] };
        const edges = {};
        for (const l of Object.keys(FLAGS[c].edges)) {
          edges[l] = {};
          for (const side of Object.keys(OPP)) edges[l][side] = flipRuns(FLAGS[c].edges[l][OPP[side]]);
        }
        FLAGS[t] = { ...DB.flags[t], edges, grid: FLAGS[c].grid && FLAGS[c].grid.slice().reverse().map(r => [...r].reverse().join("")) };
      }
      rotData = data;                   // in use only once every twin is registered
      resolve(rotData);
    };
    sc.onerror = () => { rotPromise = null; reject(new Error("cannot load the upside-down scores")); };
    document.head.append(sc);
  });
  return rotPromise;
}
/** the twins of these flags: [[code, code@180], ...] */
const twinsOf = codes => rotData ? codes.filter(c => rotData.has.has(c)).map(c => [c, c + TURNED]) : [];
/** the score table with the twins: every pair of the flags and their twins */
function turnedTable(T) {
  const R = rotData, n = T.codes.length, r = R.codes.length, m = n + r;
  const unpack = b64 => { const bin = atob(b64), o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; };
  const LL = unpack(R.LL), RR = unpack(R.RR), TT = unpack(R.TT), BB = unpack(R.BB);
  const codes = [...T.codes, ...R.codes.map(c => c + TURNED)];
  const right = new Float32Array(m * m), bottom = new Float32Array(m * m);
  const base = Int32Array.from(R.codes, c => T.index.get(c));      // twin k -> its flag's index
  for (let i = 0; i < n; i++) {
    right.set(T.right.subarray(i * n, i * n + n), i * m);
    bottom.set(T.bottom.subarray(i * n, i * n + n), i * m);
  }
  for (let k = 0; k < r; k++) {
    const a = n + k, ia = base[k];
    for (let j = 0; j < n; j++) {
      right[a * m + j] = LL[k * n + j] / 255;           // twin, then a flag on its right
      right[j * m + a] = RR[k * n + j] / 255;           // a flag, then the twin on its right
      bottom[a * m + j] = TT[k * n + j] / 255;
      bottom[j * m + a] = BB[k * n + j] / 255;
    }
    for (let l = 0; l < r; l++) {                       // two twins: as their flags, swapped
      const b = n + l, ib = base[l];
      right[a * m + b] = T.right[ib * n + ia];
      bottom[a * m + b] = T.bottom[ib * n + ia];
    }
  }
  return { codes, index: new Map(codes.map((c, i) => [c, i])), right, bottom };
}
const setCodes = () => DB.sets[opt.set];
/** a flag's dominant colour: the named colour covering most of it */
const DOMINANT = {};
for (const c of ALL_CODES) DOMINANT[c] = Object.entries(DB.flags[c].colors || { white: 1 }).sort((a, b) => b[1] - a[1])[0][0];
/** the colours some flag is mostly in, in palette order */
const COLOURS = Object.keys(PAL).filter(k => ALL_CODES.some(c => DOMINANT[c] === k));
// whole: only flags that fill their whole tile (no Nepal, no swallowtail or pennant)
// emoji: only flags that exist as emoji, and the mega flag also given as emoji text
const choice = { categories: [...DEFAULT_CATEGORIES], colours: [...COLOURS], whole: false, emoji: false };
const CHOICE_DEFAULTS = { categories: [...choice.categories], colours: [...COLOURS], whole: false, emoji: false };
/** categories, colours and "whole" from saved or shared settings; unknown names are dropped */
// the categories of links made before they were split up
const regionsIn = (...ps) => REGION_COUNTRIES.filter(p => ps.some(q => q === p || q === CONTINENT[p])).map(p => "regions-" + p);
const OLD_CATEGORIES = { countries: CONTINENTS, regions: regionsIn("europe").filter(k => k !== "regions-ru"), us: ["regions-us"],
  provinces: regionsIn("ca", "au", "br", "mx", "ar", "jp", "ru"), unrecognised: ["disputed", "micronations"],
  "regions-europe": regionsIn("europe"), "regions-americas": regionsIn("americas"), "regions-asia": regionsIn("asia"), "regions-oceania": regionsIn("oceania") };
function setChoice(c) {
  const cats = (c.categories || []).flatMap(k => OLD_CATEGORIES[k] || [k]).filter(k => CATEGORY_LABEL[k]);
  const cols = (c.colours || []).filter(k => COLOURS.includes(k));
  if (cats.length) choice.categories = cats;
  if (cols.length) choice.colours = cols;
  if (typeof c.whole === "boolean") choice.whole = c.whole;
  if (typeof c.emoji === "boolean") choice.emoji = c.emoji;
}
/* ------------------------------------------------------------------ emoji */
// The flags that exist as emoji (data/db.js, set "emoji"): a country or territory is its two
// regional indicator letters; England, Scotland and Wales are tag sequences; a few are their own.
const EMOJI_SET = new Set(DB.sets.emoji || []);
const EMOJI_OWN = {
  black: "\u{1F3F4}", white: "\u{1F3F3}\uFE0F", checkered: "\u{1F3C1}", triangular: "\u{1F6A9}",
  pirate: "\u{1F3F4}\u200D\u2620\uFE0F", rainbow: "\u{1F3F3}\uFE0F\u200D\u{1F308}",
  transgender: "\u{1F3F3}\uFE0F\u200D\u26A7\uFE0F",
};
const EMOJI_GAP = "\u2B1C";                 // a white square: a gap, or a made-up flag
function emojiOf(c) {
  if (!c || !EMOJI_SET.has(c)) return EMOJI_GAP;
  if (EMOJI_OWN[c]) return EMOJI_OWN[c];
  if (/^gb-(eng|sct|wls)$/.test(c))
    return "\u{1F3F4}" + [..."gb" + c.slice(3)].map(ch => String.fromCodePoint(0xE0000 + ch.charCodeAt(0))).join("") + "\u{E007F}";
  return [...c.toUpperCase()].map(ch => String.fromCodePoint(0x1F1E6 + ch.charCodeAt(0) - 65)).join("");
}
/** a grid of codes as emoji text, a line per row */
const emojiText = grid => grid.map(row => row.map(emojiOf).join("")).join("\n");
/** the flags of these categories, mostly in these colours, the same flag once */
const flagsOf = (categories, colours, whole = choice.whole, emoji = choice.emoji) =>
  oncePerFlag(ALL_CODES.filter(c => categories.includes(categoryOf(c)) && colours.includes(DOMINANT[c])
    && !(whole && DB.flags[c].shaped) && !(emoji && !EMOJI_SET.has(c))));
/** use the flags of the categories and colours chosen: registered as the flag set "choice:a+b|red+blue".
 *  The prefix keeps it apart from the sets of data/db.js: one category alone ("pride", "signals",
 *  "orgs", "historical") has the name of one of those, which holds other flags */
function applyChoice() {
  const cats = CATEGORIES.map(([k]) => k).filter(k => choice.categories.includes(k));
  const cols = COLOURS.filter(k => choice.colours.includes(k));
  const key = "choice:" + cats.join("+") + (cols.length < COLOURS.length ? "|" + cols.join("+") : "") + (choice.whole ? "|whole" : "") + (choice.emoji ? "|emoji" : "");
  if (!DB.sets[key]) DB.sets[key] = flagsOf(cats, cols);
  opt.set = key;
}
applyChoice();

const Fictional = MegaFlagFictional(core);
const name = c => DB.flags[c] ? DB.flags[c].name : Fictional.isFake(c) && Fictional.get(c) ? Fictional.get(c).name : c;

const adjCache = new Map(), weakCache = new Map(), tableCache = new Map();
/** the match score of every pair of sides (data/scores.js) */
function scoreTableOf() {
  if (!tableCache.has("all")) tableCache.set("all", core.unpackScoreTable(window.MEGAFLAG_SCORES));
  if (!rotData) return tableCache.get("all");
  if (!tableCache.has("turned")) tableCache.set("turned", turnedTable(tableCache.get("all")));
  return tableCache.get("turned");
}
/** score of side `side` of a against b (b beyond that side) */
const scoreOf = (a, side, b) => core.pairScore(scoreTableOf(), a, side, b);
/** a score as a percentage (no % sign): whole, except a score just under the threshold that would
 *  round up to it, which is shown with one decimal, rounded down (69.6, not 70) */
function pctText(v, t = opt.threshold) {
  const p = v * 100;
  return p < t && Math.round(p) >= t ? (Math.floor(p * 10) / 10).toFixed(1) : String(Math.round(p));
}
// Flags may touch where their sides score `threshold` (%) or more; a side with nothing that
// reaches it takes its best-scoring flags ("weak" matches), so that every side has a neighbour.
// With the upside-down option on (and its scores loaded), the flags' twins are in too.
// (not in emoji mode: an emoji cannot be turned)
const turning = () => opt.rotate && !!rotData && !choice.emoji;
function adjacency(set = opt.set, threshold = opt.threshold) {
  const key = set + "|" + threshold + (turning() ? "|turned" : "");
  if (!adjCache.has(key)) {
    const members = new Set(DB.sets[set]);
    if (turning()) for (const [, t] of twinsOf(DB.sets[set])) members.add(t);
    const { adj, weak } = core.scoreAdjacency(scoreTableOf(), members, threshold / 100);
    adjCache.set(key, adj); weakCache.set(key, weak);
  }
  return adjCache.get(key);
}
/** the weak matches ("a side b") of these settings */
function weakMatches(set = opt.set, threshold = opt.threshold) {
  adjacency(set, threshold);
  return weakCache.get(set + "|" + threshold + (turning() ? "|turned" : ""));
}

/* ------------------------------------------------------------------ images */
const imgPromises = new Map(), imgReady = new Map(), imgAt = new Map();
let canRead = null;                   // can pixels be read back? (not when opened from disk)
const fileOf = c => DB.flags[c].image || c;
// flags that are not 3:2 come as a tile where only plain background was widened or narrowed
const srcOf = c => `data/${DB.flags[c].tile ? "tiles" : "flags"}/${fileOf(c)}.png`;
function loadImg(c) {
  const file = fileOf(c);
  if (!imgPromises.has(file)) {
    imgPromises.set(file, new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        if (canRead === null) {
          try { const t = canvas(1, 1).getContext("2d"); t.drawImage(im, 0, 0, 1, 1); t.getImageData(0, 0, 1, 1); canRead = true; }
          catch (e) { canRead = false; }
        }
        imgReady.set(file, im);
        imgAt.set(file, performance.now());
        resolve(im);
      };
      im.onerror = () => reject(new Error("cannot load " + file));
      im.src = srcOf(c);
    }));
  }
  return imgPromises.get(file);
}
async function ensureImgs(codes) {
  await Promise.all([...new Set(codes)].filter(c => c && DB.flags[c]).map(c => loadImg(c).catch(() => null)));
}
/* crop transparent margins; shaped flags (Nepal) keep their proportions against the left side */
const geomCache = new Map();
function geom(c) {
  const file = fileOf(c);
  if (geomCache.has(file)) return geomCache.get(file);
  const im = imgReady.get(file);
  let g = { bx: 0, by: 0, bw: im.naturalWidth, bh: im.naturalHeight, shaped: !!DB.flags[c].shaped };
  if (canRead) {
    const W = im.naturalWidth, H = im.naturalHeight;
    const ctx = canvas(W, H).getContext("2d");
    ctx.drawImage(im, 0, 0);
    const a = ctx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (a[(y * W + x) * 4 + 3] >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 >= 0) g = { ...g, bx: x0, by: y0, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
  }
  geomCache.set(file, g);
  return g;
}
function drawFitted(ctx, c, x, y, w, hgt) {
  const im = imgReady.get(fileOf(c));
  if (!im) return;
  const g = geom(c);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  const ww = g.shaped ? Math.min(w, Math.round(g.bw * hgt / g.bh)) : w;
  if (isTurned(c)) {                    // upside down: turned about the tile's centre
    ctx.save(); ctx.translate(x + w, y + hgt); ctx.rotate(Math.PI);
    ctx.drawImage(im, g.bx, g.by, g.bw, g.bh, 0, 0, ww, hgt);
    ctx.restore();
  } else ctx.drawImage(im, g.bx, g.by, g.bw, g.bh, x, y, ww, hgt);
}
/** One flag tile; its image must be loaded (ensureImgs). */
function drawFlag(ctx, c, x, y, w, hgt) {
  if (Fictional.isFake(c)) { Fictional.draw(ctx, c, x, y, w, hgt); return; }
  drawFitted(ctx, c, x, y, w, hgt);
}

/** The mega flag on a canvas: tile width tw, gaps in light grey, filled-in flags outlined. */
async function renderMega(grid, tw, scale, filled) {
  const rows = grid.length, cols = grid[0].length, th = Math.round(tw * 2 / 3);
  const codes = grid.flat().filter(Boolean).map(c => Fictional.isFake(c) ? Fictional.baseCode(c) : c).filter(Boolean);
  await ensureImgs(codes);
  const cv = canvas(Math.round(cols * tw * scale), Math.round(rows * th * scale));
  const ctx = cv.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = GAP; ctx.fillRect(0, 0, cols * tw, rows * th);
  grid.forEach((row, y) => row.forEach((c, x) => { if (c) drawFlag(ctx, c, x * tw, y * th, tw, th); }));
  if (filled && opt.marks) {
    // dashed outline on what was filled in: dark = made up, orange = made up with approximate
    // edges, green = a flag of the mega flag used again
    const dash = Math.max(2, tw / 30);
    ctx.lineWidth = Math.max(1.5, tw / 75);
    grid.forEach((row, y) => row.forEach((c, x) => {
      const reused = filled.reusedAt.has(y + "," + x);
      if (!Fictional.isFake(c) && !reused) return;
      const i = ctx.lineWidth;
      const dark = reused ? "rgba(30,140,70,.95)" : Fictional.get(c).exact ? "rgba(20,33,61,.95)" : "rgba(244,114,48,.95)";
      for (const [colour, offset] of [[dark, 0], ["rgba(255,255,255,.95)", dash]]) {
        ctx.setLineDash([dash, dash]); ctx.lineDashOffset = offset; ctx.strokeStyle = colour;
        ctx.strokeRect(x * tw + i, y * th + i, tw - 2 * i, th - 2 * i);
      }
    }));
    ctx.setLineDash([]);
  }
  return cv;
}

/* ------------------------------------------------------------------ workers */
const WORKER_SRC = MegaFlagCore.toString() + "\n(" + MegaFlagWorkerMain.toString() + ")(self);";
let workerUrl = null;
function makeWorker() {
  try {
    if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    return new Worker(workerUrl);
  } catch (e) {
    return new InlineWorker();     // no Web Workers: run on the page
  }
}
function InlineWorker() {
  const inner = { postMessage: d => setTimeout(() => this.onmessage && this.onmessage({ data: d })) };
  MegaFlagWorkerMain(inner);
  this.postMessage = d => setTimeout(() => inner.onmessage && inner.onmessage({ data: d }));
  this.terminate = () => { this.onmessage = null; inner.onmessage = null; };
}
function runPool(nWorkers, cfg, adj, starts, hooks) {
  let next = 0, done = 0, globalBest = 0, finished = false;
  const workers = [];
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  const finish = ok => { if (finished) return; finished = true; workers.forEach(w => w.terminate()); resolve(ok); };
  const fail = msg => { if (finished) return; finished = true; workers.forEach(w => w.terminate()); reject(new Error(msg)); };
  const assign = w => {
    if (finished || next >= starts.length) return;
    const id = next++;
    w.postMessage({ type: "search", id, start: starts[id], globalBest, live: hooks.live });
  };
  const n = Math.max(1, Math.min(nWorkers, starts.length));
  for (let k = 0; k < n; k++) {
    const w = makeWorker();
    w.onmessage = e => {
      const m = e.data;
      if (finished) return;
      if (m.type === "ready") assign(w);
      else if (m.type === "snap") hooks.onSnap(k, m);
      else if (m.type === "improve") { globalBest = Math.max(globalBest, m.score); hooks.onImprove(m, k); }
      else if (m.type === "best") globalBest = Math.max(globalBest, m.score);
      else if (m.type === "result") {
        done++;
        globalBest = Math.max(globalBest, m.res.score);
        hooks.onResult(m.id, m.res);
        if (done === starts.length) finish(true); else assign(w);
      } else if (m.type === "error") fail(m.message);
    };
    w.onerror = ev => fail(ev.message || "worker error");
    w.postMessage({ type: "init", cfg, adj });
    workers.push(w);
  }
  return { promise, stop: () => finish(false) };
}

/* ------------------------------------------------------------------ the intro */
// Before the first mega flag: every flag of the set on 5 rows, in a 5 × 5 window, in the order of their average
// colour, sliding from left to right until a mega flag is made.
const intro = { on: false, raf: 0, cv: null, order: [], colour: new Map() };
/** a flag's average colour, from its small grid of palette colours: [r, g, b] */
function averageColour(c) {
  const letters = Object.fromEntries(Object.entries(DB.letters).map(([n, l]) => [l, n]));
  const sum = [0, 0, 0];
  let k = 0;
  for (const row of DB.flags[c].grid) for (const ch of row) {
    const col = PAL[letters[ch]];
    if (!col) continue;
    for (let i = 0; i < 3; i++) sum[i] += col[i];
    k++;
  }
  return k ? sum.map(v => Math.round(v / k)) : [200, 200, 200];
}
/** colourful flags round the colour wheel from blue (210°: sky blue included), then the greyish
 *  ones from white to black */
function colourOrder(codes) {
  const key = c => {
    const [r, g, b] = intro.colour.get(c).map(v => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let hue = 0;
    if (d) hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return s < 0.18 || l < 0.12 ? [1, -l] : [0, (hue - 3.5 + 6) % 6];
  };
  const keys = new Map(codes.map(c => [c, key(c)]));
  return [...codes].sort((a, b) => keys.get(a)[0] - keys.get(b)[0] || keys.get(a)[1] - keys.get(b)[1]);
}
function startIntro() {
  const codes = setCodes().filter(c => DB.flags[c] && !DB.flags[c].shaped);
  for (const c of codes) if (!intro.colour.has(c)) intro.colour.set(c, averageColour(c));
  intro.order = colourOrder(codes);
  intro.on = true;
  intro.cv = canvas(1, 1);
  intro.cv.className = "intro";
  $("#stage").replaceChildren(intro.cv);
  // the strip starts moving once the flags first in view are in (or after 2.5 s); until then and
  // for any flag still loading, a block of its average colour, the image fading in over it
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  intro.still = still;
  intro.t0 = null;
  const first = ensureImgs(intro.order.slice(0, 60));
  const go = () => { if (intro.t0 === null) intro.t0 = performance.now(); };
  first.then(go); setTimeout(go, 2500);
  ensureImgs(intro.order);
  const frame = now => {
    if (!intro.on) return;
    drawIntro(still || intro.t0 === null ? 0 : (now - intro.t0) / 1000);
    if (!still) intro.raf = requestAnimationFrame(frame);
  };
  intro.raf = requestAnimationFrame(frame);
  if (still) {
    addEventListener("resize", () => intro.on && drawIntro(0));
    first.then(() => intro.on && drawIntro(0));
    ensureImgs(intro.order).then(() => intro.on && drawIntro(0));
  }
}
function drawIntro(secs) {
  // a window of 5 × 5 flags, the size a 5 × 5 mega flag is drawn at, the strip sliding through it
  const ROWS = 5, COLS = 5, stage = $("#stage"), cv = intro.cv, order = intro.order, now = performance.now();
  const avail = Math.max(stage.clientWidth, 260), maxH = Math.max(220, innerHeight * 0.62);
  const tw = Math.max(30, Math.min(160, Math.floor(avail / COLS), Math.floor(maxH / ROWS * 1.5)));
  const th = Math.round(tw * 2 / 3), W = COLS * tw, H = ROWS * th;
  const dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = GAP; ctx.fillRect(0, 0, W, H);
  // column j holds flags 5j to 5j+4, counted round the list: the first flag comes right after
  // the last, with no gap. The first (blue) column starts at the right edge and the strip moves
  // right, each next column following in from the left
  const n = order.length;
  if (!n) return;
  const moved = secs * tw * 0.45;
  const jFrom = Math.floor(moved / tw) - 1, jTo = Math.floor((moved + W) / tw) + 1;
  for (let j = jFrom; j <= jTo; j++) {
    const x = W + moved - (j + 1) * tw;
    if (x + tw <= 0 || x >= W) continue;
    for (let i = 0; i < ROWS; i++) {
      const c = order[((j * ROWS + i) % n + n) % n];
      const at = imgAt.get(fileOf(c)), fade = intro.still || at === undefined ? 1 : Math.min(1, (now - at) / 350);
      if (!imgReady.get(fileOf(c)) || fade < 1) { ctx.fillStyle = `rgb(${intro.colour.get(c).join(",")})`; ctx.fillRect(x, i * th, tw, th); }
      if (imgReady.get(fileOf(c))) { ctx.globalAlpha = fade; drawFitted(ctx, c, x, i * th, tw, th); ctx.globalAlpha = 1; }
    }
  }
}
function stopIntro() {
  if (!intro.on) return;
  intro.on = false;
  cancelAnimationFrame(intro.raf);
}

/* ------------------------------------------------------------------ making a mega flag */
// At most this many layouts are listed: those at least as alike (core.layoutSimilarity) as a
// limit chosen for it count as one, and only the better of them is listed
const MAX_LAYOUTS = 100;
let run = null;          // the current or last search
// show.base: the grid on the page (before gaps are filled); show.hand: the pinned cells ("x,y"),
// whose flags stay where they are when a new mega flag is made
const show = { grid: null, base: null, filled: null, cv: null, tw: 0, hand: new Set() };
/** the pinned flags still on the grid and in the flag set: [[x, y, code], ...] */
function pinned() {
  const out = [], set = new Set(setCodes());
  for (const key of show.hand) {
    const [x, y] = key.split(",").map(Number), c = show.base && show.base[y] && show.base[y][x];
    if (c && set.has(unturned(c)) && (!isTurned(c) || turning())) out.push([x, y, c]);
  }
  return out;
}
/** the big button says what it will do */
function updateGo() {
  const n = pinned().length, empty = !setCodes().length;
  // no category chosen (or none with the colours chosen): nothing to make a mega flag with
  $("#go").disabled = empty;
  $("#go-label").textContent = empty ? "Choose some flags first"
    : n ? `Make a mega flag around your ${n} pinned flag${n > 1 ? "s" : ""}` : "Make a mega flag";
  $("#unpin").hidden = !show.hand.size;
  // another search on top of this one, while a bigger mega flag may exist
  $("#more").hidden = !(run && run.ties && run.ties.length && !run.edited && !run.complete && !run.pool && run.score < show.base.length * show.base[0].length);
}

function searchConfig() {
  const cfg = {
    mode: opt.nolimit ? "center" : "rect", search: "bnb", rect_anchor: "free",
    max_rows: opt.nolimit ? null : opt.rows, max_cols: opt.nolimit ? null : opt.cols,
    max_states: null, max_flags: null, reuse_flags: false, prune: true, group_flags: true,
    find_ties: true, random_order: true, seed: Math.floor(Math.random() * 2 ** 31),
    flag_set: opt.set,
    threshold: opt.threshold,
  };
  // the scores of the pairs that may touch, for the search to prefer the best ones
  const adj = adjacency(cfg.flag_set, cfg.threshold), scores = {};
  for (const a of Object.keys(adj)) {
    for (const b of adj[a].right) scores[`${a} right ${b}`] = scoreOf(a, "right", b);
    for (const b of adj[a].bottom) scores[`${a} bottom ${b}`] = scoreOf(a, "bottom", b);
  }
  cfg.scores = scores;
  if (turning()) cfg.twins = twinsOf(setCodes());
  return cfg;
}
function setStatus(html) { $("#status").innerHTML = html; }

/** keep: search again with the same settings and keep the bigger of the two results */
async function make({ keep = false, noUndo = false } = {}) {
  if (!setCodes().length) return;                               // no flag chosen
  if (run && run.pool) run.pool.stop();
  const prev = keep && run && run.ties && run.ties.length ? run : null;
  if (run && show.base && !intro.on && !noUndo) pushUndo();
  stopIntro();
  if (opt.rotate && !rotData) {
    setStatus("Loading the upside-down scores…");
    try { await loadRot(); } catch (e) { setStatus(esc(e.message)); return; }
  }
  const cfg = searchConfig();
  // pinned flags stay where they are; the search fills the grid around them
  const fixed = pinned().length ? pinned() : null;
  if (fixed) {
    const rows = opt.nolimit ? show.base.length : opt.rows, cols = opt.nolimit ? show.base[0].length : opt.cols;
    Object.assign(cfg, { mode: "rect", max_rows: rows, max_cols: cols, fixed });
    show.hand = new Set(fixed.map(([x, y]) => x + "," + y));
  } else show.hand = new Set();
  const adj = adjacency(cfg.flag_set, cfg.threshold);
  const probe = new core.MegaFlagSearch(cfg, adj);
  // a mega flag started from a flag upside down is one started from a flag the right way up,
  // turned as a whole: starting from the flags the right way up is enough
  const starts = fixed ? [fixed[0][2]] : opt.start && adj[opt.start] ? [opt.start] : probe.defaultStarts().filter(c => !isTurned(c));
  const watching = opt.watch;
  const workers = fixed || (watching && opt.slow > 0) ? 1 : Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) / 2) || 1));
  const budget = opt.time;
  // the time is shared by the start flags; each gets its turn on one of the workers
  cfg.time_limit = Math.max(0.05, budget * workers / starts.length);
  const me = run = { cfg, starts, results: new Array(starts.length), ties: [], tie: 0, best: null, done: 0, t0: performance.now(), budget, fixed: fixed ? fixed.length : 0, prev };
  closePicker();
  show.filled = null;
  $("#go").hidden = true; $("#stop").hidden = false;
  $("#actions").hidden = true;
  $("#progress").hidden = false;
  $("#watch").hidden = !watching;
  watch.view = null;
  setStatus("Searching…");
  const tick = setInterval(() => progress(me), 200);
  const deadline = setTimeout(() => { me.timedOut = true; if (me.pool) me.pool.stop(); }, (budget + 1) * 1000 + 500);
  me.pool = runPool(workers, cfg, adj, starts, {
    live: { interval: watching ? 80 : 1e9, delay: watching ? opt.slow : 0 },
    onSnap: (k, m) => { if (k === 0 && watching) { watch.snap = m.snap; drawWatchSoon(); } },
    onImprove: (m, k) => {
      if (!me.best || m.score > me.best.score) me.best = m;
      // the grid follows the start flags searched by the first worker: each time the one being
      // searched finds a mega flag with more flags, and the first one of each new start flag
      if (k !== 0) return;
      me.shown = m;
      showPlacements();
    },
    onResult: (id, res) => { me.results[id] = res; me.done++; },
  });
  let ok;
  try { ok = await me.pool.promise; }
  catch (e) { setStatus("Something went wrong: " + esc(e.message)); ok = null; }
  clearInterval(tick); clearTimeout(deadline);
  if (run !== me) return;
  me.pool = null;
  $("#go").hidden = false; $("#stop").hidden = true;
  $("#progress").hidden = true;
  updateGo();
  if (ok === null) return;
  finishRun(me, ok);
}
function progress(me) {
  const secs = (performance.now() - me.t0) / 1000;
  $("#progress").firstElementChild.style.width = Math.min(100, Math.max(me.done / me.starts.length, secs / me.budget) * 100) + "%";
  const s = me.shown;
  setStatus(`Searching…${s ? ` from ${esc(name(s.start))}: <b>${s.score}</b>` : ""}${me.best ? ` · best <b>${me.best.score}</b>` : ""}`);
}
function finishRun(me, ok) {
  const done = me.results.filter(Boolean);
  if (!done.length && !me.best) {
    if (me.prev) { run = me.prev; showTie(); return; }
    setStatus("Stopped before anything was found."); return;
  }
  const bestScore = Math.max(me.best ? me.best.score : 0, ...done.map(r => r.score));
  // every distinct mega flag with the best score, from all start flags. Flags that could swap
  // places do not make another layout: each flag is compared by its neighbours on the sides
  // where it touches another flag (a side on the edge or next to a gap does not count), so two
  // flags with the same neighbours on those sides are the same there.
  const exact = adjacency(me.cfg.flag_set, me.cfg.threshold);
  const sideSig = new Map();
  const sigOf = (c, s) => {
    const k = c + " " + s;
    if (!sideSig.has(k)) sideSig.set(k, exact[c] ? [...new Set(exact[c][s])].sort().join(",") : c);
    return sideSig.get(k);
  };
  const canon = pl => {
    const at = new Set(pl.map(([x, y]) => x + "," + y));
    return pl.map(([x, y, c]) => [x, y, core.SIDES.map(s => at.has(x + STEP[s][0] + "," + (y + STEP[s][1])) ? sigOf(c, s) : "").join("|")]);
  };
  const seen = new Set(), all = [];
  for (const r of done) {
    if (r.score !== bestScore) continue;
    for (const pl of r.alts || [r.placements]) {
      const k = core.placementKey(canon(pl));
      if (!seen.has(k)) { seen.add(k); all.push(pl); }
    }
  }
  // the layouts whose joins score best first; a layout too much like a better one already
  // listed is left out (core.layoutSimilarity, interchangeable flags counting as the same)
  const pen = new Map(all.map(pl => [pl, core.layoutPenalty(pl, scoreOf)]));
  all.sort((a, b) => pen.get(a) - pen.get(b));
  const group = new Map();
  for (const g of core.flagGroups(exact, Object.keys(exact))) for (const c of g) group.set(c, g[0]);
  const keyOf = c => group.get(c) || c, parts = all.map(pl => core.layoutParts(pl, keyOf));
  // the similarity limit adapts: the highest (in steps of 5%) that lists MAX_LAYOUTS at most
  const pick = limit => {
    const kept = [];
    for (let i = 0; i < all.length; i++) {
      if (kept.some(k => core.partsSimilarity(parts[k], parts[i]) >= limit)) continue;
      kept.push(i);
      if (kept.length > MAX_LAYOUTS) return null;     // too many at this limit
    }
    return kept;
  };
  // binary search over 5%, 10% ... 95% (a lower limit lists fewer layouts)
  let kept = all.length <= MAX_LAYOUTS ? all.map((_, i) => i) : null;
  if (!kept) {
    let lo = 1, hi = 19;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, k = pick(mid / 20);
      if (k) { kept = k; me.similarLimit = mid / 20; lo = mid + 1; } else hi = mid - 1;
    }
  }
  me.ties = (kept || all.map((_, i) => i).slice(0, MAX_LAYOUTS)).map(i => all[i]);
  if (!me.ties.length && me.best) me.ties.push(me.best.placements);
  me.score = bestScore;
  me.complete = ok && done.length === me.starts.length && done.every(r => r.complete);
  me.stopped = !ok && !me.timedOut;          // the Stop button, not the time running out
  me.tie = 0;
  // "Keep searching": the bigger of the two results stays, with the time of both
  const p = me.prev;
  me.prev = null;
  if (p) {
    if (me.score > p.score) me.budget += p.budget;
    else {
      p.budget += me.budget;
      if (me.score === p.score && me.complete) p.complete = true;
      p.note = me.stopped ? "" : "another search found nothing bigger";
      run = p;
    }
  }
  showTie();
  document.dispatchEvent(new Event("megaflag:run"));
}
function gridOf(placements) {
  const cfg = run.cfg;
  const rows = cfg.mode === "rect" ? cfg.max_rows : Math.max(...placements.map(p => p[1])) + 1;
  const cols = cfg.mode === "rect" ? cfg.max_cols : Math.max(...placements.map(p => p[0])) + 1;
  // never smaller than the mega flag itself
  const w = Math.max(...placements.map(p => p[0])) + 1, hh = Math.max(...placements.map(p => p[1])) + 1;
  return core.toGrid({ rows: Math.max(rows, hh), cols: Math.max(cols, w), placements });
}
// (only while the search runs: a redraw queued just before it ends must not cover the result)
const showPlacements = rafThrottle(() => { if (run && run.pool && run.shown) drawStage(gridOf(run.shown.placements), null); });
function showTie() {
  const me = run, n = me.ties.length;
  show.filled = null;
  me.edited = false;
  show.base = gridOf(me.ties[me.tie]);
  drawStage(show.base, null);
  $("#actions").hidden = false; $("#hint").hidden = false;
  $("#ties").hidden = n < 2;
  $("#tie-label").textContent = `layout ${me.tie + 1} of ${n}`;
  $("#fill").textContent = "Fill the gaps";
  $("#fill").hidden = !show.grid.flat().some(c => !c);
  updateGo();
  describe();
}
function describe() {
  const me = run, g = show.base, rows = g.length, cols = g[0].length;
  const pct = v => Math.round(v * 100) + "%";
  const joinText = (joins, t) => {
    if (!joins.length) return "";
    const weak = joins.filter(v => v < t / 100).length;
    // the weak joins: a button that shows (or hides) them on the mega flag
    return ` · joins ${pct(joins.reduce((a, v) => a + v, 0) / joins.length)} on average` +
      (weak ? ` · <button type="button" class="note" data-act="marks" title="${opt.marks ? "hide the marks" : "mark them on the mega flag"}">${weak} below ${t}%${opt.marks ? " (marked)" : ""}</button>` : "");
  };
  if (me.edited) {
    const n = g.flat().filter(Boolean).length, p = pinned().length;
    if (!n) { setStatus(`Empty ${rows} × ${cols} grid: click a cell to place a flag.`); return; }
    setStatus(`<b>${n} flag${n === 1 ? "" : "s"}</b> · ${rows} × ${cols}${p ? ` · ${p} pinned` : ""}` +
      joinText(core.joinScores(placementsOf(g), scoreOf).map(j => j[3]), opt.threshold) + fillText());
    return;
  }
  const full = me.score === rows * cols;
  let text = `<b>${me.score} flag${me.score === 1 ? "" : "s"}</b> · ${rows} × ${cols}${me.fixed ? ` · around ${me.fixed} pinned` : ""}`;
  if (me.stopped) text += " · stopped";
  else if (!full && me.complete) text += " · the most possible";
  else if (!full) text += ` · best in ${me.budget >= 60 ? `${+(me.budget / 60).toFixed(1)} min` : `${me.budget} s`}${me.note ? ` (${me.note})` : ""}`;
  text += joinText(core.joinScores(me.ties[me.tie], scoreOf).map(j => j[3]), me.cfg.threshold);
  setStatus(text + fillText());
}
function fillText() {
  const f = show.filled;
  let text = "";
  if (f) {
    const made = f.result.fakes.length, approx = f.result.fakes.filter(id => !Fictional.get(id).exact).length;
    const reused = f.result.reused.filter(u => f.inSearch.has(u.code)).length;
    const parts = [];
    if (reused) parts.push(`${reused} used again`);
    if (made) parts.push(`${made} made up${approx ? ` (${approx} rough)` : ""}`);
    if (parts.length) text += `<br>Gaps filled: ${parts.join(", ")}.`;
    if (f.added.length) text += ` <span class="note">${esc(f.added.map(name).join(", "))} also fit${f.added.length > 1 ? "" : "s"} a gap: a longer search may find a bigger mega flag.</span>`;
    if (f.result.unfilled.length) text += ` ${f.result.unfilled.length} gap${f.result.unfilled.length > 1 ? "s" : ""} could not be filled.`;
  }
  return text;
}

/* the mega flag on the page */
/** emoji mode: the mega flag on the page as emoji text, to copy */
function showEmoji() {
  const box = $("#emoji-out"), g = show.grid;
  box.hidden = !choice.emoji || !g || !g.flat().some(Boolean);
  if (!box.hidden) $("#emoji-text").textContent = emojiText(g);
  $("#emoji-windows").hidden = !/Windows/.test(navigator.userAgent);
}
async function drawStage(grid, filled) {
  show.grid = grid;
  showEmoji();
  const stage = $("#stage");
  const rows = grid.length, cols = grid[0].length;
  const avail = Math.max(stage.clientWidth, 260);
  const maxH = Math.max(220, innerHeight * 0.62);
  // on touch screens a cell stays big enough to tap: the stage scrolls sideways instead
  const minTw = matchMedia("(pointer: coarse)").matches ? 48 : 12;
  const tw = Math.max(minTw, Math.min(160, Math.floor(avail / cols), Math.floor(maxH / rows * 1.5)));
  const token = show.token = {};
  const cv = await renderMega(grid, tw, devicePixelRatio || 1, filled);
  if (show.token !== token) return;
  cv.style.width = cols * tw + "px";
  cv.className = "mega";
  const hadFocus = show.cv && document.activeElement === show.cv;
  show.hl = h("div", { class: "cell-hl", hidden: true });          // the cell being changed
  show.jl = h("div", { class: "join-hl", hidden: true });          // the weakest join of a cell
  stage.replaceChildren(cv, show.hl, show.jl);
  show.cv = cv; show.tw = tw;
  // keyboard: the grid takes the focus; arrows move, Enter changes, P pins, Delete removes
  cv.tabIndex = 0;
  cv.setAttribute("role", "application");
  cv.setAttribute("aria-label", "Mega flag. Arrow keys move between cells, Enter changes the flag, P pins it, Delete removes it.");
  if (!show.focus || show.focus[0] >= cols || show.focus[1] >= rows) show.focus = [0, 0];

  // a blue dot on the flags placed by hand (not in the downloaded image)
  if (show.hand.size && !filled) {
    const ctx = cv.getContext("2d"), th = Math.round(tw * 2 / 3), r = Math.max(3, tw / 18);
    for (const key of show.hand) {
      const [x, y] = key.split(",").map(Number);
      if (!grid[y] || !grid[y][x]) continue;
      ctx.beginPath(); ctx.arc(x * tw + r + 4, y * th + r + 4, r, 0, 2 * Math.PI);
      ctx.fillStyle = "#1f6fd1"; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "#fff"; ctx.stroke();
    }
  }
  if (!filled) {
    // a faint outline on empty cells, so that they can be found and clicked
    const ctx = cv.getContext("2d"), th = Math.round(tw * 2 / 3);
    ctx.strokeStyle = "rgba(20,33,61,.22)"; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    grid.forEach((row, y) => row.forEach((c, x) => { if (!c) ctx.strokeRect(x * tw + 3.5, y * th + 3.5, tw - 7, th - 7); }));
    ctx.setLineDash([]);
  }
  hideTip();
  // joins below the threshold: a short dashed orange mark across the border (not in the downloaded image)
  if (run && run.cfg && opt.marks) {
    const t = (run.edited ? opt.threshold : run.cfg.threshold) / 100;
    const ctx = cv.getContext("2d"), th = Math.round(tw * 2 / 3), len = th * 0.5, lw = Math.max(2, tw / 40);
    ctx.lineWidth = lw; ctx.setLineDash([lw * 1.6, lw * 1.2]);
    grid.forEach((row, y) => row.forEach((c, x) => {
      if (!c || Fictional.isFake(c)) return;
      const r = row[x + 1], b = grid[y + 1] && grid[y + 1][x];
      const marks = [];
      if (r && !Fictional.isFake(r) && scoreOf(c, "right", r) < t) marks.push([(x + 1) * tw, y * th + (th - len) / 2, (x + 1) * tw, y * th + (th + len) / 2]);
      if (b && !Fictional.isFake(b) && scoreOf(c, "bottom", b) < t) marks.push([x * tw + (tw - len) / 2, (y + 1) * th, x * tw + (tw + len) / 2, (y + 1) * th]);
      for (const [x0, y0, x1, y1] of marks) {
        for (const [col, off] of [["#fff", 0], ["#e07b12", lw * 1.4]]) {
          ctx.strokeStyle = col; ctx.lineDashOffset = off; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
      }
    }));
    ctx.setLineDash([]);
  }
  cv.addEventListener("click", ev => {
    if (run && run.pool) return;           // not while searching
    const r = cv.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * cols), y = Math.floor((ev.clientY - r.top) / r.height * rows);
    show.focus = [x, y];
    openPicker(x, y);
  });
  cv.addEventListener("mousemove", ev => {
    const r = cv.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * cols), y = Math.floor((ev.clientY - r.top) / r.height * rows);
    const c = grid[y] && grid[y][x];
    showWeakestJoin(grid, x, y);
    if (!c) { showTip('<span class="tt-muted">empty: click to place a flag</span>', ev); return; }
    if (Fictional.isFake(c)) {
      const f = Fictional.get(c);
      showTip(`<b>Made-up flag</b><br>${esc(f.kind)}<br><span class="tt-muted">${f.exact ? "matches all its neighbours" : "its edges roughly match its neighbours"}</span>`, ev);
    } else if (filled && filled.reusedAt.has(y + "," + x)) {
      showTip(`<b>${esc(name(c))}</b>${joinsTip(grid, x, y)}<br><span class="tt-muted">${filled.inSearch.has(c) ? "used again to fill a gap" : "fills a gap; the search did not use it"}</span>`, ev);
    } else showTip(`<b>${esc(name(c))}</b>${joinsTip(grid, x, y)}<br><span class="tt-muted">${show.hand.has(x + "," + y) ? "pinned · " : ""}click to change or pin</span>`, ev);
  });
  cv.addEventListener("mouseleave", () => { hideTip(); show.jl.hidden = true; });
  cv.addEventListener("focus", () => { if (!(run && run.pool)) focusCell(...show.focus); });
  cv.addEventListener("blur", () => { if ($("#picker").hidden) show.hl.hidden = true; });
  cv.addEventListener("keydown", ev => {
    if (run && run.pool) return;
    let [x, y] = show.focus;
    const g = show.base;
    if (ev.key === "ArrowLeft") x = Math.max(0, x - 1);
    else if (ev.key === "ArrowRight") x = Math.min(cols - 1, x + 1);
    else if (ev.key === "ArrowUp") y = Math.max(0, y - 1);
    else if (ev.key === "ArrowDown") y = Math.min(rows - 1, y + 1);
    else if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openPicker(x, y, { keyboard: true }); return; }
    else if ((ev.key === "p" || ev.key === "P") && !ev.ctrlKey && !ev.metaKey) { if (g[y][x]) togglePinAt(x, y); return; }
    else if (ev.key === "Delete" || ev.key === "Backspace") { if (g[y][x]) { ev.preventDefault(); setCell(x, y, null); } return; }
    else return;
    ev.preventDefault();
    focusCell(x, y);
  });
  if (hadFocus) cv.focus({ preventScroll: true });
}
/** the cell (x, y) of the mega flag on the page, in CSS pixels relative to the stage */
function cellBox(x, y) {
  const cv = show.cv, tw = show.tw, th = Math.round(tw * 2 / 3);
  return { left: cv.offsetLeft + x * tw, top: cv.offsetTop + y * th, width: tw, height: th };
}
/** outline a cell (the keyboard's cell, or the one the picker changes) */
function outlineCell(x, y) {
  if (!show.hl) return;
  const b = cellBox(x, y);
  Object.assign(show.hl.style, { left: b.left + "px", top: b.top + "px", width: b.width + "px", height: b.height + "px" });
  show.hl.hidden = false;
}
function focusCell(x, y) {
  show.focus = [x, y];
  outlineCell(x, y);
  const c = show.base && show.base[y] && show.base[y][x];
  $("#announce").textContent = `Row ${y + 1}, column ${x + 1}: ${c ? name(c) : "empty"}${show.hand.has(x + "," + y) ? ", pinned" : ""}.`;
}
/** the scores of a cell's joins with its real neighbours: [[side, score], ...] */
function cellJoins(grid, x, y) {
  const c = grid[y] && grid[y][x], out = [];
  if (!c || Fictional.isFake(c)) return out;
  for (const s of SIDES) {
    const n = grid[y + STEP[s][1]] && grid[y + STEP[s][1]][x + STEP[s][0]];
    if (n && !Fictional.isFake(n)) out.push([s, scoreOf(c, s, n)]);
  }
  return out;
}
const joinThreshold = () => run && run.cfg && !run.edited ? run.cfg.threshold : opt.threshold;
function joinsTip(grid, x, y) {
  const joins = cellJoins(grid, x, y), t = joinThreshold();
  if (!joins.length) return "";
  return '<br><span class="tt-joins">' + joins.map(([s, v]) => {
    const txt = `${SIDE_ARROW[s]} ${pctText(v, t)}`;
    return v < t / 100 ? `<span class="tt-weak">${txt}</span>` : txt;
  }).join(" · ") + "</span>";
}
/** a bar on the weakest join of the cell under the pointer: orange when below the threshold */
function showWeakestJoin(grid, x, y) {
  const jl = show.jl;
  if (!jl) return;
  const joins = cellJoins(grid, x, y);
  if (!joins.length) { jl.hidden = true; return; }
  const [s, v] = joins.reduce((a, b) => b[1] < a[1] ? b : a);
  const b = cellBox(x, y), w = Math.max(4, Math.round(show.tw / 28));
  const vertical = s === "left" || s === "right";
  const len = (vertical ? b.height : b.width) * 0.6;
  const pos = vertical
    ? { left: b.left + (s === "right" ? b.width : 0) - w / 2, top: b.top + (b.height - len) / 2, width: w, height: len }
    : { left: b.left + (b.width - len) / 2, top: b.top + (s === "bottom" ? b.height : 0) - w / 2, width: len, height: w };
  for (const k of Object.keys(pos)) jl.style[k] = pos[k] + "px";
  jl.style.background = v < joinThreshold() / 100 ? "#e07b12" : "#2e9e5b";
  jl.hidden = false;
}

async function fillGaps({ again = false } = {}) {
  if (!again) pushUndo(show.filled ? "Filling removed" : "Gaps filled");
  if (show.filled) { show.filled = null; drawStage(show.base, null); $("#fill").textContent = "Fill the gaps"; describe(); return; }
  const btn = $("#fill");
  btn.disabled = true;
  const grid = show.base;
  let profiles = true;
  try { await loadProfiles(); } catch (e) { profiles = false; }     // without them no flag can be made up
  btn.textContent = "Filling…";
  let result;
  try {
    result = await Fictional.fillGaps(grid, {
      simplicity: opt.simplicity, cantons: opt.cantons, threshold: run.cfg.threshold / 100,
      profileOf: profiles ? (c, s) => profileOf(c, s) : null,
      real: { codes: DB.sets[run.cfg.flag_set], reuse: true,
              fits: (c, side, nb) => adjacency(run.cfg.flag_set, run.cfg.threshold)[c][side].includes(nb) },
      edgesOf: c => edgesOf(c, LEVEL), gridOf: c => FLAGS[c] && FLAGS[c].grid,
    }, (n, t) => { btn.textContent = `Filling… ${n}/${t}`; });
  } catch (e) {
    // never leave the button disabled: say what went wrong and allow another try
    console.error(e);
    btn.disabled = false;
    btn.textContent = "Fill the gaps";
    describe();
    setStatus($("#status").innerHTML + `<br><span class="note">The gaps could not be filled: ${esc(String(e && e.message || e))}. If the page was just updated, reload it with Ctrl+Shift+R.</span>`);
    return;
  }
  btn.disabled = false;
  const inSearch = new Set(grid.flat().filter(Boolean));
  show.filled = {
    result, inSearch,
    reusedAt: new Set(result.reused.map(u => u.y + "," + u.x)),
    added: [...new Set(result.reused.map(u => u.code).filter(c => !inSearch.has(c)))],
  };
  btn.textContent = "Remove the filling";
  await drawStage(result.grid, show.filled);
  describe();
}

/** the mega flag as a PNG; with names, a key under it names the flags row by row */
async function megaPng(withNames) {
  const grid = show.grid, tw = 300, mega = await renderMega(grid, tw, 1, show.filled);
  if (!withNames) return mega;
  const W = mega.width, font = Math.max(18, Math.round(tw / 13)), lh = Math.round(font * 1.45), pad = Math.round(font * 1.2);
  const ctx0 = canvas(1, 1).getContext("2d");
  ctx0.font = `${font}px system-ui, sans-serif`;
  const lines = [];
  grid.forEach((row, y) => {
    const words = row.map(c => !c ? "(empty)" : Fictional.isFake(c) ? "(made up)" : name(c));
    let line = `Row ${y + 1}: `;
    for (let i = 0; i < words.length; i++) {
      const piece = words[i] + (i < words.length - 1 ? " · " : "");
      if (ctx0.measureText(line + piece).width > W - 2 * pad && line.trim()) { lines.push(line); line = "    "; }
      line += piece;
    }
    lines.push(line);
  });
  const out = canvas(W, mega.height + 2 * pad + lines.length * lh);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(mega, 0, 0);
  ctx.fillStyle = "#191919"; ctx.font = `${font}px system-ui, sans-serif`; ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, pad, mega.height + pad + i * lh));
  return out;
}
const canShareFiles = (() => {
  try { return matchMedia("(pointer: coarse)").matches && !!navigator.canShare && navigator.canShare({ files: [new File([""], "x.png", { type: "image/png" })] }); }
  catch (e) { return false; }
})();
async function downloadPng(withNames = false) {
  const cv = await megaPng(withNames);
  const n = show.base.flat().filter(Boolean).length;
  const file = `mega-flag-${n}-flags${show.filled ? "-filled" : ""}${withNames ? "-names" : ""}.png`;
  cv.toBlob(async b => {
    // on a phone: the share sheet, with the link
    if (canShareFiles) {
      try { await navigator.share({ files: [new File([b], file, { type: "image/png" })], title: "Mega Flag", text: location.href }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    download(file, b);
  });
}

/* ------------------------------------------------------------------ changing the grid by hand */
/** the grid has been changed by hand: it is no longer one of the search's layouts */
function edited() {
  run.edited = true;
  show.filled = null;
  $("#ties").hidden = true;
  $("#actions").hidden = false; $("#hint").hidden = false;
  $("#fill").textContent = "Fill the gaps"; $("#fill").hidden = !show.base.flat().some(c => !c);
  drawStage(show.base, null);
  updateGo();
  describe();
}
/** put a flag in a cell (null: empty it); a flag placed by hand is pinned */
function setCell(x, y, c) {
  pushUndo(c ? `${name(c)} placed` : "Flag removed");
  show.base[y][x] = c;
  const key = x + "," + y;
  if (c) show.hand.add(key); else show.hand.delete(key);
  closePicker(); edited();
  if (show.kbd) focusCell(x, y);
}
function togglePinAt(x, y) {
  pushUndo();
  const key = x + "," + y;
  if (show.hand.has(key)) show.hand.delete(key); else show.hand.add(key);
  closePicker(); drawStage(show.grid, show.filled); updateGo(); if (run.edited) describe();
  if (show.kbd) focusCell(x, y);
}

/* ------------------------------------------------------------------ undo */
// Each change to the mega flag first saves how it was; Ctrl+Z goes back, Ctrl+Shift+Z forward.
const undo = { back: [], fwd: [] };
const snapshot = () => ({ run, edited: run.edited, tie: run.tie, base: show.base.map(r => r.slice()), hand: new Set(show.hand), filled: show.filled });
function pushUndo(label) {
  if (!run || !show.base || run.pool) return;
  undo.back.push(snapshot());
  if (undo.back.length > 40) undo.back.shift();
  undo.fwd = [];
  $("#undo").hidden = false;
  if (label) toast(label, "Undo", undoStep);
}
function restore(sn) {
  run = sn.run; run.edited = sn.edited; run.tie = sn.tie;
  show.base = sn.base.map(r => r.slice()); show.hand = new Set(sn.hand); show.filled = sn.filled;
  closePicker();
  $("#actions").hidden = false; $("#hint").hidden = false;
  $("#ties").hidden = run.edited || run.ties.length < 2;
  $("#tie-label").textContent = `layout ${run.tie + 1} of ${run.ties.length}`;
  $("#fill").textContent = show.filled ? "Remove the filling" : "Fill the gaps";
  $("#fill").hidden = !show.base.flat().some(c => !c);
  drawStage(show.filled ? show.filled.result.grid : show.base, show.filled);
  updateGo(); describe();
}
function undoStep() {
  if (run && run.pool || !undo.back.length) return;
  undo.fwd.push(snapshot());
  restore(undo.back.pop());
  $("#undo").hidden = !undo.back.length;
  hideToast();
}
function redoStep() {
  if (run && run.pool || !undo.fwd.length) return;
  undo.back.push(snapshot());
  restore(undo.fwd.pop());
  $("#undo").hidden = false;
}
let toastTimer = 0;
/** a short message at the bottom of the screen, with one action */
function toast(text, action, onAction) {
  let t = $("#toast");
  if (!t) { t = h("div", { id: "toast", class: "toast", role: "status" }); document.body.append(t); }
  t.replaceChildren(...[h("span", null, text), action && h("button", { type: "button", onclick: onAction }, action)].filter(Boolean));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5000);
}
function hideToast() { const t = $("#toast"); if (t) t.hidden = true; }

/* ------------------------------------------------------------------ the link */
// The mega flag on the page and the settings it was made with, in the address: #s=5x5&f=fr.de._...
function encodeState() {
  const g = show.base, q = new URLSearchParams();
  q.set("s", `${g.length}x${g[0].length}`);
  q.set("f", g.flat().map(c => c && !Fictional.isFake(c) ? c : "_").join("."));
  const pins = [...show.hand].filter(k => { const [x, y] = k.split(",").map(Number); return g[y] && g[y][x]; });
  if (pins.length) q.set("p", pins.map(k => k.replace(",", "-")).join("."));
  q.set("t", opt.threshold);
  q.set("c", choice.categories.join("."));
  if (choice.colours.length < COLOURS.length) q.set("k", choice.colours.join("."));
  if (choice.whole) q.set("w", "1");
  if (choice.emoji) q.set("e", "1");
  if (opt.rotate) q.set("r", "1");
  return q.toString();
}
/** the link to the mega flag on the page, with its settings (Copy link) */
const linkToMega = () => location.href.split("#")[0] + "#" + encodeState();
/** a mega flag from the address, if there is one */
async function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  // opened once: the address goes back to the plain page, so that a reload starts afresh
  if (location.hash) history.replaceState(null, "", location.href.split("#")[0]);
  const size = /^(\d+)x(\d+)$/.exec(q.get("s") || ""), cells = (q.get("f") || "").split(".");
  if (!size) return false;
  const rows = Math.min(30, +size[1]), cols = Math.min(30, +size[2]);
  if (!rows || !cols || cells.length !== rows * cols) return false;
  if (q.get("t")) opt.threshold = Math.max(50, Math.min(99, +q.get("t") || 70));
  setChoice({ categories: (q.get("c") || "").split("."), colours: q.get("k") ? q.get("k").split(".") : [...COLOURS], whole: q.get("w") === "1", emoji: q.get("e") === "1" });
  opt.rotate = q.get("r") === "1";
  if (opt.rotate) await loadRot().catch(() => { opt.rotate = false; });
  applyChoice();
  const ok = c => c !== "_" && DB.flags[c] && (!isTurned(c) || rotData);
  const grid = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => ok(cells[y * cols + x]) ? cells[y * cols + x] : null));
  if (!grid.flat().some(Boolean)) return false;
  stopIntro();
  opt.rows = rows; opt.cols = cols; opt.nolimit = false;
  run = { cfg: { flag_set: opt.set, threshold: opt.threshold, mode: "rect", max_rows: rows, max_cols: cols }, ties: [], tie: 0, score: 0, edited: true };
  show.base = grid;
  show.hand = new Set((q.get("p") || "").split(".").filter(Boolean).map(k => k.replace("-", ",")).filter(k => { const [x, y] = k.split(",").map(Number); return grid[y] && grid[y][x]; }));
  edited();
  return true;
}
async function copyLink() {
  if (!show.base) return;
  const url = linkToMega();
  try { await navigator.clipboard.writeText(url); toast("Link copied: it opens this mega flag."); }
  catch (e) { history.replaceState(null, "", url); toast("Copy the address in the address bar: it opens this mega flag."); }
}
/** [[x, y, code], ...] of a grid */
const placementsOf = g => g.flatMap((row, y) => row.flatMap((c, x) => c && !Fictional.isFake(c) ? [[x, y, c]] : []));
function clearGrid() {
  if (run && run.pool) return;
  pushUndo("Grid cleared");
  const rows = opt.nolimit ? show.base.length : opt.rows, cols = opt.nolimit ? show.base[0].length : opt.cols;
  show.base = Array.from({ length: rows }, () => new Array(cols).fill(null));
  show.hand = new Set();
  closePicker(); edited();
}
/** the size setting changed: a grid changed by hand takes the new size (flags beyond it go) */
function resizeGrid() {
  if (!run || !run.edited || run.pool || opt.nolimit || !show.base) return;
  pushUndo();
  const g = show.base;
  show.base = Array.from({ length: opt.rows }, (_, y) => Array.from({ length: opt.cols }, (_, x) => (g[y] && g[y][x]) || null));
  show.hand = new Set([...show.hand].filter(k => { const [x, y] = k.split(",").map(Number); return x < opt.cols && y < opt.rows; }));
  edited();
}
/** Every flag that could go at (x, y), best first: { c, min, avg, fits }. min and avg are its
 *  weakest and average join with the neighbours already there; it fits when every neighbour is
 *  one it may touch. Flags used elsewhere on the grid are left out; the one in the cell stays. */
function candidatesAt(x, y) {
  const g = show.base, adj = adjacency(), cur = g[y][x];
  const used = new Set(g.flat().filter(c => c && c !== cur));
  const nbs = [];
  for (const [s, dx, dy] of [["top", 0, -1], ["right", 1, 0], ["bottom", 0, 1], ["left", -1, 0]]) {
    const n = g[y + dy] && g[y + dy][x + dx];
    if (n && !Fictional.isFake(n)) nbs.push([s, n]);
  }
  return setCodes().filter(c => !used.has(c) && adj[c]).map(c => {
    const sc = nbs.map(([s, n]) => scoreOf(c, s, n));
    return { c, min: sc.length ? Math.min(...sc) : 1, avg: sc.length ? sc.reduce((t, v) => t + v, 0) / sc.length : 1,
             fits: nbs.every(([s, n]) => adj[c][s].includes(n)), scored: sc.length > 0 };
  }).sort((a, b) => b.fits - a.fits || b.min - a.min || b.avg - a.avg || name(a.c).localeCompare(name(b.c)));
}
function openPicker(x, y, { keyboard = false } = {}) {
  const g = show.base, cur = g[y] && g[y][x];
  if (cur === undefined) return;
  show.kbd = keyboard;
  hideTip();
  const box = $("#picker");
  const list = h("div", { class: "picker-list" });
  const cands = candidatesAt(x, y), nFit = cands.filter(k => k.fits).length;
  const key = x + "," + y, isPinned = show.hand.has(key);
  const put = c => setCell(x, y, c);
  const togglePin = () => togglePinAt(x, y);
  const button = k => h("button", { type: "button", class: (k.fits ? "" : "nofit ") + (k.c === cur ? "current" : ""),
    title: name(k.c) + (k.scored ? `: weakest join ${pctText(k.min)}%, average ${pctText(k.avg)}%` : "") +
      (k.fits ? "" : " (below the threshold: its joins will be marked in orange)"),
    onclick: () => put(k.c) },
    flagImg(k.c), h("span", null, name(k.c)), k.scored ? h("small", null, `${pctText(k.min)}%`) : null);
  const fill = q => {
    const shown = cands.filter(k => !q || name(k.c).toLowerCase().includes(q.toLowerCase()));
    const ok = shown.filter(k => k.fits), rest = shown.filter(k => !k.fits);
    list.replaceChildren(...ok.map(button));
    if (!shown.length) list.append(h("p", { class: "empty" }, "No flag with that name."));
    else if (!ok.length && !q) list.append(h("p", { class: "empty" }, "No unused flag reaches the threshold with all its neighbours here."));
    if (rest.length) list.append(h("p", { class: "below" }, `Not quite (under ${opt.threshold}%, weakest join shown):`), ...rest.map(button));
  };
  const filter = h("input", { type: "search", placeholder: `Find a flag (${nFit} fit, best first)…`, oninput: e => fill(e.target.value) });
  box.replaceChildren(
    h("div", { class: "picker-head" },
      h("b", null, cur ? name(cur) : `Row ${y + 1}, column ${x + 1}`),
      cur ? h("button", { class: "btn small pin", type: "button", title: isPinned ? "let the next search move or replace it" : "keep it here when you make a new mega flag",
        onclick: togglePin }, isPinned ? "Unpin" : "Pin here") : null,
      cur ? h("button", { class: "btn small", type: "button", onclick: () => put(null) }, "Remove") : null,
      h("button", { class: "btn small", type: "button", "aria-label": "close", onclick: () => closePicker() }, "✕")),
    filter, list,
    cur && !Fictional.isFake(cur) && setCodes().includes(unturned(cur))
      ? h("button", { class: "link", type: "button", onclick: () => { closePicker(); selectFlag(unturned(cur)); } }, `See ${name(unturned(cur))} in Explore`) : null);
  fill("");
  box.hidden = false;
  outlineCell(x, y);
  placePicker(box, x, y);
  if (keyboard || matchMedia("(hover: hover)").matches) filter.focus();
}
/** next to the cell, on the side with the most room; on a phone, a sheet at the bottom (CSS),
 *  the page scrolled so that the cell shows above it */
function placePicker(box, x, y) {
  const r = box.getBoundingClientRect(), c = show.cv.getBoundingClientRect();
  const cw = c.width / show.base[0].length, ch = c.height / show.base.length;
  const cell = { left: c.left + x * cw, top: c.top + y * ch, right: c.left + (x + 1) * cw, bottom: c.top + (y + 1) * ch };
  if (matchMedia("(max-width: 640px)").matches) {
    const free = innerHeight - r.height - 8;
    if (cell.bottom > free || cell.top < 0) scrollBy({ top: cell.top - Math.max(8, (free - ch) / 2), behavior: "smooth" });
    return;
  }
  const roomR = innerWidth - cell.right, roomL = cell.left;
  let left;
  if (roomR >= r.width + 16) left = cell.right + 10;
  else if (roomL >= r.width + 16) left = cell.left - r.width - 10;
  else left = Math.max(8, Math.min(cell.left, innerWidth - r.width - 8));
  let top = roomR >= r.width + 16 || roomL >= r.width + 16 ? cell.top - 20
    : innerHeight - cell.bottom >= r.height + 16 ? cell.bottom + 10 : cell.top - r.height - 10;
  top = Math.max(8, Math.min(top, innerHeight - r.height - 8));
  box.style.left = left + "px"; box.style.top = top + "px";
}
/** with the keyboard, the focus goes back to the grid */
function closePicker() {
  const was = !$("#picker").hidden;
  $("#picker").hidden = true;
  if (show.hl && document.activeElement !== show.cv) show.hl.hidden = true;
  if (was && show.kbd && show.cv) { show.cv.focus({ preventScroll: true }); focusCell(...show.focus); }
}

/* ------------------------------------------------------------------ watching the search */
const watch = { snap: null, view: null };
const drawWatchSoon = rafThrottle(drawWatch);
function drawWatch() {
  const t = watch.snap, cv = $("#watch");
  if (!t || cv.hidden) return;
  const cfg = run.cfg;
  if (!watch.view) {
    const R = cfg.max_rows || 3, C = cfg.max_cols || 3;
    watch.view = cfg.mode === "rect" ? { x0: -(C - 1), y0: -(R - 1), x1: C - 1, y1: R - 1, fixed: true } : { x0: -2, y0: -2, x1: 2, y1: 2 };
  }
  const v = watch.view;
  if (!v.fixed) for (const arr of [t.placed, t.open, t.dead]) for (const [x, y] of arr) {
    v.x0 = Math.min(v.x0, x); v.x1 = Math.max(v.x1, x); v.y0 = Math.min(v.y0, y); v.y1 = Math.max(v.y1, y);
  }
  const cols = v.x1 - v.x0 + 1, rows = v.y1 - v.y0 + 1;
  const avail = Math.max(cv.parentElement.clientWidth, 240);
  const tw = Math.max(12, Math.min(70, Math.floor(avail / cols))), th = Math.round(tw * 2 / 3);
  const dpr = devicePixelRatio || 1, W = cols * tw, H = rows * th;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px";
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#f8f9fb"; ctx.fillRect(0, 0, W, H);
  const px = x => (x - v.x0) * tw, py = y => (y - v.y0) * th;
  for (const [x, y] of t.dead) { ctx.fillStyle = "#d5d8de"; ctx.fillRect(px(x) + 1, py(y) + 1, tw - 1, th - 1); }
  ctx.font = `600 ${Math.max(9, Math.min(13, tw / 4))}px system-ui, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const [x, y, n] of t.open) {
    ctx.fillStyle = "#e3effc"; ctx.fillRect(px(x) + 1, py(y) + 1, tw - 1, th - 1);
    ctx.fillStyle = "#134a8a"; ctx.fillText(n, px(x) + tw / 2, py(y) + th / 2);
  }
  const missing = t.placed.map(p => p[2]).filter(c => !imgReady.has(fileOf(c)));
  if (missing.length) ensureImgs(missing).then(drawWatchSoon);
  for (const [x, y, c] of t.placed) drawFlag(ctx, c, px(x) + 1, py(y) + 1, tw - 1, th - 1);
  ctx.strokeStyle = "#14213d"; ctx.lineWidth = 2;
  ctx.strokeRect(px(0) + 1, py(0) + 1, tw - 1, th - 1);
  ctx.lineWidth = 1;
}

/* ------------------------------------------------------------------ explore the flags */
let selected = null;
let sortDown = false;                 // Explore: the sort order turned round
/** for each flag: the flags above the threshold on each side (weak matches left out) */
function strongMatches() {
  const adj = adjacency(), weak = weakMatches(), out = {};
  for (const c of setCodes())
    out[c] = SIDES.map(s => new Set(adj[c][s].filter(o => o !== c && !weak.has(`${c} ${s} ${o}`))).size);
  return out;
}
const COLOUR_TEXT = k => k === "lightblue" ? "light blue" : k;
/** how mixed a flag's colours are: the entropy of their shares, as a number of "even" colours
 *  (2^entropy): 1 for a plain flag, 2 for two halves, more for many colours or uneven mixes */
const evenColours = c => {
  const v = Object.values(DB.flags[c].colors || {}), t = v.reduce((a, b) => a + b, 0) || 1;
  return 2 ** -v.reduce((h, x) => h + (x > 0 ? (x / t) * Math.log2(x / t) : 0), 0);
};
const colourCount = c => Object.values(DB.flags[c].colors || {}).filter(v => v >= 0.02).length;
// how the flags are ordered: the key to compare (then by name), and the line shown under each name
// down: the order a sort starts in when chosen (true: largest first); the button turns it round
const matchCount = (c, m) => m[c].reduce((a, b) => a + b, 0);
const SORTS = {
  name: { key: () => 0 },
  matches: { key: matchCount, note: (c, m) => `${matchCount(c, m)} matches`, down: true },
  category: { key: c => CATEGORIES.findIndex(([k]) => k === categoryOf(c)), note: c => CATEGORY_LABEL[categoryOf(c)] },
  colour: { key: c => COLOURS.indexOf(DOMINANT[c]), note: c => COLOUR_TEXT(DOMINANT[c]) },
  uniform: { key: c => evenColours(c), note: c => `${evenColours(c).toFixed(1)} even colours` },
  colours: { key: c => colourCount(c), note: c => `${colourCount(c)} colour${colourCount(c) === 1 ? "" : "s"}` },
};
/** the category and colour lists of the filters: those of the flags chosen above, with their counts */
function fillExploreFilters() {
  const codes = setCodes();
  // "marked for review" only while some flag is (tools/review_flags.py)
  const review = $("#f-shape option[value=review]");
  review.hidden = !codes.some(c => DB.flags[c].review);
  if (review.hidden && $("#f-shape").value === "review") $("#f-shape").value = "";
  const fill = (sel, first, items) => {
    const v = sel.value;
    sel.replaceChildren(h("option", { value: "" }, first), ...items.filter(([, , n]) => n).map(([k, label, n]) => h("option", { value: k }, `${label} (${n})`)));
    sel.value = items.some(([k, , n]) => k === v && n) ? v : "";
  };
  // the categories under their group headings
  const sel = $("#f-category"), v = sel.value, n = k => codes.filter(c => categoryOf(c) === k).length;
  sel.replaceChildren(h("option", { value: "" }, "Every category"), ...CATEGORY_GROUPS.map(([group, items]) => {
    const shown = items.filter(([k]) => n(k));
    return shown.length ? h("optgroup", { label: group }, ...shown.map(([k, , long]) => h("option", { value: k }, `${long} (${n(k)})`))) : null;
  }).filter(Boolean));
  sel.value = CATEGORIES.some(([k]) => k === v && n(k)) ? v : "";
  fill($("#f-colour"), "Every colour", COLOURS.map(k => [k, `Mostly ${COLOUR_TEXT(k)}`, codes.filter(c => DOMINANT[c] === k).length]));
}
function renderGrid() {
  const q = $("#filter").value.trim().toLowerCase();
  const cat = $("#f-category").value, col = $("#f-colour").value, shape = $("#f-shape").value, fit = $("#f-fit").value;
  const sort = SORTS[$("#f-sort").value] || SORTS.name, dir = sortDown ? -1 : 1;
  const needMatches = fit || $("#f-sort").value === "matches";
  const m = needMatches ? strongMatches() : null;
  const codes = setCodes().filter(c => (!q || c === q || [c, ...sameFlagAs(c)].some(o => name(o).toLowerCase().includes(q)))
      && (!cat || categoryOf(c) === cat) && (!col || DOMINANT[c] === col)
      && (!shape || (shape === "review" ? !!DB.flags[c].review : !!DB.flags[c].shaped === (shape === "shaped")))
      && (!fit || (fit === "all4" ? m[c].every(n => n > 0) : m[c].some(n => n === 0))))
    .map(c => [sort.key(c, m), c])
    // by the key in the order chosen; then by name (in that order too when sorting by name)
    .sort((a, b) => dir * (a[0] - b[0]) || (sort === SORTS.name ? dir : 1) * name(a[1]).localeCompare(name(b[1])))
    .map(([, c]) => c);
  $("#count").textContent = `${codes.length} flag${codes.length === 1 ? "" : "s"}`;
  const more = [shape, fit].filter(Boolean).length;
  $("#f-more").textContent = (moreFilters() ? "Fewer filters" : "More filters") + (more ? ` (${more})` : "");
  $("#grid").replaceChildren(...codes.map(c => h("button", { class: "tile" + (c === selected ? " on" : ""), type: "button", title: name(c), "data-code": c, onclick: () => selectFlag(c) },
    flagImg(c), h("span", null, name(c)), sort.note ? h("small", null, sort.note(c, m)) : null)));
  placeDetail();
}
const moreFilters = () => !$("#more-filters").hidden;
/** the flag detail opens as a row of the grid, under the row of the flag chosen */
function placeDetail() {
  if (DETAIL.hidden || !selected) return;
  const grid = $("#grid");
  grid.after(DETAIL);                    // out of the grid while the rows are measured
  const tile = grid.querySelector(`.tile[data-code="${CSS.escape(selected)}"]`);
  if (!tile) { grid.prepend(DETAIL); return; }
  let last = tile;
  while (last.nextElementSibling && last.nextElementSibling.offsetTop === tile.offsetTop) last = last.nextElementSibling;
  last.after(DETAIL);
}
/** a new mega flag with these flags pinned in the middle: [[dx, dy, code], ...] */
function makeWith(list) {
  if (run && run.pool) return;
  const rows = opt.nolimit ? 5 : opt.rows, cols = opt.nolimit ? 5 : opt.cols;
  const xs = list.map(([dx]) => dx), ys = list.map(([, dy]) => dy);
  const cx = Math.max(-Math.min(...xs), Math.min(cols - 1 - Math.max(...xs), Math.floor((cols - 1) / 2)));
  const cy = Math.max(-Math.min(...ys), Math.min(rows - 1 - Math.max(...ys), Math.floor((rows - 1) / 2)));
  if (run && show.base) pushUndo();
  stopIntro();
  show.base = Array.from({ length: rows }, () => new Array(cols).fill(null));
  show.hand = new Set();
  for (const [dx, dy, c] of list) {
    const x = cx + dx, y = cy + dy;
    if (show.base[y] && x >= 0 && x < cols) { show.base[y][x] = c; show.hand.add(x + "," + y); }
  }
  if (!run) run = { cfg: { flag_set: opt.set, threshold: opt.threshold, mode: "rect", max_rows: rows, max_cols: cols }, ties: [], tie: 0, score: 0, edited: true };
  $(".maker").scrollIntoView({ behavior: "smooth", block: "start" });
  make({ noUndo: true });
}
function flagImg(c, cls = "") {
  return h("img", { src: srcOf(c), alt: "", loading: "lazy", class: (DB.flags[c].shaped ? "shaped " : "") + (isTurned(c) ? "turned " : "") + cls });
}
async function selectFlag(c) {
  selected = c;
  const box = DETAIL;
  box.hidden = false;
  renderGrid();
  const adj = adjacency(), weak = weakMatches(), t = opt.threshold / 100;
  const lonely = [];
  // on a phone the sides show one at a time, as tabs
  let tab = box.dataset.flag === c && box.dataset.tab ? box.dataset.tab : "top";
  box.dataset.flag = c; box.dataset.tab = tab;
  await ensureImgs([c]);
  const side = s => {
    const score = o => scoreOf(c, s, o);
    const list = [...new Set(adj[c][s])].filter(o => o !== c).sort((a, b) => score(b) - score(a));
    const isWeak = o => weak.has(`${c} ${s} ${o}`);
    const nWeak = list.filter(isWeak).length;
    // the closest flags below the threshold, to see what lowering it would bring
    const below = setCodes().filter(o => o !== c && !list.includes(o) && score(o) < t).sort((a, b) => score(b) - score(a)).slice(0, 4);
    const compare = h("div", { class: "compare" });
    const chip = (o, cls) => {
      const label = `${name(o)}: ${pctText(score(o))}%` + (cls === "weak" ? " (under the threshold: the best match of that flag's side)" : cls === "below" ? " (under the threshold)" : "");
      return h("button", { class: "score-chip " + cls, type: "button", title: label, "aria-label": label,
        onclick: () => showCompare(compare, c, s, o) }, flagImg(o), h("span", null, pctText(score(o))));
    };
    if (nWeak === list.length) lonely.push(s);
    return h("div", { class: "side" + (s === tab ? " on" : ""), "data-side": s },
      h("h4", null, `${SIDE_TEXT[s]} `, h("span", { class: "muted" }, list.length ? `${list.length} flag${list.length > 1 ? "s" : ""}` : "nothing fits")),
      nWeak && nWeak === list.length ? h("p", { class: "small muted" }, "None reach the threshold: the best matches are kept.")
        : nWeak ? h("p", { class: "small muted" }, "Dashed: below the threshold, kept as the best match for that flag's own side.") : null,
      h("div", { class: "score-chips" }, list.map(o => chip(o, isWeak(o) ? "weak" : "ok"))),
      below.length ? h("p", { class: "small muted below-label" }, `Not quite (under ${opt.threshold}%):`) : null,
      below.length ? h("div", { class: "score-chips" }, below.map(o => chip(o, "below"))) : null,
      compare);
  };
  const sides = SIDES.map(side);
  const close = () => { selected = null; box.hidden = true; renderGrid(); };
  const colours = Object.entries(DB.flags[c].colors || {}).filter(([, v]) => v >= 0.03).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([k, v]) => `${COLOUR_TEXT(k)} ${Math.round(v * 100)}%`).join(", ");
  const tabs = h("div", { class: "side-tabs", role: "tablist" }, SIDES.map(s => h("button", { type: "button", role: "tab", "aria-selected": String(s === tab),
    onclick: e => {
      box.dataset.tab = s;
      tabs.querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b === e.currentTarget)));
      sides.forEach((el, i) => el.classList.toggle("on", SIDES[i] === s));
    } }, `${SIDE_ARROW[s]} ${(sides[SIDES.indexOf(s)].querySelector("h4 .muted") || {}).textContent || ""}`.replace(/ flags?$/, ""))));
  box.replaceChildren(
    h("div", { class: "detail-head" },
      h("div", null, h("h3", null, name(c)),
        h("ul", { class: "facts" },
          h("li", null, h("b", null, "Category: "), CATEGORY_LABEL[categoryOf(c)]),
          colours ? h("li", null, h("b", null, "Colours: "), colours) : null,
          lonely.length ? h("li", null, h("b", null, "Nothing reaches its "), lonely.map(s => ({ top: "top", right: "right", bottom: "bottom", left: "left" })[s]).join(", ") + ` side${lonely.length > 1 ? "s" : ""} at ${opt.threshold}%`) : null),
        DB.flags[c].review ? h("p", { class: "small review-note" }, `To review: ${DB.flags[c].review}.`) : null,
        sameFlagAs(c).length ? h("p", { class: "small muted" }, `Same flag as ${sameFlagAs(c).map(name).join(", ")}: used once.`) : null,
        DB.flags[c].credit ? h("p", { class: "small muted" }, h("a", { href: DB.flags[c].credit.page, target: "_blank", rel: "noopener" }, "Wikimedia Commons"),
          ` · ${DB.flags[c].credit.licence}${DB.flags[c].credit.artist ? ` · ${DB.flags[c].credit.artist}` : ""}`) : null,
        h("p", { class: "small muted" }, "Match scores (%). Click one to compare."),
        h("div", { class: "detail-actions" },
          h("button", { class: "btn small primary", type: "button", onclick: () => makeWith([[0, 0, c]]) }, "Make a mega flag with it"),
          h("button", { class: "btn small", type: "button", onclick: close }, "Close"))),
      h("figure", null, h("img", { src: `data/flags/${fileOf(c)}.png`, alt: name(c), class: "big real" }),
        h("figcaption", null, Math.abs(DB.flags[c].original_aspect - 1.5) < 0.03 ? "the flag" : "the real flag")),
      ...(Math.abs(DB.flags[c].original_aspect - 1.5) < 0.03 || DB.flags[c].shaped ? [] :
        [h("figure", null, flagImg(c, "big"), h("figcaption", null,
          DB.flags[c].tile ? "on its tile: background widened or narrowed" : "on its tile: stretched"))])),
    tabs,
    h("div", { class: "sides" }, sides),
    h("div", { class: "detail-foot" }, h("button", { class: "btn", type: "button", onclick: () => { const t = $(`#grid .tile[data-code="${CSS.escape(c)}"]`); close(); if (t) t.scrollIntoView({ block: "center" }); } }, "Back to the flags")));
  placeDetail();
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ------------------------------------------------------------------ comparing two sides */
// The real colours along each side (data/profiles.js, loaded when first needed), to show why two
// sides score what they do.
let profilesPromise = null;
function loadProfiles() {
  if (!profilesPromise) profilesPromise = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = "data/profiles.js?v=2026-12-03m";
    sc.onload = () => resolve(window.MEGAFLAG_PROFILES);
    sc.onerror = () => reject(new Error("cannot load the side colours"));
    document.head.append(sc);
  });
  return profilesPromise;
}
const profCache = new Map();
function profileOf(c, s) {
  if (isTurned(c)) {                    // upside down: the opposite side, read backwards
    const k = c + " " + s;
    if (!profCache.has(k)) { const p = profileOf(unturned(c), OPPOSITE_SIDE[s]); profCache.set(k, p && p.map(core.reverseProfile)); }
    return profCache.get(k);
  }
  const P = window.MEGAFLAG_PROFILES.flags[c];
  if (!P) return null;
  const k = c + " " + s;
  if (!profCache.has(k)) profCache.set(k, P[s].map(core.decodeProfile));
  return profCache.get(k);
}
const OPPOSITE_SIDE = { top: "bottom", bottom: "top", left: "right", right: "left" };
/** a side's colours as a strip, first sample on the left */
function stripCanvas(p) {
  const cv = canvas(p.n, 1), ctx = cv.getContext("2d"), img = ctx.createImageData(p.n, 1);
  for (let i = 0; i < p.n; i++) img.data.set([p.rgb[3 * i], p.rgb[3 * i + 1], p.rgb[3 * i + 2], p.alpha && !p.alpha[i] ? 0 : 255], 4 * i);
  ctx.putImageData(img, 0, 0);
  cv.className = "strip";
  return cv;
}
async function showCompare(box, c, s, o) {
  await loadProfiles();
  const A = profileOf(c, s), B = profileOf(o, OPPOSITE_SIDE[s]);
  if (!A || !B) return;
  const r = core.sideScore(A, B);
  const a = A[r.depths[0]], b = B[r.depths[1]];
  const along = s === "top" || s === "bottom" ? "left to right" : "top to bottom";
  const depth = i => `${window.MEGAFLAG_PROFILES.depths[i] * 100}% in`;
  box.replaceChildren(
    h("div", { class: "compare-head" }, h("b", null, `${name(c)} (${s}) and ${name(o)}: ${pctText(r.score)}%`),
      h("button", { class: "btn small", type: "button", onclick: () => selectFlag(o) }, `Open ${name(o)}`),
      h("button", { class: "btn small", type: "button", onclick: () => makeWith([[0, 0, c], [STEP[s][0], STEP[s][1], o]]) }, "Make one with both"),
      h("button", { class: "btn small", type: "button", "aria-label": "close", onclick: () => box.replaceChildren() }, "✕")),
    h("div", { class: "strips" },
      h("span", null, `${name(c)}, ${depth(r.depths[0])}`), stripCanvas(a),
      h("span", null, `${name(o)}, ${depth(r.depths[1])}`), stripCanvas(b)),
    h("p", { class: "small muted" }, `Colours ${along}. Colour agreement ${Math.round(r.agree * 100)}%` +
      (r.gradient ? `, gradient ${Math.round(r.gradient * 100)}% (a plain side next to a mix of its colour and one other)` : "") +
      ". Each side is read at two depths; the best pair counts."));
}

/* ------------------------------------------------------------------ match threshold */
const SIDE_WORD = { top: "top", right: "right", bottom: "bottom", left: "left" };
/** two flags touching along a side: a on the side given, b beyond it */
function pairView(m, label, cls) {
  const vertical = m.side === "top" || m.side === "bottom";
  const first = m.side === "top" || m.side === "left" ? m.b : m.a, second = first === m.a ? m.b : m.a;
  return h("figure", { class: "pair " + cls },
    h("div", { class: "pair-flags" + (vertical ? " vertical" : "") }, flagImg(first), flagImg(second)),
    h("figcaption", null, h("b", null, label + ` ${pctText(m.score)}%`), h("br"),
      `${name(m.a)} (${SIDE_WORD[m.side]}) and ${name(m.b)}`));
}
/** the weakest pair the threshold accepts and the best one it refuses */
function thresholdEdges() {
  const T = scoreTableOf(), codes = setCodes(), t = opt.threshold / 100;
  let accepted = null, refused = null;
  for (const a of codes) for (const b of codes) {
    if (a === b) continue;
    for (const side of ["right", "bottom"]) {
      const v = core.pairScore(T, a, side, b);
      if (v >= t) { if (!accepted || v < accepted.score) accepted = { a, side, b, score: v }; }
      else if (!refused || v > refused.score) refused = { a, side, b, score: v };
    }
  }
  return { accepted, refused };
}
function showThresholdPreview() {
  $("#threshold-value").textContent = `${opt.threshold}%`;
  const { accepted, refused } = thresholdEdges();
  $("#threshold-preview").replaceChildren(
    h("div", { class: "pairs" },
      accepted ? pairView(accepted, "Weakest accepted:", "ok") : null,
      refused ? pairView(refused, "Best refused:", "no") : null));
}

/* ------------------------------------------------------------------ wiring */
/** the form fields show the settings (after they were restored or reset) */
function syncInputs() {
  $("#rows").value = opt.rows; $("#cols").value = opt.cols; $("#time").value = String(opt.time);
  $("#nolimit").checked = opt.nolimit; $("#rotate").checked = opt.rotate; $("#marks").checked = opt.marks;
  $("#threshold").value = opt.threshold; $("#simplicity").value = opt.simplicity; $("#cantons").checked = opt.cantons;
  $("#watch-on").value = opt.watch ? String(opt.slow) : "off";
  $("#whole").checked = choice.whole;
  $("#emoji").checked = choice.emoji;
  $("#size-field").classList.toggle("off", opt.nolimit);
  syncSets();
}
/* the made-up flag of the setting "accurate / simple": one gap between four flags, filled as the
   setting asks */
let previewToken = 0;
async function drawFillPreview() {
  const box = $("#fill-preview");
  if (!box || !$("#settings").open) return;
  const token = ++previewToken;
  const grid = [["se", "ua", "lt"], ["fr", null, "it"], ["ro", "de", "co"]].map(r => r.map(c => c && DB.flags[c] ? c : null));
  let res;
  try {
    await loadProfiles();
    res = await Fictional.fillGaps(grid, { simplicity: opt.simplicity, cantons: opt.cantons, threshold: opt.threshold / 100,
      profileOf: (c, s) => profileOf(c, s), real: null, edgesOf: c => edgesOf(c, LEVEL), gridOf: c => FLAGS[c] && FLAGS[c].grid });
  } catch (e) { box.replaceChildren(); return; }
  if (token !== previewToken) return;
  const tw = 54, cv = await renderMega(res.grid, tw, devicePixelRatio || 1, null);
  cv.style.width = 3 * tw + "px";
  const fake = res.grid[1][1] && Fictional.get(res.grid[1][1]);
  box.replaceChildren(cv, h("figcaption", null, fake ? `The gap in the middle: ${fake.kind}.` : "Example: the gap in the middle."));
}
/** the category pills and menus show choice.categories; a continent of regions with only some
    countries chosen is half checked */
function syncSets() {
  $("#sets").querySelectorAll("input").forEach(i => {
    if (!i.dataset.keys) { i.checked = choice.categories.includes(i.value); return; }
    const keys = i.dataset.keys.split(" "), on = keys.filter(k => choice.categories.includes(k)).length;
    i.checked = on === keys.length; i.indeterminate = on > 0 && on < keys.length;
    i.closest(".set-pill").classList.toggle("part", i.indeterminate);
  });
}
function init() {
  const sets = $("#sets"), colours = $("#colours");
  const catCount = new Map(), colCount = new Map();
  // a row per group: its name (a button that switches the whole group on or off), then its pills.
  // Regions: a pill per continent, with a menu of its countries to choose them one by one
  const pill = ([k, label, long]) => h("label", { class: "set-pill", title: long },
    h("input", { type: "checkbox", value: k }), label, catCount.set(k, h("span", { class: "muted" })).get(k));
  const regionPill = cont => {
    const items = CATEGORY_GROUPS[1][1].filter(([k]) => CONTINENT[k.slice(8)] === cont);
    if (!items.length) return null;
    const key = "continent-" + cont, label = CATEGORY_GROUPS[0][1].find(([o]) => o === cont)[1];
    const menu = h("div", { class: "region-menu", hidden: true, role: "group", "aria-label": `Regions in ${label}: countries` },
      ...items.map(([k, , long]) => h("label", { class: "check", title: long },
        h("input", { type: "checkbox", value: k }), SHORT_NAME[k.slice(8)] || DB.flags[k.slice(8)].name, catCount.set(k, h("span", { class: "muted" })).get(k))));
    return h("span", { class: "region-pill" },
      h("label", { class: "set-pill", title: `Regions in ${label}` },
        h("input", { type: "checkbox", "data-keys": items.map(([k]) => k).join(" ") }), label, catCount.set(key, h("span", { class: "muted" })).get(key),
        h("button", { type: "button", class: "region-open", "aria-expanded": "false", "aria-label": `Choose the countries of ${label}`, title: "Choose countries" })),
      menu);
  };
  sets.replaceChildren(...CATEGORY_GROUPS.map(([group, items], g) => h("div", { class: "set-group", role: "group", "aria-label": group },
    h("button", { type: "button", class: "set-group-name", "data-group": g, title: `All or none of the ${group.toLowerCase()}` }, group),
    ...(g === 1 ? CONTINENTS.map(regionPill).filter(Boolean) : items.map(pill)))));
  // the caret: an SVG chevron (h() makes HTML elements only)
  sets.querySelectorAll(".region-open").forEach(b => { b.innerHTML = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'; });
  const closeMenus = except => sets.querySelectorAll(".region-menu").forEach(m => {
    if (m === except) return;
    m.hidden = true; m.previousElementSibling.querySelector(".region-open").setAttribute("aria-expanded", "false");
  });
  sets.addEventListener("click", e => {
    const b = e.target.closest(".region-open");
    if (!b) return;
    e.preventDefault();                                          // not the pill's checkbox
    const menu = b.closest(".region-pill").querySelector(".region-menu");
    closeMenus(menu);
    menu.hidden = !menu.hidden;
    b.setAttribute("aria-expanded", String(!menu.hidden));
  });
  document.addEventListener("click", e => { if (!e.target.closest(".region-pill")) closeMenus(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenus(); });
  colours.replaceChildren(...COLOURS.map(k => h("button", { type: "button", class: "colour", "data-colour": k,
    "aria-pressed": "true", title: `Flags mostly ${COLOUR_TEXT(k)}` },
    h("i", { style: `background: rgb(${PAL[k].join(",")})` }), h("b", null, COLOUR_TEXT(k)), colCount.set(k, h("span", { class: "muted" })).get(k))));
  // the counts: each category with the colours chosen, each colour with the categories chosen
  const showCounts = () => {
    $("#sets-all").textContent = choice.categories.length === CATEGORIES.length ? "back to countries and territories" : "all categories";
    // a pill with no flag (with the colours and options chosen) is dimmed, a group with none hidden
    for (const [k] of CATEGORIES) catCount.get(k).parentElement.classList.toggle("none", !flagsOf([k], choice.colours).length);
    $("#sets-count").textContent = `${setCodes().length} flags`;
    for (const [k] of CATEGORIES) catCount.get(k).textContent = flagsOf([k], choice.colours).length;
    // the regions of a continent: the flags of the countries chosen, of all its countries ("57/350")
    sets.querySelectorAll("[data-keys]").forEach(i => {
      const keys = i.dataset.keys.split(" "), on = keys.filter(k => choice.categories.includes(k));
      const all = flagsOf(keys, choice.colours).length, n = flagsOf(on, choice.colours).length;
      catCount.get("continent-" + CONTINENT[keys[0].slice(8)]).textContent = on.length && on.length < keys.length ? `${n}/${all}` : all;
      i.closest(".set-pill").classList.toggle("none", !all);
    });
    syncSets();
    for (const k of COLOURS) {
      const on = choice.colours.includes(k);
      const n = flagsOf(choice.categories, [k]).length;
      colCount.get(k).textContent = n;
      const b = colours.querySelector(`[data-colour=${k}]`);
      b.classList.toggle("none", !n);   // no flag of the categories: hidden
      b.setAttribute("aria-pressed", on);
      b.setAttribute("aria-label", `${COLOUR_TEXT(k)}: ${n} flag${n === 1 ? "" : "s"}${on ? ", chosen" : ""}`);
    }
  };
  const changed = () => {
    applyChoice(); showCounts(); updateGo(); sets.dispatchEvent(new Event("megaflag:set")); };
  sets.addEventListener("click", e => {
    const b = e.target.closest(".set-group-name");
    if (!b) return;
    const keys = CATEGORY_GROUPS[+b.dataset.group][1].map(([k]) => k);
    const all = keys.every(k => choice.categories.includes(k));
    const list = all ? choice.categories.filter(k => !keys.includes(k)) : [...new Set([...choice.categories, ...keys])];
    choice.categories = CATEGORIES.map(([k]) => k).filter(k => list.includes(k));
    changed();
  });
  // a pill, a continent of regions (all its countries) or a country of a region menu
  sets.addEventListener("change", e => {
    const i = e.target, keys = i.dataset.keys ? i.dataset.keys.split(" ") : [i.value];
    const list = i.checked ? [...new Set([...choice.categories, ...keys])] : choice.categories.filter(k => !keys.includes(k));
    choice.categories = CATEGORIES.map(([k]) => k).filter(k => list.includes(k));
    changed();
  });
  colours.addEventListener("click", e => {
    const b = e.target.closest(".colour");
    if (!b) return;
    const k = b.dataset.colour, on = choice.colours.includes(k);
    if (on && choice.colours.length === 1) return;              // at least one colour
    // with every colour on, a click keeps only that one; then clicks add or remove colours
    choice.colours = choice.colours.length === COLOURS.length ? [k] : on ? choice.colours.filter(o => o !== k) : [...choice.colours, k];
    changed();
  });
  $("#sets-all").addEventListener("click", () => {
    const all = choice.categories.length === CATEGORIES.length;
    choice.categories = all ? [...DEFAULT_CATEGORIES] : CATEGORIES.map(([k]) => k);
    changed();
  });
  // none: start from an empty choice and pick the sets wanted
  $("#sets-none").addEventListener("click", () => { choice.categories = []; changed(); });
  $("#colours-all").addEventListener("click", () => { choice.colours = [...COLOURS]; changed(); });
  $("#whole").addEventListener("change", e => { choice.whole = e.target.checked; changed(); });
  $("#emoji").addEventListener("change", e => { choice.emoji = e.target.checked; changed(); showEmoji(); });
  $("#copy-emoji").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(emojiText(show.grid)); toast("Emoji copied."); }
    catch (e) { const r = document.createRange(); r.selectNodeContents($("#emoji-text")); getSelection().removeAllRanges(); getSelection().addRange(r); toast("Selected: press Ctrl+C to copy."); }
  });
  applyChoice();
  syncInputs();
  showCounts();
  fillStarts();
  const bind = (id, key, conv = v => v, after) => {
    const e = $(id);
    const read = () => { opt[key] = conv(e.type === "checkbox" ? e.checked : e.value); if (after) after(); };
    e.addEventListener("change", read);
  };
  $("#sets").addEventListener("megaflag:set", () => {
    fillStarts(); fillExploreFilters(); renderGrid(); showThresholdPreview();
    if (intro.on) { stopIntro(); startIntro(); }
    if (selected && !setCodes().includes(selected)) { selected = null; $("#detail").hidden = true; } else if (selected) selectFlag(selected);
  });
  bind("#rows", "rows", v => Math.max(1, Math.min(30, +v || 5)), resizeGrid);
  bind("#cols", "cols", v => Math.max(1, Math.min(30, +v || 5)), resizeGrid);
  bind("#time", "time", Number);
  bind("#threshold", "threshold", Number, () => {
    showThresholdPreview();
    if (selected) selectFlag(selected);
    else if ($("#f-fit").value || $("#f-sort").value === "matches") renderGrid();   // matches depend on it
  });
  $("#threshold").addEventListener("input", e => { opt.threshold = +e.target.value; showThresholdPreview(); });
  $("#threshold").addEventListener("change", () => drawFillPreview());
  showThresholdPreview();
  bind("#nolimit", "nolimit", Boolean, () => { $("#size-field").classList.toggle("off", opt.nolimit); });
  bind("#start", "start");
  bind("#rotate", "rotate", Boolean, async () => {
    if (opt.rotate) await loadRot().catch(() => { opt.rotate = false; $("#rotate").checked = false; });
    if (selected) selectFlag(selected);
  });
  bind("#marks", "marks", Boolean, () => { if (show.grid && !intro.on && !(run && run.pool)) { drawStage(show.grid, show.filled); describe(); } });
  bind("#simplicity", "simplicity", Number, () => { drawFillPreview(); if (show.filled) { show.filled = null; fillGaps({ again: true }); } });
  bind("#cantons", "cantons", Boolean, () => { drawFillPreview(); if (show.filled) { show.filled = null; fillGaps({ again: true }); } });
  $("#go").addEventListener("click", () => make());
  $("#more").addEventListener("click", () => make({ keep: true }));
  $("#undo").addEventListener("click", undoStep);
  $("#link").addEventListener("click", copyLink);
  $("#settings").addEventListener("toggle", () => drawFillPreview());
  $("#status").addEventListener("click", e => {
    if (!e.target.closest("[data-act=marks]")) return;
    opt.marks = !opt.marks; $("#marks").checked = opt.marks;
    if (show.grid && !(run && run.pool)) { drawStage(show.grid, show.filled); describe(); }
  });
  $("#reset-settings").addEventListener("click", () => {
    Object.assign(opt, OPT_DEFAULTS, { set: opt.set });
    Object.assign(choice, { categories: [...CHOICE_DEFAULTS.categories], colours: [...COLOURS], whole: false, emoji: false });
    syncInputs(); changed(); showThresholdPreview(); drawFillPreview();
    toast("Every setting is back to its default.");
  });
  $("#stop").addEventListener("click", () => run && run.pool && run.pool.stop());
  $("#watch-on").addEventListener("change", e => { opt.watch = e.target.value !== "off"; opt.slow = opt.watch ? +e.target.value : 0; });
  $("#fill").addEventListener("click", fillGaps);
  $("#clear").addEventListener("click", clearGrid);
  $("#unpin").addEventListener("click", () => { pushUndo("Every flag unpinned"); show.hand = new Set(); drawStage(show.grid, show.filled); updateGo(); if (run.edited) describe(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closePicker();
    const typing = e.target.closest && e.target.closest("input, select, textarea");
    if (typing || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undoStep(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redoStep(); }
  });
  document.addEventListener("mousedown", e => {
    const p = $("#picker");
    if (!p.hidden && !p.contains(e.target) && !(show.cv && show.cv.contains(e.target))) closePicker();
  });
  $("#png").addEventListener("click", () => downloadPng(false));
  $("#png-names").addEventListener("click", () => downloadPng(true));
  if (canShareFiles) $("#png span").textContent = "Share Mega-Flag";
  $("#f-more").addEventListener("click", () => {
    const box = $("#more-filters");
    box.hidden = !box.hidden;
    $("#f-more").setAttribute("aria-expanded", String(!box.hidden));
    renderGrid();
  });
  $("#tie-prev").addEventListener("click", () => { run.tie = (run.tie - 1 + run.ties.length) % run.ties.length; showTie(); });
  $("#tie-next").addEventListener("click", () => { run.tie = (run.tie + 1) % run.ties.length; showTie(); });
  $("#filter").addEventListener("input", renderGrid);
  for (const id of ["#f-category", "#f-colour", "#f-shape", "#f-fit"]) $(id).addEventListener("change", renderGrid);
  const showDir = () => {
    $("#f-dir").classList.toggle("down", sortDown);
    $("#f-dir").setAttribute("aria-label", sortDown ? "Descending: click for ascending" : "Ascending: click for descending");
    $("#f-dir").title = $("#f-dir").getAttribute("aria-label");
  };
  $("#f-sort").addEventListener("change", () => { sortDown = !!(SORTS[$("#f-sort").value] || {}).down; showDir(); renderGrid(); });
  $("#f-dir").addEventListener("click", () => { sortDown = !sortDown; showDir(); renderGrid(); });
  showDir();
  $("#f-reset").addEventListener("click", () => {
    $("#filter").value = "";
    for (const id of ["#f-category", "#f-colour", "#f-shape", "#f-fit"]) $(id).value = "";
    $("#f-sort").value = "name";
    sortDown = false; showDir();
    renderGrid();
  });
  fillExploreFilters();
  let lastW = innerWidth;
  addEventListener("resize", () => {
    placeDetail();
    if (intro.on || Math.abs(innerWidth - lastW) < 40 || !show.grid) return;
    lastW = innerWidth; drawStage(show.grid, show.filled);
  });
  // more filters open from the start when one of them is in use
  if ($("#f-shape").value || $("#f-fit").value) $("#more-filters").hidden = false;
  renderGrid();
  window.MegaFlagPage = { core, DB, opt, h, $, esc, canvas, name, flagImg, srcOf, fileOf, setCodes, scoreOf,
    adjacency, scoreTableOf, loadProfiles, profileOf, stripCanvas, pairView, showTip, hideTip, getRun: () => run };
  setStatus("");
  if (opt.rotate) loadRot().catch(() => { opt.rotate = false; $("#rotate").checked = false; });
  // a link to a mega flag opens it; otherwise the flags slide by until a mega flag is made
  readHash().then(found => {
    if (found) { syncInputs(); showCounts(); fillStarts(); fillExploreFilters(); renderGrid(); showThresholdPreview(); }
    else startIntro();
  }).catch(e => { console.error(e); startIntro(); });
  addEventListener("hashchange", () => readHash().then(found => { if (found) { syncInputs(); showCounts(); renderGrid(); showThresholdPreview(); } }));
}
function fillStarts() {
  const sel = $("#start"), keep = opt.start;
  sel.replaceChildren(h("option", { value: "" }, "every flag (best)"),
    ...setCodes().slice().sort((a, b) => name(a).localeCompare(name(b))).map(c => h("option", { value: c }, name(c))));
  sel.value = setCodes().includes(keep) ? keep : "";
  opt.start = sel.value;
}

init();
})();
