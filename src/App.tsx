import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { MapView } from "@/components/map/MapView";
import { MobilePanel } from "@/components/MobilePanel";
import { PanelContent, PanelHeader } from "@/components/PanelContent";
import { lazy, Suspense } from "react";
// panels that only appear after a click load on demand
const DetailsSheet = lazy(() => import("@/components/panels/DetailsSheet").then((m) => ({ default: m.DetailsSheet })));
const RegionSheet = lazy(() => import("@/components/panels/RegionSheet").then((m) => ({ default: m.RegionSheet })));
const ImovelDialog = lazy(() => import("@/components/panels/ImovelDialog").then((m) => ({ default: m.ImovelDialog })));
import { useIsPhone } from "@/hooks/use-media";
import { useConfirm } from "@/state/confirm";
import { useApp } from "@/state/store";
import { cn } from "@/lib/utils";

function ConfirmHost() {
  const req = useConfirm((s) => s.req);
  const done = (v: boolean) => { req?.resolve(v); useConfirm.setState({ req: null }); };
  return (
    <AlertDialog open={!!req} onOpenChange={(o) => { if (!o) done(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{req?.title}</AlertDialogTitle>
          {req?.body && <AlertDialogDescription>{req.body}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => done(false)}>{req?.cancel || "Cancelar"}</AlertDialogCancel>
          <AlertDialogAction className={cn(req?.danger && "bg-destructive text-white hover:bg-destructive/90")} onClick={() => done(true)}>{req?.ok || "OK"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function App() {
  const phone = useIsPhone();
  const panel = useApp((s) => s.panel);
  // phones: the map ends where the controls panel begins (peek or half), so centring and fitting use what is visible
  const mapBottom = !phone ? undefined : panel === "peek" ? "mb-[16dvh]" : "mb-[50dvh]";
  return (
    <TooltipProvider delayDuration={300}>
      {/* one tree for both layouts, so the map is never re-mounted when the window crosses the breakpoint */}
      <div className="flex h-dvh overflow-hidden">
        {!phone && (
          <aside className="flex w-[400px] min-w-[340px] shrink-0 flex-col overflow-y-auto border-r bg-sidebar" aria-label="Controles">
            <PanelHeader />
            <PanelContent />
          </aside>
        )}
        <main className={cn("relative min-w-0 flex-1", mapBottom)}><MapView /></main>
        {phone && <MobilePanel />}
      </div>
      <Suspense fallback={null}>
        <DetailsSheet />
        <RegionSheet />
        <ImovelDialog />
      </Suspense>
      <ConfirmHost />
      <Toaster position={phone ? "top-center" : "bottom-left"} mobileOffset={{ top: 64 }} richColors closeButton />
    </TooltipProvider>
  );
}
