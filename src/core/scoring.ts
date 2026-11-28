// Score, filters, colour classes, the painted grid and the bairro ranking.
// Hot loops over ~24k squares live here on typed arrays; React only sees the small derived results.
import type { City } from "./city";
import {
  ALERTS, BLUE, DIVERGING, FILTERED, RED, UNCERTAIN,
  type LayerCtx, type LayerDef, type Scenario, type Weights,
} from "./model";

export interface ScoreParams {
  weights: Weights; scenario: Scenario; maxc: number; nearMetro: boolean; metroD: number;
  hideUncertain: boolean; hasDest: boolean;
}
export interface LegendInfo {
  cat: boolean; colors: string[]; ticks: { pos: number; text: string }[]; words: [string, string];
  uncertain: boolean;
}
export interface RankRow {
  name: string; distrito: string; score: number; minutes: number | null; rob: number; trend: number | null;
  lat: number; lon: number; ok: number; n: number; warnPct: number;
}

const hexRgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as [number, number, number];
const RGB = new Map<string, [number, number, number]>();
for (const h of [...BLUE, ...RED, ...DIVERGING, FILTERED, UNCERTAIN, ...ALERTS.map((a) => a.col)]) RGB.set(h, hexRgb(h));

export class Scorer {
  readonly score: Float32Array;
  readonly ok: Uint8Array;
  readonly hidden: Uint8Array;
  times: Float32Array | null = null;
  flaggedInFilters = 0;
  private breaks: number[] = [];
  private palette = BLUE;
  private readonly img: ImageData;
  private readonly canvas: HTMLCanvasElement;
  private readonly C: City;

  constructor(C: City) {
    this.C = C;
    this.score = new Float32Array(C.N);
    this.ok = new Uint8Array(C.N);
    this.hidden = new Uint8Array(C.N);
    const g = C.D.grid;
    this.canvas = document.createElement("canvas");
    this.canvas.width = g.ncols;
    this.canvas.height = g.nrows;
    this.img = new ImageData(g.ncols, g.nrows);
  }

  get ctx(): LayerCtx { return { C: this.C, score: this.score, times: this.times }; }

  recompute(p: ScoreParams) {
    const { D, N, flags, stDist } = this.C, w = p.weights;
    const tot = w.ss + w.sg + w.se + w.sc || 1;
    const st = stDist[p.scenario];
    let flagged = 0;
    for (let c = 0; c < N; c++) {
      this.score[c] = (w.ss * D.ss[c] + w.sg * D.sg[c] + w.se * D.se[c] + w.sc * D.sc[c]) / tot;
      const timeOk = !p.hasDest || !this.times || this.times[c] <= p.maxc;
      const pass = timeOk && (!p.nearMetro || st[c] <= p.metroD);
      if (pass && flags[c]) flagged++;
      this.hidden[c] = p.hideUncertain && flags[c] ? 1 : 0;
      this.ok[c] = pass && !this.hidden[c] ? 1 : 0;
    }
    this.flaggedInFilters = flagged;
  }

  /** colour classes come from the squares that pass the filters: "which of my options is best" */
  classify(layer: LayerDef) {
    if (layer.cat) { this.breaks = []; return; }
    this.palette = layer.dir === "bad" ? RED : layer.dir === "div" ? DIVERGING : BLUE;
    if (layer.fixed) { this.breaks = layer.fixed; return; }
    const { N, flags } = this.C, x = this.ctx;
    let vals: number[] = [];
    for (let c = 0; c < N; c++) {
      if (!this.ok[c] || (layer.uncertain && flags[c] & layer.uncertain)) continue;
      const v = layer.get(c, x);
      if (v != null && isFinite(v)) vals.push(v);
    }
    if (vals.length < 20) {
      vals = [];
      for (let c = 0; c < N; c++) { const v = layer.get(c, x); if (v != null && isFinite(v)) vals.push(v); }
    }
    vals.sort((a, b) => a - b);
    this.breaks = [1, 2, 3, 4, 5, 6].map((k) => vals[Math.floor((k * vals.length) / 7)] ?? 0);
  }

