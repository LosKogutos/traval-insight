#!/usr/bin/env python3
"""
Recommender core: loads country JSONs, pre-scores candidates,
calls Gemini to finalize a Top 5 ranking, and returns a clean result.

Data folder: ./countries_json (one JSON per country as per your schema)
"""

from __future__ import annotations
import os
import json
import math
from pathlib import Path
from typing import Any, Dict, List, Tuple, Optional

# Google Gemini client
from google import genai

# -----------------------------
# CONFIG
# -----------------------------
JSON_DIR = Path("./countries_json")  # change if needed
MODEL_NAME = "gemini-2.5-flash"

def _get_api_key() -> str:
    # Priority: Streamlit secrets, then env var, then literal fallback
    # (Streamlit code passes st.secrets.get("GEMINI_API_KEY") to this via env)
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("API_KEY")
    if not api_key:
        raise RuntimeError("Missing GEMINI_API_KEY (or API_KEY) in environment/.env")
    return os.getenv("GEMINI_API_KEY", api_key)


# -----------------------------
# NORMALIZATION HELPERS
# -----------------------------
def normalize_budget_tier_ui(tier_ui: str) -> str:
    """
    Map UI choices ('Cheap', 'Middle', 'Expensive') to internal: 'budget'|'mid'|'high'
    """
    t = (tier_ui or "").strip().lower()
    if t in {"cheap", "budget", "low", "cheap "}:
        return "budget"
    if t in {"middle", "mid", "medium"}:
        return "mid"
    if t in {"expensive", "high", "luxury"}:
        return "high"
    return "mid"


# Map your UI activity labels -> Tier2 key_activity_categories terms
_ACTIVITY_MAP = {
    "beaches": "beaches",
    "hiking": "hiking",
    "nature & wildlife": "nature",
    "city breaks": "architecture",   # proxy; could also be "culture"
    "museums & culture": "museums",
    "food & wine": "food",
    "nightlife": "nightlife",
    "winter sports": "winter sports",
    "road trips": "road trips",
    "diving/snorkeling": "diving/snorkeling",
    "wellness/spas": "wellness",
}

def normalize_activities(ui_activities: List[str]) -> List[str]:
    out = []
    for a in ui_activities or []:
        k = _ACTIVITY_MAP.get(a.strip().lower())
        if k:
            out.append(k)
    return sorted(set(out))


# -----------------------------
# DATA LOADING
# -----------------------------
def load_countries(json_dir: Path = JSON_DIR) -> List[Dict[str, Any]]:
    countries = []
    for p in sorted(json_dir.glob("*.json")):
        try:
            with p.open("r", encoding="utf-8") as f:
                data = json.load(f)
                if "country" not in data:
                    data["country"] = p.stem
                countries.append(data)
        except Exception as e:
            # non-fatal: skip malformed
            print(f"Skipping {p.name}: {e}")
    return countries


def get_safe(d: Dict[str, Any], path: List[str], default=None):
    cur = d
    for k in path:
        if not isinstance(cur, dict) or k not in cur:
            return default
        cur = cur[k]
    return cur


def avg_range(r: List[float]) -> float:
    if not r or not isinstance(r, list):
        return math.inf
    vals = [v for v in r if isinstance(v, (int, float))]
    if not vals:
        return math.inf
    return sum(vals) / len(vals)


def overlap_score(a: List[str], b: List[str]) -> float:
    if not a or not b:
        return 0.0
    aset = {x.strip().lower() for x in a}
    bset = {x.strip().lower() for x in b}
    inter = aset.intersection(bset)
    return len(inter) / max(1, len(aset))


# -----------------------------
# SCORING
# -----------------------------
def compute_budget_score(costs: Dict[str, Any], user_tier: str) -> float:
    """
    Converts cost proximity to a normalized preference score (higher is better).
    Uses accommodation + meals midpoints.
    """
    acc_budget = avg_range(get_safe(costs, ["accommodation_eur", "budget_hostel_range"], []))
    acc_mid = avg_range(get_safe(costs, ["accommodation_eur", "mid_range_hotel_range"], []))
    meal_cheap = avg_range(get_safe(costs, ["meals_eur", "cheap_local_meal_range"], []))
    meal_mid2 = avg_range(get_safe(costs, ["meals_eur", "mid_range_restaurant_for_two_range"], []))

    if math.isinf(acc_budget) and math.isinf(acc_mid) and math.isinf(meal_cheap) and math.isinf(meal_mid2):
        return 0.5  # unknown → neutral

    if user_tier == "budget":
        target = min(acc_budget, acc_mid if math.isfinite(acc_mid) else math.inf) + (meal_cheap if math.isfinite(meal_cheap) else 0)
    elif user_tier == "mid":
        target = (acc_mid if math.isfinite(acc_mid) else acc_budget) + (meal_mid2 if math.isfinite(meal_mid2) else (meal_cheap if math.isfinite(meal_cheap) else 0))
    else:  # high
        target = (acc_mid if math.isfinite(acc_mid) else acc_budget) * 1.2  # tolerant

    # Transform: lower € → higher score. Use smooth inverse.
    return 1.0 / max(1e-6, target)


