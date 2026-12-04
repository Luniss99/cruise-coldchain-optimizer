"""
Cruise Cold-Chain & Ripening Energy Optimizer
Thermodynamic & Ripening Kinetics Model (USDA Agricultural Handbook 66 parameters)
Computes shipboard chiller electrical load (kWh), CO2 avoided, and optimal cold-room
zone assignment + port loading schedules for long-haul passenger cruises.
"""

import json
import math
from pathlib import Path

# USDA Agricultural Handbook 66 Reference Parameters
PRODUCE_SPECS = [
    {
        "id": "bananas",
        "name": "Cavendish Bananas (Green-Tip)",
        "mass_kg": 4200,
        "optimal_temp_c": 13.5,
        "min_safe_temp_c": 13.0,
        "max_temp_c": 16.0,
        "base_shelf_days_at_ref": 18.0,
        "ref_temp_c": 13.5,
        "q10_ripening": 2.2,
        "respiration_w_per_tonne_at_ref": 48.0,
        "target_galley_day": 10,
    },
    {
        "id": "strawberries",
        "name": "Fresh Strawberries",
        "mass_kg": 1400,
        "optimal_temp_c": 1.0,
        "min_safe_temp_c": 0.0,
        "max_temp_c": 4.0,
        "base_shelf_days_at_ref": 7.0,
        "ref_temp_c": 1.0,
        "q10_ripening": 2.6,
        "respiration_w_per_tonne_at_ref": 52.0,
        "target_galley_day": 4,
    },
    {
        "id": "avocados",
        "name": "Hass Avocados (Hard)",
        "mass_kg": 2100,
        "optimal_temp_c": 7.0,
        "min_safe_temp_c": 5.0,
        "max_temp_c": 12.0,
        "base_shelf_days_at_ref": 14.0,
        "ref_temp_c": 7.0,
        "q10_ripening": 2.3,
        "respiration_w_per_tonne_at_ref": 58.0,
        "target_galley_day": 9,
    },
    {
        "id": "leafy_greens",
        "name": "Romaine & Baby Spinach",
        "mass_kg": 1800,
        "optimal_temp_c": 1.0,
        "min_safe_temp_c": 0.0,
        "max_temp_c": 3.5,
        "base_shelf_days_at_ref": 10.0,
        "ref_temp_c": 1.0,
        "q10_ripening": 2.5,
        "respiration_w_per_tonne_at_ref": 64.0,
        "target_galley_day": 6,
    },
    {
        "id": "tomatoes",
        "name": "Vine Tomatoes (Breaker Stage)",
        "mass_kg": 2600,
        "optimal_temp_c": 10.0,
        "min_safe_temp_c": 8.0,
        "max_temp_c": 13.0,
        "base_shelf_days_at_ref": 14.0,
        "ref_temp_c": 10.0,
        "q10_ripening": 2.1,
        "respiration_w_per_tonne_at_ref": 44.0,
        "target_galley_day": 11,
    },
    {
        "id": "citrus",
        "name": "Valencia Oranges & Lemons",
        "mass_kg": 3400,
        "optimal_temp_c": 5.0,
        "min_safe_temp_c": 3.0,
        "max_temp_c": 9.0,
        "base_shelf_days_at_ref": 28.0,
        "ref_temp_c": 5.0,
        "q10_ripening": 1.9,
        "respiration_w_per_tonne_at_ref": 22.0,
        "target_galley_day": 13,
    },
]

# Marine Diesel / LNG-Electric Auxiliary Emission Factor (IMO Fourth GHG Study)
MARINE_AUX_EF_KG_CO2_PER_KWH = 0.54


def carnot_marine_cop(t_room_c: float, t_sea_c: float) -> float:
    """Realistic marine chiller COP based on Carnot efficiency (eta_II = 0.42)."""
    t_evap_k = (t_room_c - 5.0) + 273.15
    t_cond_k = (t_sea_c + 6.0) + 273.15
    delta_t = max(8.0, t_cond_k - t_evap_k)
    cop_carnot = t_evap_k / delta_t
    return max(1.6, min(4.8, 0.42 * cop_carnot))


