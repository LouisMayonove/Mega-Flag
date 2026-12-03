// Write data/scores.js: the match score of every pair of touching sides, from
// data/profiles.js and core.sideScore. Run it again after changing
// core.SCORE or the profiles (tools/edge_profiles.py).
//
//     node tools/score_table.js
//
// Scores are stored as bytes (score x 255, base64): `right` holds the right
// side of flag i against the left side of flag j at i*n+j, `bottom` the bottom of i against the
// top of j.
//
// It also writes data/scores_rot.js, for flags turned upside down (the "upside down" option):
// `codes` the flags whose sides change when turned (the others look the same to the search),
// and for flag k of them and flag j of all (`all`, at k*n+j), with R(k) flag k upside down:
//   LL  R(k) right against j left    (k's left side read backwards, against j's left side)
//   RR  j right against R(k) left    (j's right side, against k's right side read backwards)
//   TT  R(k) bottom against j top    BB  j bottom against R(k) top
// Two flags both upside down score as the two the right way up, swapped (within 0.03).
global.window = global; global.self = global;
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
require(ROOT + "/data/db.js"); require(ROOT + "/data/profiles.js");
const { MegaFlagCore } = require(ROOT + "/js/core.js");
const core = MegaFlagCore(), DB = window.MEGAFLAG_DB, PR = window.MEGAFLAG_PROFILES;
const codes = Object.keys(DB.flags).filter(c => PR.flags[c]).sort();
const cache = new Map();
const profileOf = (c, s) => {
  const k = c + " " + s;
  if (!cache.has(k)) cache.set(k, PR.flags[c][s].map(core.decodeProfile));
  return cache.get(k);
};
const pack = arr => Buffer.from(Uint8Array.from(arr, v => Math.round(Math.max(0, Math.min(1, v)) * 255))).toString("base64");
const t0 = Date.now();
const T = core.scoreTable(codes, profileOf);
const out = { codes, right: pack(T.right), bottom: pack(T.bottom) };
console.log(`${codes.length} flags scored in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const file = path.join(ROOT, "data", "scores.js");
fs.writeFileSync(file, "window.MEGAFLAG_SCORES = " + JSON.stringify(out) + ";\n");
console.log(`${file}: ${Math.round(fs.statSync(file).size / 1024)} KB`);

// ---- upside down
const rev = c => s => { const p = profileOf(c, s); return p && p.map(core.reverseProfile); };
// a flag looks the same upside down when each side, read backwards, is its opposite side
const same = (a, b) => { let t = 0; for (let i = 0; i < a.n; i++) for (let k = 0; k < 3; k++) t += Math.abs(a.rgb[3 * i + k] - b.rgb[3 * (a.n - 1 - i) + k]); return t / (a.n * 3); };
const turns = c => DB.flags[c].shaped || [["left", "right"], ["top", "bottom"]].some(([s, o]) =>
  profileOf(c, s).some((p, d) => same(p, profileOf(c, o)[d]) >= 10));
const rot = codes.filter(turns), n = codes.length, t1 = Date.now();
const LL = new Float32Array(rot.length * n), RR = new Float32Array(rot.length * n), TT = new Float32Array(rot.length * n), BB = new Float32Array(rot.length * n);
const score = (A, B) => A && B ? core.sideScore(A, B).score : 0;
rot.forEach((c, k) => {
  const R = rev(c), Rl = R("left"), Rr = R("right"), Rt = R("top"), Rb = R("bottom");
  codes.forEach((o, j) => {
    LL[k * n + j] = score(Rl, profileOf(o, "left"));
    RR[k * n + j] = score(profileOf(o, "right"), Rr);
    TT[k * n + j] = score(Rt, profileOf(o, "top"));
    BB[k * n + j] = score(profileOf(o, "bottom"), Rb);
  });
});
const rfile = path.join(ROOT, "data", "scores_rot.js");
fs.writeFileSync(rfile, "window.MEGAFLAG_SCORES_ROT = " + JSON.stringify({ all: codes, codes: rot, LL: pack(LL), RR: pack(RR), TT: pack(TT), BB: pack(BB) }) + ";\n");
console.log(`${rot.length} flags change upside down, scored in ${((Date.now() - t1) / 1000).toFixed(1)} s; ${rfile}: ${Math.round(fs.statSync(rfile).size / 1024)} KB`);
