import { useMemo } from 'react';
import { allocateMaxStores, allocateSingle, allocateSplit, savings, worstCaseTotal, type Allocation } from '../shared/allocation';
import { CHAIN_IDS, CHAINS, type ChainId } from '../shared/chains';
import type { PriceLine } from '../shared/compare';
import { formatEuro, formatQuantity, formatUnitPrice } from '../shared/units';
import { useAppState, useDispatch, type ListItem, type ResultView as ViewMode } from '../state/appState';
import { useData } from '../state/data';
import { ChainBadge, EmptyState, SourceTag, Stepper } from '../ui/common';
import { formatDistance } from '../ui/format';
import { AlertIcon } from '../ui/icons';
import { OfferNote } from './ItemCard';

const VIEW_LABEL: Record<ViewMode, string> = {
  split: 'Per product',
  single: 'Eén winkel',
  max: 'Max. aantal',
};

const VIEW_HINT: Record<ViewMode, string> = {
  split: 'Elk product bij de winkel waar het het goedkoopst is.',
  single: 'Alles in één keer bij dezelfde winkel.',
  max: 'De voordeligste verdeling over een beperkt aantal winkels.',
};

function storeCountText(count: number): string {
  return count === 1 ? '1 winkel' : `${count} winkels`;
}

function GroupLine({ item, line, today }: { item: ListItem; line: PriceLine; today: string }) {
  const dispatch = useDispatch();
  const { product } = line;
  return (
    <li className={item.checked ? 'buy checked' : 'buy'}>
      <input type="checkbox" className="check" checked={item.checked} onChange={() => dispatch({ type: 'toggleChecked', id: item.id })} aria-label={`${product.name} afvinken`} />
      <div className="buy-text">
        <span className="buy-name">
          {line.count > 1 && <strong>{line.count}× </strong>}
          {product.name}
          {(product.sizeText || product.quantity) && <span className="muted"> · {product.sizeText || formatQuantity(product.quantity!)}</span>}
        </span>
        <OfferNote line={line} today={today} />
        {line.certainty === 'unsure' && (
          <span className="warn">
            <AlertIcon size={15} /> Onzekere match voor “{item.text}”; controleer in de lijst.
          </span>
        )}
        <span className="buy-meta">
          {line.perUnit && <>{formatUnitPrice(line.perUnit)} · </>}
          <SourceTag source={product.source} prefix="Bron: " />
        </span>
      </div>
      <span className="buy-price">
        {line.offerApplied && line.total < line.regularTotal && <s>{formatEuro(line.regularTotal)}</s>}
        <strong>{formatEuro(line.total)}</strong>
      </span>
    </li>
  );
}

