# Travel Insight — README

Interaktywna mapa, która pomaga szybko wybrać destynację: łączy dane „rdzeniowe” (granice państw, ISO, regiony, ludność/PKB) z naszymi **insightami turystycznymi** (bezpieczeństwo, warunki pogodowe, koszty, praktyczności) i pokazuje je w **popupie porównawczym 2-kolumnowym** (wybrany kraj vs Polska). Startupowa nawigacja i UX — gotowe na demo.

---

## Demo features (co działa)

- **Mapa świata (Leaflet + OSM)** z ograniczeniami:
  - `maxBounds`, `minZoom`, `noWrap` — brak „uciekania” poza mapę i duplikacji kafelków.
  - Startowy widok ustawiony na **Polskę** (`setView([52.1, 19.4], 6)`).

- **Warstwa krajów (GeoJSON)**:
  - hover highlight, klik = otwarcie **dużego popupu** (scrollowalny, max 70vh).
  - popup otwierany **centralnie** na ekranie (nie nad punktem kliknięcia), bez auto-panów.

- **Kolorowanie krajów na starcie (overviewy)**:
  - **Czerwony**: `currently_dont_go === true`.
  - **Zielony**: bieżący miesiąc ∈ `best_months_to_visit` **i** `currently_dont_go === false`.
  - Inne: szary.
  - Dane z wielu plików kontynentalnych łączone **in-memory** po **ISO3**.

- **Popup szczegółowy (wybrany kraj vs Polska)**:
  - Nagłówki z Natural Earth (ISO2/3, regiony).
  - **Tier1/Tier2** (bezpieczeństwo, drogi, pogoda, koszty, SIM/waluta, infrastruktura, doświadczenie, indeksy).
  - **Porównywanie metryk**: chipy kolorowane (zielony = lepiej, czerwony = gorzej, szary = remis), wg sensownych reguł:
    - niższe lepsze (np. koszty, przestępczość, wypadki, climate risk),  
    - wyższe lepsze (np. perception, English, coverage, HDI),  
    - rankingi — **niższy rank lepszy** (peace/tourism rank).
  - Link do **Wikidata** kraju.

- **Lekka legenda w prawym górnym rogu** (przycisk „i” → panel z opisem kolorów i kryteriami).

---

## Stos technologiczny

- **Angular** (standalone components, `app.config.ts`, zoneless change detection).
- **Leaflet** (mapa + warstwy wektorowe).
- **OpenStreetMap** tiles (domyślny styl).
- **Natural Earth** Admin-0 Countries (GeoJSON) — metadane krajów.
- **Dane projektowe** w lokalnych JSON-ach (assets).

---

## Wymagania

- Node 18+ (zalecane 18/20 LTS)
- PNPM / NPM / Yarn — dowolny menedżer pakietów
- Klucza/sekretów brak (wszystko lokalnie, bez backendu)

---

## Szybki start

```bash
# 1) instalacja
pnpm i       # lub: npm i / yarn

# 2) dev server
pnpm start   # alias do: ng serve
# http://localhost:4200

# 3) production build
pnpm build
```

> Jeśli nie masz globalnie Angular CLI, korzystamy ze skryptów w `package.json` (lokalny `ng`).

---

## Struktura danych (assets)

Utrzymujemy **spójną konwencję ścieżek**; jeśli masz inną, popraw tylko URL-e w komponencie.

```
src/
  assets/
    # 1) Granice i metadane Natural Earth (po uproszczeniu w Mapshaper)
    ne_50m_admin_0_countries.json

    # 2) Dane szczegółowe per kraj — NAZWA = ISO3
    travel-insights/
      POL.json
      CHN.json
      USA.json
      ...

    # 3) Overwiewy per kontynent
    overviews/
      europe_overview.json
      asia_overview.json
      africa_overview.json
      north_america_overview.json
      oceania_overview.json
      south_america_overview.json   # (uwaga na literówki!)
```

