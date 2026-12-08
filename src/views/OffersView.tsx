import { useMemo, useState } from 'react';
import { CHAIN_IDS, CHAINS, type ChainId } from '../shared/chains';
import { normalize } from '../shared/normalize';
import { describeMechanism, isActiveOn } from '../shared/promo';
import type { Offer } from '../shared/types';
import { formatEuro, formatUnitPrice, parseQuantity, unitPrice, type UnitPrice } from '../shared/units';
import { useAppState, useDispatch } from '../state/appState';
import { useData } from '../state/data';
import { ChainBadge, EmptyState, SourceTag, Thumb } from '../ui/common';
import { validityText } from '../ui/format';
import { CheckIcon, ExternalIcon, InfoIcon, PlusIcon, SearchIcon } from '../ui/icons';

const PAGE = 40;

function uniquePrice(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return null;
  return known.every((v) => Math.abs(v - known[0]) < 0.005) ? known[0] : null;
}

/**
 * Actieprijs per kg, liter of stuk, als alle producten van de actie dezelfde inhoud hebben.
 * Bij "2 voor 3,99" is dat de prijs per stuk binnen de set.
 */
export function offerUnitPrice(offer: Offer, regular: number | null): UnitPrice | null {
  const quantities = offer.products.map((p) => parseQuantity(p.sizeText, p.name));
  const first = quantities[0] ?? parseQuantity(offer.description, offer.title);
  if (!first || quantities.some((q) => !q || q.kind !== first.kind || Math.abs(q.amount - first.amount) > 0.001)) return null;
  const m = offer.mechanism;
  let perPack: number | null = null;
  if (m.type === 'price') perPack = m.price;
  else if (m.type === 'xForPrice') perPack = m.price / m.qty;
  else if (regular !== null && m.type === 'xPlusY') perPack = (regular * m.buy) / (m.buy + m.free);
  else if (regular !== null && m.type === 'nthDiscount') perPack = regular * (1 - m.percent / 100 / m.nth);
  else if (regular !== null && m.type === 'percent') perPack = regular * (1 - m.percent / 100);
  return perPack !== null ? unitPrice(perPack, first) : null;
}

function OfferCard({ offer, today, onList }: { offer: Offer; today: string; onList: boolean }) {
  const dispatch = useDispatch();
  const regular = uniquePrice(offer.products.map((p) => p.regularPrice));
  const promo = offer.mechanism.type === 'price' ? offer.mechanism.price : null;
  const perUnit = offerUnitPrice(offer, regular);
  // Bij een vaste actieprijs staat de prijs er al groot bij; dan is een apart label dubbel.
  const label = offer.label || (offer.mechanism.type === 'price' ? '' : describeMechanism(offer.mechanism));
  const upcoming = Boolean(offer.validFrom && offer.validFrom > today);
  const sizes = [...new Set(offer.products.map((p) => p.sizeText).filter(Boolean))];
  const detail = offer.description || (sizes.length === 1 ? sizes[0] : '');
  const others = offer.products.filter((p) => normalize(p.name) !== normalize(offer.title));

  const add = () => {
    const only = offer.products.length === 1 ? offer.products[0] : null;
    dispatch({
      type: 'addItem',
      text: only ? [only.name, only.sizeText].filter(Boolean).join(' ') : offer.title,
      picks: only?.productId ? { [offer.chain]: only.productId } : undefined,
    });
  };

  return (
    <li className={upcoming ? 'offer upcoming' : 'offer'}>
      <div className="offer-head">
        <ChainBadge chain={offer.chain} />
        <span className="offer-valid">{validityText(offer, today) || 'looptijd onbekend'}</span>
      </div>
      <div className="offer-main">
        <Thumb src={offer.products.find((p) => p.image)?.image} size={64} />
        <div>
          <h3 className="offer-title">{offer.title}</h3>
          {detail && <p className="offer-detail">{detail}</p>}
        </div>
      </div>
      <div className="offer-price">
        {label && <span className="deal-label">{label}</span>}
        {promo !== null && <strong>{formatEuro(promo)}</strong>}
        {regular !== null && (promo === null || regular > promo + 0.004) && <span className="muted">{promo !== null ? <s>{formatEuro(regular)}</s> : <>normaal {formatEuro(regular)}</>}</span>}
        {perUnit && <span className="unit-price">{formatUnitPrice(perUnit)}</span>}
        {offer.requiresCard && <span className="tag">met app of kaart</span>}
      </div>
      {others.length > 0 && (
        <p className="offer-products">
          {others.length === 1 ? 'Geldt voor: ' : `Geldt voor ${offer.products.length} producten, o.a. `}
          {others
            .slice(0, 3)
            .map((p) => p.name)
            .join(', ')}
          {others.length > 3 && '…'}
        </p>
      )}
      <div className="offer-foot">
        <SourceTag source={offer.source} prefix="Bron: " />
        <span className="offer-actions">
          {offer.url && (
            <a className="link-button" href={offer.url} target="_blank" rel="noreferrer">
              Bekijk <ExternalIcon size={14} />
            </a>
          )}
          <button type="button" className="button small" onClick={add} disabled={onList}>
            {onList ? (
              <>
                <CheckIcon size={15} /> Op lijst
              </>
            ) : (
              <>
                <PlusIcon size={15} /> Op lijst
              </>
            )}
          </button>
        </span>
      </div>
    </li>
  );
}

