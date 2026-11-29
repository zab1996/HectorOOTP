import { round2 } from "./util.js";
import { isMajorLeague } from "./league.js";
import { getWar } from "./player_analytics.js";

/** Draft pick base value is expressed on the normalised scale (best player = 100). */
export const DRAFT_PICK_BASE_NORMALISED = 65;
/** Exponent for the replacement-level value curve: max(0, norm - repl) ^ 1.35. */
export const REPLACEMENT_EXPONENT = 1.35;

export function calculateMaxPlayerScores(pitchers, batters) {
  let maxPitcher = 0.0;
  let maxBatter = 0.0;
  for (const pitcher of pitchers) {
    const total = pitcher.Scores?.total ?? 0;
    if (total > maxPitcher) maxPitcher = total;
  }
  for (const batter of batters) {
    const total = batter.Scores?.total ?? 0;
    if (total > maxBatter) maxBatter = total;
  }
  const maxPlayer = Math.max(maxPitcher, maxBatter);
  // Players are normalised to 100 (best of their type); picks must live on the same scale.
  const base = DRAFT_PICK_BASE_NORMALISED;
  return {
    max_pitcher_score: maxPitcher,
    max_batter_score: maxBatter,
    draft_pick_base_value: base,
  };
}

export function getPickExponentialMultiplier(pickNumber, numTeams) {
  if (pickNumber === 1 || numTeams === 1) return 1.0;
  const targetFinal = 0.03;
  const decayRate = -Math.log(targetFinal) / (numTeams - 1);
  return Math.exp(-decayRate * (pickNumber - 1));
}

export function getRoundGroupMultiplier(roundNum, numRounds) {
  if (roundNum < 1 || roundNum > numRounds) return 0.0001;
  if (roundNum === 1) return 1.0;
  if (roundNum === 2) return 0.12;
  if (roundNum <= 5) {
    const prev = roundNum === 3 ? 0.12 : getRoundGroupMultiplier(roundNum - 1, numRounds);
    return prev * 0.5;
  }
  if (roundNum <= 10) return getRoundGroupMultiplier(roundNum - 1, numRounds) * 0.7;
  return getRoundGroupMultiplier(roundNum - 1, numRounds) * 0.8;
}

export function getPositionImportanceFactor(roundNum, numRounds) {
  if (roundNum <= 5) return 1.0;
  if (roundNum <= 10) return 1.0 - (roundNum - 5) * 0.1; // 0.9 … 0.5
  // Late ramp continues from 0.5 at round 10 down to 0.1 at the final round.
  const roundsAfter10 = Math.min(roundNum - 10, numRounds - 10);
  const totalLate = Math.max(1, numRounds - 10);
  return Math.max(0.1, 0.5 - roundsAfter10 * (0.4 / totalLate));
}

export function calculateDraftPickValue(
  roundNum,
  positionInStandings,
  numTeams,
  numRounds,
  draftPickBaseValue,
) {
  if (roundNum < 1 || roundNum > numRounds) {
    return {
      round: roundNum,
      pick_number: 0,
      position_in_standings: positionInStandings,
      value: 0.0,
      display: `Invalid round ${roundNum}`,
    };
  }
  if (positionInStandings < 1 || positionInStandings > numTeams) {
    return {
      round: roundNum,
      pick_number: 0,
      position_in_standings: positionInStandings,
      value: 0.0,
      display: `Invalid position ${positionInStandings}`,
    };
  }
  const pickNumber = numTeams + 1 - positionInStandings;
  const pickMultiplier = getPickExponentialMultiplier(pickNumber, numTeams);
  const roundMultiplier = getRoundGroupMultiplier(roundNum, numRounds);
  const positionImportance = getPositionImportanceFactor(roundNum, numRounds);
  let adjusted;
  if (roundNum > 5) {
    const mid1 = Math.floor(numTeams / 2);
    const mid2 = Math.floor(numTeams / 2) + 1;
    const avgPick =
      (getPickExponentialMultiplier(mid1, numTeams) +
        getPickExponentialMultiplier(mid2, numTeams)) /
      2;
    adjusted = pickMultiplier * positionImportance + avgPick * (1 - positionImportance);
  } else {
    adjusted = pickMultiplier;
  }
  let pickValue = draftPickBaseValue * adjusted * roundMultiplier;
  const baseMin = draftPickBaseValue * 0.001;
  const roundMinFactor = Math.max(0.4, 1.0 - (roundNum - 1) * 0.02);
  pickValue = Math.max(pickValue, baseMin * roundMinFactor);
  return {
    round: roundNum,
    pick_number: pickNumber,
    position_in_standings: positionInStandings,
    value: round2(pickValue),
    display: `Round ${roundNum}, Pick #${pickNumber}`,
  };
}

