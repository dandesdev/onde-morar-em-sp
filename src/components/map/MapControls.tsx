import { useEffect, useRef, useState } from "react";
import { CheckIcon, HandIcon, LassoIcon, Loader2Icon, PaletteIcon, PanelRightOpenIcon, PencilIcon, Trash2Icon, Undo2Icon, XIcon } from "lucide-react";
import { ButtonGroup, ButtonGroupSeparator } from "@/components/ui/button-group";
import { fmtInt, fmtKm2 } from "@/core/format";
import { useMedia } from "@/hooks/use-media";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cancelDrawing, cancelPick, clearRegion, finishDrawing, openRegionDetails, setDrawMode, setOpacity, startDrawing, undoPoint } from "@/app/app";
import type { DrawMode } from "@/state/store";
import { useApp } from "@/state/store";
import { cn } from "@/lib/utils";

const panel = "map-ui pointer-events-auto rounded-xl border bg-background/95 shadow-md backdrop-blur supports-backdrop-filter:bg-background/85";

/** Colour strength of the squares: a button that expands into a slider (and folds back when you leave it). */
export function OpacityControl() {
  const opacity = useApp((s) => s.opacity);
  const drawing = useApp((s) => !!s.region.drawing);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div ref={box} className={cn(panel, "flex h-10 items-center overflow-hidden transition-[width] duration-200 ease-out", open ? "w-[min(300px,calc(100vw-24px))]" : "w-[92px]")}
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-expanded={open} aria-controls="cell-opacity" onClick={() => setOpen((o) => !o)}
            className="flex h-full shrink-0 items-center gap-1.5 pr-2 pl-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <PaletteIcon className="size-4" />
            <span className="w-9 text-left tabular-nums">{opacity}%</span>
          </button>
        </TooltipTrigger>
        {!open && <TooltipContent side="bottom">Intensidade das cores das quadras{drawing ? " (atenuada enquanto você desenha)" : ""}</TooltipContent>}
      </Tooltip>
      <div id="cell-opacity" className={cn("flex min-w-0 flex-1 items-center gap-3 pr-4 transition-opacity", open ? "opacity-100" : "pointer-events-none opacity-0")} aria-hidden={!open}>
        <span className="shrink-0 text-xs text-muted-foreground">Cores</span>
        <Slider aria-label="Intensidade das cores das quadras" min={0} max={100} step={5} value={[opacity]}
          onValueChange={([v]) => setOpacity(v)} tabIndex={open ? 0 : -1} />
      </div>
    </div>
  );
}

/** Top-left of the map: "draw a region" or, once there is one, its summary with Details / New / Delete. */
export function RegionButton() {
  const rp = useApp((s) => (s.region.ring ? s.region.report : null));
  const drawing = useApp((s) => !!s.region.drawing);
  const detailsOpen = useApp((s) => s.region.detailsOpen);
  if (drawing) return null;
  if (!rp)
    return (
      <Button variant="outline" className={cn(panel, "h-10 rounded-xl px-3")} onClick={() => startDrawing()}>
        <LassoIcon /> Desenhar região
      </Button>
    );
  const n = rp.streets ? rp.streets.filter((e) => !e.semNome).length : null;
  return (
    <ButtonGroup className={cn(panel, "h-11 overflow-hidden rounded-xl")} aria-label="Região desenhada">
      <Button variant="ghost" className="h-full rounded-none px-3" onClick={() => openRegionDetails(!detailsOpen)}>
        <PanelRightOpenIcon />
        <span className="flex flex-col items-start leading-tight">
          <span className="text-[13px] font-semibold">{detailsOpen ? "Fechar detalhes" : "Ver região"}</span>
          <span className="text-[11px] font-normal text-muted-foreground">{fmtKm2(rp.area)}{n != null ? ` · ${fmtInt(n)} ruas` : ""}</span>
        </span>
      </Button>
      <ButtonGroupSeparator />
      <Tooltip><TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="h-full w-10 rounded-none" aria-label="Desenhar outra região" onClick={() => startDrawing()}><LassoIcon /></Button>
      </TooltipTrigger><TooltipContent side="bottom">Desenhar outra região</TooltipContent></Tooltip>
      <ButtonGroupSeparator />
      <Tooltip><TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="h-full w-10 rounded-none text-destructive hover:text-destructive" aria-label="Apagar região" onClick={clearRegion}><Trash2Icon /></Button>
      </TooltipTrigger><TooltipContent side="bottom">Apagar região (dá para desfazer)</TooltipContent></Tooltip>
    </ButtonGroup>
  );
}

