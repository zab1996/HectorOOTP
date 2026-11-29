/**
 * Opt-in "Calibrate to my league": fit the batter ratings weights (Contact, Gap, Power, Eye, K's)
 * to this league's own results by OLS of wRC+ on those ratings for MLB regulars.
 *
 * Batters only. Pitcher core weights (Stuff / Movement / Control) are intentionally never touched.
 * Nothing is applied automatically — the caller shows the proposal and the user clicks Apply.
 */
import { batterGamesPlayed, hasStatCell, parseStatValue } from "./stat_weights.js";
import { defaultBatterWeights, mergeBatterWeights } from "./weights.js";
import { calculateBatterScore } from "./batters.js";

/** [export column, key in weights.overall, key in weights.potential] */
export const CALIBRATION_FIELDS = [
  ["CON", "contact", "contact_potential"],
  ["GAP", "gap", "gap_potential"],
  ["POW", "power", "power_potential"],
  ["EYE", "eye", "eye_potential"],
  ["K's", "strikeouts", "strikeouts_potential"],
];

export const CALIBRATION_MIN_GAMES = 100;
export const CALIBRATION_MIN_SAMPLE = 30;

function num(v) {
  if (!hasStatCell(v)) return NaN;
  const n = parseFloat(String(v).replace(" Stars", "").trim());
  return Number.isFinite(n) ? n : NaN;
}

/** Solve A x = b (Gaussian elimination, partial pivoting). Returns null if singular. */
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 2) return NaN;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/**
 * @param {object[]} batters scored/parsed batter rows (need ratings, wRC+, Lev, G)
 * @param {object} currentWeights batter weight tree (defaults when omitted)
 * @returns {{ok:false, reason:string, n?:number} | {ok:true, n:number, fields:object[], r_current:number, r_proposed:number, r_ols:number, intercept:number}}
 */
export function calibrateBatterWeights(batters, currentWeights = null, { minGames = CALIBRATION_MIN_GAMES } = {}) {
  const cur = currentWeights?.overall ? currentWeights : defaultBatterWeights();
  const hasLev = (batters || []).some((b) => String(b?.Lev ?? "").trim() === "Major League");
  const rows = [];
  for (const b of batters || []) {
    if (hasLev && String(b.Lev ?? "").trim() !== "Major League") continue;
    const g = batterGamesPlayed(b);
    if (g == null || g < minGames) continue;
    if (!hasStatCell(b["wRC+"])) continue;
    const y = parseStatValue(b["wRC+"]);
    if (!(y > 0)) continue;
    const x = CALIBRATION_FIELDS.map(([col]) => num(b[col]));
    if (x.some((v) => !(v > 0))) continue;
    rows.push({ x, y });
  }
  if (rows.length < CALIBRATION_MIN_SAMPLE) {
    return {
      ok: false,
      n: rows.length,
      reason: `Need at least ${CALIBRATION_MIN_SAMPLE} MLB batters with ≥${minGames} G and wRC+ (found ${rows.length}). Load a Player List that includes season stats.`,
    };
  }

  const k = CALIBRATION_FIELDS.length + 1; // + intercept
  const XtX = Array.from({ length: k }, () => new Array(k).fill(0));
  const Xty = new Array(k).fill(0);
  for (const { x, y } of rows) {
    const v = [1, ...x];
    for (let i = 0; i < k; i++) {
      Xty[i] += v[i] * y;
      for (let j = 0; j < k; j++) XtX[i][j] += v[i] * v[j];
    }
  }
  for (let i = 1; i < k; i++) XtX[i][i] += 1e-6; // keeps near-collinear ratings solvable
  const beta = solveLinear(XtX, Xty);
  if (!beta) return { ok: false, n: rows.length, reason: "Ratings are too collinear to fit." };

  const raw = beta.slice(1);
  // Negative slopes are noise for tools that can only help; floor at 0 before rescaling
  const pos = raw.map((b) => Math.max(0, b));
  const posSum = pos.reduce((a, b) => a + b, 0);
  if (!(posSum > 0)) return { ok: false, n: rows.length, reason: "No positive relationship between ratings and wRC+." };

  const sumOf = (section, keyIdx) =>
    CALIBRATION_FIELDS.reduce((s, f) => s + (cur[section]?.[f[keyIdx]] ?? 0), 0);
  const curOverallSum = sumOf("overall", 1);
  const curPotentialSum = sumOf("potential", 2);
  const proposed = pos.map((b) => (b / posSum) * curOverallSum);
  const currentW = CALIBRATION_FIELDS.map((f) => cur.overall?.[f[1]] ?? 0);

  const ys = rows.map((r) => r.y);
  const dot = (w) => rows.map((r) => r.x.reduce((s, v, i) => s + v * w[i], 0));
  const fit = rows.map((r) => beta[0] + r.x.reduce((s, v, i) => s + v * raw[i], 0));

  return {
    ok: true,
    n: rows.length,
    intercept: beta[0],
    r_current: pearson(dot(currentW), ys),
    r_proposed: pearson(dot(proposed), ys),
    r_ols: pearson(fit, ys),
    war_sweep: positionalWarSweep(batters, cur),
    current_overall_sum: curOverallSum,
    current_potential_sum: curPotentialSum,
    fields: CALIBRATION_FIELDS.map(([col, key, potKey], i) => ({
      col,
      key,
      potKey,
      current: currentW[i],
      raw: raw[i],
      proposed: proposed[i],
      // potential weights keep the same shape, scaled to their own current sum
      proposed_potential: (pos[i] / posSum) * curPotentialSum,
    })),
  };
}