export function ResultView({ openStores }: { openStores: () => void }) {
  const state = useAppState();
  const dispatch = useDispatch();
  const { rows, allocationItems, activeChains, catalogs, chainState, pending, today } = useData();

  const chains = useMemo(() => activeChains.filter((chain) => catalogs[chain]), [activeChains, catalogs]);
  const split = useMemo(() => allocateSplit(allocationItems, chains), [allocationItems, chains]);
  const singles = useMemo(() => allocateSingle(allocationItems, chains), [allocationItems, chains]);
  const limited = useMemo(() => allocateMaxStores(allocationItems, chains, state.maxStores), [allocationItems, chains, state.maxStores]);

  if (state.items.length === 0) {
    return (
      <section className="view" aria-label="Slim resultaat">
        <EmptyState title="Nog niets te verdelen">
          <p>Zet eerst producten op je lijst. Daarna zie je hier wat je waar het voordeligst koopt.</p>
        </EmptyState>
      </section>
    );
  }
  if (activeChains.length === 0) {
    return (
      <section className="view" aria-label="Slim resultaat">
        <EmptyState title="Geen winkels om te vergelijken">
          <p>Er staat geen supermarkt aan met een filiaal binnen je straal.</p>
          <button type="button" className="button primary" onClick={openStores}>
            Winkels en locatie instellen
          </button>
        </EmptyState>
      </section>
    );
  }
  if (chains.length === 0) {
    return (
      <section className="view" aria-label="Slim resultaat">
        <p className="muted center">Prijzen laden…</p>
      </section>
    );
  }

  const single = singles.find((a) => a.chains[0] === state.singleChain) ?? singles[0];
  const byView: Record<ViewMode, Allocation> = { split, single, max: limited };
  const current = byView[state.view];
  const rowById = new Map(rows.map((row) => [row.item.id, row]));
  const worst = worstCaseTotal(allocationItems, chains, current);
  const saved = savings(allocationItems, chains, current);
  const sizeAdjusted = Math.abs(current.payTotal - current.comparableTotal) > 0.004;
  const usedChains = CHAIN_IDS.filter((chain) => current.chains.includes(chain));
  const nowhere = current.missing.filter((id) => !chains.some((chain) => rowById.get(id)?.comparison?.lines[chain]));
  const elsewhere = current.missing.filter((id) => !nowhere.includes(id));

  return (
    <section className="view" aria-label="Slim resultaat">
      <div className="segmented" role="tablist" aria-label="Weergave">
        {(Object.keys(VIEW_LABEL) as ViewMode[]).map((view) => (
          <button key={view} type="button" role="tab" aria-selected={state.view === view} className={state.view === view ? 'segment active' : 'segment'} onClick={() => dispatch({ type: 'setView', view })}>
            <span>{view === 'max' ? `Max. ${storeCountText(state.maxStores)}` : VIEW_LABEL[view]}</span>
            <strong>{formatEuro(byView[view].comparableTotal)}</strong>
          </button>
        ))}
      </div>
      <p className="view-hint">{VIEW_HINT[state.view]}</p>

      {state.view === 'max' && (
        <div className="max-row">
          <span>Hoeveel winkels wil je hooguit langs?</span>
          <Stepper value={state.maxStores} min={1} max={Math.max(1, chains.length)} onChange={(maxStores) => dispatch({ type: 'setMaxStores', maxStores })} label="Maximaal aantal winkels" />
        </div>
      )}

      {state.view === 'single' && (
        <ul className="store-rank" aria-label="Winkels vergelijken">
          {singles.map((allocation, index) => {
            const chain = allocation.chains[0];
            const extra = allocation.comparableTotal - singles[0].comparableTotal;
            const sameCoverage = allocation.missing.length === singles[0].missing.length;
            return (
              <li key={chain}>
                <button type="button" className={chain === single.chains[0] ? 'rank active' : 'rank'} onClick={() => dispatch({ type: 'setSingleChain', chain: index === 0 ? null : chain })} aria-pressed={chain === single.chains[0]}>
                  <ChainBadge chain={chain} />
                  <span className="rank-note">
                    {allocation.missing.length > 0 ? `${allocation.missing.length} van ${state.items.length} niet te koop` : 'alles te koop'}
                    {index > 0 && sameCoverage && extra > 0.004 && ` · ${formatEuro(extra)} duurder`}
                  </span>
                  <strong>{formatEuro(allocation.comparableTotal)}</strong>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="total-card">
        <div className="total-main">
          <span className="total-label">Totaal aan de kassa</span>
          <span className="total-value">{formatEuro(current.payTotal)}</span>
          <span className="total-stores">
            {storeCountText(usedChains.length)}: {usedChains.map((chain) => CHAINS[chain].name).join(', ') || '—'}
          </span>
        </div>
        {saved > 0.004 ? (
          <p className="saving">
            <strong>{formatEuro(saved)} goedkoper</strong> dan overal de duurste keuze ({formatEuro(worst)}).
          </p>
        ) : (
          <p className="muted small">Geen verschil met de duurste keuze: er valt bij deze winkels niets te kiezen.</p>
        )}
        {sizeAdjusted && (
          <p className="note">
            Niet alle winkels verkopen dezelfde verpakking. Daarom is vergeleken op gelijke inhoud: dan kost deze lijst {formatEuro(current.comparableTotal)}. De besparing en de bedragen bij de weergaven zijn ook zo berekend.
          </p>
        )}
        {pending.length > 0 && <p className="muted small">Nog aan het laden: {pending.map((chain) => CHAINS[chain].name).join(', ')}.</p>}
      </div>

      {usedChains.map((chain) => {
        const assignments = current.assignments.filter((a) => a.chain === chain);
        const subtotal = assignments.reduce((sum, a) => sum + a.total, 0);
        const nearest = chainState[chain].nearest;
        return (
          <article key={chain} className="group">
            <header className="group-head">
              <div>
                <h3>
                  <ChainBadge chain={chain} />
                </h3>
                <span className="muted small">
                  {assignments.length} {assignments.length === 1 ? 'product' : 'producten'}
                  {nearest && ` · dichtstbij: ${nearest.address || nearest.name} (${formatDistance(nearest.distanceKm)})`}
                </span>
              </div>
              <strong className="group-total">{formatEuro(subtotal)}</strong>
            </header>
            <ul className="buys">
              {assignments.map((assignment) => {
                const row = rowById.get(assignment.itemId);
                const line = row?.comparison?.lines[chain as ChainId];
                return row && line ? <GroupLine key={assignment.itemId} item={row.item} line={line} today={today} /> : null;
              })}
            </ul>
          </article>
        );
      })}

      {elsewhere.length > 0 && (
        <div className="banner warn-banner">
          <strong>Niet te koop bij {usedChains.length === 1 ? 'deze winkel' : 'deze winkels'}:</strong>{' '}
          {elsewhere.map((id) => rowById.get(id)?.item.text).join(', ')}. Elders wel gevonden.
        </div>
      )}
      {nowhere.length > 0 && (
        <div className="banner warn-banner">
          <strong>Nergens gevonden:</strong> {nowhere.map((id) => rowById.get(id)?.item.text).join(', ')}. Deze producten tellen niet mee in het totaal.
        </div>
      )}
    </section>
  );
}
