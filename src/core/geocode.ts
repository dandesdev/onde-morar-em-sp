// Place search: two sources queried in parallel, results shown as they arrive.
//  Esri World Geocoding (fast, ~0.6 s; precise street + number, many businesses and institutions)
//  Photon / OpenStreetMap (slower on the public server; places mapped by the OSM community)
import { CITY_BBOX, inCity, norm } from "./format";

export interface Place { src: "esri" | "osm"; main: string; sub: string; lat?: number; lon?: number; text?: string; magicKey?: string }
export type SourceId = "esri" | "photon";
export const SOURCE_IDS: SourceId[] = ["esri", "photon"];

const ESRI = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer";
const SP_CENTER = "-46.63,-23.55";

// keep a result only if it has the longest word typed and at least half of the meaningful words (prefix match, no accents)
const STOP = new Set(["rua", "avenida", "av", "alameda", "praca", "largo", "travessa", "estrada", "dos", "das", "de", "da", "do", "sao", "paulo", "sp"]);
const words = (s: string) => norm(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
export function relevant(q: string, r: Place) {
  const want = words(q).filter((w) => !/^\d+$/.test(w));
  if (!want.length) return true;
  const have = words(`${r.main} ${r.sub}`);
  const has = (w: string) => have.some((h) => h.startsWith(w) || (w.startsWith(h) && h.length >= 4));
  const key = want.reduce((a, w) => (w.length > a.length ? w : a), "");
  return has(key) && want.filter(has).length >= Math.ceil(want.length / 2);
}

async function getJSON(url: string, signal: AbortSignal | null, ms: number): Promise<any> {
  const ctl = new AbortController();
  const kill = () => ctl.abort();
  signal?.addEventListener("abort", kill);
  const t = setTimeout(kill, ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
    signal?.removeEventListener("abort", kill);
  }
}

export const SOURCES: Record<SourceId, (q: string, signal: AbortSignal) => Promise<Place[]>> = {
  async esri(q, signal) {
    const js = await getJSON(`${ESRI}/suggest?f=json&langCode=pt&countryCode=BRA&maxSuggestions=8&location=${SP_CENTER}&searchExtent=${CITY_BBOX.join(",")}&text=${encodeURIComponent(q)}`, signal, 6000);
    return (js.suggestions || [])
      .filter((s: any) => !s.isCollection && /(^|, )São Paulo(,|$)/.test(s.text))
      .map((s: any): Place => {
        const parts = String(s.text).split(", ").filter((p) => p !== "BRA" && p !== "São Paulo" && !/^\d{5}(-\d{3})?$/.test(p));
        return { src: "esri", main: parts[0], sub: parts.slice(1).join(" · "), text: s.text, magicKey: s.magicKey };
      });
  },
  async photon(q, signal) {
    const js = await getJSON(`https://photon.komoot.io/api/?limit=8&lang=default&lat=-23.55&lon=-46.63&bbox=${CITY_BBOX.join(",")}&q=${encodeURIComponent(q)}`, signal, 8000);
    return (js.features || []).map((f: any): Place => {
      const p = f.properties, [lon, lat] = f.geometry.coordinates;
      const street = [p.street, p.housenumber].filter(Boolean).join(", ");
      return { src: "osm", lat, lon, main: p.name || street || "Ponto", sub: [p.name ? street : null, p.district || p.locality].filter(Boolean).join(" · ") };
    }).filter((r: Place) => inCity(r.lat!, r.lon!));
  },
};

/** Esri suggestions carry no coordinates until picked */
export async function resolvePlace(r: Place): Promise<Place & { lat: number; lon: number }> {
  if (r.lat != null && r.lon != null) return r as Place & { lat: number; lon: number };
  const js = await getJSON(`${ESRI}/findAddressCandidates?f=json&langCode=pt&maxLocations=1&SingleLine=${encodeURIComponent(r.text || "")}&magicKey=${encodeURIComponent(r.magicKey || "")}`, null, 8000);
  const c = js.candidates && js.candidates[0];
  if (!c) throw new Error("not found");
  return { ...r, lat: c.location.y, lon: c.location.x };
}

export async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  try {
    const js = await getJSON(`${ESRI}/reverseGeocode?f=json&langCode=pt&location=${lon},${lat}`, null, 6000);
    const a = js.address || {};
    const name = a.PlaceName || [a.Address, a.Neighborhood || a.District].filter(Boolean).join(", ");
    if (name) return name;
  } catch { /* fall back to OSM */ }
  try {
    const f = (await getJSON(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&limit=1`, null, 10000)).features[0];
    const p = f && f.properties;
    return p ? p.name || [p.street, p.housenumber].filter(Boolean).join(", ") || p.district || null : null;
  } catch {
    return null;
  }
}

/** Esri first (faster, exact addresses), then OSM names not already listed */
export function mergeResults(state: Partial<Record<SourceId, Place[] | null>>): Place[] {
  const seen = new Set<string>(), items: Place[] = [];
  for (const src of SOURCE_IDS) {
    for (const r of state[src] || []) {
      const key = norm(r.main) + "|" + norm(r.sub).split(" ").slice(0, 3).join(" ");
      if (seen.has(norm(r.main)) || seen.has(key)) continue;
      seen.add(key);
      seen.add(norm(r.main));
      items.push(r);
    }
  }
  return items.slice(0, 9);
}
