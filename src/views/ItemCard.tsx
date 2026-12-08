import { useState, type FormEvent } from 'react';
import { CHAIN_IDS, CHAINS, type ChainId } from '../shared/chains';
import type { ItemOffer, PriceLine } from '../shared/compare';
import type { UnsureReason } from '../shared/matching';
import { describeMechanism } from '../shared/promo';
import type { Offer, Product } from '../shared/types';
import { formatEuro, formatQuantity, formatUnitPrice, type UnitPrice } from '../shared/units';
import { useDispatch } from '../state/appState';
import { useData, type Row } from '../state/data';
import { ChainBadge, SourceTag, Stepper, Thumb } from '../ui/common';
import { validityText } from '../ui/format';
import { AlertIcon, ChevronIcon, PencilIcon, TagIcon, TrashIcon } from '../ui/icons';
import { ProductPicker } from './ProductPicker';

const REASON_TEXT: Record<UnsureReason, string> = {
  partial: 'Niet alle zoekwoorden gevonden; dit kan een ander merk of product zijn.',
  weak: 'Onzekere match; controleer of dit het bedoelde product is.',
  size: 'Andere inhoud dan bij de andere winkels; vergeleken op eenheidsprijs.',
};

/** "AH Kruimige aardappelen · 1 kg" */
export function productLabel(product: Product): string {
  const size = product.sizeText || (product.quantity ? formatQuantity(product.quantity) : '');
  return size && !product.name.toLowerCase().includes(size.toLowerCase()) ? `${product.name} · ${size}` : product.name;
}

/** Prijs per kg, liter of stuk; bij onbekende inhoud een korte melding. */
export function UnitPriceText({ perUnit }: { perUnit: UnitPrice | null }) {
  return perUnit ? <span className="unit-price">{formatUnitPrice(perUnit)}</span> : <span className="unit-price muted">inhoud onbekend</span>;
}

function offerLabel(offer: Offer): string {
  return offer.label || describeMechanism(offer.mechanism);
}

export function OfferNote({ line, today }: { line: Pick<PriceLine, 'offer' | 'offerApplied' | 'offerMinQty'>; today: string }) {
  if (!line.offer) return null;
  const validity = validityText(line.offer, today);
  return (
    <span className={line.offerApplied ? 'deal' : 'deal deal-pending'}>
      <TagIcon size={14} />
      <span className="deal-label">{offerLabel(line.offer)}</span>
      {line.offerApplied ? validity && <> {validity}</> : <> geldt vanaf {line.offerMinQty} stuks</>}
      {line.offer.requiresCard && <> · met app of klantenkaart</>}
    </span>
  );
}

function LineRow({ line, cheapest, onPick, today }: { line: PriceLine; cheapest: boolean; onPick: () => void; today: string }) {
  const { product } = line;
  const classes = ['line', cheapest ? 'cheapest' : '', line.offer ? 'has-deal' : ''].filter(Boolean).join(' ');
  return (
    <li className={classes}>
      <div className="line-head">
        <ChainBadge chain={line.chain} />
        {cheapest && <span className="tag good">goedkoopst</span>}
        {line.offerApplied && <span className="tag deal-tag">aanbieding</span>}
        <span className="line-price">
          {line.offerApplied && line.total < line.regularTotal && <s>{formatEuro(line.regularTotal)}</s>}
          <strong>{formatEuro(line.total)}</strong>
        </span>
      </div>
      <div className="line-body">
        <Thumb src={product.image} size={40} />
        <span className="line-name">
          {product.url ? (
            <a href={product.url} target="_blank" rel="noreferrer">
              {productLabel(product)}
            </a>
          ) : (
            productLabel(product)
          )}
        </span>
        <UnitPriceText perUnit={line.perUnit} />
      </div>
      <OfferNote line={line} today={today} />
      {line.certainty === 'unsure' && line.reason && (
        <p className="warn">
          <AlertIcon size={15} /> {REASON_TEXT[line.reason]}
        </p>
      )}
      <div className="line-foot">
        <SourceTag source={product.source} prefix="Bron: " />
        <button type="button" className="link-button" onClick={onPick}>
          {line.certainty === 'pinned' ? 'Zelf gekozen · wijzig' : 'Ander product kiezen'}
        </button>
      </div>
    </li>
  );
}

