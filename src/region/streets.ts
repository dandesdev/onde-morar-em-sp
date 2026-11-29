// Streets inside a region, from the GeoSampa/CET street tiles in data/streets/ (see pipeline/build_streets.py).
// Each segment is about one block long and carries the house numbers at its start and end, so the numbers
// of the part inside the region are found by interpolating along the segment.
import { cellAt, type City } from "@/core/city";
import { collator, dataUrl, fetchJSON } from "@/core/format";
import { bboxOf, clip, kx, KY, type Ring } from "./geometry";

export interface StreetIndex { v: number; q: number; x0: number; y0: number; tile: number; cls: string[]; tiles: string[] }
interface Tile { st: [string, string, string | null][]; seg: number[][] }

export interface Street {
  nome: string; oficial: string; cods: string[]; semNome: boolean; cls: string[];
  /** metres of this street inside the region */
  len: number;
  /** house numbers inside the region, merged into continuous stretches: [[from, to], ...] */
  ranges: [number, number][];
  /** the street continues outside the region */
  cut: boolean;
  bairros: string[];
}

export const MAX_STREET_KM2 = 60; // tiles for bigger areas get heavy; the rest of the summary has no limit
const MIN_INSIDE_M = 5;          // under 5 m is a cross street that just touches the drawn edge
const RANGE_GAP = 30;            // numbers in SP are ~metres from the start: a crossing leaves a small gap

let indexP: Promise<StreetIndex | null> | null = null;
const tiles = new Map<string, Promise<Tile>>();

