// The Leaflet map: base tiles, the painted squares, overlays, markers. Imperative on purpose: React
// renders the panels, this class owns the map and is driven by src/app/app.ts.
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { cellAt, type City } from "@/core/city";
import { dataUrl, fetchJSON } from "@/core/format";
import { POI_STYLE, type OverlayId } from "@/core/model";
import { loadPois } from "@/region/report";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface MapHooks {
  /** true = the click was used (drawing a region, picking a point) */
  interceptClick: (e: L.LeafletMouseEvent) => boolean;
  onCell: (c: number) => void;
  hoverHtml: (c: number) => string | null;
}

const canHover = window.matchMedia("(hover: hover)").matches;

export class MapEngine {
  readonly map: L.Map;
  readonly svg: L.SVG;
  private C: City | null = null;
  private cells: L.ImageOverlay | null = null;
  private layers = new Map<OverlayId, L.Layer>();
  private on = new Set<OverlayId>();
  private labels = L.layerGroup();
  private labelData: { name: string; lat: number; lon: number; n: number }[] = [];
  private stationLabels: L.Tooltip[] = [];
  private pois = L.layerGroup();
  private poiData: Awaited<ReturnType<typeof loadPois>> | null = null;
  private destMarker: L.Marker | null = null;
  private selRect: L.Rectangle | null = null;
  readonly imoveis = L.layerGroup();

