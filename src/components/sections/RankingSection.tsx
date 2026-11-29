import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { flyTo } from "@/app/app";
import { useApp } from "@/state/store";
import { cn } from "@/lib/utils";

export function RankingNote() {
  const n = useApp((s) => s.derived.ranking.length), total = useApp((s) => s.derived.rankTotal);
  return <span className="font-normal text-muted-foreground">{total > n ? `top ${n} de ${total}` : `${total} bairros`}</span>;
}

export function RankingSection() {
  const rows = useApp((s) => s.derived.ranking);
  const hasDest = useApp((s) => !!s.dest);
  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-[420px] overflow-y-auto rounded-lg border">
        <Table className="text-[13px]">
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow>
              <TableHead>Bairro</TableHead>
              <TableHead className="text-right" title="Nota de 0 a 100 (média das quadras que passam nos filtros)">Nota</TableHead>
              <TableHead className="text-right" title="Mediana do tempo porta a porta até o destino">Min</TableHead>
              <TableHead className="text-right" title="Roubos na rua por km² por ano, últimos 12 meses">Roubos</TableHead>
              <TableHead className="text-right" title="Últimos 12 meses vs anos-base">Tend.</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Nenhum bairro passa nos filtros. Aumente o tempo máximo.</TableCell></TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.name} className="cursor-pointer" tabIndex={0} title={`${r.name} · ${r.ok} de ${r.n} quadras passam nos filtros`}
                onClick={() => flyTo(r.lat, r.lon)} onKeyDown={(e) => { if (e.key === "Enter") flyTo(r.lat, r.lon); }}>
                <TableCell className="max-w-[150px] py-1.5">
                  <div className="truncate font-medium">
                    {r.name}
                    {r.warnPct > 0 && <span className="ml-1 font-bold text-amber-600" title={`Dados de crime incertos em ${r.warnPct}% das quadras`}>⚠</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{r.distrito}</div>
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{r.score.toFixed(0)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.minutes == null ? (hasDest ? "…" : "—") : Math.round(r.minutes)}</TableCell>
                <TableCell className="text-right tabular-nums">{Math.round(r.rob)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", r.trend != null && r.trend > 5 && "text-red-700", r.trend != null && r.trend < -5 && "text-green-700")}>
                  {r.trend == null ? <span className="text-muted-foreground">—</span> : (
                    <span className="inline-flex items-center justify-end gap-0.5">
                      {r.trend > 0 ? <ArrowUpIcon className="size-3" /> : r.trend < 0 ? <ArrowDownIcon className="size-3" /> : null}
                      {Math.abs(r.trend).toFixed(0)}%
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs leading-snug text-muted-foreground">⚠ = dados de crime incertos na maior parte do bairro (subnotificação provável ou poucos registros). Toque num bairro para ir até ele.</p>
    </div>
  );
}
