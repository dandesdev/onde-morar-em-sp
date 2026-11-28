// "Meus imóveis": rental ads the user keeps in this browser (localStorage), shareable by link.
import { inCity, safeUrl } from "./format";

export interface Imovel {
  id: string; url: string; nome: string; end: string; lat: number; lon: number;
  aluguel: number; cond: number; iptu: number;
  quartos: number | null; vagas: number | null; area: number | null;
  pet: "" | "sim" | "nao"; mob: "" | "sim" | "semi" | "nao"; obs: string;
}
export interface ImFilters { min: string; max: string; quartos: string; vagas: string; area: string; mob: string; pet: boolean }
export const EMPTY_FILTERS: ImFilters = { min: "", max: "", quartos: "", vagas: "", area: "", mob: "", pet: false };

const KEY = "omsp.imoveis.v1";
const num = (v: unknown, max = 1e7) => { const n = Number(v); return v !== "" && v != null && isFinite(n) && n >= 0 && n <= max ? n : null; };
const str = (v: unknown, max: number) => (v == null ? "" : String(v).slice(0, max));

/** shape + validate anything coming from storage, files or shared links */
export function clean(o: any): Imovel | null {
  if (!o || typeof o !== "object") return null;
  const lat = Number(o.lat), lon = Number(o.lon);
  if (!isFinite(lat) || !isFinite(lon) || !inCity(lat, lon)) return null;
  const aluguel = num(o.aluguel);
  if (aluguel == null) return null;
  return {
    id: str(o.id, 40) || Math.random().toString(36).slice(2, 12),
    url: safeUrl(o.url) || "", nome: str(o.nome, 60), end: str(o.end, 120), lat, lon,
    aluguel, cond: num(o.cond) || 0, iptu: num(o.iptu) || 0,
    quartos: num(o.quartos, 20), vagas: num(o.vagas, 20), area: num(o.area, 100000),
    pet: o.pet === "sim" || o.pet === "nao" ? o.pet : "",
    mob: ["sim", "semi", "nao"].includes(o.mob) ? o.mob : "",
    obs: str(o.obs, 300),
  };
}

export const total = (m: Imovel) => m.aluguel + (m.cond || 0) + (m.iptu || 0);

export function loadImoveis(): Imovel[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw) ? raw.map(clean).filter((x): x is Imovel => !!x) : [];
  } catch {
    return [];
  }
}
export function saveImoveis(list: Imovel[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function passes(m: Imovel, f: ImFilters) {
  const n = (v: string) => (v === "" ? null : Number(v));
  const t = total(m);
  if (n(f.min) != null && t < n(f.min)!) return false;
  if (n(f.max) != null && t > n(f.max)!) return false;
  if (n(f.quartos) != null && (m.quartos ?? -1) < n(f.quartos)!) return false;
  if (n(f.vagas) != null && (m.vagas ?? -1) < n(f.vagas)!) return false;
  if (n(f.area) != null && (m.area ?? -1) < n(f.area)!) return false;
  if (f.pet && m.pet !== "sim") return false;
  if (f.mob && m.mob !== f.mob) return false;
  return true;
}

/** add the valid, not-yet-listed items; returns the new list and how many were added */
export function mergeImoveis(list: Imovel[], items: unknown[]): { list: Imovel[]; added: number } {
  const out = [...list];
  let added = 0;
  for (const raw of items) {
    const m = clean(raw);
    if (!m) continue;
    const dup = out.some((x) => x.id === m.id || (m.url && x.url === m.url && x.aluguel === m.aluguel));
    if (!dup) { out.push(m); added++; }
  }
  return { list: out, added };
}

export const b64 = {
  enc: (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0))),
};

export function shareLink(list: Imovel[]) {
  const slim = list.map(({ id, ...rest }) => ({ id, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== "" && v != null)) }));
  return location.origin + location.pathname + location.search + "#imoveis=" + b64.enc(JSON.stringify(slim));
}

export const MOB_LABEL: Record<string, string> = { sim: "Mobiliado", semi: "Semimobiliado", nao: "Sem mobília" };
