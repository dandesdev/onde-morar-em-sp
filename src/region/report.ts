// Everything the site knows about a drawn region, and its .txt / .json exports.
import { bairroName, cellAt, distritoName, FLAG, type City, type Station } from "@/core/city";
import { dataUrl, fetchJSON, fmtKm2, round1, slug } from "@/core/format";
import { POI_STYLE, type Poi, type Scenario, type Weights } from "@/core/model";
import type { Scorer } from "@/core/scoring";
import { areaKm2, bboxOf, centroid, inside, perimeterKm, type Ring } from "./geometry";
import { fmtRanges, MAX_STREET_KM2, streetsIn, StreetsUnavailable, type Street } from "./streets";

export interface Averages { score: number | null; ss: number | null; sg: number | null; se: number | null; sc: number | null;
  rob: number | null; robn: number | null; fur: number | null; luz: number | null; arv: number | null; dbig: number | null }
export interface RegionPoi { tipo: string; nome: string | null; lat: number; lon: number }
export interface CellSummary {
  area: number; perim: number; cells: number[]; ok: number;
  times: { med: number; min: number; max: number } | null;
  bairros: [string, number][]; distritos: [string, number][];
  avg: Averages; flags: { any: number; under: number; few: number; shops: number };
  stations: Station[];
}
export interface RegionReport extends CellSummary {
  pois: RegionPoi[] | null; streets: Street[] | null; streetError: string | null; loading: boolean;
}

export function summarise(C: City, S: Scorer, r: Ring, scenario: Scenario): CellSummary {
  const { D, lookup, cellLat, cellLon, flags } = C, g = D.grid, [x0, y0, x1, y1] = bboxOf(r);
  const cells: number[] = [];
  const i0 = Math.max(0, Math.floor((x0 - g.lon0) / g.dlon)), i1 = Math.min(g.ncols - 1, Math.floor((x1 - g.lon0) / g.dlon));
  const j0 = Math.max(0, Math.floor((y0 - g.lat0) / g.dlat)), j1 = Math.min(g.nrows - 1, Math.floor((y1 - g.lat0) / g.dlat));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = lookup[i + j * g.ncols];
    if (c >= 0 && inside(cellLon[c], cellLat[c], r)) cells.push(c);
  }
  if (!cells.length) { // a region smaller than one square: use the square under its centre
    const [cx, cy] = centroid(r), c = cellAt(C, cy, cx);
    if (c >= 0) cells.push(c);
  }
  const mean = (f: (c: number) => number) => (cells.length ? cells.reduce((a, c) => a + f(c), 0) / cells.length : null);
  const count = (name: (C: City, c: number) => string) => {
    const m = new Map<string, number>();
    for (const c of cells) m.set(name(C, c), (m.get(name(C, c)) || 0) + 1);
    return [...m.entries()].filter(([n]) => n !== "—").sort((a, b) => b[1] - a[1]);
  };
  let times: CellSummary["times"] = null;
  if (S.times) {
    const t = cells.map((c) => S.times![c]).filter((v) => isFinite(v)).sort((a, b) => a - b);
    times = t.length ? { med: t[t.length >> 1], min: t[0], max: t[t.length - 1] } : null;
  }
  const fl = (bit: number) => cells.filter((c) => flags[c] & bit).length;
  return {
    cells, area: areaKm2(r), perim: perimeterKm(r), times,
    bairros: count(bairroName), distritos: count(distritoName),
    avg: {
      score: mean((c) => S.score[c]), ss: mean((c) => D.ss[c]), sg: mean((c) => D.sg[c]), se: mean((c) => D.se[c]), sc: mean((c) => D.sc[c]),
      rob: mean((c) => D.rob[c]), robn: mean((c) => D.robn[c]), fur: mean((c) => D.fur[c]), luz: mean((c) => D.luz[c]),
      arv: mean((c) => D.arv[c]), dbig: mean((c) => D.dbig[c]),
    },
    ok: cells.filter((c) => S.ok[c]).length,
    flags: { any: cells.filter((c) => flags[c]).length, under: fl(FLAG.UNDER), few: fl(FLAG.FEW), shops: fl(FLAG.SHOPS) },
    stations: C.stations.filter((s) => inside(s.lon, s.lat, r) && (s.status === "op" || scenario === "l6")),
  };
}

let poisP: Promise<Poi[]> | null = null;
export function loadPois() {
  if (!poisP) {
    poisP = fetchJSON<Poi[]>(dataUrl("pois.json.gz")).then((d) => d.filter((p) => POI_STYLE[p.c]));
    poisP.catch(() => { poisP = null; });
  }
  return poisP;
}

