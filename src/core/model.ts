// What the map can show and how the score is made. Pure definitions: no DOM, no state.
import type { City } from "./city";

export const BLUE = ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"];
export const RED = ["#fbd9d6", "#f5b1ab", "#ee8a82", "#e34948", "#c23634", "#972726", "#6b1b1a"];
export const DIVERGING = ["#184f95", "#3987e5", "#9ec5f4", "#f0efec", "#f5b1ab", "#e34948", "#972726"];
export const FILTERED = "#d9d8d2";
export const UNCERTAIN = "#c3cad8"; // grey with a slight blue tint: this square's number is unreliable
export const ALERTS = [
  { col: "#f0efec", label: "Sem alerta" },
  { col: "#eb6834", label: "Crime provavelmente subnotificado" },
  { col: "#2a78d6", label: "Poucos registros de crime" },
  { col: "#1baf7a", label: "Comércio talvez incompleto no mapa" },
];

export type CriterionKey = "ss" | "sg" | "se" | "sc";
export interface Criterion { key: CriterionKey; label: string; short: string; w: number; help: string }
// w = % of the score; linked sliders keep the sum at 100. Commute is a filter, not a weight.
export const CRITERIA: Criterion[] = [
  { key: "ss", label: "Segurança na rua", short: "Segur.", w: 43, help: "Roubos e furtos a pedestres nos últimos 12 meses, comparado com o resto da cidade (100 = dos mais seguros). Onde aparece ⚠, os registros podem estar abaixo da realidade." },
  { key: "sg", label: "Árvores e verde", short: "Verde", w: 21, help: "Verde visto por satélite + árvores de rua, comparado com o resto da cidade." },
  { key: "se", label: "Tudo a pé", short: "A pé", w: 21, help: "Mercado, padaria, farmácia, praça e pet a até 5 min = 100; a 15 min ou mais = 0." },
  { key: "sc", label: "Rua calma", short: "Calma", w: 15, help: "Longe de avenidas e com ruas locais em volta." },
];
export type Weights = Record<CriterionKey, number>;
export const DEFAULT_WEIGHTS = Object.fromEntries(CRITERIA.map((c) => [c.key, c.w])) as Weights;

/** move one weight; the others shrink or grow in proportion so the four always sum to 100 */
export function setWeight(w: Weights, key: CriterionKey, value: number): Weights {
  const others = CRITERIA.map((c) => c.key).filter((k) => k !== key);
  const rest = 100 - value;
  const sum = others.reduce((a, k) => a + w[k], 0);
  const raw = others.map((k) => (sum > 0 ? (w[k] * rest) / sum : rest / others.length));
  const fl = raw.map(Math.floor);
  let left = rest - fl.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - fl[i], i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { fl[i]++; left--; } });
  const out = { ...w, [key]: value };
  others.forEach((k, i) => { out[k] = fl[i]; });
  return out;
}