function percentileOf(sorted, p) {
  if (!sorted.length) return null;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Replacement level per type = 25th percentile of the normalised total score among
 * MLB-rostered players of that type (falls back to everyone when Lev is missing).
 * @returns {{ pitcher: number, batter: number, pick: number }}
 */
export function calculateReplacementLevels(pitchers, batters, maxPitcherScore, maxBatterScore, pct = 25) {
  function level(list, max) {
    if (!(max > 0)) return 0;
    let pool = list.filter((p) => isMajorLeague(p) === true);
    if (pool.length < 10) pool = list.filter((p) => isMajorLeague(p) !== false);
    const vals = pool
      .map((p) => ((p.Scores?.total ?? 0) * 100) / max)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    return percentileOf(vals, pct) ?? 0;
  }
  const pitcher = level(pitchers || [], maxPitcherScore);
  const batter = level(batters || [], maxBatterScore);
  return { pitcher, batter, pick: (pitcher + batter) / 2 };
}

/** Value above replacement on a convex curve: stars count for more than depth. */
export function aboveReplacementValue(norm, repl, exponent = REPLACEMENT_EXPONENT) {
  return Math.max(0, norm - repl) ** exponent;
}

/**
 * Normalised points per WAR for each player type = 100 / best WAR of that type, so a WAR
 * figure can be added to a normalised score (the same scale players are totalled on).
 */
export function warPointsPerWar(pitchers, batters) {
  function best(list, type) {
    let m = 0;
    for (const p of list || []) {
      const w = getWar(p, type);
      if (Number.isFinite(w) && w > m) m = w;
    }
    return m;
  }
  const mp = best(pitchers, "pitcher");
  const mb = best(batters, "batter");
  return { pitcher: mp > 0 ? 100 / mp : 0, batter: mb > 0 ? 100 / mb : 0 };
}

/**
 * @param {object[]} players
 * @param {object[]} picks
 * @param {number} maxPitcherScore
 * @param {number} maxBatterScore
 * @param {{ replacement?: {pitcher:number,batter:number,pick:number}|null, useReplacement?: boolean, exponent?: number }} [opts]
 *   `team_total_raw` is the linear sum; `team_total_adj` the replacement-adjusted sum.
 *   `team_total` follows `useReplacement` (default: adjusted when replacement levels are given).
 */
export function calculateTeamTotals(players, picks, maxPitcherScore, maxBatterScore, opts = {}) {
  const pitcherNorm = maxPitcherScore > 0 ? 100.0 / maxPitcherScore : 1.0;
  const batterNorm = maxBatterScore > 0 ? 100.0 / maxBatterScore : 1.0;
  const repl = opts.replacement || null;
  const exponent = opts.exponent ?? REPLACEMENT_EXPONENT;
  const useRepl = !!repl && opts.useReplacement !== false;
  let pitchersCurrent = 0;
  let pitchersPotential = 0;
  let pitchersTotal = 0;
  let battersCurrent = 0;
  let battersPotential = 0;
  let battersDefense = 0;
  let battersTotal = 0;
  let draftPicksValue = 0;
  let adjPlayers = 0;
  let adjPicks = 0;

  for (const player of players) {
    const scores = player.Scores || {};
    if (player._type === "pitcher") {
      pitchersCurrent += (scores.curr_total ?? 0) * pitcherNorm;
      const pot = (scores.core_potential ?? 0) + (scores.pitches_potential ?? 0) + (scores.pot_penalties ?? 0);
      pitchersPotential += pot * pitcherNorm;
      const norm = (scores.total ?? 0) * pitcherNorm;
      pitchersTotal += norm;
      if (repl) adjPlayers += aboveReplacementValue(norm, repl.pitcher, exponent);
    } else {
      battersCurrent += (scores.offense ?? 0) * batterNorm;
      battersPotential += (scores.offense_potential ?? 0) * batterNorm;
      battersDefense += (scores.defense ?? 0) * batterNorm;
      const norm = (scores.total ?? 0) * batterNorm;
      battersTotal += norm;
      if (repl) adjPlayers += aboveReplacementValue(norm, repl.batter, exponent);
    }
  }
  if (picks) {
    for (const pick of picks) {
      const v = pick.value ?? 0;
      draftPicksValue += v;
      // A pick (65 pts at best) sits below MLB replacement, so the player curve would zero it out.
      // Instead keep picks a fixed fraction of a 100-pt player on the adjusted scale.
      if (repl) adjPicks += v * (aboveReplacementValue(100, repl.pick, exponent) / 100);
    }
  }
  const totalRaw = pitchersTotal + battersTotal + draftPicksValue;
  const totalAdj = repl ? adjPlayers + adjPicks : null;
  return {
    pitchers_current: round2(pitchersCurrent),
    pitchers_potential: round2(pitchersPotential),
    pitchers_total: round2(pitchersTotal),
    batters_current: round2(battersCurrent),
    batters_potential: round2(battersPotential),
    batters_defense: round2(battersDefense),
    batters_total: round2(battersTotal),
    draft_picks_value: round2(draftPicksValue),
    team_current: round2(pitchersCurrent + battersCurrent),
    team_potential: round2(pitchersPotential + battersPotential),
    team_total_raw: round2(totalRaw),
    team_total_adj: totalAdj == null ? null : round2(totalAdj),
    use_replacement: useRepl,
    team_total: round2(useRepl ? totalAdj : totalRaw),
  };
}

export function findPlayerByName(name, pitchers, batters) {
  const nameLower = name.trim().toLowerCase();
  if (!nameLower) return null;
  for (const p of pitchers) {
    if (String(p.Name || "").toLowerCase().includes(nameLower)) return { type: "pitcher", player: p };
  }
  for (const b of batters) {
    if (String(b.Name || "").toLowerCase().includes(nameLower)) return { type: "batter", player: b };
  }
  return null;
}

export function getMatchingPlayers(prefix, pitchers, batters, limit = 10) {
  const prefixLower = prefix.trim().toLowerCase();
  if (!prefixLower) return [];
  const matches = [];
  for (const p of pitchers) {
    const name = p.Name || "";
    if (name.toLowerCase().includes(prefixLower)) {
      matches.push({
        type: "pitcher",
        id: p.ID || "",
        name,
        display: `${name} (${p.ORG || ""}, ${p.POS || ""})`,
      });
    }
  }
  for (const b of batters) {
    const name = b.Name || "";
    if (name.toLowerCase().includes(prefixLower)) {
      matches.push({
        type: "batter",
        id: b.ID || "",
        name,
        display: `${name} (${b.ORG || ""}, ${b.POS || ""})`,
      });
    }
  }
  matches.sort((a, b) => a.display.toLowerCase().localeCompare(b.display.toLowerCase()));
  return matches.slice(0, limit);
}

export function compareTrade(totalsA, totalsB) {
  function winner(a, b) {
    if (a > b) return "A";
    if (b > a) return "B";
    return "Tie";
  }
  const statsA = totalsA.stats_total ?? totalsA.team_total;
  const statsB = totalsB.stats_total ?? totalsB.team_total;
  return {
    current_diff: round2(totalsA.team_current - totalsB.team_current),
    potential_diff: round2(totalsA.team_potential - totalsB.team_potential),
    picks_diff: round2(totalsA.draft_picks_value - totalsB.draft_picks_value),
    stats_diff: round2(statsA - statsB),
    war_diff: round2((totalsA.war_sum ?? 0) - (totalsB.war_sum ?? 0)),
    contract_diff: round2((totalsA.contract_delta ?? 0) - (totalsB.contract_delta ?? 0)),
    surplus_diff: round2((totalsA.surplus_pv ?? 0) - (totalsB.surplus_pv ?? 0)),
    total_diff: round2(totalsA.team_total - totalsB.team_total),
    current_winner: winner(totalsA.team_current, totalsB.team_current),
    potential_winner: winner(totalsA.team_potential, totalsB.team_potential),
    picks_winner: winner(totalsA.draft_picks_value, totalsB.draft_picks_value),
    stats_winner: winner(statsA, statsB),
    war_winner: winner(totalsA.war_sum ?? 0, totalsB.war_sum ?? 0),
    contract_winner: winner(totalsA.contract_delta ?? 0, totalsB.contract_delta ?? 0),
    surplus_winner: winner(totalsA.surplus_pv ?? 0, totalsB.surplus_pv ?? 0),
    overall_winner: winner(totalsA.team_total, totalsB.team_total),
  };
}
