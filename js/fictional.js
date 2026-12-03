/* Made-up flags: fill the gaps of a mega flag with plausible flags whose lines continue
 * the boundaries of the flags around them, in those flags' colours.
 *
 * Coordinates: x across the width (0..1.5), y down the height (0..1), in flag heights.
 *
 * 1. Where lines come in. Every colour change along a touching side of a neighbour is an
 *    entry point. Its direction (the isophote) is traced a quarter of the flag deep into
 *    the neighbour (in its colour grid) and continued straight into the gap: a vertical
 *    stripe boundary comes in straight down, the edge of Czechia's triangle comes in at its
 *    slant. A corner where two touching sides show different colours is an entry point too,
 *    with no direction.
 * 2. Shapes. A design is a background colour with up to MAX_LAYERS shapes painted on it,
 *    each bounded by straight lines that start at entry points:
 *      split     one line: an entry point continued along its direction to the far
 *                border, or a straight line joining two entry points; either side of it;
 *      band      the part of the border between two neighbouring entry points, closed by
 *                their two directions when these do not meet (a stripe carried across);
 *      triangle  the same part of the border closed at an apex: where the two directions
 *                meet, another entry point, the centre of the flag, or the point that gives
 *                the base angles of 30, 45 or 60 degrees (a blue side between three yellow
 *                ones becomes a blue triangle on yellow);
 *      a Union Jack canton, next to a neighbour that shows one.
 *    Nothing weird: lines of two shapes cross at MIN_CROSS or more (a cross, never a K);
 *    every line meets the border at 20 to 160 degrees, and two lines meet at 30 or more;
 *    no region (after painting) thinner than MIN_THICK or smaller than MIN_AREA; touching
 *    regions differ clearly in colour; at most MAX_COLOURS colours.
 * 3. Colours: the colours along the touching sides of the real neighbours, grouped in
 *    OKLab (no fixed palette). A region takes the colour its part of the border shows; a
 *    region touching two shades of one colour (light and dark blue, red and maroon: same
 *    hue within BLEND_HUE, lightness within BLEND_LIGHTNESS) takes their average, for a
 *    smooth step. Clearly different colours (red and orange, white and light blue) do not mix.
 * 4. Cost of a whole filling (lower is better):
 *        E = lambda * sum over made-up flags of L  +  sum over joins of J(score)
 *    L  lines drawn (a band of two parallel lines counts 1.25) and 0.15 per colour after the
 *       first; plus, whatever the setting, DEV_COST per radian a line turns away from the
 *       boundary it continues (MAX_DEV at most);
 *    J  for every join of a made-up flag: max(0, threshold - side score) + 0.05 * (1 - side
 *       score), the side score being core.sideScore, as the search scores real flags.
 *    lambda grows with the "simple" setting. Real flags of the chosen set that reach the
 *    threshold with every real neighbour compete too, slightly cheaper than any made-up flag.
 * 5. Choice: for each group of touching gaps, the best designs of each gap (a beam search
 *    over shapes), then the best combination (branch and bound, joins between gaps
 *    included), then each gap designed again with all its neighbours fixed, its made-up
 *    neighbours' lines included, while that lowers E.
 */
