/** Default Hector weight trees — generated from Python sources. */
export const DEFAULT_PITCHER_WEIGHTS = {
  "meta": {
    "core_attributes": 1.0,
    "core_potentials": 1.0,
    "pitch_arsenal": 0.5,
    "pitch_arsenal_potential": 0.5,
    "other_attributes": 1.0,
    "penalties": 1.0
  },
  "core_attributes": {
    "stuff": 0.3,
    "movement": 0.4,
    "control": 0.5
  },
  "core_potentials": {
    "stuff_potential": 0.3,
    "movement_potential": 0.4,
    "control_potential": 0.5
  },
  "pitch_arsenal": {
    "Fastball": 0.03,
    "Changeup": 0.03,
    "Splitter": 0.03,
    "Circle Change": 0.03,
    "Curveball": 0.03,
    "Slider": 0.03,
    "Knuckle Curve": 0.03,
    "Screwball": 0.01,
    "Sinker": 0.03,
    "Cutter": 0.01,
    "Forkball": 0.01,
    "Knuckleball": 0.03
  },
  "pitch_arsenal_potential": {
    "fastball_potential": 0.02,
    "changeup_potential": 0.02,
    "splitter_potential": 0.02,
    "circle_change_potential": 0.02,
    "curveball_potential": 0.02,
    "slider_potential": 0.02,
    "knuckle_curve_potential": 0.02,
    "screwball_potential": 0.01,
    "sinker_potential": 0.02,
    "cutter_potential": 0.01,
    "forkball_potential": 0.01,
    "knuckleball_potential": 0.02
  },
  "other_attributes": {
    "number_of_pitches": 0.15,
    "velocity": 0.0,
    "stamina": 0.02,
    "ground_fly_ratio": 0.01,
    "holds": 0.01,
    "scout_accuracy": 0.0
  },
  "penalties": {
    "penalty_sp_low_pitches": -0.2,
    "penalty_sp_low_stamina": -0.5,
    "penalty_sp_low_control": -0.3,
    "penalty_sp_low_control_potential": -0.3,
    "no_pitch_50_plus": -0.4,
    "no_pitch_potential_50_plus": -0.4
  },
  "role": {
    "sp_multiplier": 1.0,
    "rp_multiplier": 0.88,
    "cl_multiplier": 0.88,
    "penalty_scale": 10,
    "sp_stamina_threshold": 40,
    "sp_stamina_max_discount": 0.15
  },
  "potential_model": {
    "age_strength": 1.0,
    "zero_age": 27,
    "span_years": 8,
    "scout_shrink": 1.0,
    "acc_very_high": 1.0,
    "acc_high": 0.85,
    "acc_average": 0.7,
    "acc_low": 0.5,
    "acc_very_low": 0.35
  }
};

export const DEFAULT_BATTER_WEIGHTS = {
  "meta": {
    "overall": 1.0,
    "potential": 1.0,
    "defense": 1.0,
    "baserunning": 1.0
  },
  "overall": {
    "contact": 0.3,
    "gap": 0.1,
    "power": 0.4,
    "eye": 0.3,
    "strikeouts": 0.1
  },
  "potential": {
    "contact_potential": 0.3,
    "gap_potential": 0.1,
    "power_potential": 0.4,
    "eye_potential": 0.3,
    "strikeouts_potential": 0.1
  },
  "defense": {
    "catcher": {
      "catcher_ability": 0.3,
      "catcher_arm": 0.2,
      "catcher_framing": 0.2
    },
    "infield": {
      "infield_range": {
        "1B": 0.1,
        "2B": 0.2,
        "SS": 0.3,
        "3B": 0.2
      },
      "infield_error": 0.2,
      "infield_tdp": {
        "2B": 0.0,
        "SS": 0.0
      },
      "infield_arm": {
        "1B": 0.1,
        "2B": 0.2,
        "SS": 0.2,
        "3B": 0.3
      }
    },
    "outfield": {
      "outfield_range": {
        "LF": 0.2,
        "CF": 0.3,
        "RF": 0.2
      },
      "outfield_error": 0.2,
      "outfield_arm": 0.2
    }
  },
  "baserunning": {
    "speed": 0.1,
    "stealing": 0.1,
    "running": 0.1
  },
  "scout_accuracy": 0.0,
  "position": {
    "points_per_run": 0.15,
    "C": 12,
    "SS": 7,
    "2B": 3,
    "CF": 3,
    "3B": 2,
    "LF": -7,
    "RF": -7,
    "1B": -12,
    "DH": -17,
    "versatility": 0.5,
    "versatility_min_rating": 50
  },
  "potential_model": {
    "age_strength": 1.0,
    "zero_age": 27,
    "span_years": 8,
    "scout_shrink": 1.0,
    "acc_very_high": 1.0,
    "acc_high": 0.85,
    "acc_average": 0.7,
    "acc_low": 0.5,
    "acc_very_low": 0.35
  }
};

