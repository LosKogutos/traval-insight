import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as L from 'leaflet';
import { Observable, from } from 'rxjs';


type NEProps = {
  NAME_PL?: string; NAME_EN?: string;
  ISO_A3?: string; ISO_A2?: string; ISO_N3?: string;
  CONTINENT?: string; REGION_UN?: string; SUBREGION?: string;
  POP_EST?: number; POP_YEAR?: number;
  GDP_MD?: number; GDP_YEAR?: number;
  INCOME_GRP?: string;
  WIKIDATAID?: string;
  // fallbacki (czasem różne nazwy w wersjach plików)
  ADMIN?: string; NAME?: string; NAME_LONG?: string;
};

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

  // 1) Formatery (PL locale, spoko też dla EN — lub podmień 'pl-PL' na inne)
  private readonly intFmt = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
  private readonly gdpFmt = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });

  ngAfterViewInit(): void {
    this.map = L.map(this.mapEl.nativeElement, { worldCopyJump: true })
      .setView([20, 0], 2);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(this.map);

    this.http.get<GeoJSON.FeatureCollection>('/ne_50m_admin_0_countries.json')
      .subscribe(world => {
        L.geoJSON(world, {
          style: () => ({
            color: '#333',
            weight: 0.8,
            fillOpacity: 0.8,
            fillColor: '#e0e0e0'
          }),
          onEachFeature: (feature: any, layer) => {
            layer.on('click', (e: L.LeafletMouseEvent) => {
              const props: NEProps = feature?.properties ?? {};
              const headerHtml = this.buildHeaderHtml(props);

              // 1) utwórz popup i otwórz na mapie
              const popup = L.popup({ maxWidth: 380, closeButton: true, className: 'travel-popup' })
                .setLatLng(e.latlng)
                .setContent(`
      <div style="margin-top:10px;padding:10px;border:1px dashed #e5e7eb;border-radius:8px;background:#fcfcfc;font-size:13px;">
        Loading travel insights…
      </div>`)
                .openOn(this.map);

              // 2) async doładuj treść
              const iso3 = props.ISO_A3;
              this.fetchCountryDetailsByIso3(iso3).subscribe({
                next: api => popup.setContent(this.buildApiHtml(api)),
                error: _ => popup.setContent(headerHtml + `
      <div style="margin-top:10px;padding:10px;border:1px solid #ffeea5ff;background: #fef2f2;color: #9c7502ff;border-radius:8px;font-size:13px;">
        Nie udało się wczytać wiecej danych dla ${this.escapeHtml(iso3 ?? '—')}.
      </div>`)
              });
            });


            layer.on('mouseover', (e: any) => (e.target as L.Path).setStyle({ weight: 2, color: '#000' }));
            layer.on('mouseout', (e: any) => (e.target as L.Path).setStyle({ weight: 0.8, color: '#333' }));
          }
        }).addTo(this.map);
      });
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

  // 3) Helper: budowa linku do Wikidata (jeśli WIKIDATAID istnieje)
  private wikidataUrl(p: NEProps): string | null {
    if (!p.WIKIDATAID) return null;
    // WIKIDATAID np. "Q36"
    return `https://www.wikidata.org/wiki/${p.WIKIDATAID}`;
  }

  // 4) Główny generator HTML popupu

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

      <div style="background:#f7f7f7;border:1px solid #eee;border-radius:8px;padding:8px;margin-bottom:8px;">
        <div style="font-size:12px;color:#444;margin-bottom:4px;"><b>Region</b></div>
        <div style="font-size:13px;">
          <div><b>Kontynent:</b> ${this.escapeHtml(region)}</div>
          <div><b>Region (ONZ):</b> ${this.escapeHtml(run)}</div>
          <div><b>Subregion:</b> ${this.escapeHtml(sub)}</div>
        </div>
      </div>

      <div style="background:#f7f7f7;border:1px solid #eee;border-radius:8px;padding:8px;">
        <div style="font-size:12px;color:#444;margin-bottom:4px;"><b>Demografia & Ekonomia</b></div>
        <div style="font-size:13px;">
          <div><b>Ludność:</b> ${pop}</div>
          <div><b>PKB:</b> ${gdp}</div>
          <div><b>Grupa dochodów:</b> ${this.escapeHtml(inc)}</div>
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