export function DrawToolbar() {
  const mode = useApp((s) => s.region.drawing);
  const count = useApp((s) => s.region.draftCount);
  const touch = useMedia("(pointer: coarse)");
  if (!mode) return null;
  const how = mode === "draw"
    ? (touch ? "Toque para marcar cantos ou arraste o dedo para desenhar" : "Clique para marcar cantos ou arraste para desenhar à mão livre")
    : (touch ? "Arraste para mover o mapa; toque para marcar cantos" : "Arraste para mover o mapa; clique para marcar cantos");
  const next = count === 0 ? "" : count < 3 ? ` · ${count} ${count === 1 ? "canto" : "cantos"}` : " · feche no 1º canto ou em Concluir";
  return (
    <div className={cn(panel, "flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-x-2 gap-y-1 p-2")} role="toolbar" aria-label="Desenhar região"
      onMouseDown={(e) => e.preventDefault() /* clicking these buttons leaves the keyboard shortcuts working */}>
      <ToggleGroup type="single" variant="outline" size="sm" value={mode} onValueChange={(v) => v && setDrawMode(v as DrawMode)} aria-label="O que o arraste faz">
        <ToggleGroupItem value="draw" aria-label="Arrastar desenha"><PencilIcon /> Desenhar</ToggleGroupItem>
        <ToggleGroupItem value="pan" aria-label="Arrastar move o mapa"><HandIcon /> Mover mapa</ToggleGroupItem>
      </ToggleGroup>
      <div className="flex gap-1.5 sm:order-last">
        <Button size="sm" variant="ghost" disabled={!count} onClick={undoPoint} aria-label="Desfazer o último canto ou trecho"><Undo2Icon /><span className="hidden sm:inline">Desfazer</span></Button>
        <Button size="sm" disabled={count < 3} onClick={finishDrawing}><CheckIcon /> Concluir</Button>
        <Button size="sm" variant="outline" onClick={cancelDrawing} aria-label="Cancelar desenho"><XIcon /></Button>
      </div>
      <span className="w-full px-1 text-center text-xs sm:w-auto sm:text-sm" aria-live="polite">
        {how}{next}
        {mode === "draw" && !touch && <span className="hidden text-xs text-muted-foreground lg:inline"> · segure <Kbd>Espaço</Kbd> para mover</span>}
      </span>
    </div>
  );
}

export function PickBanner() {
  const picking = useApp((s) => s.picking);
  if (!picking) return null;
  return (
    <div className={cn(panel, "flex items-center gap-3 border-primary bg-primary py-1.5 pr-1.5 pl-4 text-sm text-primary-foreground supports-backdrop-filter:bg-primary")} role="status">
      {picking.text}
      <Button size="sm" variant="secondary" onClick={cancelPick}>Cancelar</Button>
    </div>
  );
}

export function LoadingPill() {
  const status = useApp((s) => s.status);
  if (status === "ready") return null;
  return (
    <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-foreground px-4 py-1.5 text-sm text-background shadow-lg" role="status">
      {status === "loading" ? <><Loader2Icon className="size-4 animate-spin" /> Carregando dados da cidade…</> : "Não foi possível carregar os dados. Recarregue a página."}
    </div>
  );
}
