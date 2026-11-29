/**
 * Neutral-park estimates for park-sensitive counting / raw rate stats.
 * Uses Team List home PF (ORG ↔ Abbr). Does not touch OPS+/wRC+/ERA+/FIP-/WAR.
 */
import { teamListByAbbr } from "./team_list.js";

/** Stat labels that may be divided by a park factor when the toggle is on. */
export const PARK_ADJUSTABLE_STATS = new Set([
  "AVG",
  "OBP",
  "SLG",
  "OPS",
  "ISO",
  "wOBA",
  "HR",
  "ERA",
  "WHIP",
  "FIP",
  "HR/9",
]);

/**
 * Which park factor drives a stat.
 * hr: PF HR · avg: PF AVG · blend: HR/PF blend (SLG, OPS, wOBA) · overall: PF · iso: adjSLG − adjAVG
 * @param {string} label
 * @returns {"hr"|"avg"|"blend"|"overall"|"iso"|null}
 */
export function pfKeyForStat(label) {
  if (label === "HR" || label === "HR/9") return "hr";
  if (label === "AVG" || label === "OBP") return "avg";
  if (label === "SLG" || label === "OPS" || label === "wOBA") return "blend";
  if (label === "ISO") return "iso";
  if (["ERA", "WHIP", "FIP"].includes(label)) return "overall";
  return null;
}

export function isParkAdjustableStat(label) {
  return PARK_ADJUSTABLE_STATS.has(label);
}

/**
 * Season stats include only ~half home games, so a park factor applies at half weight:
 * effective = 0.5 * pf + 0.5 (road games are neutral on average).
 */
export const PARK_HOME_WEIGHT = 0.5;
export function halfWeightPf(pf) {
  return PARK_HOME_WEIGHT * pf + (1 - PARK_HOME_WEIGHT);
}

function validPf(n) {
  const x = Number(n);
  return Number.isFinite(x) && x > 0 ? x : null;
}

/**
 * @returns {{ pf: number, pfHr: number, pfAvg: number, hasTeam: boolean }}
 */
export function parkFactorsForPlayer(player, teamList) {
  const map = teamListByAbbr(teamList);
  const org = String(player?.ORG || player?.team || "").toUpperCase();
  const team = org ? map.get(org) : null;
  const pf = validPf(team?.pf?.["PF"]) ?? 1;
  const pfHr = validPf(team?.pf?.["PF HR"]) ?? pf;
  const pfAvg = validPf(team?.pf?.["PF AVG"]) ?? pf;
  return { pf, pfHr, pfAvg, hasTeam: !!team };
}

function adjustWithPf(rawNumber, pf) {
  if (!(pf > 0)) return rawNumber;
  return rawNumber / halfWeightPf(pf);
}

/**
 * Neutral-park estimate: raw / (0.5*pf + 0.5) (hitter-friendly parks dial counting/rates down).
 * AVG/OBP use PF AVG; SLG/OPS/wOBA use the mean of PF HR and PF; HR and HR/9 use PF HR;
 * ERA/WHIP/FIP use PF. ISO = adjSLG − adjAVG when `ctx` carries raw SLG and AVG.
 * @param {string} label
 * @param {number} rawNumber
 * @param {{ pf: number, pfHr: number, pfAvg: number }} factors
 * @param {{ slg?: number|null, avg?: number|null }} [ctx] raw SLG/AVG for ISO
 */
export function adjustStatValue(label, rawNumber, factors, ctx = null) {
  const key = pfKeyForStat(label);
  if (!key || !Number.isFinite(rawNumber)) return rawNumber;
  switch (key) {
    case "hr":
      return adjustWithPf(rawNumber, factors.pfHr);
    case "avg":
      return adjustWithPf(rawNumber, factors.pfAvg);
    case "blend":
      return adjustWithPf(rawNumber, (factors.pfHr + factors.pf) / 2);
    case "iso": {
      if (Number.isFinite(ctx?.slg) && Number.isFinite(ctx?.avg)) {
        return (
          adjustStatValue("SLG", ctx.slg, factors) - adjustStatValue("AVG", ctx.avg, factors)
        );
      }
      return adjustWithPf(rawNumber, (factors.pfHr + factors.pf) / 2);
    }
    default:
      return adjustWithPf(rawNumber, factors.pf);
  }
}

function isoContext(label, player) {
  if (label !== "ISO") return null;
  return { slg: parseStatNumber(player?.SLG), avg: parseStatNumber(player?.AVG) };
}

