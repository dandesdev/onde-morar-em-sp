// Small formatting and safety helpers shared by the whole app (pt-BR).

export const brl = (v: number) =>
  Math.round(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const brlShort = (v: number) => (v >= 1000 ? `R$ ${(v / 1000).toFixed(1).replace(".", ",")} mil` : `R$ ${Math.round(v)}`);
export const fmtDate = (iso?: string | null) => (iso ? String(iso).split("-").reverse().join("/") : "");
export const fmtMin = (v: number | null | undefined) => (v == null || !isFinite(v) ? "—" : `${Math.round(v)} min`);
export const fmtInt = (v: number) => v.toLocaleString("pt-BR");
export const fmtKm2 = (a: number) => (a < 1 ? `${Math.round(a * 100)} ha` : `${a.toFixed(1).replace(".", ",")} km²`);
export const fmtLen = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
export const round1 = (v: number | null | undefined) => (v == null || !isFinite(v) ? null : Math.round(v * 10) / 10);

export function safeUrl(u: unknown): string | null {
  try {
    const x = new URL(String(u));
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
}

/** lower case, no accents, only letters/digits separated by single spaces */
export const norm = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const slug = (s: string) => norm(s).replace(/ /g, "-") || "sp";

export const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

export const CITY_BBOX = [-46.84, -24.02, -46.35, -23.34] as const;
export const inCity = (lat: number, lon: number) =>
  lon >= CITY_BBOX[0] && lon <= CITY_BBOX[2] && lat >= CITY_BBOX[1] && lat <= CITY_BBOX[3];

/** straight-line metres, local flat projection (fine at city scale) */
export const metres = (lat1: number, lon1: number, lat2: number, lon2: number) =>
  Math.hypot((lon2 - lon1) * 111320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), (lat2 - lat1) * 110574);

/** where the site is served from: data/ sits next to index.html */
export const BASE_URL = new URL(import.meta.env.BASE_URL, location.href).href;
export const dataUrl = (path: string) => new URL(`data/${path}`, BASE_URL).href;

/** JSON that may come gzip-compressed without a Content-Encoding header (GitHub Pages serves .gz as bytes) */
export async function fetchJSON<T = unknown>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  let buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    buf = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const text = new TextDecoder().decode(buf);
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    // older pois.json files carry bare NaN for unnamed places
    if (!text.includes("NaN")) throw err;
    return JSON.parse(text.replace(/:NaN(?=[,}\]])/g, ":null")) as T;
  }
}

export function downloadText(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // older browsers / insecure contexts: a hidden textarea + execCommand
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export const isPhone = () => window.matchMedia("(max-width: 767px)").matches;
