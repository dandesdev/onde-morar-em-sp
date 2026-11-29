// Drawing and editing the region polygon on the map.
// While drawing, a tap/click adds a corner and a press-and-drag traces a stretch freehand; the two mix freely.
//  - a freehand loop drawn from scratch (ending near where it began) closes the region at once
//  - otherwise the traced stretch becomes corners and you carry on; tap the first corner, double-click,
//    press Enter or "Concluir" to close
//  - "draw" mode: dragging draws (hold Space to pan with the mouse); "pan" mode: dragging moves the map,
//    taps still add corners
// Once drawn, every corner can be dragged; dragging the small dot in the middle of a side adds a corner
// there (those dots are hidden on sides too short to grab); double-click, right-click or a long press on a corner
// removes it.
import L from "leaflet";
import { simplify, traceToRing, type Ring } from "@/region/geometry";
import type { DrawMode } from "@/state/store";

const BLUE = "#2a78d6";
const MAX_POINTS = 200;
const coarse = () => window.matchMedia("(pointer: coarse)").matches;
const LONG_PRESS_MS = 550;
const DRAG_START_PX = 8; // movement before a press counts as a drag rather than a tap

export interface EditorHooks {
  onDraft: (count: number) => void;            // corners placed so far
  onFinish: (ring: Ring) => void;              // a new polygon was drawn
  onEdit: (ring: Ring, done: boolean) => void; // a corner moved (done = drag finished)
  onCancel: (discarded: number) => void;       // drawing abandoned; how many corners were dropped
}

export class RegionEditor {
  private map: L.Map;
  private hooks: EditorHooks;
  private svg: L.SVG;
  mode: DrawMode | null = null;
  private pts: L.LatLng[] = [];
  private chunks: number[] = [];  // corners added by each action, so "Desfazer" removes a whole traced stretch
  private draft: L.Polyline | null = null;
  private guide: L.Polyline | null = null;
  private dots = L.layerGroup();
  private poly: L.Polygon | null = null;
  private handles = L.layerGroup();
  private ring: Ring | null = null;
  private trace: { id: number; pts: L.Point[]; line: L.LatLng[]; moved: boolean; mouse: boolean } | null = null;
  private swallowClick = false; // the click that ends a mouse drag is not a corner
  private dragging = false;
  private spaceHeld = false;
  private shownAt = 0;          // handles appear under the cursor; ignore a double-click that started before
  private lastDraft: L.LatLng[] = [];

  constructor(map: L.Map, hooks: EditorHooks) {
    this.map = map;
    this.hooks = hooks;
    this.svg = L.svg({ pane: "region" });
    const el = map.getContainer();
    el.addEventListener("pointerdown", this.onDown, { passive: false });
    el.addEventListener("pointermove", this.onMove, { passive: false });
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointercancel", this.onCancelPointer);
    map.on("mousemove", (e) => this.onHover(e));
    map.on("dblclick", () => { if (this.mode && this.pts.length >= 3) this.finish(); });
    map.on("zoomend", () => { if (this.ring && !this.dragging) this.drawHandles(); }); // side midpoints depend on the zoom
    document.addEventListener("keydown", (e) => {
      if (!this.mode) return;
      const t = e.target as HTMLElement;
      if (t?.closest?.("input, textarea, select, [contenteditable]")) return; // typing in a field
      // Enter and Space on a focused button press that button; Esc and Ctrl+Z work wherever the focus is
      const onButton = !!t?.closest?.("button, a, [role=button]");
      if (e.key === "Escape") this.cancel();
      else if (e.key === "Enter" && !onButton) this.finish();
      else if ((e.key === "Backspace" && !onButton) || (e.key === "z" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); this.undoPoint(); }
      else if (e.key === " " && !onButton && !e.repeat) { e.preventDefault(); this.spaceHeld = true; this.applyMode(); }
    });
    const release = () => { if (this.spaceHeld) { this.spaceHeld = false; this.applyMode(); } };
    document.addEventListener("keyup", (e) => { if (e.key === " ") release(); });
    window.addEventListener("blur", release); // Alt+Tab while holding Space must not leave it stuck
  }

