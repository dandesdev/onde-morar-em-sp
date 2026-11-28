import { useEffect, useState } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { DestinationSection } from "./sections/DestinationSection";
import { FiltersSection, WeightsSection } from "./sections/FiltersSection";
import { MapLayersSection } from "./sections/MapLayersSection";
import { RegionSection } from "./sections/RegionSection";
import { RankingNote, RankingSection } from "./sections/RankingSection";
import { ImoveisNote, ImoveisSection } from "./sections/ImoveisSection";
import { useApp } from "@/state/store";

const OPEN_KEY = "omsp.sections";
const DEFAULT_OPEN = ["destino", "regiao", "mapa", "ranking"];

function Section({ id, title, note, children }: { id: string; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <AccordionItem value={id} id={`sec-${id}`} className="px-4">
      <AccordionTrigger className="py-3 text-[13px] font-semibold tracking-wide text-foreground/80 uppercase hover:no-underline">
        <span className="flex flex-wrap items-baseline gap-x-2">{title}{note ? <span className="text-xs tracking-normal normal-case">{note}</span> : null}</span>
      </AccordionTrigger>
      <AccordionContent className="pb-4">{children}</AccordionContent>
    </AccordionItem>
  );
}

export function PanelHeader() {
  const dest = useApp((s) => s.dest);
  const dates = useApp((s) => s.dataDates);
  return (
    <header className="border-b px-4 pt-4 pb-3">
      <div className="flex items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Onde Morar Em SP</h1>
        <a className="text-xs whitespace-nowrap text-primary underline-offset-2 hover:underline" href="fontes.html">Fontes e método</a>
      </div>
      <p className="mt-1 text-sm leading-snug text-muted-foreground">
        {dest ? `Onde morar perto de ${dest.name}: cada quadrado de 250 m avaliado pelos seus critérios.`
          : "Escolha para onde você vai todo dia. O mapa mostra, quadra a quadra, onde vale a pena morar."}
      </p>
      {dates && <p className="mt-1 text-[11px] text-muted-foreground">{dates}</p>}
    </header>
  );
}

/** The side panel's sections; the same content goes in the desktop sidebar and the phone's bottom panel. */
export function PanelContent() {
  const [open, setOpen] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(OPEN_KEY) || "null"); if (Array.isArray(v)) return v; } catch { /* default */ }
    return DEFAULT_OPEN;
  });
  const hasRegion = useApp((s) => !!s.region.ring || !!s.region.drawing);
  // a region that appears (drawn or from a shared link) opens its section
  useEffect(() => { if (hasRegion) setOpen((o) => (o.includes("regiao") ? o : [...o, "regiao"])); }, [hasRegion]);
  const change = (v: string[]) => { setOpen(v); try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); } catch { /* storage blocked */ } };
  return (
    <>
      <Accordion type="multiple" value={open} onValueChange={change}>
        <Section id="destino" title="Para onde você vai todo dia?"><DestinationSection /></Section>
        <Section id="filtros" title="Filtros"><FiltersSection /></Section>
        <Section id="nota" title="O que importa na nota"><WeightsSection /></Section>
        <Section id="mapa" title="Mostrar no mapa"><MapLayersSection /></Section>
        <Section id="regiao" title="Analisar uma região"><RegionSection /></Section>
        <Section id="ranking" title="Ranking de bairros" note={<RankingNote />}><RankingSection /></Section>
        <Section id="imoveis" title="Meus imóveis" note={<ImoveisNote />}><ImoveisSection /></Section>
      </Accordion>
      <footer className="border-t px-4 py-4 text-xs text-muted-foreground">
        <a className="text-primary underline-offset-2 hover:underline" href="fontes.html">Fontes dos dados, método e limitações →</a>
        <p className="mt-1">Dados públicos da SSP-SP, Prefeitura de São Paulo (GeoSampa), Copernicus Sentinel-2 e OpenStreetMap.</p>
      </footer>
    </>
  );
}
