# Travel Insight 🌍

**Cel:** Pomóc podróżnym szybko wybrać destynację dzięki połączeniu interaktywnej mapy i AI, które personalizują rekomendacje na podstawie preferencji użytkownika.

---

## Co zobaczysz w demo (core value)

- **Mapa świata** z natychmiastową oceną krajów:
  - **Zielony** – aktualnie dobry czas na wyjazd (pogoda/otwartość atrakcji).
  - **Czerwony** – „nie jedź teraz” (ostrzeżenia, poważne ryzyka).
  - Kliknięcie kraju otwiera **popup porównawczy** (kraj vs. Polska) z kluczowymi wskaźnikami (bezpieczeństwo, koszty, infrastruktura, indeksy).
  - Metryki są **porównane** i kolorowane (lepiej/gorzej) dla szybkiego odczytu.
- **AI Recommender (POC)** – prosty formularz (miesiąc, aktywności, budżet) → **Top 5** kierunków z krótkimi powodami.

**Wartość:** jedno miejsce do wstępnego wyboru kierunku – szybciej, czytelniej, kontekstowo.

---

## Skąd dane? (stan obecny vs docelowy)

- **Obecnie (demo):** pracujemy na **snapshotach** danych wygenerowanych z AI i zapisanych w JSON (w projekcie). Źródło AI na podstawie rzetelnych publicznych data providerów typu ONZ.
- **Docelowo (prod):**
  - Dane będą **generowane/odświeżane „live”** z AI (i innych źródeł), a następnie **materializowane** w naszej bazie **PostgreSQL** poprzez **serwis .NET**. Python posłuży do data computing'u. 
  - Zarówno mapa, jak i AI rekomendacje będą korzystały ze **wspólnego, spójnego API** (bez dublowania plików).

---

## Jak uruchomić (skrót)

### A) Aplikacja mapowa (Angular)
```bash
npm i        # lub pnpm i / yarn
npm start    # ng serve → http://localhost:4200
```
W public znajdują się:
- `ne_50m_admin_0_countries.json` (granice + metadane krajów - źródło https://www.naturalearthdata.com/),
- `public/travel-insights/{ISO3}.json` (szczegóły krajów – snapshot - źródło AI na podstawie rzetelnych publicznych data providerów typu ONZ),
- `public/overviews/*_overview.json` (kolorowanie: zielony/czerwony - na podstawie tych samych danych co wyżej).

### B) AI Recommender (POC, Streamlit)
```bash
# wymagane: Python 3.10+
pip install streamlit google-genai
export GEMINI_API_KEY=YOUR_KEY   # Windows: $env:GEMINI_API_KEY="YOUR_KEY"
streamlit run app.py             # http://localhost:8501
```
Formularz → **Top 5** propozycji. Wersja POC; w produkcji będzie to moduł wpięty w aplikację mapową i zasilany tym samym API.

---

## Tech (krótko)

- **Frontend:** Angular + Leaflet + OSM tiles
- **Dane mapowe:** Natural Earth (Admin-0)
- **AI POC:** Streamlit + Gemini (google-genai)
- **Docelowo:** .NET API + PostgreSQL (wspólna warstwa danych dla mapy i AI) na potrzeby materializacji danych oraz aktualne rozwiązania angualar + leaflet do prezentacji oraz streamlit + gemini do data computing'u

---

## Dlaczego to ma sens?

- Redukujemy czas researchu (jeden ekran, porównania wprost).
- Zwiększamy pewność decyzji (kontekst: Twój kraj vs. nowy cel; kolory i chipy pokazują **co** i **dlaczego**).
- AI pomaga odkryć miejsca, o których użytkownik nie pomyślał – na podstawie **jego preferencji**, a nie list „top 10”.

---

## Roadmap (po demo)

- Wspólne API (.NET) + PostgreSQL → rezygnacja ze „snapshotów” JSON.
- Rekomendacje AI bezpośrednio w popupie mapy (personalizacja in-place).
- Filtry/ważenie wskaźników, kraj referencyjny wg użytkownika, alerty (advisories).
