/**
 * Multi-year discounted surplus value.
 *
 *   PV = Σ_t (WAR_t × $/WAR − Salary_t) / (1 + r)^t      t = 0 (this season) … years of control − 1
 *
 * Dollars are millions (same as parseSalary). All knobs live in DEFAULT_SURPLUS_CONFIG so pages
 * can override them (e.g. the discount rate) without touching the math.
 *
 * - Projected WAR: season WAR regressed toward a ratings prior (simple linear fit of WAR on
 *   Scores.total among MLB-rostered players of the same pool). Sample weight w = PA/(PA+300)
 *   for batters, IP/(IP+100) for pitchers;  proj = w·WAR + (1−w)·prior.
 * - Aging: +0.3 WAR/yr under 26, 0 at 26–29, −0.4/yr at 30–33, −0.6/yr at 34+ (applied to the
 *   age being reached that year). WAR_t is floored at 0 (a replacement player is not played).
 * - Salary: signed → SLR this year, then AAV (CV/TY) when present; pre-arb → SLR flat;
 *   arbitration → SLR × 1.4^t, capped at the player's market value (never above what he is worth,
 *   never below SLR); extension years (ECV/ETY) follow the main term.
 */
import {
  parseSalary,
  parseYearsLeft,
  parseNumber,
  getWar,
  getAge,
  hasExtension,
} from "./player_analytics.js";
import { isMajorLeague } from "./league.js";
import { ipToDecimal } from "./util.js";
import { dollarWarPool, ARB_SALARY_ESCALATOR } from "./dollar_war.js";

export const DEFAULT_SURPLUS_CONFIG = Object.freeze({
  rate: 0.08,
  arbEscalator: ARB_SALARY_ESCALATOR,
  priorPA: 300,
  priorIP: 100,
  maxYears: 10,
  batterPaPerGame: 4.0,
  minFitSampleBatter: 200, // PA
  minFitSamplePitcher: 40, // IP
  minFitN: 30,
});

/** Merge saved/partial settings over defaults; bad values fall back. */
export function mergeSurplusConfig(partial) {
  const cfg = { ...DEFAULT_SURPLUS_CONFIG };
  if (partial && typeof partial === "object") {
    for (const k of Object.keys(cfg)) {
      const v = Number(partial[k]);
      if (partial[k] != null && Number.isFinite(v)) cfg[k] = v;
    }
  }
  if (!(cfg.rate > -0.5 && cfg.rate < 1)) cfg.rate = DEFAULT_SURPLUS_CONFIG.rate;
  return cfg;
}

/** Year-over-year WAR change for a player who is `age` in the new year. */
export function agingDelta(age) {
  if (!(age > 0)) return 0;
  if (age < 26) return 0.3;
  if (age <= 29) return 0;
  if (age <= 33) return -0.4;
  return -0.6;
}

/** Plate appearances (or a proxy from games) / innings pitched for the sample-weight. */
export function sampleSize(player, type, cfg = DEFAULT_SURPLUS_CONFIG) {
  if (type === "pitcher") return Math.max(0, ipToDecimal(player.IP ?? 0));
  const pa = parseNumber(player.PA ?? 0);
  if (pa > 0) return pa;
  return Math.max(0, parseNumber(player["G (Batter)"] ?? player.G ?? 0)) * cfg.batterPaPerGame;
}

export function sampleWeight(player, type, cfg = DEFAULT_SURPLUS_CONFIG) {
  const n = sampleSize(player, type, cfg);
  const k = type === "pitcher" ? cfg.priorIP : cfg.priorPA;
  return n + k > 0 ? n / (n + k) : 0;
}

/** Ordinary least squares y = a + b·x. Returns null when too few points. */
export function linearFit(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (!(sxx > 0)) return { a: my, b: 0, n };
  const b = sxy / sxx;
  return { a: my - b * mx, b, n };
}

function typeOf(player, fallback) {
  if (fallback) return fallback;
  const pos = String(player?.POS || "").toUpperCase();
  return pos === "SP" || pos === "RP" || pos === "CL" ? "pitcher" : "batter";
}

/**
 * @param {object[]} pitchers
 * @param {object[]} batters
 * @param {object} [cfgIn]
 * @returns {Record<string, {a:number,b:number,n:number}|null>} keyed by pool (SP/RP/batter) plus "pitcher"
 */
export function fitWarPriors(pitchers, batters, cfgIn) {
  const cfg = mergeSurplusConfig(cfgIn);
  const data = { SP: [[], []], RP: [[], []], batter: [[], []], pitcher: [[], []] };
  function add(p, type) {
    if (isMajorLeague(p) === false) return;
    const total = Number(p?.Scores?.total);
    const war = getWar(p, type);
    if (!Number.isFinite(total) || !Number.isFinite(war)) return;
    const min = type === "pitcher" ? cfg.minFitSamplePitcher : cfg.minFitSampleBatter;
    if (sampleSize(p, type, cfg) < min) return;
    const pool = dollarWarPool(p, type);
    if (!pool || !data[pool]) return;
    data[pool][0].push(total);
    data[pool][1].push(war);
    if (type === "pitcher") {
      data.pitcher[0].push(total);
      data.pitcher[1].push(war);
    }
  }
  for (const p of pitchers || []) add(p, "pitcher");
  for (const b of batters || []) add(b, "batter");
  const out = {};
  for (const [k, [xs, ys]] of Object.entries(data)) {
    out[k] = xs.length >= cfg.minFitN ? linearFit(xs, ys) : null;
  }
  if (!out.SP) out.SP = out.pitcher;
  if (!out.RP) out.RP = out.pitcher;
  return out;
}

