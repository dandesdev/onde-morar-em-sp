// Door-to-door times run in a Web Worker (src/workers/router.js) so the page stays responsive.
import type { City } from "./city";
import { BASE_URL } from "./format";
import type { Scenario } from "./model";

export interface Leg { t: "r" | "b"; c: string; col?: string; from?: string; to?: string; n?: string }
export interface RoutePath { total: number; walk: number; wait: number; legs: Leg[] }

type Pending = { resolve: (m: never) => void; reject: (e: Error) => void };

class Router {
  private worker: Worker;
  private pending = new Map<string | number, Pending>();
  private reqId = 0;
  ready: Promise<unknown> | null = null;

  constructor() {
    this.worker = new Worker(new URL("../workers/router.js", import.meta.url));
    this.worker.onmessage = (e: MessageEvent) => {
      const m = e.data, key = m.id ?? "init", p = this.pending.get(key);
      if (!p) return;
      this.pending.delete(key);
      if (m.type === "error") p.reject(new Error(m.message));
      else p.resolve(m as never);
    };
  }

  private ask<T>(msg: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = msg.type === "init" ? "init" : ++this.reqId;
      this.pending.set(id, { resolve: resolve as (m: never) => void, reject });
      this.worker.postMessage({ ...msg, id });
    });
  }

  init(C: City) {
    const { i, j, grid } = C.D;
    const p = this.ask({ type: "init", base: BASE_URL, cells: { i, j, grid } });
    this.ready = p;
    p.catch(() => { if (this.ready === p) this.ready = null; }); // a failed download can be tried again
    return p;
  }

  async times(dest: { lat: number; lon: number }, scenario: Scenario) {
    await this.ready;
    return this.ask<{ times: Float32Array; ms: number }>({ type: "route", dest, scenario });
  }

  async path(cell: number) {
    await this.ready;
    return (await this.ask<{ path: RoutePath | null }>({ type: "path", cell })).path;
  }
}

export const router = new Router();
