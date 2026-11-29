import { useEffect, useState } from "react";
import { CrosshairIcon, MapPinIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PlaceSearch } from "@/components/PlaceSearch";
import { closeImovelForm, deleteImovel, pickImovelLocation, saveImovel } from "@/app/app";
import { safeUrl } from "@/core/format";
import type { Imovel } from "@/core/imoveis";
import { set, useApp } from "@/state/store";

type Form = Record<"url" | "nome" | "end" | "aluguel" | "cond" | "iptu" | "quartos" | "vagas" | "area" | "pet" | "mob" | "obs", string>;
const KEYS: (keyof Form)[] = ["url", "nome", "end", "aluguel", "cond", "iptu", "quartos", "vagas", "area", "pet", "mob", "obs"];
const fromSeed = (m: Partial<Imovel> | null): Form =>
  Object.fromEntries(KEYS.map((k) => [k, m?.[k] == null ? "" : String(m[k])])) as Form;

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return <div className="grid gap-1.5"><Label htmlFor={id} className="text-xs font-normal text-muted-foreground">{label}</Label>{children}</div>;
}

export function ImovelDialog() {
  const dlg = useApp((s) => s.imDialog);
  const [f, setF] = useState<Form>(() => fromSeed(null));
  const [error, setError] = useState("");
  useEffect(() => { if (dlg.open) { setF(fromSeed(dlg.seed)); setError(""); } }, [dlg.open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dlg.open && dlg.seed?.end) setF((x) => (x.end ? x : { ...x, end: dlg.seed!.end! })); }, [dlg.seed?.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const up = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (k: keyof Form) => (f[k] === "" ? null : Number(f[k]));
  const loc = dlg.loc;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (num("aluguel") == null || !(num("aluguel")! >= 0)) return setError("Informe o valor do aluguel.");
    if (!loc) return setError("Escolha a localização: busque o endereço ou marque no mapa.");
    if (f.url && !safeUrl(f.url)) return setError("O link precisa começar com http:// ou https://");
    const err = saveImovel({
      ...f, lat: loc.lat, lon: loc.lon, aluguel: num("aluguel"), cond: num("cond"), iptu: num("iptu"),
      quartos: num("quartos"), vagas: num("vagas"), area: num("area"), id: dlg.editId || undefined,
    });
    if (err) setError(err);
  }

  return (
    <Dialog open={dlg.open} onOpenChange={(o) => { if (!o) closeImovelForm(); }}>
      <DialogContent className="max-h-[calc(100dvh-24px)] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{dlg.editId ? "Editar imóvel" : "Adicionar imóvel"}</DialogTitle>
            <DialogDescription>Fica salvo só neste navegador.</DialogDescription>
          </DialogHeader>
          <Field id="im-url" label="Link do anúncio"><Input id="im-url" type="url" inputMode="url" placeholder="https://…" value={f.url} onChange={up("url")} /></Field>
          <Field id="im-nome" label="Apelido"><Input id="im-nome" maxLength={60} placeholder="Ex.: Apê da Rua Tal" value={f.nome} onChange={up("nome")} /></Field>
          <div className="grid gap-1.5">
            <Label className="text-xs font-normal text-muted-foreground">Localização</Label>
            <PlaceSearch label="Endereço do imóvel" placeholder="Endereço ou rua" value={f.end}
              onValueChange={(v) => setF((x) => ({ ...x, end: v }))}
              onPick={(r) => {
                setF((x) => ({ ...x, end: [r.main, r.sub].filter(Boolean).join(" · ").slice(0, 120) }));
                set((s) => ({ imDialog: { ...s.imDialog, loc: { lat: r.lat, lon: r.lon, label: r.main } } }));
              }} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => pickImovelLocation({ ...fromForm(f), end: f.end })}><CrosshairIcon /> Marcar no mapa</Button>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <MapPinIcon className="size-3.5" />{loc ? loc.label || `${loc.lat.toFixed(5)}, ${loc.lon.toFixed(5)}` : "Nenhum local escolhido"}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field id="im-aluguel" label="Aluguel (R$)"><Input id="im-aluguel" type="number" min={0} step={10} inputMode="numeric" value={f.aluguel} onChange={up("aluguel")} aria-invalid={!!error && num("aluguel") == null} /></Field>
            <Field id="im-cond" label="Condomínio"><Input id="im-cond" type="number" min={0} step={10} inputMode="numeric" value={f.cond} onChange={up("cond")} /></Field>
            <Field id="im-iptu" label="IPTU por mês"><Input id="im-iptu" type="number" min={0} step={10} inputMode="numeric" value={f.iptu} onChange={up("iptu")} /></Field>
            <Field id="im-quartos" label="Quartos"><Input id="im-quartos" type="number" min={0} max={10} inputMode="numeric" value={f.quartos} onChange={up("quartos")} /></Field>
            <Field id="im-vagas" label="Vagas"><Input id="im-vagas" type="number" min={0} max={10} inputMode="numeric" value={f.vagas} onChange={up("vagas")} /></Field>
            <Field id="im-area" label="Área (m²)"><Input id="im-area" type="number" min={0} inputMode="numeric" value={f.area} onChange={up("area")} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field id="im-pet" label="Aceita pet?">
              <Select value={f.pet || "?"} onValueChange={(v) => setF((x) => ({ ...x, pet: v === "?" ? "" : v }))}>
                <SelectTrigger id="im-pet" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="?">Não sei</SelectItem><SelectItem value="sim">Sim</SelectItem><SelectItem value="nao">Não</SelectItem></SelectContent>
              </Select>
            </Field>
            <Field id="im-mob" label="Mobília">
              <Select value={f.mob || "?"} onValueChange={(v) => setF((x) => ({ ...x, mob: v === "?" ? "" : v }))}>
                <SelectTrigger id="im-mob" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="?">Não sei</SelectItem><SelectItem value="sim">Mobiliado</SelectItem><SelectItem value="semi">Semimobiliado</SelectItem><SelectItem value="nao">Sem mobília</SelectItem></SelectContent>
              </Select>
            </Field>
          </div>
          <Field id="im-obs" label="Observações"><Textarea id="im-obs" rows={2} maxLength={300} value={f.obs} onChange={up("obs")} /></Field>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter className="gap-2 sm:justify-between">
            {dlg.editId ? <Button type="button" variant="destructive" onClick={() => deleteImovel(dlg.editId!)}><Trash2Icon /> Excluir</Button> : <span />}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={closeImovelForm}>Cancelar</Button>
              <Button type="submit">Salvar</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** form strings back to the shape the seed keeps while the dialog is closed for picking on the map */
function fromForm(f: Form): Partial<Imovel> {
  const n = (v: string) => (v === "" ? null : Number(v));
  return {
    url: f.url, nome: f.nome, end: f.end, aluguel: n(f.aluguel) ?? undefined, cond: n(f.cond) ?? undefined, iptu: n(f.iptu) ?? undefined,
    quartos: n(f.quartos), vagas: n(f.vagas), area: n(f.area), pet: f.pet as Imovel["pet"], mob: f.mob as Imovel["mob"], obs: f.obs,
  };
}
