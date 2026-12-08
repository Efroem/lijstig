/** Assortiment uit de open dataset van Checkjebon.nl, eventueel aangevuld met foto's. */

import type { Dataset, ProductRow, RunContext } from './types.ts';

export const CHECKJEBON_NOTE =
  'Prijs uit de open dataset van Checkjebon.nl (dagelijks opgehaald bij de webwinkel). Kan een dag achterlopen en soms een actieprijs zijn.';

export interface CheckjebonOptions {
  note?: string;
  /** Vult producten aan, bijvoorbeeld met foto's uit de sitemap van de keten. */
  enrich?: (rows: ProductRow[], context: RunContext) => Promise<ProductRow[]>;
}

export function checkjebonProducts(code: string, options: CheckjebonOptions = {}): Dataset<ProductRow> {
  return {
    note: options.note ?? CHECKJEBON_NOTE,
    fetch: async (context) => {
      const result = await context.checkjebon.products(code);
      if (!options.enrich) return result;
      try {
        return { ...result, rows: await options.enrich(result.rows, context) };
      } catch (error) {
        // Foto's zijn een aanvulling: zonder foto's blijven de prijzen bruikbaar.
        context.log(`  ${code}: foto's aanvullen mislukt (${error instanceof Error ? error.message : String(error)})`);
        return result;
      }
    },
  };
}