export function defaultPitcherWeights() {
  return structuredClone(DEFAULT_PITCHER_WEIGHTS);
}

export function defaultBatterWeights() {
  return structuredClone(DEFAULT_BATTER_WEIGHTS);
}

function mergeDeep(defaults, saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return structuredClone(defaults);
  const out = structuredClone(defaults);
  for (const [k, v] of Object.entries(saved)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = mergeDeep(out[k] && typeof out[k] === "object" ? out[k] : {}, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Fill knobs added after a user saved their tree (role, potential_model, …) with defaults. */
export function mergePitcherWeights(saved) {
  return mergeDeep(DEFAULT_PITCHER_WEIGHTS, saved);
}

export function mergeBatterWeights(saved) {
  const out = mergeDeep(DEFAULT_BATTER_WEIGHTS, saved);
  // Migrate untouched old 1B defaults (range/arm 0.2 counted like a middle infielder).
  const inf = out.defense?.infield;
  if (inf?.infield_range?.["1B"] === 0.2) inf.infield_range["1B"] = DEFAULT_BATTER_WEIGHTS.defense.infield.infield_range["1B"];
  if (inf?.infield_arm?.["1B"] === 0.2) inf.infield_arm["1B"] = DEFAULT_BATTER_WEIGHTS.defense.infield.infield_arm["1B"];
  return out;
}

const _pCache = new WeakMap();
const _bCache = new WeakMap();
/** Cached defaults-filled view of a tree (identity-keyed; scoring never mutates it). */
export function pitcherWeightsWithDefaults(w) {
  if (!w || typeof w !== "object") return mergePitcherWeights(null);
  if (!_pCache.has(w)) _pCache.set(w, mergePitcherWeights(w));
  return _pCache.get(w);
}
export function batterWeightsWithDefaults(w) {
  if (!w || typeof w !== "object") return mergeBatterWeights(null);
  if (!_bCache.has(w)) _bCache.set(w, mergeBatterWeights(w));
  return _bCache.get(w);
}

/**
 * Fraction (0..1) of the POT − current gap that is believed.
 * Age: clamp((zero_age − age)/span, 0, 1) — at/after zero_age potential ≈ current (no double count).
 * Scout accuracy (SctAcc text) shrinks the gap further. Missing Age/SctAcc → no discount.
 */
export function potentialGapFactor(player, model) {
  const m = model || DEFAULT_PITCHER_WEIGHTS.potential_model;
  let f = 1;
  const age = parseFloat(player?.Age);
  const strength = m.age_strength ?? 1;
  if (Number.isFinite(age) && strength > 0) {
    const span = m.span_years > 0 ? m.span_years : 8;
    const dev = Math.min(1, Math.max(0, ((m.zero_age ?? 27) - age) / span));
    f *= 1 - strength * (1 - dev);
  }
  const shrink = m.scout_shrink ?? 1;
  if (shrink > 0) {
    const t = String(player?.SctAcc ?? "").trim().toLowerCase().replace(/[.\-_]/g, " ").replace(/\s+/g, " ");
    const key = {
      "very high": "acc_very_high", "v high": "acc_very_high", "vhigh": "acc_very_high",
      high: "acc_high", average: "acc_average", avg: "acc_average",
      low: "acc_low", "very low": "acc_very_low", "v low": "acc_very_low", vlow: "acc_very_low",
    }[t];
    const mult = key != null ? m[key] : null;
    if (Number.isFinite(mult)) f *= 1 - shrink * (1 - mult);
  }
  return f;
}

/** current + (potential − current) × factor; a missing current rating leaves the potential alone. */
export function effectivePotential(current, potential, factor) {
  if (!(current > 0) || !(potential > 0) || factor >= 1) return potential;
  return current + (potential - current) * factor;
}
