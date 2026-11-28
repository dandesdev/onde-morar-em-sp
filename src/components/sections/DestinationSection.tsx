import { CrosshairIcon, LinkIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PlaceSearch } from "@/components/PlaceSearch";
import { clearDestination, copyPageLink, pickDestinationOnMap, renameDestination, setDestination, warmRouter } from "@/app/app";
import { SCENARIO_HINT, type Scenario } from "@/core/model";
import { set, useApp } from "@/state/store";

export function DestinationSection() {
  const dest = useApp((s) => s.dest);
  const status = useApp((s) => s.destStatus);
  const scenario = useApp((s) => s.scenario);
  const [query, setQuery] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <PlaceSearch label="Buscar destino" placeholder="Busque um endereço ou lugar em SP"
        onFocus={warmRouter /* start loading the transit network while the user types */}
        value={query} onValueChange={setQuery}
        onPick={(r) => { setQuery(""); setDestination({ lat: r.lat, lon: r.lon, name: r.main }); }} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => { warmRouter(); pickDestinationOnMap(); }}><CrosshairIcon /> Escolher no mapa</Button>
        <Button variant="outline" size="sm" disabled={!dest} onClick={copyPageLink}><LinkIcon /> Copiar link</Button>
        {dest && <Button variant="ghost" size="sm" onClick={clearDestination}><XIcon /> Tirar destino</Button>}
      </div>
      {dest && (
        <div className="grid gap-1.5">
          <Label htmlFor="dest-name">Nome do lugar</Label>
          <Input id="dest-name" maxLength={40} defaultValue={dest.name} key={`${dest.lat},${dest.lon}`}
            onChange={(e) => renameDestination(e.target.value)} />
          <p className="text-xs text-muted-foreground" aria-live="polite">{status}</p>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label>Transporte</Label>
        <ToggleGroup type="single" variant="outline" value={scenario} className="w-full"
          onValueChange={(v) => v && set({ scenario: v as Scenario })}>
          <ToggleGroupItem value="now" className="flex-1">Hoje</ToggleGroupItem>
          <ToggleGroupItem value="l6" className="flex-1">Linha 6 operando</ToggleGroupItem>
        </ToggleGroup>
        <p className="text-xs leading-snug text-muted-foreground">{SCENARIO_HINT[scenario]}</p>
      </div>
    </div>
  );
}
