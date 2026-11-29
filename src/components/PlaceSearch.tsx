import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2Icon, MapPinIcon } from "lucide-react";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { mergeResults, relevant, resolvePlace, SOURCE_IDS, SOURCES, type Place, type SourceId } from "@/core/geocode";
import { inCity } from "@/core/format";
import { toast } from "sonner";

type Results = Partial<Record<SourceId, Place[] | null>>; // undefined = loading, null = failed

/** Address / place search for the city of São Paulo (Esri + OpenStreetMap in parallel), shadcn Command list. */
export function PlaceSearch({ value, onValueChange, onPick, onFocus, placeholder, label }: {
  value?: string;
  onValueChange?: (v: string) => void;
  onPick: (p: Place & { lat: number; lon: number }) => void;
  onFocus?: () => void;
  placeholder: string;
  label: string;
}) {
  const [inner, setInner] = useState("");
  const q = value ?? inner;
  const setQ = (v: string) => { if (onValueChange) onValueChange(v); else setInner(v); };
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Results>({});
  const [resolving, setResolving] = useState<string | null>(null);
  const cache = useRef(new Map<string, Results>());
  const typed = useRef(false); // only search what the user typed, not a value set by the form

  useEffect(() => {
    const term = q.trim();
    if (!typed.current || term.length < 3) { setState({}); return; }
    const ctl = new AbortController();
    const st: Results = { ...(cache.current.get(term) || {}) };
    setState(st);
    const t = setTimeout(() => {
      for (const src of SOURCE_IDS) {
        if (st[src] !== undefined) continue;
        SOURCES[src](term, ctl.signal)
          .then((res) => { st[src] = res.filter((r) => relevant(term, r)); cache.current.set(term, { ...(cache.current.get(term) || {}), [src]: st[src] }); })
          .catch(() => { st[src] = null; })
          .finally(() => { if (!ctl.signal.aborted) setState({ ...st }); });
      }
    }, 250);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const items = useMemo(() => mergeResults(state), [state]);
  const pending = SOURCE_IDS.filter((s) => state[s] === undefined).length;
  const failed = SOURCE_IDS.filter((s) => state[s] === null).length;
  const show = open && typed.current && q.trim().length >= 3;

  async function pick(r: Place) {
    setResolving(r.main);
    try {
      const full = await resolvePlace(r);
      if (!inCity(full.lat, full.lon)) { toast.error("Esse lugar fica fora da cidade de São Paulo."); return; }
      typed.current = false;
      setOpen(false);
      onPick(full);
    } catch {
      toast.error("Não foi possível localizar esse resultado.", { description: "Tente outro ou marque no mapa." });
    } finally {
      setResolving(null);
    }
  }

  return (
    <Command shouldFilter={false} loop className="relative overflow-visible rounded-lg! bg-transparent p-0"
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <CommandInput
        aria-label={label}
        placeholder={placeholder}
        value={q}
        onValueChange={(v) => { typed.current = true; setQ(v); setOpen(true); }}
        onFocus={() => { setOpen(true); onFocus?.(); }}
        onBlur={() => setOpen(false)}
        className="h-9 text-base md:text-sm"
      />
      {show && (
        <div className="absolute inset-x-0 top-full z-[1200] mt-1 overflow-hidden rounded-lg border bg-popover shadow-lg"
          onMouseDown={(e) => e.preventDefault() /* keep focus in the input so the click lands */}>
          <CommandList className="max-h-80">
            {items.map((r, k) => (
              <CommandItem key={`${r.src}-${k}-${r.main}`} value={`${k}`} onSelect={() => pick(r)} className="items-start py-2">
                {resolving === r.main ? <Loader2Icon className="mt-0.5 animate-spin" /> : <MapPinIcon className="mt-0.5 text-muted-foreground" />}
                <span className="min-w-0">
                  <span className="block truncate">{r.main}</span>
                  {r.sub && <span className="block truncate text-xs text-muted-foreground">{r.sub}</span>}
                </span>
              </CommandItem>
            ))}
            {pending > 0 && (
              <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground" aria-live="polite">
                <Loader2Icon className="size-4 animate-spin" /> {items.length ? "Buscando mais resultados…" : "Buscando…"}
              </div>
            )}
            {!pending && !items.length && (
              <div className="px-3 py-3 text-sm text-muted-foreground">
                {failed === 2 ? "Busca indisponível agora." : "Nada encontrado na cidade de São Paulo."} Tente rua e número (ex.: Rua Barão de Tefé, 72) ou marque no mapa.
              </div>
            )}
            <div className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">Busca: Esri e OpenStreetMap (Photon)</div>
          </CommandList>
        </div>
      )}
    </Command>
  );
}