### Natural Earth (GeoJSON)
- Każdy feature ma co najmniej: `properties.ADMIN/NAME`, `ISO_A2`, `ISO_A3`, `REGION_*`, `POP_EST`, `GDP_MD`, `WIKIDATAID`, `LABEL_X/Y`.
- Rekomendowany eksport: **110m/50m** → `-simplify` + `-filter-fields` aby zachować kluczowe pola.

### `travel-insights/{ISO3}.json`
- Struktura jak w przykładach z rozmowy (`tier1`, `tier2`…).
- W repo jest przykładowy zestaw; dokładanie kolejnych państw = dodanie pliku `ISO3.json`.

### `overviews/*_overview.json`
- Pole `countries[]`: `{ name, best_months_to_visit[], currently_dont_go }`.
- Po starcie wczytywane wszystkie pliki i łączone po ISO3 (mapowanie nazwy→ISO3 robimy na bazie Natural Earth).

---

## Jak to działa (w skrócie – komponent)

- **Init mapy**: `maxBounds`, `minZoom`, `noWrap`, start na **Polskę** (`setView([52.1, 19.4], 6)`).
- **Load NE** → budowa indeksów:
  - `countryPropsByIso3: Map<ISO3, props>`
  - `nameToIso3: Map<lowercased name, ISO3>`
- **Load overviewy** (`forkJoin`) → `overviewByIso3: Map<ISO3, overview>` → `applyOverviewStyling()`:
  - czerwony / zielony / szary wg reguł (zależnie od bieżącego miesiąca).
- **Warstwa krajów (L.geoJSON)**:
  - `style` startowe (szare wypełnienie),
  - `onEachFeature`:
    - `mouseover/mouseout` (grubsza ramka),
    - `click` → **standalone popup** w centrum ekranu, bez autopan.
      - najpierw nagłówki i „Loading…”
      - równolegle dociągamy `left = {ISO3}.json` + `right = POL.json`
      - render 2-kolumnowy: **porównawcze chipy** (kolor wg tego, która strona „wygrywa”).

- **Legenda**: custom `L.Control` (okrągły „i”) + panel z opisem.

---

## Konfiguracja / zmiany pod demo

- **Kraj referencyjny** (porównanie): w komponencie ustaw `'POL'` → można zmienić na kraj użytkownika.
- **Kolory**: `#2ecc71` (zielony), `#e74c3c` (czerwony) — łatwe do podmiany.
- **Maksymalna wysokość popupu**: `70vh` (klasa `travel-popup` / `center-popup`).
- **Centrowanie popupu pionowo**: po otwarciu mierzymy wysokość i przesuwamy kotwicę o `h/2`.

---

## Renamowanie plików do ISO3 (opcjonalny skrypt)

Jeśli masz pliki `Poland.json`, `United_States.json`, itd., użyj przygotowanego skryptu PowerShell do zmiany nazw na `POL.json`, `USA.json`, … (zob. `rename-to-iso3.ps1`).

```powershell
# test (dry-run)
.
ename-to-iso3.ps1

# wykonanie
.
ename-to-iso3.ps1 -Apply
```

---

## Źródła i licencje

- **Natural Earth**: public domain.  
- **OpenStreetMap tiles**: używamy publicznego OSM tile servera — pamiętaj o atrybucji (jest w mapie) i rozsądnym ruchu (demo OK).  
- Własne JSON-y: dane demonstracyjne na potrzeby hackathonu.

---

## Troubleshooting

- **404 na assets**: sprawdź `angular.json → assets`, restart `ng serve`, oraz **root-relative** ścieżki (`/assets/...` albo `new URL('assets/...', document.baseURI)`).
- **Popup wychodzi poza ekran**: upewnij się, że używasz **standalone `L.popup` + `autoPan:false`** i helpera do rekalkulacji pozycji (przesunięcie o `h/2`).
- **Kafelki „powielają się”**: `noWrap:true` w `tileLayer`, `worldCopyJump:false` w mapie.
- **Brak koloru kraju**: overview nie zmapował nazwy → sprawdź dopasowanie nazwy do ISO3 w logach (`console.warn`).

---

## Roadmap (po hackathonie)

