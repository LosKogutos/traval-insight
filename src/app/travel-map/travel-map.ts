import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as L from 'leaflet';
import { Observable, catchError, from, map, of } from 'rxjs';
import { forkJoin } from 'rxjs';

@Component({
  selector: 'app-travel-map',
  standalone: true,
  template: `<div #map id="map"></div>`,
  styles: [`
    :host { display:block; height:100%; }
    #map { height:100%; width:100%; }
  `]
})
export class TravelMapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('map', { static: true }) mapEl!: ElementRef<HTMLDivElement>;
  private http = inject(HttpClient);

  private map!: L.Map;
  private countriesLayer!: L.GeoJSON;

  // 1) Formatery (PL locale, spoko też dla EN — lub podmień 'pl-PL' na inne)
  private readonly intFmt = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
  private readonly gdpFmt = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });

  private countryPropsByIso3 = new Map<string, NEProps>();

  private nameToIso3 = new Map<string, string>();              // "Poland" -> "POL"
  private overviewByIso3 = new Map<string, OverviewCountry>(); // "POL"   -> { ... }
  private overviewAll: OverviewCountry[] = [];

  private legendButtonControl?: L.Control;
  private legendBoxControl?: L.Control;
  private legendOpen = false;

  ngAfterViewInit(): void {
    this.map = L.map(this.mapEl.nativeElement, { worldCopyJump: true })
      .setView([20, 0], 2);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(this.map);

    this.addLegendControls();

    this.http.get<GeoJSON.FeatureCollection>('/ne_50m_admin_0_countries.json')
      .subscribe(world => {
        (world.features as any[]).forEach(f => {
          const iso = (f.properties?.ISO_A3 ?? '').toUpperCase();
          if (iso) this.countryPropsByIso3.set(iso, f.properties);
        });

        (this.nameToIso3.clear(), this.countryPropsByIso3.forEach((props, iso) => {
          const names = [
            props.NAME_EN, props.ADMIN, props.NAME_LONG, props.NAME,
            // popularne aliasy/skrótowce – im więcej tym lepiej:
            (props as any).BRK_NAME, (props as any).ABBREV
          ].filter(Boolean) as string[];

          names.forEach(n => this.nameToIso3.set(n.toLowerCase(), iso));
        }));

        this.loadAllOverviews().subscribe(() => {
          this.applyOverviewStyling();
        });

        this.countriesLayer = L.geoJSON(world, {
          style: () => ({
            color: '#333',
            weight: 0.8,
            fillOpacity: 0.8,
            fillColor: '#e0e0e0'
          }),
          onEachFeature: (feature: any, layer) => {
            layer.on('click', (e: L.LeafletMouseEvent) => {
              const props: NEProps = feature?.properties ?? {};
              const iso3 = (props.ISO_A3 ?? '').toUpperCase();

              const headerLeft = this.buildHeaderHtml(props);

              // nagłówek PL z Natural Earth (jeśli brak – prosty fallback)
              const plProps = this.countryPropsByIso3.get('POL') ?? { NAME_EN: 'Poland', ISO_A3: 'POL', ISO_A2: 'PL', ISO_N3: '616' };
              const headerRight = this.buildHeaderHtml(plProps);

              // 1) Otwórz popup od razu z dwoma kolumnami w trybie "Loading…"
              const initialHtml = this.buildCompareHtml(headerLeft, undefined, headerRight, undefined);
              const popup = L.popup({ maxWidth: 980, closeButton: true, className: 'travel-popup' })
                .setLatLng(e.latlng)
                .setContent(initialHtml)
                .openOn(this.map);

              // 2) Równolegle dociągnij dane klikniętego kraju + Polski (POL.json)
              const left$ = this.fetchCountryDetailsByIso3(iso3);
              const right$ = this.fetchCountryDetailsByIso3('POL');

              forkJoin([left$, right$]).subscribe({
                next: ([leftApi, rightApi]) => {
                  popup.setContent(this.buildCompareHtml(headerLeft, leftApi, headerRight, rightApi));
                },
                error: () => {
                  forkJoin({
                    left: left$.pipe(), right: right$.pipe()
                  }).subscribe({
                    next: ({ left, right }) => {
                      popup.setContent(this.buildCompareHtml(headerLeft, left, headerRight, right));
                    },
                    error: () => {
                      popup.setContent(this.buildCompareHtml(headerLeft, undefined, headerRight, undefined)
                        .replace('Loading…', 'Błąd ładowania danych'));
                    }
                  });
                }
              });
            });

            layer.on('mouseover', (e: any) => (e.target as L.Path).setStyle({ weight: 2, color: '#000' }));
            layer.on('mouseout', (e: any) => (e.target as L.Path).setStyle({ weight: 0.8, color: '#333' }));
          }
        }).addTo(this.map);
      });
  }

  private buildCompareHtml(
    leftHeaderHtml: string, leftApi?: CountryApi,
    rightHeaderHtml?: string, rightApi?: CountryApi
  ): string {
    const left = `
    <div style="border:1px solid #e5e7eb;border-radius:12px;padding:10px;background:#fff;">
      ${leftHeaderHtml}
      ${leftApi ? this.buildApiHtml(leftApi) : `
        <div style="margin-top:10px;padding:10px;border:1px dashed #e5e7eb;border-radius:8px;background:#fcfcfc;font-size:13px;">
          Loading…
        </div>
      `}
    </div>
  `;

    const right = `
    <div style="border:1px solid #e5e7eb;border-radius:12px;padding:10px;background:#fff;">
      ${rightHeaderHtml ?? `
        <div style="font-weight:600;margin-bottom:6px;">Poland</div>
      `}
      ${rightApi ? this.buildApiHtml(rightApi) : `
        <div style="margin-top:10px;padding:10px;border:1px dashed #e5e7eb;border-radius:8px;background:#fcfcfc;font-size:13px;">
          Loading…
        </div>
      `}
    </div>
  `;

    // 2-kolumnowy grid, responsywnie składa się do jednej kolumny przy wąskim oknie
    return `
    <div style="min-width:600px; max-width:900px; font-family:system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px; align-items:start;">
        <div>
          <div style="font-size:12px;color:#6b7280;margin:0 0 6px 2px;">Wybrany kraj</div>
          ${left}
        </div>
        <div>
          <div style="font-size:12px;color:#6b7280;margin:0 0 6px 2px;">Porównanie (Polska)</div>
          ${right}
        </div>
      </div>
    </div>
  `;
  }

  private loadJsonOrNull<T>(url: string): Observable<T | null> {
    const abs = new URL(url, document.baseURI).toString();
    return from(fetch(abs).then(r => r.ok ? r.json() : null)).pipe(
      catchError(() => of(null))
    );
  }

  private fetchCountryDetailsByIso3(iso3?: string): Observable<CountryApi> {
    if (!iso3) {
      return from(Promise.reject(new Error('Missing ISO3')));
    }
    const url = new URL(`travel-insights/${iso3.toUpperCase()}.json`, document.baseURI).toString();

    return from(
      fetch(url).then(r => {
        if (!r.ok) throw new Error(`Failed to load ${url}: ${r.status} ${r.statusText}`);
        return r.json() as Promise<CountryApi>;
      })
    );
  }

  private loadAllOverviews(): Observable<void> {
    const urls = [
      'travel-overview/africa_overview.json',
      'travel-overview/asia_overview.json',
      'travel-overview/europe_overview.json',
      'travel-overview/north_america_overview.json',
      'travel-overview/oceania_overview.json',
      'travel-overview/south_america_overview.json',
    ];

    const reqs = urls.map(u => this.loadJsonOrNull<OverviewFile>(u));
    return forkJoin(reqs).pipe(
      map(files => {
        this.overviewAll = [];
        this.overviewByIso3.clear();

        files.filter(Boolean).forEach(file => {
          file!.countries.forEach(c => {
            this.overviewAll.push(c);
            const iso = this.nameToIso3.get((c.name || '').toLowerCase());
            if (iso) {
              // jeśli pojawi się duplikat kontynentalny – ostatni wygrywa (OK na hackathon)
              this.overviewByIso3.set(iso, c);
            } else {
              // brak dopasowania nazwy – zostawiamy ślad w konsoli
              console.warn('[overview] no ISO match for', c.name);
            }
          });
        });
      })
    );
  }

  // 2) Helper: bezpieczne pobieranie nazwy w PL/EN z fallbackiem
  private localizedName(p: NEProps): string {
    return (
      p.NAME_PL ??
      p.NAME_EN ??
      p.NAME_LONG ??
      p.ADMIN ??
      p.NAME ??
      'Unknown'
    );
  }

  private currentMonthName(): string {
    return new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date());
  }

  // kolor na podstawie overview + reguł
  private colorForIso3(iso3: string): string {
    const ov = this.overviewByIso3.get(iso3);
    if (!ov) return '#e0e0e0'; // brak danych -> szary

    if (ov.currently_dont_go) return '#e74c3c'; // czerwony

    const month = this.currentMonthName();
    const list = ov.best_months_to_visit ?? [];
    if (!ov.currently_dont_go && list.includes(month)) return '#2ecc71'; // zielony

    return '#e0e0e0'; // default: szary
  }

  // zastosuj kolorowanie do istniejącej warstwy krajów
  private applyOverviewStyling(): void {
    if (!this.countriesLayer) return;
    this.countriesLayer.eachLayer((layer: any) => {
      const f = layer.feature as any;
      const iso3 = (f?.properties?.ISO_A3 ?? '').toUpperCase();
      const fill = this.colorForIso3(iso3);
      (layer as L.Path).setStyle({ fillColor: fill });
    });
  }

  // 4) Główny generator HTML popupu
  private addLegendControls() {
    // 1) przycisk
    const Btn = L.Control.extend({
      onAdd: () => {
        const container = L.DomUtil.create('div', 'leaflet-control ti-legend-btn');
        const btn = L.DomUtil.create('button', '', container);
        btn.setAttribute('type', 'button');
        btn.setAttribute('title', 'Show color meaning');
        btn.innerText = 'i';
        // nie przepuszczaj scrolli/klików do mapy
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        btn.addEventListener('click', () => this.toggleLegend());
        return container;
      },
      onRemove: () => { }
    });
    this.legendButtonControl = new Btn({ position: 'topright' }).addTo(this.map);

    // 2) box (tworzymy, ale nie dodajemy jeszcze do mapy)
    const Box = L.Control.extend({
      onAdd: () => {
        const container = L.DomUtil.create('div', 'leaflet-control ti-legend-box');
        container.innerHTML = this.buildLegendHtml();
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        return container;
      },
      onRemove: () => { }
    });
    this.legendBoxControl = new Box({ position: 'topright' });
  }

  private toggleLegend() {
    if (!this.legendBoxControl) return;
    if (this.legendOpen) {
      this.legendBoxControl.remove();
    } else {
      this.legendBoxControl.addTo(this.map);
    }
    this.legendOpen = !this.legendOpen;
  }

  private buildLegendHtml(): string {
    // Dopasowane do Twojego kolorowania: Green = recommended now, Red = don't go
    return `
    <div class="ti-legend-content">
      <div class="ti-legend-section">
        <h4><span class="ti-legend-chip" style="background:#2ecc71"></span>Green — Recommended now</h4>
        <div>A country is recommended to visit when currently the weather is most comfortable and the country is easiest and most enjoyable to explore, even if that coincides with higher visitor numbers or prices.</div>
        <div style="margin-top:6px;"><b>Criteria</b></div>
        <ul>
          <li>Pleasant Climate – Mild or warm temperatures, low humidity, and minimal rainfall or storm risk.</li>
          <li>Full Accessibility – Tourist attractions, transport, accommodations, and natural areas are open and fully operational.</li>
          <li>Vibrant Experience – The destination is active, scenic, and culturally engaging; typically coinciding with the peak season.</li>
          <li>Avoidance of Negative Conditions – Excludes months with extreme heat, monsoon, snowstorms, natural disasters, or significant service closures.</li>
        </ul>
      </div>

      <div class="ti-legend-section">
        <h4><span class="ti-legend-chip" style="background:#e74c3c"></span>Red — Don’t go</h4>
        <div>A country is marked as “don’t go” when there’s a clear, credible reason that it’s unsafe or heavily disrupted for travelers at the moment.</div>
        <div style="margin-top:6px;"><b>Criteria</b></div>
        <ul>
          <li>Armed conflict or war</li>
          <li>Severe political unrest or widespread violence</li>
          <li>Major natural disaster impacts (earthquakes, hurricanes, wildfires, flooding)</li>
          <li>Severe health risks or epidemics</li>
          <li>Official “Do Not Travel” advisories issued by multiple national governments</li>
        </ul>
      </div>

      <div class="ti-legend-note">
        Colors are indicative and generalized at country level; regional differences may apply.
      </div>
    </div>
  `;
  }

  private buildHeaderHtml(p: NEProps): string {
    const name = this.localizedName(p);
    const isoA3 = p.ISO_A3 ?? '—', isoA2 = p.ISO_A2 ?? '—', isoN3 = p.ISO_N3 ?? '—';
    const region = p.CONTINENT ?? '—', run = p.REGION_UN ?? '—', sub = p.SUBREGION ?? '—';
    const pop = (p.POP_EST != null) ? `${this.intFmt.format(p.POP_EST)}${p.POP_YEAR ? ` (${p.POP_YEAR})` : ''}` : '—';
    const gdp = (p.GDP_MD != null) ? `${this.intFmt.format(p.GDP_MD)} mln USD${p.GDP_YEAR ? ` (${p.GDP_YEAR})` : ''}` : '—';
    const inc = p.INCOME_GRP ?? '—';
    const wiki = this.wikiUrl(p);

    return `
    <div style="min-width:280px;max-width:360px;font-family:system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif;line-height:1.28;">
      <div style="margin-bottom:8px;">
        <div style="font-size:16px;font-weight:700;margin-bottom:2px;">${this.escapeHtml(name)}</div>
        <div style="font-size:12px;color:#666;">
          <span style="margin-right:8px;"><b>ISO3:</b> ${this.escapeHtml(isoA3)}</span>
          <span style="margin-right:8px;"><b>ISO2:</b> ${this.escapeHtml(isoA2)}</span>
          <span><b>ISO N3:</b> ${this.escapeHtml(isoN3)}</span>
        </div>
      </div>

      ${wiki ? `<div style="margin-top:8px;font-size:12px;">
        <a href="${this.escapeAttr(wiki)}" target="_blank" rel="noopener noreferrer">Więcej informacji (Wikidata)</a>
      </div>` : ''}
    </div>
  `;
  }

  private buildApiHtml(api: CountryApi): string {
    const t1 = api.tier1 ?? {};
    const t2 = api.tier2 ?? {};

    const s = t1.safety_and_security ?? {};
    const r = t1.road_safety ?? {};
    const w = t1.weather_and_climate ?? {};
    const c = t1.costs_and_budgeting ?? {};
    const tp = t1.travel_practicalities ?? {};

    const bestMonths = (w.best_months_to_visit ?? []).map(m => this.pill(m)).join('') || '—';

    // koszty
    const hostel = this.eurRange(c.accommodation_eur?.budget_hostel_range);
    const hotel = this.eurRange(c.accommodation_eur?.mid_range_hotel_range);
    const meal = this.eurRange(c.meals_eur?.cheap_local_meal_range);
    const dinner = this.eurRange(c.meals_eur?.mid_range_restaurant_for_two_range);
    const urban = this.eur(c.public_transport_eur?.urban_ticket);
    const inter = this.eurRange(c.public_transport_eur?.intercity_ticket_range);
    const taxi = this.eurRange(c.taxi_uber_15min_range_eur);

    // tier2
    const t2c = t2.costs_and_budgeting ?? {};
    const t2tp = t2.travel_practicalities ?? {};
    const sim = t2tp.internet_sim ?? {};
    const cur = t2tp.currency_info ?? {};
    const infra = t2.infrastructure_and_mobility ?? {};
    const exp = t2.traveler_experience ?? {};
    const idx = t2.indices_and_benchmarks ?? {};

    return `
    <div style="margin-top:10px;font-family:system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">🔐 Safety & Security</div>
        <div>${this.scoreChip('Petty theft', s.petty_theft_rate)}${this.scoreChip('Violent crime', s.violent_crime_rate)}${this.scoreChip('Perception', s.safety_perception_score)}</div>
        ${s.summary ? `<div style="font-size:12px;color:#444;margin-top:6px;">${this.escapeHtml(s.summary)}</div>` : ''}
      </div>

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">🚘 Road safety</div>
        <div>${this.scoreChip('Accidents /100k', r.accidents_per_100k)}${this.scoreChip('Driving conditions', r.driving_conditions_score)}</div>
        ${r.summary ? `<div style="font-size:12px;color:#444;margin-top:6px;">${this.escapeHtml(r.summary)}</div>` : ''}
      </div>

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">⛅ Weather & Climate</div>
        <div style="font-size:12px;color:#444;margin-bottom:6px;">Best months:</div>
        <div>${bestMonths}</div>
      </div>

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">💶 Costs & Budgeting</div>
        <div style="font-size:13px;">
          <div><b>Hostel (budget):</b> ${hostel}</div>
          <div><b>Hotel (mid-range):</b> ${hotel}</div>
          <div><b>Meal (cheap):</b> ${meal}</div>
          <div><b>Restaurant (2p):</b> ${dinner}</div>
          <div><b>Public transport (urban):</b> ${urban}</div>
          <div><b>Intercity ticket:</b> ${inter}</div>
          <div><b>Taxi/Uber 15 min:</b> ${taxi}</div>
        </div>
      </div>

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">🧭 Travel practicalities</div>
        ${tp.visa_requirements ? `<div><b>Visa:</b> ${this.escapeHtml(tp.visa_requirements)}</div>` : ''}
        <div><b>Main language:</b> ${this.escapeHtml(tp.languages?.main_language ?? '—')}</div>
        <div><b>English proficiency:</b> ${tp.languages?.english_proficiency_index ?? '—'}</div>
      </div>

      ${t2 ? `
      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">📶 SIM & Currency</div>
        <div><b>SIM availability:</b> ${this.escapeHtml(sim.availability ?? '—')}</div>
        <div><b>SIM cost:</b> ${this.eurRange(sim.average_cost_range_eur)}</div>
        <div><b>Data allowance:</b> ${sim.data_allowance_gb ?? '—'} GB</div>
        <div style="margin-top:6px;"><b>Currency:</b> ${this.escapeHtml(cur.currency ?? '—')}</div>
        <div><b>EUR rate:</b> ${cur.exchange_rate_to_eur ?? '—'}</div>
        <div><b>Card acceptance:</b> ${cur.card_acceptance_score ?? '—'}</div>
      </div>

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">🚆 Infrastructure & Experience</div>
        <div><b>Public transport coverage:</b> ${t2.infrastructure_and_mobility?.public_transport_coverage_score ?? '—'}</div>
        ${infra.summary ? `<div style="font-size:12px;color:#444;margin-top:6px;">${this.escapeHtml(infra.summary)}</div>` : ''}
        <div style="margin-top:6px;"><b>Hospitality:</b> ${exp.hospitality_score ?? '—'} | <b>Solo safety:</b> ${exp.solo_travel_safety_score ?? '—'} | <b>LGBTQ+:</b> ${exp.lgbtq_safety_score ?? '—'}</div>
        <div style="margin-top:6px;">${(exp.key_activity_categories ?? []).map(k => this.pill(k)).join('')}</div>
      </div>

      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;background:#fff;">
        <div style="font-weight:700;margin-bottom:6px;">📊 Indices</div>
        <div><b>HDI:</b> ${idx.human_development_index ?? '—'} | <b>Peace rank:</b> ${idx.global_peace_index_rank ?? '—'} | <b>Cost of living:</b> ${idx.cost_of_living_index ?? '—'}</div>
        <div><b>Climate risk:</b> ${idx.climate_risk_index ?? '—'} | <b>Tourism competitiveness rank:</b> ${idx.tourism_competitiveness_index_rank ?? '—'}</div>
      </div>
      ` : ''}
    </div>
  `;
  }


  // 5) Proste escapery, aby uniknąć wstrzyknięć w HTML (ostrożnie z danymi z plików)
  private escapeHtml(v: string): string {
    return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  }
  private escapeAttr(v: string): string {
    // Atrybuty – dodatkowo usuń nowe linie
    return this.escapeHtml(v).replace(/[\n\r]/g, '');
  }

  private readonly num1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

  private wikiUrl(p: NEProps) { return p.WIKIDATAID ? `https://www.wikidata.org/wiki/${p.WIKIDATAID}` : null; }
  private eur(v?: number) { return (v == null) ? '—' : `${this.num1.format(v)} €`; }
  private eurRange(r?: [number, number]) { return (!r || r.length < 2) ? '—' : `${this.num1.format(r[0])}–${this.num1.format(r[1])} €`; }
  private scoreChip(label: string, v?: number) {
    const t = (v == null) ? '—' : this.num1.format(v);
    return `<div style="display:inline-block;padding:4px 8px;border-radius:999px;border:1px solid #e5e7eb;background:#f9fafb;margin-right:6px;margin-bottom:6px;font-size:12px;">
    <b>${this.escapeHtml(label)}:</b> ${this.escapeHtml(t)}
  </div>`;
  }
  private pill(text?: string) {
    if (!text) return '';
    return `<span style="display:inline-block;padding:4px 8px;border-radius:999px;background:#eef2ff;border:1px solid #e0e7ff;margin:2px 6px 2px 0;font-size:12px;">${this.escapeHtml(text)}</span>`;
  }

  ngOnDestroy(): void {
    this.map?.remove();
  }
}