function MegaFlagFictional(core) {
  "use strict";
  const SIDES = core.SIDES, OPP = core.OPPOSITE;
  const STEP = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  const FW = 1.5;                           // flag width, in flag heights
  const MAX_COLOURS = 4;
  const MIN_CONTRAST = 12;                  // OKLab x 100 between touching regions
  const CLUSTER_RADIUS = 10;                // OKLab x 100: samples this close are one colour
  // shades of one colour, which a region touching both takes the average of (see similar)
  const BLEND_HUE = 27 * Math.PI / 180, BLEND_LIGHTNESS = 40, GREY_CHROMA = 4;
  const MIN_BORDER_ANGLE = 20 * Math.PI / 180, MIN_APEX_ANGLE = 30 * Math.PI / 180;
  const MIN_THICK = 0.06;                   // thinnest region (2 area / perimeter), in flag heights
  const MIN_AREA = 0.015;                   // smallest region, share of the flag
  const SAMPLES = 40, DEPTHS = [0.025, 0.04], SUB = 4;   // side readings, as tools/edge_profiles.py reads real flags
  const RW = 36, RH = 24;                   // raster for regions (a pixel is 1/24 of the height both ways)
  const TRACE = 6;                          // grid cells (a quarter of the height) a boundary is traced into a neighbour
  const MAX_ENTRIES = 14;                   // entry points kept per gap (the clearest colour changes)
  const MAX_LAYERS = 3, BEAM = 40;
  const DEV_COST = 0.25;                    // per radian a line turns away from the boundary it continues (whatever the setting)
  const MAX_DEV = 30 * Math.PI / 180;       // the most a line may turn away from it
  const MIN_CROSS = 60 * Math.PI / 180;     // lines of two shapes cross at this angle at least (a cross, not a K)
  const KEEP = 40;                          // candidates per gap for the joint choice
  const PRESCORE = 150;                     // candidates scored exactly per gap
  const NODES = 300000;                     // branch and bound budget per group of gaps
  const UJ_RGB = { blue: [1, 33, 105], white: [255, 255, 255], red: [200, 16, 46] };
  const UJ = { blue: -1, white: -2, red: -3 };
  const registry = new Map();               // id -> made-up flag
  let counter = 0;

  /* ---------------- colours ---------------- */
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  function lab(r, g, b) {
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [100 * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s),
            100 * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s),
            100 * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)];
  }
  const dist = (a, b, kL = 1) => Math.hypot(kL * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
  const gam = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)));
  function rgbOfLab([L, a, b]) {
    L /= 100; a /= 100; b /= 100;
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
            gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
            gam(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)];
  }
  /** shades of one colour: light and dark blue, red and maroon, white and grey; not red and
   *  orange, blue and purple, white and light blue or black and navy */
  function similar(p, q) {
    const cp = Math.hypot(p[1], p[2]), cq = Math.hypot(q[1], q[2]);
    if (Math.abs(p[0] - q[0]) > BLEND_LIGHTNESS) return false;
    if (cp < GREY_CHROMA || cq < GREY_CHROMA) return cp < GREY_CHROMA && cq < GREY_CHROMA;
    let dh = Math.abs(Math.atan2(p[2], p[1]) - Math.atan2(q[2], q[1]));
    dh = Math.min(dh, 2 * Math.PI - dh);
    return dh <= BLEND_HUE && Math.min(cp, cq) >= 0.4 * Math.max(cp, cq);
  }
  /** the colours of the touching sides: their samples grouped in OKLab, [{rgb, lab, n}] */
  function clusterColours(profiles) {
    const pts = [];
    for (const prof of profiles) for (const p of prof) for (let i = 0; i < p.n; i++) {
      if (p.alpha && !p.alpha[i]) continue;
      pts.push({ lab: [p.lab[3 * i], p.lab[3 * i + 1], p.lab[3 * i + 2]], rgb: [p.rgb[3 * i], p.rgb[3 * i + 1], p.rgb[3 * i + 2]] });
    }
    let C = [];
    for (const q of pts) if (!C.some(c => dist(c.lab, q.lab) < CLUSTER_RADIUS)) C.push({ lab: q.lab.slice() });
    for (let pass = 0; pass < 3; pass++) {
      const acc = C.map(() => ({ lab: [0, 0, 0], rgb: [0, 0, 0], n: 0 }));
      for (const q of pts) {
        let b = 0;
        for (let k = 1; k < C.length; k++) if (dist(C[k].lab, q.lab) < dist(C[b].lab, q.lab)) b = k;
        for (let k = 0; k < 3; k++) { acc[b].lab[k] += q.lab[k]; acc[b].rgb[k] += q.rgb[k]; }
        acc[b].n++;
      }
      C = acc.filter(a => a.n).map(a => ({ lab: a.lab.map(v => v / a.n), rgb: a.rgb.map(v => Math.round(v / a.n)), n: a.n }));
      // merge colours that came out too close
      for (let i = 0; i < C.length; i++) for (let j = C.length - 1; j > i; j--) if (dist(C[i].lab, C[j].lab) < CLUSTER_RADIUS) {
        const n = C[i].n + C[j].n;
        C[i] = { lab: C[i].lab.map((v, k) => (v * C[i].n + C[j].lab[k] * C[j].n) / n), rgb: C[i].rgb.map((v, k) => Math.round((v * C[i].n + C[j].rgb[k] * C[j].n) / n)), n };
        C.splice(j, 1);
      }
    }
    // a colour seen on a few samples only is a detail; a rare colour between two much more
    // common ones is samples straddling a boundary between them (black and orange read as
    // brown). A real stripe colour (orange between red and yellow) covers far more samples.
    const total = pts.length;
    C = C.filter(c => c.n >= Math.max(4, 0.03 * total)).sort((a, b) => b.n - a.n);
    const between = (c, a, b) => {
      const ab = a.lab.map((v, k) => b.lab[k] - v), ac = c.lab.map((v, k) => v - a.lab[k]);
      const t = ab.reduce((s, v, k) => s + v * ac[k], 0) / ab.reduce((s, v) => s + v * v, 0);
      if (t <= 0.1 || t >= 0.9) return false;
      return c.n < 0.4 * Math.min(a.n, b.n) && dist(c.lab, a.lab.map((v, k) => v + t * ab[k])) < CLUSTER_RADIUS;
    };
    return C.filter((c, i) => !C.some((a, j) => j < i && C.some((b, k) => k < i && k !== j && between(c, a, b)))).slice(0, 8);
  }


  /* ---------------- geometry ---------------- */
  const RECT = [[0, 0], [FW, 0], [FW, 1], [0, 1]];
  const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const norm = a => { const l = Math.hypot(a[0], a[1]); return [a[0] / l, a[1] / l]; };
  const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b)))));
  const EPS = 1e-6;
  const onBorder = p => p[0] < EPS || p[0] > FW - EPS || p[1] < EPS || p[1] > 1 - EPS;
  const isCorner = p => (p[0] < EPS || p[0] > FW - EPS) && (p[1] < EPS || p[1] > 1 - EPS);
  /** the part of polygon P on the side of the line a-b where `keep` is */
  function clip(P, a, b, keep) {
    const d = sub2(b, a), sk = Math.sign(cross(d, sub2(keep, a)));
    if (!sk) return null;
    const side = p => sk * cross(d, sub2(p, a));
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], sp = side(p), sq = side(q);
      if (sp >= -EPS) out.push(p);
      if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
        const t = sp / (sp - sq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    // drop repeated points
    const res = out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9; });
    return res.length >= 3 ? res : null;
  }
  function area(P) { let s = 0; for (let i = 0; i < P.length; i++) s += cross(P[i], P[(i + 1) % P.length]); return Math.abs(s) / 2; }
  function inPoly(P, x, y) {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  /** where the ray from p along d leaves the flag */
  function exitPoint(p, d) {
    let t = Infinity;
    if (d[0] > EPS) t = Math.min(t, (FW - p[0]) / d[0]); else if (d[0] < -EPS) t = Math.min(t, -p[0] / d[0]);
    if (d[1] > EPS) t = Math.min(t, (1 - p[1]) / d[1]); else if (d[1] < -EPS) t = Math.min(t, -p[1] / d[1]);
    return [Math.min(FW, Math.max(0, p[0] + t * d[0])), Math.min(1, Math.max(0, p[1] + t * d[1]))];
  }
  /** where the lines p + s d and q + t e meet, with s and t; null if parallel */
  function meet(p, d, q, e) {
    const den = cross(d, e);
    if (Math.abs(den) < 1e-9) return null;
    const w = sub2(q, p), s = cross(w, e) / den, t = cross(w, d) / den;
    return { at: [p[0] + s * d[0], p[1] + s * d[1]], s, t };
  }
  /** no thin wedges: where a line meets the border it makes 20..160 degrees with it (the
   *  flag's own corners aside); where two lines meet, inside or on the border, at least 30 */
  function shapeOk(P) {
    if (area(P) < MIN_AREA * FW) return false;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length];
      if (isCorner(p)) continue;
      const ang = angleBetween(sub2(a, p), sub2(b, p));
      const alongBorder = sameBorder(a, p) || sameBorder(p, b);
      if (alongBorder) { if (ang < MIN_BORDER_ANGLE || ang > Math.PI - MIN_BORDER_ANGLE + 1e-9 && ang < Math.PI - 1e-6) return false; }
      else if (ang < MIN_APEX_ANGLE) return false;
    }
    return true;
  }
  /** a line meeting the border at p must not run along it */
  function crossesBorderWell(p, d) {
    if (isCorner(p)) return true;
    const along = p[1] < EPS || p[1] > 1 - EPS ? [1, 0] : [0, 1];
    const ang = angleBetween(d, along);
    return Math.min(ang, Math.PI - ang) >= MIN_BORDER_ANGLE;
  }

  /* ---------------- where the neighbours' sides are read ---------------- */
  // sample j of SAMPLES along a side, at depth d, sub-position k: [u, v] as shares of width and height
  function sidePoint(side, j, d, k) {
    const t = (j + (k + 0.5) / SUB) / SAMPLES;
    return side === "top" ? [t, d] : side === "bottom" ? [t, 1 - d] : side === "left" ? [d, t] : [1 - d, t];
  }
  // fixed point sets, in flag coordinates: VOTE (one per sample, depth 0), READ (as profiles
  // are read), RAST (pixel centres of the region raster)
  const VOTE = [], READ = [], RAST = [];
  for (const side of SIDES) for (let j = 0; j < SAMPLES; j++) { const [u, v] = sidePoint(side, j, DEPTHS[0], (SUB - 1) / 2); VOTE.push([u * FW, v]); }
  for (const side of SIDES) for (const d of DEPTHS) for (let j = 0; j < SAMPLES; j++) for (let k = 0; k < SUB; k++) { const [u, v] = sidePoint(side, j, d, k); READ.push([u * FW, v]); }
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) RAST.push([(x + 0.5) / RW * FW, (y + 0.5) / RH]);
  const SIDE_INDEX = Object.fromEntries(SIDES.map((s, i) => [s, i]));
  const W = Array.from({ length: SAMPLES }, (_, i) => {   // corners count less, as in core.sideScore
    const pos = Math.min(i + 0.5, SAMPLES - i - 0.5) / SAMPLES;
    return pos >= core.SCORE.corner ? 1 : core.SCORE.cornerWeight + (1 - core.SCORE.cornerWeight) * pos / core.SCORE.corner;
  });
  const WSUM = W.reduce((a, b) => a + b, 0);

  /* ---------------- the Union Jack ---------------- */
  /** the Union Jack at (x, y) in a canton W x H (flag heights), as UJ colours */
  function ujAt(x, y, W, H) {
    const u = H / 30, cx = W / 2, cy = H / 2;
    const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
    if (dx < 3 * u || dy < 3 * u) return UJ.red;
    if (dx < 5 * u || dy < 5 * u) return UJ.white;
    const len = Math.hypot(W, H), left = x < cx, top = y < cy, off = 1.5 * u;
    // the upper hoist and lower fly quarters show the "\" diagonal, the others the "/" one;
    // the red stripe is counterchanged: below the white in the hoist, above it in the fly
    const d = left === top ? (x * H - y * W) / len : (x * H + y * W - W * H) / len;
    const red = top ? -off : off;
    if (Math.abs(d - red) < u) return UJ.red;
    if (Math.abs(d) < 3 * u) return UJ.white;
    return UJ.blue;
  }
  /* ---------------- the Union Jack in a neighbour's side ---------------- */
  function full(runs) {
    const r = runs.map(x => x.slice());
    r[r.length - 1][2] = 1;
    return r;
  }
  /** If one half of an edge is a Union Jack (red, white and blue runs packed into that
   *  half), which half: "start" or "end"; otherwise null. */
  function ujHalf(runs) {
    if (!runs || runs.length < 3) return null;
    const cs = new Set(runs.map(x => x[0]));
    if (!cs.has("red") || !cs.has("blue") || (runs.length < 4 && !cs.has("white") && !(runs[0][0] === "blue" && runs[2][0] === "blue"))) return null;
    const inner = full(runs).slice(0, -1).map(x => x[2]);
    if (inner.every(b => b <= 0.55)) return "start";
    if (inner.every(b => b >= 0.45)) return "end";
    return null;
  }

  const ujCornerAt = corner => [corner[1] === "l" ? 0 : FW / 2, corner[0] === "t" ? 0 : 0.5];
  function ujValue(corner, x, y) {
    const [x0, y0] = ujCornerAt(corner);
    return x >= x0 && x < x0 + FW / 2 && y >= y0 && y < y0 + 0.5 ? ujAt(x - x0, y - y0, FW / 2, 0.5) : 0;
  }

  /* ---------------- designs ---------------- */
  // a design g = {layers: [{poly, kind} | {uj: corner}]} over a background; the slot of a
  // point is 0 for the background, i + 1 for layer i, or a UJ colour on a Union Jack
  function slotAt(g, u, v) {
    const x = u * FW, y = v;
    for (let i = g.layers.length - 1; i >= 0; i--) {
      const L = g.layers[i];
      if (L.uj) { const s = ujValue(L.uj, x, y); if (s) return s; }
      else if (inPoly(L.poly, x, y)) return i + 1;
    }
    return 0;
  }
  // a shape and where it shows among the fixed points
  let primId = 0;
  function makePrim(kind, poly, lines, dev) {
    const mem = pts => Uint8Array.from(pts, ([x, y]) => inPoly(poly, x, y) ? 1 : 0);
    const segs = poly.map((p, i) => [p, poly[(i + 1) % poly.length]]).filter(([a, b]) => !sameBorder(a, b));
    return { id: primId++, kind, poly, lines, dev, segs, mem: { vote: mem(VOTE), read: mem(READ), rast: mem(RAST) } };
  }
  const sameBorder = (a, b) => (Math.abs(a[0] - b[0]) < EPS && (a[0] < EPS || a[0] > FW - EPS)) || (Math.abs(a[1] - b[1]) < EPS && (a[1] < EPS || a[1] > 1 - EPS));
  /** do two shapes' lines cross at a shallow angle (a line ending on another is fine) */
  function badCrossing(P, Q) {
    for (const [a, b] of P.segs) for (const [c, d] of Q.segs) {
      const m = meet(a, sub2(b, a), c, sub2(d, c));
      if (!m || m.s <= 0.02 || m.s >= 0.98 || m.t <= 0.02 || m.t >= 0.98) continue;
      const ang = angleBetween(sub2(b, a), sub2(d, c));
      if (Math.min(ang, Math.PI - ang) < MIN_CROSS) return true;
    }
    return false;
  }
  const ujPrims = new Map();
  function ujPrim(corner) {
    if (!ujPrims.has(corner)) {
      const mem = pts => Int8Array.from(pts, ([x, y]) => ujValue(corner, x, y));
      ujPrims.set(corner, { id: "uj" + corner, kind: "uj", uj: corner, lines: 1, dev: 0, segs: [], mem: { vote: mem(VOTE), read: mem(READ), rast: mem(RAST) } });
    }
    return ujPrims.get(corner);
  }
  /** slots at a point set after painting prim on top of `base`, as layer i */
  function paint(base, prim, i, which) {
    const out = Int8Array.from(base), m = prim.mem[which];
    for (let t = 0; t < out.length; t++) if (m[t]) out[t] = prim.uj ? m[t] : i + 1;
    return out;
  }
  function slotsOf(prims, which) {
    let a = new Int8Array(which === "vote" ? VOTE.length : which === "read" ? READ.length : RAST.length);
    prims.forEach((p, i) => { a = paint(a, p, i, which); });
    return a;
  }
  const designOf = prims => ({ layers: prims.map(p => p.uj ? { uj: p.uj } : { poly: p.poly, kind: p.kind }) });
  const linesOf = prims => prims.reduce((t, p) => t + p.lines, 0);

  /* ---------------- where lines come in ---------------- */
  /** the slope (along the side per unit of depth) at which the boundary at `pos` along side
   *  `nside` of a neighbour's grid runs into it; null if it cannot be followed. A grid cell is
   *  1/24 of the height both ways, so the slope in cells is the slope in the flag. */
  function traceSlope(grid, nside, pos) {
    const H = grid.length, Wd = grid[0].length, horiz = nside === "top" || nside === "bottom";
    const len = horiz ? Wd : H, deep = horiz ? H : Wd;
    const cell = (k, i) => nside === "top" ? grid[k][i] : nside === "bottom" ? grid[H - 1 - k][i] : nside === "left" ? grid[i][k] : grid[i][Wd - 1 - k];
    let x = pos * len;
    const pts = [];
    for (let k = 0; k < Math.min(TRACE, deep); k++) {
      let best = null;
      for (let c = 0; c + 1 < len; c++) {
        const a = cell(k, c), b = cell(k, c + 1);
        if (a === b || a === "." || b === ".") continue;
        const p = c + 1;
        if (Math.abs(p - x) <= 1.6 && (best == null || Math.abs(p - x) < Math.abs(best - x))) best = p;
      }
      if (best == null) break;
      pts.push([k + 0.5, best]);
      x = best;
    }
    if (pts.length < 3) return null;
    const mk = pts.reduce((t, p) => t + p[0], 0) / pts.length, mp = pts.reduce((t, p) => t + p[1], 0) / pts.length;
    let num = 0, den = 0;
    for (const [k, p] of pts) { num += (k - mk) * (p - mp); den += (k - mk) ** 2; }
    return num / den;
  }
  // the boundary continued straight into the gap, from its side s (the neighbour's side OPP[s])
  const dirFor = (s, m) => norm(s === "top" ? [-m, 1] : s === "bottom" ? [-m, -1] : s === "left" ? [1, -m] : [-1, -m]);
  const pointOn = (s, t) => s === "top" ? [t * FW, 0] : s === "bottom" ? [t * FW, 1] : s === "left" ? [0, t] : [FW, t];
  // position around the border, clockwise from the top left corner: 0..5
  function perim(p) {
    if (p[1] < EPS && p[0] < FW - EPS) return p[0];
    if (p[0] > FW - EPS && p[1] < 1 - EPS) return FW + p[1];
    if (p[1] > 1 - EPS && p[0] > EPS) return FW + 1 + (FW - p[0]);
    return 2 * FW + 1 + (1 - p[1]);
  }
  function atPerim(t) {
    t = ((t % 5) + 5) % 5;
    if (t < FW) return [t, 0];
    if (t < FW + 1) return [FW, t - FW];
    if (t < 2 * FW + 1) return [FW - (t - FW - 1), 1];
    return [0, 1 - (t - 2 * FW - 1)];
  }
  /** entry points: colour changes along the fixed sides, with the direction they come in at,
   *  and corners between two fixed sides of different colours */
  function entriesOf(fixed) {
    const out = [];
    for (const s of SIDES) {
      if (!fixed[s]) continue;
      const p = fixed[s].prof[0];
      for (const c of p.cuts || []) {
        const pos = (c + 0.5) / SAMPLES;
        if (pos < 0.05 || pos > 0.95) continue;
        const a = Math.max(0, Math.round(c - 1.5)), b = Math.min(p.n - 1, Math.round(c + 1.5));
        const strength = Math.hypot(p.lab[3 * a] - p.lab[3 * b], p.lab[3 * a + 1] - p.lab[3 * b + 1], p.lab[3 * a + 2] - p.lab[3 * b + 2]);
        const m = fixed[s].grid ? traceSlope(fixed[s].grid, OPP[s], pos) : null;
        // a boundary running almost along the side gives no usable direction
        out.push({ p: pointOn(s, pos), dir: m == null || Math.abs(m) > 2.75 ? null : dirFor(s, m), strength });
      }
    }
    // corners between two fixed sides that show different colours there
    const labAt = (s, j) => { const p = fixed[s].prof[0]; return [p.lab[3 * j], p.lab[3 * j + 1], p.lab[3 * j + 2]]; };
    for (const [s1, j1, s2, j2, pt] of [["top", 1, "left", 1, [0, 0]], ["top", SAMPLES - 2, "right", 1, [FW, 0]],
                                         ["bottom", 1, "left", SAMPLES - 2, [0, 1]], ["bottom", SAMPLES - 2, "right", SAMPLES - 2, [FW, 1]]]) {
      if (!fixed[s1] || !fixed[s2]) continue;
      const d = dist(labAt(s1, j1), labAt(s2, j2));
      if (d >= MIN_CONTRAST) out.push({ p: pt, dir: null, strength: d, corner: true });
    }
    return out.sort((a, b) => b.strength - a.strength).slice(0, MAX_ENTRIES);
  }

  /* ---------------- shapes from the entry points ---------------- */
  function shapes(E, ujCorners) {
    const out = [], seen = new Set();
    const add = (kind, poly, lines, dev) => {
      if (!poly || !shapeOk(poly)) return;
      const key = poly.map(p => p[0].toFixed(3) + "," + p[1].toFixed(3)).sort().join(";");
      if (seen.has(key)) return;
      seen.add(key);
      const inner = poly.some(p => !onBorder(p));
      out.push(makePrim(kind === "wedge" ? (inner ? "triangle" : "band") : kind, poly, lines, dev));
    };
    // one line from a to b across the flag, both sides of it
    const split = (a, b, dev) => {
      if (sameBorder(a, b) || !crossesBorderWell(a, sub2(b, a)) || !crossesBorderWell(b, sub2(a, b))) return;
      const d = sub2(b, a), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (const sg of [1, -1]) add("split", clip(RECT, a, b, [mid[0] - sg * d[1] * 0.01, mid[1] + sg * d[0] * 0.01]), 1, dev);
    };
    // how far a line from e turns away from the boundary coming in there; from a corner or a
    // point with no direction, how far it is from level, upright or the flag's diagonal
    const NATURAL = [[1, 0], [0, 1], norm([FW, 1]), norm([FW, -1])];
    const devOf = (e, towards) => {
      const d = sub2(towards, e.p);
      if (e.dir) return angleBetween(e.dir, d);
      return Math.min(...NATURAL.map(n => { const a = angleBetween(n, d); return Math.min(a, Math.PI - a); }));
    };
    // an entry point carried straight across
    for (const e of E) if (e.dir) split(e.p, exitPoint(e.p, e.dir), 0);
    // two entry points joined
    for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
      const a = E[i].p, b = E[j].p, di = devOf(E[i], b), dj = devOf(E[j], a);
      if (di <= MAX_DEV && dj <= MAX_DEV) split(a, b, di + dj);
    }
    // the border between two neighbouring entry points, closed by two lines
    const S = E.slice().sort((a, b) => perim(a.p) - perim(b.p));
    if (S.length >= 2) for (let k = 0; k < S.length; k++) {
      const i = S[k], j = S[(k + 1) % S.length];
      const span = ((perim(j.p) - perim(i.p)) % 5 + 5) % 5;
      if (span < 0.05) continue;
      const arcMid = atPerim(perim(i.p) + span / 2);
      // nudged inside, so that `keep` is never on a line through a corner
      const keep = [arcMid[0] + (arcMid[0] < EPS ? 0.01 : arcMid[0] > FW - EPS ? -0.01 : 0), arcMid[1] + (arcMid[1] < EPS ? 0.01 : arcMid[1] > 1 - EPS ? -0.01 : 0)];
      const closeBy = (pi, qi, pj, qj, lines, dev) => {
        const P1 = clip(RECT, pi, qi, keep);
        add("wedge", P1 && clip(P1, pj, qj, keep), lines, dev);
      };
      if (i.dir && j.dir) {
        const par = Math.min(angleBetween(i.dir, j.dir), Math.PI - angleBetween(i.dir, j.dir)) < 5 * Math.PI / 180;
        closeBy(i.p, [i.p[0] + i.dir[0], i.p[1] + i.dir[1]], j.p, [j.p[0] + j.dir[0], j.p[1] + j.dir[1]], par ? 1.25 : 2, 0);
      }
      // apexes: the centre, the other entry points, and the base angles of 30, 45 and 60 degrees
      const apexes = [[FW / 2, 0.5], ...E.filter(e => e !== i && e !== j).map(e => e.p)];
      if (sameBorder(i.p, j.p)) {
        const base = sub2(j.p, i.p), len = Math.hypot(base[0], base[1]), mid = [(i.p[0] + j.p[0]) / 2, (i.p[1] + j.p[1]) / 2];
        let n = norm([-base[1], base[0]]);
        if (dot(n, sub2([FW / 2, 0.5], mid)) < 0) n = [-n[0], -n[1]];
        for (const deg of [30, 45, 60]) {
          const h = len / 2 * Math.tan(deg * Math.PI / 180), X = [mid[0] + n[0] * h, mid[1] + n[1] * h];
          if (X[0] > 0.02 && X[0] < FW - 0.02 && X[1] > 0.02 && X[1] < 0.98) apexes.push(X);
        }
      }
      for (const X of apexes) {
        const di = devOf(i, X), dj = devOf(j, X);
        if (di > MAX_DEV || dj > MAX_DEV) continue;
        if (Math.hypot(X[0] - i.p[0], X[1] - i.p[1]) < 0.05 || Math.hypot(X[0] - j.p[0], X[1] - j.p[1]) < 0.05) continue;
        closeBy(i.p, X, j.p, X, 2, di + dj);
      }
    }
    for (const c of ujCorners) out.push(ujPrim(c));
    return out;
  }

  /* ---------------- scoring ---------------- */
  /** the side readings of a coloured design: {side: [depth 0, depth 1]} */
  function profilesOf(prims, col, ujCol, C) {
    const slots = slotsOf(prims, "read"), rgbOf = s => C[s >= 0 ? col[s] : ujCol[-s - 1]].rgb, out = {};
    SIDES.forEach((side, si) => {
      out[side] = DEPTHS.map((_, di) => {
        const rgb = new Uint8Array(SAMPLES * 3), base = (si * DEPTHS.length + di) * SAMPLES * SUB;
        for (let j = 0; j < SAMPLES; j++) {
          let r = 0, g = 0, b = 0;
          for (let k = 0; k < SUB; k++) { const c = rgbOf(slots[base + j * SUB + k]); r += c[0]; g += c[1]; b += c[2]; }
          rgb[3 * j] = Math.round(r / SUB); rgb[3 * j + 1] = Math.round(g / SUB); rgb[3 * j + 2] = Math.round(b / SUB);
        }
        return core.profileFromRGB(rgb);
      });
    });
    return out;
  }
  /** a made-up flag's colour grid (24 x 36, one letter per colour), to trace its lines like a real flag's */
  function gridOfDesign(c) {
    const g = designOf(c.prims), rows = [];
    for (let r = 0; r < 24; r++) {
      let row = "";
      for (let k = 0; k < 36; k++) { const s = slotAt(g, (k + 0.5) / 36, (r + 0.5) / 24); row += String.fromCharCode(97 + (s >= 0 ? c.col[s] : c.ujCol[-s - 1])); }
      rows.push(row);
    }
    return rows;
  }

  /**
   * Candidate designs for one gap. fixed: {side: {prof: neighbour readings [depth 0, depth 1],
   * grid: the neighbour's colour grid}} for the neighbours' sides that touch it; C: the
   * colours; open: sides facing other gaps; ujCorners: corners where a Union Jack canton may
   * go; J, lambda: the costs.
   * Returns [{prims, col, ujCol, prof, own, joins, cost}] sorted by cost (own = lambda * L,
   * joins = cost of the joins with the fixed sides).
   */
  function candidates(fixed, C, open, ujCorners, J, lambda) {
    const sides = SIDES.filter(s => fixed[s]);
    // cost of colour c at vote point t: 1 - similarity to the neighbour's colour there
    const near2 = core.SCORE.near ** 2, kL = core.SCORE.lightness;
    const miss = new Array(VOTE.length).fill(null);
    for (const s of sides) {
      const p = fixed[s].prof[0], si = SIDE_INDEX[s];
      for (let j = 0; j < SAMPLES; j++) {
        if (p.alpha && !p.alpha[j]) { miss[si * SAMPLES + j] = new Float64Array(C.length); continue; }
        const q = [p.lab[3 * j], p.lab[3 * j + 1], p.lab[3 * j + 2]];
        miss[si * SAMPLES + j] = Float64Array.from(C, c => W[j] * (1 - 1 / (1 + dist(c.lab, q, kL) ** 2 / near2)));
      }
    }
    const contrast = C.map(a => C.map(b => dist(a.lab, b.lab) >= MIN_CONTRAST));
    // the Union Jack's colours: the neighbours' shades of them
    let ujCol = null;
    if (ujCorners.length) {
      ujCol = ["blue", "white", "red"].map(k => {
        const t = lab(...UJ_RGB[k]);
        let b = -1;
        C.forEach((c, i) => { if (dist(c.lab, t) < 30 && (b < 0 || dist(c.lab, t) < dist(C[b].lab, t))) b = i; });
        return b;
      });
      if (ujCol.includes(-1)) { ujCol = null; ujCorners = []; }
    }
    const prims = shapes(entriesOf(fixed), ujCorners);

    // votes of the fixed sides for the colour of each slot
    function votes(vote, n) {
      const V = new Float64Array(n * C.length), hits = new Int32Array(n), fixedMiss = new Float64Array(SIDES.length);
      for (const s of sides) {
        const si = SIDE_INDEX[s];
        for (let j = 0; j < SAMPLES; j++) {
          const t = si * SAMPLES + j, slot = vote[t], m = miss[t];
          if (slot < 0) { fixedMiss[si] += m[ujCol[-slot - 1]]; continue; }
          hits[slot]++;
          for (let c = 0; c < C.length; c++) V[slot * C.length + c] += m[c];
        }
      }
      return { V, hits, fixedMiss };
    }
    // cost of the joins with colours col (slot -> colour)
    function joinCost(vote, col, fixedMiss) {
      let joins = 0;
      for (const s of sides) {
        const si = SIDE_INDEX[s];
        let m = fixedMiss[si];
        for (let j = 0; j < SAMPLES; j++) { const slot = vote[si * SAMPLES + j]; if (slot >= 0) m += miss[si * SAMPLES + j][col[slot]]; }
        joins += J(1 - m / WSUM);
      }
      return joins;
    }
    const ownOf = (st, nColours) => lambda * (st.lines + 0.15 * Math.max(0, nColours - 1)) + DEV_COST * st.dev;
    // quick estimate: every slot in the colour it shows best on the fixed sides
    function estimate(st) {
      const n = st.prims.length + 1, { V, hits, fixedMiss } = votes(st.vote, n), col = new Array(n).fill(0), used = new Set();
      for (let s = 0; s < n; s++) if (hits[s]) {
        let b = 0;
        for (let c = 1; c < C.length; c++) if (V[s * C.length + c] < V[s * C.length + b]) b = c;
        col[s] = b; used.add(b);
      }
      return ownOf(st, used.size) + joinCost(st.vote, col, fixedMiss);
    }
    // regions on the raster: no hidden layer, no sliver; then the best colourings
    function colourings(st) {
      const n = st.prims.length + 1, R = slotsOf(st.prims, "rast"), N = RW * RH;
      const label = new Int32Array(N).fill(-1), adj = Array.from({ length: n }, () => new Uint8Array(n)), area = new Int32Array(n);
      for (let p = 0; p < N; p++) if (R[p] >= 0) area[R[p]]++;
      for (let s = 1; s < n; s++) if (!st.prims[s - 1].uj && area[s] === 0) return [];       // a layer that does not show
      // connected regions: big and thick enough
      let L = 0;
      for (let p0 = 0; p0 < N; p0++) {
        if (label[p0] >= 0) continue;
        const s0 = R[p0], stack = [p0];
        label[p0] = L;
        let a = 0, per = 0;
        while (stack.length) {
          const p = stack.pop(), x = p % RW, y = (p - x) / RW;
          a++;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const qx = x + dx, qy = y + dy;
            if (qx < 0 || qy < 0 || qx >= RW || qy >= RH) { per++; continue; }
            const q = qy * RW + qx;
            if (R[q] !== s0) { per++; if (s0 >= 0 && R[q] >= 0) adj[s0][R[q]] = 1; continue; }
            if (label[q] < 0) { label[q] = L; stack.push(q); }
          }
        }
        L++;
        if (s0 >= 0 && (a < MIN_AREA * N || 2 * a / per < MIN_THICK * RH)) return [];
      }
      const { V, hits, fixedMiss } = votes(st.vote, n);
      const present = [...Array(n).keys()].filter(s => area[s] > 0 || hits[s] > 0);
      const order = present.sort((a, b) => hits[b] - hits[a]);
      const opts = order.map(s => hits[s] ? [...C.keys()].sort((a, b) => V[s * C.length + a] - V[s * C.length + b]).slice(0, 3) : [...C.keys()]);
      const free = order.some(s => !hits[s]);
      const col = new Array(n).fill(0), found = [];
      let leaves = 0;
      const rec = k => {
        if (leaves > 80) return;
        if (k === order.length) {
          leaves++;
          const nCol = new Set(order.map(s => col[s])).size;
          if (nCol > MAX_COLOURS) return;
          const own = ownOf(st, nCol);
          found.push({ prims: st.prims, col: col.slice(), ujCol, own, cost: own + joinCost(st.vote, col, fixedMiss) });
          return;
        }
        const s = order[k];
        for (const c of opts[k]) {
          let ok = true;
          for (let t = 0; t < k && ok; t++) if (adj[s][order[t]] && !contrast[c][col[order[t]]]) ok = false;
          if (!ok) continue;
          col[s] = c;
          rec(k + 1);
        }
      };
      rec(0);
      return found.sort((a, b) => a.cost - b.cost).slice(0, free ? Math.max(3, Math.min(6, C.length)) : 3);
    }

    // beam search over stacks of shapes
    const pool = [];
    const plain = { prims: [], vote: new Int8Array(VOTE.length), lines: 0, dev: 0 };
    pool.push(...colourings(plain));
    let beam = [plain];
    for (let depth = 0; depth < MAX_LAYERS && beam.length; depth++) {
      const next = [], seenKeys = new Set();
      for (const st of beam) for (const p of prims) {
        if (st.prims.includes(p) || (p.uj && st.prims.some(q => q.uj)) || st.prims.some(q => badCrossing(p, q))) continue;
        const key = st.prims.map(q => q.id).concat(p.id).sort().join(",");
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const s2 = { prims: st.prims.concat(p), vote: paint(st.vote, p, st.prims.length, "vote"), lines: st.lines + p.lines, dev: st.dev + p.dev };
        s2.est = estimate(s2);
        next.push(s2);
      }
      next.sort((a, b) => a.est - b.est);
      beam = [];
      for (let k = 0; k < next.length && beam.length < BEAM && k < 6 * BEAM; k++) {
        const cs = colourings(next[k]);
        if (cs.length) { beam.push(next[k]); pool.push(...cs); }
      }
    }
    pool.sort((a, b) => a.cost - b.cost);
    // a region touching shades of its colour (light and dark blue) takes their average, a
    // smooth step from one to the other: each shade seen on at least a few samples counts once
    function blend(c) {
      const vote = slotsOf(c.prims, "vote"), n = c.prims.length + 1;
      const groups = Array.from({ length: n }, () => new Map());
      for (const s of sides) {
        const p = fixed[s].prof[0], si = SIDE_INDEX[s];
        for (let j = 0; j < SAMPLES; j++) {
          const slot = vote[si * SAMPLES + j];
          if (slot < 0 || (p.alpha && !p.alpha[j])) continue;
          const q = [p.lab[3 * j], p.lab[3 * j + 1], p.lab[3 * j + 2]];
          if (!similar(q, C[c.col[slot]].lab)) continue;
          let b = 0;
          for (let k = 1; k < C.length; k++) if (dist(C[k].lab, q) < dist(C[b].lab, q)) b = k;
          const g = groups[slot].get(b) || { lab: [0, 0, 0], n: 0 };
          g.lab[0] += q[0]; g.lab[1] += q[1]; g.lab[2] += q[2]; g.n++;
          groups[slot].set(b, g);
        }
      }
      let pal = null, col = c.col, touch = null;
      for (let slot = 0; slot < n; slot++) {
        const all = [...groups[slot].values()], total = all.reduce((t, g) => t + g.n, 0);
        const shades = all.filter(g => g.n >= Math.max(3, 0.15 * total));
        if (shades.length < 2) continue;
        const mix = [0, 1, 2].map(k => shades.reduce((t, g) => t + g.lab[k] / g.n, 0) / shades.length);
        // still clearly apart from the regions it touches
        if (!touch) {
          const R = slotsOf(c.prims, "rast");
          touch = new Set();
          for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
            const a = R[y * RW + x];
            if (x + 1 < RW && R[y * RW + x + 1] !== a) { touch.add(a + "," + R[y * RW + x + 1]); touch.add(R[y * RW + x + 1] + "," + a); }
            if (y + 1 < RH && R[(y + 1) * RW + x] !== a) { touch.add(a + "," + R[(y + 1) * RW + x]); touch.add(R[(y + 1) * RW + x] + "," + a); }
          }
        }
        const labOf = s => s >= 0 ? (pal || C)[col[s]].lab : C[c.ujCol[-s - 1]].lab;
        const near = [...touch].filter(k => +k.split(",")[0] === slot).map(k => +k.split(",")[1]);
        if (near.some(s => dist(labOf(s), mix) < MIN_CONTRAST)) continue;
        if (!pal) { pal = C.slice(); col = col.slice(); }
        col[slot] = pal.length;
        pal.push({ lab: mix, rgb: rgbOfLab(mix), n: 0, blend: true });
      }
      return pal ? { ...c, col, C: pal } : c;
    }
    // scored exactly, as real flags are
    const out = pool.slice(0, PRESCORE).map(blend).map(c => {
      const prof = profilesOf(c.prims, c.col, c.ujCol, c.C || C);
      let joins = 0;
      for (const s of sides) joins += J(core.sideScore(prof[s], fixed[s].prof).score);
      return { ...c, prof, joins, cost: c.own + joins };
    }).sort((a, b) => a.cost - b.cost);
    if (!open.length) return out.slice(0, KEEP);
    // keep variety on the sides facing other gaps, for the joint choice
    const sig = c => {
      const g = designOf(c.prims);
      return open.map(s => [0.1, 0.3, 0.5, 0.7, 0.9].map(t => {
        const [u, v] = sidePoint(s, Math.floor(t * SAMPLES), DEPTHS[0], 0), sl = slotAt(g, u, v);
        return sl >= 0 ? c.col[sl] : "u" + sl;
      }).join()).join("|");
    };
    const seenSig = new Set(), kept = [], rest = [];
    for (const c of out) { const k = sig(c); if (seenSig.has(k)) rest.push(c); else { seenSig.add(k); kept.push(c); } }
    return kept.concat(rest).slice(0, KEEP).sort((a, b) => a.cost - b.cost);
  }

  /* ---------------- the joint choice ---------------- */
  /** branch and bound over the gaps of one group: order[i] = cell, cands[i] = its candidates
   *  (cost = own + joins with fixed sides), pair(i, a, j, b) = cost of the join between
   *  candidate a of cell i and candidate b of an earlier cell j. Returns the chosen indices. */
  function bestCombination(cands, before, pair) {
    const n = cands.length;
    const minRest = new Float64Array(n + 1);
    for (let i = n - 1; i >= 0; i--) minRest[i] = minRest[i + 1] + (cands[i].length ? cands[i][0].cost : 0);
    // a first solution: one cell at a time
    const pick = new Int32Array(n);
    let bestCost = 0;
    for (let i = 0; i < n; i++) {
      let b = 0, bc = Infinity;
      cands[i].forEach((c, a) => {
        let t = c.cost;
        for (const j of before[i]) t += pair(i, a, j, pick[j]);
        if (t < bc) { bc = t; b = a; }
      });
      pick[i] = b; bestCost += bc;
    }
    const best = pick.slice(), cur = new Int32Array(n);
    let nodes = 0;
    const rec = (i, acc) => {
      if (i === n) { if (acc < bestCost - 1e-9) { bestCost = acc; best.set(cur); } return; }
      for (let a = 0; a < cands[i].length; a++) {
        if (++nodes > NODES) return;
        const c = cands[i][a];
        if (acc + c.cost + minRest[i + 1] >= bestCost - 1e-9) break;     // sorted by cost: none better after
        let t = acc + c.cost;
        for (const j of before[i]) t += pair(i, a, j, cur[j]);
        if (t + minRest[i + 1] >= bestCost - 1e-9) continue;
        cur[i] = a;
        rec(i + 1, t);
      }
    };
    rec(0, 0);
    return best;
  }

  /**
   * grid: rows of codes (null = gap).
   * opts: {simplicity (0..1), threshold (0..1), cantons (bool),
   *        profileOf(code, side) -> readings [depth 0, depth 1] of a real flag's side,
   *        gridOf(code) -> a real flag's colour grid (rows of letters), to trace its lines,
   *        edgesOf(code) -> {side: runs} (to see a Union Jack in a neighbour's side),
   *        real: {codes, reuse (bool), fits(code, side, neighbour) -> bool}: real flags that may fill a gap}.
   * Returns {grid, fakes: [ids], unfilled: [{x, y, reason}], reused: [{x, y, code}]}.
   */
  async function fillGaps(grid, opts, onProgress) {
    const rows = grid.length, cols = grid[0].length;
    const cur = grid.map(r => r.slice());
    const tau = opts.threshold != null ? opts.threshold : 0.7;
    const a = Math.min(1, Math.max(0, opts.simplicity || 0));
    const lambda = 0.04 + 0.5 * Math.pow(a, 1.5);
    const J = s => Math.max(0, tau - s) + 0.05 * (1 - s);
    const unfilled = [], fakes = [], reused = [];
    const gaps = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!cur[y][x]) gaps.push(y * cols + x);
    const total = gaps.length;
    let done = 0;
    const tick = async () => { done++; if (onProgress) { onProgress(Math.min(done, total), total); await new Promise(r => setTimeout(r, 0)); } };
    if (!opts.profileOf) {
      for (const k of gaps) unfilled.push({ x: k % cols, y: Math.floor(k / cols), reason: "the colours of the flags' sides could not be loaded" });
      return { grid: cur, fakes, unfilled, reused };
    }
    const nbOf = (k, s) => {
      const x = k % cols + STEP[s][0], y = Math.floor(k / cols) + STEP[s][1];
      return x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x;
    };
    const isGap = new Set(gaps);
    const uses = new Map();
    for (const row of cur) for (const c of row) if (c) uses.set(c, (uses.get(c) || 0) + 1);

    // groups of touching gaps
    const groups = [], seen = new Set();
    for (const k0 of gaps) {
      if (seen.has(k0)) continue;
      const g = [k0];
      seen.add(k0);
      for (let i = 0; i < g.length; i++) for (const s of SIDES) {
        const nk = nbOf(g[i], s);
        if (nk >= 0 && isGap.has(nk) && !seen.has(nk)) { seen.add(nk); g.push(nk); }
      }
      groups.push(g);
    }

    for (const group of groups) {
      const realSides = k => {
        const out = {};
        for (const s of SIDES) {
          const nk = nbOf(k, s);
          if (nk < 0 || isGap.has(nk)) continue;
          const code = cur[Math.floor(nk / cols)][nk % cols], p = opts.profileOf(code, OPP[s]);
          if (p) out[s] = { prof: p, grid: opts.gridOf ? opts.gridOf(code) : null };
        }
        return out;
      };
      const C = clusterColours(group.flatMap(k => Object.values(realSides(k)).map(f => f.prof)));
      if (C.length < 1) {
        for (const k of group) { unfilled.push({ x: k % cols, y: Math.floor(k / cols), reason: "no colours around it" }); await tick(); }
        continue;
      }
      // corners where a Union Jack canton may go: next to a Union Jack half-side of a real
      // neighbour, and not next to another gap
      const ujCornersOf = k => {
        if (!opts.cantons || !opts.edgesOf) return [];
        const out = [];
        for (const corner of ["tl", "tr", "bl", "br"]) {
          const cs = [corner[0] === "t" ? "top" : "bottom", corner[1] === "l" ? "left" : "right"];
          if (cs.some(s => { const nk = nbOf(k, s); return nk >= 0 && isGap.has(nk); })) continue;
          const shows = cs.some(s => {
            const nk = nbOf(k, s);
            if (nk < 0) return false;
            const e = opts.edgesOf(cur[Math.floor(nk / cols)][nk % cols]);
            const h = e && ujHalf(e[OPP[s]]);
            const along = s === "top" || s === "bottom" ? corner[1] === "l" : corner[0] === "t";
            return h === (along ? "start" : "end");
          });
          if (shows) out.push(corner);
        }
        return out;
      };
      // real flags that may fill gap k: they fit every real neighbour
      const realCands = (k, fixed, pickedNb) => {
        const real = opts.real;
        if (!real || !real.reuse || !real.codes) return [];
        const nbs = SIDES.map(s => [s, nbOf(k, s)]).filter(([, nk]) => nk >= 0 && !isGap.has(nk));
        if (!nbs.length) return [];
        const out = [];
        for (const code of real.codes) {
          if (!nbs.every(([s, nk]) => real.fits(code, s, cur[Math.floor(nk / cols)][nk % cols]))) continue;
          const prof = {};
          if (SIDES.some(s => !(prof[s] = opts.profileOf(code, s)))) continue;
          let joins = 0;
          for (const s of Object.keys(fixed)) joins += J(core.sideScore(prof[s], fixed[s].prof).score);
          const own = -0.05 + 0.01 * (uses.get(code) || 0);
          out.push({ code, prof, own, joins, cost: own + joins });
        }
        return out.sort((x, y) => x.cost - y.cost).slice(0, 20);
      };

      // 1. candidates for every gap, from its real neighbours
      const order = [];
      {
        const nReal = k => SIDES.filter(s => { const nk = nbOf(k, s); return nk >= 0 && !isGap.has(nk); }).length;
        const start = group.reduce((b, k) => nReal(k) > nReal(b) ? k : b, group[0]);
        const inG = new Set(group), q = [start], vis = new Set([start]);
        while (q.length) {
          const k = q.shift();
          order.push(k);
          for (const s of SIDES) { const nk = nbOf(k, s); if (inG.has(nk) && !vis.has(nk)) { vis.add(nk); q.push(nk); } }
        }
      }
      const idx = new Map(order.map((k, i) => [k, i]));
      const cands = [];
      for (const k of order) {
        const fixed = realSides(k);
        const open = SIDES.filter(s => isGap.has(nbOf(k, s)));
        const list = candidates(fixed, C, open, ujCornersOf(k), J, lambda).concat(realCands(k, fixed));
        cands.push(list.sort((x, y) => x.cost - y.cost));
        await tick();
      }
      // 2. the best combination
      const before = order.map((k, i) => SIDES.map(s => [s, nbOf(k, s)]).filter(([, nk]) => idx.has(nk) && idx.get(nk) < i));
      const pairCache = new Map();
      const sideOf = order.map((k, i) => new Map(before[i].map(([s, nk]) => [idx.get(nk), s])));
      const pair = (i, ai, j, bj) => {
        const key = i + "," + ai + "," + j + "," + bj;
        let v = pairCache.get(key);
        if (v == null) {
          const s = sideOf[i].get(j);
          v = J(core.sideScore(cands[i][ai].prof[s], cands[j][bj].prof[OPP[s]]).score);
          pairCache.set(key, v);
        }
        return v;
      };
      const chosenIdx = bestCombination(cands, before.map(b => b.map(([, nk]) => idx.get(nk))), pair);
      const chosen = order.map((k, i) => cands[i][chosenIdx[i]]);

      // 3. local improvement: each gap designed again with all its neighbours fixed
      const allSides = i => {
        const k = order[i], fixed = realSides(k);
        for (const s of SIDES) {
          const nk = nbOf(k, s), c = idx.has(nk) && chosen[idx.get(nk)];
          if (!c) continue;
          if (!c.grid) c.grid = c.code ? (opts.gridOf ? opts.gridOf(c.code) : null) : gridOfDesign(c);
          fixed[s] = { prof: c.prof[OPP[s]], grid: c.grid };
        }
        return fixed;
      };
      const local = (c, fixed) => { let t = c.own; for (const s of Object.keys(fixed)) t += J(core.sideScore(c.prof[s], fixed[s].prof).score); return t; };
      if (order.length > 1) {
        for (let round = 0; round < 3; round++) {
          let improved = false;
          for (let i = 0; i < order.length; i++) {
            const fixed = allSides(i), k = order[i];
            const now = local(chosen[i], fixed);
            const alt = candidates(fixed, C, [], ujCornersOf(k), J, lambda).concat(realCands(k, fixed));
            let best = null, bc = now - 1e-6;
            for (const c of alt) { const t = local(c, fixed); if (t < bc) { bc = t; best = c; } }
            if (best) { chosen[i] = best; improved = true; }
            if (onProgress) { onProgress(total, total); await new Promise(r => setTimeout(r, 0)); }
          }
          if (!improved) break;
        }
      }

      // the gaps filled
      order.forEach((k, i) => {
        const c = chosen[i], x = k % cols, y = Math.floor(k / cols);
        if (!c) { unfilled.push({ x, y, reason: "no design could be built" }); return; }
        if (c.code) {
          cur[y][x] = c.code; uses.set(c.code, (uses.get(c.code) || 0) + 1);
          reused.push({ x, y, code: c.code });
        }
      });
      order.forEach((k, i) => {
        const c = chosen[i], x = k % cols, y = Math.floor(k / cols);
        if (!c || c.code) return;
        const fixed = allSides(i);
        const scores = Object.keys(fixed).map(s => core.sideScore(c.prof[s], fixed[s].prof).score);
        const id = "~" + (++counter);
        registry.set(id, {
          id, design: { g: designOf(c.prims), col: c.col, ujCol: c.ujCol }, colours: c.C || C, profiles: c.prof,
          name: `Made-up flag ${fakes.length + 1}`, kind: describeDesign(c.prims),
          exact: scores.every(v => v >= tau), score: scores.length ? Math.min(...scores) : 1, lines: linesOf(c.prims),
        });
        cur[y][x] = id;
        fakes.push(id);
      });
    }
    return { grid: cur, fakes, unfilled, reused };
  }

  /* ---------------- describing and drawing ---------------- */
  const KIND_NAME = { split: "a straight division", band: "a band", triangle: "a triangle", uj: "a Union Jack canton" };
  function describeDesign(prims) {
    if (!prims.length) return "Plain field · 0 lines";
    const counts = new Map();
    for (const p of prims) counts.set(p.kind, (counts.get(p.kind) || 0) + 1);
    const words = { 2: "two", 3: "three" };
    const parts = [...counts].map(([k, n]) => n === 1 ? KIND_NAME[k] : `${words[n] || n} ${KIND_NAME[k].replace(/^an? /, "")}s`);
    const text = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
    const L = linesOf(prims);
    return `${text[0].toUpperCase() + text.slice(1)} · ${L} line${L === 1 ? "" : "s"}`;
  }
  const renderCache = new Map();
  function render(f, w, h) {
    const key = f.id + "|" + w + "x" + h;
    if (renderCache.has(key)) return renderCache.get(key);
    if (renderCache.size > 300) renderCache.clear();
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(w, h), px = img.data;
    const { g, col, ujCol } = f.design, C = f.colours, S = 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, gg = 0, b = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const s = slotAt(g, (x + (sx + 0.5) / S) / w, (y + (sy + 0.5) / S) / h);
        const c = C[s >= 0 ? col[s] : ujCol[-s - 1]].rgb;
        r += c[0]; gg += c[1]; b += c[2];
      }
      const k = (y * w + x) * 4;
      px[k] = r / (S * S); px[k + 1] = gg / (S * S); px[k + 2] = b / (S * S); px[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    renderCache.set(key, cv);
    return cv;
  }

  return {
    fillGaps,
    isFake: c => typeof c === "string" && c[0] === "~",
    get: id => registry.get(id),
    draw: (ctx, id, x, y, w, h) => {
      const f = registry.get(id);
      if (!f) return;
      const t = ctx.getTransform(), scale = Math.max(1, Math.hypot(t.a, t.b));
      ctx.drawImage(render(f, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), x, y, w, h);
    },
    baseCode: () => null,
    // for tests and tools
    _internals: { candidates, clusterColours, entriesOf, shapes, traceSlope, slotAt, designOf, describeDesign, gridOfDesign },
  };
}
if (typeof module !== "undefined") module.exports = { MegaFlagFictional };
