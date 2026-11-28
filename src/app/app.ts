// The controller: loads the city, owns the map engine, the scorer and the region editor, and keeps them in
// step with the store. Components call the actions exported here; they never touch Leaflet directly.
import type L from "leaflet";
import { toast } from "sonner";
import { bairroName, distritoName, loadCity, type City } from "@/core/city";
import { brlShort, copyText, downloadText, inCity, isPhone } from "@/core/format";
import { router, type RoutePath } from "@/core/routing";
import { reverseGeocode } from "@/core/geocode";
import { Scorer } from "@/core/scoring";
import { layerById, layerLabel, OVERLAYS, type OverlayId, type Scenario } from "@/core/model";
import { b64, clean, loadImoveis, mergeImoveis, passes, saveImoveis, shareLink, total, type Imovel } from "@/core/imoveis";
import { MapEngine, esc } from "@/map/engine";
import { RegionEditor } from "@/map/regionEditor";
import { fileBase, namedStreets, poisIn, reportJson, streetsFor, streetsTxt, summarise, type RegionReport } from "@/region/report";
import type { Ring } from "@/region/geometry";
import { get, set, setRegion, rememberOpacity, useApp, type Dest, type DrawMode } from "@/state/store";
import { confirmDialog } from "@/state/confirm";

let C: City | null = null;
let S: Scorer | null = null;
let engine: MapEngine | null = null;
let editor: RegionEditor | null = null;

/** read-only access for components that render per-square details */
export const ctx = () => (C && S ? { C, S } : null);

// ---------------------------------------------------------------- boot
export async function boot(mapEl: HTMLElement) {
  if (engine) return; // React strict mode mounts twice in development
  engine = new MapEngine(mapEl);
  editor = new RegionEditor(engine.map, {
    onDraft: (n) => setRegion({ draftCount: n }),
    onFinish: (ring) => { pushHistory(); setRegion({ drawing: null, draftCount: 0 }); setRing(ring, true); },
    onEdit: (ring, done) => {
      if (!done) { liveArea(ring); return; }
      clearTimeout(liveT); liveT = 0; // a late live update must not overwrite the full analysis
      pushHistory();
      setRing(ring, false);
    },
    onCancel: (dropped) => {
      const mode = get().region.drawing ?? "draw";
      setRegion({ drawing: null, draftCount: 0 });
      editor?.show(get().region.ring);
      if (dropped) toast("Desenho cancelado", { action: { label: "Retomar", onClick: () => resumeDrawing(mode) } });
    },
  });
  if (import.meta.env.DEV) Object.assign(window, { __omsp: { engine, editor, get } }); // for debugging in the console
  try {
    C = await loadCity();
  } catch (err) {
    console.error(err);
    set({ status: "error" });
    return;
  }
  S = new Scorer(C);
  // the transit network (3+ MB) loads only once someone chooses or starts looking for a destination
  engine.init(C, {
    interceptClick: (e) => interceptClick(e),
    onCell: (c) => showCell(c),
    hoverHtml,
  });
  set({ dataDates: dataDates(C), imoveis: loadImoveis() });

  subscribe();
  const sharedRegion = restoreFromUrl();
  for (const o of OVERLAYS) if (get().overlays[o.id]) engine.setOverlay(o.id, true);
  applyOpacity();
  update();
  syncImoveisOnMap();
  set({ status: "ready" });
  if (sharedRegion) {
    setRing(sharedRegion, false);
    if (!get().dest) { const b = editor.bounds(); if (b) engine.map.fitBounds(b, { padding: [30, 30], maxZoom: 16 }); }
  }
  importSharedImoveis();
  document.addEventListener("keydown", (e) => { // Ctrl+Z undoes region edits (while drawing, the editor handles it)
    if (!(e.key === "z" && (e.ctrlKey || e.metaKey)) || get().region.drawing) return;
    if ((e.target as HTMLElement)?.closest?.("input, textarea, select, [contenteditable]")) return;
    if (get().region.history.length) { e.preventDefault(); undoRegion(); }
  });
}

