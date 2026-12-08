import { useMemo, useState } from 'react';
import { CHAINS, type ChainId } from '../shared/chains';
import { findCandidates, prepareQuery } from '../shared/matching';
import { formatEuro, formatUnitPrice, unitPrice } from '../shared/units';
import { useDispatch, type ListItem } from '../state/appState';
import { useData } from '../state/data';
import { Sheet, SourceTag, Thumb } from '../ui/common';
import { CheckIcon, SearchIcon } from '../ui/icons';

/** Laat de gebruiker zelf kiezen welk product bij een keten bedoeld is. */
export function ProductPicker({ item, chain, currentId, onClose }: { item: ListItem; chain: ChainId; currentId: string | null; onClose: () => void }) {
  const { catalogs } = useData();
  const dispatch = useDispatch();
  const [search, setSearch] = useState(item.text);
  const catalog = catalogs[chain];

  const results = useMemo(() => {
    if (!catalog || search.trim().length < 2) return [];
    return findCandidates(prepareQuery(search, { prefixLast: true }), catalog.products, 40).candidates;
  }, [catalog, search]);

  const choose = (productId: string | null) => {
    dispatch({ type: 'setPick', id: item.id, chain, productId });
    onClose();
  };

  return (
    <Sheet title={`Kies product bij ${CHAINS[chain].name}`} onClose={onClose}>
      <label className="search-field">
        <SearchIcon size={18} />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Zoek in het assortiment" aria-label="Zoek in het assortiment" autoFocus />
      </label>
      {item.picks[chain] && (
        <button type="button" className="button ghost wide" onClick={() => choose(null)}>
          Automatisch laten kiezen
        </button>
      )}
      <ul className="pick-list">
        {results.map(({ product }) => {
          const unit = unitPrice(product.price, product.quantity);
          const selected = product.id === currentId;
          return (
            <li key={product.id}>
              <button type="button" className={selected ? 'pick selected' : 'pick'} onClick={() => choose(product.id)}>
                <Thumb src={product.image} size={44} />
                <span className="pick-text">
                  <span className="pick-name">{product.name}</span>
                  <span className="pick-meta">
                    {product.sizeText && <>{product.sizeText} · </>}
                    {unit && <>{formatUnitPrice(unit)} · </>}
                    <SourceTag source={product.source} />
                  </span>
                </span>
                <span className="pick-price">{formatEuro(product.price)}</span>
                {selected && <CheckIcon size={18} />}
              </button>
            </li>
          );
        })}
      </ul>
      {results.length === 0 && <p className="muted center">{search.trim().length < 2 ? 'Typ minstens twee letters.' : 'Niets gevonden bij deze winkel.'}</p>}
    </Sheet>
  );
}
