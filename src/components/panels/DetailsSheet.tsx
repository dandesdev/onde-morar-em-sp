import { ExternalLinkIcon, PencilIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cellOf, closeDetails, ctx, DESKTOP_SHEET, openImovelForm, PHONE_SHEET } from "@/app/app";
import { bairroName } from "@/core/city";
import { brl, safeUrl } from "@/core/format";
import { MOB_LABEL, total } from "@/core/imoveis";
import { useIsPhone } from "@/hooks/use-media";
import { useApp } from "@/state/store";
import { CellSummary, Facts } from "./CellSummary";

/** Details of a square or of a saved ad: a side panel that leaves the map usable (click another square to switch). */
export function DetailsSheet() {
  const details = useApp((s) => s.details);
  const imoveis = useApp((s) => s.imoveis);
  const phone = useIsPhone();
  const x = ctx();
  let title = "", sub = "", body: React.ReactNode = null;
  if (details?.kind === "cell" && x) {
    title = bairroName(x.C, details.c);
    sub = "Quadrado de 250 m";
    body = <CellSummary c={details.c} />;
  } else if (details?.kind === "imovel") {
    const m = imoveis.find((i) => i.id === details.id);
    if (m) {
      const c = cellOf(m), url = safeUrl(m.url);
      title = m.nome || m.end || "Imóvel";
      sub = `${brl(total(m))} por mês = aluguel ${brl(m.aluguel)} + condomínio ${brl(m.cond || 0)} + IPTU ${brl(m.iptu || 0)}`;
      const facts = ([
        ["Quartos", m.quartos], ["Vagas", m.vagas], ["Área", m.area ? `${m.area} m²` : null],
        ["Aceita pet", m.pet === "sim" ? "Sim" : m.pet === "nao" ? "Não" : null], ["Mobília", MOB_LABEL[m.mob] || null],
        ["Endereço", m.end || null], ["Observações", m.obs || null],
      ] as [string, unknown][]).filter(([, v]) => v != null && v !== "") as [string, React.ReactNode][];
      body = (
        <div className="grid gap-3">
          {facts.length > 0 && <Facts rows={facts} />}
          <div className="flex flex-wrap gap-2">
            {url && <Button asChild size="sm"><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLinkIcon /> Abrir anúncio</a></Button>}
            <Button variant="outline" size="sm" onClick={() => openImovelForm(m.id)}><PencilIcon /> Editar</Button>
          </div>
          {c >= 0 && x && (<><Separator /><h3 className="font-semibold">A região: {bairroName(x.C, c)}</h3><CellSummary c={c} /></>)}
        </div>
      );
    }
  }
  return (
    <Sheet open={!!details && !!body} modal={false} onOpenChange={(o) => { if (!o) closeDetails(); }}>
      <SheetContent side={phone ? "bottom" : "right"} overlay={false}
        onInteractOutside={(e) => e.preventDefault() /* clicking the map picks another square */}
        onOpenAutoFocus={(e) => e.preventDefault()}
        style={phone ? { maxHeight: `${PHONE_SHEET.details * 100}dvh` } : { width: DESKTOP_SHEET.details }}
        className={phone ? "gap-0 rounded-t-xl" : "gap-0 data-[side=right]:sm:max-w-none"}>
        <SheetHeader className="border-b pr-12">
          <SheetTitle>{title}</SheetTitle>
          {sub && <SheetDescription>{sub}</SheetDescription>}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{body}</div>
      </SheetContent>
    </Sheet>
  );
}
