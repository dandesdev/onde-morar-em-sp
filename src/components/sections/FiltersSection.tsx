import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { CRITERIA, setWeight } from "@/core/model";
import { fmtInt } from "@/core/format";
import { set, useApp } from "@/state/store";

function Row({ label, value, htmlFor }: { label: string; value: string; htmlFor?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <Label htmlFor={htmlFor} className="font-normal">{label}</Label>
      <output className="shrink-0 text-muted-foreground tabular-nums">{value}</output>
    </div>
  );
}

export function FiltersSection() {
  const dest = useApp((s) => s.dest);
  const maxc = useApp((s) => s.maxc);
  const nearMetro = useApp((s) => s.nearMetro);
  const metroD = useApp((s) => s.metroD);
  const hide = useApp((s) => s.hideUncertain);
  const flagged = useApp((s) => s.derived.flagged);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-2">
        <Row label="Tempo máximo até o destino (porta a porta)" value={dest ? `${maxc} min` : "—"} />
        <Slider aria-label="Tempo máximo até o destino" min={0} max={60} step={5} value={[maxc]} disabled={!dest}
          onValueChange={([v]) => set({ maxc: v })} />
        <p className="text-xs text-muted-foreground">
          {dest ? "Quadrados mais longe que isso ficam cinza e saem do ranking." : "Escolha um destino para usar este filtro."}
        </p>
      </div>
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="nearmetro" className="font-normal">Só a até {metroD} m de metrô/trem</Label>
          <Switch id="nearmetro" checked={nearMetro} onCheckedChange={(v) => set({ nearMetro: v })} />
        </div>
        <Slider aria-label="Distância até metrô ou trem" min={300} max={1500} step={100} value={[metroD]} disabled={!nearMetro}
          onValueChange={([v]) => set({ metroD: v })} />
      </div>
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="hideuncertain">Remover áreas com dados incertos (⚠)</Label>
          <Switch id="hideuncertain" checked={hide} onCheckedChange={(v) => set({ hideUncertain: v })} />
        </div>
        <p className="text-xs text-muted-foreground">
          {hide ? `${fmtInt(flagged)} quadras removidas do mapa e do ranking.`
            : `${fmtInt(flagged)} das quadras que passam nos filtros têm ⚠ (em cinza azulado no mapa).`}
        </p>
      </div>
    </div>
  );
}

export function WeightsSection() {
  const weights = useApp((s) => s.weights);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs leading-snug text-muted-foreground">
        Cada quadrado ganha uma nota de 0 a 100. Os quatro pesos sempre somam 100%: ao subir um, os outros descem na mesma proporção. Zero = ignorar o critério.
      </p>
      {CRITERIA.map((c) => (
        <div key={c.key} className="grid gap-1.5">
          <Row label={c.label} value={`${weights[c.key]}% da nota`} />
          <Slider aria-label={`Peso: ${c.label}`} min={0} max={100} step={1} value={[weights[c.key]]}
            onValueChange={([v]) => set((s) => ({ weights: setWeight(s.weights, c.key, v) }))} />
          <p className="text-xs leading-snug text-muted-foreground">{c.help}</p>
        </div>
      ))}
    </div>
  );
}
