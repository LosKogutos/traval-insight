# app.py
import os
import streamlit as st
from datetime import datetime
from pathlib import Path

from recommender import recommend_top5

st.set_page_config(page_title="Holiday Preference Picker", page_icon="🌍", layout="centered")

st.title("🌍 Holiday Preference Picker")

# --- Data --------------------------------------------------------------------
MONTHS = [
    "January","February","March","April","May","June",
    "July","August","September","October","November","December"
]

ACTIVITY_OPTIONS = [
    "Beaches", "Hiking", "Nature & Wildlife", "City Breaks",
    "Museums & Culture", "Food & Wine", "Nightlife", "Winter Sports",
    "Road Trips", "Diving/Snorkeling", "Wellness/Spas"
]

CONTINENT_OPTIONS = ["Asia", "Europe"]

COUNTRIES_BY_CONTINENT = {
    "Asia": [
        "Japan", "South Korea", "Thailand", "Vietnam", "Indonesia",
        "Malaysia", "Singapore", "Philippines", "India", "Sri Lanka",
        "Nepal", "Laos", "Cambodia", "China"
    ],
    "Europe": [
        "Portugal", "Spain", "France", "Italy", "Germany",
        "Netherlands", "Belgium", "Switzerland", "Austria", "Poland",
        "Czechia", "Hungary", "Greece", "Croatia", "Norway", "Sweden"
    ],
}

BUDGET_TIERS = ["Cheap", "Middle", "Expensive"]

# --- Sidebar: Config ---------------------------------------------------------
with st.sidebar:
    st.header("Setup")
    st.write("Your country JSON files should be in: `./countries_json/`")
    api_key = st.text_input(
        "Gemini API Key",
        type="password",
        help="If empty, the app will use the GEMINI_API_KEY environment variable."
    )
    if api_key:
        os.environ["GEMINI_API_KEY"] = api_key  # used by recommender

    st.caption("Model: gemini-2.5-flash • Data: Tier 1/2 schema")

# --- UI ----------------------------------------------------------------------
st.subheader("Your basics")

# 1) When you want to go (month)
default_month = MONTHS[datetime.now().month - 1]
travel_month = st.selectbox("When do you want to go? (month)", MONTHS, index=MONTHS.index(default_month))

# 2) Activities of interest
activities = st.multiselect(
    "What activities are you interested in?",
    ACTIVITY_OPTIONS,
    placeholder="Pick one or more"
)

# 3) Continent
continent = st.selectbox("Which continent do you want to visit?", CONTINENT_OPTIONS)

# 4) Countries already visited in that continent
visited_options = COUNTRIES_BY_CONTINENT.get(continent, [])
visited_countries = st.multiselect(
    f"Countries you’ve already visited in {continent}",
    visited_options,
    placeholder=f"Select visited countries in {continent} (optional)"
)

# Optional: home country (helps interpret budget ‘relative to home’)
home_country = st.text_input("Your home country (optional, for budget context)", value="")

# 5) Budget (relative to your home)
budget_tier = st.radio(
    "Your budget range (relative to your home cost level)",
    BUDGET_TIERS,
    horizontal=True,
    index=1  # default to 'Middle'
)

st.divider()

# --- Run button --------------------------------------------------------------
col1, col2 = st.columns([1, 2])
with col1:
    go = st.button("🔎 Find my Top 5", type="primary")
with col2:
    show_raw = st.toggle("Show raw JSON output", value=False)

# --- Results -----------------------------------------------------------------
if go:
    with st.spinner("Scoring destinations and asking Gemini..."):
        try:
            result = recommend_top5(
                travel_month=travel_month,
                activities_ui=activities,
                continent=continent,
                visited_countries=visited_countries,
                home_country=home_country,
                budget_tier_ui=budget_tier,
                json_dir=Path("./countries_json"),
            )
        except Exception as e:
            st.error(f"Failed to generate recommendations: {e}")
            st.stop()

    top = result.get("top_5", [])
    if not top:
        st.warning("No recommendations could be generated with the current filters.")
    else:
        st.subheader("🏆 Your Top 5 Destinations")
        for item in sorted(top, key=lambda x: x.get("rank", 9999)):
            with st.container(border=True):
                st.markdown(f"### {item.get('rank','?')}. {item.get('country','Unknown')}")
                reasons = item.get("fit_reasons", [])
                if reasons:
                    st.write("• " + " | ".join(reasons))
                if item.get("when_and_what"):
                    st.caption(item["when_and_what"])
                if item.get("budget_note"):
                    st.write(f"**Budget:** {item['budget_note']}")


        if show_raw:
            st.divider()
            st.markdown("**Raw JSON**")
            st.code(result, language="json")

# Footer hint
st.caption("Tip: paste your API key in the sidebar, and keep your country files up to date.")