let routerP: Promise<unknown> | null = null;
/** start loading the transit network (idempotent; a failed load is retried next time) */
export function warmRouter(): Promise<unknown> | null {
  if (!C) return null;
  if (!routerP) {
    routerP = router.init(C);
    routerP.catch((e) => { console.error(e); routerP = null; });
  }
  return routerP;
}

function dataDates(C: City) {
  const m = C.meta, d = m.built ? new Date(m.built).toLocaleDateString("pt-BR") : "—";
  const [y, mo] = String(m.crime_last || "").split("-");
  const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `Dados atualizados em ${d}${mo ? ` · crimes até ${months[+mo - 1]}/${y}` : ""} · atualização automática toda semana`;
}

export const invalidateMapSize = () => engine?.map.invalidateSize();

// ---------------------------------------------------------------- store → map
function subscribe() {
  let prev = get();
  useApp.subscribe((s) => {
    const p = prev;
    prev = s;
    if (s.weights !== p.weights || s.maxc !== p.maxc || s.nearMetro !== p.nearMetro || s.metroD !== p.metroD ||
        s.hideUncertain !== p.hideUncertain || s.scenario !== p.scenario || s.layer !== p.layer ||
        s.timesVersion !== p.timesVersion || s.dest !== p.dest) scheduleUpdate();
    if (s.opacity !== p.opacity || s.region.drawing !== p.region.drawing) applyOpacity();
    if (s.overlays !== p.overlays)
      for (const o of OVERLAYS) if (s.overlays[o.id] !== p.overlays[o.id]) engine?.setOverlay(o.id as OverlayId, s.overlays[o.id]);
    if (s.imoveis !== p.imoveis || s.imFilters !== p.imFilters || s.timesVersion !== p.timesVersion) syncImoveisOnMap();
    if (s.dest !== p.dest || s.scenario !== p.scenario || s.hideUncertain !== p.hideUncertain || s.region.ring !== p.region.ring) writeUrl();
    if (s.scenario !== p.scenario) computeTimes();
    if (s.details !== p.details && !s.details) engine?.select(null);
  });
}

function applyOpacity() {
  const s = get();
  engine?.setCellOpacity((s.opacity / 100) * (s.region.drawing ? 0.4 : 1));
}
export function setOpacity(v: number) {
  set({ opacity: v });
  rememberOpacity(v);
}

let queued = false;
function scheduleUpdate() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; update(); });
}
function update() {
  if (!C || !S || !engine) return;
  const s = get();
  let layer = layerById(s.layer);
  if (layer.needsDest && !S.times) { layer = layerById("score"); if (s.layer !== "score") set({ layer: "score" }); }
  S.recompute({ weights: s.weights, scenario: s.scenario, maxc: s.maxc, nearMetro: s.nearMetro, metroD: s.metroD, hideUncertain: s.hideUncertain, hasDest: !!s.dest });
  S.classify(layer);
  engine.setCells(S.paint(layer));
  const { rows, total } = S.ranking();
  set((st) => ({ derived: { ranking: rows, rankTotal: total, legend: S!.legend(layer), flagged: S!.flaggedInFilters, version: st.derived.version + 1 } }));
  refreshRegion();
}

function hoverHtml(c: number): string | null {
  const s = get();
  if (!C || !S || s.picking || s.region.drawing) return null;
  const layer = layerById(s.layer), v = layer.get(c, S.ctx);
  return `<b>${esc(bairroName(C, c))}</b> <span class="tip-d">(${esc(distritoName(C, c))})</span><br>${esc(layerLabel(layer, C.meta.base_label))}: <b>${v == null || !isFinite(v) ? "—" : esc(layer.fmt(v))}</b>${S.ok[c] ? "" : '<br><span class="tip-d">fora dos filtros</span>'}`;
}

