/** Nette HTTP-client: eerlijke user-agent, robots.txt, één verzoek per seconde per host. */

import { parseRobots, type RobotsRules } from './robots.ts';

export const USER_AGENT = 'Lijstig/0.1 (persoonlijk boodschappenlijstje; open source)';

const MIN_INTERVAL_MS = 1000;
const DEFAULT_TIMEOUT_MS = 45_000;

/**
 * Gedocumenteerde data-API's die voor programmatisch gebruik bedoeld zijn. Hun robots.txt
 * (waar aanwezig) gaat over zoekmachines die de API-URL's indexeren, niet over API-clients.
 */
const API_HOSTS = new Set(['raw.githubusercontent.com', 'api.github.com', 'overpass-api.de', 'overpass.private.coffee']);

export class RobotsDisallowedError extends Error {
  constructor(url: string) {
    super(`robots.txt staat dit verzoek niet toe: ${url}`);
  }
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} voor ${url}`);
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string | URLSearchParams;
  timeoutMs?: number;
  retries?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class Http {
  private readonly nextSlot = new Map<string, number>();
  private readonly robots = new Map<string, Promise<RobotsRules>>();
  public requestCount = 0;

  /** Wacht tot deze host weer aan de beurt is. Verzoeken per host gaan strikt na elkaar. */
  private async waitForSlot(host: string): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot.get(host) ?? 0);
    this.nextSlot.set(host, slot + MIN_INTERVAL_MS);
    if (slot > now) await sleep(slot - now);
  }

  private async raw(url: string, options: RequestOptions): Promise<Response> {
    const host = new URL(url).host;
    const retries = options.retries ?? 2;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.waitForSlot(host);
      this.requestCount++;
      try {
        const response = await fetch(url, {
          method: options.method ?? 'GET',
          body: options.body,
          headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'nl-NL,nl;q=0.9', ...options.headers },
          signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
          redirect: 'follow',
        });
        // 4xx is een antwoord, geen storing: niet opnieuw proberen en niets omzeilen.
        if (response.status >= 500 || response.status === 429) {
          lastError = new HttpError(response.status, url);
          await response.body?.cancel();
        } else {
          return response;
        }
      } catch (error) {
        lastError = error;
      }
      if (attempt < retries) await sleep(2000 * (attempt + 1));
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private rulesFor(origin: string): Promise<RobotsRules> {
    let rules = this.robots.get(origin);
    if (!rules) {
      rules = (async () => {
        const response = await this.raw(`${origin}/robots.txt`, { retries: 1 });
        // Geen robots.txt betekent: geen beperkingen.
        if (!response.ok) return parseRobots('');
        return parseRobots(await response.text());
      })();
      this.robots.set(origin, rules);
    }
    return rules;
  }

  async request(url: string, options: RequestOptions = {}): Promise<Response> {
    const parsed = new URL(url);
    if (!API_HOSTS.has(parsed.host)) {
      const rules = await this.rulesFor(parsed.origin);
      if (!rules.isAllowed(parsed.pathname + parsed.search)) throw new RobotsDisallowedError(url);
    }
    const response = await this.raw(url, options);
    if (!response.ok && response.status !== 304) {
      await response.body?.cancel();
      throw new HttpError(response.status, url);
    }
    return response;
  }

  async text(url: string, options: RequestOptions = {}): Promise<string> {
    return (await this.request(url, options)).text();
  }

  async json<T>(url: string, options: RequestOptions = {}): Promise<T> {
    return (await this.request(url, { ...options, headers: { Accept: 'application/json', ...options.headers } })).json() as Promise<T>;
  }
}
