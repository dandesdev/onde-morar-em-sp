import {
  ClipboardCopyIcon, DownloadIcon, FocusIcon, LassoIcon, PanelRightOpenIcon, Trash2Icon, Undo2Icon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  cancelDrawing, clearRegion, copyRegion, downloadRegion, fitRegion, openRegionDetails, startDrawing, undoRegion, type ExportKind,
} from "@/app/app";
import { fmtInt, fmtKm2 } from "@/core/format";
import { useApp } from "@/state/store";

function ExportRow({ kind, label, hint, disabled }: { kind: ExportKind; label: string; hint: string; disabled: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div>
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs leading-snug text-muted-foreground">{hint}</div>
      </div>
      <ButtonGroup aria-label={label}>
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => copyRegion(kind)}><ClipboardCopyIcon /> Copiar</Button>
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => downloadRegion(kind)}><DownloadIcon /> Baixar</Button>
      </ButtonGroup>
    </div>
  );
}

export function RegionSection() {
  const region = useApp((s) => s.region);
  const rp = region.report;

  if (region.drawing)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Marque os cantos da região no mapa com cliques (ou toques), arraste para desenhar trechos à mão livre, ou misture os dois. Feche no primeiro canto ou em Concluir.
        </p>
        <Button variant="outline" size="sm" className="self-start" onClick={cancelDrawing}>Cancelar desenho</Button>
      </div>
    );

  if (!region.ring || !rp)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs leading-snug text-muted-foreground">
          Desenhe uma área no mapa para listar todas as ruas dentro dela (com a numeração do trecho quando a rua é cortada), o comércio, as estações e as notas médias. Clique para marcar os cantos ou arraste para desenhar à mão livre; depois é só ajustar os pontos e exportar.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => startDrawing()}><LassoIcon /> Desenhar região</Button>
        </div>
        {region.history.length > 0 && (
          <Button variant="ghost" size="sm" className="self-start" onClick={undoRegion}><Undo2Icon /> Restaurar a região anterior</Button>
        )}
      </div>
    );

  const named = rp.streets ? rp.streets.filter((e) => !e.semNome) : [];
  const cut = named.filter((e) => e.cut).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
          <span className="font-semibold">{fmtKm2(rp.area)}</span>
          <span className="text-muted-foreground">· {fmtInt(rp.cells.length)} quadras · perímetro {rp.perim.toFixed(1).replace(".", ",")} km</span>
        </div>
        {rp.bairros.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {rp.bairros.slice(0, 6).map(([b]) => <Badge key={b} variant="secondary">{b}</Badge>)}
            {rp.bairros.length > 6 && <Badge variant="outline">+{rp.bairros.length - 6}</Badge>}
          </div>
        )}
        <div className="mt-2 text-sm" aria-live="polite">
          {rp.loading && !rp.streets ? <Skeleton className="h-4 w-40" />
            : rp.streetError ? <span className="text-xs text-muted-foreground">{rp.streetError}</span>
            : (
              <span className={rp.loading ? "opacity-60 transition-opacity" : undefined}>
                <b>{fmtInt(named.length)}</b> ruas{cut ? <span className="text-muted-foreground"> · {cut} cortadas pela borda (com numeração do trecho)</span> : null}
                {rp.loading && <span className="text-xs text-muted-foreground"> · atualizando…</span>}
              </span>
            )}
        </div>
        <Button className="mt-3 w-full" onClick={() => openRegionDetails(true)}><PanelRightOpenIcon /> Ver detalhes da região</Button>
        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">Também pelo botão da região, no canto do mapa.</p>
      </div>

      <div className="grid gap-2.5">
        <ExportRow kind="txt" label="Ruas (.txt)" hint="uma por linha, com nº do trecho se cortada" disabled={rp.loading || !rp.streets} />
        <ExportRow kind="json" label="Relatório (.json)" hint="ruas, numeração, notas, comércio, estações" disabled={rp.loading} />
      </div>

      <p className="text-xs leading-snug text-muted-foreground">
        Ajuste no mapa: arraste os pontos brancos; arraste os pontos azuis do meio das bordas para criar cantos; duplo clique (no celular, toque longo) remove um canto.
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Tooltip><TooltipTrigger asChild>
          <Button variant="ghost" size="sm" disabled={!region.history.length} onClick={undoRegion}><Undo2Icon /> Desfazer</Button>
        </TooltipTrigger><TooltipContent>Volta ao formato anterior da região</TooltipContent></Tooltip>
        <Button variant="ghost" size="sm" onClick={fitRegion}><FocusIcon /> Centralizar</Button>
        <Button variant="ghost" size="sm" onClick={() => startDrawing()}><LassoIcon /> Redesenhar</Button>
        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={clearRegion}><Trash2Icon /> Apagar</Button>
      </div>
    </div>
  );
}
