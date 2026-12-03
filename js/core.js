/* Mega Flag core
 *   colour simplification + edge extraction   (classify, extractFlag)
 *   edge matching                              (edgesMatch, buildAdjacency)
 *   the search (dfs / bfs / bnb)               (MegaFlagSearch)
 *
 * Everything lives inside one function so that it can be turned into a Web
 * Worker from its own source text (MegaFlagCore.toString()), which also works
 * when index.html is opened from disk. It has no DOM dependencies.
 */
function MegaFlagCore() {
  "use strict";

  const SIDES = ["top", "right", "bottom", "left"];          
  const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
  const DIRS = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };  // (dx, dy)
  const OFFSETS = SIDES.map(s => [DIRS[s][1], DIRS[s][0]]);   // (dy, dx)

  const NAMES = ["red", "orange", "yellow", "green", "blue", "white", "black",
                 "lightblue", "maroon", "pink", "purple"];
  const NONE = "none";
  const NONE_IDX = NAMES.length;
  const ALL_NAMES = NAMES.concat([NONE]);
  const STRICTNESS = {
    loose:  { lightblue: "blue", maroon: "red", pink: "red", purple: "red" },
    medium: { pink: "red", purple: "red" },
    strict: {},
  };
  const LEVELS = Object.keys(STRICTNESS);

  // Every tunable number of colour simplification, edge reading and matching.
  const DEFAULT_PARAMS = {
    hueOrange: 15, hueYellow: 42, hueGreen: 72, hueBlue: 180, huePurple: 265, hueRed: 330,
    lightblueLum: 0.45,   // blue brighter than this luminance -> light blue
    maroonV: 0.635,       // red darker than this value -> maroon
    pinkV: 0.75,          // red at least this bright ...
    pinkS: 0.6,           // ... and less saturated than this -> pink
    greyS: 0.22,          // saturation below this -> grey (white or black)
    whiteV: 0.55,         // grey at least this bright -> white
    blackV: 0.22,         // anything darker than this -> black
    edgeSamples: 120,     // samples along each edge
    edgeInset: 0.03,      // sample this far inside the border
    shapedInset: 0.01,    // inset for non-rectangular flags
    minRun: 0.035,        // runs shorter than this are noise
    minPartial: 1 / 3,    // a partly transparent edge must be solid on this much
    gridH: 24, gridW: 36,
    tolerance: 0.05,      // how far colour boundaries of two matching edges may be apart
    cornerWedges: 1,      // drop runs that are wedges converging on a corner
  };

  function fold(name, level) {
    return STRICTNESS[level][name] || name;
  }

  function foldLut(level) {
    const lut = new Int8Array(NAMES.length + 1);
    NAMES.forEach((n, i) => { lut[i] = NAMES.indexOf(fold(n, level)); });
    lut[NONE_IDX] = NONE_IDX;
    return lut;
  }

  /* ---------------------------------------------------------------- */
  /* Colour simplification (one pixel at a time)                       */
  /* ---------------------------------------------------------------- */
  const I = Object.fromEntries(NAMES.map((n, i) => [n, i]));

  // float32 arithmetic (Math.fround) like the numpy original, so that colours
  // sitting exactly on a threshold land on the same side
  const f = Math.fround;
  const E6 = f(1e-6);
  function hsv(r8, g8, b8) {
    const r = f(r8 / 255), g = f(g8 / 255), b = f(b8 / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const delta = f(mx - mn);
    const s = mx > 0 ? f(delta / Math.max(mx, E6)) : 0;
    const d = Math.max(delta, E6);
    let h = 0;                                   // later cases win, as in numpy.where
    if (mx === r) { const q = f(f(g - b) / d); h = f(q - 6 * Math.floor(q / 6)); }
    if (mx === g) h = f(f(f(b - r) / d) + 2);
    if (mx === b) h = f(f(f(r - g) / d) + 4);
    const lum = f(f(f(f(0.2126) * r) + f(f(0.7152) * g)) + f(f(0.0722) * b));
    return { h: f(h * 60), s, v: mx, lum };
  }

  function classifyHSV(h, s, v, lum, P) {
    let idx = I.red;
    if (h >= f(P.hueOrange) && h < f(P.hueYellow)) idx = I.orange;
    if (h >= f(P.hueYellow) && h < f(P.hueGreen)) idx = I.yellow;
    if (h >= f(P.hueGreen) && h < f(P.hueBlue)) idx = I.green;
    if (h >= f(P.hueBlue) && h < f(P.huePurple)) idx = I.blue;
    if (h >= f(P.huePurple) && h < f(P.hueRed)) idx = I.purple;
    if (idx === I.blue && lum > f(P.lightblueLum)) idx = I.lightblue;
    if (idx === I.red && v < f(P.maroonV)) idx = I.maroon;
    if (idx === I.red && v >= f(P.pinkV) && s < f(P.pinkS)) idx = I.pink;
    if (s < f(P.greyS)) idx = v >= f(P.whiteV) ? I.white : I.black;
    if (v < f(P.blackV)) idx = I.black;
    return idx;
  }

  function classify(r, g, b, P) {
    const c = hsv(r, g, b);
    return classifyHSV(c.h, c.s, c.v, c.lum, P);
  }

  /** RGBA pixel array -> Int8Array of palette indices (NONE_IDX if transparent). */
  function classifyPixels(data, P) {
    const n = data.length >> 2;
    const out = new Int8Array(n);
    const cache = new Map();                     // flags have few distinct colours
    for (let p = 0, k = 0; p < n; p++, k += 4) {
      if (data[k + 3] < 128) { out[p] = NONE_IDX; continue; }
      const key = (data[k] << 16) | (data[k + 1] << 8) | data[k + 2];
      let c = cache.get(key);
      if (c === undefined) { c = classify(data[k], data[k + 1], data[k + 2], P); cache.set(key, c); }
      out[p] = c;
    }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Edge extraction (runs, partial edges, whole flags)                */
  /* ---------------------------------------------------------------- */
  function toRuns(samples, minRun) {
    const n = samples.length;
    let runs = [];
    for (const s of samples) {
      if (runs.length && runs[runs.length - 1][0] === s) runs[runs.length - 1][1] += 1;
      else runs.push([s, 1]);
    }
    const mergeSame = () => {
      const out = [];
      for (const run of runs) {
        if (out.length && out[out.length - 1][0] === run[0]) out[out.length - 1][1] += run[1];
        else out.push(run);
      }
      return out;
    };
    const minLen = minRun * n;
    while (runs.length > 1) {
      let i = 0;
      for (let k = 1; k < runs.length; k++) if (runs[k][1] < runs[i][1]) i = k;
      if (runs[i][1] >= minLen) break;
      let j;
      if (i === 0) j = 1;
      else if (i === runs.length - 1) j = i - 1;
      else j = runs[i - 1][1] >= runs[i + 1][1] ? i - 1 : i + 1;
      runs[j][1] += runs[i][1];
      runs.splice(i, 1);
      runs = mergeSame();
    }
    const out = [];
    let pos = 0;
    for (const [idx, len] of runs) {
      out.push([ALL_NAMES[idx], Math.round(pos / n * 1000) / 1000, Math.round((pos + len) / n * 1000) / 1000]);
      pos += len;
    }
    return out;
  }

  function finishEdge(runs, minPartial) {
    const colours = runs.map(r => r[0]);
    const k = colours.indexOf(NONE);
    if (k < 0) return runs;
    if (colours[0] === NONE || k !== colours.length - 1) return null;
    if (runs[runs.length - 1][1] < minPartial) return null;
    return runs.slice(0, -1);
  }

  /** Where the edge samples are taken, in canvas pixels: {side: [[x, y], ...]}. */
  function edgeSamplePoints(w, h, shaped, P) {
    const N = P.edgeSamples;
    const inset = shaped ? P.shapedInset : P.edgeInset;
    const ix = Math.trunc(inset * w), iy = Math.trunc(inset * h);
    const pts = { top: [], bottom: [], left: [], right: [] };
    for (let k = 0; k < N; k++) {
      const t = (k + 0.5) / N;
      const x = Math.min(Math.max(Math.trunc(t * w), 0), w - 1);
      const y = Math.min(Math.max(Math.trunc(t * h), 0), h - 1);
      pts.top.push([x, iy]);
      pts.bottom.push([x, h - 1 - iy]);
      pts.left.push([ix, y]);
      pts.right.push([w - 1 - ix, y]);
    }
    return pts;
  }

  /** cls: classified pixels of the fitted w x h canvas (see classifyPixels). */
  const PLAIN_SHARE = 0.95;
  /**
   * Drop corner wedges, or read a side as plain. `deep` are an edge's runs read at the usual inset, `shallow` the same
   * edge read at half that inset. A run within `zone` of either end of the edge that is less
   * than 3/4 as long in the shallow reading (or gone) narrows towards the border: it is a
   * wedge converging on the corner (the rays of the Seychelles flag), nearly absent on the
   * border itself, and is merged into the run next to it. A real stripe along the
   * neighbouring side keeps its length and stays.
   */
  function dropCornerWedges(deep, shallow, zone = 0.15) {
    if (!deep || !shallow || deep.length < 2) return deep;
    // plain at the border: when the shallow reading is one colour on nearly all the side, what
    // the deep reading sees is something close to the edge but not on it (Kazakhstan's ornament
    // starts 3% from the hoist, as deep as the edge is read) or wedges ending in the corners
    let main = shallow[0];
    for (const r of shallow) if (r[2] - r[1] > main[2] - main[1]) main = r;
    if (main[2] - main[1] >= PLAIN_SHARE * shallow[shallow.length - 1][2]) return [[main[0], 0, deep[deep.length - 1][2]]];
    const runs = deep.map(r => r.slice());
    const shallowLen = (c, a, b) => {           // length of colour c in the shallow edge around [a, b]
      let len = 0;
      for (const [sc, sa, sb] of shallow) if (sc === c) len += Math.max(0, Math.min(sb, b + 0.05) - Math.max(sa, a - 0.05));
      return len;
    };
    const wedge = ([c, a, b]) => shallowLen(c, a, b) < 0.75 * (b - a);
    // runs are checked with their original extent; dropping one extends its neighbour
    let end = runs.length;
    while (end > 1 && 1 - deep[end - 1][1] <= zone && wedge(deep[end - 1])) end--;
    let start = 0;
    while (start < end - 1 && deep[start][2] <= zone && wedge(deep[start])) start++;
    if (start === 0 && end === runs.length) return deep;
    const out = runs.slice(start, end);
    out[0][1] = 0;
    out[out.length - 1][2] = deep[deep.length - 1][2];
    // neighbours of the same colour join
    const merged = [];
    for (const r of out) {
      if (merged.length && merged[merged.length - 1][0] === r[0]) merged[merged.length - 1][2] = r[2];
      else merged.push(r);
    }
    return merged;
  }

  function extractFlag(cls, w, h, shaped, P) {
    const pts = edgeSamplePoints(w, h, shaped, P);
    // the same edges at half the inset, to recognise corner wedges
    const wedges = P.cornerWedges && !shaped;
    const pts2 = wedges ? edgeSamplePoints(w, h, shaped, { ...P, edgeInset: P.edgeInset / 2 }) : null;
    const edges = {};
    for (const level of LEVELS) {
      const lut = foldLut(level);
      edges[level] = {};
      for (const side of ["top", "bottom", "left", "right"]) {
        const samples = pts[side].map(([x, y]) => lut[cls[y * w + x]]);
        edges[level][side] = finishEdge(toRuns(samples, P.minRun), P.minPartial);
        if (wedges) {
          // raw runs: the minimum-length cleanup would hide a vanishing wedge in its neighbour
          const shallow = toRuns(pts2[side].map(([x, y]) => lut[cls[y * w + x]]), 0);
          edges[level][side] = dropCornerWedges(edges[level][side], shallow);
        }
      }
    }
    const counts = new Float64Array(NAMES.length);
    let opaque = 0;
    for (let p = 0; p < cls.length; p++) if (cls[p] !== NONE_IDX) { counts[cls[p]]++; opaque++; }
    const colors = {};
    NAMES.forEach((n, i) => {
      const c = counts[i] / Math.max(opaque, 1);
      if (c >= 0.005) colors[n] = Math.round(c * 1000) / 1000;
    });
    const LETTER = "ROYGBWKLMPV.";
    const grid = [];
    for (let gy = 0; gy < P.gridH; gy++) {
      const y = Math.min(Math.trunc((gy + 0.5) / P.gridH * h), h - 1);
      let row = "";
      for (let gx = 0; gx < P.gridW; gx++) {
        const x = Math.min(Math.trunc((gx + 0.5) / P.gridW * w), w - 1);
        row += LETTER[cls[y * w + x]];
      }
      grid.push(row);
    }
    return { colors, edges, grid };
  }

  /* ---------------------------------------------------------------- */
  /* Edge matching                                                     */
  /* ---------------------------------------------------------------- */
  function crop(runs, end, tol) {
    const out = runs.filter(([, s]) => s < end - 1e-9).map(([c, s, e]) => [c, s, Math.min(e, end)]);
    if (out.length > 1 && out[out.length - 1][2] - out[out.length - 1][1] < tol) {
      out.pop();
      out[out.length - 1][2] = end;
    }
    return out;
  }

  function edgesMatch(a, b, tol) {
    if (a == null || b == null) return false;
    const end = Math.min(a[a.length - 1][2], b[b.length - 1][2]);
    if (end < 1.0) { a = crop(a, end, tol); b = crop(b, end, tol); }
    if (a.length !== b.length) return false;
    for (let k = 0; k < a.length; k++) {
      if (a[k][0] !== b[k][0] || Math.abs(a[k][2] - b[k][2]) > tol) return false;
    }
    return true;
  }

  /* ---------------------------------------------------------------- */
  /* Bitsets (Uint32Array)                                             */
  /* ---------------------------------------------------------------- */
  function popcount32(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  function bsCount(a, notB) {
    let c = 0;
    for (let w = 0; w < a.length; w++) c += popcount32(notB ? (a[w] & ~notB[w]) : a[w]);
    return c;
  }
  function bsBits(a, notB) {          // set bits in ascending order
    const out = [];
    for (let w = 0; w < a.length; w++) {
      let x = notB ? (a[w] & ~notB[w]) >>> 0 : a[w];
      while (x) {
        const low = x & -x;
        out.push(w * 32 + 31 - Math.clz32(low));
        x = (x ^ low) >>> 0;
      }
    }
    return out;
  }
  function bsAnd(a, b) {
    const out = new Uint32Array(a.length);
    for (let w = 0; w < a.length; w++) out[w] = a[w] & b[w];
    return out;
  }
  function bsHas(a, i) { return (a[i >> 5] >>> (i & 31)) & 1; }
  function bsWith(a, i) { const o = a.slice(); o[i >> 5] |= 1 << (i & 31); return o; }

  /* ---------------------------------------------------------------- */
  /* Search                                                            */
  /* ---------------------------------------------------------------- */
  // cells are integer keys: row-major order == numeric order
  const OFF = 1 << 12, STRIDE = 1 << 13;
  const cellKey = (y, x) => (y + OFF) * STRIDE + (x + OFF);
  const cellY = k => Math.floor(k / STRIDE) - OFF;
  const cellX = k => (k % STRIDE) - OFF;
  const DEAD = -1;
  const ALT_CAP = 24;      // tied mega flags kept per start flag
  /** A layout as a map "x,y" -> flag, moved so that its top-left flag cell is (0, 0). */
  function layoutCells(pl) {
    const mx = Math.min(...pl.map(p => p[0])), my = Math.min(...pl.map(p => p[1]));
    return new Map(pl.map(([x, y, c]) => [`${x - mx},${y - my}`, c]));
  }
  /** Do two layouts differ in at most one cell (one flag swapped, added or removed)?
   *  Such near-copies are not worth showing as separate layouts. */
  function nearSame(a, b) {
    let diff = 0;
    for (const [k, c] of a) if (b.get(k) !== c && ++diff > 1) return false;
    for (const k of b.keys()) if (!a.has(k) && ++diff > 1) return false;
    return true;
  }
  /**
   * How alike two layouts ([[x, y, code], ...]) are, from 0 (nothing in common) to 1 (the same):
   *   flags  the share of flags both use                                       (weight 0.4)
   *   joins  the share of touching pairs both have: the same flag on the same  (weight 0.4)
   *          side of the same other flag, wherever the pair sits
   *   cells  the share of cells holding the same flag                          (weight 0.2)
   * keyOf(code) maps flags that count as the same (interchangeable ones) to one key.
   */
  const SIMILARITY = { flags: 0.4, joins: 0.4, cells: 0.2 };
  /** What layoutSimilarity compares, worked out once per layout: { flags, joins, cells } as
   *  sorted arrays of keys (flags may repeat: interchangeable ones share a key). */
  function layoutParts(pl, keyOf = c => c) {
    const at = new Map(pl.map(([x, y, c]) => [x + "," + y, keyOf(c)]));
    const flags = [], joins = [], cells = [];
    for (const [x, y, c] of pl) {
      const k = keyOf(c);
      flags.push(k);
      cells.push(x + "," + y + "," + k);
      const r = at.get(x + 1 + "," + y), b = at.get(x + "," + (y + 1));
      if (r) joins.push(k + ">" + r);
      if (b) joins.push(k + "^" + b);
    }
    return { flags: flags.sort(), joins: joins.sort(), cells: cells.sort() };
  }
  /** |a and b| / |a or b| of two sorted arrays (repeats count) */
  function sortedShare(a, b) {
    let i = 0, j = 0, both = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { both++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
    }
    const all = a.length + b.length - both;
    return all ? both / all : 1;
  }
  /** layoutSimilarity of two layoutParts */
  function partsSimilarity(a, b) {
    return SIMILARITY.flags * sortedShare(a.flags, b.flags) + SIMILARITY.joins * sortedShare(a.joins, b.joins) +
      SIMILARITY.cells * sortedShare(a.cells, b.cells);
  }
  function layoutSimilarity(A, B, keyOf = c => c) {
    return partsSimilarity(layoutParts(A, keyOf), layoutParts(B, keyOf));
  }
  /** A mega flag's identity: its flags and their positions, wherever it sits. */
  function placementKey(pl) {
    const mx = Math.min(...pl.map(p => p[0])), my = Math.min(...pl.map(p => p[1]));
    return pl.map(([x, y, c]) => `${x - mx},${y - my},${c}`).sort().join(";");
  }

  // State hashing: s = sum(zflag[i] * hx^x * hy^y) mod p, twice (two ~2^26 primes,
  // so products stay exact in doubles). Shift invariant.
  function isPrime(n) {
    if (n < 2) return false;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
    return true;
  }
  const P1 = (() => { let p = (1 << 26) - 1; while (!isPrime(p)) p--; return p; })();
  const P2 = (() => { let p = P1 - 1; while (!isPrime(p)) p--; return p; })();
  const mulmod = (a, b, p) => (a * b) % p;
  function powmod(b, e, p) {
    let r = 1; b %= p;
    while (e > 0) { if (e & 1) r = mulmod(r, b, p); b = mulmod(b, b, p); e = Math.floor(e / 2); }
    return r;
  }
  function hashStr(str) {             // FNV-1a
    let h = 0x811C9DC5;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }
  /** Fisher-Yates shuffle in place with rand(), or nothing when rand is null. */
  function shuffle(a, rand) {
    if (rand) for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function rng(seed) {                 // mulberry32
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DEFAULT_CONFIG = {
    mode: "rect", search: "dfs", reuse_flags: false, max_states: 200000, time_limit: null,
    max_flags: null, max_rows: null, max_cols: null, starts: null, prune: true, group_flags: true,
    // rect mode: "free" = the start flag may be anywhere, the mega flag only has to fit in
    // a rows x cols window (from its highest to its lowest flag, its leftmost to its
    // rightmost); "corner" = the start flag is pinned to the top-left cell
    rect_anchor: "free",
  };

  class MegaFlagSearch {
    /** adj: {code: {top, right, bottom, left}} already restricted to the flag set. */
    constructor(cfg, adj) {
      cfg = Object.assign({}, DEFAULT_CONFIG, cfg);
      if (!["rect", "center"].includes(cfg.mode)) throw new Error("mode must be 'rect' or 'center'");
      if (!["dfs", "bfs", "bnb"].includes(cfg.search)) throw new Error("search must be 'dfs', 'bfs' or 'bnb'");
      if (cfg.mode === "rect") { cfg.max_rows = cfg.max_rows || 5; cfg.max_cols = cfg.max_cols || 5; }
      if (!["free", "corner"].includes(cfg.rect_anchor)) throw new Error("rect_anchor must be 'free' or 'corner'");
      // fixed: flags placed by hand, [[x, y, code], ...] in a rows x cols window with its
      // top-left cell at (0, 0). The search keeps them and only adds flags around them.
      if (cfg.fixed && cfg.fixed.length) {
        if (cfg.mode !== "rect" || cfg.search !== "bnb") throw new Error("fixed flags need rect mode and bnb");
        cfg.rect_anchor = "corner";
        cfg.group_flags = false;          // every fixed flag keeps its own identity
      } else cfg.fixed = null;
      // twins: [[a, b], ...] two forms of one flag (the right way up and upside down): using
      // one uses the other. Branch and bound then tries flags one by one (no groups).
      if (cfg.twins && cfg.twins.length) cfg.group_flags = false; else cfg.twins = null;
      this.cfg = cfg;
      this.freeRect = cfg.mode === "rect" && cfg.rect_anchor === "free";
      this.codes = Object.keys(adj).sort();
      const n = this.codes.length;
      this.W = Math.max(1, Math.ceil(n / 32));
      const index = new Map(this.codes.map((c, i) => [c, i]));
      const mask = list => {
        const m = new Uint32Array(this.W);
        for (const o of list) { const i = index.get(o); if (i !== undefined) m[i >> 5] |= 1 << (i & 31); }
        return m;
      };
      this.adjmask = this.codes.map(c => SIDES.map(s => mask(adj[c][s])));
      this.twinI = new Int32Array(n).fill(-1);
      for (const [a, b] of cfg.twins || []) {
        const i = index.get(a), j = index.get(b);
        if (i !== undefined && j !== undefined) { this.twinI[i] = j; this.twinI[j] = i; }
      }
      const r = rng(0x5EED);
      const rnd = p => 1 + Math.floor(r() * (p - 1));
      this.z1 = this.codes.map(() => rnd(P1));
      this.z2 = this.codes.map(() => rnd(P2));
      this.hx1 = 1 + rnd(P1 - 1); this.hy1 = 1 + rnd(P1 - 1);
      this.hx2 = 1 + rnd(P2 - 1); this.hy2 = 1 + rnd(P2 - 1);
      this.inv = { hx1: powmod(this.hx1, P1 - 2, P1), hy1: powmod(this.hy1, P1 - 2, P1),
                   hx2: powmod(this.hx2, P2 - 2, P2), hy2: powmod(this.hy2, P2 - 2, P2) };
      this.powCache = new Map();
      this.seqBest = 0;
      this.externalBest = 0;     // best found by other workers (bnb pruning)
      this.onBest = null;
      // match scores ("a right b" / "a bottom b" -> score): the search tries the best-scoring
      // flags first and keeps, among mega flags with as many flags, the one whose joins score
      // best (the smallest sum of 1 - score)
      // interchangeable flags (bnb): identical neighbour lists on every side
      if (cfg.search === "bnb" && cfg.group_flags) {
        this.types = flagGroups(adj, this.codes);
      } else {
        this.types = this.codes.map(c => [c]);
      }
      this.adj = adj;
      this.penalty = null;
      if (cfg.scores) {
        // per flag (index in codes) and side, 1 - score for each flag (index) it may touch there
        const n = this.codes.length, idx = new Map(this.codes.map((c, i) => [c, i]));
        const sc = cfg.scores, scoreOf = (a, side, b) => side === "right" || side === "bottom" ? sc[`${a} ${side} ${b}`]
          : sc[`${b} ${side === "left" ? "right" : "bottom"} ${a}`];
        this.penalty = this.codes.map(a => SIDES.map(side => {
          const row = new Float32Array(n).fill(1);
          for (const b of adj[a][side]) { const v = scoreOf(a, side, b); if (v != null && idx.has(b)) row[idx.get(b)] = 1 - v; }
          return row;
        }));
        this.codeIndex = idx;
      }
      this.baseTypes = this.types;
      this._setTypes(this.types);
      // live view: {interval (ms between snapshots), delay (ms per step, slow motion),
      // post(snapshot)} or null; onImprove(score, placements) when a better mega flag
      // than any known so far is found
      this.live = null;
      this.onImprove = null;
    }

    defaultStarts() { return this.baseTypes.map(g => g[0]); }

    /** Number the types in this order: branch and bound tries the candidates of a cell in
     *  increasing type number, so this order is the order in which flags are tried. */
    _setTypes(types) {
      this.types = types;
      this.typeOf = new Map();
      types.forEach((g, t) => g.forEach(c => this.typeOf.set(c, t)));
      this.TW = Math.max(1, Math.ceil(types.length / 32));
      this.tmask = types.map(g => SIDES.map(s => {
        const m = new Uint32Array(this.TW);
        for (const o of this.adj[g[0]][s]) { const t = this.typeOf.get(o); if (t !== undefined) m[t >> 5] |= 1 << (t & 31); }
        return m;
      }));
      this.tcap = types.map(g => g.length);
      // the type of each type's twin (types are single flags when there are twins), or -1
      const ci = new Map(this.codes.map((c, i) => [c, i]));
      this.twinT = Int32Array.from(types, g => {
        const j = g.length === 1 ? this.twinI[ci.get(g[0])] : -1;
        return j >= 0 ? this.typeOf.get(this.codes[j]) : -1;
      });
      // each type's first flag (index in codes), to look its scores up
      this.rep = this.penalty ? Int32Array.from(types, g => this.codeIndex.get(g[0])) : null;
    }

    /** Called at every search step when the live view is on: sends a snapshot
     *  every `interval` ms, or every step (then waits `delay` ms) in slow motion. */
    _liveTick(build) {
      const L = this.live;
      if (L.delay > 0) {
        L.post(build());
        const until = Date.now() + L.delay;
        while (Date.now() < until) { /* slow motion: this runs in a worker */ }
        return;
      }
      if ((++L.n & 31) !== 0) return;
      const now = Date.now();
      if (now - L.last < L.interval) return;
      L.last = now;
      L.post(build());
    }
    /** a new best for the start flag being searched (the page shows each one as it comes) */
    _improved(score, placements) {
      if (this.onImprove) this.onImprove(score, placements());
    }

    // hx^x * hy^y mod p for both primes, x / y may be negative
    _pos(x, y) {
      const k = cellKey(y, x);
      let v = this.powCache.get(k);
      if (v === undefined) {
        const p1 = mulmod(x >= 0 ? powmod(this.hx1, x, P1) : powmod(this.inv.hx1, -x, P1),
                          y >= 0 ? powmod(this.hy1, y, P1) : powmod(this.inv.hy1, -y, P1), P1);
        const p2 = mulmod(x >= 0 ? powmod(this.hx2, x, P2) : powmod(this.inv.hx2, -x, P2),
                          y >= 0 ? powmod(this.hy2, y, P2) : powmod(this.inv.hy2, -y, P2), P2);
        v = [p1, p2];
        this.powCache.set(k, v);
      }
      return v;
    }

    globalBest() { return Math.max(this.seqBest, this.externalBest); }
    _publishBest(score) {
      if (score > this.seqBest) { this.seqBest = score; if (this.onBest) this.onBest(score); }
    }

    searchFrom(start) {
      if (!this.typeOf.has(start)) throw new Error(`start flag '${start}' is not in the flag set`);
      const t0 = Date.now();
      // random order: cfg.seed set -> the flags at each step, and which flag of a group
      // of interchangeable flags is used, are tried in an order drawn from the seed and the start
      // flag, so runs with different seeds explore different parts of the search when they are
      // stopped early. The result of a complete search is the same size either way.
      // One random order for the whole search (types renumbered, members of a group shuffled):
      // trying the flags in the same order at every step finds far bigger mega flags when the
      // search is stopped early than reshuffling at each step does.
      const rand = this.cfg.seed != null ? rng((this.cfg.seed ^ hashStr(start)) >>> 0) : null;
      if (rand) this._setTypes(shuffle(this.baseTypes.map(g => shuffle(g.slice(), rand)), rand));
      else if (this.types !== this.baseTypes) this._setTypes(this.baseTypes);
      // frontier searches try flags (not types): by the same order
      this.rankI = rand ? Int32Array.from(this.codes, c => this.typeOf.get(c)) : null;
      const res = this.cfg.search === "bnb" ? this._searchBnb(start) : this._searchFrontier(start);
      res.ms = Date.now() - t0;
      return res;
    }

    /** Other mega flags with the best score, found on the way (up to ALT_CAP, the best one first).
     *  Branch and bound only keeps exploring branches that can at most equal the best when
     *  cfg.find_ties is on, and stops doing so once ALT_CAP are found. */
    _alts() {
      // near-copies (one cell different from a layout already kept) are skipped, so the
      // ALT_CAP places go to layouts that really differ
      const list = [], cells = [];
      return {
        list,
        reset() { list.length = 0; cells.length = 0; },
        add(pl, better) {
          if (list.length >= ALT_CAP) {
            if (!better) return;
            list.pop(); cells.pop();       // make room for a layout with better joins
          }
          const m = layoutCells(pl);
          if (cells.some(o => nearSame(o, m))) return;
          cells.push(m); list.push(pl);
        },
        full: () => list.length >= ALT_CAP,
      };
    }

    _result(score, placements, start, states, complete, alts) {
      let rows, cols;
      if (this.cfg.mode === "rect") { rows = this.cfg.max_rows; cols = this.cfg.max_cols; }
      else {
        const xs = placements.map(p => p[0]), ys = placements.map(p => p[1]);
        rows = Math.max(...ys) - Math.min(...ys) + 1; cols = Math.max(...xs) - Math.min(...xs) + 1;
      }
      return { score, placements, start, states, complete, rows, cols, alts: alts && alts.length ? alts : [placements] };
    }

    /** Rect mode, the part of "may a flag go here" that does not depend on the
     *  other flags. Corner: inside [0, rows) x [0, cols). Free: within rows - 1 / cols - 1
     *  of the start flag (0, 0) in each direction; the height and width of the mega flag
     *  are checked against the bounding box as flags are placed (fits / maxRows / maxCols). */
    _inRect(y, x) {
      const rows = this.cfg.max_rows, cols = this.cfg.max_cols;
      if (!this.freeRect) return y >= 0 && y < rows && x >= 0 && x < cols;
      return y > -rows && y < rows && x > -cols && x < cols;
    }

    /* ---------------- frontier search (dfs / bfs) ---------------- */
    _addNeighbours(placed, open, y, x, i) {
      const rect = this.cfg.mode === "rect";
      const masks = this.adjmask[i];
      for (let d = 0; d < 4; d++) {
        const ny = y + OFFSETS[d][0], nx = x + OFFSETS[d][1];
        const cell = cellKey(ny, nx);
        if (placed.has(cell)) continue;
        if (rect && !this._inRect(ny, nx)) continue;
        const prev = open.get(cell);
        open.set(cell, prev === undefined ? masks[d] : bsAnd(prev, masks[d]));
      }
    }

    _root(i) {
      const n = { placed: new Map([[cellKey(0, 0), i]]), open: new Map(), size: 1,
                  used: this._use(new Uint32Array(this.W), i), minx: 0, maxx: 0, miny: 0, maxy: 0,
                  s1: this.z1[i], s2: this.z2[i] };
      this._addNeighbours(n.placed, n.open, 0, 0, i);
      return n;
    }

    /** the flags used, with flag i (and its twin) */
    _use(used, i) {
      const o = bsWith(used, i), j = this.twinI[i];
      if (j >= 0) o[j >> 5] |= 1 << (j & 31);
      return o;
    }

    _child(c) {
      const parent = c.parent, y = cellY(c.cell), x = cellX(c.cell);
      const n = { placed: new Map(parent.placed), open: new Map(parent.open), size: parent.size + 1,
                  used: this._use(parent.used, c.i),
                  minx: Math.min(parent.minx, x), maxx: Math.max(parent.maxx, x),
                  miny: Math.min(parent.miny, y), maxy: Math.max(parent.maxy, y), s1: c.s1, s2: c.s2 };
      n.placed.set(c.cell, c.i);
      n.open.delete(c.cell);
      this._addNeighbours(n.placed, n.open, y, x, c.i);
      return n;
    }

    _placements(placed, extraCell, extraI) {
      const items = [];
      for (const [k, i] of placed) if (i !== DEAD) items.push([cellX(k), cellY(k), this.codes[i]]);
      if (extraCell !== undefined) items.push([cellX(extraCell), cellY(extraCell), this.codes[extraI]]);
      const mx = Math.min(...items.map(p => p[0])), my = Math.min(...items.map(p => p[1]));
      return items.map(([x, y, c]) => [x - mx, y - my, c]);
    }

    _searchFrontier(start) {
      const cfg = this.cfg;
      const deadline = cfg.time_limit ? Date.now() + cfg.time_limit * 1000 : null;
      const rect = cfg.mode === "rect";
      // free rect: the bounding box width is checked as in center mode
      const maxCols = rect && !this.freeRect ? null : cfg.max_cols, maxRows = rect && !this.freeRect ? null : cfg.max_rows;
      const dfs = cfg.search === "dfs";
      const root = this._root(this.codes.indexOf(start));
      const seen = new Set([root.s1 * P2 + root.s2]);
      const frontier = [root];
      let head = 0;                                  // bfs queue head
      let best = { score: 1, placements: this._placements(root.placed) };
      const alts = this._alts();
      alts.add(best.placements);
      let complete = true, steps = 0;
      const live = !!this.live;
      const snap = (node, blocked, n) => () => this._snapFrontier(node, blocked, n, frontier.length - head, seen.size, best.score);

      while (dfs ? frontier.length : head < frontier.length) {
        if (cfg.max_states != null && seen.size >= cfg.max_states) { complete = false; break; }
        if (deadline !== null && (steps & 255) === 0 && Date.now() > deadline) { complete = false; break; }
        steps++;
        let item;
        if (dfs) item = frontier.pop();
        else { item = frontier[head]; frontier[head++] = undefined; }
        if (head > 65536 && head * 2 > frontier.length) { frontier.splice(0, head); head = 0; }
        const node = item.parent ? this._child(item) : item;
        const size = node.size + 1;
        if (cfg.max_flags != null && size > cfg.max_flags) {
          if (live) this._liveTick(snap(node, null, 0));
          continue;
        }
        const blocked = cfg.reuse_flags ? null : node.used;
        const placed = node.placed, open = node.open;
        const children = [];
        const cells = [...open.keys()].sort((a, b) => a - b);
        for (const cell of cells) {
          const cy = cellY(cell), cx = cellX(cell);
          const bits = bsBits(open.get(cell), blocked);
          if (this.rankI) { const rk = this.rankI; bits.sort((a, b) => rk[a] - rk[b]); }
          const minx = Math.min(node.minx, cx), miny = Math.min(node.miny, cy);
          if (!bits.length
              || (maxCols != null && Math.max(node.maxx, cx) - minx >= maxCols)
              || (maxRows != null && Math.max(node.maxy, cy) - miny >= maxRows)) {
            open.delete(cell);
            placed.set(cell, DEAD);
            continue;
          }
          const [pos1, pos2] = this._pos(cx, cy);
          const [norm1, norm2] = this._pos(-minx, -miny);
          for (const i of bits) {
            const s1 = (node.s1 + mulmod(this.z1[i], pos1, P1)) % P1;
            const s2 = (node.s2 + mulmod(this.z2[i], pos2, P2)) % P2;
            const key = mulmod(s1, norm1, P1) * P2 + mulmod(s2, norm2, P2);
            if (seen.has(key)) continue;
            seen.add(key);
            children.push({ parent: node, cell, i, s1, s2 });
            if (size > best.score) {
              best = { score: size, placements: this._placements(placed, cell, i) };
              alts.reset(); alts.add(best.placements);
              if (live) this._improved(size, () => best.placements);
            } else if (size === best.score && !alts.full()) alts.add(this._placements(placed, cell, i));
          }
        }
        if (dfs) for (let k = children.length - 1; k >= 0; k--) frontier.push(children[k]);
        else for (const c of children) frontier.push(c);
        if (live) this._liveTick(snap(node, blocked, children.length));
      }
      return this._result(best.score, best.placements, start, seen.size, complete, alts.list);
    }

    _snapFrontier(node, blocked, nChildren, frontierSize, seenSize, bestScore) {
      const placed = [], dead = [], open = [];
      for (const [k, i] of node.placed) {
        if (i === DEAD) dead.push([cellX(k), cellY(k)]);
        else placed.push([cellX(k), cellY(k), this.codes[i]]);
      }
      for (const [k, m] of node.open) open.push([cellX(k), cellY(k), bsCount(m, blocked)]);
      return { placed, dead, open, size: node.size, children: nChildren,
               frontier: frontierSize, states: seenSize, best: bestScore };
    }

    /* ---------------- branch and bound (bnb) ---------------- */
    _upperBound(excluded, bbox) {
      const cfg = this.cfg;
      let bound = Infinity;
      if (this.freeRect) {
        // best over every window position that still contains the current flags:
        // its cells minus the cells ruled out inside it (counted with a 2D prefix sum
        // over the region the windows can cover, offset so the start flag is at (R-1, C-1))
        const R = cfg.max_rows, C = cfg.max_cols, GW = 2 * C, GH = 2 * R;
        const ps = this._ps && this._ps.length === (GW + 1) * (GH + 1) ? this._ps.fill(0) : (this._ps = new Int32Array((GW + 1) * (GH + 1)));
        for (const k of excluded) {
          const gx = cellX(k) + C, gy = cellY(k) + R;          // 1-based in the prefix grid
          if (gx >= 1 && gx <= GW && gy >= 1 && gy <= GH) ps[gy * (GW + 1) + gx] += 1;
        }
        for (let gy = 1; gy <= GH; gy++) for (let gx = 1; gx <= GW; gx++) {
          const i = gy * (GW + 1) + gx;
          ps[i] += ps[i - 1] + ps[i - GW - 1] - ps[i - GW - 2];
        }
        const sum = (x0, y0) => {                               // excluded cells in the window at (x0, y0)
          const ax = x0 + C - 1, ay = y0 + R - 1, bx = ax + C, by = ay + R;
          return ps[by * (GW + 1) + bx] - ps[ay * (GW + 1) + bx] - ps[by * (GW + 1) + ax] + ps[ay * (GW + 1) + ax];
        };
        bound = 0;
        for (let y0 = bbox[1] - R + 1; y0 <= bbox[0]; y0++)
          for (let x0 = bbox[3] - C + 1; x0 <= bbox[2]; x0++) {
            const n = R * C - sum(x0, y0);
            if (n > bound) bound = n;
          }
      } else if (cfg.mode === "rect") bound = cfg.max_rows * cfg.max_cols - excluded.size;
      else if (cfg.max_rows != null && cfg.max_cols != null) bound = cfg.max_rows * cfg.max_cols;
      if (cfg.max_flags != null) bound = Math.min(bound, cfg.max_flags);
      if (!cfg.reuse_flags) bound = Math.min(bound, this.codes.length);
      return bound;
    }

    _searchBnb(start) {
      const cfg = this.cfg, self = this;
      const rect = cfg.mode === "rect";
      const rows = cfg.max_rows, cols = cfg.max_cols;
      const boxCols = rect && !this.freeRect ? null : cfg.max_cols, boxRows = rect && !this.freeRect ? null : cfg.max_rows;
      const reuse = cfg.reuse_flags, prune = cfg.prune;
      const tmask = this.tmask, tcap = this.tcap, TW = this.TW, penalty = this.penalty, rep = this.rep, twinT = this.twinT;
      const deadline = cfg.time_limit ? Date.now() + cfg.time_limit * 1000 : null;
      const maxStates = cfg.max_states;
      const live = !!this.live;

      const placed = new Map();      // cell -> type
      const open = new Map();        // untried cell -> candidate type mask
      const excluded = new Set();    // cells ruled out in this branch
      const bbox = [0, 0, 0, 0];     // miny, maxy, minx, maxx
      const counts = new Int32Array(this.types.length);
      const full = new Uint32Array(TW);   // types with no flag left
      const zero = new Uint32Array(TW);

      function place(cell, t) {
        const y = cellY(cell), x = cellX(cell);
        placed.set(cell, t);
        const undo = [];
        const masks = tmask[t];
        for (let d = 0; d < 4; d++) {
          const ny = y + OFFSETS[d][0], nx = x + OFFSETS[d][1];
          const nb = cellKey(ny, nx);
          if (placed.has(nb) || excluded.has(nb)) continue;
          if (rect && !self._inRect(ny, nx)) continue;
          const prev = open.get(nb);
          undo.push([nb, prev]);
          open.set(nb, prev === undefined ? masks[d] : bsAnd(prev, masks[d]));
        }
        return undo;
      }
      /** how far from perfect the joins of a flag of type t at cell with the flags already
       *  placed would be: the sum of 1 - score */
      function penaltyAt(cell, t) {
        const y = cellY(cell), x = cellX(cell), P = penalty[rep[t]];
        let n = 0;
        for (let d = 0; d < 4; d++) {
          const nt = placed.get(cellKey(y + OFFSETS[d][0], x + OFFSETS[d][1]));
          if (nt !== undefined) n += P[d][rep[nt]];
        }
        return n;
      }
      function unplace(cell, undo) {
        placed.delete(cell);
        for (let k = undo.length - 1; k >= 0; k--) {
          const [nb, prev] = undo[k];
          if (prev === undefined) open.delete(nb); else open.set(nb, prev);
        }
      }
      function fits(cell) {
        if (boxCols == null && boxRows == null) return true;
        const y = cellY(cell), x = cellX(cell);
        if (boxCols != null && Math.max(bbox[3], x) - Math.min(bbox[2], x) >= boxCols) return false;
        if (boxRows != null && Math.max(bbox[1], y) - Math.min(bbox[0], y) >= boxRows) return false;
        return true;
      }
      function snap(size, bestScore) {
        const pl = [], ex = [], op = [];
        for (const [k, t] of placed) pl.push([cellX(k), cellY(k), self.types[t][0]]);
        for (const k of excluded) ex.push([cellX(k), cellY(k)]);
        const blocked = reuse ? null : full;
        for (const [k, m] of open) op.push([cellX(k), cellY(k), fits(k) ? bsCount(m, blocked) : 0]);
        return { placed: pl, dead: ex, open: op, size, children: 0, frontier: 0, states: nodes, best: bestScore };
      }

      // the start flag at (0, 0), or every fixed flag where it was put
      const seeds = cfg.fixed ? cfg.fixed.map(([x, y, c]) => [cellKey(y, x), this.typeOf.get(c)])
                              : [[cellKey(0, 0), this.typeOf.get(start)]];
      if (seeds.some(([, t]) => t === undefined)) throw new Error("a fixed flag is not in the flag set");
      seeds.forEach(([cell, t], k) => {
        open.delete(cell);
        place(cell, t);
        counts[t] += 1;
        if (counts[t] >= tcap[t]) full[t >> 5] |= 1 << (t & 31);
        if (twinT[t] >= 0) full[twinT[t] >> 5] |= 1 << (twinT[t] & 31);
        const y = cellY(cell), x = cellX(cell);
        if (k === 0) bbox.splice(0, 4, y, y, x, x);
        else { bbox[0] = Math.min(bbox[0], y); bbox[1] = Math.max(bbox[1], y); bbox[2] = Math.min(bbox[2], x); bbox[3] = Math.max(bbox[3], x); }
      });
      const size0 = seeds.length;
      let bestScore = size0, bestPlaced = new Map(placed), penNow = 0, bestPen = 0;
      const alts = this._alts();
      alts.add(this._assign(placed, start));
      this._publishBest(size0);
      let nodes = 1, stopped = false;
      if (live) this._liveTick(() => snap(size0, size0));

      function rec(size) {
        if (cfg.max_flags != null && size >= cfg.max_flags) return;
        const ruledOut = [];
        const blocked = reuse ? zero : full.slice();
        while (open.size && !stopped) {
          if (prune) {
            const bound = self._upperBound(excluded, bbox);
            // looking for ties: a branch that can still equal the best is explored until
            // this start has ALT_CAP of them
            const equalOk = cfg.find_ties && !alts.full();
            if (bound < bestScore || (bound === bestScore && !equalOk) || bound < self.globalBest()) break;
          }
          let pick = null, pickCount = 0;
          const dead = [];
          for (const [cell, m] of open) {
            const count = fits(cell) ? bsCount(m, blocked) : 0;
            if (count === 0) dead.push(cell);
            else if (pick === null || count < pickCount || (count === pickCount && cell < pick)) {
              pick = cell; pickCount = count;
            }
          }
          for (const cell of dead) {
            ruledOut.push([cell, open.get(cell)]);
            open.delete(cell);
            excluded.add(cell);
          }
          if (pick === null) continue;

          const mask = open.get(pick);
          open.delete(pick);
          const cands = bsBits(mask, blocked);
          let cr = null;
          if (penalty) {
            // the best-scoring flags first
            cr = new Map(cands.map(t => [t, penaltyAt(pick, t)]));
            cands.sort((a, b) => cr.get(a) - cr.get(b));
          }
          const y = cellY(pick), x = cellX(pick);
          const savedBbox = bbox.slice();
          bbox[0] = Math.min(bbox[0], y); bbox[1] = Math.max(bbox[1], y);
          bbox[2] = Math.min(bbox[2], x); bbox[3] = Math.max(bbox[3], x);
          for (const t of cands) {
            if (stopped) break;
            const r = cr ? cr.get(t) : 0;
            const undo = place(pick, t);
            penNow += r;
            counts[t] += 1;
            const wasFull = (full[t >> 5] >>> (t & 31)) & 1;
            if (counts[t] === tcap[t]) full[t >> 5] |= 1 << (t & 31);
            // its twin can no longer be used either
            const tw = twinT[t], twWasFull = tw >= 0 ? (full[tw >> 5] >>> (tw & 31)) & 1 : 1;
            if (!twWasFull) full[tw >> 5] |= 1 << (tw & 31);
            nodes += 1;
            if (size + 1 > bestScore) {
              bestScore = size + 1; bestPlaced = new Map(placed); bestPen = penNow;
              alts.reset(); alts.add(self._assign(placed, start));
              if (live) self._improved(size + 1, () => self._assign(placed, start));
              self._publishBest(size + 1);
            } else if (size + 1 === bestScore) {
              if (penNow < bestPen - 1e-9) {
                // as many flags with better joins: the new best of this start
                bestPlaced = new Map(placed); bestPen = penNow;
                alts.add(self._assign(placed, start), true);
              } else if (!alts.full()) alts.add(self._assign(placed, start));
            }
            if (live) self._liveTick(() => snap(size + 1, bestScore));
            if ((maxStates != null && nodes >= maxStates)
                || (deadline !== null && (nodes & 255) === 0 && Date.now() > deadline)) {
              stopped = true;
            } else {
              rec(size + 1);
            }
            if (!wasFull) full[t >> 5] &= ~(1 << (t & 31));
            if (!twWasFull) full[tw >> 5] &= ~(1 << (tw & 31));
            counts[t] -= 1;
            penNow -= r;
            unplace(pick, undo);
          }
          bbox.splice(0, 4, ...savedBbox);
          ruledOut.push([pick, mask]);
          excluded.add(pick);
        }
        for (let k = ruledOut.length - 1; k >= 0; k--) {
          excluded.delete(ruledOut[k][0]);
          open.set(ruledOut[k][0], ruledOut[k][1]);
        }
      }
      rec(size0);
      return this._result(bestScore, this._assign(bestPlaced, start), start, nodes, !stopped, alts.list);
    }

    /** Types -> real flags. Returns [[x, y, code], ...] from (0, 0). */
    _assign(placed, start) {
      const order = this.types.map(g => g.slice());
      const t0 = this.typeOf.get(start);
      order[t0] = [start].concat(order[t0].filter(c => c !== start));
      const taken = new Int32Array(this.types.length);
      const origin = cellKey(0, 0);
      const cells = [...placed.keys()].sort((a, b) => (a !== origin) - (b !== origin) || a - b);
      const out = [];
      for (const cell of cells) {
        const t = placed.get(cell);
        out.push([cellX(cell), cellY(cell), order[t][taken[t] % order[t].length]]);
        taken[t] += 1;
      }
      if (this.cfg.fixed) return out;          // positions in the window, as the fixed flags were given
      const mx = Math.min(...out.map(p => p[0])), my = Math.min(...out.map(p => p[1]));
      return out.map(([x, y, c]) => [x - mx, y - my, c]);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Matching by score, from the real colours along the sides          */
  /* ---------------------------------------------------------------- */
  // data/profiles.js: per flag and side, `samples` colours read at two depths. A score from 0 to
  // 1 says how well two touching sides match; flags can touch where it reaches the threshold.
  const SCORE = {
    near: 15,       // colour distance (OKLab x 100) at which a sample counts half
    window: 2,      // a sample may be compared with samples this many places away (2 of 40: 5%)
    corner: 0.1,    // samples within this share of either end count less...
    cornerWeight: 0.25, // ...down to this weight at the very end
    plain: 8,       // a side is plain when its samples are this close to their mean colour
    change: 15,     // a colour change between two samples, for the gradient
    gradient: 0.8,  // score of a plain side next to a side mixing its colour with one other
    // the shape of the side: points off per sample (of the side's length) between a colour
    // change and the nearest one on the other side, counting at most 5 samples per change, so
    // stripes that do not line up, or a cross reaching the side next to a plain one, cost more
    // than a different shade
    shift: 2, shiftCap: 5,
    // shaped flags (Nepal): where one side has colour and the other none, the mega flag shows a
    // hole. The score is cut by this share of the side left uncovered (half of it: x 0.7)
    hole: 0.6,
    // weight of lightness in the colour distance: low, so that light blue goes with blue and
    // maroon with red, colours that differ mostly in lightness
    lightness: 0.35,
  };
  function srgbToOklab(r, g, b) {
    const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [
      100 * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s),
      100 * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s),
      100 * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s),
    ];
  }
  /** One stored side reading (base64 RGB, or [base64, alpha mask]) -> {rgb, lab, alpha, n, ...}:
   *  lab in OKLab x 100, plus what the gradient needs (its plain colour, its colour changes). */
  function decodeProfile(entry) {
    const [b64, mask] = Array.isArray(entry) ? entry : [entry, null];
    const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    const rgb = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) rgb[i] = bin.charCodeAt(i);
    return profileFromRGB(rgb, mask ? Uint8Array.from(mask, ch => ch === "1" ? 1 : 0) : null);
  }
  /** A side reading from its samples' colours (r, g, b, r, g, b...), as decodeProfile makes it:
   *  also for drawn flags, such as the made-up flags in the gaps. alpha: 1 = opaque, or null. */
  function profileFromRGB(rgb, alpha = null) {
    const n = rgb.length / 3, lab = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) lab.set(srgbToOklab(rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]), 3 * i);
    const p = { rgb, lab, alpha, n, weighted: new Map() };
    p.plain = plainColour(p);
    let changes = 0;
    for (let i = 1; i < n; i++) if (dist2(lab, i, lab, i - 1, 1) > SCORE.change * SCORE.change) changes++;
    p.changes = changes;
    p.cuts = alpha ? null : colourCuts(p);
    return p;
  }
  /** A reading taken the other way along its side (the flag turned upside down). */
  function reverseProfile(p) {
    const rgb = new Uint8Array(p.rgb.length);
    for (let i = 0; i < p.n; i++) rgb.set(p.rgb.subarray(3 * (p.n - 1 - i), 3 * (p.n - i)), 3 * i);
    return profileFromRGB(rgb, p.alpha ? Uint8Array.from(p.alpha).reverse() : null);
  }
  /** Where a reading changes colour (between samples i-1 and i: i - 0.5). A blend sample
   *  between two colours makes one change (at that sample), not two. */
  function colourCuts(p) {
    const t = SCORE.change * SCORE.change, L = p.lab, out = [];
    for (let i = 1; i < p.n; i++) {
      const step = dist2(L, i, L, i - 1, 1);
      if (step <= t) continue;
      if (i + 1 < p.n) {
        const next = dist2(L, i + 1, L, i, 1);
        if (next > t && dist2(L, i + 1, L, i - 1, 1) > Math.max(step, next)) { out.push(i); i++; continue; }
      }
      out.push(i - 0.5);
    }
    return out;
  }
  /** How far the colour changes of two readings are apart, as a share of the side (see SCORE.shift). */
  function stripeShift(a, b) {
    if (!a.cuts || !b.cuts) return 0;
    const one = (x, y) => {
      let t = 0;
      for (const c of x) {
        let m = SCORE.shiftCap;
        for (const o of y) m = Math.min(m, Math.abs(o - c));
        t += m;
      }
      return t;
    };
    return (one(a.cuts, b.cuts) + one(b.cuts, a.cuts)) / 2 / Math.min(a.n, b.n);
  }
  function dist2(A, i, B, j, kL) {
    const dl = kL * (A[3 * i] - B[3 * j]), da = A[3 * i + 1] - B[3 * j + 1], db = A[3 * i + 2] - B[3 * j + 2];
    return dl * dl + da * da + db * db;
  }
  /** lab with lightness weighted kL (cached on the profile) */
  function weightedLab(p, kL) {
    let w = p.weighted.get(kL);
    if (!w) {
      w = Float32Array.from(p.lab);
      for (let i = 0; i < p.n; i++) w[3 * i] *= kL;
      p.weighted.set(kL, w);
    }
    return w;
  }
  const weightsCache = new Map();
  function sampleWeights(n) {
    if (!weightsCache.has(n)) {
      const w = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const pos = Math.min(i + 0.5, n - i - 0.5) / n;
        w[i] = pos >= SCORE.corner ? 1 : SCORE.cornerWeight + (1 - SCORE.cornerWeight) * pos / SCORE.corner;
      }
      weightsCache.set(n, w);
    }
    return weightsCache.get(n);
  }
  /** Colour agreement of two readings: per sample, the closest colour on the other side within
   *  SCORE.window places, as a similarity, weighted less near the corners; both ways. */
  function agreement(a, b, kL) {
    const n = Math.min(a.n, b.n), w = SCORE.window, inv = 1 / (SCORE.near * SCORE.near), W = sampleWeights(n);
    const A = weightedLab(a, kL), B = weightedLab(b, kL);
    let sum = 0, wsum = 0;
    if (!a.alpha && !b.alpha) {
      for (let dir = 0; dir < 2; dir++) {
        const P = dir ? B : A, Q = dir ? A : B;
        for (let i = 0; i < n; i++) {
          const pl = P[3 * i], pa = P[3 * i + 1], pb = P[3 * i + 2];
          let best = Infinity;
          const j1 = Math.min(n - 1, i + w);
          for (let j = Math.max(0, i - w); j <= j1; j++) {
            const dl = pl - Q[3 * j], da = pa - Q[3 * j + 1], db = pb - Q[3 * j + 2];
            const d = dl * dl + da * da + db * db;
            if (d < best) best = d;
          }
          sum += W[i] / (1 + best * inv);
          wsum += W[i];
        }
      }
      return sum / wsum;
    }
    // shaped flags (Nepal): colours compared where both sides are opaque, on a third of the side
    // at least; the part where only one side has colour costs (SCORE.hole)
    const op = (p, i) => !p.alpha || p.alpha[i] === 1;
    let overlap = 0, either = 0;
    for (let i = 0; i < n; i++) {
      if (op(a, i) && op(b, i)) overlap++;
      if (op(a, i) || op(b, i)) either++;
    }
    if (overlap < n / 3) return 0;
    const cover = 1 - SCORE.hole * (1 - overlap / either);
    for (const [p, q, P, Q] of [[a, b, A, B], [b, a, B, A]]) {
      for (let i = 0; i < n; i++) {
        if (!op(p, i) || !op(q, i)) continue;
        let best = Infinity;
        for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) if (op(q, j)) best = Math.min(best, dist2(P, i, Q, j, 1));
        sum += W[i] / (1 + best * inv);
        wsum += W[i];
      }
    }
    return wsum ? cover * sum / wsum : 0;
  }
  /** A plain reading: its mean colour (full lightness), or null. */
  function plainColour(p) {
    const m = new Float32Array(3);
    let k = 0;
    for (let i = 0; i < p.n; i++) if (!p.alpha || p.alpha[i]) { for (let c = 0; c < 3; c++) m[c] += p.lab[3 * i + c]; k++; }
    if (k < p.n * 0.9) return null;
    for (let c = 0; c < 3; c++) m[c] /= k;
    for (let i = 0; i < p.n; i++) if ((!p.alpha || p.alpha[i]) && dist2(p.lab, i, m, 0, 1) > SCORE.plain * SCORE.plain) return null;
    return m;
  }
  /** Gradient: a plain side next to a side that alternates between that colour and one other
   *  (see below): SCORE.gradient, else 0. Lightness at full weight: black is not
   *  dark green, even when relaxed matching puts maroon with red. */
  function gradientScore(plain, mixed) {
    const c = plain.plain;
    // a mix: at least 3 colour changes, and no colour over 30% of the side in one piece
    // (three plain stripes, as in Nigeria, are not a mix)
    const cuts = mixed.cuts;
    if (!c || mixed.plain || !cuts || cuts.length < 3) return 0;
    const ends = [0, ...cuts, mixed.n];
    for (let k = 1; k < ends.length; k++) if (ends[k] - ends[k - 1] > mixed.n * 0.3) return 0;
    const near2 = SCORE.near * SCORE.near, far = [];
    let same = 0;
    for (let i = 0; i < mixed.n; i++) {
      if (dist2(mixed.lab, i, c, 0, 1) <= near2) same++;
      else far.push(i);
    }
    if (same < mixed.n * 0.1 || !far.length) return 0;
    const m = new Float32Array(3);
    for (const i of far) for (let k = 0; k < 3; k++) m[k] += mixed.lab[3 * i + k] / far.length;
    const close = far.filter(i => dist2(mixed.lab, i, m, 0, 1) <= SCORE.change * SCORE.change).length;
    return close >= far.length * 0.8 ? SCORE.gradient : 0;
  }
  /**
   * How well side A (its readings at both depths) matches side B, the side of the other flag
   * that touches it: { score, agree, colour, shift, gradient, depths: [ia, ib] } (agree = colour
   * agreement minus the stripe shift penalty). Every pair of depths is tried
   * and the best kept, so an ornament just inside the border (Kazakhstan) does not count.
   */
  function sideScore(A, B) {
    const kL = SCORE.lightness;
    let best = null;
    for (let ia = 0; ia < A.length; ia++) for (let ib = 0; ib < B.length; ib++) {
      const colour = agreement(A[ia], B[ib], kL), shift = SCORE.shift * stripeShift(A[ia], B[ib]);
      const agree = Math.max(0, colour - shift);
      const gradient = Math.max(gradientScore(A[ia], B[ib]), gradientScore(B[ib], A[ia]));
      const score = Math.max(agree, gradient);
      if (!best || score > best.score) best = { score, agree, colour, shift, gradient, depths: [ia, ib] };
    }
    return best || { score: 0, agree: 0, colour: 0, shift: 0, gradient: 0, depths: [0, 0] };
  }
  /**
   * Every score between the flags `codes`, from `profileOf(code, side)` (decoded readings):
   * { codes, index: Map(code -> i), right: Float32Array n*n (right side of i against left side
   * of j at i*n+j), bottom: likewise (bottom of i against top of j) }.
   */
  function scoreTable(codes, profileOf) {
    const n = codes.length, right = new Float32Array(n * n), bottom = new Float32Array(n * n);
    const P = codes.map(c => ({ right: profileOf(c, "right"), left: profileOf(c, "left"), bottom: profileOf(c, "bottom"), top: profileOf(c, "top") }));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      right[i * n + j] = P[i].right && P[j].left ? sideScore(P[i].right, P[j].left).score : 0;
      bottom[i * n + j] = P[i].bottom && P[j].top ? sideScore(P[i].bottom, P[j].top).score : 0;
    }
    return { codes, index: new Map(codes.map((c, i) => [c, i])), right, bottom };
  }
  /** A scoreTable stored as bytes (score x 255), base64: {codes, right, bottom} -> scoreTable. */
  function unpackScoreTable(packed) {
    const unpack = b64 => {
      const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
      const out = new Float32Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) / 255;
      return out;
    };
    return { codes: packed.codes, index: new Map(packed.codes.map((c, i) => [c, i])), right: unpack(packed.right), bottom: unpack(packed.bottom) };
  }
  /** Score of side `side` of a against b (b on that side of a), from a scoreTable. */
  function pairScore(T, a, side, b) {
    const i = T.index.get(a), j = T.index.get(b), n = T.codes.length;
    if (i === undefined || j === undefined) return 0;
    if (side === "right") return T.right[i * n + j];
    if (side === "left") return T.right[j * n + i];
    if (side === "bottom") return T.bottom[i * n + j];
    return T.bottom[j * n + i];
  }
  /**
   * Neighbour lists from a scoreTable, for the flags `members`: b goes on side s of a when their
   * score reaches `threshold`. A side with nothing that reaches it takes its best-scoring flags
   * (within 0.01 of the best), so that every side has a neighbour: these are listed in `weak`
   * ("a side b", both ways). Returns { adj, weak }.
   */
  function scoreAdjacency(T, members, threshold) {
    const codes = T.codes.filter(c => members.has(c));
    const adj = {}, weak = new Set();
    for (const a of codes) adj[a] = { top: [], right: [], bottom: [], left: [] };
    for (const a of codes) for (const b of codes) {
      if (pairScore(T, a, "right", b) >= threshold) { adj[a].right.push(b); adj[b].left.push(a); }
      if (pairScore(T, a, "bottom", b) >= threshold) { adj[a].bottom.push(b); adj[b].top.push(a); }
    }
    const add = [];
    for (const a of codes) for (const s of SIDES) {
      if (adj[a][s].some(o => o !== a)) continue;
      let best = 0;
      for (const b of codes) if (b !== a) best = Math.max(best, pairScore(T, a, s, b));
      if (best <= 0) continue;
      for (const b of codes) if (b !== a && pairScore(T, a, s, b) >= best - 0.01) add.push([a, s, b]);
    }
    for (const [a, s, b] of add) {
      if (adj[a][s].includes(b)) continue;
      adj[a][s].push(b); adj[b][OPPOSITE[s]].push(a);
      weak.add(`${a} ${s} ${b}`); weak.add(`${b} ${OPPOSITE[s]} ${a}`);
    }
    return { adj, weak };
  }
  /** Scores of the touching pairs in a layout ([[x, y, code], ...]): [[x, y, side, score]] for
   *  each flag and its right and bottom neighbours. */
  function joinScores(placements, scoreOf) {
    const at = new Map(placements.map(([x, y, c]) => [x + "," + y, c]));
    const out = [];
    for (const [x, y, c] of placements) {
      const r = at.get(x + 1 + "," + y), b = at.get(x + "," + (y + 1));
      if (r) out.push([x, y, "right", scoreOf(c, "right", r)]);
      if (b) out.push([x, y, "bottom", scoreOf(c, "bottom", b)]);
    }
    return out;
  }
  /** How far a layout is from perfect: the sum of (1 - score) over its joins. */
  function layoutPenalty(placements, scoreOf) {
    return joinScores(placements, scoreOf).reduce((t, j) => t + 1 - j[3], 0);
  }
  /** Interchangeable flags: groups of flags with the same neighbours on every side, sorted.
   *  Swapping two flags of a group never changes whether a mega flag fits. */
  function flagGroups(adj, codes) {
    const groups = new Map();
    for (const c of codes) {
      const sig = SIDES.map(s => [...new Set(adj[c][s])].sort().join(",")).join("|");
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(c);
    }
    return [...groups.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }

  function restrict(adj, members) {
    const out = {};
    for (const c of Object.keys(adj)) {
      if (!members.has(c)) continue;
      out[c] = {};
      for (const s of SIDES) out[c][s] = adj[c][s].filter(o => members.has(o));
    }
    return out;
  }

  /** Result placements -> grid of rows (null = gap). */
  function toGrid(res) {
    const grid = Array.from({ length: res.rows }, () => Array(res.cols).fill(null));
    for (const [x, y, c] of res.placements) grid[y][x] = c;
    return grid;
  }

  return {
    SIDES, OPPOSITE, NAMES, NONE, NONE_IDX, STRICTNESS, LEVELS, DEFAULT_PARAMS, DEFAULT_CONFIG,
    fold, foldLut, hsv, classifyHSV, classify, classifyPixels, toRuns, finishEdge,
    edgeSamplePoints, extractFlag, dropCornerWedges, SCORE, decodeProfile, profileFromRGB, reverseProfile, sideScore, scoreTable, unpackScoreTable, pairScore, scoreAdjacency, joinScores, layoutPenalty, flagGroups, placementKey, layoutCells, nearSame, layoutSimilarity, layoutParts, partsSimilarity, SIMILARITY, crop, edgesMatch, restrict, toGrid,
    MegaFlagSearch, cellKey,
  };
}