  constructor(el: HTMLElement) {
    this.map = L.map(el, { zoomControl: false, maxZoom: 19, attributionControl: true }).setView([-23.56, -46.64], 11);
    L.control.zoom({ position: "bottomright" }).addTo(this.map);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Base: Esri, HERE, Garmin, &copy; OpenStreetMap", maxZoom: 16,
    }).addTo(this.map);
    // street-level detail from z17 (tile.openstreetmap.org's policy blocks apps like this one)
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Ruas: Esri", minZoom: 17, maxZoom: 19, opacity: 0.85,
    }).addTo(this.map);
    this.map.createPane("cells").style.zIndex = "390";
    this.map.createPane("over").style.zIndex = "420";
    this.map.createPane("region").style.zIndex = "430";
    this.map.createPane("pins").style.zIndex = "640";
    this.map.createPane("labels").style.zIndex = "650";
    this.map.createPane("handles").style.zIndex = "660";
    this.svg = L.svg({ pane: "over" });
    this.map.attributionControl.setPrefix('<a href="fontes.html" target="_blank" rel="noopener">Fontes dos dados</a> · <a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    this.imoveis.addTo(this.map);
  }

  init(C: City, hooks: MapHooks) {
    this.C = C;
    const g = C.D.grid;
    const bounds: L.LatLngBoundsExpression = [[g.lat0, g.lon0], [g.lat0 + g.nrows * g.dlat, g.lon0 + g.ncols * g.dlon]];
    this.cells = L.imageOverlay("data:,", bounds, { pane: "cells", className: "cells-img", interactive: false }).addTo(this.map);

    this.map.on("click", (e) => {
      if (hooks.interceptClick(e)) return;
      const c = cellAt(C, e.latlng.lat, e.latlng.lng);
      if (c >= 0) hooks.onCell(c);
    });
    if (canHover) {
      const tip = L.tooltip({ direction: "top", offset: [0, -6], opacity: 0.95, className: "cell-tip" });
      let raf = 0, last: L.LatLng | null = null;
      this.map.on("mousemove", (e) => {
        last = e.latlng;
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const c = last ? cellAt(C, last.lat, last.lng) : -1;
          const html = c >= 0 ? hooks.hoverHtml(c) : null;
          if (!html || !last) { this.map.closeTooltip(tip); return; }
          tip.setLatLng(last).setContent(html);
          if (!this.map.hasLayer(tip)) tip.addTo(this.map);
        });
      });
      this.map.on("mouseout", () => this.map.closeTooltip(tip));
    }
    this.setupStatic(C);
    this.map.on("moveend zoomend", () => { this.syncLabels(); this.syncPois(); });
    this.map.on("zoomend", () => this.syncStationLabels());
  }

  private setupStatic(C: City) {
    const { D, N, cellLat, cellLon } = C;
    this.layers.set("bairros", L.geoJSON(C.bairrosGeo, this.geo({ interactive: false,
      style: { color: "#3d3d3a", weight: 1, opacity: 0.5, fill: false, dashArray: "3 3" } })));
    // label each bairro on its member square closest to the zone's mean centre
    const acc = new Map<number, { n: number; lat: number; lon: number }>();
    for (let c = 0; c < N; c++) {
      const b = D.b[c]; if (b < 0) continue;
      const a = acc.get(b) || { n: 0, lat: 0, lon: 0 };
      a.n++; a.lat += cellLat[c]; a.lon += cellLon[c]; acc.set(b, a);
    }
    const best = new Map<number, [number, number]>();
    for (let c = 0; c < N; c++) {
      const b = D.b[c]; if (b < 0) continue;
      const a = acc.get(b)!, d = (cellLat[c] - a.lat / a.n) ** 2 + (cellLon[c] - a.lon / a.n) ** 2;
      if (!best.has(b) || d < best.get(b)![0]) best.set(b, [d, c]);
    }
    this.labelData = [...best.entries()].map(([b, [, c]]) => ({ name: D.bairros[b], lat: cellLat[c], lon: cellLon[c], n: acc.get(b)!.n }));

    const rail = L.layerGroup();
    L.geoJSON(C.rail, this.geo({
      style: (f) => ({ color: f?.properties.color, weight: 4, opacity: 0.95, dashArray: f?.properties.status === "l6" ? "8 6" : undefined }),
      onEachFeature: (f, l) => l.bindTooltip(esc(f.properties.line) + (f.properties.status === "l6" ? " (obras / operação assistida)" : ""), { sticky: true }),
    })).addTo(rail);
    for (const s of C.stations) {
      L.circleMarker([s.lat, s.lon], { pane: "over", renderer: this.svg, radius: 5, color: "#0b0b0b", weight: 2, fillColor: "#fff", fillOpacity: 1, dashArray: s.status === "l6" ? "2 2" : undefined })
        .bindTooltip(`<b>${esc(s.name)}</b><br>${s.lines.map(esc).join("<br>")}`, { direction: "top" }).addTo(rail);
      this.stationLabels.push(L.tooltip({ permanent: true, direction: "right", offset: [6, 0], className: "st-label", pane: "labels" }).setLatLng([s.lat, s.lon]).setContent(esc(s.name)));
    }
    this.layers.set("rail", rail);
    this.layers.set("imoveis", this.imoveis);
    this.layers.set("pois", this.pois);
  }

  /** GeoJSON layers share the SVG renderer of the "over" pane (Leaflet passes these options on to each path) */
  private geo(o: L.GeoJSONOptions): L.GeoJSONOptions {
    return { pane: "over", renderer: this.svg, ...o } as L.GeoJSONOptions;
  }

  private async lazyLayer(id: OverlayId): Promise<L.Layer | null> {
    if (this.layers.has(id)) return this.layers.get(id)!;
    const style: Partial<Record<OverlayId, L.PathOptions>> = {
      greens: { color: "#008300", weight: 1, fillColor: "#008300", fillOpacity: 0.25 },
      bigroads: { color: "#52514e", weight: 2.5, opacity: 0.7 },
      distritos: { color: "#0b0b0b", weight: 2, opacity: 0.5, fill: false },
    };
    if (!style[id]) return null;
    const data = await fetchJSON<GeoJSON.FeatureCollection>(dataUrl(`${id}.json.gz`));
    const layer = L.geoJSON(data, this.geo({ interactive: false, style: style[id] }));
    this.layers.set(id, layer);
    return layer;
  }

  async setOverlay(id: OverlayId, on: boolean) {
    if (on) this.on.add(id); else this.on.delete(id);
    if (id === "pois" && on && !this.poiData) this.poiData = await loadPois();
    const layer = await this.lazyLayer(id);
    if (layer) {
      const want = this.on.has(id); // may have changed while loading
      if (want && !this.map.hasLayer(layer)) layer.addTo(this.map);
      if (!want && this.map.hasLayer(layer)) this.map.removeLayer(layer);
    }
    if (id === "bairros") this.syncLabels();
    if (id === "rail") this.syncStationLabels();
    if (id === "pois") this.syncPois();
  }

  private syncLabels() {
    this.labels.clearLayers();
    const z = this.map.getZoom();
    if (this.on.has("bairros") && !this.map.hasLayer(this.labels)) this.labels.addTo(this.map);
    if (!this.on.has("bairros") || z < 13) return;
    const b = this.map.getBounds().pad(0.1);
    let shown = 0;
    for (const l of this.labelData) {
      if ((z < 14 && l.n < 8) || !b.contains([l.lat, l.lon])) continue;
      L.tooltip({ permanent: true, direction: "center", className: "bairro-label", pane: "labels", interactive: false })
        .setLatLng([l.lat, l.lon]).setContent(esc(l.name)).addTo(this.labels);
      if (++shown > 160) break;
    }
  }
  private syncStationLabels() {
    const on = this.on.has("rail") && this.map.getZoom() >= 14;
    for (const t of this.stationLabels) {
      if (on && !this.map.hasLayer(t)) t.addTo(this.map);
      if (!on && this.map.hasLayer(t)) this.map.removeLayer(t);
    }
  }
  private syncPois() {
    this.pois.clearLayers();
    if (!this.poiData || !this.on.has("pois") || this.map.getZoom() < 15) return;
    const b = this.map.getBounds().pad(0.2);
    for (const p of this.poiData) {
      if (!b.contains([p.y, p.x])) continue;
      const s = POI_STYLE[p.c];
      L.circleMarker([p.y, p.x], { pane: "over", renderer: this.svg, radius: 5, color: "#fff", weight: 2, fillColor: s[1], fillOpacity: 1 })
        .bindTooltip(esc(s[0] + (p.n ? ": " + p.n : ""))).addTo(this.pois);
    }
  }

  setCells(url: string) { this.cells?.setUrl(url); }
  setCellOpacity(v: number) { this.cells?.setOpacity(v); }

  setDest(dest: { lat: number; lon: number; name: string } | null, onDrag: (lat: number, lon: number) => void) {
    if (!dest) { if (this.destMarker) this.map.removeLayer(this.destMarker); this.destMarker = null; return; }
    const icon = L.divIcon({ className: "", html: `<div class="dest-icon">${esc(dest.name)}</div>`, iconSize: [0, 0] });
    if (!this.destMarker) {
      this.destMarker = L.marker([dest.lat, dest.lon], { icon, draggable: true, pane: "labels", keyboard: false, autoPan: true }).addTo(this.map);
      this.destMarker.on("dragend", () => { const ll = this.destMarker!.getLatLng(); onDrag(ll.lat, ll.lng); });
      this.destMarker.bindTooltip("Arraste para ajustar o destino", { direction: "bottom", offset: [0, 10] });
    } else {
      this.destMarker.setLatLng([dest.lat, dest.lon]).setIcon(icon);
    }
  }

  select(c: number | null) {
    if (this.selRect) { this.map.removeLayer(this.selRect); this.selRect = null; }
    if (c == null || c < 0 || !this.C) return;
    const g = this.C.D.grid, lat = this.C.cellLat[c], lon = this.C.cellLon[c];
    this.selRect = L.rectangle([[lat - g.dlat / 2, lon - g.dlon / 2], [lat + g.dlat / 2, lon + g.dlon / 2]],
      { pane: "over", renderer: this.svg, weight: 3, color: "#0b0b0b", fill: false, interactive: false }).addTo(this.map);
  }

  setImoveis(items: { id: string; lat: number; lon: number; label: string; title: string }[], onClick: (id: string) => void) {
    this.imoveis.clearLayers();
    for (const m of items) {
      const icon = L.divIcon({ className: "", html: `<div class="im-pin">${esc(m.label)}</div>`, iconSize: [0, 0] });
      L.marker([m.lat, m.lon], { icon, pane: "pins", keyboard: false, title: m.title }).on("click", () => onClick(m.id)).addTo(this.imoveis);
    }
  }

  /** pan so a point sits in the middle of the strip of map left visible above a bottom panel taking `share` of the screen */
  showAbove(lat: number, lon: number, share: number) {
    const size = this.map.getSize(), covered = Math.max(0, window.innerHeight * share - (window.innerHeight - size.y));
    const visible = size.y - covered, p = this.map.latLngToContainerPoint([lat, lon]);
    this.map.panBy([p.x - size.x / 2, p.y - visible / 2], { animate: true });
  }

  /** desktop: slide the map left if a point sits under a side panel `width` px wide */
  keepLeftOf(lat: number, lon: number, width: number) {
    if (!width) return;
    const size = this.map.getSize(), p = this.map.latLngToContainerPoint([lat, lon]), free = size.x - width;
    if (p.x > free - 24) this.map.panBy([p.x - free / 2, 0], { animate: true });
  }

  view(lat: number, lon: number, zoom?: number) {
    this.map.setView([lat, lon], zoom ?? Math.max(this.map.getZoom(), 15));
  }
}
