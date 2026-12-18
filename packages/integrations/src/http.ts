import type { z } from "zod";

export type IntegrationErrorKind = "timeout" | "network" | "http" | "invalid_response" | "circuit_open" | "dry_run";

export class IntegrationError extends Error {
  readonly provider: string;
  readonly kind: IntegrationErrorKind;
  readonly status?: number;
  constructor(provider: string, kind: IntegrationErrorKind, message: string, status?: number) {
    super(`[${provider}] ${message}`);
    this.name = "IntegrationError";
    this.provider = provider;
    this.kind = kind;
    this.status = status;
  }
  /** 4xx (hors 408/429) : inutile de réessayer. */
  get retryable() {
    if (this.kind === "http") return this.status === 408 || this.status === 429 || (this.status ?? 0) >= 500;
    return this.kind === "timeout" || this.kind === "network";
  }
}

/** Disjoncteur par fournisseur : 5 échecs d'affilée -> ouvert 60 s, puis un essai. */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  constructor(threshold = 5, cooldownMs = 60_000, now = () => Date.now()) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
    this.now = now;
  }
  get state(): "closed" | "open" | "half-open" {
    if (this.failures < this.threshold) return "closed";
    return this.now() - this.openedAt >= this.cooldownMs ? "half-open" : "open";
  }
  success() { this.failures = 0; }
  failure() {
    this.failures++;
    if (this.failures >= this.threshold) this.openedAt = this.now();
  }
}

export interface HttpClientOptions {
  provider: string;
  baseUrl: string;
  headers?: () => Promise<Record<string, string>> | Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  /** Espacement minimal entre deux requêtes (limitation de débit côté client). */
  minIntervalMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  form?: Record<string, string>;
  schema: z.ZodType<T>;
  /** Par défaut seuls GET/PUT/DELETE sont réessayés (idempotents). */
  idempotent?: boolean;
  accept?: string;
  raw?: boolean;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class HttpClient {
  readonly breaker = new CircuitBreaker();
  private last = 0;
  private queue: Promise<void> = Promise.resolve();
  private readonly opts: HttpClientOptions;
  constructor(opts: HttpClientOptions) {
    this.opts = opts;
  }

  private async throttle() {
    const min = this.opts.minIntervalMs ?? 0;
    if (!min) return;
    const sleep = this.opts.sleep ?? defaultSleep;
    const turn = this.queue.then(async () => {
      const wait = this.last + min - Date.now();
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
    });
    this.queue = turn;
    await turn;
  }

  async request<T>(path: string, o: RequestOptions<T>): Promise<T> {
    const { provider } = this.opts;
    if (this.breaker.state === "open") throw new IntegrationError(provider, "circuit_open", "fournisseur indisponible (disjoncteur ouvert)");
    const method = o.method ?? "GET";
    const idempotent = o.idempotent ?? (method === "GET" || method === "PUT" || method === "DELETE");
    const retries = idempotent ? (this.opts.retries ?? 2) : 0;
    const sleep = this.opts.sleep ?? defaultSleep;
    let lastError: IntegrationError | undefined;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) await sleep(Math.min(8000, 250 * 2 ** attempt) * (0.5 + Math.random()));
      try {
        const result = await this.once(path, method, o);
        this.breaker.success();
        return result;
      } catch (e) {
        lastError = e instanceof IntegrationError ? e : new IntegrationError(provider, "network", "erreur réseau");
        if (!lastError.retryable) break;
      }
    }
    if (lastError?.retryable) this.breaker.failure();
    throw lastError ?? new IntegrationError(provider, "network", "erreur inconnue");
  }

  private async once<T>(path: string, method: string, o: RequestOptions<T>): Promise<T> {
    const { provider, baseUrl } = this.opts;
    await this.throttle();
    const url = new URL(path.replace(/^\//, ""), baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { accept: o.accept ?? "application/json", ...(await this.opts.headers?.()) };
    let body: string | undefined;
    if (o.form) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(o.form).toString();
    } else if (o.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(o.body);
    }
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(url, { method, headers, body, signal: AbortSignal.timeout(this.opts.timeoutMs ?? 15_000), redirect: "error" });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new IntegrationError(provider, timeout ? "timeout" : "network", timeout ? "délai dépassé" : "erreur réseau");
    }
    if (!res.ok) {
      // le corps d'erreur des fournisseurs n'est jamais renvoyé tel quel (peut contenir des détails internes)
      await res.body?.cancel();
      // chemin relatif sans query : la base peut contenir un jeton (Telegram) et la query une clé (PageSpeed)
      throw new IntegrationError(provider, "http", `HTTP ${res.status} sur ${method} /${path.replace(/^\//, "").split("?")[0]}`, res.status);
    }
    const text = await res.text();
    let data: unknown = text;
    if (!o.raw) {
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        throw new IntegrationError(provider, "invalid_response", "réponse non JSON");
      }
    }
    const parsed = o.schema.safeParse(data);
    if (!parsed.success) throw new IntegrationError(provider, "invalid_response", `réponse inattendue : ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
    return parsed.data;
  }
}

export interface DryRunOptions {
  dryRun: boolean;
  log?: (message: string, data?: unknown) => void;
}

/** Les écritures passent toutes par ici : en dry-run elles sont journalisées et simulées. */
export async function write<T>(opts: DryRunOptions, description: string, data: unknown, run: () => Promise<T>, simulated: T): Promise<T> {
  if (opts.dryRun) {
    opts.log?.(`[dry-run] ${description}`, data);
    return simulated;
  }
  return run();
}