type Filter = 'mine' | ChainId;

export function OffersView() {
  const { offers, meta, today, activeChains } = useData();
  const { items } = useAppState();
  const [filter, setFilter] = useState<Filter>('mine');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [showMissing, setShowMissing] = useState(false);

  // Alleen acties die nu lopen of binnenkort ingaan.
  const current = useMemo(() => offers.filter((offer) => !offer.validUntil || offer.validUntil >= today), [offers, today]);
  const counts = useMemo(() => {
    const result = new Map<ChainId, number>();
    for (const offer of current) result.set(offer.chain, (result.get(offer.chain) ?? 0) + 1);
    return result;
  }, [current]);

  const withData = CHAIN_IDS.filter((chain) => (counts.get(chain) ?? 0) > 0);
  const withoutData = CHAIN_IDS.filter((chain) => meta && !meta.chains[chain].offers.available);

  const visible = useMemo(() => {
    const needle = normalize(search);
    const chains = filter === 'mine' ? new Set<ChainId>(activeChains) : new Set<ChainId>([filter]);
    return current
      .filter((offer) => chains.has(offer.chain))
      .filter((offer) => !needle || normalize(`${offer.title} ${offer.description} ${offer.products.map((p) => p.name).join(' ')}`).includes(needle))
      .sort((a, b) => {
        const aNow = isActiveOn(a.validFrom, a.validUntil, today) ? 0 : 1;
        const bNow = isActiveOn(b.validFrom, b.validUntil, today) ? 0 : 1;
        return aNow - bNow || CHAIN_IDS.indexOf(a.chain) - CHAIN_IDS.indexOf(b.chain) || a.title.localeCompare(b.title, 'nl');
      });
  }, [current, filter, search, activeChains, today]);

  const listTexts = useMemo(() => new Set(items.map((item) => normalize(item.text))), [items]);
  const isOnList = (offer: Offer) => {
    const only = offer.products.length === 1 ? offer.products[0] : null;
    return listTexts.has(normalize(only ? [only.name, only.sizeText].filter(Boolean).join(' ') : offer.title));
  };

  const choose = (next: Filter) => {
    setFilter(next);
    setLimit(PAGE);
  };

  return (
    <section className="view" aria-label="Aanbiedingen deze week">
      <h2 className="view-title">Aanbiedingen deze week</h2>
      <div className="filter-chips" role="group" aria-label="Filter op supermarkt">
        <button type="button" className={filter === 'mine' ? 'chip active' : 'chip'} onClick={() => choose('mine')} aria-pressed={filter === 'mine'}>
          Mijn winkels
        </button>
        {withData.map((chain) => (
          <button key={chain} type="button" className={filter === chain ? 'chip active' : 'chip'} onClick={() => choose(chain)} aria-pressed={filter === chain}>
            <ChainBadge chain={chain} short /> <span className="muted">{counts.get(chain)}</span>
          </button>
        ))}
      </div>

      <label className="search-field">
        <SearchIcon size={18} />
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(PAGE);
          }}
          placeholder="Zoek in aanbiedingen"
          aria-label="Zoek in aanbiedingen"
        />
      </label>

      {withoutData.length > 0 && (
        <div className="banner info">
          <button type="button" className="banner-toggle" onClick={() => setShowMissing((s) => !s)} aria-expanded={showMissing}>
            <InfoIcon size={17} />
            <span>
              Geen aanbiedingendata voor {withoutData.map((chain) => CHAINS[chain].name).join(', ')}. {showMissing ? 'Verberg uitleg' : 'Waarom?'}
            </span>
          </button>
          {showMissing && (
            <ul className="reasons">
              {withoutData.map((chain) => (
                <li key={chain}>
                  <strong>{CHAINS[chain].name}:</strong> {meta?.chains[chain].offers.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState title="Geen aanbiedingen gevonden">
          <p>{search ? 'Probeer een ander zoekwoord of een andere winkel.' : filter === 'mine' ? 'Voor de winkels die nu meetellen zijn geen aanbiedingen bekend.' : 'Voor deze winkel zijn nu geen aanbiedingen bekend.'}</p>
        </EmptyState>
      ) : (
        <>
          <p className="muted small">
            {visible.length} {visible.length === 1 ? 'aanbieding' : 'aanbiedingen'}
          </p>
          <ul className="offers">
            {visible.slice(0, limit).map((offer) => (
              <OfferCard key={`${offer.chain}:${offer.id}`} offer={offer} today={today} onList={isOnList(offer)} />
            ))}
          </ul>
          {visible.length > limit && (
            <button type="button" className="button wide" onClick={() => setLimit((l) => l + PAGE)}>
              Toon meer ({visible.length - limit} resterend)
            </button>
          )}
        </>
      )}
    </section>
  );
}