function parseStatNumber(rawDisplay) {
  if (rawDisplay == null) return null;
  const s = String(rawDisplay).trim();
  if (!s || s === "-" || s === "—") return null;
  const n = parseFloat(s.replace(/%/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * Format an adjusted number to resemble the raw cell style.
 * @param {string} label
 * @param {number} adjustedNumber
 * @param {string|number|null|undefined} rawDisplay
 */
export function formatAdjustedStat(label, adjustedNumber, rawDisplay) {
  if (!Number.isFinite(adjustedNumber)) {
    const s = String(rawDisplay ?? "").trim();
    return s || "—";
  }
  if (label === "HR") return String(Math.round(adjustedNumber));
  if (["AVG", "OBP", "SLG", "OPS", "ISO", "wOBA"].includes(label)) {
    const fixed = adjustedNumber.toFixed(3);
    const raw = String(rawDisplay ?? "").trim();
    if (raw.startsWith(".")) return fixed.replace(/^0/, "");
    return fixed;
  }
  return adjustedNumber.toFixed(2);
}

/**
 * @returns {string} Display string (raw or park-adjusted).
 */
export function parkAdjustedDisplay(label, rawDisplay, player, teamList, enabled) {
  const raw = rawDisplay == null ? "" : String(rawDisplay).trim();
  if (!raw || raw === "-" || raw === "—") return "—";
  if (!enabled || !isParkAdjustableStat(label)) return raw;
  const n = parseStatNumber(raw);
  if (n == null) return raw;
  const factors = parkFactorsForPlayer(player, teamList);
  const adj = adjustStatValue(label, n, factors, isoContext(label, player));
  return formatAdjustedStat(label, adj, raw);
}

/**
 * Numeric value for ranking / best highlighting (raw or park-adjusted).
 * @returns {number|null}
 */
export function parkAdjustedNumber(label, rawDisplay, player, teamList, enabled) {
  const n = parseStatNumber(rawDisplay);
  if (n == null) return null;
  if (!enabled || !isParkAdjustableStat(label)) return n;
  return adjustStatValue(label, n, parkFactorsForPlayer(player, teamList), isoContext(label, player));
}

/** True when Team List has at least one row (toggle can be enabled). */
export function hasTeamListParks(teamList) {
  return Array.isArray(teamList) && teamList.length > 0;
}

/** Soft clamp so extreme parks don't dominate trade value (only used when opted in). */
const TRADE_MULT_MIN = 0.8;
const TRADE_MULT_MAX = 1.25;

/**
 * Scores.total is built from park-independent ratings, and WAR / wRC+ / ERA+ are already
 * park-adjusted by OOTP, so scaling a ratings total by park double-counts nothing real.
 * Default OFF: multiplier is 1.0. Set to true only to restore the legacy scaling.
 */
export const PARK_TRADE_TOTAL_SCALING = false;

/**
 * Multiplier for Trade Total when Neutral park is on. 1.0 (no-op) unless
 * PARK_TRADE_TOTAL_SCALING is enabled; API kept for pages/trade.js callers.
 * Legacy mode — batters: 1 / √(PF_AVG × PF_HR); pitchers: overall PF.
 * @param {object} player
 * @param {"batter"|"pitcher"} playerType
 * @param {object[]} teamList
 */
export function parkTradeTotalMultiplier(player, playerType, teamList) {
  if (!PARK_TRADE_TOTAL_SCALING) return 1;
  const f = parkFactorsForPlayer(player, teamList);
  let mult = 1;
  if (playerType === "pitcher") {
    mult = f.pf > 0 ? f.pf : 1;
  } else {
    const blend = Math.sqrt(Math.max(f.pfAvg, 1e-6) * Math.max(f.pfHr, 1e-6));
    mult = blend > 0 ? 1 / blend : 1;
  }
  return Math.min(TRADE_MULT_MAX, Math.max(TRADE_MULT_MIN, mult));
}

/**
 * Trade-facing Total (Scores.total × park multiplier; multiplier is 1.0 by default).
 * @param {number} rawTotal
 * @param {object} player
 * @param {"batter"|"pitcher"} playerType
 * @param {object[]} teamList
 * @param {boolean} enabled
 */
export function parkAdjustedTradeTotal(rawTotal, player, playerType, teamList, enabled) {
  const n = Number(rawTotal);
  const base = Number.isFinite(n) ? n : 0;
  if (!enabled) return base;
  return base * parkTradeTotalMultiplier(player, playerType, teamList);
}
