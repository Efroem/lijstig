import { useDispatch, useAppState } from '../state/appState';
import { useData } from '../state/data';
import { EmptyState } from '../ui/common';
import { AddItem } from './AddItem';
import { ItemCard } from './ItemCard';

const EXAMPLES = ['halfvolle melk 1L', 'rookworst', 'pindakaas', 'bananen', 'spaghetti 500 g'];

export function ListView() {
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
        </>
      )}
    </section>
  );
}
