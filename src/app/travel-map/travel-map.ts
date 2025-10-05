import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as L from 'leaflet';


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
            layer.on({
              mouseover: (e: any) => (e.target as L.Path).setStyle({ weight: 2, color: '#000' }),
              mouseout: (e: any) => (e.target as L.Path).setStyle({ weight: 0.8, color: '#333' }),
              click: () => {
                const props: NEProps = feature?.properties ?? {};
                const html = this.buildPopupHtml(props);
                (layer as any).bindPopup(html, { maxWidth: 340, closeButton: true }).openPopup();
              }
            });
          }
        }).addTo(this.map);
      });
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
  private buildPopupHtml(p: NEProps): string {
    const name = this.localizedName(p);
    const isoA3 = p.ISO_A3 ?? '—';
    const isoA2 = p.ISO_A2 ?? '—';
    const isoN3 = p.ISO_N3 ?? '—';

    const continent = p.CONTINENT ?? '—';
    const regionUN = p.REGION_UN ?? '—';
    const subregion = p.SUBREGION ?? '—';

    const popEst = (p.POP_EST != null) ? `${this.intFmt.format(p.POP_EST)} ` : '—';
    const popYear = p.POP_YEAR ? ` (${p.POP_YEAR})` : '';
    const gdpMd = (p.GDP_MD != null) ? `${this.gdpFmt.format(p.GDP_MD)} mln USD` : '—';
    const gdpYear = p.GDP_YEAR ? ` (${p.GDP_YEAR})` : '';
    const income = p.INCOME_GRP ?? '—';

    const wiki = this.wikidataUrl(p);

    // Prosty, czytelny layout (2 sekcje). Styl inline, żeby nie bawić się w osobne CSS.
    return `
    <div style="min-width:260px; max-width:320px; font-family:system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif; line-height:1.25;">
      <div style="margin-bottom:8px;">
        <div style="font-size:16px; font-weight:700; margin-bottom:2px;">${this.escapeHtml(name)}</div>
        <div style="font-size:12px; color:#666;">
          <span style="display:inline-block; margin-right:8px;"><b>ISO3:</b> ${this.escapeHtml(isoA3)}</span>
          <span style="display:inline-block; margin-right:8px;"><b>ISO2:</b> ${this.escapeHtml(isoA2)}</span>
          <span style="display:inline-block;"><b>ISO N3:</b> ${this.escapeHtml(isoN3)}</span>
        </div>
      </div>

      <div style="background:#f7f7f7; border:1px solid #eee; border-radius:8px; padding:8px; margin-bottom:8px;">
        <div style="font-size:12px; color:#444; margin-bottom:4px;"><b>Region</b></div>
        <div style="font-size:13px;">
          <div><b>Kontynent:</b> ${this.escapeHtml(continent)}</div>
          <div><b>Region (ONZ):</b> ${this.escapeHtml(regionUN)}</div>
          <div><b>Subregion:</b> ${this.escapeHtml(subregion)}</div>
        </div>
      </div>

      <div style="background:#f7f7f7; border:1px solid #eee; border-radius:8px; padding:8px;">
        <div style="font-size:12px; color:#444; margin-bottom:4px;"><b>Demografia & Ekonomia</b></div>
        <div style="font-size:13px;">
          <div><b>Ludność:</b> ${popEst}${popYear}</div>
          <div><b>PKB:</b> ${gdpMd}${gdpYear}</div>
          <div><b>Grupa dochodów:</b> ${this.escapeHtml(income)}</div>
        </div>
      </div>

      ${wiki ? `<div style="margin-top:8px; font-size:12px;">
        <a href="${this.escapeAttr(wiki)}" target="_blank" rel="noopener noreferrer">Więcej informacji (Wikidata)</a>
      </div>` : ''}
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

  ngOnDestroy(): void {
    this.map?.remove();
  }
}