/** Aanbiedingen op andere passende producten dan het gekozen product. */
function OtherOffers({ offers, onChoose, today }: { offers: ItemOffer[]; onChoose: (offer: ItemOffer) => void; today: string }) {
  if (offers.length === 0) return null;
  return (
    <div className="other-offers">
      <h4>
        <TagIcon size={16} /> Ook in de aanbieding
      </h4>
      <ul>
        {offers.map((offer) => (
          <li key={`${offer.chain}:${offer.product.id}`} className="other-offer">
            <div className="line-head">
              <ChainBadge chain={offer.chain} />
              <span className="line-price">
                {offer.priced.offerApplied && offer.priced.total < offer.priced.regularTotal && <s>{formatEuro(offer.priced.regularTotal)}</s>}
                <strong>{formatEuro(offer.priced.total)}</strong>
              </span>
            </div>
            <div className="line-body">
              <Thumb src={offer.product.image} size={40} />
              <span className="line-name">{productLabel(offer.product)}</span>
              <UnitPriceText perUnit={offer.priced.perUnit} />
            </div>
            <OfferNote line={offer.priced} today={today} />
            <div className="line-foot">
              <SourceTag source={offer.priced.offer?.source ?? offer.product.source} prefix="Bron: " />
              <button type="button" className="link-button" onClick={() => onChoose(offer)}>
                Kies deze
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ItemCard({ row }: { row: Row }) {
  const { item, comparison, offers } = row;
  const { activeChains, pending, today } = useData();
  const dispatch = useDispatch();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [picker, setPicker] = useState<ChainId | null>(null);

  const lines = comparison ? Object.values(comparison.lines).sort((a, b) => a.comparable - b.comparable) : [];
  const best = lines[0];
  const unsure = lines.filter((line) => line.certainty === 'unsure').length;
  const dealChains = CHAIN_IDS.filter((chain) => offers.some((offer) => offer.chain === chain));
  const otherOffers = offers.filter((offer) => !offer.chosen);

  const saveEdit = (event: FormEvent) => {
    event.preventDefault();
    dispatch({ type: 'editItem', id: item.id, text: draft });
    setEditing(false);
  };

  let summary;
  if (!comparison || (lines.length === 0 && pending.length > 0)) summary = <span className="muted">Prijzen laden…</span>;
  else if (activeChains.length === 0) summary = <span className="muted">Geen winkels actief</span>;
  else if (!best) summary = <span className="warn-inline">Bij geen van de winkels gevonden</span>;
  else {
    summary = (
      <>
        <span className="summary-price">
          <ChainBadge chain={best.chain} short /> <strong>{formatEuro(best.total)}</strong>
          {best.perUnit && <span className="muted"> · {formatUnitPrice(best.perUnit)}</span>}
          {unsure > 0 && (
            <span className="tag warn-tag" title="Bij een of meer winkels is de match onzeker">
              controleer
            </span>
          )}
        </span>
        <span className="summary-product">{productLabel(best.product)}</span>
        {dealChains.length > 0 && (
          <span className="summary-deal">
            <TagIcon size={14} /> Aanbieding bij {dealChains.map((chain) => CHAINS[chain].name).join(', ')}
          </span>
        )}
      </>
    );
  }

  return (
    <li className={item.checked ? 'item checked' : 'item'}>
      <div className="item-top">
        <input
          type="checkbox"
          className="check"
          checked={item.checked}
          onChange={() => dispatch({ type: 'toggleChecked', id: item.id })}
          aria-label={`${item.text} afvinken`}
        />
        {!editing && <Thumb src={best?.product.image} size={48} />}
        {editing ? (
          <form className="item-edit" onSubmit={saveEdit}>
            <input type="text" value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Product wijzigen" autoFocus />
            <button type="submit" className="button primary small">
              Opslaan
            </button>
            <button type="button" className="button ghost small" onClick={() => setEditing(false)}>
              Annuleer
            </button>
          </form>
        ) : (
          <button type="button" className="item-main" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <span className="item-text">
              {item.text}
              <span className={open ? 'chevron open' : 'chevron'} aria-hidden="true">
                <ChevronIcon size={18} />
              </span>
            </span>
            <span className="item-summary">{summary}</span>
          </button>
        )}
        {!editing && <Stepper value={item.count} onChange={(count) => dispatch({ type: 'setCount', id: item.id, count })} label={`Aantal ${item.text}`} />}
      </div>

      {open && !editing && (
        <div className="item-detail">
          {comparison?.basis === 'eenheidsprijs' && (
            <p className="note">
              De verpakkingen verschillen. Er is vergeleken op eenheidsprijs
              {comparison.reference ? `, omgerekend naar ${formatQuantity(comparison.reference)}` : ''}.
            </p>
          )}
          <ul className="lines">
            {lines.map((line) => (
              <LineRow key={line.chain} line={line} cheapest={line.chain === comparison?.cheapest && lines.length > 1} onPick={() => setPicker(line.chain)} today={today} />
            ))}
            {comparison?.missing.map((chain) => (
              <li key={chain} className="line missing">
                <div className="line-head">
                  <ChainBadge chain={chain} />
                  <span className="muted">niet gevonden</span>
                </div>
                <div className="line-foot">
                  <span className="source">Geen passend product in het assortiment van {CHAINS[chain].name}.</span>
                  <button type="button" className="link-button" onClick={() => setPicker(chain)}>
                    Zelf zoeken
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <OtherOffers offers={otherOffers} today={today} onChoose={(offer) => dispatch({ type: 'setPick', id: item.id, chain: offer.chain, productId: offer.product.id })} />
          <div className="item-actions">
            <button
              type="button"
              className="button ghost small"
              onClick={() => {
                setDraft(item.text);
                setEditing(true);
              }}
            >
              <PencilIcon size={16} /> Wijzig
            </button>
            <button type="button" className="button ghost small danger" onClick={() => dispatch({ type: 'removeItem', id: item.id })}>
              <TrashIcon size={16} /> Verwijder
            </button>
          </div>
        </div>
      )}

      {picker && <ProductPicker item={item} chain={picker} currentId={comparison?.lines[picker]?.product.id ?? null} onClose={() => setPicker(null)} />}
    </li>
  );
}
