/**
 * League Analysis — JS port of Portal league_analytics.py.
 * Park/standings/DIV/YoY from Team List; batting/pitching WAR from Player List (majors by ORG).
 */
import { parseNumber, getWar } from "./player_analytics.js";
import { isMajorLeague } from "./league.js";
import { TEAM_SLOTS, batterPlayingTime } from "./teams.js";
import { ipToDecimal } from "./parse.js";
import { pitcherRole } from "./percentiles.js";

/** Prior games added when regressing W% toward .500 (W+0.5k)/(G+k). */
export const WIN_PCT_REGRESSION_K = 70;

export function regressedWinPct(w, l, k = WIN_PCT_REGRESSION_K) {
  const g = w + l;
  return (w + 0.5 * k) / (g + k);
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const v = arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1);
  return Math.sqrt(v);
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Approx 90th percentile (Portal statistics.quantiles n=10 last cut). */
function p90(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1);
  return s[Math.max(0, idx)];
}

function pfVal(team, key) {
  const n = team?.pf?.[key];
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function winPct(team) {
  return parseNumber(team.win_pct ?? 0);
}

/**
 * Attach majors WAR (batter / pitcher) to each Team List row by Abbr ↔ ORG.
 * Slot model: top 9 batters by PA (G×3.7 fallback), top 5 SP + 7 RP by IP, so roster size
 * doesn't inflate totals. Full-roster sums are kept as batting_war_all / pitching_war_all.
 * Only explicit majors (Lev === Major League) count; POS "P" is bucketed by IP/G.
 */
export function enrichTeamsWithRosterWar(teamList, pitchers, batters, opts = {}) {
  const slots = { ...TEAM_SLOTS, ...(opts.slots || {}) };
  const bat = new Map();
  const pit = new Map();
  const push = (map, org, item) => {
    if (!map.has(org)) map.set(org, []);
    map.get(org).push(item);
  };

  for (const b of batters || []) {
    if (isMajorLeague(b) !== true) continue;
    const org = String(b.ORG || "").trim().toUpperCase();
    if (!org) continue;
    push(bat, org, { war: getWar(b, "batter"), pa: batterPlayingTime(b) });
  }
  for (const p of pitchers || []) {
    if (isMajorLeague(p) !== true) continue;
    const org = String(p.ORG || "").trim().toUpperCase();
    if (!org) continue;
    push(pit, org, { war: getWar(p, "pitcher"), ip: ipToDecimal(p.IP), role: pitcherRole(p) });
  }

  const sum = (arr) => arr.reduce((a, x) => a + x.war, 0);
  const top = (arr, n, key) => [...arr].sort((a, b) => b[key] - a[key] || b.war - a.war).slice(0, n);
  const r1 = (x) => Math.round(x * 10) / 10;

  return (teamList || []).map((t) => {
    const key = String(t.abbr || "").trim().toUpperCase();
    const bs = bat.get(key) || [];
    const ps = pit.get(key) || [];
    const sp = ps.filter((x) => x.role === "SP");
    const rp = ps.filter((x) => x.role === "RP");
    const batting_war = r1(sum(top(bs, slots.batters, "pa")));
    const pitching_war = r1(sum(top(sp, slots.sp, "ip")) + sum(top(rp, slots.rp, "ip")));
    return {
      ...t,
      batting_war,
      pitching_war,
      total_war: r1(batting_war + pitching_war),
      batting_war_all: r1(sum(bs)),
      pitching_war_all: r1(sum(ps)),
    };
  });
}

export function calculateLeagueEnvironment(teams) {
  if (!teams?.length) return {};
  const result = {
    total_teams: teams.length,
    park_factors: {},
    batting_war: {},
    pitching_war: {},
  };

  const pfColumns = ["PF", "PF AVG", "PF HR", "PF D", "PF T"];
  const pfData = Object.fromEntries(pfColumns.map((c) => [c, []]));
  for (const team of teams) {
    for (const col of pfColumns) {
      const val = pfVal(team, col);
      if (val != null && val > 0) pfData[col].push(val);
    }
  }
  for (const [col, values] of Object.entries(pfData)) {
    if (!values.length) continue;
    result.park_factors[`${col}_mean`] = Math.round(mean(values) * 1000) / 1000;
    result.park_factors[`${col}_median`] = Math.round(median(values) * 1000) / 1000;
    if (values.length > 1) {
      result.park_factors[`${col}_std`] = Math.round(stdev(values) * 1000) / 1000;
    }
    result.park_factors[`${col}_min`] = Math.round(Math.min(...values) * 1000) / 1000;
    result.park_factors[`${col}_max`] = Math.round(Math.max(...values) * 1000) / 1000;
  }

  // Keep zero / negative team WAR; only drop teams with no WAR data at all.
  const battingWars = teams.map((t) => t.batting_war).filter((w) => Number.isFinite(w));
  const pitchingWars = teams.map((t) => t.pitching_war).filter((w) => Number.isFinite(w));
  if (battingWars.length) {
    result.batting_war = {
      mean: Math.round(mean(battingWars) * 10) / 10,
      median: Math.round(median(battingWars) * 10) / 10,
      std: battingWars.length > 1 ? Math.round(stdev(battingWars) * 10) / 10 : 0,
      min: Math.round(Math.min(...battingWars) * 10) / 10,
      max: Math.round(Math.max(...battingWars) * 10) / 10,
    };
  }
  if (pitchingWars.length) {
    result.pitching_war = {
      mean: Math.round(mean(pitchingWars) * 10) / 10,
      median: Math.round(median(pitchingWars) * 10) / 10,
      std: pitchingWars.length > 1 ? Math.round(stdev(pitchingWars) * 10) / 10 : 0,
      min: Math.round(Math.min(...pitchingWars) * 10) / 10,
      max: Math.round(Math.max(...pitchingWars) * 10) / 10,
    };
  }

  const avgPf = result.park_factors.PF_mean ?? 1.0;
  if (avgPf > 1.05) result.environment_type = "hitter_friendly";
  else if (avgPf < 0.95) result.environment_type = "pitcher_friendly";
  else result.environment_type = "neutral";

  return result;
}

export function calculateParityIndex(teams) {
  if (!teams?.length) return {};
  const result = { teams_near_500: {}, division_balance: {} };

  const winPcts = teams.map(winPct).filter((p) => p > 0);
  result.win_pct_std =
    winPcts.length > 1 ? Math.round(stdev(winPcts) * 1000) / 1000 : 0;

  result.teams_near_500 = {
    within_5_games: winPcts.filter((p) => Math.abs(p - 0.5) <= 0.031).length,
    within_10_games: winPcts.filter((p) => Math.abs(p - 0.5) <= 0.062).length,
  };

  const divisions = {};
  for (const team of teams) {
    const div = team.div || "Unknown";
    const pct = winPct(team);
    if (pct > 0) {
      if (!divisions[div]) divisions[div] = [];
      divisions[div].push(pct);
    }
  }

  for (const [divName, divPcts] of Object.entries(divisions)) {
    if (divPcts.length < 2) continue;
    const divStd = stdev(divPcts);
    const divSpread = Math.max(...divPcts) - Math.min(...divPcts);
    let status;
    if (divStd < 0.07) status = "highly_competitive";
    else if (divStd < 0.1) status = "competitive";
    else if (divStd < 0.13) status = "moderate";
    else status = "runaway";

    result.division_balance[divName] = {
      std: Math.round(divStd * 1000) / 1000,
      spread: Math.round(divSpread * 1000) / 1000,
      min_pct: Math.round(Math.min(...divPcts) * 1000) / 1000,
      max_pct: Math.round(Math.max(...divPcts) * 1000) / 1000,
      status,
    };
  }

  if (result.win_pct_std < 0.07) result.overall_parity = "high";
  else if (result.win_pct_std < 0.1) result.overall_parity = "medium";
  else result.overall_parity = "low";

  return result;
}

export function analyzeParkFactors(teams) {
  if (!teams?.length) return {};
  const result = {
    extreme_parks: [],
    park_groups: {
      hr_friendly: [],
      hr_suppressing: [],
      avg_inflating: [],
      avg_suppressing: [],
      neutral: [],
    },
  };

  for (const team of teams) {
    const pfHr = pfVal(team, "PF HR");
    const pfAvg = pfVal(team, "PF AVG");
    const pfOverall = pfVal(team, "PF");
    if (pfHr == null || pfAvg == null) continue;

    const parkInfo = {
      team: team.abbr || "",
      team_name: team.name || "",
      park: team.park || "",
      PF: pfOverall ?? 1.0,
      "PF HR": pfHr,
      "PF AVG": pfAvg,
    };

    if (pfHr > 1.1) {
      result.extreme_parks.push({ ...parkInfo, type: "hr_friendly", severity: "extreme" });
    } else if (pfHr < 0.9) {
      result.extreme_parks.push({ ...parkInfo, type: "hr_suppressing", severity: "extreme" });
    }

    if (pfAvg > 1.1) {
      if (!result.extreme_parks.some((p) => p.team === parkInfo.team && p.type === "hr_friendly")) {
        result.extreme_parks.push({ ...parkInfo, type: "avg_inflating", severity: "extreme" });
      }
    } else if (pfAvg < 0.9) {
      if (
        !result.extreme_parks.some((p) => p.team === parkInfo.team && p.type === "hr_suppressing")
      ) {
        result.extreme_parks.push({ ...parkInfo, type: "avg_suppressing", severity: "extreme" });
      }
    }

    if (pfHr > 1.05) result.park_groups.hr_friendly.push(parkInfo);
    else if (pfHr < 0.95) result.park_groups.hr_suppressing.push(parkInfo);

    if (pfAvg > 1.05) result.park_groups.avg_inflating.push(parkInfo);
    else if (pfAvg < 0.95) result.park_groups.avg_suppressing.push(parkInfo);

    if (pfHr >= 0.95 && pfHr <= 1.05 && pfAvg >= 0.95 && pfAvg <= 1.05) {
      result.park_groups.neutral.push(parkInfo);
    }
  }

  result.extreme_parks.sort(
    (a, b) => Math.abs((b["PF HR"] ?? 1) - 1) - Math.abs((a["PF HR"] ?? 1) - 1),
  );
  return result;
}

export function analyzeTalentDistribution(teams) {
  if (!teams?.length) return {};
  const result = {
    top_teams: [],
    bottom_teams: [],
    division_talent: {},
    super_teams: [],
    all_teams: [],
  };

  const teamTalent = teams.map((team) => ({
    team: team.abbr || "",
    team_name: team.name || "",
    division: team.div || "",
    batting_war: team.batting_war || 0,
    pitching_war: team.pitching_war || 0,
    total_war: team.total_war || 0,
  }));
  teamTalent.sort((a, b) => b.total_war - a.total_war);
  result.all_teams = teamTalent;
  result.top_teams = teamTalent.slice(0, 5);
  result.bottom_teams = teamTalent.slice(-5);

  if (teamTalent.length) {
    const bat90 = p90(teamTalent.map((t) => t.batting_war));
    const pit90 = p90(teamTalent.map((t) => t.pitching_war));
    for (const team of teamTalent) {
      if (team.batting_war >= bat90 && team.pitching_war >= pit90) {
        result.super_teams.push(team);
      }
    }
  }

  const divisions = {};
  for (const team of teamTalent) {
    const div = team.division || "Unknown";
    if (!divisions[div]) divisions[div] = [];
    divisions[div].push(team);
  }
  for (const [divName, divTeams] of Object.entries(divisions)) {
    if (!divTeams.length) continue;
    const sorted = [...divTeams].sort((a, b) => b.total_war - a.total_war);
    const totalWars = sorted.map((t) => t.total_war);
    result.division_talent[divName] = {
      teams: sorted.length,
      avg_war: Math.round(mean(totalWars) * 10) / 10,
      total_war: Math.round(totalWars.reduce((a, b) => a + b, 0) * 10) / 10,
      top_team: sorted[0].team,
      top_team_name: sorted[0].team_name,
      top_team_war: Math.round(sorted[0].total_war * 10) / 10,
    };
  }

  if (teamTalent.length) {
    const wars = teamTalent.map((t) => t.total_war);
    const m = mean(wars);
    if (m > 0) {
      const cv = stdev(wars) / m;
      if (cv > 0.25) result.war_concentration = "high";
      else if (cv > 0.15) result.war_concentration = "medium";
      else result.war_concentration = "low";
    }
  }

  return result;
}

export function analyzeYearOverYearTrends(teams) {
  if (!teams?.length) return {};
  const result = {
    biggest_improvers: [],
    biggest_decliners: [],
    all_changes: [],
    division_power_shifts: {},
  };

  /** Full-season length from last year’s W+L (median across clubs with data). */
  const lyGameTotals = [];
  for (const team of teams) {
    const lyW = parseNumber(team.ly_w ?? 0);
    const lyL = parseNumber(team.ly_l ?? 0);
    if (lyW > 0 || lyL > 0) {
      const g = lyW + lyL;
      if (g > 0) lyGameTotals.push(g);
    }
  }
  const seasonGames =
    lyGameTotals.length > 0 ? Math.round(median(lyGameTotals)) : 0;
  result.season_games = seasonGames || null;

  const teamChanges = [];

  for (const team of teams) {
    const currWins = parseNumber(team.w ?? 0);
    const currLosses = parseNumber(team.l ?? 0);
    const lyWins = parseNumber(team.ly_w ?? 0);
    const lyLosses = parseNumber(team.ly_l ?? 0);
    const currGames = currWins + currLosses;
    const teamLyGames = lyWins + lyLosses;
    const fullSeason = seasonGames || teamLyGames;

    if (currGames > 0 && teamLyGames > 0 && fullSeason > 0) {
      // Regress both W% toward .500 so a hot/cold 20-game sample isn't read as a true change.
      const currPct = regressedWinPct(currWins, currLosses);
      const lyPct = regressedWinPct(lyWins, lyLosses);
      const change = currPct - lyPct;
      // Pace regressed current W% over a full season (from last year’s schedule length).
      const projectedWins = currPct * fullSeason;
      const winsChange = Math.round(projectedWins - lyWins);
      teamChanges.push({
        team: team.abbr || "",
        team_name: team.name || "",
        division: team.div || "",
        current_pct: currPct,
        raw_current_pct: currWins / currGames,
        ly_pct: lyPct,
        raw_ly_pct: lyWins / teamLyGames,
        pct_change: Math.round(change * 1000) / 1000,
        wins_change: winsChange,
        projected_wins: Math.round(projectedWins * 10) / 10,
        games_played: currGames,
        season_games: fullSeason,
      });
    }
  }

  teamChanges.sort((a, b) => b.pct_change - a.pct_change);
  result.all_changes = teamChanges;
  result.biggest_improvers = teamChanges.slice(0, 5);
  result.biggest_decliners = teamChanges.slice(-5);

  const divisions = {};
  for (const ch of teamChanges) {
    const div = ch.division || "Unknown";
    if (!divisions[div]) divisions[div] = [];
    divisions[div].push(ch);
  }
  for (const [divName, divTeams] of Object.entries(divisions)) {
    if (!divTeams.length) continue;
    const improver = divTeams.reduce((a, b) => (b.pct_change > a.pct_change ? b : a));
    const decliner = divTeams.reduce((a, b) => (b.pct_change < a.pct_change ? b : a));
    result.division_power_shifts[divName] = {
      biggest_improver: { team: improver.team, change: improver.pct_change },
      biggest_decliner: { team: decliner.team, change: decliner.pct_change },
    };
  }

  return result;
}

export function generateLeagueReport(enrichedTeams) {
  if (!enrichedTeams?.length) {
    return {
      error: "No team data available",
      summary_insights: [
        "No Team List loaded. Upload Team List.html on the Upload page.",
      ],
    };
  }

  const report = {
    environment: calculateLeagueEnvironment(enrichedTeams),
    parity: calculateParityIndex(enrichedTeams),
    park_factors: analyzeParkFactors(enrichedTeams),
    talent_distribution: analyzeTalentDistribution(enrichedTeams),
    year_over_year: analyzeYearOverYearTrends(enrichedTeams),
    summary_insights: [],
  };

  const insights = [];
  const env = report.environment;
  if (env.environment_type) {
    insights.push(`League environment: ${env.environment_type.replace(/_/g, " ")}`);
  }

  const park = report.park_factors;
  if (park.extreme_parks?.length) {
    const extreme = park.extreme_parks[0];
    insights.push(
      `Most extreme park: ${extreme.park} (${extreme.team}) — PF HR: ${Number(extreme["PF HR"]).toFixed(3)}`,
    );
  }

  const parity = report.parity;
  if (parity.overall_parity) {
    insights.push(`Competitive balance: ${parity.overall_parity} parity`);
  }

  const talent = report.talent_distribution;
  if (talent.top_teams?.length) {
    const top = talent.top_teams[0];
    insights.push(
      `League leader: ${top.team_name || top.team} with ${top.total_war.toFixed(1)} total WAR`,
    );
  }
  if (talent.super_teams?.length) {
    insights.push(
      `${talent.super_teams.length} super team(s) dominating both offense and pitching`,
    );
  }

  const yoy = report.year_over_year;
  if (yoy.biggest_improvers?.length) {
    const improver = yoy.biggest_improvers[0];
    const sign = improver.wins_change >= 0 ? "+" : "";
    insights.push(
      `Biggest improvement: ${improver.team_name || improver.team} (${sign}${improver.wins_change} wins)`,
    );
  }

  report.summary_insights = insights;
  return report;
}
