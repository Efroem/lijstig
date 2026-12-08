import { CHAINS } from '../shared/chains';
import { formatEuro } from '../shared/units';
import { useDispatch, useAppState, type ResultView } from '../state/appState';
import { useAllocations } from '../state/useAllocations';
import { useData } from '../state/data';
import { EmptyState } from '../ui/common';
import { AddItem } from './AddItem';
import { ItemCard } from './ItemCard';

const EXAMPLES = ['halfvolle melk 1L', 'rookworst', 'pindakaas', 'bananen', 'spaghetti 500 g'];

const VIEW_NAME: Record<ResultView, string> = {
  split: 'goedkoopst per product',
  single: 'alles bij één winkel',
  max: 'beperkt aantal winkels',
};

/** Totaal onderaan de lijst, volgens de weergave die op het resultaatscherm gekozen is. */
function TotalBar({ onOpen }: { onOpen: () => void }) {
  const { view } = useAppState();
  const { current, saved } = useAllocations();
  if (!current || current.assignments.length === 0) return null;
  const count = current.chains.length;
  const stores = current.chains.map((chain) => CHAINS[chain].name).join(', ');
  return (
    <button type="button" className="total-bar" onClick={onOpen}>
      <span className="total-bar-text">
        <span className="total-bar-label">Totaal · {VIEW_NAME[view]}</span>
        <span className="total-bar-stores">
          {count === 1 ? '1 winkel' : `${count} winkels`}: {stores}
          {saved > 0.004 && <> · {formatEuro(saved)} goedkoper dan duurst</>}
        </span>
      </span>
      <strong className="total-bar-value">{formatEuro(current.payTotal)}</strong>
    </button>
  );
}

export function ListView({ openResult }: { openResult: () => void }) {
  const { items } = useAppState();
  const { rows, loadError } = useData();
  const dispatch = useDispatch();
  const checked = items.filter((item) => item.checked).length;

  return (
    <section className="view" aria-label="Boodschappenlijst">
      <AddItem />
      {loadError && <p className="banner error">{loadError}</p>}

      {items.length === 0 ? (
        <EmptyState title="Je lijst is nog leeg">
          <p>Typ een product. Algemeen mag (“rookworst”), specifiek ook (“halfvolle melk 1L”).</p>
          <div className="chips">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="chip" onClick={() => dispatch({ type: 'addItem', text: example })}>
                + {example}
              </button>
            ))}
          </div>
        </EmptyState>
      ) : (
        <>
          <ul className="items">
            {rows.map((row) => (
              <ItemCard key={row.item.id} row={row} />
            ))}
          </ul>
          <div className="list-foot">
            <span className="muted">
              {items.length} {items.length === 1 ? 'product' : 'producten'}
              {checked > 0 && `, ${checked} afgevinkt`}
            </span>
            <span className="list-foot-actions">
              {checked > 0 && (
                <button type="button" className="link-button" onClick={() => dispatch({ type: 'removeChecked' })}>
                  Afgevinkte verwijderen
                </button>
              )}
              <button
                type="button"
                className="link-button danger"
                onClick={() => {
                  if (window.confirm('De hele lijst leegmaken?')) dispatch({ type: 'clearList' });
                }}
              >
                Lijst leegmaken
              </button>
            </span>
          </div>
          <TotalBar onOpen={openResult} />
        </>
      )}
    </section>
  );
}
