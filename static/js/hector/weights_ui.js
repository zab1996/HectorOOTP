import { deepClone } from "./util.js";

export const PITCHER_SECTIONS = [
  ["meta", "Meta multipliers", "Scales whole buckets of the pitcher Total. Recommended: leave at 1.0 — Draft applies its own meta separately."],
  ["core_attributes", "Core attributes (current)", "Stuff, Movement, Control — present ability."],
  ["core_potentials", "Core potentials", "Future Stuff / Movement / Control."],
  ["pitch_arsenal", "Pitch arsenal (current)", "Weights for each current pitch grade (FB, SL, …)."],
  ["pitch_arsenal_potential", "Pitch arsenal (potential)", "Weights for each pitch’s potential grade."],
  ["other_attributes", "Other attributes", "Stamina, pitch count, G/F, scout accuracy, etc."],
  ["penalties", "Penalties", "Flat deductions when triggers fire. Current penalties hit Current Score; potential penalties hit Potential Score; both feed Total. Scaled by Meta → Penalties and Role → Penalty scale."],
  ["role", "Role value (SP vs RP/CL)", "Ratings Total is multiplied by a role factor so relievers don’t outrank comparable starters; low-stamina SPs slide toward it."],
  ["potential_model", "Potential model (age & scouting)", "How much of the POT − current gap is believed: fades with age and shrinks with low scout accuracy."],
];

export const BATTER_SECTIONS = [
  ["meta", "Meta multipliers", "Scales whole Offense / Potential / Defense / Baserunning buckets in ratings Total."],
  ["overall", "Offense (current)", "Contact, Gap, Power, Eye, K’s — present bat tools."],
  ["potential", "Offense (potential)", "Future Contact / Gap / Power / Eye / K’s."],
  ["defense", "Defense", "Position-gated fielding only (catcher / IF / OF tools for that player’s POS; DH gets 0)."],
  ["baserunning", "Baserunning", "Speed, Stealing, and Running ratings."],
  ["scout_accuracy", "Scout accuracy", "Optional nudge from SctAcc. Default weight is 0."],
  ["position", "Positional value", "Runs-scale positional adjustment (C/SS premium, 1B/DH penalty) converted to score points. Off by default (Points per run = 0) — test with Options → Calibrate, which reports the correlation with WAR at several settings."],
  ["potential_model", "Potential model (age & scouting)", "How much of the POT − current gap is believed: fades with age and shrinks with low scout accuracy."],
];

/**
 * Defense Options layout: group by position (shared IF/OF tools listed once).
 * Paths stay the real weight-tree keys used by scoring / form save.
 */
export const DEFENSE_POSITION_GROUPS = [
  {
    title: "Catcher (C)",
    fields: [
      ["defense.catcher.catcher_ability", "Ability"],
      ["defense.catcher.catcher_arm", "Arm"],
      ["defense.catcher.catcher_framing", "Framing"],
    ],
  },
  {
    title: "1B",
    fields: [
      ["defense.infield.infield_range.1B", "Range"],
      ["defense.infield.infield_arm.1B", "Arm"],
    ],
  },
  {
    title: "2B",
    fields: [
      ["defense.infield.infield_range.2B", "Range"],
      ["defense.infield.infield_arm.2B", "Arm"],
    ],
  },
  {
    title: "3B",
    fields: [
      ["defense.infield.infield_range.3B", "Range"],
      ["defense.infield.infield_arm.3B", "Arm (boosted)"],
    ],
  },
  {
    title: "SS",
    fields: [
      ["defense.infield.infield_range.SS", "Range (boosted)"],
      ["defense.infield.infield_arm.SS", "Arm"],
    ],
  },
  {
    title: "Infield (all IF)",
    fields: [["defense.infield.infield_error", "Error"]],
  },
  {
    title: "Turn double play (TDP)",
    fields: [
      ["defense.infield.infield_tdp.2B", "2B"],
      ["defense.infield.infield_tdp.SS", "SS"],
    ],
  },
  {
    title: "LF",
    fields: [["defense.outfield.outfield_range.LF", "Range"]],
  },
  {
    title: "CF",
    fields: [["defense.outfield.outfield_range.CF", "Range (boosted)"]],
  },
  {
    title: "RF",
    fields: [["defense.outfield.outfield_range.RF", "Range"]],
  },
  {
    title: "Outfield (all OF)",
    fields: [
      ["defense.outfield.outfield_error", "Error"],
      ["defense.outfield.outfield_arm", "Arm"],
    ],
  },
];