- Filtrowanie/ważenie wskaźników (slider „co dla mnie ważne”).
- Wybór kraju referencyjnego (z geolokalizacji/ustawień).
- Cache’owanie danych i lazy-loading kontynentów.
- Chatbot „doradca” (preferencje → rekomendacje).
- Zewnętrzne API z aktualizacjami (advisories, meteo, kursy walut).

---

**Kontakt / autorzy**: 2-osobowy zespół (Python + .NET/Angular).  
Miłego testowania! 🚀

---

## AI Chatbot (Streamlit/Gemini) — stan obecny i integracja

W repo znajdują się 2 pliki Python, które tworzą prostą aplikację **AI-rekomendacji destynacji** na podstawie preferencji użytkownika. Ta część jest obecnie **oddzielnym POC-em**, ale **docelowo zostanie zintegrowana z główną aplikacją mapową** i będzie korzystać ze **wspólnego źródła danych**.

### Architektura POC (plik `app.py` + `recommender.py`)

- **`app.py` (Streamlit UI)**:
  - Formularz wyboru: miesiąc podróży, aktywności, kontynent, kraje już odwiedzone, kraj macierzysty, budżet.
  - Przycisk „Find my Top 5” uruchamia rekomendacje.
  - Wyświetla **Top 5** z krótkimi powodami, notką budżetową i „when & what”.
  - Obsługa klucza przez **ENV `GEMINI_API_KEY`** (lub w sidebarze).
- **`recommender.py` (logika)**:
  - Ładuje dane krajów z folderu `./countries_json/` (jeden JSON per kraj, zgodny z naszym **Tier1/Tier2**).
  - Wstępnie **skoruje** kraje na bazie dopasowania do aktywności, miesiąca, budżetu i bezpieczeństwa.
  - Tworzy shortlistę, a następnie woła **Gemini (`gemini-2.5-flash`)** z jasnym promptem i prosi o **czysty JSON** Top5.
  - Ma bezpieczne fallbacki: jeśli LLM zawiedzie, zwraca heurystyczne Top5.

### Dane — stan obecny vs. docelowy

- **Obecnie (na demo)**: dane krajów są **zrzutem z AI** do plików **JSON** i trzymane lokalnie:
  - dla mapy — w `src/assets/travel-insights/{ISO3}.json`,
  - dla chatbota — w `./countries_json/*.json`.
- **Docelowo**: jedno **wspólne źródło danych** w naszym **serwisie .NET** (API), z zapisem w **PostgreSQL**. Aplikacja mapowa i chatbot będą korzystać z **tych samych „żywych” danych** (bez duplikacji i ręcznych zrzutów).

### Jak uruchomić POC chatbota lokalnie

Wymagane:
- Python 3.10+
- `streamlit`
- klient GenAI Google (`google-genai`)

Przykładowa instalacja i start:

```bash
# w katalogu z app.py/recommender.py
python -m venv .venv && source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install streamlit google-genai

# ustaw klucz (lub wpisz w sidebarze po starcie)
export GEMINI_API_KEY=YOUR_KEY_HERE  # Windows PowerShell: $env:GEMINI_API_KEY="YOUR_KEY_HERE"

# uruchom aplikację
streamlit run app.py
# http://localhost:8501
```

> Jeśli folder `./countries_json` jest pusty, wgraj tam kilka plików zgodnych z naszym schematem (jak w `src/assets/travel-insights/{ISO3}.json`).

### Plan integracji z aplikacją mapową

1. **Unifikacja schematu** danych (Tier1/Tier2) i **ISO3** jako klucza.
2. **Backend .NET + PostgreSQL**: endpointy do CRUD i query (np. filtrowanie po miesiącu/aktywnościach).
3. **Mapa Angular**: pobiera szczegóły kraju z API (zamiast z `assets`), kolorowanie z overviewów w czasie rzeczywistym.
4. **Chatbot**: ten sam backend jako źródło danych + LLM do finalnego sortowania i „reasonów”.
5. **Personalizacja**: zapisywanie preferencji użytkownika i kraju-referencji (np. domyślnie kraj użytkownika zamiast POL).
