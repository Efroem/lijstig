import type { Offer, SourceRef } from '../shared/types';

const TZ = 'Europe/Amsterdam';
const day = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', timeZone: TZ });
const dayTime = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const weekday = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });

function parse(iso: string): Date | null {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "9 nov" */
export function formatDay(iso: string): string {
  const date = parse(iso);
  return date ? day.format(date).replace('.', '') : '';
}

/** "9 nov 07:09" */
export function formatDayTime(iso: string): string {
  const date = parse(iso);
  return date ? dayTime.format(date).replace('.', '').replace(',', '') : '';
}

/** "di 10 nov" */
export function formatWeekday(iso: string): string {
  const date = parse(iso);
  return date ? weekday.format(date).replace(/\./g, '') : '';
}

/** Het tijdstip waarop de prijs bij de bron klopte: van de bron zelf als die dat meldt. */
export function sourceTime(source: SourceRef): string {
  return source.updatedAt ?? source.fetchedAt;
}

export function shortSourceLabel(source: SourceRef): string {
  return source.label.split(' (')[0];
}

/** "Checkjebon.nl · 9 nov" */
export function sourceCaption(source: SourceRef): string {
  const time = sourceTime(source);
  return time ? `${shortSourceLabel(source)} · ${formatDay(time)}` : shortSourceLabel(source);
}

/** Hele dagen sinds de bron is bijgewerkt. */
export function ageInDays(source: SourceRef, now = Date.now()): number {
  const date = parse(sourceTime(source));
  return date ? Math.max(0, Math.floor((now - date.getTime()) / 86_400_000)) : 0;
}

/** "t/m di 10 nov", "vanaf wo 11 nov t/m di 17 nov" */
export function validityText(offer: Pick<Offer, 'validFrom' | 'validUntil'>, today: string): string {
  const parts: string[] = [];
  if (offer.validFrom && offer.validFrom > today) parts.push(`vanaf ${formatWeekday(offer.validFrom)}`);
  if (offer.validUntil) parts.push(`t/m ${formatWeekday(offer.validUntil)}`);
  return parts.join(' ');
}

const km = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });

export function formatDistance(distanceKm: number): string {
  return distanceKm < 1 ? `${Math.round(distanceKm * 100) * 10} m` : `${km.format(distanceKm)} km`;
}
