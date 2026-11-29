import { round2 } from "./util.js";
import { shouldHideNonMajor } from "./league.js";
import { teamPitcherStatScore, teamBatterStatSplit } from "./team_stats.js";
import { parseSalary, getWar, parseNumber } from "./player_analytics.js";
import { ipToDecimal } from "./parse.js";
import { pitcherRole } from "./percentiles.js";

/**
 * Slot model: a club is scored on the players who actually play, not on roster size.
 * Top `batters` hitters (by PA in stats mode, by Scores.total in ratings mode),
 * `sp` starters and `rp` relievers (by IP in stats mode, by Scores.total in ratings mode).
 * Each component = weighted average × number of filled slots.
 */
export const TEAM_SLOTS = { batters: 9, sp: 5, rp: 7 };
export const PA_PER_GAME = 3.7;

function hasCell(v) {
  const t = String(v ?? "").trim();
  return t !== "" && t !== "-" && t !== "—";
}

/** PA, else G × 3.7, else 0. */
export function batterPlayingTime(b) {
  if (hasCell(b.PA)) return parseNumber(b.PA);
  const g = b["G (Batter)"] ?? b.G;
  return hasCell(g) ? parseNumber(g) * PA_PER_GAME : 0;
}

function weightedSlotSum(items, slots, weightOf, valuesOf, keys) {
  const top = items.slice(0, slots);
  const out = Object.fromEntries(keys.map((k) => [k, 0]));
  if (!top.length) return out;
  let wSum = 0;
  const acc = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const it of top) {
    const w = weightOf(it);
    const vals = valuesOf(it);
    wSum += w;
    for (const k of keys) acc[k] += w * (vals[k] ?? 0);
  }
  if (!(wSum > 0)) return out;
  for (const k of keys) out[k] = (acc[k] / wSum) * top.length;
  return out;
}

/** Real franchise abbr only — skip blank / dash ORG (FA, undrafted, missing). */
function orgKey(player) {
  const raw = String(player?.ORG ?? "").trim();
  if (!raw || raw === "-" || raw === "—" || raw === "N/A" || /^unknown$/i.test(raw)) {
    return null;
  }
  return raw;
}

/**
 * Aggregate team scores by ORG.
 * @param {object[]} pitchers
 * @param {object[]} batters
 * @param {{ majorsOnly?: boolean, useStats?: boolean }} [opts]
 */