/** what a layer needs to read a value: the city and the current score / commute times */
export interface LayerCtx { C: City; score: Float32Array; times: Float32Array | null }
export type LayerDir = "up" | "low" | "bad" | "div";
export interface LayerDef {
  id: string; label: string; dir?: LayerDir; fixed?: number[]; cat?: boolean; needsDest?: boolean;
  uncertain?: number; // flag bits that make this layer's value unreliable
  get: (c: number, x: LayerCtx) => number | null;
  fmt: (v: number) => string;
}
const f0 = (v: number) => v.toFixed(0);
export const LAYERS: LayerDef[] = [
  { id: "score", uncertain: 7, label: "Nota geral, 0 a 100 (seus pesos)", get: (c, x) => x.score[c], dir: "up", fmt: f0 },
  { id: "commute", label: "Tempo porta a porta até o destino (min)", get: (c, x) => (x.times ? x.times[c] : null), dir: "low", fixed: [15, 20, 25, 30, 35, 45], fmt: f0, needsDest: true },
  { id: "ss", uncertain: 3, label: "Segurança (percentil, 100 = mais seguro)", get: (c, x) => x.C.D.ss[c], dir: "up", fmt: f0 },
  { id: "rob", uncertain: 3, label: "Roubos na rua / km² / ano (últimos 12 meses)", get: (c, x) => x.C.D.rob[c], dir: "bad", fmt: f0 },
  { id: "robn", uncertain: 3, label: "Roubos na rua à noite / km² / ano", get: (c, x) => x.C.D.robn[c], dir: "bad", fmt: f0 },
  { id: "trend", uncertain: 3, label: "Tendência dos roubos (últimos 12 meses vs anos-base, %)", dir: "div", fixed: [-40, -20, -5, 5, 20, 40],
    get: (c, { C: { D } }) => (D.rob0[c] >= 15 ? (100 * (D.rob[c] - D.rob0[c])) / D.rob0[c] : null), fmt: (v) => (v > 0 ? "+" : "") + v.toFixed(0) },
  { id: "sg", label: "Verde (satélite + árvores de rua)", get: (c, x) => x.C.D.sg[c], dir: "up", fmt: f0 },
  { id: "se", uncertain: 4, label: "Tudo a pé (0-100)", get: (c, x) => x.C.D.se[c], dir: "up", fmt: f0 },
  { id: "sc", label: "Rua calma (0-100)", get: (c, x) => x.C.D.sc[c], dir: "up", fmt: f0 },
  { id: "luz", label: "Postes de iluminação num raio de 150 m", get: (c, x) => x.C.D.luz[c], dir: "up", fmt: f0 },
  { id: "alerts", label: "⚠ Alertas de dados (subnotificação, dados escassos)", cat: true,
    get: (c, x) => { const f = x.C.flags[c]; return f & 2 ? 1 : f & 1 ? 2 : f & 4 ? 3 : 0; }, fmt: (v) => ALERTS[v].label },
];
export const layerById = (id: string) => LAYERS.find((l) => l.id === id) ?? LAYERS[0];
/** the trend layer names the base years of this data release */
export const layerLabel = (l: LayerDef, baseLabel?: string) =>
  l.id === "trend" && baseLabel ? `Tendência dos roubos (últimos 12 meses vs ${baseLabel}, %)` : l.label;

export const OVERLAYS = [
  { id: "bairros", label: "Bairros (aprox.)", on: true },
  { id: "rail", label: "Metrô e trem", on: true },
  { id: "imoveis", label: "Meus imóveis", on: true },
  { id: "greens", label: "Praças e parques", on: false },
  { id: "bigroads", label: "Vias arteriais", on: false },
  { id: "pois", label: "Mercado, padaria, farmácia, pet (com zoom)", on: false },
  { id: "distritos", label: "Distritos oficiais", on: false },
] as const;
export type OverlayId = (typeof OVERLAYS)[number]["id"];

export const POI_STYLE: Record<string, [string, string]> = {
  supermarket: ["Supermercado", "#2a78d6"], hortifruti: ["Hortifruti", "#2a78d6"], minimarket: ["Mercadinho", "#2a78d6"],
  butcher: ["Açougue", "#2a78d6"], market: ["Mercado", "#2a78d6"], feira: ["Feira livre", "#2a78d6"],
  bakery: ["Padaria", "#eb6834"], pharmacy: ["Farmácia", "#1baf7a"], vet: ["Veterinário", "#6250d6"],
  petshop: ["Pet shop", "#6250d6"], dog_park: ["Cachorródromo", "#6250d6"],
};
export interface Poi { c: string; n: string | null; x: number; y: number }

export const SCENARIO_HINT = {
  now: "Linha 6 fora do cálculo: hoje opera só em dias úteis, das 10h às 15h, com trem a cada ~20 min (6 estações).",
  l6: "Simula a Linha 6 inteira (Brasilândia–São Joaquim) operando em horário normal.",
} as const;
export type Scenario = keyof typeof SCENARIO_HINT;