def compute_safety_score(country: Dict[str, Any]) -> float:
    petty = get_safe(country, ["tier1", "safety_and_security", "petty_theft_rate"], None)
    violent = get_safe(country, ["tier1", "safety_and_security", "violent_crime_rate"], None)
    perception = get_safe(country, ["tier1", "safety_and_security", "safety_perception_score"], None)
    solo = get_safe(country, ["tier2", "traveler_experience", "solo_travel_safety_score"], None)

    parts = []
    if isinstance(perception, (int, float)):
        parts.append(perception / 10.0)
    if isinstance(solo, (int, float)):
        parts.append(solo / 10.0)
    if isinstance(petty, (int, float)):
        parts.append(1.0 / (1.0 + petty))
    if isinstance(violent, (int, float)):
        parts.append(1.0 / (1.0 + 3.0 * violent))
    return sum(parts) / len(parts) if parts else 0.5


def compute_month_score(country: Dict[str, Any], month: str) -> float:
    best = get_safe(country, ["tier1", "weather_and_climate", "best_months_to_visit"], []) or []
    if not best:
        return 0.6  # neutral-ish when unknown
    return 1.0 if month and month in best else 0.5


def pre_score_country(country: Dict[str, Any], prefs: Dict[str, Any]) -> float:
    name = country.get("country", "")
    if name in prefs["visited_countries"] or (prefs["home_country"] and name.lower() == prefs["home_country"].lower()):
        return -1.0  # exclude

    # Activities overlap
    keys = get_safe(country, ["tier2", "traveler_experience", "key_activity_categories"], []) or []
    act = overlap_score(prefs["activities_norm"], keys)

    # Budget alignment
    costs = get_safe(country, ["tier1", "costs_and_budgeting"], {}) or {}
    budget_alignment = compute_budget_score(costs, prefs["budget_tier_norm"])

    # Month fit
    mscore = compute_month_score(country, prefs["travel_month"])

    # Safety
    ss = compute_safety_score(country)

    # Soft continent nudge (we don't have continent in data; keep it gentle)
    continent_bonus = 0.05 if prefs.get("continent") else 0.0

    # Weighted sum
    score = (0.40 * act) + (0.25 * mscore) + (0.20 * ss) + (0.15 * budget_alignment) + continent_bonus
    return score


def summarize_for_prompt(country: Dict[str, Any]) -> Dict[str, Any]:
    name = country.get("country", "")
    best_months = get_safe(country, ["tier1", "weather_and_climate", "best_months_to_visit"], []) or []
    activities = get_safe(country, ["tier2", "traveler_experience", "key_activity_categories"], []) or []
    safety = get_safe(country, ["tier1", "safety_and_security", "summary"], "")
    solo = get_safe(country, ["tier2", "traveler_experience", "solo_travel_safety_score"], None)
    lgbtq = get_safe(country, ["tier2", "traveler_experience", "lgbtq_safety_score"], None)
    costs = get_safe(country, ["tier1", "costs_and_budgeting"], {}) or {}
    acc_budget = avg_range(costs.get("accommodation_eur", {}).get("budget_hostel_range", []))
    acc_mid = avg_range(costs.get("accommodation_eur", {}).get("mid_range_hotel_range", []))
    cheap_meal = avg_range(costs.get("meals_eur", {}).get("cheap_local_meal_range", []))
    mid_meal = avg_range(costs.get("meals_eur", {}).get("mid_range_restaurant_for_two_range", []))

    return {
        "country": name,
        "best_months": best_months,
        "activities": activities,
        "safety_blurb": safety,
        "solo_safety_score_10": solo,
        "lgbtq_safety_score_10": lgbtq,
        "approx_costs_eur": {
            "budget_accommodation_avg": None if math.isinf(acc_budget) else round(acc_budget, 2),
            "mid_accommodation_avg": None if math.isinf(acc_mid) else round(acc_mid, 2),
            "cheap_meal_avg": None if math.isinf(cheap_meal) else round(cheap_meal, 2),
            "mid_meal_avg_for_two": None if math.isinf(mid_meal) else round(mid_meal, 2),
        },
    }