/* Worker entry point: used when this file's source is loaded in a Web Worker. */
function MegaFlagWorkerMain(self) {
  const core = MegaFlagCore();
  let search = null, searchKey = null;
  self.onmessage = (e) => {
    const msg = e.data;
    try {
      if (msg.type === "init") {
        search = new core.MegaFlagSearch(msg.cfg, msg.adj);
        searchKey = msg.key;
        search.onBest = (score) => self.postMessage({ type: "best", score });
        self.postMessage({ type: "ready", key: searchKey });
      } else if (msg.type === "search") {
        search.externalBest = Math.max(search.externalBest, msg.globalBest || 0);
        if (msg.live) {
          const { id, start } = msg;
          search.live = { interval: msg.live.interval, delay: msg.live.delay, n: 0, last: 0,
                          post: snap => self.postMessage({ type: "snap", id, start, snap }) };
          search.onImprove = (score, placements) => self.postMessage({ type: "improve", id, start, score, placements });
        } else {
          search.live = null; search.onImprove = null;
        }
        const res = search.searchFrom(msg.start);
        self.postMessage({ type: "result", id: msg.id, res });
      }
    } catch (err) {
      self.postMessage({ type: "error", id: msg.id, message: String(err && err.message || err) });
    }
  };
}

if (typeof module !== "undefined") module.exports = { MegaFlagCore, MegaFlagWorkerMain };
