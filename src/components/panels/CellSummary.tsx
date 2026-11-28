import { useEffect, useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { ctx, routeFor } from "@/app/app";
import { distritoName, FLAG } from "@/core/city";
import { fmtDate, fmtMin } from "@/core/format";
import type { RoutePath } from "@/core/routing";
import { useApp } from "@/state/store";

export function ScoreGrid({ items }: { items: [string, string | number][] }) {
  return (
    <div className="grid grid-cols-5 gap-1.5 text-center">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-md bg-muted px-1 py-1.5">
          <div className="text-[11px] text-muted-foreground">{k}</div>
          <div className="text-base font-semibold tabular-nums">{v}</div>
        </div>
      ))}
    </div>
  );
}

export const Facts = ({ rows }: { rows: [string, React.ReactNode][] }) => (
  <Table className="text-[13px]">
    <TableBody>
      {rows.map(([k, v]) => (
        <TableRow key={k} className="hover:bg-transparent">
          <TableCell className="w-[42%] py-1.5 align-top whitespace-normal text-muted-foreground">{k}</TableCell>
          <TableCell className="py-1.5 align-top whitespace-normal">{v}</TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
);

function Route({ c }: { c: number }) {
  const dest = useApp((s) => s.dest);
  const tv = useApp((s) => s.timesVersion);
  const [path, setPath] = useState<RoutePath | null>(null);
  const x = ctx();
  const minutes = x?.S.times ? x.S.times[c] : null;
  useEffect(() => {
    setPath(null);
    let live = true;
    if (dest && tv) routeFor(c).then((p) => { if (live) setPath(p); }).catch(() => {});
    return () => { live = false; };
  }, [c, dest, tv]);
  if (!dest) return <div className="rounded-md bg-muted p-2.5 text-sm text-muted-foreground">Escolha um destino para ver o tempo de transporte.</div>;
  if (minutes == null) return <div className="rounded-md bg-muted p-2.5 text-sm">Calculando…</div>;
  return (
    <div className="rounded-md bg-muted p-2.5 text-sm leading-relaxed">
      <b>{fmtMin(path?.total ?? minutes)}</b> até {dest.name}{path && !path.legs.length ? " a pé" : ""}
      {!path && <span className="text-muted-foreground"> · calculando o trajeto…</span>}
      {path && path.legs.length > 0 && (
        <ul className="mt-1 grid gap-0.5">
          {path.legs.map((l, i) => (
            <li key={i}>
              <span className="mr-1 inline-block rounded px-1 text-xs font-semibold text-white" style={{ background: l.t === "r" ? l.col || "#52514e" : "#52514e" }}>{l.c}</span>
              {l.t === "r" ? `${l.from} → ${l.to}` : l.n}
            </li>
          ))}
        </ul>
      )}
      {path && <div className="text-xs text-muted-foreground">caminhada ~{Math.round(path.walk)} min · espera e estação ~{Math.round(path.wait)} min</div>}
    </div>
  );
}

export function Warnings({ c }: { c: number }) {
  const x = ctx();
  if (!x) return null;
  const f = x.C.flags[c], D = x.C.D;
  if (!f) return null;
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-950">
      <TriangleAlertIcon className="text-amber-600" />
      <AlertDescription className="grid gap-1.5 text-xs text-amber-950">
        {f & FLAG.UNDER ? <p><b>Crime provavelmente subnotificado.</b> Aqui há {(D.fur[c] / D.rob[c]).toFixed(1).replace(".", ",")} furto registrado por roubo; no centro são cerca de 4. Onde quase ninguém registra furto, a segurança costuma parecer melhor do que é.</p> : null}
        {f & FLAG.FEW ? <p><b>Poucos registros de crime</b> por perto (menos de 8 em 12 meses num raio de 400 m). Pode ser um lugar tranquilo e pouco movimentado, ou um lugar onde as ocorrências não são registradas.</p> : null}
        {f & FLAG.SHOPS ? <p><b>Comércio talvez incompleto no mapa.</b> A região é urbanizada, mas nenhum mercado, padaria ou farmácia aparece no OpenStreetMap a até 600 m. A nota "Tudo a pé" pode estar baixa demais.</p> : null}
        <a className="text-primary underline-offset-2 hover:underline" href="fontes.html#alertas" target="_blank" rel="noopener">Saiba mais</a>
      </AlertDescription>
    </Alert>
  );
}

/** everything about one 250 m square */
export function CellSummary({ c }: { c: number }) {
  useApp((s) => s.derived.version); // the score changes with the weights
  const scenario = useApp((s) => s.scenario);
  const x = ctx();
  if (!x) return null;
  const { C, S } = x, D = C.D, m = C.meta;
  const trend = D.rob0[c] >= 15 ? `${D.rob[c] >= D.rob0[c] ? "+" : ""}${Math.round((100 * (D.rob[c] - D.rob0[c])) / D.rob0[c])}% vs ${m.base_label}` : "poucos casos para tendência";
  return (
    <div className="grid gap-3">
      <p className="text-xs text-muted-foreground">Distrito {distritoName(C, c)} · estação mais próxima: {C.stName[scenario][c]} ({Math.round(C.stDist[scenario][c])} m em linha reta)</p>
      <ScoreGrid items={[["Nota", Math.round(S.score[c])], ["Segur.", `${D.ss[c]}${C.flags[c] & 3 ? " ⚠" : ""}`], ["Verde", D.sg[c]], ["A pé", D.se[c]], ["Calma", D.sc[c]]]} />
      <Warnings c={c} />
      <Route c={c} />
      <Facts rows={[
        ["Supermercado / hortifruti", `${fmtMin(D.tm[c])} a pé · ${D.nm[c]} em 600 m`],
        ["Padaria", `${fmtMin(D.tp[c])} · ${D.np[c]} em 600 m`],
        ["Farmácia", `${fmtMin(D.tf[c])} · ${D.nf[c]} em 600 m`],
        ["Praça ou parque (cachorro)", `${fmtMin(D.tv[c])} · parque grande ${fmtMin(D.tpk[c])}`],
        ["Pet shop / veterinário", fmtMin(D.tpet[c])],
        ["Feira livre", fmtMin(D.tfe[c])],
        ["Roubos na rua (12 meses)", `${D.rob[c]}/km² · à noite ${D.robn[c]}/km² · ${trend}`],
        ["Furtos na rua (12 meses)", `${D.fur[c]}/km²`],
        ["Crimes violentos 2024-26", `${D.vio[c]}/km²/ano`],
        ["Roubo de veículo (12 meses)", `${D.rveh[c]}/km²`],
        ["Verde", `NDVI ${D.ndvi[c]} · copa ${D.can[c]}% · ${D.arv[c]} árvores de rua em 200 m`],
        ["Avenida/arterial mais próxima", `${D.dbig[c]} m · ${D.loc[c]}% das ruas em 200 m são locais`],
        ["Postes de luz em 150 m", D.luz[c]],
      ]} />
      <p className="text-[11px] leading-snug text-muted-foreground">
        Fontes: crime SSP-SP ({m.crime_window}) · verde Sentinel-2 ({fmtDate(m.ndvi_date)}) e Prefeitura · comércio OpenStreetMap · ruas CET · transporte SPTrans, Metrô e CPTM via GeoSampa.{" "}
        <a className="text-primary underline-offset-2 hover:underline" href="fontes.html" target="_blank" rel="noopener">Ver fontes e método</a>
      </p>
    </div>
  );
}