  get drawing() { return this.mode != null; }
  /** dragging draws (true) or moves the map (false) */
  private get drawsOnDrag() { return this.mode === "draw" && !this.spaceHeld; }

  // ---------------------------------------------------------------- drawing
  start(mode: DrawMode) {
    this.stop();
    this.mode = mode;
    this.pts = [];
    this.chunks = [];
    this.draft = L.polyline([], { pane: "region", renderer: this.svg, color: BLUE, weight: 3, interactive: false }).addTo(this.map);
    this.guide = L.polyline([], { pane: "region", renderer: this.svg, color: BLUE, weight: 2, dashArray: "4 6", interactive: false }).addTo(this.map);
    this.dots.addTo(this.map);
    this.map.doubleClickZoom.disable();
    this.map.getContainer().classList.add("drawing");
    this.applyMode();
    this.hooks.onDraft(0);
  }
  /** switch between drawing and moving the map without losing the corners placed so far */
  setMode(mode: DrawMode) {
    if (!this.mode || this.mode === mode) return;
    this.mode = mode;
    this.trace = null;
    this.applyMode();
  }
  private applyMode() {
    const el = this.map.getContainer();
    if (this.drawsOnDrag) { this.map.dragging.disable(); el.classList.add("drawing-free"); }
    else { this.map.dragging.enable(); el.classList.remove("drawing-free"); }
  }

  private stop() {
    this.lastDraft = this.pts;
    this.mode = null;
    this.trace = null;
    this.spaceHeld = false;
    if (this.draft) this.map.removeLayer(this.draft);
    if (this.guide) this.map.removeLayer(this.guide);
    this.draft = this.guide = null;
    this.dots.clearLayers();
    this.map.removeLayer(this.dots);
    this.map.doubleClickZoom.enable();
    this.map.dragging.enable();
    this.map.getContainer().classList.remove("drawing", "drawing-free");
  }
  cancel() { if (!this.mode) return; const n = this.pts.length; this.stop(); this.hooks.onCancel(n); }
  /** bring back the corners of a cancelled drawing */
  resume(mode: DrawMode) {
    const pts = this.lastDraft;
    this.start(mode);
    this.pts = pts.slice();
    if (pts.length) this.chunks = [pts.length];
    this.redrawPoints();
  }