  colorFor(v: number | null, layer: LayerDef): string | null {
    if (v == null || !isFinite(v)) return null;
    if (layer.cat) return ALERTS[v].col;
    let k = 0;
    while (k < this.breaks.length && v >= this.breaks[k]) k++;
    if (layer.dir === "low") k = this.palette.length - 1 - k;
    return this.palette[k];
  }

  /** one pixel per square; returns a data URL for the map's image overlay */
  paint(layer: LayerDef): string {
    const { D, N, flags } = this.C, g = D.grid, px = this.img.data, x = this.ctx;
    px.fill(0);
    for (let c = 0; c < N; c++) {
      if (this.hidden[c]) continue; // removed by the "dados incertos" switch: transparent
      const o = ((g.nrows - 1 - D.j[c]) * g.ncols + D.i[c]) * 4;
      let col = this.ok[c] ? this.colorFor(layer.get(c, x), layer) : null, alpha = col ? 178 : 90;
      if (col && layer.uncertain && flags[c] & layer.uncertain) { col = UNCERTAIN; alpha = 170; }
      const [r, gg, b] = RGB.get(col || FILTERED)!;
      px[o] = r; px[o + 1] = gg; px[o + 2] = b; px[o + 3] = alpha;
    }
    this.canvas.getContext("2d")!.putImageData(this.img, 0, 0);
    return this.canvas.toDataURL();
  }

  legend(layer: LayerDef): LegendInfo {
    if (layer.cat) return { cat: true, colors: ALERTS.map((a) => a.col), ticks: [], words: ["", ""], uncertain: false };
    const colors = layer.dir === "low" ? [...this.palette].reverse() : this.palette;
    const words = ({ low: ["mais rápido", "mais demorado"], bad: ["menos", "mais"], div: ["caindo", "subindo"], up: ["pior", "melhor"] } as const)[layer.dir ?? "up"];
    return {
      cat: false, colors, words: [words[0], words[1]], uncertain: !!layer.uncertain,
      ticks: this.breaks.map((t, i) => ({ pos: (100 * (i + 1)) / 7, text: layer.fmt(t) })),
    };
  }

  ranking(): { rows: RankRow[]; total: number } {
    const { D, N, flags, cellLat, cellLon, bairroMeta, meta } = this.C;
    type Acc = { n: number; ok: number; s: number; rob: number; t: number[]; lat: number; lon: number; fc: number };
    const acc = new Map<number, Acc>();
    for (let c = 0; c < N; c++) {
      const b = D.b[c];
      if (b < 0) continue;
      let a = acc.get(b);
      if (!a) { a = { n: 0, ok: 0, s: 0, rob: 0, t: [], lat: 0, lon: 0, fc: 0 }; acc.set(b, a); }
      a.n++; a.lat += cellLat[c]; a.lon += cellLon[c];
      if (!this.ok[c]) continue;
      a.ok++; a.s += this.score[c]; a.rob += D.rob[c];
      if (flags[c] & 3) a.fc++;
      if (this.times) a.t.push(this.times[c]);
    }
    const by = meta.base_years || [];
    const rows = [...acc.entries()].filter(([, a]) => a.ok >= 3 && a.ok / a.n >= 0.4).map(([b, a]): RankRow => {
      a.t.sort((x, y) => x - y);
      const name = D.bairros[b], bm = bairroMeta[name] || ({} as Record<string, unknown>);
      const base = by.reduce((s, y) => s + (Number(bm[String(y)]) || 0), 0) / (by.length || 1), cur = Number(bm["12m"]) || 0;
      return {
        name, distrito: String(bm.distrito ?? ""), score: a.s / a.ok, minutes: a.t.length ? a.t[a.t.length >> 1] : null,
        rob: a.rob / a.ok, trend: base >= 20 ? (100 * (cur - base)) / base : null, lat: a.lat / a.n, lon: a.lon / a.n,
        ok: a.ok, n: a.n, warnPct: a.fc / a.ok >= 0.5 ? Math.round((100 * a.fc) / a.ok) : 0,
      };
    }).sort((x, y) => y.score - x.score);
    return { rows: rows.slice(0, 150), total: rows.length };
  }
}