/** Build ordered defense subgroups for Options display. */
export function defensePositionSubgroups(defenseRows) {
  const byPath = new Map(defenseRows.map((r) => [r.path, r]));
  const used = new Set();
  const subgroups = [];
  for (const g of DEFENSE_POSITION_GROUPS) {
    const rows = [];
    for (const [path, label] of g.fields) {
      const row = byPath.get(path);
      if (!row) continue;
      used.add(path);
      rows.push({ ...row, label });
    }
    if (rows.length) subgroups.push({ title: g.title, rows });
  }
  const leftovers = defenseRows.filter((r) => !used.has(r.path));
  if (leftovers.length) {
    subgroups.push({ title: "Other", rows: leftovers });
  }
  return subgroups;
}

/** Per-field Options tooltips (path → description). Falls back to section tip. */
export const WEIGHT_FIELD_TIPS = {
  "meta.penalties":
    "Scales all pitcher penalty deductions (current and potential). 1.0 = full strength; 0 = ignore penalties.",
  "penalties.penalty_sp_low_pitches":
    "Current (SP only): if # of pitches (PIT) is under 4, this value is added to Current / Total (default negative). Does not apply to RP/CL.",
  "penalties.penalty_sp_low_stamina":
    "Current (SP only): if Stamina (STM) is under 50, this value × Role → Penalty scale is added to Current / Total (default negative). Does not apply to RP/CL.",
  "penalties.penalty_sp_low_control":
    "Current (SP only): if Control (CON) is under 50, this value is added to Current / Total (default negative). Does not apply to RP/CL.",
  "penalties.penalty_sp_low_control_potential":
    "Potential (SP only): if Control Potential (CON P) is under 50, this value is added to Potential / Total (default negative). Does not apply to RP/CL.",
  "penalties.no_pitch_50_plus":
    "Current (any pitcher): if no current pitch grade is 50 or higher, this value is added to Current / Total (default negative).",
  "penalties.no_pitch_potential_50_plus":
    "Potential (any pitcher): if no pitch potential grade is 50 or higher, this value is added to Potential / Total (default negative).",

  "meta.overall":
    "Scales Offense (current) in ratings Total. Recommended: leave at 1.0 — Draft applies its own current/potential meta separately.",
  "meta.potential":
    "Scales Offense (potential) in ratings Total. Recommended: leave at 1.0 — Draft applies its own current/potential meta separately.",
  "meta.defense":
    "Scales Defense in ratings Total. Recommended: leave at 1.0.",
  "meta.baserunning":
    "Scales Baserunning in ratings Total. Recommended: leave at 1.0.",

  "overall.contact":
    "Weight for current Contact (CON) in Offense.",
  "overall.gap":
    "Weight for current Gap (GAP) in Offense.",
  "overall.power":
    "Weight for current Power (POW) in Offense.",
  "overall.eye":
    "Weight for current Eye (EYE) in Offense.",
  "overall.strikeouts":
    "Weight for current K’s avoidance in Offense.",
  "potential.contact_potential":
    "Weight for Contact Potential (CON P) in Offense Pot.",
  "potential.gap_potential":
    "Weight for Gap Potential (GAP P) in Offense Pot.",
  "potential.power_potential":
    "Weight for Power Potential (POW P) in Offense Pot.",
  "potential.eye_potential":
    "Weight for Eye Potential (EYE P) in Offense Pot.",
  "potential.strikeouts_potential":
    "Weight for K’s Potential (K P) in Offense Pot.",

  "defense.catcher.catcher_ability":
    "Catchers only: weight for C ABI.",
  "defense.catcher.catcher_arm":
    "Catchers only: weight for C ARM.",
  "defense.catcher.catcher_framing":
    "Catchers only: weight for C FRM.",
  "defense.infield.infield_error":
    "Infielders only: weight for IF ERR (same value for 1B/2B/3B/SS).",
  "defense.infield.infield_range.SS":
    "SS only: IF RNG. Default 0.3 (boosted vs 0.2 at 1B/2B/3B).",
  "defense.infield.infield_range.1B":
    "1B only: IF RNG. Default 0.2. Lower it (e.g. 0.1) if you think first base shouldn’t count like a middle infielder — on the sample league this lowered the correlation with WAR.",
  "defense.infield.infield_range.2B":
    "2B only: IF RNG. Default 0.2.",
  "defense.infield.infield_range.3B":
    "3B only: IF RNG. Default 0.2.",
  "defense.infield.infield_arm.1B":
    "1B only: IF ARM. Default 0.2.",
  "defense.infield.infield_arm.2B":
    "2B only: IF ARM. Default 0.2.",
  "defense.infield.infield_arm.3B":
    "3B only: IF ARM. Default 0.3 (boosted vs 0.2 at 1B/2B/SS).",
  "defense.infield.infield_arm.SS":
    "SS only: IF ARM. Default 0.2.",
  "defense.outfield.outfield_error":
    "Outfielders only: weight for OF ERR (same value for LF/CF/RF).",
  "defense.outfield.outfield_arm":
    "Outfielders only: weight for OF ARM (same value for LF/CF/RF).",
  "defense.outfield.outfield_range.LF":
    "LF only: OF RNG. Default 0.2.",
  "defense.outfield.outfield_range.CF":
    "CF only: OF RNG. Default 0.3 (boosted vs 0.2 LF/RF).",
  "defense.outfield.outfield_range.RF":
    "RF only: OF RNG. Default 0.2.",

  "defense.infield.infield_tdp.2B":
    "2B only: TDP (turn double play). Default 0 — raise (e.g. 0.05–0.1) to reward pivot ability.",
  "defense.infield.infield_tdp.SS":
    "SS only: TDP (turn double play). Default 0 — raise (e.g. 0.05–0.1) to reward pivot ability.",

  "position.points_per_run":
    "Score points per run of positional adjustment. Default 0 = off. Try 0.05–0.15 (at 0.15: SS +7 runs ≈ +1 point, 1B −12 ≈ −1.8); Calibrate shows r(Total, WAR) for 0 / 0.05 / 0.1 / 0.15 in your league.",
  "position.versatility":
    "Share (0–1) of the gap to a more premium position credited when the player also rates ≥ the minimum there (per-position ratings columns). 0 = primary POS only.",
  "position.versatility_min_rating":
    "Minimum position rating (20–80) before a secondary position counts; full credit at +20 above it.",
  "position.C": "Runs-scale positional adjustment for catchers (default +12).",
  "position.SS": "Runs-scale positional adjustment for SS (default +7).",
  "position.2B": "Runs-scale positional adjustment for 2B (default +3).",
  "position.CF": "Runs-scale positional adjustment for CF (default +3).",
  "position.3B": "Runs-scale positional adjustment for 3B (default +2).",
  "position.LF": "Runs-scale positional adjustment for LF (default −7).",
  "position.RF": "Runs-scale positional adjustment for RF (default −7).",
  "position.1B": "Runs-scale positional adjustment for 1B (default −12).",
  "position.DH": "Runs-scale positional adjustment for DH (default −17).",

  "role.sp_multiplier": "Ratings Total multiplier for starting pitchers. Default 1.0.",
  "role.rp_multiplier":
    "Ratings Total multiplier for relievers (RP). Default 0.88 — relievers throw a fraction of a starter’s innings. Lower it to rank them further below starters.",
  "role.cl_multiplier": "Ratings Total multiplier for closers (CL). Default 0.88.",
  "role.penalty_scale":
    "Multiplies every penalty above (they are authored as small numbers). Default 10, so a −0.5 stamina penalty is −5 points on a ~110-point Total. Set 1 for the legacy near-zero penalties.",
  "role.sp_stamina_threshold":
    "SPs with STM under this get an extra role discount (workload closer to a reliever). Default 40.",
  "role.sp_stamina_max_discount":
    "Largest extra discount (fraction of Total) for an SP with STM 20. Scales linearly from 0 at the threshold. Default 0.15.",

  "potential_model.age_strength":
    "0–1. How strongly age discounts potential: believed share of the POT − current gap is clamp((zero age − age) ÷ span, 0, 1). 0 disables the age discount.",
  "potential_model.zero_age":
    "Age at/after which potential is treated as equal to current (no double counting). Default 27.",
  "potential_model.span_years":
    "Years over which the gap fades in: full gap at zero age − span (default 19), none at zero age. Default 8.",
  "potential_model.scout_shrink":
    "0–1. How strongly scout accuracy (SctAcc) shrinks the POT − current gap. 0 disables.",
  "potential_model.acc_very_high": "Share of the POT gap believed for Very High scout accuracy. Default 1.0.",
  "potential_model.acc_high": "Share believed for High scout accuracy. Default 0.85.",
  "potential_model.acc_average": "Share believed for Average scout accuracy. Default 0.7.",
  "potential_model.acc_low": "Share believed for Low scout accuracy. Default 0.5.",
  "potential_model.acc_very_low": "Share believed for Very Low scout accuracy. Default 0.35.",

  "baserunning.speed":
    "Weight for Speed (SPE).",
  "baserunning.stealing":
    "Weight for Stealing (STE).",
  "baserunning.running":
    "Weight for Running (RUN).",

  scout_accuracy:
    "Weight for Scout Acc. (SctAcc). Default 0 — raising it favors well-scouted players and can ding IFAs / lightly scouted talent.",

  "stat_weights.WAR (Pitcher).weight":
    "Pitcher WAR contribution to stats Total. Overlaps with rWAR as a counting value metric — raise this and lower rWAR if you prefer WAR.",
  "stat_weights.rWAR.weight":
    "rWAR contribution to stats Total. Overlaps with WAR — raise this and lower WAR if you prefer rWAR.",
  "stat_weights.ERA+.weight":
    "ERA+ contribution (regressed to league average at low IP). Park-adjusted results.",
  "stat_weights.FIP-.weight":
    "FIP- contribution (regressed at low IP; lower is better). Isolates pitcher skill from team defense — used on the Pitchers tab for true individual value. Teams tab uses raw FIP (+ SIERA) instead because franchise defense matters there.",
  "stat_weights.HLD.weight":
    "Holds — RP/CL only.",

  "stat_weights.wRC+.weight":
    "wRC+ contribution (regressed to league average at low games). Primary offense rate.",
  "stat_weights.WAR (Batter).weight":
    "Batter WAR contribution. Already includes offense, defense, and baserunning.",
  "stat_weights.OPS+.weight":
    "OPS+ contribution (regressed to league average at low games). Secondary offense rate.",
  "stat_weights.ZR.weight":
    "Zone Rating. Default 0 — WAR already counts defense. Raise only for an intentional extra glove boost on top of WAR. Column still shows on Batters.",
  "stat_weights.UBR.weight":
    "Ultimate Base Running. Default 0 — WAR already counts baserunning. Raise only for an intentional extra BR boost. Column still shows on Batters.",
  "stat_weights.CERA.weight":
    "Catcher ERA (catchers only; lower better). Default 0 — WAR already counts catcher value. Raise only for an intentional extra boost. Column still shows on Batters.",
};

