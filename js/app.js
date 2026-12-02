/* Mega Flag: the page. The search is in core.js, the made-up flags for the gaps in fictional.js. */
(() => {
"use strict";

const DB = window.MEGAFLAG_DB;
const core = MegaFlagCore();
const { SIDES, NAMES } = core;
const PARAMS = core.DEFAULT_PARAMS;
const ALL_CODES = Object.keys(DB.flags);
const PAL = DB.palette;                                    // colour name -> [r, g, b]
const LETTER_TO_NAME = Object.fromEntries(Object.entries(DB.letters).map(([n, l]) => [l, n]));
const GAP = "#dfe2e7";
const TOLERANCE = PARAMS.tolerance;
const SETS = [
  ["countries", "Countries"],
  ["iso", "Countries and territories"],
  ["emoji", "Every flag with an emoji"],
  ["all", "Everything, with US states and more"],
];
const SIDE_TEXT = { top: "Above", bottom: "Below", left: "On the left", right: "On the right" };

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
  set: "iso", strictness: "loose", rows: 6, cols: 8, time: 15, nolimit: false, start: "",
  look: "original", simplicity: 0.3, cantons: true, watch: false, slow: 0, roughMin: 50,
};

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
const setCodes = () => DB.sets[opt.set];

const Fictional = MegaFlagFictional(core, PAL, {
  gridOf: c => FLAGS[c] && FLAGS[c].grid,
  nameOf: c => DB.flags[c] ? DB.flags[c].name : c,
  drawReal: (ctx, c, x, y, w, hgt, style) => drawFlag(ctx, c, style, x, y, w, hgt),
});
const name = c => DB.flags[c] ? DB.flags[c].name : Fictional.isFake(c) && Fictional.get(c) ? Fictional.get(c).name : c;

const adjCache = new Map(), roughCache = new Map();
const NO_ROUGH = { rough: new Set(), why: {}, accepted: null, refused: null };
// rmin: the share (in %) of a side that must have the same colour for a rough match, or null: no
// rough matches
function adjacency(level = opt.strictness, set = opt.set, rmin = opt.roughMin) {
  const key = level + "|" + set + "|" + (rmin == null ? "exact" : rmin);
  if (!adjCache.has(key)) {
    const fullKey = level;
    if (!adjCache.has(fullKey)) adjCache.set(fullKey, core.buildAdjacency(ALL_CODES, c => edgesOf(c, level), TOLERANCE, true));
    const adj = core.restrict(adjCache.get(fullKey), new Set(DB.sets[set]));
    // sides that match nothing get rough matches, so that every flag can be used on every side
    roughCache.set(key, rmin == null ? NO_ROUGH : core.addRoughMatches(adj, Object.keys(adj), c => edgesOf(c, level), rmin / 100));
    adjCache.set(key, adj);
  }
  return adjCache.get(key);
}
/** rough matches: { rough: Set("a side b"), why: {code: {side: reason}} } */
function roughMatches(level = opt.strictness, set = opt.set, rmin = opt.roughMin) {
  adjacency(level, set, rmin);
  return roughCache.get(level + "|" + set + "|" + (rmin == null ? "exact" : rmin));
}
/** the rough matches the current run was made with */
const runRough = () => run ? roughMatches(run.cfg.strictness, run.cfg.flag_set, run.cfg.rough_min).rough : NO_ROUGH.rough;

/* ------------------------------------------------------------------ images */
const imgPromises = new Map(), imgReady = new Map();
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
  ctx.drawImage(im, g.bx, g.by, g.bw, g.bh, x, y, ww, hgt);
}
const tileCache = new Map();
function pixelCanvas(c, level) {
  const key = `px|${c}|${level}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const grid = FLAGS[c].grid;
  const cv = canvas(grid[0].length, grid.length), ctx = cv.getContext("2d");
  const img = ctx.createImageData(cv.width, cv.height), d = img.data;
  let p = 0;
  for (const row of grid) for (const ch of row) {
    const n = LETTER_TO_NAME[ch];
    if (n !== core.NONE) { const col = PAL[core.fold(n, level)]; d[p] = col[0]; d[p + 1] = col[1]; d[p + 2] = col[2]; d[p + 3] = 255; }
    p += 4;
  }
  ctx.putImageData(img, 0, 0);
  tileCache.set(key, cv);
  return cv;
}
/* the flag in the reduced palette, as the matching sees it */
function simplifiedCanvas(c, w, hgt, level) {
  const key = `s|${c}|${w}|${hgt}|${level}`;
  if (tileCache.has(key)) return tileCache.get(key);
  if (tileCache.size > 3000) tileCache.clear();
  const src = canvas(w, hgt), sctx = src.getContext("2d", { willReadFrequently: true });
  drawFitted(sctx, c, 0, 0, w, hgt);
  const cls = core.classifyPixels(sctx.getImageData(0, 0, w, hgt).data, PARAMS);
  const lut = core.foldLut(level);
  const rgba = [...NAMES.map(n => [...PAL[n], 255]), [0, 0, 0, 0]];
  const cv = canvas(w, hgt), ctx = cv.getContext("2d");
  const img = ctx.createImageData(w, hgt), d = img.data;
  for (let p = 0; p < cls.length; p++) {
    const col = rgba[lut[cls[p]]];
    d[p * 4] = col[0]; d[p * 4 + 1] = col[1]; d[p * 4 + 2] = col[2]; d[p * 4 + 3] = col[3];
  }
  ctx.putImageData(img, 0, 0);
  tileCache.set(key, cv);
  return cv;
}
/** One flag tile; its image must be loaded (ensureImgs). */
function drawFlag(ctx, c, style, x, y, w, hgt, level = opt.strictness) {
  if (Fictional.isFake(c)) { Fictional.draw(ctx, c, x, y, w, hgt, style); return; }
  if (style === "simplified" && canRead) ctx.drawImage(simplifiedCanvas(c, Math.max(1, Math.round(w)), Math.max(1, Math.round(hgt)), level), x, y, w, hgt);
  else if (style === "simplified") { ctx.imageSmoothingEnabled = false; ctx.drawImage(pixelCanvas(c, level), x, y, w, hgt); ctx.imageSmoothingEnabled = true; }
  else drawFitted(ctx, c, x, y, w, hgt);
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
  grid.forEach((row, y) => row.forEach((c, x) => { if (c) drawFlag(ctx, c, opt.look, x * tw, y * th, tw, th); }));
  if (filled) {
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
      else if (m.type === "improve") { globalBest = Math.max(globalBest, m.score); hooks.onImprove(m); }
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

/* ------------------------------------------------------------------ making a mega flag */
let run = null;          // the current or last search
const show = { grid: null, base: null, filled: null, cv: null, tw: 0, hand: new Set() };
// editing by hand: show.base is the grid being edited, show.hand the cells ("x,y") placed by hand
const edit = { on: false };

function searchConfig() {
  const cfg = {
    mode: opt.nolimit ? "center" : "rect", search: "bnb", rect_anchor: "free",
    max_rows: opt.nolimit ? null : opt.rows, max_cols: opt.nolimit ? null : opt.cols,
    max_states: null, max_flags: null, reuse_flags: false, prune: true, group_flags: true,
    find_ties: true, random_order: true, seed: Math.floor(Math.random() * 2 ** 31),
    strictness: opt.strictness, flag_set: opt.set,
    rough_min: opt.roughMin, rough: opt.roughMin == null ? null : [...roughMatches().rough],
  };
  return cfg;
}
function setStatus(html) { $("#status").innerHTML = html; }

async function make(timeOverride, fixed) {
  if (run && run.pool) run.pool.stop();
  const cfg = searchConfig();
  if (fixed) {
    // continue from a grid edited by hand: keep its flags where they are, with the flag set and
    // colour matching they were placed with
    Object.assign(cfg, { mode: "rect", max_rows: show.base.length, max_cols: show.base[0].length, fixed,
                         strictness: run.cfg.strictness, flag_set: run.cfg.flag_set, rough: run.cfg.rough, rough_min: run.cfg.rough_min });
  } else show.hand = new Set();
  const adj = adjacency(cfg.strictness, cfg.flag_set, cfg.rough_min);
  const probe = new core.MegaFlagSearch(cfg, adj);
  const starts = fixed ? [fixed[0][2]] : opt.start && adj[opt.start] ? [opt.start] : probe.defaultStarts();
  const watching = opt.watch;
  const workers = fixed || (watching && opt.slow > 0) ? 1 : Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) / 2) || 1));
  const budget = timeOverride || opt.time;
  // the time is shared by the start flags; each gets its turn on one of the workers
  cfg.time_limit = Math.max(0.05, budget * workers / starts.length);
  const me = run = { cfg, starts, results: new Array(starts.length), ties: [], tie: 0, best: null, done: 0, t0: performance.now(), budget, fixed: fixed ? fixed.length : 0 };
  leaveEdit();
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
    onImprove: m => {
      if (me.best && me.best.score >= m.score) return;
      me.best = m;
      showPlacements(m.placements);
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
  if (ok === null) return;
  finishRun(me, ok);
}
function progress(me) {
  const secs = (performance.now() - me.t0) / 1000;
  $("#progress").firstElementChild.style.width = Math.min(100, Math.max(me.done / me.starts.length, secs / me.budget) * 100) + "%";
  setStatus(`Searching… ${me.best ? `best so far: <b>${me.best.score}</b> flags` : ""}`);
}
function finishRun(me, ok) {
  const done = me.results.filter(Boolean);
  if (!done.length && !me.best) { setStatus("Stopped before anything was found."); return; }
  const bestScore = Math.max(me.best ? me.best.score : 0, ...done.map(r => r.score));
  // every distinct mega flag with the best score, from all start flags. Flags that could swap
  // places do not make another layout: each flag is compared by its exact neighbours on the
  // sides where it touches another flag (a side on the edge or next to a gap does not count;
  // rough matches do not count either), so two flags with the same neighbours on those sides
  // are the same there.
  const rough = roughMatches(me.cfg.strictness, me.cfg.flag_set, me.cfg.rough_min).rough;
  const exact = adjacency(me.cfg.strictness, me.cfg.flag_set, false);
  const sideSig = new Map();
  const sigOf = (c, s) => {
    const k = c + " " + s;
    if (!sideSig.has(k)) sideSig.set(k, exact[c] ? [...new Set(exact[c][s])].sort().join(",") : c);
    return sideSig.get(k);
  };
  const STEP = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  const canon = pl => {
    const at = new Set(pl.map(([x, y]) => x + "," + y));
    return pl.map(([x, y, c]) => [x, y, core.SIDES.map(s => at.has(x + STEP[s][0] + "," + (y + STEP[s][1])) ? sigOf(c, s) : "").join("|")]);
  };
  const seen = new Set(), kept = [];
  for (const r of done) {
    if (r.score !== bestScore) continue;
    for (const pl of r.alts || [r.placements]) {
      const k = core.placementKey(canon(pl));
      if (seen.has(k)) continue;
      seen.add(k);
      // skip near-copies: one flag swapped, added or removed compared with a layout already listed
      const m = core.layoutCells(canon(pl));
      if (kept.some(o => core.nearSame(o, m))) continue;
      kept.push(m); me.ties.push(pl);
    }
  }
  if (!me.ties.length && me.best) me.ties.push(me.best.placements);
  // the layouts with the fewest rough joins first
  const rj = new Map(me.ties.map(pl => [pl, core.roughJoins(pl, rough)]));
  me.ties.sort((a, b) => rj.get(a) - rj.get(b));
  me.score = bestScore;
  me.complete = ok && done.length === me.starts.length && done.every(r => r.complete);
  me.stopped = !ok && !me.timedOut;          // the Stop button, not the time running out
  me.tie = 0;
  showTie();
}
function gridOf(placements) {
  const cfg = run.cfg;
  const rows = cfg.mode === "rect" ? cfg.max_rows : Math.max(...placements.map(p => p[1])) + 1;
  const cols = cfg.mode === "rect" ? cfg.max_cols : Math.max(...placements.map(p => p[0])) + 1;
  // never smaller than the mega flag itself
  const w = Math.max(...placements.map(p => p[0])) + 1, hh = Math.max(...placements.map(p => p[1])) + 1;
  return core.toGrid({ rows: Math.max(rows, hh), cols: Math.max(cols, w), placements });
}
const showPlacements = rafThrottle(() => { if (run && run.best) drawStage(gridOf(run.best.placements), null); });
function showTie() {
  const me = run, n = me.ties.length;
  show.filled = null;
  me.edited = false;
  show.base = gridOf(me.ties[me.tie]);
  drawStage(show.base, null);
  $("#actions").hidden = false;
  $("#ties").hidden = n < 2;
  $("#tie-label").textContent = `layout ${me.tie + 1} of ${n}${n >= 24 ? "+" : ""}`;
  $("#fill").textContent = "Fill the gaps";
  $("#fill").hidden = !show.grid.flat().some(c => !c);
  describe();
}
function describe() {
  const me = run, g = show.base, rows = g.length, cols = g[0].length;
  if (edit.on || me.edited) {
    const n = g.flat().filter(Boolean).length;
    setStatus(`<b>${n} flag${n === 1 ? "" : "s"}</b>, ${rows} × ${cols}, ${edit.on ? "being arranged by hand" : "arranged by hand"}.` +
      (show.hand.size && !show.filled ? ` <span class="muted">Flags you placed have a blue dot.</span>` : "") + fillText());
    return;
  }
  const full = me.score === rows * cols;
  const time = me.budget >= 60 ? `${me.budget / 60} minute${me.budget > 60 ? "s" : ""}` : `${me.budget} seconds`;
  const nRough = core.roughJoins(me.ties[me.tie], runRough());
  let text = `<b>${me.score} flags</b>, ${rows} × ${cols}${me.fixed ? `, keeping the ${me.fixed} flag${me.fixed > 1 ? "s" : ""} that were on the grid` : ""}. `;
  if (me.stopped) text += "You stopped the search: a bigger one may exist.";
  else if (me.complete) text += full ? (nRough ? "Every cell is filled." : "Every cell is filled: a perfect mega flag.")
    : me.fixed ? `This is the most flags possible around the ${me.fixed} you kept.` : "This is the biggest mega flag possible with these settings.";
  else text += full ? (nRough ? "Every cell is filled." : "Every cell is filled: a perfect mega flag.") : `The biggest found in ${time}. Search longer to try for a bigger one.`;
  if (me.ties.length > 1) text += ` There are other layouts with as many flags: use ‹ ›.`;
  if (nRough) text += ` <span class="note">${nRough} join${nRough > 1 ? "s" : ""} only roughly match (orange marks).</span>`;
  setStatus(text + fillText());
}
function fillText() {
  const f = show.filled;
  let text = "";
  if (f) {
    const made = f.result.fakes.length, approx = f.result.fakes.filter(id => !Fictional.get(id).exact).length;
    const reused = f.result.reused.filter(u => f.inSearch.has(u.code)).length;
    const parts = [];
    if (reused) parts.push(`${reused} flag${reused > 1 ? "s" : ""} used again (green outline)`);
    if (made) parts.push(`${made} made-up flag${made > 1 ? "s" : ""} (dark outline${approx ? `, orange where the edges only roughly match` : ""})`);
    text += `<br>Gaps filled: ${parts.join(", ")}.`;
    if (f.added.length) text += ` <span class="note">${esc(f.added.map(name).join(", "))} also fit${f.added.length > 1 ? "" : "s"} a gap: a longer search may find a bigger mega flag.</span>`;
    if (f.result.unfilled.length) text += ` ${f.result.unfilled.length} gap${f.result.unfilled.length > 1 ? "s" : ""} could not be filled.`;
  }
  return text;
}

/* the mega flag on the page */
async function drawStage(grid, filled) {
  show.grid = grid;
  const stage = $("#stage");
  const rows = grid.length, cols = grid[0].length;
  const avail = Math.max(stage.clientWidth, 260);
  const maxH = Math.max(220, innerHeight * 0.62);
  const tw = Math.max(12, Math.min(160, Math.floor(avail / cols), Math.floor(maxH / rows * 1.5)));
  const token = show.token = {};
  const cv = await renderMega(grid, tw, devicePixelRatio || 1, filled);
  if (show.token !== token) return;
  cv.style.width = cols * tw + "px";
  cv.className = "mega";
  stage.replaceChildren(cv);
  show.cv = cv; show.tw = tw;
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
  if (edit.on) {
    // faint cell lines, so that empty cells can be found
    const ctx = cv.getContext("2d"), th = Math.round(tw * 2 / 3);
    ctx.strokeStyle = "rgba(20,33,61,.18)"; ctx.lineWidth = 1;
    for (let x = 1; x < cols; x++) { ctx.beginPath(); ctx.moveTo(x * tw + .5, 0); ctx.lineTo(x * tw + .5, rows * th); ctx.stroke(); }
    for (let y = 1; y < rows; y++) { ctx.beginPath(); ctx.moveTo(0, y * th + .5); ctx.lineTo(cols * tw, y * th + .5); ctx.stroke(); }
  }
  hideTip();
  // rough joins: a short dashed orange mark across the border (not in the downloaded image)
  const rough = runRough();
  if (rough.size) {
    const ctx = cv.getContext("2d"), th = Math.round(tw * 2 / 3), len = th * 0.5, lw = Math.max(2, tw / 40);
    ctx.lineWidth = lw; ctx.setLineDash([lw * 1.6, lw * 1.2]);
    grid.forEach((row, y) => row.forEach((c, x) => {
      if (!c || Fictional.isFake(c)) return;
      const r = row[x + 1], b = grid[y + 1] && grid[y + 1][x];
      const marks = [];
      if (r && rough.has(`${c} right ${r}`)) marks.push([(x + 1) * tw, y * th + (th - len) / 2, (x + 1) * tw, y * th + (th + len) / 2]);
      if (b && rough.has(`${c} bottom ${b}`)) marks.push([x * tw + (tw - len) / 2, (y + 1) * th, x * tw + (tw + len) / 2, (y + 1) * th]);
      for (const [x0, y0, x1, y1] of marks) {
        for (const [col, off] of [["#fff", 0], ["#e07b12", lw * 1.4]]) {
          ctx.strokeStyle = col; ctx.lineDashOffset = off; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
      }
    }));
    ctx.setLineDash([]);
  }
  stage.classList.toggle("editing", edit.on);
  cv.addEventListener("click", ev => {
    if (!edit.on) return;
    const r = cv.getBoundingClientRect();
    openPicker(Math.floor((ev.clientX - r.left) / r.width * cols), Math.floor((ev.clientY - r.top) / r.height * rows), ev);
  });
  cv.addEventListener("mousemove", ev => {
    const r = cv.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * cols), y = Math.floor((ev.clientY - r.top) / r.height * rows);
    const c = grid[y] && grid[y][x];
    if (!c) { showTip(edit.on ? "click to put a flag here" : '<span class="tt-muted">gap</span>', ev); return; }
    if (Fictional.isFake(c)) {
      const f = Fictional.get(c);
      showTip(`<b>Made-up flag</b><br>${esc(f.kind)}<br><span class="tt-muted">${f.exact ? "matches all its neighbours" : "its edges roughly match its neighbours"}</span>`, ev);
    } else if (filled && filled.reusedAt.has(y + "," + x)) {
      showTip(`<b>${esc(name(c))}</b><br><span class="tt-muted">${filled.inSearch.has(c) ? "used again to fill a gap" : "fills a gap; the search did not use it"}</span>`, ev);
    } else showTip(`<b>${esc(name(c))}</b>`, ev);
  });
  cv.addEventListener("mouseleave", hideTip);
}

async function fillGaps() {
  if (show.filled) { show.filled = null; drawStage(show.base, null); $("#fill").textContent = "Fill the gaps"; describe(); return; }
  const btn = $("#fill");
  btn.disabled = true;
  const grid = show.base;
  const result = await Fictional.fillGaps(grid, {
    level: run.cfg.strictness, tolerance: TOLERANCE, params: PARAMS, simplicity: opt.simplicity, cantons: opt.cantons,
    real: { codes: DB.sets[run.cfg.flag_set], reuse: true, allowSelf: true },
    edgesOf: c => edgesOf(c, run.cfg.strictness),
  }, (n, t) => { btn.textContent = `Filling… ${n}/${t}`; });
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

async function downloadPng() {
  const cv = await renderMega(show.grid, 300, 1, show.filled);
  cv.toBlob(b => download(`mega-flag-${run.score}-flags${show.filled ? "-filled" : ""}.png`, b));
}

/* ------------------------------------------------------------------ editing by hand */
function enterEdit() {
  edit.on = true;
  show.filled = null;
  show.base = show.base.map(r => r.slice());
  $("#actions").hidden = true; $("#editbar").hidden = false;
  drawStage(show.base, null);
  describe();
}
function leaveEdit(keep) {
  closePicker();
  if (!edit.on) return;
  edit.on = false;
  $("#editbar").hidden = true;
  if (keep) {
    run.edited = true;
    $("#actions").hidden = false; $("#ties").hidden = true;
    $("#fill").textContent = "Fill the gaps"; $("#fill").hidden = !show.base.flat().some(c => !c);
    drawStage(show.base, null);
    describe();
  }
}
/** flags of the set that fit at (x, y): not on the grid yet, and matching every neighbour */
function fitsAt(x, y) {
  const g = show.base, adj = adjacency(run.cfg.strictness, run.cfg.flag_set, run.cfg.rough_min);
  const used = new Set(g.flat().filter(Boolean));
  const nbs = [];
  for (const [s, dx, dy] of [["top", 0, -1], ["right", 1, 0], ["bottom", 0, 1], ["left", -1, 0]]) {
    const n = g[y + dy] && g[y + dy][x + dx];
    if (n) nbs.push([s, n]);
  }
  return DB.sets[run.cfg.flag_set].filter(c => !used.has(c) && adj[c] && nbs.every(([s, n]) => adj[c][s].includes(n)))
    .sort((a, b) => name(a).localeCompare(name(b)));
}
function openPicker(x, y, ev) {
  const g = show.base, cur = g[y] && g[y][x];
  if (cur === undefined) return;
  hideTip();
  const box = $("#picker");
  const list = h("div", { class: "picker-list" });
  const fits = fitsAt(x, y);
  const put = c => {
    g[y][x] = c;
    if (c) show.hand.add(x + "," + y); else show.hand.delete(x + "," + y);
    closePicker(); drawStage(g, null); describe();
  };
  const fill = q => {
    const shown = fits.filter(c => !q || name(c).toLowerCase().includes(q.toLowerCase()));
    list.replaceChildren(...shown.map(c => h("button", { type: "button", title: name(c), onclick: () => put(c) }, flagImg(c), h("span", null, name(c)))));
    if (!shown.length) list.append(h("p", { class: "empty" }, fits.length ? "No flag with that name fits here." :
      "No flag fits here: it would have to match all its neighbours."));
  };
  const filter = h("input", { type: "search", placeholder: `Find a flag (${fits.length} fit)…`, oninput: e => fill(e.target.value) });
  box.replaceChildren(
    h("div", { class: "picker-head" },
      h("b", null, cur ? name(cur) : `Row ${y + 1}, column ${x + 1}`),
      cur ? h("button", { class: "btn small", type: "button", onclick: () => put(null) }, "Remove") : null,
      h("button", { class: "btn small", type: "button", "aria-label": "close", onclick: closePicker }, "✕")),
    filter, list);
  fill("");
  box.hidden = false;
  const r = box.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(ev.clientX + 10, innerWidth - r.width - 8)) + "px";
  box.style.top = Math.max(8, Math.min(ev.clientY + 10, innerHeight - r.height - 8)) + "px";
  if (matchMedia("(hover: hover)").matches) filter.focus();
}
function closePicker() { $("#picker").hidden = true; }
function continueSearch() {
  const fixed = [];
  show.base.forEach((row, y) => row.forEach((c, x) => { if (c) fixed.push([x, y, c]); }));
  if (!fixed.length) { show.hand = new Set(); make(); return; }
  make(null, fixed);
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
  for (const [x, y, c] of t.placed) drawFlag(ctx, c, "original", px(x) + 1, py(y) + 1, tw - 1, th - 1);
  ctx.strokeStyle = "#14213d"; ctx.lineWidth = 2;
  ctx.strokeRect(px(0) + 1, py(0) + 1, tw - 1, th - 1);
  ctx.lineWidth = 1;
}

/* ------------------------------------------------------------------ explore the flags */
let selected = null;
function renderGrid() {
  const q = $("#filter").value.trim().toLowerCase();
  const codes = setCodes().filter(c => !q || name(c).toLowerCase().includes(q) || c === q)
    .sort((a, b) => name(a).localeCompare(name(b)));
  $("#count").textContent = `${codes.length} flag${codes.length === 1 ? "" : "s"}`;
  $("#grid").replaceChildren(...codes.map(c => h("button", { class: "tile" + (c === selected ? " on" : ""), type: "button", title: name(c), onclick: () => selectFlag(c) },
    flagImg(c), h("span", null, name(c)))));
}
function flagImg(c, cls = "") {
  return h("img", { src: srcOf(c), alt: "", loading: "lazy", class: (DB.flags[c].shaped ? "shaped " : "") + cls });
}
async function selectFlag(c) {
  selected = c;
  renderGrid();
  const box = $("#detail");
  box.hidden = false;
  const adj = adjacency();
  await ensureImgs([c]);
  const simp = canvas(300, 200);
  drawFlag(simp.getContext("2d"), c, "simplified", 0, 0, 300, 200);
  const { rough, why: whyAll } = roughMatches();
  const why = whyAll[c] || {};
  const side = s => {
    const list = [...new Set(adj[c][s])].filter(o => o !== c).sort((a, b) => name(a).localeCompare(name(b)));
    const isRough = o => rough.has(`${c} ${s} ${o}`);
    const nRough = list.filter(isRough).length;
    const because = why[s] === "mixed" ? "a mix of two colours: also plain sides of either colour"
      : why[s] === "corners" ? "no exact match: matching once thin corner colours are ignored"
      : why[s] ? `no exact match: the same colour on at least ${why[s]}% of the side` : "";
    return h("div", { class: "side", "data-side": s },
      h("h4", null, `${SIDE_TEXT[s]} `, h("span", { class: "muted" }, list.length ? `${list.length} flag${list.length > 1 ? "s" : ""}` +
        (nRough ? nRough === list.length ? ", roughly" : `, ${nRough} roughly` : "") : "nothing fits")),
      because ? h("p", { class: "small muted" }, because) : null,
      h("div", { class: "minis" }, list.map(o => h("button", { class: "mini" + (isRough(o) ? " rough" : ""), type: "button",
        title: name(o) + (isRough(o) ? " (rough match)" : ""), onclick: () => selectFlag(o) }, flagImg(o)))));
  };
  const reason = Object.keys(why).length ? "Rough matches (dashed) stand in where no flag matches a side exactly." : "";
  box.replaceChildren(
    h("div", { class: "detail-head" },
      h("div", null, h("h3", null, name(c)), reason ? h("p", { class: "small muted" }, reason) : null, h("button", { class: "btn small", type: "button", onclick: () => { selected = null; box.hidden = true; renderGrid(); } }, "Close")),
      h("figure", null, h("img", { src: `data/flags/${fileOf(c)}.png`, alt: "", class: "big real" }),
        h("figcaption", null, Math.abs(DB.flags[c].original_aspect - 1.5) < 0.03 ? "the flag" : "the real flag")),
      ...(Math.abs(DB.flags[c].original_aspect - 1.5) < 0.03 || DB.flags[c].shaped ? [] :
        [h("figure", null, flagImg(c, "big"), h("figcaption", null,
          DB.flags[c].tile ? "on its tile: background widened or narrowed" : "on its tile: stretched"))]),
      h("figure", null, simp, h("figcaption", null, "its colours, as the matching reads them"))),
    h("div", { class: "sides" }, SIDES.map(side)));
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  showScores(c, box).catch(e => console.error(e));
}

/* ------------------------------------------------------------------ match scores (experimental) */
// The real colours along each side (data/profiles.js, loaded when first needed) give each pair
// of touching sides a score (core.sideScore). Shown under each side of the flag's detail, next
// to the matching by colour runs, to tune the score before the search uses it.
let profilesPromise = null;
function loadProfiles() {
  if (!profilesPromise) profilesPromise = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = "data/profiles.js";
    sc.onload = () => resolve(window.MEGAFLAG_PROFILES);
    sc.onerror = () => reject(new Error("cannot load the side colours"));
    document.head.append(sc);
  });
  return profilesPromise;
}
const profCache = new Map();
function profileOf(c, s) {
  const P = window.MEGAFLAG_PROFILES.flags[c];
  if (!P) return null;
  const k = c + " " + s;
  if (!profCache.has(k)) profCache.set(k, P[s].map(core.decodeProfile));
  return profCache.get(k);
}
const SCORE_SHOWN = 12;
async function showScores(c, box) {
  await loadProfiles();
  if (selected !== c) return;
  const exact = adjacency(opt.strictness, opt.set, null);
  const { rough } = roughMatches();
  for (const s of SIDES) {
    const el = box.querySelector(`.side[data-side="${s}"]`);
    const mine = profileOf(c, s);
    if (!el || !mine) continue;
    const scored = [];
    for (const o of setCodes()) {
      if (o === c) continue;
      const theirs = profileOf(o, OPPOSITE_SIDE[s]);
      if (theirs) scored.push([o, core.sideScore(mine, theirs, opt.strictness)]);
    }
    scored.sort((a, b) => b[1].score - a[1].score);
    const compare = h("div", { class: "compare" });
    const chip = ([o, r]) => {
      const today = exact[c][s].includes(o) ? "exact" : rough.has(`${c} ${s} ${o}`) ? "rough" : "none";
      return h("button", { class: "score-chip " + today, type: "button",
        title: `${name(o)}: score ${Math.round(r.score * 100)}%` + (today === "exact" ? ", an exact match today" : today === "rough" ? ", a rough match today" : ", no match today"),
        onclick: () => showCompare(compare, c, s, o, r) }, flagImg(o), h("span", null, `${Math.round(r.score * 100)}`));
    };
    el.append(h("div", { class: "by-score" },
      h("p", { class: "small muted" }, "By score (experimental): ", h("span", { class: "key exact" }, "exact today"), " ",
        h("span", { class: "key rough" }, "rough today"), " ", h("span", { class: "key none" }, "no match today")),
      h("div", { class: "score-chips" }, scored.slice(0, SCORE_SHOWN).map(chip)),
      compare));
  }
}
const OPPOSITE_SIDE = { top: "bottom", bottom: "top", left: "right", right: "left" };
/** a side's colours as a strip, first sample on the left */
function stripCanvas(p) {
  const cv = canvas(p.n, 1), ctx = cv.getContext("2d"), img = ctx.createImageData(p.n, 1);
  for (let i = 0; i < p.n; i++) {
    img.data.set([p.rgb[3 * i], p.rgb[3 * i + 1], p.rgb[3 * i + 2], p.alpha && !p.alpha[i] ? 0 : 255], 4 * i);
  }
  ctx.putImageData(img, 0, 0);
  cv.className = "strip";
  return cv;
}
function showCompare(box, c, s, o, r) {
  const a = profileOf(c, s)[r.depths[0]], b = profileOf(o, OPPOSITE_SIDE[s])[r.depths[1]];
  const along = s === "top" || s === "bottom" ? "left to right" : "top to bottom";
  const depth = i => `${window.MEGAFLAG_PROFILES.depths[i] * 100}% in`;
  box.replaceChildren(
    h("div", { class: "compare-head" }, h("b", null, `${name(c)} (${s}) and ${name(o)}: ${Math.round(r.score * 100)}%`),
      h("button", { class: "btn small", type: "button", onclick: () => box.replaceChildren() }, "\u2715")),
    h("div", { class: "strips" },
      h("span", null, `${name(c)}, ${depth(r.depths[0])}`), stripCanvas(a),
      h("span", null, `${name(o)}, ${depth(r.depths[1])}`), stripCanvas(b)),
    h("p", { class: "small muted" }, `Colours ${along}. Colour agreement ${Math.round(r.agree * 100)}%` +
      (r.gradient ? `, gradient ${Math.round(r.gradient * 100)}% (a plain side next to a mix of its colour and one other)` : "") +
      ". The best of the two depths of each side is used."));
}

/* ------------------------------------------------------------------ rough matches threshold */
const SIDE_WORD = { top: "top", right: "right", bottom: "bottom", left: "left" };
/** two flags touching along a side: a on the side given, b beyond it */
function pairView(m, label, cls) {
  const vertical = m.side === "top" || m.side === "bottom";
  const first = m.side === "top" || m.side === "left" ? m.b : m.a, second = first === m.a ? m.b : m.a;
  return h("figure", { class: "pair " + cls },
    h("div", { class: "pair-flags" + (vertical ? " vertical" : "") }, flagImg(first), flagImg(second)),
    h("figcaption", null, h("b", null, label + ` ${Math.round(m.agree * 100)}%`), h("br"),
      `${name(m.a)} (${SIDE_WORD[m.side]}) and ${name(m.b)}`));
}
function showRoughPreview() {
  const box = $("#rough-preview"), out = $("#rough-value");
  if (opt.roughMin == null) {
    out.textContent = "off";
    box.replaceChildren(h("p", { class: "small muted" }, "Only exact matches: sides that match no flag exactly stay without a neighbour."));
    return;
  }
  out.textContent = `at least ${opt.roughMin}% the same colour`;
  const { accepted, refused, why } = roughMatches();
  const sides = Object.values(why).reduce((n, w) => n + Object.keys(w).length, 0);
  box.replaceChildren(
    h("p", { class: "small muted" }, `${sides} side${sides === 1 ? "" : "s"} with no exact match get rough matches. ` +
      "Always accepted: sides that match once thin corner colours are ignored, and a side mixing two colours next to a plain side of either."),
    h("div", { class: "pairs" },
      accepted ? pairView(accepted, "Loosest accepted:", "ok") : h("p", { class: "small muted" }, "No match needs a share this low."),
      refused ? pairView(refused, "Closest refused:", "no") : h("p", { class: "small muted" }, "Nothing refused: every side has a neighbour.")));
}

/* ------------------------------------------------------------------ wiring */
function init() {
  const set = $("#set");
  for (const [k, label] of SETS) set.append(h("option", { value: k }, `${label} (${DB.sets[k].length})`));
  set.value = opt.set;
  fillStarts();
  const bind = (id, key, conv = v => v, after) => {
    const e = $(id);
    const read = () => { opt[key] = conv(e.type === "checkbox" ? e.checked : e.value); if (after) after(); };
    e.addEventListener("change", read);
  };
  bind("#set", "set", v => v, () => { fillStarts(); renderGrid(); if (selected && !setCodes().includes(selected)) { selected = null; $("#detail").hidden = true; } else if (selected) selectFlag(selected); });
  bind("#rows", "rows", v => Math.max(2, Math.min(30, +v || 5)));
  bind("#cols", "cols", v => Math.max(2, Math.min(30, +v || 5)));
  bind("#time", "time", Number);
  bind("#strict", "strictness", v => v, () => { if (selected) selectFlag(selected); });
  bind("#rough", "roughMin", v => +v > 90 ? null : +v, () => { showRoughPreview(); if (selected) selectFlag(selected); });
  $("#rough").addEventListener("input", e => { opt.roughMin = +e.target.value > 90 ? null : +e.target.value; showRoughPreview(); });
  bind("#set", "set", v => v, showRoughPreview);
  bind("#strict", "strictness", v => v, showRoughPreview);
  showRoughPreview();
  bind("#nolimit", "nolimit", Boolean, () => { $("#size-field").classList.toggle("off", opt.nolimit); });
  bind("#start", "start");
  bind("#look", "look", v => v, () => { if (show.grid) drawStage(show.grid, show.filled); });
  bind("#simplicity", "simplicity", Number, () => { if (show.filled) { show.filled = null; fillGaps(); } });
  bind("#cantons", "cantons", Boolean, () => { if (show.filled) { show.filled = null; fillGaps(); } });
  $("#go").addEventListener("click", () => make());
  $("#stop").addEventListener("click", () => run && run.pool && run.pool.stop());
  $("#watch-on").addEventListener("change", e => { opt.watch = e.target.value !== "off"; opt.slow = opt.watch ? +e.target.value : 0; });
  $("#fill").addEventListener("click", fillGaps);
  $("#edit").addEventListener("click", enterEdit);
  $("#done").addEventListener("click", () => leaveEdit(true));
  $("#continue").addEventListener("click", continueSearch);
  $("#empty").addEventListener("click", () => {
    const rows = opt.nolimit ? show.base.length : opt.rows, cols = opt.nolimit ? show.base[0].length : opt.cols;
    show.base = Array.from({ length: rows }, () => new Array(cols).fill(null));
    show.hand = new Set();
    closePicker(); drawStage(show.base, null); describe();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closePicker(); });
  document.addEventListener("mousedown", e => {
    const p = $("#picker");
    if (!p.hidden && !p.contains(e.target) && !(show.cv && show.cv.contains(e.target))) closePicker();
  });
  $("#png").addEventListener("click", downloadPng);
  $("#tie-prev").addEventListener("click", () => { run.tie = (run.tie - 1 + run.ties.length) % run.ties.length; showTie(); });
  $("#tie-next").addEventListener("click", () => { run.tie = (run.tie + 1) % run.ties.length; showTie(); });
  $("#filter").addEventListener("input", renderGrid);
  let lastW = innerWidth;
  addEventListener("resize", () => {
    if (Math.abs(innerWidth - lastW) < 40 || !show.grid) return;
    lastW = innerWidth; drawStage(show.grid, show.filled);
  });
  renderGrid();
  make(5);              // a first mega flag straight away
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