# -----------------------------
# LLM PROMPT + CALL
# -----------------------------
def build_prompt(user_prefs: Dict[str, Any], candidates: List[Dict[str, Any]]) -> str:
    return f"""
You are a travel planner. Rank the best 5 destinations for this traveler and explain briefly why each is a good fit.

Traveler profile:
- Travel month: {user_prefs['travel_month']}
- Preferred activities: {", ".join(user_prefs['activities_norm']) or "n/a"}
- Preferred continent (soft preference): {user_prefs.get('continent') or "any"}
- Exclude visited countries: {", ".join(user_prefs['visited_countries']) or "none"}
- Home country (avoid recommending): {user_prefs['home_country'] or "n/a"}
- Budget tier: {user_prefs['budget_tier_norm']} (budget ~ cheap, mid ~ comfortable, high ~ flexible)

Country data (JSON, summarized):
{json.dumps(candidates, ensure_ascii=False, indent=2)}

Return EXACTLY this JSON schema, nothing else (no markdown, no prose):
{{
  "top_5": [
    {{
      "country": "Name",
      "rank": 1,
      "fit_reasons": ["short reason 1", "short reason 2"],
      "when_and_what": "1 short sentence linking the month & activities",
      "budget_note": "short phrase about affordability (budget/mid/high)",
      "watchouts": "optional concise caution (safety/visa/seasonality) or empty string"
    }}
  ]
}}
Keep reasons short and non-repetitive. Prioritize month fit, activity overlap, budget fit, and basic safety.
"""


def call_gemini(candidates_for_llm: List[Dict[str, Any]], user_prefs: Dict[str, Any]) -> Dict[str, Any]:
    client = genai.Client(api_key=_get_api_key())
    prompt = build_prompt(user_prefs, candidates_for_llm)
    resp = client.models.generate_content(model=MODEL_NAME, contents=prompt)
    text = getattr(resp, "text", None)
    if not text:
        # fallback path if SDK shape differs
        text = (getattr(resp, "candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text"))
    if not text:
        raise RuntimeError("Empty response from Gemini.")

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            return json.loads(text[start:end+1])
        raise


# -----------------------------
# PUBLIC ENTRYPOINT
# -----------------------------
def recommend_top5(
    travel_month: str,
    activities_ui: List[str],
    continent: str,
    visited_countries: List[str],
    home_country: str,
    budget_tier_ui: str,
    *,
    json_dir: Path = JSON_DIR,
    shortlist_size: int = 15,
) -> Dict[str, Any]:
    """
    Returns a dict:
    { "top_5": [ {country, rank, fit_reasons, when_and_what, budget_note, watchouts}, ... ] }
    """
    # Normalize prefs
    prefs = {
        "travel_month": (travel_month or "").strip(),
        "activities_norm": normalize_activities(activities_ui),
        "continent": (continent or "").strip(),
        "visited_countries": [c.strip() for c in (visited_countries or []) if c and c.strip()],
        "home_country": (home_country or "").strip(),
        "budget_tier_norm": normalize_budget_tier_ui(budget_tier_ui),
    }

    # Load data
    data = load_countries(json_dir)
    if not data:
        raise RuntimeError(f"No JSON files found in {json_dir.resolve()}")

    # Pre-score & shortlist
    scored: List[Tuple[float, Dict[str, Any]]] = []
    for c in data:
        s = pre_score_country(c, prefs)
        if s <= 0:
            continue
        scored.append((s, c))
    if not scored:
        # All filtered out → give a gentle fallback
        top5 = []
        return {"top_5": top5}

    scored.sort(key=lambda t: t[0], reverse=True)
    shortlist = [summarize_for_prompt(c) for _, c in scored[:shortlist_size]]

    # Call Gemini
    try:
        result = call_gemini(shortlist, prefs)
        # basic shape guard
        if "top_5" not in result or not isinstance(result["top_5"], list):
            raise ValueError("Unexpected LLM shape.")
        return result
    except Exception as e:
        # Heuristic fallback (LLM failed): take first 5 scored and craft tiny reasons
        fallback = []
        for rank, (_, c) in enumerate(scored[:5], start=1):
            summ = summarize_for_prompt(c)
            fallback.append({
                "country": summ["country"],
                "rank": rank,
                "fit_reasons": [
                    "Matches several of your interests",
                    "Timing looks favorable" if prefs["travel_month"] in (summ.get("best_months") or []) else "Acceptable in your month",
                ],
                "when_and_what": f"{prefs['travel_month']}: {', '.join(summ.get('activities') or [])[:60]}",
                "budget_note": {"budget": "budget-friendly", "mid": "fits mid-range", "high": "flexible costs"}.get(prefs["budget_tier_norm"], "fits your budget"),
                "watchouts": (summ.get("safety_blurb") or "")[:120]
            })
        return {"top_5": fallback}