// ---------------------------------------------------------------- url
function writeUrl() {
  const s = get(), p = new URLSearchParams();
  if (s.dest) { p.set("d", `${s.dest.lat.toFixed(5)},${s.dest.lon.toFixed(5)}`); p.set("n", s.dest.name); }
  if (s.scenario !== "now") p.set("s", s.scenario);
  if (s.hideUncertain) p.set("u", "0");
  if (s.region.ring) p.set("r", s.region.ring.map(([x, y]) => `${y.toFixed(5)},${x.toFixed(5)}`).join(";"));
  const q = p.toString();
  history.replaceState(null, "", location.pathname + (q ? `?${q}` : "") + location.hash);
}
function restoreFromUrl(): Ring | null {
  const p = new URLSearchParams(location.search);
  if (p.get("s") === "l6") set({ scenario: "l6" });
  if (p.get("u") === "0") set({ hideUncertain: true });
  const d = (p.get("d") || "").split(",").map(Number);
  if (d.length === 2 && d.every(isFinite)) setDestination({ lat: d[0], lon: d[1], name: p.get("n") || "Destino" });
  const r = String(p.get("r") || "").split(";").map((x) => x.split(",").map(Number))
    .filter((x) => x.length === 2 && x.every(isFinite) && inCity(x[0], x[1])).slice(0, 200).map(([lat, lon]) => [lon, lat] as [number, number]);
  return r.length >= 3 ? r : null;
}
export const pageUrl = () => location.origin + location.pathname + location.search;

// ---------------------------------------------------------------- destination + routing
export function setDestination(dest: Dest, opts: { keepView?: boolean } = {}) {
  if (!inCity(dest.lat, dest.lon)) {
    toast.error("Por enquanto o site cobre só a cidade de São Paulo.", { description: "Escolha um ponto dentro do município." });
    return;
  }
  const d = { lat: dest.lat, lon: dest.lon, name: (dest.name || "Destino").slice(0, 40) };
  if (S) S.times = null;
  set({ dest: d });
  engine?.setDest(d, (lat, lon) => setDestination({ lat, lon, name: get().dest?.name || "Destino" }, { keepView: true }));
  if (!opts.keepView) engine?.view(d.lat, d.lon, Math.max(engine.map.getZoom(), 13));
  document.title = `Onde morar perto de ${d.name} · Onde Morar Em SP`;
  timesKey = null;
  computeTimes();
}
export function clearDestination() {
  if (S) S.times = null;
  timesKey = null;
  set({ dest: null, destStatus: "" });
  engine?.setDest(null, () => {});
  document.title = "Onde Morar Em SP";
}
export function renameDestination(name: string) {
  const d = get().dest;
  if (!d) return;
  const nd = { ...d, name: name.trim().slice(0, 40) || "Destino" };
  set({ dest: nd });
  engine?.setDest(nd, (lat, lon) => setDestination({ lat, lon, name: get().dest?.name || "Destino" }, { keepView: true }));
  document.title = `Onde morar perto de ${nd.name} · Onde Morar Em SP`;
}
export async function pickDestinationOnMap() {
  const ll = await pickOnMap("Toque no mapa onde fica o seu destino");
  if (!ll) return;
  setDestination({ lat: ll.lat, lon: ll.lng, name: "Ponto escolhido" }, { keepView: true });
  const name = await reverseGeocode(ll.lat, ll.lng);
  if (name && get().dest?.name === "Ponto escolhido") renameDestination(name);
}

let timesKey: string | null = null;
async function computeTimes() {
  const d = get().dest;
  if (!d || !S || !C) return;
  const scenario = get().scenario;
  const key = `${d.lat.toFixed(5)},${d.lon.toFixed(5)},${scenario}`;
  if (timesKey === key) return;
  timesKey = key;
  try {
    if (!router.ready) set({ destStatus: "Carregando a rede de transporte…" });
    await warmRouter();
    if (timesKey !== key) return;
    set({ destStatus: "Calculando tempos de transporte…" });
    const r = await router.times({ lat: d.lat, lon: d.lon }, scenario as Scenario);
    if (timesKey !== key) return; // a newer request superseded this one
    S.times = r.times;
    let reach = 0;
    for (let c = 0; c < r.times.length; c++) if (r.times[c] <= 45) reach++;
    set((s) => ({ timesVersion: s.timesVersion + 1, destStatus: `${reach.toLocaleString("pt-BR")} quadras a até 45 min (calculado em ${r.ms} ms).` }));
  } catch (e) {
    console.error(e);
    timesKey = null; // let the next attempt run
    set({ destStatus: "Não foi possível calcular os tempos agora. Verifique a conexão e escolha o destino de novo." });
  }
}
export async function routeFor(c: number): Promise<RoutePath | null> {
  if (!get().dest || !S?.times) return null;
  const key = timesKey, p = await router.path(c);
  return key === timesKey ? p : null;
}