  /** map clicks while drawing belong to the editor: each one is a corner */
  interceptClick(e: L.LeafletMouseEvent): boolean {
    if (this.swallowClick) { this.swallowClick = false; return true; }
    if (!this.mode) return false;
    const p = this.map.latLngToContainerPoint(e.latlng);
    if (this.pts.length >= 3 && p.distanceTo(this.map.latLngToContainerPoint(this.pts[0])) < 16) { this.finish(); return true; }
    const last = this.pts[this.pts.length - 1];
    if (last && p.distanceTo(this.map.latLngToContainerPoint(last)) < 10) return true; // 2nd click of a double-click
    if (this.pts.length < MAX_POINTS) { this.pts.push(e.latlng); this.chunks.push(1); }
    this.redrawPoints();
    return true;
  }
  undoPoint() {
    if (!this.mode || !this.pts.length) return;
    const n = this.chunks.pop() ?? 1;
    this.pts.splice(this.pts.length - n, n);
    this.redrawPoints();
  }
  private redrawPoints() {
    this.dots.clearLayers();
    this.pts.forEach((p, i) => L.circleMarker(p, { pane: "handles", radius: i === 0 && this.pts.length >= 3 ? 8 : 5, color: BLUE, weight: 2, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(this.dots));
    this.draft?.setLatLngs(this.pts.length >= 3 ? [...this.pts, this.pts[0]] : this.pts);
    this.guide?.setLatLngs([]);
    this.hooks.onDraft(this.pts.length);
  }
  private onHover(e: L.LeafletMouseEvent) {
    if (!this.mode || this.trace || !this.pts.length || !this.guide) return;
    this.guide.setLatLngs([this.pts[this.pts.length - 1], e.latlng, ...(this.pts.length >= 2 ? [this.pts[0]] : [])]);
  }
  finish() {
    if (!this.mode || this.pts.length < 3) return;
    const ring: Ring = this.pts.map((p) => [p.lng, p.lat]);
    this.stop();
    this.hooks.onFinish(ring);
  }

  // press-and-drag: pointer events on the map container (one finger / the mouse); a second finger cancels the trace
  private onDown = (e: PointerEvent) => {
    if (!this.mode || !this.drawsOnDrag) return;
    if (this.trace) { this.trace = null; this.swallowClick = false; this.redrawPoints(); return; } // multi-touch: let it go
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement).closest(".leaflet-control, .map-ui")) return;
    e.preventDefault();
    const p0 = this.point(e);
    this.trace = { id: e.pointerId, pts: [p0], line: [...this.pts, this.map.containerPointToLatLng(p0)], moved: false, mouse: e.pointerType === "mouse" };
    try { this.map.getContainer().setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  };
  private onMove = (e: PointerEvent) => {
    const t = this.trace;
    if (!t || e.pointerId !== t.id) return;
    e.preventDefault();
    const p = this.point(e), last = t.pts[t.pts.length - 1];
    if (!t.moved && p.distanceTo(t.pts[0]) < DRAG_START_PX) return; // still a tap
    t.moved = true;
    if (p.distanceTo(last) < 3) return;
    t.pts.push(p);
    t.line.push(this.map.containerPointToLatLng(p));
    this.draft?.setLatLngs(t.line); // only the line follows the pointer; the corner dots stay as they are
    this.guide?.setLatLngs([]);
  };
  /** the system took the pointer (a call, a gesture): drop the stretch, keep the corners */
  private onCancelPointer = (e: PointerEvent) => {
    if (!this.trace || e.pointerId !== this.trace.id) return;
    this.trace = null;
    this.redrawPoints();
  };
  private onUp = (e: PointerEvent) => {
    const t = this.trace;
    if (!t || e.pointerId !== t.id) return;
    this.trace = null;
    if (!t.moved) return; // a tap: the click that follows adds a corner
    const pts = t.pts;
    if (pts.length < 3) { this.redrawPoints(); return; } // a shaky tap: let its click add the corner
    // after a mouse drag the browser still sends a click; after a touch drag it does not
    if (t.mouse) { this.swallowClick = true; setTimeout(() => { this.swallowClick = false; }, 500); }
    const toLL = (i: number) => this.map.containerPointToLatLng(pts[i]);
    const span = Math.max(...pts.map((p) => p.distanceTo(pts[0])));
    const closes = pts[pts.length - 1].distanceTo(pts[0]) < Math.max(30, span * 0.2);
    if (!this.pts.length && closes && span >= 25) {
      // a loop drawn in one go: that is the region
      const idx = traceToRing(pts, coarse() ? 24 : 36); // fewer corners on touch screens: easier to grab
      if (idx.length >= 3) {
        this.pts = idx.map(toLL);
        this.finish();
        return;
      }
    }
    // an open stretch: becomes corners, the drawing goes on
    let idx = simplify(pts, 5);
    for (let tol = 7; idx.length > (coarse() ? 16 : 24) && tol < 80; tol *= 1.4) idx = simplify(pts, tol);
    let add = idx.map(toLL);
    const last = this.pts[this.pts.length - 1];
    if (last && this.map.latLngToContainerPoint(last).distanceTo(pts[0]) < 16) add = add.slice(1); // started on the last corner
    const endsOnFirst = this.pts.length > 0 && this.map.latLngToContainerPoint(this.pts[0]).distanceTo(pts[pts.length - 1]) < 20;
    if (endsOnFirst) add = add.slice(0, -1);
    add = add.slice(0, MAX_POINTS - this.pts.length);
    if (add.length) { this.pts.push(...add); this.chunks.push(add.length); }
    if (endsOnFirst && this.pts.length >= 3) { this.finish(); return; }
    this.redrawPoints();
  };
  private point(e: PointerEvent) {
    const r = this.map.getContainer().getBoundingClientRect();
    return L.point(e.clientX - r.left, e.clientY - r.top);
  }

  // ---------------------------------------------------------------- the finished, editable polygon
  show(ring: Ring | null) {
    this.ring = ring ? ring.map((p) => [p[0], p[1]] as [number, number]) : null;
    if (!this.ring) {
      if (this.poly) this.map.removeLayer(this.poly);
      this.poly = null;
      this.handles.clearLayers();
      return;
    }
    if (!this.poly) this.poly = L.polygon([], { pane: "region", renderer: this.svg, color: BLUE, weight: 3, fillColor: BLUE, fillOpacity: 0.08, interactive: false }).addTo(this.map);
    this.poly.setLatLngs(this.latlngs());
    this.drawHandles();
  }
  bounds() { return this.poly?.getBounds() ?? null; }
  private latlngs() { return (this.ring || []).map(([x, y]) => L.latLng(y, x)); }

  private drawHandles() {
    this.handles.clearLayers();
    if (!this.ring) return;
    if (!this.map.hasLayer(this.handles)) this.handles.addTo(this.map);
    const ring = this.ring, n = ring.length, touch = coarse();
    this.shownAt = Date.now();
    ring.forEach((pt, i) => {
      const m = L.marker([pt[1], pt[0]], { draggable: true, pane: "handles", keyboard: false, autoPan: true,
        icon: L.divIcon({ className: "rg-handle", iconSize: [18, 18] }) }).addTo(this.handles);
      if (!touch) m.bindTooltip(n > 3 ? "Arraste para mover · duplo clique remove" : "Arraste para mover", { direction: "top", offset: [0, -10] });
      let removed = false;
      m.on("dragstart", () => { this.dragging = true; cancelPress(); });
      m.on("drag", () => { if (removed) return; const ll = m.getLatLng(); ring[i] = [ll.lng, ll.lat]; this.poly?.setLatLngs(this.latlngs()); this.hooks.onEdit(ring.slice(), false); });
      m.on("dragend", () => { this.dragging = false; if (removed) return; this.drawHandles(); this.hooks.onEdit(ring.slice(), true); });
      const remove = () => {
        if (removed || ring.length <= 3) return;
        removed = true;
        this.dragging = false;
        ring.splice(i, 1);
        this.show(ring);
        this.hooks.onEdit(ring.slice(), true);
      };
      m.on("dblclick", (e) => { L.DomEvent.stop(e); if (Date.now() - this.shownAt > 450) remove(); }); // not the 2nd click of the one that closed the region
      m.on("contextmenu", (e) => { L.DomEvent.stop(e); remove(); });
      // long press: our own timer, because a draggable marker swallows the touch before any contextmenu
      let timer = 0;
      const cancelPress = () => { clearTimeout(timer); timer = 0; };
      const el = m.getElement();
      if (el) {
        let x0 = 0, y0 = 0;
        const cancel = cancelPress;
        el.addEventListener("pointerdown", (e) => {
          cancel();
          if (e.pointerType === "mouse") return; // with a mouse, a pause before dragging must not delete
          x0 = e.clientX; y0 = e.clientY;
          timer = window.setTimeout(() => { navigator.vibrate?.(20); remove(); }, LONG_PRESS_MS);
        });
        el.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 6) cancel(); });
        el.addEventListener("pointerup", cancel);
        el.addEventListener("pointercancel", cancel);
      }
    });
    // midpoints: drag one to add a corner on that side; skipped where the side is too short to tell them apart
    const minSide = touch ? 64 : 36;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % n];
      if (this.map.latLngToContainerPoint([a[1], a[0]]).distanceTo(this.map.latLngToContainerPoint([b[1], b[0]])) < minSide) return;
      const mid = L.marker([(a[1] + b[1]) / 2, (a[0] + b[0]) / 2], { draggable: true, pane: "handles", keyboard: false,
        icon: L.divIcon({ className: "rg-mid", iconSize: [14, 14] }) }).addTo(this.handles);
      if (!touch) mid.bindTooltip("Arraste para criar um canto", { direction: "top", offset: [0, -8] });
      let added = false;
      mid.on("dragstart", () => { this.dragging = true; ring.splice(i + 1, 0, [mid.getLatLng().lng, mid.getLatLng().lat]); added = true; });
      mid.on("drag", () => { if (!added) return; const ll = mid.getLatLng(); ring[i + 1] = [ll.lng, ll.lat]; this.poly?.setLatLngs(this.latlngs()); this.hooks.onEdit(ring.slice(), false); });
      mid.on("dragend", () => { this.dragging = false; this.drawHandles(); this.hooks.onEdit(ring.slice(), true); });
    });
  }
}
