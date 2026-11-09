import { useState, type FormEvent } from 'react';
import { CHAINS, type ChainId } from '../shared/chains';
import type { PriceLine } from '../shared/compare';
import type { UnsureReason } from '../shared/matching';
import { describeMechanism } from '../shared/promo';
import { formatEuro, formatQuantity, formatUnitPrice } from '../shared/units';
import { useDispatch } from '../state/appState';
import { useData, type Row } from '../state/data';
import { ChainBadge, SourceTag, Stepper } from '../ui/common';
import { validityText } from '../ui/format';
import { AlertIcon, ChevronIcon, PencilIcon, TrashIcon } from '../ui/icons';
import { ProductPicker } from './ProductPicker';

const REASON_TEXT: Record<UnsureReason, string> = {
  partial: 'Niet alle zoekwoorden gevonden; dit kan een ander merk of product zijn.',
  weak: 'Onzekere match; controleer of dit het bedoelde product is.',
  size: 'Andere inhoud dan bij de andere winkels; vergeleken op eenheidsprijs.',
};

export function OfferNote({ line, today }: { line: PriceLine; today: string }) {
  if (!line.offer) return null;
  const label = line.offer.label || describeMechanism(line.offer.mechanism);
  const validity = validityText(line.offer, today);
  return (
    <span className={line.offerApplied ? 'deal' : 'deal deal-pending'}>
      <span className="deal-label">{label}</span>
      {line.offerApplied ? validity && <> {validity}</> : <> geldt vanaf {line.offerMinQty} stuks</>}
      {line.offer.requiresCard && <> · met app of klantenkaart</>}
    </span>
  );
}

function LineRow({ line, cheapest, onPick, today }: { line: PriceLine; cheapest: boolean; onPick: () => void; today: string }) {
  const { product } = line;
  return (
    <li className={cheapest ? 'line cheapest' : 'line'}>
      <div className="line-head">
        <ChainBadge chain={line.chain} />
        {cheapest && <span className="tag good">goedkoopst</span>}
        <span className="line-price">
          {line.offerApplied && line.total < line.regularTotal && <s>{formatEuro(line.regularTotal)}</s>}
          <strong>{formatEuro(line.total)}</strong>
        </span>
      </div>
      <div className="line-body">
        <span className="line-name">
          {product.url ? (
            <a href={product.url} target="_blank" rel="noreferrer">
              {product.name}
            </a>
          ) : (
            product.name
          )}
          {(product.sizeText || product.quantity) && <span className="muted"> · {product.sizeText || formatQuantity(product.quantity!)}</span>}
        </span>
        <span className="line-unit">{line.perUnit ? formatUnitPrice(line.perUnit) : 'inhoud onbekend'}</span>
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

export function ItemCard({ row }: { row: Row }) {
  const { item, comparison } = row;
  const { activeChains, pending, today } = useData();
  const dispatch = useDispatch();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [picker, setPicker] = useState<ChainId | null>(null);

  const lines = comparison ? Object.values(comparison.lines).sort((a, b) => a.comparable - b.comparable) : [];
  const best = lines[0];
  const unsure = lines.filter((line) => line.certainty === 'unsure').length;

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
        <ChainBadge chain={best.chain} short /> <strong>{formatEuro(best.total)}</strong>
        {best.offerApplied && <span className="tag deal-tag">actie</span>}
        {lines.length > 1 && (
          <span className="muted">
            {' '}
            · {lines.length} winkels, tot {formatEuro(lines[lines.length - 1].comparable)}
          </span>
        )}
        {unsure > 0 && (
          <span className="tag warn-tag" title="Bij een of meer winkels is de match onzeker">
            controleer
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
            <span className="item-text">{item.text}</span>
            <span className="item-summary">{summary}</span>
          </button>
        )}
        {!editing && <Stepper value={item.count} onChange={(count) => dispatch({ type: 'setCount', id: item.id, count })} label={`Aantal ${item.text}`} />}
        {!editing && (
          <button type="button" className={open ? 'icon-button chevron open' : 'icon-button chevron'} onClick={() => setOpen((o) => !o)} aria-label={open ? 'Inklappen' : 'Prijzen per winkel tonen'}>
            <ChevronIcon />
          </button>
        )}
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