def simulate_voyage(
    voyage_days: int = 14,
    ambient_air_c: float = 22.0,
    seawater_c: float = 18.0,
    ua_kw_per_k: float = 0.42,
) -> dict:
    """Compares Uniform Baseline Cooling (2 C across all holds) vs AI Ripening-Scheduled Zones."""
    # Baseline: All produce loaded Day 0 at port, held uniformly at 2.0 C (causing chilling injury + excess compressor work)
    baseline_kwh = 0.0
    baseline_spoilage_kg = 0.0

    # AI Scheduled: 3 dedicated zones (Zone A: 1.0 C, Zone B: 6.5 C, Zone C: 12.5 C) + mid-voyage port replenishment
    opt_kwh = 0.0
    opt_spoilage_kg = 0.0

    for item in PRODUCE_SPECS:
        mass_tonnes = item["mass_kg"] / 1000.0
        galley_day = min(voyage_days, item["target_galley_day"])

        # --- Baseline Calculation ---
        t_base = 2.0
        cop_base = carnot_marine_cop(t_base, seawater_c)
        resp_kw_base = (item["respiration_w_per_tonne_at_ref"] * mass_tonnes / 1000.0) * (
            item["q10_ripening"] ** ((t_base - item["ref_temp_c"]) / 10.0)
        )
        trans_kw_base = (ua_kw_per_k / len(PRODUCE_SPECS)) * max(0.0, ambient_air_c - t_base)
        pulldown_kwh_base = (item["mass_kg"] * 3.6 * max(0.0, ambient_air_c - t_base)) / (3600.0 * cop_base)
        baseline_kwh += ((resp_kw_base + trans_kw_base) * 24.0 * galley_day) / cop_base + pulldown_kwh_base

        # Chilling injury spoilage if held below min_safe_temp_c
        if t_base < item["min_safe_temp_c"]:
            chill_delta = item["min_safe_temp_c"] - t_base
            spoil_frac = min(0.45, 0.025 * chill_delta * (galley_day / 7.0))
            baseline_spoilage_kg += item["mass_kg"] * spoil_frac

        # --- AI Zone & Port Loading Optimization ---
        if item["optimal_temp_c"] <= 3.0:
            t_zone = 1.0
        elif item["optimal_temp_c"] <= 8.5:
            t_zone = 6.5
        else:
            t_zone = 12.5

        # Staggered loading: items consumed after Day 7 load at mid-voyage port (Day 6)
        load_day = 6 if galley_day >= 9 else 0
        hold_days = max(1, galley_day - load_day)

        cop_opt = carnot_marine_cop(t_zone, seawater_c)
        resp_kw_opt = (item["respiration_w_per_tonne_at_ref"] * mass_tonnes / 1000.0) * (
            item["q10_ripening"] ** ((t_zone - item["ref_temp_c"]) / 10.0)
        )
        trans_kw_opt = (ua_kw_per_k / len(PRODUCE_SPECS)) * max(0.0, ambient_air_c - t_zone)
        pulldown_kwh_opt = (item["mass_kg"] * 3.6 * max(0.0, ambient_air_c - t_zone)) / (3600.0 * cop_opt)
        opt_kwh += ((resp_kw_opt + trans_kw_opt) * 24.0 * hold_days) / cop_opt + pulldown_kwh_opt

        # Residual spoilage stays under 2% when held in optimal zone
        opt_spoilage_kg += item["mass_kg"] * 0.015

    saved_kwh = max(0.0, baseline_kwh - opt_kwh)
    saved_co2_kg = saved_kwh * MARINE_AUX_EF_KG_CO2_PER_KWH
    saved_food_kg = max(0.0, baseline_spoilage_kg - opt_spoilage_kg)

    return {
        "voyage_days": voyage_days,
        "baseline_kwh": round(baseline_kwh, 1),
        "optimized_kwh": round(opt_kwh, 1),
        "saved_kwh": round(saved_kwh, 1),
        "savings_pct": round((saved_kwh / baseline_kwh) * 100.0, 1) if baseline_kwh else 0.0,
        "saved_co2_kg": round(saved_co2_kg, 1),
        "saved_food_kg": round(saved_food_kg, 1),
    }


if __name__ == "__main__":
    out_path = Path("data/voyage_simulation_summary.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    result = simulate_voyage()
    out_path.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
