import { useEffect, useRef } from "react";
import { boot, DESKTOP_SHEET } from "@/app/app";
import { useIsPhone } from "@/hooks/use-media";
import { useApp } from "@/state/store";
import { DrawToolbar, LoadingPill, OpacityControl, PickBanner, RegionButton } from "./MapControls";

/** The Leaflet map plus the floating controls drawn over it. */
export function MapView() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { if (el.current) boot(el.current); }, []);
  // desktop: a side panel open on the right covers part of the map; keep the controls clear of it
  const phone = useIsPhone();
  const sheet = useApp((s) => (phone ? 0 : s.region.detailsOpen && s.region.report ? DESKTOP_SHEET.region : s.details ? DESKTOP_SHEET.details : 0));
  return (
    <div className="relative isolate h-full w-full overflow-hidden" /* isolate: keeps Leaflet's z-indexes (400-1000) under the app's sheets and dialogs */
      style={{ "--sheet-w": `${sheet}px` } as React.CSSProperties}>
      <div ref={el} className="absolute inset-0" role="application" aria-label="Mapa de São Paulo com a nota de cada quadra" />
      <div className="pointer-events-none absolute top-3 left-3 z-[1000] right-[calc(12px+var(--sheet-w))] transition-[right] duration-200">
        <div className="pointer-events-auto inline-block"><RegionButton /></div>
        {/* on the right, above the region buttons: the slider may open over them on narrow screens */}
        <div className="pointer-events-auto absolute top-0 right-0 z-10"><OpacityControl /></div>
      </div>
      <div className="pointer-events-none absolute inset-x-3 top-16 z-[1001] flex flex-col items-center gap-2">
        <LoadingPill />
        <PickBanner />
        <DrawToolbar />
      </div>
    </div>
  );
}
