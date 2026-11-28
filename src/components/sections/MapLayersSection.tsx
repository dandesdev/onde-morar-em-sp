import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALERTS, FILTERED, LAYERS, layerLabel, OVERLAYS, UNCERTAIN } from "@/core/model";
import { ctx } from "@/app/app";
import { set, useApp } from "@/state/store";

const Swatch = ({ c }: { c: string }) => <span className="inline-block size-2.5 shrink-0 rounded-[3px] align-[-1px]" style={{ background: c }} />;

export function Legend() {
  const legend = useApp((s) => s.derived.legend);
  const hide = useApp((s) => s.hideUncertain);
  if (!legend) return null;
  if (legend.cat)
    return (
      <div className="grid gap-1 text-xs text-muted-foreground">
        {ALERTS.map((a) => <div key={a.label} className="flex items-center gap-2"><Swatch c={a.col} />{a.label}</div>)}
        <p className="mt-1">Quando há mais de um alerta, vale o primeiro da lista. <a className="text-primary underline-offset-2 hover:underline" href="fontes.html#alertas" target="_blank" rel="noopener">Como os alertas são calculados</a></p>
      </div>
    );
  return (
    <div className="text-xs text-muted-foreground" aria-label="Legenda das cores">
      <div className="flex gap-0.5">{legend.colors.map((c) => <span key={c} className="h-2.5 flex-1 rounded-[2px]" style={{ background: c }} />)}</div>
      <div className="relative mt-0.5 h-4 tabular-nums">
        {legend.ticks.map((t) => <span key={t.pos} className="absolute -translate-x-1/2" style={{ left: `${t.pos}%` }}>{t.text}</span>)}
      </div>
      <div className="flex justify-between"><span>{legend.words[0]}</span><span>{legend.words[1]}</span></div>
      <div className="mt-2 grid gap-0.5">
        <span className="flex items-center gap-2"><Swatch c={FILTERED} /> fora dos filtros</span>
        {legend.uncertain && <span className="flex items-center gap-2"><Swatch c={UNCERTAIN} /> ⚠ dados incertos ou escassos nesta camada{hide ? " (removidos)" : ""}</span>}
      </div>
    </div>
  );
}

export function MapLayersSection() {
  const layer = useApp((s) => s.layer);
  const overlays = useApp((s) => s.overlays);
  const hasTimes = useApp((s) => s.timesVersion > 0 && !!s.dest);
  useApp((s) => s.status); // the data's base years arrive with it
  const baseLabel = ctx()?.C.meta.base_label;
  return (
    <div className="flex flex-col gap-4">
      <Select value={layer} onValueChange={(v) => set({ layer: v })}>
        <SelectTrigger className="w-full" aria-label="Camada do mapa"><SelectValue /></SelectTrigger>
        <SelectContent position="popper" className="z-[1300]">
          {LAYERS.map((l) => (
            <SelectItem key={l.id} value={l.id} disabled={l.needsDest && !hasTimes}>
              {layerLabel(l, baseLabel)}{l.needsDest && !hasTimes ? " (escolha um destino)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Legend />
      <p className="text-xs text-muted-foreground">A intensidade das cores fica no botão <b>Cores</b>, no canto do mapa.</p>
      <div className="grid gap-2.5">
        {OVERLAYS.map((o) => (
          <div key={o.id} className="flex items-center gap-2.5">
            <Checkbox id={`ov-${o.id}`} checked={overlays[o.id]}
              onCheckedChange={(v) => set((s) => ({ overlays: { ...s.overlays, [o.id]: v === true } }))} />
            <Label htmlFor={`ov-${o.id}`} className="font-normal">{o.label}</Label>
          </div>
        ))}
      </div>
    </div>
  );
}
