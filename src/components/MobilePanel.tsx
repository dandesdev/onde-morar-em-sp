import { useEffect, useRef, useState } from "react";
import { ChevronUpIcon } from "lucide-react";
import { invalidateMapSize } from "@/app/app";
import { set, useApp, type PanelSnap } from "@/state/store";
import { PanelContent, PanelHeader } from "./PanelContent";
import { cn } from "@/lib/utils";

// heights of the bottom panel on phones, as a share of the viewport
const SNAP: Record<PanelSnap, number> = { peek: 0.16, half: 0.5, full: 0.92 };
const ORDER: PanelSnap[] = ["peek", "half", "full"];

/** Phones: the map fills the screen and the controls live in a bottom panel you drag up and down. */
export function MobilePanel() {
  const snap = useApp((s) => s.panel);
  const [drag, setDrag] = useState<number | null>(null); // px height while dragging
  const start = useRef<{ y: number; h: number; t: number } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const vh = () => window.innerHeight;
  // at rest the height is in dvh, so it follows rotation and the browser's collapsing address bar
  const height = drag != null ? `${drag}px` : `${SNAP[snap] * 100}dvh`;

  useEffect(() => { invalidateMapSize(); }, [snap]);

  const onDown = (e: React.PointerEvent) => {
    start.current = { y: e.clientY, h: SNAP[snap] * vh(), t: performance.now() };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    setDrag(Math.min(vh() * 0.95, Math.max(vh() * 0.1, start.current.h + start.current.y - e.clientY)));
  };
  const onUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dy = s.y - e.clientY, dt = performance.now() - s.t;
    let next: PanelSnap;
    if (Math.abs(dy) < 6) next = ORDER[(ORDER.indexOf(snap) + 1) % ORDER.length]; // a tap cycles
    else if (Math.abs(dy) / dt > 0.5) next = ORDER[Math.max(0, Math.min(2, ORDER.indexOf(snap) + (dy > 0 ? 1 : -1)))]; // a flick
    else {
      const h = s.h + dy;
      next = ORDER.reduce((a, b) => (Math.abs(SNAP[b] * vh() - h) < Math.abs(SNAP[a] * vh() - h) ? b : a));
    }
    setDrag(null);
    set({ panel: next });
    if (next === "peek") body.current?.scrollTo({ top: 0 });
  };

  return (
    <section aria-label="Controles" style={{ height }}
      className={cn("fixed inset-x-0 bottom-0 z-40 flex flex-col rounded-t-2xl border-t bg-background shadow-[0_-6px_24px_rgb(0_0_0/0.12)]", drag == null && "transition-[height] duration-200 ease-out")}>
      <div className="flex h-8 shrink-0 cursor-grab touch-none flex-col items-center justify-center select-none active:cursor-grabbing"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        role="button" tabIndex={0} aria-label={snap === "full" ? "Recolher painel" : "Expandir painel"}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set({ panel: snap === "full" ? "peek" : ORDER[ORDER.indexOf(snap) + 1] }); } }}>
        <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
        {snap === "peek" && <ChevronUpIcon className="size-4 text-muted-foreground" />}
      </div>
      <div ref={body} className={cn("min-h-0 flex-1 overscroll-contain", snap === "peek" && drag == null ? "overflow-hidden" : "overflow-y-auto")}
        onFocusCapture={() => { if (snap === "peek") set({ panel: "half" }); }}>
        <PanelHeader />
        <PanelContent />
        <div className="h-6" />
      </div>
    </section>
  );
}
