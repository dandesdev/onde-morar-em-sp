// The city data: one record per 250 m square (cells.json), plus stations, bairros and rail lines.
// Loaded once; everything here is read-only after loadCity().
import { dataUrl, fetchJSON } from "./format";

export interface Grid { lon0: number; lat0: number; dlon: number; dlat: number; ncols: number; nrows: number }

type Col = number[];
export interface Cells {
  n: number; grid: Grid; bairros: string[]; distritos: string[];
  i: Col; j: Col; b: Col; d: Col;
  ndvi: Col; can: Col; arv: Col; dbig: Col; loc: Col; luz: Col;
  tm: Col; tp: Col; tf: Col; tv: Col; tpk: Col; tpet: Col; tfe: Col; nm: Col; np: Col; nf: Col;
  rob: Col; robn: Col; fur: Col; vio: Col; rveh: Col; rob0: Col;
  ss: Col; sg: Col; se: Col; sc: Col;
}
export interface Station { name: string; lat: number; lon: number; lines: string[]; status: "op" | "l6" }
export interface Meta {
  built?: string; crime_window?: string; crime_last?: string; base_years?: number[]; base_label?: string;
  ndvi_date?: string | null; osm_date?: string | null;
}
export interface BairroProps { bairro: string; distrito?: string; n?: number; [year: string]: unknown }
export type FC = GeoJSON.FeatureCollection;

export interface City {
  D: Cells; N: number; meta: Meta; stations: Station[]; bairrosGeo: FC; rail: FC;
  flags: Uint8Array; lookup: Int32Array; cellLat: Float64Array; cellLon: Float64Array;
  stDist: { now: Float32Array; l6: Float32Array }; stName: { now: string[]; l6: string[] };
  bairroMeta: Record<string, BairroProps>;
}

// Data-quality flags per square (bitmask), from data already in cells.json:
//  1 few records: < 8 street robberies + thefts recorded within 400 m in 12 months
//  2 likely under-reporting: < 1 theft per robbery (central SP records ~4 thefts per robbery)
//  4 shops probably missing from OpenStreetMap: lit, built-up area with no market, bakery or pharmacy in 600 m
export const FLAG = { FEW: 1, UNDER: 2, SHOPS: 4 } as const;
const DISC_KM2 = Math.PI * 0.4 * 0.4;
function flagsOf(D: Cells, c: number) {
  let f = 0;
  if ((D.rob[c] + D.fur[c]) * DISC_KM2 < 8) f |= FLAG.FEW;
  else if (D.rob[c] > 0 && D.fur[c] / D.rob[c] < 1) f |= FLAG.UNDER;
  if (D.nm[c] + D.np[c] + D.nf[c] === 0 && D.luz[c] >= 10) f |= FLAG.SHOPS;
  return f;
}

export let city: City | null = null;

let loading: Promise<City> | null = null;
/** starts the downloads once; main.tsx calls it before React renders so data and code load in parallel */
export function loadCity(): Promise<City> {
  if (!loading) {
    loading = fetchCity();
    loading.catch(() => { loading = null; });
  }
  return loading;
}

async function fetchCity(): Promise<City> {
  const [D, bairrosGeo, rail, stations, meta] = await Promise.all([
    fetchJSON<Cells>(dataUrl("cells.json.gz")),
    fetchJSON<FC>(dataUrl("bairros.json.gz")),
    fetchJSON<FC>(dataUrl("rail.json.gz")),
    fetchJSON<Station[]>(dataUrl("stations.json")),
    fetchJSON<Meta>(dataUrl("meta.json")),
  ]);
  const N = D.n, g = D.grid;
  const flags = new Uint8Array(N);
  const lookup = new Int32Array(g.ncols * g.nrows).fill(-1);
  const cellLat = new Float64Array(N), cellLon = new Float64Array(N);
  for (let c = 0; c < N; c++) {
    flags[c] = flagsOf(D, c);
    lookup[D.i[c] + D.j[c] * g.ncols] = c;
    cellLon[c] = g.lon0 + (D.i[c] + 0.5) * g.dlon;
    cellLat[c] = g.lat0 + (D.j[c] + 0.5) * g.dlat;
  }
  // nearest station today and with Line 6 open, per square
  const now = new Float32Array(N), l6 = new Float32Array(N);
  const nameNow = new Array<string>(N), nameL6 = new Array<string>(N);
  const sl = stations.map((s) => ({ ...s, kx: 111320 * Math.cos((s.lat * Math.PI) / 180) }));
  for (let c = 0; c < N; c++) {
    let bn = Infinity, b6 = Infinity, nn = "", n6 = "";
    for (const s of sl) {
      const d = Math.hypot((s.lon - cellLon[c]) * s.kx, (s.lat - cellLat[c]) * 110574);
      if (s.status === "op" && d < bn) { bn = d; nn = s.name; }
      if (d < b6) { b6 = d; n6 = s.name; }
    }
    now[c] = bn; l6[c] = b6; nameNow[c] = nn; nameL6[c] = n6;
  }
  const bairroMeta: Record<string, BairroProps> = {};
  for (const f of bairrosGeo.features) {
    const p = f.properties as BairroProps;
    bairroMeta[p.bairro] = p;
  }
  city = {
    D, N, meta, stations, bairrosGeo, rail, flags, lookup, cellLat, cellLon,
    stDist: { now, l6 }, stName: { now: nameNow, l6: nameL6 }, bairroMeta,
  };
  return city;
}

export function cellAt(C: City, lat: number, lon: number): number {
  const g = C.D.grid;
  const i = Math.floor((lon - g.lon0) / g.dlon), j = Math.floor((lat - g.lat0) / g.dlat);
  if (i < 0 || j < 0 || i >= g.ncols || j >= g.nrows) return -1;
  return C.lookup[i + j * g.ncols];
}
export const bairroName = (C: City, c: number) => (C.D.b[c] >= 0 ? C.D.bairros[C.D.b[c]] : "—");
export const distritoName = (C: City, c: number) => (C.D.d[c] >= 0 ? C.D.distritos[C.D.d[c]] : "—");