/** Visible note under a section heading (not a tooltip). */
export const SECTION_BLURBS = {
  meta:
    "Recommended: leave Meta multipliers at 1.0. The Draft tab applies its own current/potential meta (default ×0.9 / ×1.5) via a slider — that does not change these Options values.",
  overall:
    "Adjust these if you prefer certain bat tools more than others — e.g. raise Power if you value thump over Contact/Eye.",
  potential:
    "Same idea as Offense (current): bump future tools you care about more, lower the ones you don’t.",
  potential_model:
    "Potential is only worth what is likely to be realised: the POT − current gap is scaled by age (full strength at 19 and younger, none at 27+, where potential ≈ current) and by scout accuracy (Very High 1.0 / High 0.85 / Average 0.7 / Low 0.5 / Very Low 0.35). Applies to batters and pitchers, including Draft.",
  position:
    "Off by default (Points per run 0) — test with Calibrate. Adds a runs-scale positional value (C +12, SS +7, 2B/CF +3, 3B +2, LF/RF −7, 1B −12, DH −17) × Points per run to ratings Total. Players who rate well at a more premium position (per-position ratings) earn part of the gap. Ratings mode only — stats WAR already includes position.",
  role:
    "Relievers pitch far fewer innings than starters, so ratings Total is multiplied by a role factor (SP 1.0, RP/CL 0.88 by default) and SPs with low stamina get an extra discount. Penalties are multiplied by Penalty scale so they matter next to a ~110-point Total. Ratings mode only; core Stuff/Movement/Control weights are unaffected.",
  defense:
    "Grouped by position. Only tools for the batter’s primary POS count (DH = 0). Defaults already boost premium glove spots: 3B Arm 0.3 (vs 0.2 at other IF), SS Range 0.3 (vs 0.2), and CF Range 0.3 (vs 0.2 LF/RF). IF Error and OF Error/Arm are shared across those positions.",
  baserunning:
    "Usually fine at defaults (low). Raising these rewards speedsters; leave alone unless you intentionally want more of that in Total.",
  scout_accuracy:
    "Default is 0. Not recommended to raise — it boosts well-scouted players and can unfairly lower quality players with thin scouting (e.g. IFAs).",
  core_attributes:
    "Adjust these if you prefer certain tools more than others. Tip: Stuff largely reflects pitch quality in OOTP, and Pitch arsenal (current) is scored separately into Total — so Stuff is often better weighed lower than Movement/Control to avoid double-counting the same signal.",
  core_potentials:
    "Adjust these if you prefer certain future tools more than others. Tip: Stuff Potential overlaps with Pitch arsenal (potential), which is also scored into Total — so Stuff Potential is often better weighed lower than Movement/Control Potential.",
  pitch_arsenal:
    "Adjust these if you prefer certain pitches more than others — raise ones you value, lower ones you don’t.",
  pitch_arsenal_potential:
    "Adjust these if you prefer certain pitches more than others — bump pitches you value, reduce the ones you don’t.",
  other_attributes:
    "Changing these is not recommended — they are meant to stay low. Separate Penalties already cover most of the same ideas (low pitch count, low stamina, weak arsenal, etc.).",

  // Shared by pitcher-stats + batter-stats panels
  normalization:
    "Each raw export value is clamped to min–max, then mapped onto a 0–scale_to range so different units (e.g. WAR vs ERA+/wRC+) can share one Total. Weights apply after that. Leave defaults unless your league’s typical ranges differ a lot.",

  // Panel-specific (looked up as `${prefix}:${key}` first)
  "pitcher-stats:sample_reliability":
    "Rate stats (ERA+, FIP-) are regressed toward the league mean (their baseline, e.g. 100) by IP: adjusted = mean + (value − mean) × IP ÷ (IP + k). k = Regression k IP (SP / RP) — the IP at which the observed value gets half weight. Set Regression to 0 for the legacy behavior (contribution × min(1, IP ÷ full-sample IP), which shrinks toward 0). Full-sample IP is used only by the legacy mode and Teams. WAR, rWAR, and HLD are not regressed. Min IP floors on the Pitchers tab still gate who gets a stats Total at all.",
  "batter-stats:sample_reliability":
    "Rate stats (wRC+, OPS+) are regressed toward the league mean (their baseline, 100) by games: adjusted = mean + (value − mean) × G ÷ (G + k). k = Regression k G (≈55 G ≈ 200 PA) — the games at which the observed value gets half weight. Set Regression to 0 for the legacy behavior (contribution × min(1, G ÷ full-sample G), which shrinks toward 0). Full-sample G is used only by the legacy mode, Teams, and as the fallback when G is missing. WAR is not regressed. Min G on the Batters tab still gates who gets a stats Total at all.",
  "pitcher-stats:stat_weights":
    "WAR and rWAR overlap as counting value metrics — raise one and lower the other depending on which you prefer. FIP- isolates pitcher skill from team defense (Pitchers tab); Teams uses FIP (+ SIERA) because franchise defense is relevant there.",
  "batter-stats:stat_weights":
    "WAR already includes defense, baserunning, and catcher value. ZR, UBR, and CERA default to 0 — raise them only if you want an extra boost on top of WAR. Those columns still show on the Batters tab for visibility.",
};

