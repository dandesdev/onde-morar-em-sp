import { useRef } from "react";
import { ChevronDownIcon, DownloadIcon, PlusIcon, Share2Icon, UploadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { exportImoveis, focusImovel, importImoveis, minutesTo, openImovelForm, shareImoveis } from "@/app/app";
import { brl } from "@/core/format";
import { passes, total, type ImFilters } from "@/core/imoveis";
import { set, useApp } from "@/state/store";
import { cn } from "@/lib/utils";

export function ImoveisNote() {
  const list = useApp((s) => s.imoveis), f = useApp((s) => s.imFilters);
  if (!list.length) return null;
  return <span className="font-normal text-muted-foreground">{list.filter((m) => passes(m, f)).length} de {list.length} no mapa</span>;
}

function NumField({ k, label, step = 1 }: { k: keyof ImFilters; label: string; step?: number }) {
  const v = useApp((s) => s.imFilters[k]) as string;
  return (
    <div className="grid gap-1">
      <Label htmlFor={`f-${k}`} className="text-xs font-normal text-muted-foreground">{label}</Label>
      <Input id={`f-${k}`} type="number" inputMode="numeric" min={0} step={step} value={v}
        onChange={(e) => set((s) => ({ imFilters: { ...s.imFilters, [k]: e.target.value } }))} />
    </div>
  );
}

export function ImoveisSection() {
  const list = useApp((s) => s.imoveis);
  const f = useApp((s) => s.imFilters);
  const dest = useApp((s) => s.dest);
  useApp((s) => s.timesVersion); // minutes change when times arrive
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs leading-snug text-muted-foreground">
        Achou um anúncio no QuintoAndar, ZAP, VivaReal, OLX ou outro site? Guarde aqui para ver no mapa o custo total, o tempo até o destino e como é a região. Fica salvo só neste navegador.
      </p>
      <Button className="self-start" onClick={() => openImovelForm(null)}><PlusIcon /> Adicionar imóvel</Button>
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="group -ml-2 text-muted-foreground">
            Filtrar imóveis <ChevronDownIcon className="transition-transform group-data-[state=open]:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid gap-3 pt-2">
          <div className="grid grid-cols-2 gap-2">
            <NumField k="min" label="Total mín. (R$)" step={100} />
            <NumField k="max" label="Total máx. (R$)" step={100} />
            <NumField k="quartos" label="Quartos mín." />
            <NumField k="vagas" label="Vagas mín." />
            <NumField k="area" label="Área mín. (m²)" step={5} />
            <div className="grid gap-1">
              <Label className="text-xs font-normal text-muted-foreground">Mobília</Label>
              <Select value={f.mob || "any"} onValueChange={(v) => set((s) => ({ imFilters: { ...s.imFilters, mob: v === "any" ? "" : v } }))}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent className="z-[1300]">
                  <SelectItem value="any">Tanto faz</SelectItem>
                  <SelectItem value="sim">Mobiliado</SelectItem>
                  <SelectItem value="semi">Semimobiliado</SelectItem>
                  <SelectItem value="nao">Sem mobília</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="f-pet" checked={f.pet} onCheckedChange={(v) => set((s) => ({ imFilters: { ...s.imFilters, pet: v === true } }))} />
            <Label htmlFor="f-pet" className="font-normal">Só os que aceitam pet</Label>
          </div>
        </CollapsibleContent>
      </Collapsible>
      <ul className="grid gap-1.5">
        {!list.length && <li className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Nenhum imóvel ainda.</li>}
        {list.map((m) => {
          const ok = passes(m, f), t = minutesTo(m);
          const bits = [m.quartos != null ? `${m.quartos} qto` : null, m.vagas != null ? `${m.vagas} vaga${m.vagas === 1 ? "" : "s"}` : null,
            m.area ? `${m.area} m²` : null, m.pet === "sim" ? "aceita pet" : m.pet === "nao" ? "sem pet" : null,
            t != null && dest ? `${Math.round(t)} min até ${dest.name}` : null, ok ? null : "fora do filtro"].filter(Boolean).join(" · ");
          return (
            <li key={m.id}>
              <button type="button" onClick={() => focusImovel(m.id)}
                className={cn("w-full rounded-lg border p-2.5 text-left text-sm transition-colors hover:bg-muted", !ok && "opacity-50")}>
                <span className="flex justify-between gap-2">
                  <b className="truncate">{m.nome || m.end || "Imóvel"}</b>
                  <span className="shrink-0 font-semibold tabular-nums">{brl(total(m))}</span>
                </span>
                {bits && <span className="block text-xs text-muted-foreground">{bits}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={shareImoveis}><Share2Icon /> Compartilhar lista</Button>
        <Button variant="outline" size="sm" onClick={exportImoveis}><DownloadIcon /> Exportar</Button>
        <Button variant="outline" size="sm" onClick={() => file.current?.click()}><UploadIcon /> Importar</Button>
        <input ref={file} type="file" accept="application/json,.json" hidden
          onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) importImoveis(x); }} />
      </div>
    </div>
  );
}
