// Write data/scores.js: the match score of every pair of touching sides, for the three
// colour matchings, from data/profiles.js and core.sideScore. Run it again after changing
// core.SCORE or the profiles (tools/edge_profiles.py).
//
//     node tools/score_table.js
//
// Scores are stored as bytes (score x 255, base64): per colour matching, `right` holds the right
// side of flag i against the left side of flag j at i*n+j, `bottom` the bottom of i against the
// top of j.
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
const out = { codes, levels: {} };
for (const level of ["loose", "medium", "strict"]) {
  const t0 = Date.now();
  const T = core.scoreTable(codes, profileOf, level);
  out.levels[level] = { right: pack(T.right), bottom: pack(T.bottom) };
  console.log(`${level}: ${codes.length} flags in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
const file = path.join(ROOT, "data", "scores.js");
fs.writeFileSync(file, "window.MEGAFLAG_SCORES = " + JSON.stringify(out) + ";\n");
console.log(`${file}: ${Math.round(fs.statSync(file).size / 1024)} KB`);
