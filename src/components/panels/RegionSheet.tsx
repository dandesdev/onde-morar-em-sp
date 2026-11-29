import { memo, useMemo, useState } from "react";
import { ClipboardCopyIcon, DownloadIcon, FocusIcon, LassoIcon, ScissorsIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { clearRegion, copyRegion, DESKTOP_SHEET, downloadRegion, fitRegion, openRegionDetails, PHONE_SHEET, startDrawing } from "@/app/app";
import { fmtInt, fmtKm2, fmtLen, fmtMin, norm } from "@/core/format";
import { fmtRanges } from "@/region/streets";
import type { Street } from "@/region/streets";
import { useIsPhone } from "@/hooks/use-media";
import { useApp } from "@/state/store";
import { Facts, ScoreGrid } from "./CellSummary";

const f0 = (v: number | null) => (v == null ? "—" : Math.round(v));

/** memoised on the streets array: dragging a corner updates the averages without re-rendering a long list */
const StreetList = memo(function StreetList({ streets, loading, error }: { streets: Street[] | null; loading: boolean; error: string | null }) {
  const [q, setQ] = useState("");
  const [onlyCut, setOnlyCut] = useState(false);
  const named = useMemo(() => (streets || []).filter((e) => !e.semNome), [streets]);
  const shown = useMemo(() => {
    const t = norm(q);
    return named.filter((e) => (!onlyCut || e.cut) && (!t || norm(e.nome).includes(t)));
  }, [named, q, onlyCut]);
  if (loading && !streets) return <div className="grid gap-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-7 w-full" />)}</div>;
  if (error || !streets) return <p className="text-sm text-muted-foreground">{error}</p>;
  const unnamed = streets.length - named.length, totalLen = streets.reduce((s, e) => s + e.len, 0);
  const cut = named.filter((e) => e.cut).length;
  return (
    <div className={loading ? "grid gap-2 opacity-60 transition-opacity" : "grid gap-2"} aria-busy={loading}>
      <p className="text-xs text-muted-foreground">
        {loading && <b>Atualizando… </b>}
        {fmtInt(named.length)} ruas com nome{unnamed ? ` + ${unnamed} vias sem nome oficial (só no .json)` : ""} · {fmtLen(totalLen)} de vias dentro da região.
        {cut ? ` ${cut} são cortadas pela borda: a numeração mostrada é só a do trecho dentro da região.` : ""}
      </p>
      <div className="flex items-center gap-3">
        <InputGroup className="flex-1">
          <InputGroupAddon><SearchIcon /></InputGroupAddon>
          <InputGroupInput placeholder="Filtrar ruas" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrar ruas" />
        </InputGroup>
        <div className="flex shrink-0 items-center gap-1.5">
          <Switch id="only-cut" checked={onlyCut} onCheckedChange={setOnlyCut} />
          <Label htmlFor="only-cut" className="text-xs font-normal">Só cortadas</Label>
        </div>
      </div>
      <ul className="divide-y rounded-lg border text-sm md:max-h-[42vh] md:overflow-y-auto">
        {!shown.length && <li className="p-3 text-muted-foreground">Nenhuma rua {q || onlyCut ? "com esse filtro" : "com nome dentro da região"}.</li>}
        {shown.map((e) => (
          <li key={`${e.nome}|${e.cods.join(",")}|${e.bairros.join(",")}`} className="flex items-start justify-between gap-3 px-2.5 py-1.5"
            title={`${e.oficial}${e.bairros.length ? " · " + e.bairros.join(", ") : ""}`}>
            <span className="min-w-0">
              <span className="block">{e.nome}</span>
              {e.cut && (
                <span className="mt-0.5 flex items-center gap-1 text-xs text-primary">
                  <ScissorsIcon className="size-3" /> {e.ranges.length ? `trecho ${fmtRanges(e.ranges)}` : "trecho (sem numeração)"}
                </span>
              )}
            </span>
            <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {!e.cut && e.ranges.length ? <span className="block">{fmtRanges(e.ranges)}</span> : null}
              {fmtLen(e.len)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
});

/** Full report of the drawn region. Non-modal: the polygon stays editable on the map and the numbers follow. */
export function RegionSheet() {
  const open = useApp((s) => s.region.detailsOpen);
  const rp = useApp((s) => s.region.report);
  const dest = useApp((s) => s.dest);
  const ok = useApp((s) => s.region.report?.ok);
  const phone = useIsPhone();
  const a = rp?.avg;
  const flagsPct = rp && rp.cells.length ? Math.round((100 * rp.flags.any) / rp.cells.length) : 0;
  const pois = rp?.pois;
  const poiLine = useMemo(() => pois == null ? "carregando…" : (() => {
    const counts: Record<string, number> = {};
    pois.forEach((p) => { counts[p.tipo] = (counts[p.tipo] || 0) + 1; });
    const e = Object.entries(counts).sort((x, y) => y[1] - x[1]);
    return e.length ? e.map(([t, n]) => `${t} ${n}`).join(" · ") : "nenhum no mapa";
  })(), [pois]);
  return (
    <Sheet open={open && !!rp} modal={false} onOpenChange={(o) => openRegionDetails(o, true)}>
      <SheetContent side={phone ? "bottom" : "right"} overlay={false}
        onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}
        style={phone ? { maxHeight: `${PHONE_SHEET.region * 100}dvh` } : { width: DESKTOP_SHEET.region }}
        className={phone ? "gap-0 rounded-t-xl" : "gap-0 data-[side=right]:sm:max-w-none"}>
        {rp && a && (
          <>
            <SheetHeader className="border-b pr-12">
              <SheetTitle>Região desenhada</SheetTitle>
              <SheetDescription>
                {fmtKm2(rp.area)} · perímetro {rp.perim.toFixed(1).replace(".", ",")} km · {fmtInt(rp.cells.length)} quadras de 250 m{rp.cells.length ? ` (${ok} passam nos seus filtros)` : ""}
              </SheetDescription>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Button variant="outline" size={phone ? "xs" : "sm"} onClick={fitRegion}><FocusIcon /> Centralizar</Button>
                <Button variant="outline" size={phone ? "xs" : "sm"} onClick={() => startDrawing()}><LassoIcon /> Redesenhar</Button>
                <Button variant="outline" size={phone ? "xs" : "sm"} className="text-destructive hover:text-destructive" onClick={clearRegion}><Trash2Icon /> Apagar região</Button>
              </div>
            </SheetHeader>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4" /* block, not grid: a grid would squash the tables to 0 px */>
              {rp.bairros.length > 0 && (
                <div className="flex flex-wrap gap-1">{rp.bairros.map(([b, n]) => <Badge key={b} variant="secondary" title={`${n} quadras`}>{b}</Badge>)}</div>
              )}
              <div className="grid gap-1.5">
                <ScoreGrid items={[["Nota", f0(a.score)], ["Segur.", `${f0(a.ss)}${flagsPct >= 50 ? " ⚠" : ""}`], ["Verde", f0(a.sg)], ["A pé", f0(a.se)], ["Calma", f0(a.sc)]]} />
                <p className="text-xs text-muted-foreground">Médias das quadras dentro da região.{flagsPct ? ` ⚠ ${flagsPct}% delas têm alerta de dados.` : ""}</p>
              </div>
              <Facts rows={[
                ...(dest ? [[`Tempo até ${dest.name}`, rp.times ? `mediana ${fmtMin(rp.times.med)} · de ${fmtMin(rp.times.min)} a ${fmtMin(rp.times.max)}` : "calculando…"] as [string, string]] : []),
                ["Distritos", rp.distritos.map(([d]) => d).join(", ") || "—"],
                ["Metrô e trem dentro", rp.stations.length ? rp.stations.map((s) => s.name).join(", ") : "nenhuma estação"],
                ["Comércio no mapa", poiLine],
                ["Roubos na rua (12 meses)", `${f0(a.rob)}/km² · à noite ${f0(a.robn)}/km² · furtos ${f0(a.fur)}/km²`],
                ["Árvores de rua e luz", `${f0(a.arv)} árvores em 200 m · ${f0(a.luz)} postes em 150 m (média)`],
                ["Avenida mais próxima", `${f0(a.dbig)} m em média`],
              ]} />
              <Separator />
              <h3 className="font-semibold">Ruas</h3>
              <StreetList streets={rp.streets} loading={rp.loading} error={rp.streetError} />
              <p className="text-[11px] leading-snug text-muted-foreground">
                Ruas: Prefeitura de São Paulo / CET (classificação viária, GeoSampa), com nome oficial, numeração e tipo de via. A numeração de um trecho cortado é estimada ao longo da quadra.{" "}
                <a className="text-primary underline-offset-2 hover:underline" href="fontes.html#regiao" target="_blank" rel="noopener">Ver fontes e método</a>
              </p>
            </div>
            <SheetFooter className="grid grid-cols-2 gap-2 border-t bg-muted/40 p-3">
              <ButtonGroup className="w-full">
                <Button className="flex-1" disabled={rp.loading || !rp.streets} onClick={() => copyRegion("txt")}><ClipboardCopyIcon /> Copiar ruas</Button>
                <Tooltip><TooltipTrigger asChild>
                  <Button size="icon" disabled={rp.loading || !rp.streets} onClick={() => downloadRegion("txt")} aria-label="Baixar ruas (.txt)"><DownloadIcon /></Button>
                </TooltipTrigger><TooltipContent>Baixar ruas (.txt)</TooltipContent></Tooltip>
              </ButtonGroup>
              <ButtonGroup className="w-full">
                <Button variant="outline" className="flex-1" disabled={rp.loading} onClick={() => copyRegion("json")}><ClipboardCopyIcon /> Copiar JSON</Button>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="outline" size="icon" disabled={rp.loading} onClick={() => downloadRegion("json")} aria-label="Baixar relatório (.json)"><DownloadIcon /></Button>
                </TooltipTrigger><TooltipContent>Baixar relatório (.json)</TooltipContent></Tooltip>
              </ButtonGroup>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