function loadIndex() {
  if (!indexP) {
    indexP = fetch(dataUrl("streets/index.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    indexP.then((x) => { if (!x) indexP = null; }); // try again next time
  }
  return indexP;
}
function tile(key: string) {
  let p = tiles.get(key);
  if (!p) {
    p = fetchJSON<Tile>(dataUrl(`streets/${key}.json.gz`));
    p.catch(() => tiles.delete(key));
    tiles.set(key, p);
  }
  return p;
}

export class StreetsUnavailable extends Error {}

export async function streetsIn(C: City, r: Ring): Promise<Street[]> {
  const idx = await loadIndex();
  if (!idx) throw new StreetsUnavailable("A lista de ruas ainda não está disponível neste site (chega na próxima atualização dos dados).");
  const [bx0, by0, bx1, by1] = bboxOf(r), T = idx.tile, q = idx.q;
  const keys: string[] = [];
  for (let tx = Math.floor((bx0 - idx.x0) / T); tx <= Math.floor((bx1 - idx.x0) / T); tx++)
    for (let ty = Math.floor((by0 - idx.y0) / T); ty <= Math.floor((by1 - idx.y0) / T); ty++) keys.push(`${tx}_${ty}`);
  const have = new Set(idx.tiles);
  const loaded = await Promise.all(keys.filter((k) => have.has(k)).map(tile));

  type Acc = { nome: string; oficial: string; cod: string | null; len: number; cls: Set<string>; ranges: [number, number][]; cut: boolean; bairros: Set<string> };
  const seen = new Set<number>(), byKey = new Map<string, Acc>(), k0 = kx((by0 + by1) / 2);
  for (const t of loaded) {
    for (const s of t.seg) {
      if (seen.has(s[0])) continue;
      seen.add(s[0]);
      const lon: number[] = [], lat: number[] = [];
      let x = s[5], y = s[6];
      lon.push(idx.x0 + x / q); lat.push(idx.y0 + y / q);
      for (let k = 7; k < s.length; k += 2) { x += s[k]; y += s[k + 1]; lon.push(idx.x0 + x / q); lat.push(idx.y0 + y / q); }
      if (Math.max(...lon) < bx0 || Math.min(...lon) > bx1 || Math.max(...lat) < by0 || Math.min(...lat) > by1) continue;

      // walk the segment: total length, and each inside part as distances from its start
      let segLen = 0, inLen = 0, mid: [number, number] | null = null;
      const parts: [number, number][] = [];
      for (let k = 1; k < lon.length; k++) {
        const dx = lon[k] - lon[k - 1], dy = lat[k] - lat[k - 1], m = Math.hypot(dx * k0, dy * KY);
        for (const [t0, t1] of clip(lon[k - 1], lat[k - 1], lon[k], lat[k], r)) {
          inLen += (t1 - t0) * m;
          const a = segLen + t0 * m, b = segLen + t1 * m, last = parts[parts.length - 1];
          if (last && a - last[1] < 0.01) last[1] = b; else parts.push([a, b]);
          if (!mid) { const tm = (t0 + t1) / 2; mid = [lon[k - 1] + dx * tm, lat[k - 1] + dy * tm]; }
        }
        segLen += m;
      }
      const [nome, oficial, cod] = t.st[s[1]], key = `${cod}|${oficial}`;
      let e = byKey.get(key);
      if (!e) { e = { nome, oficial, cod, len: 0, cls: new Set(), ranges: [], cut: false, bairros: new Set() }; byKey.set(key, e); }
      if (inLen < segLen - 1) e.cut = true; // some of this street lies outside
      if (inLen < 0.5) continue;
      e.len += inLen;
      e.cls.add(idx.cls[s[2]]);
      const nA = s[3], nB = s[4];
      if (nA > 0 && nB > 0 && segLen > 0) {
        for (const [a, b] of parts) {
          const whole = a < 0.5 && b > segLen - 0.5;
          const na = whole ? nA : nA + ((nB - nA) * a) / segLen, nb = whole ? nB : nA + ((nB - nA) * b) / segLen;
          e.ranges.push([Math.floor(Math.min(na, nb)), Math.ceil(Math.max(na, nb))]);
        }
      } else if (nA > 0 || nB > 0) {
        const n = Math.max(nA, nB);
        e.ranges.push([n, n]);
      }
      if (mid) {
        const c = cellAt(C, mid[1], mid[0]);
        if (c >= 0 && C.D.b[c] >= 0) e.bairros.add(C.D.bairros[C.D.b[c]]);
      }
    }
  }

  // the same street sometimes comes under two codes (or none) for a few segments: merge entries with the
  // same name unless both have different codes in different bairros (then they are two streets)
  type M = Acc & { cods: Set<string> };
  const merged: M[] = [];
  for (const e of byKey.values()) {
    if (e.len < 0.5) continue;
    const twin = merged.find((m) => m.nome === e.nome && (!m.cods.size || !e.cod || m.cods.has(e.cod) || [...e.bairros].some((b) => m.bairros.has(b))));
    if (!twin) { merged.push({ ...e, cods: new Set(e.cod ? [e.cod] : []) }); continue; }
    twin.len += e.len;
    twin.ranges.push(...e.ranges);
    twin.cut ||= e.cut;
    e.cls.forEach((c) => twin.cls.add(c));
    e.bairros.forEach((b) => twin.bairros.add(b));
    if (e.cod) twin.cods.add(e.cod);
  }
  return merged
    .filter((e) => e.len >= MIN_INSIDE_M)
    .map((e): Street => ({
      nome: e.nome, oficial: e.oficial, cods: [...e.cods], cls: [...e.cls], len: e.len, cut: e.cut,
      ranges: mergeRanges(e.ranges), bairros: [...e.bairros].sort(collator.compare),
      semNome: /sem denomina|sem nome|^\S+ particular$/i.test(e.nome),
    }))
    .sort((a, b) => collator.compare(a.nome, b.nome) || b.len - a.len);
}

export function mergeRanges(rs: [number, number][]): [number, number][] {
  const s = [...rs].sort((a, b) => a[0] - b[0]), out: [number, number][] = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + RANGE_GAP) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** "nº 120 a 480", "nº 12", "nº 1 a 90 e 300 a 410" */
export function fmtRanges(rs: [number, number][]): string {
  if (!rs.length) return "";
  return "nº " + rs.map(([a, b]) => (a === b ? `${a}` : `${a} a ${b}`)).join(rs.length > 2 ? ", " : " e ").replace(/, (?=[^,]*$)/, " e ");
}