export const PITCHER_STAT_SECTIONS = [
  ["sample_reliability", "Rate-stat sample reliability", "How strongly ERA+/FIP- are regressed to league average at low IP."],
  ["stat_weights", "Stat contribution weights", "Share of stats Total from WAR, ERA+, rWAR, FIP-, HLD, etc."],
  ["normalization", "Normalization ranges", "Clamp each raw stat to min–max, map to 0–scale_to, then apply weights."],
];

export const BATTER_STAT_SECTIONS = [
  ["sample_reliability", "Rate-stat sample reliability", "How strongly wRC+/OPS+ are regressed to league average at low games."],
  ["stat_weights", "Stat contribution weights", "Share of stats Total from wRC+, WAR, OPS+ (ZR/UBR/CERA default off)."],
  ["normalization", "Normalization ranges", "Clamp each raw stat to min–max, map to 0–scale_to, then apply weights."],
];

/** Sample floors are edited on Pitchers/Batters tabs, not Options. */
export const OPTIONS_HIDDEN_STAT_SECTIONS = new Set([
  "MIN_INNINGS_PITCHED",
  "MIN_INNINGS_SP",
  "MIN_PLATE_APPEARANCES",
]);

function humanize(key) {
  if (["1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH", "C"].includes(key) || key === key.toUpperCase()) {
    return key;
  }
  if (key.includes(" ") || (key[0] && key[0] === key[0].toUpperCase())) return key;
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function flattenWeights(weights, prefix = "") {
  const rows = [];
  function walk(node, path) {
    if (node && typeof node === "object" && !Array.isArray(node)) {
      for (const [k, v] of Object.entries(node)) walk(v, path.concat(String(k)));
    } else if (typeof node === "number") {
      rows.push({
        path: path.join("."),
        section: path[0] || "",
        label: path.length > 1 ? path.slice(1).map(humanize).join(" / ") : humanize(path[0] || ""),
        value: Number(node),
      });
    }
  }
  walk(weights, prefix ? [prefix] : []);
  return rows;
}

export function setByPath(tree, path, value) {
  const parts = path.split(".");
  let cur = tree;
  for (const part of parts.slice(0, -1)) {
    if (!(part in cur) || typeof cur[part] !== "object") cur[part] = {};
    cur = cur[part];
  }
  cur[parts[parts.length - 1]] = value;
}

export function applyFormWeights(base, formData, prefix) {
  const out = deepClone(base);
  const plen = prefix.length + 1;
  for (const [key, raw] of Object.entries(formData)) {
    if (!key.startsWith(prefix + ".")) continue;
    const path = key.slice(plen);
    const val = parseFloat(String(raw).trim());
    if (Number.isNaN(val)) continue;
    setByPath(out, path, val);
  }
  return out;
}

export function groupRows(rows, sectionOrder) {
  const bySec = {};
  for (const row of rows) {
    if (!bySec[row.section]) bySec[row.section] = [];
    bySec[row.section].push(row);
  }
  const groups = [];
  const seen = new Set();
  for (const [key, title, tip] of sectionOrder) {
    if (bySec[key]) {
      groups.push({ key, title, tip: tip || "", rows: bySec[key] });
      seen.add(key);
    }
  }
  for (const [key, list] of Object.entries(bySec)) {
    if (!seen.has(key)) groups.push({ key, title: humanize(key), tip: "", rows: list });
  }
  return groups;
}