export const POSITION_SWEEP_VALUES = [0, 0.05, 0.1, 0.15];
export const WAR_CHECK_MIN_GAMES = 80;

/**
 * r(ratings Total, WAR) for MLB batters with >= minGames at the given weights,
 * re-evaluated at several positional points_per_run values so users can test the feature
 * on their own league. Every other setting stays as in `weights`.
 */
export function positionalWarSweep(batters, weights = null, { minGames = WAR_CHECK_MIN_GAMES, values = POSITION_SWEEP_VALUES } = {}) {
  const base = mergeBatterWeights(weights);
  const hasLev = (batters || []).some((b) => String(b?.Lev ?? "").trim() === "Major League");
  const pool = [];
  for (const b of batters || []) {
    if (hasLev && String(b.Lev ?? "").trim() !== "Major League") continue;
    const g = batterGamesPlayed(b);
    if (g == null || g < minGames) continue;
    const warCell = b["WAR (Batter)"] ?? b.WAR;
    if (!hasStatCell(warCell)) continue;
    pool.push({ b, war: parseStatValue(warCell) });
  }
  if (pool.length < CALIBRATION_MIN_SAMPLE) return { ok: false, n: pool.length, rows: [] };
  const wars = pool.map((p) => p.war);
  const rowFor = (ppr) => {
    const w = structuredClone(base);
    w.position = { ...(w.position || {}), points_per_run: ppr };
    const totals = pool.map((p) => calculateBatterScore(p.b, w, false).total);
    return { points_per_run: ppr, r: pearson(totals, wars) };
  };
  const rows = values.map(rowFor);
  const currentPpr = base.position?.points_per_run ?? 0;
  const current = values.includes(currentPpr) ? rows.find((r) => r.points_per_run === currentPpr) : rowFor(currentPpr);
  return { ok: true, n: pool.length, rows, current };
}

/** New batter weight tree with the calibrated overall + potential weights (rounded to 3 dp). */
export function applyBatterCalibration(weights, result) {
  const out = structuredClone(weights?.overall ? weights : defaultBatterWeights());
  if (!result?.ok) return out;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  out.overall = out.overall || {};
  out.potential = out.potential || {};
  for (const f of result.fields) {
    out.overall[f.key] = r3(f.proposed);
    out.potential[f.potKey] = r3(f.proposed_potential);
  }
  return out;
}