// ---------------------------------------------------------------- picking a point
let pickResolve: ((ll: L.LatLng | null) => void) | null = null;
export function pickOnMap(text: string): Promise<L.LatLng | null> {
  cancelPick();
  if (get().region.drawing) cancelDrawing();
  set({ picking: { text }, details: null, panel: "peek" });
  return new Promise((resolve) => { pickResolve = resolve; });
}
export function cancelPick() {
  if (pickResolve) pickResolve(null);
  pickResolve = null;
  if (get().picking) set({ picking: null });
}
function interceptClick(e: L.LeafletMouseEvent) {
  if (editor?.interceptClick(e)) return true;
  if (pickResolve) {
    const r = pickResolve;
    pickResolve = null;
    set({ picking: null });
    r(e.latlng);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- details
// one side panel at a time: a square / an ad, or the region report. On phones these panels come up from
// the bottom: the controls panel folds down and the map scrolls so the subject stays visible above them.
export const PHONE_SHEET = { details: 0.62, region: 0.6 }; // share of the screen height
export const DESKTOP_SHEET = { details: 420, region: 440 };  // px, right side
/** width of the side panel covering the right of the map on desktop (0 on phones / when closed) */
export function sheetWidth(): number {
  const s = get();
  if (isPhone()) return 0;
  return s.region.detailsOpen && s.region.report ? DESKTOP_SHEET.region : s.details ? DESKTOP_SHEET.details : 0;
}
const afterLayout = (fn: () => void) => setTimeout(fn, 60); // the map resizes when the controls panel folds

export function showCell(c: number) {
  engine?.select(c);
  set((s) => ({ details: { kind: "cell", c }, region: { ...s.region, detailsOpen: false }, ...(isPhone() ? { panel: "peek" as const } : {}) }));
  if (isPhone() && C) { const lat = C.cellLat[c], lon = C.cellLon[c]; afterLayout(() => engine?.showAbove(lat, lon, PHONE_SHEET.details)); }
  else if (C) { const lat = C.cellLat[c], lon = C.cellLon[c]; afterLayout(() => engine?.keepLeftOf(lat, lon, sheetWidth())); }
}
export function closeDetails() { set({ details: null }); }
export function flyTo(lat: number, lon: number, zoom = 15) {
  engine?.view(lat, lon, zoom);
  if (isPhone()) set({ panel: "peek" });
}

// ---------------------------------------------------------------- region
let clearedToast: string | number | null = null;
export function startDrawing(mode: DrawMode = "draw") {
  cancelPick();
  if (clearedToast != null) { toast.dismiss(clearedToast); clearedToast = null; } // its "Desfazer" no longer applies
  editor?.show(null); // the current region stays in the store until the new one is done
  editor?.start(mode);
  set({ details: null, panel: "peek" });
  setRegion({ drawing: mode, draftCount: 0, detailsOpen: false });
}
function resumeDrawing(mode: DrawMode) {
  if (get().region.drawing) return;
  cancelPick();
  editor?.show(null);
  editor?.resume(mode);
  set({ details: null, panel: "peek" });
  setRegion({ drawing: mode, detailsOpen: false });
}
export function setDrawMode(mode: DrawMode) { editor?.setMode(mode); setRegion({ drawing: mode }); }
export function cancelDrawing() { editor?.cancel(); }
export function finishDrawing() { editor?.finish(); }
export function undoPoint() { editor?.undoPoint(); }

/** remember the current shape (or "no region") before changing it, so "Desfazer" can go back step by step */
function pushHistory() {
  const r = get().region;
  setRegion({ history: [...r.history.slice(-29), r.ring] });
}
export function undoRegion() {
  const r = get().region;
  if (!r.history.length || r.drawing) return;
  const prev = r.history[r.history.length - 1];
  setRegion({ history: r.history.slice(0, -1) });
  if (prev) setRing(prev, false);
  else removeRegion();
}
function removeRegion() {
  runId++;
  editor?.show(null);
  setRegion({ ring: null, report: null, detailsOpen: false });
}
export function clearRegion() {
  if (!get().region.ring) return;
  pushHistory(); // "Desfazer" brings it back
  removeRegion();
  clearedToast = toast("Região apagada", {
    action: { label: "Desfazer", onClick: () => { if (!get().region.ring && !get().region.drawing) undoRegion(); } },
  });
}
export function fitRegion() {
  if (isPhone()) { set({ panel: "peek" }); afterLayout(() => fitRegionAbove(0)); return; }
  const b = editor?.bounds();
  if (b) engine?.map.fitBounds(b, { paddingTopLeft: [40, 72], paddingBottomRight: [sheetWidth() + 40, 40], maxZoom: 17 });
}
/** desktop: if the open side panel hides part of the region, slide the map (zooming out only if needed) */
function keepRegionVisible() {
  const b = editor?.bounds(), map = engine?.map, w = sheetWidth();
  if (!b || !map || !w) return;
  const size = map.getSize(), ne = map.latLngToContainerPoint(b.getNorthEast()), sw = map.latLngToContainerPoint(b.getSouthWest());
  if (ne.x <= size.x - w - 16 && sw.x >= 16 && ne.y >= 60 && sw.y <= size.y - 16) return;
  map.fitBounds(b, { paddingTopLeft: [40, 72], paddingBottomRight: [w + 40, 40], maxZoom: map.getZoom() });
}
let reopenHintShown = false;
/** `fromPanel`: the user closed the panel itself; the first time, say where to reopen it */
export function openRegionDetails(open = true, fromPanel = false) {
  if (open) set({ details: null, ...(isPhone() ? { panel: "peek" as const } : {}) });
  setRegion({ detailsOpen: open });
  if (open) afterLayout(() => (isPhone() ? fitRegionAbove(PHONE_SHEET.region) : keepRegionVisible()));
  if (!open && fromPanel && !reopenHintShown && get().region.ring) {
    reopenHintShown = true;
    toast("Para reabrir os detalhes, use “Ver região” no canto do mapa.");
  }
}
/** fit the region in the part of the map not covered by a bottom panel taking `share` of the screen */
function fitRegionAbove(share: number) {
  const b = editor?.bounds(), map = engine?.map;
  if (!b || !map) return;
  const covered = Math.max(0, window.innerHeight * share - (window.innerHeight - map.getSize().y));
  map.fitBounds(b, { paddingTopLeft: [24, 72], paddingBottomRight: [24, covered + 24], maxZoom: 17 });
}

let runId = 0;
function setRing(ring: Ring, open: boolean) {
  editor?.show(ring);
  setRegion({ ring });
  if (open && !isPhone()) openRegionDetails(true);
  if (open && isPhone()) { set({ panel: "half" }); afterLayout(() => fitRegionAbove(0)); } // the map shrinks to the top half
  analyse(ring);
}
async function analyse(ring: Ring) {
  if (!C || !S) return;
  const id = ++runId, sum = summarise(C, S, ring, get().scenario), prev = get().region.report;
  // keep the previous lists on screen while the new ones load (they are replaced in a moment)
  const report: RegionReport = { ...sum, pois: prev?.pois ?? null, streets: prev?.streets ?? null, streetError: prev?.streetError ?? null, loading: true };
  setRegion({ report });
  const [pois, st] = await Promise.all([
    poisIn(ring).catch((e) => { console.error(e); return []; }),
    streetsFor(C, ring, sum.area),
  ]);
  if (id !== runId) return;
  setRegion({ report: { ...get().region.report!, pois, ...st, loading: false } });
}
let liveT = 0;
function liveArea(ring: Ring) { // while a corner is dragged: only the cheap numbers, throttled
  if (liveT || !C || !S) return;
  liveT = window.setTimeout(() => {
    liveT = 0;
    const rp = get().region.report;
    if (rp && C && S) setRegion({ report: { ...rp, ...summarise(C, S, ring, get().scenario) } });
  }, 120);
}
let refreshT = 0;
function refreshRegion() { // filters, weights or a new destination change the averages
  const r = get().region;
  if (!r.ring || !r.report || r.report.loading) return;
  clearTimeout(refreshT);
  refreshT = window.setTimeout(() => {
    const cur = get().region;
    if (!cur.ring || !cur.report || !C || !S) return;
    setRegion({ report: { ...cur.report, ...summarise(C, S, cur.ring, get().scenario) } });
  }, 150);
}

export type ExportKind = "txt" | "json";
function exportText(kind: ExportKind): { name: string; text: string; type: string } | null {
  const s = get(), rp = s.region.report, ring = s.region.ring;
  if (!rp || !ring || !C) return null;
  if (kind === "txt") {
    if (!rp.streets) return null;
    return { name: `${fileBase(rp)}-ruas.txt`, text: streetsTxt(rp), type: "text/plain;charset=utf-8" };
  }
  return {
    name: `${fileBase(rp)}.json`, type: "application/json",
    text: reportJson(rp, { ring, weights: s.weights, dest: s.dest, scenario: s.scenario, meta: C.meta, pageUrl: pageUrl() }),
  };
}
export function downloadRegion(kind: ExportKind) {
  const f = exportText(kind);
  if (!f) return;
  downloadText(f.name, f.text, f.type);
  toast.success(`Arquivo ${f.name} baixado`);
}
export async function copyRegion(kind: ExportKind) {
  const f = exportText(kind);
  if (!f) return;
  const rp = get().region.report!;
  if (await copyText(f.text)) toast.success(kind === "txt" ? `${namedStreets(rp).length} ruas copiadas` : "Relatório JSON copiado");
  else toast.error("Não foi possível copiar. Use o botão de baixar.");
}

// ---------------------------------------------------------------- Meus imóveis
function syncImoveisOnMap() {
  const s = get();
  engine?.setImoveis(
    s.imoveis.filter((m) => passes(m, s.imFilters)).map((m) => ({ id: m.id, lat: m.lat, lon: m.lon, label: brlShort(total(m)), title: m.nome || m.end })),
    (id) => showImovel(id),
  );
}
export function showImovel(id: string) {
  const m = get().imoveis.find((x) => x.id === id);
  if (!m) return;
  engine?.select(C ? cellOf(m) : null);
  set((s) => ({ details: { kind: "imovel", id }, region: { ...s.region, detailsOpen: false }, ...(isPhone() ? { panel: "peek" as const } : {}) }));
  if (isPhone()) afterLayout(() => engine?.showAbove(m.lat, m.lon, PHONE_SHEET.details));
}
export function focusImovel(id: string) {
  const m = get().imoveis.find((x) => x.id === id);
  if (!m) return;
  engine?.view(m.lat, m.lon);
  showImovel(id);
}
export function cellOf(m: { lat: number; lon: number }) {
  if (!C) return -1;
  const g = C.D.grid, i = Math.floor((m.lon - g.lon0) / g.dlon), j = Math.floor((m.lat - g.lat0) / g.dlat);
  return i < 0 || j < 0 || i >= g.ncols || j >= g.nrows ? -1 : C.lookup[i + j * g.ncols];
}
export function minutesTo(m: { lat: number; lon: number }) {
  const c = cellOf(m);
  return c >= 0 && S?.times ? S.times[c] : null;
}
function persist(list: Imovel[]) {
  set({ imoveis: list });
  if (!saveImoveis(list)) toast.error("Não foi possível salvar neste navegador.");
}
export function openImovelForm(editId: string | null = null) {
  const m = editId ? get().imoveis.find((x) => x.id === editId) : null;
  set({ details: null, imDialog: { open: true, editId, seed: m || null, loc: m ? { lat: m.lat, lon: m.lon, label: m.end } : null } });
}
export function closeImovelForm() { set((s) => ({ imDialog: { ...s.imDialog, open: false } })); }
/** the form hands over its fields, closes while the user taps the map, and reopens with them */
export async function pickImovelLocation(draft: Partial<Imovel>) {
  set((s) => ({ imDialog: { ...s.imDialog, open: false, seed: { ...s.imDialog.seed, ...draft } } }));
  const ll = await pickOnMap("Toque no mapa onde fica o imóvel");
  if (!ll) { set((s) => ({ imDialog: { ...s.imDialog, open: true } })); return; }
  set((s) => ({ imDialog: { ...s.imDialog, open: true, loc: { lat: ll.lat, lon: ll.lng } } }));
  if (!draft.end) {
    const name = await reverseGeocode(ll.lat, ll.lng);
    if (name) set((s) => ({ imDialog: { ...s.imDialog, seed: { ...s.imDialog.seed, end: name }, loc: { lat: ll.lat, lon: ll.lng, label: name } } }));
  }
}
export function saveImovel(raw: Record<string, unknown>): string | null {
  const { editId } = get().imDialog;
  const m = clean(raw);
  if (!m) return "A localização precisa estar dentro da cidade de São Paulo.";
  const list = get().imoveis;
  persist(editId ? list.map((x) => (x.id === editId ? { ...m, id: editId } : x)) : [...list, m]);
  closeImovelForm();
  engine?.view(m.lat, m.lon);
  toast.success(editId ? "Imóvel atualizado" : "Imóvel adicionado");
  return null;
}
export async function deleteImovel(id: string) {
  const ok = await confirmDialog({ title: "Excluir este imóvel?", body: "Ele sai da sua lista neste navegador.", ok: "Excluir", danger: true });
  if (!ok) return;
  persist(get().imoveis.filter((x) => x.id !== id));
  closeImovelForm();
  toast("Imóvel excluído");
}
export async function shareImoveis() {
  const list = get().imoveis;
  if (!list.length) { toast("Adicione pelo menos um imóvel."); return; }
  if (await copyText(shareLink(list))) toast.success("Link da lista copiado", { description: "Quem abrir o link pode adicionar os imóveis à própria lista." });
  else toast.error("Não foi possível copiar o link.");
}
export function exportImoveis() {
  downloadText("meus-imoveis.json", JSON.stringify(get().imoveis, null, 2), "application/json");
}
export async function importImoveis(file: File) {
  try {
    const items = JSON.parse(await file.text());
    const { list, added } = mergeImoveis(get().imoveis, Array.isArray(items) ? items : []);
    persist(list);
    toast.success(`${added} imóvel(is) importado(s)`);
  } catch {
    toast.error("Arquivo inválido.");
  }
}
async function importSharedImoveis() {
  const h = location.hash.match(/imoveis=([A-Za-z0-9_-]+)/);
  if (!h) return;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const items = JSON.parse(b64.dec(h[1]));
    if (!Array.isArray(items)) return;
    const ok = await confirmDialog({ title: `Este link traz ${items.length} imóvel(is)`, body: "Adicionar à sua lista neste navegador?", ok: "Adicionar" });
    if (!ok) return;
    const { list, added } = mergeImoveis(get().imoveis, items);
    persist(list);
    toast.success(`${added} imóvel(is) adicionado(s)`);
  } catch { /* ignore a broken link */ }
}

export async function copyPageLink() {
  if (await copyText(pageUrl())) toast.success("Link copiado", { description: "Inclui o destino, o cenário e a região desenhada." });
  else toast.error("Não foi possível copiar o link.");
}
