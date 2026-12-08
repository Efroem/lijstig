/** Een reeks pagina's na elkaar ophalen, met voortgang en een foutenbudget. */

import type { RunContext } from '../chains/types.ts';

export interface CrawlOptions {
  /** Naam voor in het logboek. */
  label: string;
  /** Welk deel van de pagina's mag mislukken voordat de hele crawl als mislukt geldt. */
  maxFailureRatio?: number;
  /** Elke zoveel pagina's een regel in het logboek. */
  logEvery?: number;
}

export interface CrawlResult<T> {
  results: T[];
  failed: string[];
}

/**
 * Haalt de pagina's op (de HTTP-laag zorgt voor één verzoek per seconde per host) en verwerkt ze.
 * Losse mislukte pagina's zijn geen ramp; valt een groot deel uit, dan is de bron stuk.
 */
export async function crawl<T>(context: RunContext, urls: readonly string[], handle: (html: string, url: string) => T, options: CrawlOptions): Promise<CrawlResult<T>> {
  const results: T[] = [];
  const failed: string[] = [];
  const maxFailures = Math.max(1, Math.floor(urls.length * (options.maxFailureRatio ?? 0.1)));
  const logEvery = options.logEvery ?? 50;
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    try {
      results.push(handle(await context.http.text(url), url));
    } catch (error) {
      failed.push(url);
      context.log(`  ${options.label}: ${url} overgeslagen (${error instanceof Error ? error.message : String(error)})`);
      if (failed.length > maxFailures) throw new Error(`${options.label}: ${failed.length} van ${urls.length} pagina's mislukt`);
    }
    if ((i + 1) % logEvery === 0) context.log(`  ${options.label}: ${i + 1}/${urls.length} pagina's`);
  }
  return { results, failed };
}