export async function poisIn(r: Ring): Promise<RegionPoi[]> {
  const all = await loadPois(), [x0, y0, x1, y1] = bboxOf(r);
  return all.filter((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && inside(p.x, p.y, r))
    .map((p) => ({ tipo: POI_STYLE[p.c][0], nome: p.n || null, lat: p.y, lon: p.x }));
}

export async function streetsFor(C: City, r: Ring, area: number): Promise<{ streets: Street[] | null; streetError: string | null }> {
  if (area > MAX_STREET_KM2) return { streets: null, streetError: `Região grande demais para a lista de ruas (${fmtKm2(area)}; até ${MAX_STREET_KM2} km²). Desenhe uma área menor.` };
  try {
    return { streets: await streetsIn(C, r), streetError: null };
  } catch (e) {
    if (!(e instanceof StreetsUnavailable)) console.error(e);
    return { streets: null, streetError: e instanceof StreetsUnavailable ? e.message : "Não foi possível carregar a lista de ruas. Verifique a conexão e tente de novo." };
  }
}

// ---------------------------------------------------------------- exports
export const namedStreets = (rp: RegionReport) => (rp.streets || []).filter((e) => !e.semNome);
export const fileBase = (rp: RegionReport) => `regiao-${slug(rp.bairros[0]?.[0] || "sp")}`;

/** one street per line; a cut street gets the house numbers inside the region; a name used by two different
 * streets gets their bairro */
export function streetsTxt(rp: RegionReport): string {
  const list = namedStreets(rp), count: Record<string, number> = {};
  list.forEach((e) => { count[e.nome] = (count[e.nome] || 0) + 1; });
  const lines = list.map((e) => {
    const where = count[e.nome] > 1 && e.bairros.length ? ` (${e.bairros.join(", ")})` : "";
    const nums = e.cut && e.ranges.length ? `, ${fmtRanges(e.ranges)}` : "";
    return `${e.nome}${where}${nums}`;
  });
  return [...new Set(lines)].join("\r\n") + "\r\n";
}

export interface JsonContext {
  ring: Ring; weights: Weights; dest: { name: string; lat: number; lon: number } | null; scenario: Scenario;
  meta: City["meta"]; pageUrl: string;
}
export function reportJson(rp: RegionReport, x: JsonContext): string {
  const a = rp.avg;
  const out = {
    gerado_em: new Date().toISOString(),
    site: x.pageUrl,
    regiao: {
      area_km2: Math.round(rp.area * 1000) / 1000, perimetro_km: Math.round(rp.perim * 100) / 100,
      geometria: { type: "Polygon", coordinates: [[...x.ring, x.ring[0]].map(([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)])] },
      bairros: rp.bairros.map(([nome, quadras]) => ({ nome, quadras })),
      distritos: rp.distritos.map(([nome, quadras]) => ({ nome, quadras })),
    },
    ruas: rp.streets ? rp.streets.map((e) => ({
      nome: e.nome, nome_oficial: e.oficial, codlog: e.cods, sem_nome_oficial: e.semNome,
      cortada_pela_regiao: e.cut,
      numeracao_na_regiao: e.ranges.map(([de, ate]) => ({ de, ate })),
      classificacao_cet: e.cls, comprimento_na_regiao_m: Math.round(e.len), bairros: e.bairros,
    })) : null,
    ruas_aviso: rp.streetError || undefined,
    quadras: {
      total: rp.cells.length, passam_nos_filtros: rp.ok,
      medias: {
        nota: round1(a.score), seguranca: round1(a.ss), verde: round1(a.sg), tudo_a_pe: round1(a.se), rua_calma: round1(a.sc),
        roubos_km2_ano: round1(a.rob), roubos_noite_km2_ano: round1(a.robn), furtos_km2_ano: round1(a.fur),
        arvores_de_rua_200m: round1(a.arv), postes_150m: round1(a.luz), distancia_avenida_m: round1(a.dbig),
      },
      pesos_da_nota: { ...x.weights },
      alertas: { com_algum_alerta: rp.flags.any, crime_subnotificado: rp.flags.under, poucos_registros: rp.flags.few, comercio_incompleto: rp.flags.shops },
    },
    destino: x.dest ? {
      nome: x.dest.name, lat: x.dest.lat, lon: x.dest.lon, cenario: x.scenario,
      tempo_min: rp.times ? { mediana: round1(rp.times.med), minimo: round1(rp.times.min), maximo: round1(rp.times.max) } : null,
    } : null,
    estacoes: rp.stations.map((s) => ({ nome: s.name, linhas: s.lines, lat: s.lat, lon: s.lon })),
    comercio: rp.pois || [],
    fontes: {
      ruas: "Prefeitura de São Paulo / CET, classificação viária (GeoSampa). Numeração no trecho interpolada ao longo de cada quadra.",
      dados_atualizados: x.meta.built || null, crime: x.meta.crime_window || null, osm: x.meta.osm_date || null,
      metodo: new URL("fontes.html", x.pageUrl).href,
    },
  };
  return JSON.stringify(out, null, 2);
}