export function aggregateTeams(pitchers, batters, opts = {}) {
  const majorsOnly = opts.majorsOnly !== false;
  const useStats = !!opts.useStats;
  const slots = { ...TEAM_SLOTS, ...(opts.slots || {}) };

  const teamAges = {};
  const teamPayroll = {}; // { salaryM, war }
  const teamPit = {}; // { SP: [], RP: [] }
  const teamBat = {};

  function ensure(team) {
    if (!(team in teamAges)) {
      teamAges[team] = [];
      teamPayroll[team] = { salaryM: 0, war: 0 };
      teamPit[team] = { SP: [], RP: [] };
      teamBat[team] = [];
    }
  }

  function pushAge(team, age) {
    if (!age) return;
    const n = parseFloat(age);
    if (!Number.isNaN(n)) teamAges[team].push(n);
  }

  function pushPayroll(team, player, playerType) {
    teamPayroll[team].salaryM += parseSalary(player.SLR ?? 0);
    teamPayroll[team].war += getWar(player, playerType);
  }

  for (const p of pitchers) {
    if (shouldHideNonMajor(p, majorsOnly)) continue;
    const team = orgKey(p);
    if (!team) continue;
    ensure(team);
    pushAge(team, p.Age);
    pushPayroll(team, p, "pitcher");
    // POS "P" (unspecified) is bucketed by innings per appearance, never dropped.
    teamPit[team][pitcherRole(p)].push(p);
  }

  for (const b of batters) {
    if (shouldHideNonMajor(b, majorsOnly)) continue;
    const team = orgKey(b);
    if (!team) continue;
    ensure(team);
    pushAge(team, b.Age);
    pushPayroll(team, b, "batter");
    teamBat[team].push(b);
  }

  const total = (p) => p.Scores?.total ?? 0;
  const byTotal = (a, b) => total(b) - total(a);
  const teamScores = {};
  for (const team of Object.keys(teamAges)) {
    const sc = useStats
      ? { SP_stats: 0, RP_stats: 0, Batters_Offense: 0, Batters_Defense: 0 }
      : {
          SP_curr: 0, RP_curr: 0, SP_pot: 0, RP_pot: 0,
          Batters_Offense_Curr: 0, Batters_Offense_Pot: 0, Team_Defense: 0,
        };
    const sp = teamPit[team].SP;
    const rp = teamPit[team].RP;
    if (useStats) {
      const ipOf = (p) => ipToDecimal(p.IP);
      const sortIp = (a, b) => ipOf(b) - ipOf(a) || byTotal(a, b);
      const pitchScore = (p) => ({ v: teamPitcherStatScore(p) });
      sc.SP_stats = weightedSlotSum(sp.sort(sortIp), slots.sp, ipOf, pitchScore, ["v"]).v;
      sc.RP_stats = weightedSlotSum(rp.sort(sortIp), slots.rp, ipOf, pitchScore, ["v"]).v;
      const paOf = (b) => batterPlayingTime(b);
      const lineup = teamBat[team].sort((a, b) => paOf(b) - paOf(a) || byTotal(a, b));
      const split = weightedSlotSum(lineup, slots.batters, paOf, teamBatterStatSplit, ["offense", "defense"]);
      sc.Batters_Offense = split.offense;
      sc.Batters_Defense = split.defense;
    } else {
      const one = () => 1;
      const pitchVals = (p) => ({
        curr: p.Scores?.curr_total ?? 0,
        pot: (p.Scores?.core_potential ?? 0) + (p.Scores?.pitches_potential ?? 0) + (p.Scores?.pot_penalties ?? 0),
      });
      const spv = weightedSlotSum(sp.sort(byTotal), slots.sp, one, pitchVals, ["curr", "pot"]);
      const rpv = weightedSlotSum(rp.sort(byTotal), slots.rp, one, pitchVals, ["curr", "pot"]);
      sc.SP_curr = spv.curr;
      sc.SP_pot = spv.pot;
      sc.RP_curr = rpv.curr;
      sc.RP_pot = rpv.pot;
      const batVals = (b) => ({
        off: b.Scores?.offense ?? 0,
        pot: b.Scores?.offense_potential ?? 0,
        def: b.Scores?.defense ?? 0,
      });
      const bv = weightedSlotSum(teamBat[team].sort(byTotal), slots.batters, one, batVals, ["off", "pot", "def"]);
      sc.Batters_Offense_Curr = bv.off;
      sc.Batters_Offense_Pot = bv.pot;
      sc.Team_Defense = bv.def;
    }
    teamScores[team] = sc;
  }

  function dollarPerWar(team) {
    const pay = teamPayroll[team] || { salaryM: 0, war: 0 };
    if (!(pay.war > 0)) return null;
    return round2(pay.salaryM / pay.war);
  }

  const rows = [];
  for (const [team, scores] of Object.entries(teamScores)) {
    const ages = teamAges[team] || [];
    const avgAge = ages.length ? round2(ages.reduce((a, b) => a + b, 0) / ages.length) : "N/A";
    const dpw = dollarPerWar(team);
    const pay = teamPayroll[team] || { salaryM: 0, war: 0 };

    if (useStats) {
      const spStats = round2(scores.SP_stats);
      const rpStats = round2(scores.RP_stats);
      const pitching = round2(spStats + rpStats);
      const batOff = round2(scores.Batters_Offense);
      const batDef = round2(scores.Batters_Defense);
      rows.push({
        team,
        avg_age: avgAge,
        dollar_per_war: dpw,
        salary_m: round2(pay.salaryM),
        war: round2(pay.war),
        use_stats: true,
        sp_stats: spStats,
        rp_stats: rpStats,
        pitching_stats: pitching,
        bat_off_stats: batOff,
        bat_def_stats: batDef,
        total: round2(pitching + batOff + batDef),
      });
    } else {
      const spCurr = round2(scores.SP_curr);
      const rpCurr = round2(scores.RP_curr);
      const pitchingCurr = round2(spCurr + rpCurr);
      const spPot = round2(scores.SP_pot);
      const rpPot = round2(scores.RP_pot);
      const pitchingPot = round2(spPot + rpPot);
      const batOff = round2(scores.Batters_Offense_Curr);
      const batPot = round2(scores.Batters_Offense_Pot);
      const teamDef = round2(scores.Team_Defense);
      rows.push({
        team,
        avg_age: avgAge,
        dollar_per_war: dpw,
        salary_m: round2(pay.salaryM),
        war: round2(pay.war),
        use_stats: false,
        sp_curr: spCurr,
        rp_curr: rpCurr,
        pitching_curr: pitchingCurr,
        sp_pot: spPot,
        rp_pot: rpPot,
        pitching_pot: pitchingPot,
        bat_off_curr: batOff,
        bat_off_pot: batPot,
        team_def: teamDef,
        total: round2(pitchingCurr + batOff + teamDef),
      });
    }
  }

  rows.sort((a, b) => {
    const at = typeof a.total === "number" ? a.total : 0;
    const bt = typeof b.total === "number" ? b.total : 0;
    return bt - at;
  });
  return rows;
}
