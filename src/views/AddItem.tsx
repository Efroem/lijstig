import { useDeferredValue, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ChainId } from '../shared/chains';
import { suggest, type Catalog, type Suggestion } from '../shared/matching';
import { formatEuro } from '../shared/units';
import { useDispatch } from '../state/appState';
import { useData } from '../state/data';
import { ChainDot, Thumb } from '../ui/common';
import { PlusIcon } from '../ui/icons';

/** "2x melk" of "2 x melk" → aantal 2. */
function splitCount(input: string): { text: string; count: number } {
  const match = input.trim().match(/^(\d{1,2})\s*x\s+(.+)$/i);
  if (match) return { text: match[2], count: Number(match[1]) };
  return { text: input.trim(), count: 1 };
}

export function AddItem() {
  const { catalogs, activeChains, pending } = useData();
  const dispatch = useDispatch();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const deferred = useDeferredValue(text);

  const activeCatalogs = useMemo(() => {
    const result: Partial<Record<ChainId, Catalog>> = {};
    for (const chain of activeChains) if (catalogs[chain]) result[chain] = catalogs[chain];
    return result;
  }, [catalogs, activeChains]);

  const query = splitCount(deferred);
  const suggestions = useMemo<Suggestion[]>(
    () => (query.text.length >= 2 ? suggest(query.text, activeCatalogs, 8) : []),
    [query.text, activeCatalogs],
  );

  const typed = splitCount(text);
  const showList = open && typed.text.length >= 2;

  const reset = () => {
    setText('');
    setHighlight(-1);
    inputRef.current?.focus();
  };

  const addTyped = () => {
    if (!typed.text) return;
    dispatch({ type: 'addItem', text: typed.text, count: typed.count });
    reset();
  };

  const addSuggestion = (suggestion: Suggestion) => {
    dispatch({ type: 'addItem', text: suggestion.text, count: typed.count, picks: suggestion.picks });
    reset();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(suggestions.length - 1, h + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((h) => Math.max(-1, h - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (highlight >= 0 && suggestions[highlight]) addSuggestion(suggestions[highlight]);
      else addTyped();
    } else if (event.key === 'Escape') {
      setOpen(false);
      setHighlight(-1);
    }
  };

  return (
    <div className="add">
      <div className="add-row">
        <input
          ref={inputRef}
          className="add-input"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="Product toevoegen"
          placeholder="Voeg toe, bijv. halfvolle melk 1L"
          autoComplete="off"
          enterKeyHint="done"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setHighlight(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="button primary add-button" onClick={addTyped} disabled={!typed.text} aria-label="Toevoegen">
          <PlusIcon />
        </button>
      </div>
      {showList && (
        <ul className="suggest" id={listId} role="listbox">
          <li
            role="option"
            aria-selected={highlight === -1}
            className={highlight === -1 ? 'suggest-item generic active' : 'suggest-item generic'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={addTyped}
          >
            <span className="suggest-main">
              <strong>“{typed.text}”</strong> toevoegen
            </span>
            <span className="suggest-sub">goedkoopste passende product per winkel</span>
          </li>
          {suggestions.map((suggestion, index) => (
            <li
              key={`${suggestion.text}-${suggestion.chains.join()}`}
              role="option"
              aria-selected={highlight === index}
              className={highlight === index ? 'suggest-item active' : 'suggest-item'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => addSuggestion(suggestion)}
            >
              <Thumb src={suggestion.image} size={40} />
              <span className="suggest-main">
                {suggestion.name}
                {suggestion.sizeText && <span className="muted"> · {suggestion.sizeText}</span>}
              </span>
              <span className="suggest-sub">
                <span className="dots">
                  {suggestion.chains.map((chain) => (
                    <ChainDot key={chain} chain={chain} />
                  ))}
                </span>
                {suggestion.chains.length === 1 ? 'bij 1 winkel' : `bij ${suggestion.chains.length} winkels`} · vanaf {formatEuro(suggestion.lowestPrice)}
              </span>
            </li>
          ))}
          {suggestions.length === 0 && pending.length > 0 && <li className="suggest-note">Assortiment wordt geladen…</li>}
        </ul>
      )}
    </div>
  );
}
