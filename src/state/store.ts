// UI state. Heavy per-square arrays live in the Scorer (src/core/scoring.ts); this store keeps what the
// panels render and what the user chose. src/app/app.ts reacts to changes and drives the map.
import { create } from "zustand";
import { DEFAULT_WEIGHTS, OVERLAYS, type OverlayId, type Scenario, type Weights } from "@/core/model";
import type { LegendInfo, RankRow } from "@/core/scoring";
import { EMPTY_FILTERS, type ImFilters, type Imovel } from "@/core/imoveis";
import type { Ring } from "@/region/geometry";
import type { RegionReport } from "@/region/report";

export interface Dest { lat: number; lon: number; name: string }
export type Details = { kind: "cell"; c: number } | { kind: "imovel"; id: string } | null;
export type DrawMode = "draw" | "pan"; // drag draws / drag moves the map (taps add corners in both)
export type PanelSnap = "peek" | "half" | "full";

export interface RegionState {
  drawing: DrawMode | null;  // being drawn right now
  draftCount: number;        // corners placed so far while drawing
  ring: Ring | null;         // the finished, editable polygon
  report: RegionReport | null;
  history: (Ring | null)[];  // previous shapes (null = no region), for "Desfazer"
  detailsOpen: boolean;
}

export interface ImDialog { open: boolean; editId: string | null; seed: Partial<Imovel> | null; loc: { lat: number; lon: number; label?: string } | null }

export interface AppState {
  status: "loading" | "ready" | "error";
  dataDates: string;
  dest: Dest | null;
  destStatus: string;
  scenario: Scenario;
  weights: Weights;
  maxc: number;
  nearMetro: boolean;
  metroD: number;
  hideUncertain: boolean;
  layer: string;
  opacity: number;           // 0-100, colour strength of the squares
  overlays: Record<OverlayId, boolean>;
  timesVersion: number;      // bumps when commute times arrive
  derived: { ranking: RankRow[]; rankTotal: number; legend: LegendInfo | null; flagged: number; version: number }; // version: bumps on every repaint
  picking: { text: string } | null;
  details: Details;
  region: RegionState;
  imoveis: Imovel[];
  imFilters: ImFilters;
  imDialog: ImDialog;
  panel: PanelSnap;          // phones: how far the bottom panel is pulled up
}

const OPACITY_KEY = "omsp.cellop";
function storedOpacity() {
  try {
    const v = localStorage.getItem(OPACITY_KEY);
    if (v != null && +v >= 0 && +v <= 100) return +v;
  } catch { /* storage blocked */ }
  return 100;
}
export function rememberOpacity(v: number) {
  try { localStorage.setItem(OPACITY_KEY, String(v)); } catch { /* storage blocked */ }
}

export const useApp = create<AppState>(() => ({
  status: "loading",
  dataDates: "",
  dest: null,
  destStatus: "",
  scenario: "now",
  weights: { ...DEFAULT_WEIGHTS },
  maxc: 35,
  nearMetro: false,
  metroD: 800,
  hideUncertain: false,
  layer: "score",
  opacity: storedOpacity(),
  overlays: Object.fromEntries(OVERLAYS.map((o) => [o.id, o.on])) as Record<OverlayId, boolean>,
  timesVersion: 0,
  derived: { ranking: [], rankTotal: 0, legend: null, flagged: 0, version: 0 },
  picking: null,
  details: null,
  region: { drawing: null, draftCount: 0, ring: null, report: null, history: [], detailsOpen: false },
  imoveis: [],
  imFilters: { ...EMPTY_FILTERS },
  imDialog: { open: false, editId: null, seed: null, loc: null },
  panel: "half",
}));

export const set = useApp.setState;
export const get = useApp.getState;
export const setRegion = (patch: Partial<RegionState>) => set((s) => ({ region: { ...s.region, ...patch } }));
