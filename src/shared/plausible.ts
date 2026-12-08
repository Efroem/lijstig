/**
 * Bronnen bevatten soms regels die geen product zijn: statiegeld, heffingen, kassacodes,
 * cadeaukaarten met een symbolische prijs. Die horen niet in de vergelijking.
 */

const NOT_A_PRODUCT = /__missing|heffing|statiegeld|refill verpak|cadeaukaart|giftcard|^\d{2}\.\d{2}\.\d{4}$|\bdisplay\b/i;

/** Onder dit bedrag is het vrijwel nooit een echte verpakking, maar een technische regel. */
export const MIN_PRICE = 0.1;
export const MAX_PRICE = 1000;

export function isPlausibleProduct(name: string, price: number): boolean {
  if (!Number.isFinite(price) || price < MIN_PRICE || price > MAX_PRICE) return false;
  return !NOT_A_PRODUCT.test(name.trim());
}