/** Contract term as { status, years, slrM, aavM, ext } for a real player. */
export function contractTerms(player) {
  const yl = parseYearsLeft(player?.YL ?? "");
  const slrM = parseSalary(player?.SLR ?? 0);
  let years = yl.years || 0;
  if (years <= 0 && slrM > 0) years = 1; // YL "-"/0 still pays SLR this season
  const cv = parseSalary(player?.CV ?? 0);
  const ty = parseNumber(player?.TY ?? 0);
  const aavM = cv > 0 && ty > 0 ? cv / ty : 0;
  let ext = null;
  if (hasExtension(player)) {
    const ety = Math.floor(parseNumber(player?.ETY ?? player?.EY ?? 0));
    const ecv = parseSalary(player?.ECV ?? player?.EV ?? 0);
    if (ety > 0 && ecv > 0) ext = { years: ety, aavM: ecv / ety };
  }
  return { status: yl.status, years, slrM, aavM, ext };
}

/**
 * @param {object[]} pitchers
 * @param {object[]} batters
 * @param {{ context: Function }} dwIndex from buildDollarWarIndex
 * @param {object} [cfgIn]
 */
export function buildSurplusModel(pitchers, batters, dwIndex, cfgIn) {
  const cfg = mergeSurplusConfig(cfgIn);
  const priors = fitWarPriors(pitchers, batters, cfg);

  function projectWar(player, type) {
    const war = getWar(player, type);
    const pool = dollarWarPool(player, type);
    const prior = pool ? priors[pool] : null;
    const total = Number(player?.Scores?.total);
    const w = sampleWeight(player, type, cfg);
    if (!prior || !Number.isFinite(total)) {
      return { projected: war, prior: null, weight: 1, war };
    }
    const priorWar = prior.a + prior.b * total;
    return { projected: w * war + (1 - w) * priorWar, prior: priorWar, weight: w, war };
  }

  /**
   * @param {object} player
   * @param {"batter"|"pitcher"} [typeIn]
   * @param {{ aav?: number, years?: number, rate?: number, perWar?: number }} [opts]
   *   aav/years evaluate a hypothetical signed deal (e.g. Contract-page suggestion) instead of the real one.
   */
  function value(player, typeIn, opts = {}) {
    const type = typeOf(player, typeIn);
    const rate = Number.isFinite(opts.rate) ? opts.rate : cfg.rate;
    const ctx = dwIndex?.context ? dwIndex.context(player, type) : { median: null };
    const perWar = Number.isFinite(opts.perWar) ? opts.perWar : ctx.median;
    const proj = projectWar(player, type);
    const terms = contractTerms(player);
    const age0 = getAge(player);
    const hypo = opts.aav > 0 && opts.years > 0;

    let status = terms.status;
    let years = terms.years;
    let aav = terms.aavM;
    let ext = terms.ext;
    if (hypo) {
      status = "signed";
      years = Math.round(opts.years);
      aav = opts.aav;
      ext = null;
    }
    const mainYears = Math.min(years, cfg.maxYears);
    const total = Math.min(cfg.maxYears, mainYears + (ext ? ext.years : 0));

    const result = {
      pv: null,
      rate,
      per_war: perWar ?? null,
      status,
      n_years: total,
      war_now: proj.war,
      war_projected: proj.projected,
      war_prior: proj.prior,
      sample_weight: proj.weight,
      years: [],
    };
    if (!(perWar > 0) || total <= 0) return result;

    let war = proj.projected;
    let pv = 0;
    for (let t = 0; t < total; t++) {
      const age = age0 > 0 ? age0 + t : 0;
      if (t > 0) war += agingDelta(age);
      const warT = Math.max(0, war);
      const market = warT * perWar;
      let salary;
      if (t >= mainYears) {
        salary = ext.aavM;
      } else if (hypo) {
        salary = aav;
      } else if (status === "arbitration") {
        salary = Math.min(terms.slrM * cfg.arbEscalator ** t, Math.max(terms.slrM, market));
      } else if (status === "signed" && t > 0 && aav > 0) {
        salary = aav;
      } else {
        salary = terms.slrM;
      }
      const net = market - salary;
      const disc = net / (1 + rate) ** t;
      pv += disc;
      result.years.push({ t, age, war: warT, market, salary, net, pv: disc });
    }
    result.pv = pv;
    return result;
  }

  return { config: cfg, priors, projectWar, value };
}

/** "+$12.3M" style label for a PV in millions. */
export function formatSurplus(pvM) {
  if (pvM == null || !Number.isFinite(pvM)) return "—";
  const sign = pvM < 0 ? "-" : "+";
  return `${sign}$${Math.abs(pvM).toFixed(1)}M`;
}
