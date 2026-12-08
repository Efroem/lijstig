import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { findPlace, lookupPlace, nearestPlaceName, suggestPlaces, type PlaceSuggestion } from '../data/pdok';
import { CHAIN_IDS, CHAINS, type ChainId } from '../shared/chains';
import { storesWithin } from '../shared/geo';
import type { DatasetStatus } from '../shared/types';
import { MAX_RADIUS, MIN_RADIUS, useAppState, useDispatch, type Place } from '../state/appState';
import { useData } from '../state/data';
import { ChainBadge, ErrorBoundary, SourceLine } from '../ui/common';
import { formatDistance } from '../ui/format';
import { LocateIcon, PinIcon } from '../ui/icons';

const MapView = lazy(() => import('./MapView'));

function LocationPicker() {
  const { place } = useAppState();
  const dispatch = useDispatch();
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const listId = useId();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    const query = text.trim();
    if (query.length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    timer.current = window.setTimeout(() => {
      suggestPlaces(query, controller.signal)
        .then(setSuggestions)
        .catch(() => {});
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer.current);
    };
  }, [text]);

  const apply = (next: Place | null, fallback: string) => {
    setBusy(false);
    if (!next) {
      setMessage(fallback);
      return;
    }
    dispatch({ type: 'setPlace', place: next });
    setText('');
    setSuggestions([]);
    setOpen(false);
    setMessage(null);
  };

  const choose = (suggestion: PlaceSuggestion) => {
    setBusy(true);
    lookupPlace(suggestion.id)
      .then((result) => apply(result, 'Deze locatie kon niet worden opgehaald.'))
      .catch(() => apply(null, 'De locatiedienst (PDOK) is niet bereikbaar.'));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const query = text.trim();
    if (!query) return;
    setBusy(true);
    findPlace(query)
      .then((result) => apply(result, `Geen plaats of postcode gevonden voor “${query}”.`))
      .catch(() => apply(null, 'De locatiedienst (PDOK) is niet bereikbaar.'));
  };

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setMessage('Deze browser kan je locatie niet bepalen. Vul een postcode of plaats in.');
      return;
    }
    setBusy(true);
    setMessage(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude: lat, longitude: lon } = position.coords;
        const name = await nearestPlaceName(lat, lon);
        apply({ lat, lon, label: name ? `Mijn locatie (${name})` : 'Mijn locatie' }, '');
      },
      (error) => {
        setBusy(false);
        setMessage(error.code === error.PERMISSION_DENIED ? 'Locatie delen is geweigerd. Vul een postcode of plaats in.' : 'Je locatie kon niet worden bepaald. Vul een postcode of plaats in.');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  return (
    <div className="location">
      {place ? (
        <p className="location-current">
          <PinIcon size={18} /> <strong>{place.label}</strong>
          <button type="button" className="link-button" onClick={() => dispatch({ type: 'setPlace', place: null })}>
            Wis
          </button>
        </p>
      ) : (
        <p className="muted">Nog geen locatie. Alle aangevinkte supermarkten tellen nu mee, waar ze ook zitten.</p>
      )}
      <form className="location-form" onSubmit={submit}>
        <div className="location-input">
          <input
            type="text"
            role="combobox"
            aria-expanded={open && suggestions.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label="Postcode of plaats"
            placeholder="Postcode of plaats"
            autoComplete="off"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
          />
          {open && suggestions.length > 0 && (
            <ul className="suggest" id={listId} role="listbox">
              {suggestions.map((suggestion) => (
                <li key={suggestion.id} role="option" aria-selected={false} className="suggest-item" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(suggestion)}>
                  <span className="suggest-main">{suggestion.label}</span>
                  <span className="suggest-sub">{suggestion.type}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="submit" className="button" disabled={busy || !text.trim()}>
          Zoek
        </button>
        <button type="button" className="button primary" onClick={locate} disabled={busy}>
          <LocateIcon size={17} /> Mijn locatie
        </button>
      </form>
      {message && <p className="warn">{message}</p>}
    </div>
  );
}

function statusText(status: DatasetStatus, what: string): string {
  if (!status.available) return `geen ${what}`;
  const photos = status.images !== undefined && status.count > 0 ? `, ${Math.round((status.images / status.count) * 100)}% met foto` : '';
  return `${status.count.toLocaleString('nl-NL')} ${what}${photos}`;
}

function ChainRow({ chain }: { chain: ChainId }) {
  const { chainState, meta } = useData();
  const { radiusKm, place } = useAppState();
  const dispatch = useDispatch();
  const [open, setOpen] = useState(false);
  const state = chainState[chain];
  const info = meta?.chains[chain];

  let range: string;
  if (!state.hasData) range = 'geen prijsdata, telt niet mee';
  else if (state.storeCount === null) range = place ? 'filiaalgegevens ontbreken' : 'locatie niet ingesteld';
  else if (state.storeCount === 0) range = `geen filiaal binnen ${radiusKm} km, telt niet mee`;
  else range = `${state.storeCount} ${state.storeCount === 1 ? 'filiaal' : 'filialen'} binnen ${radiusKm} km${state.nearest ? `, dichtstbij ${formatDistance(state.nearest.distanceKm)}` : ''}`;

  const counts = state.selected && state.active;
  return (
    <li className={counts ? 'chain-row' : 'chain-row off'}>
      <label className="chain-toggle">
        <input type="checkbox" className="check" checked={state.selected} onChange={() => dispatch({ type: 'toggleChain', chain })} />
        <span className="chain-toggle-text">
          <ChainBadge chain={chain} />
          <span className="chain-range">{range}</span>
        </span>
      </label>
      <button type="button" className="link-button" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Verberg' : 'Data'}
      </button>
      {open && info && (
        <div className="chain-data">
          <p>
            <strong>Prijzen:</strong> {statusText(info.products, 'producten')}
            {info.products.source && (
              <>
                . <SourceLine source={info.products.source} lead="Bron:" />
              </>
            )}
            {info.products.note && <> {info.products.note}</>}
            {info.products.reason && <span className="warn-inline"> {info.products.reason}</span>}
          </p>
          <p>
            <strong>Aanbiedingen ({CHAINS[chain].offerName}):</strong> {statusText(info.offers, 'aanbiedingen')}
            {info.offers.source && (
              <>
                . <SourceLine source={info.offers.source} lead="Bron:" />
              </>
            )}
            {info.offers.reason && <span className="warn-inline"> {info.offers.reason}</span>}
          </p>
        </div>
      )}
    </li>
  );
}

export function StoresView() {
  const state = useAppState();
  const dispatch = useDispatch();
  const { stores, meta, inRange, activeChains } = useData();

  const { counted, others } = useMemo(() => {
    if (!stores || !state.place) return { counted: [], others: [] };
    const nearby = storesWithin(stores.stores, state.place, Math.max(state.radiusKm * 1.5, state.radiusKm + 2));
    const isCounted = (s: (typeof nearby)[number]) => s.distanceKm <= state.radiusKm && state.chains[s.chain];
    return { counted: nearby.filter(isCounted), others: nearby.filter((s) => !isCounted(s)) };
  }, [stores, state.place, state.radiusKm, state.chains]);

  const allOn = CHAIN_IDS.every((chain) => state.chains[chain]);

  return (
    <section className="view" aria-label="Winkels en locatie">
      <h2 className="view-title">Locatie</h2>
      <LocationPicker />

      <div className="radius">
        <label htmlFor="radius">
          Straal: <strong>{state.radiusKm} km</strong>
        </label>
        <input
          id="radius"
          type="range"
          min={MIN_RADIUS}
          max={MAX_RADIUS}
          step={1}
          value={state.radiusKm}
          onChange={(event) => dispatch({ type: 'setRadius', radiusKm: Number(event.target.value) })}
          disabled={!state.place}
        />
        <div className="radius-scale" aria-hidden="true">
          <span>{MIN_RADIUS} km</span>
          <span>{MAX_RADIUS} km</span>
        </div>
      </div>

      {state.place && stores && (
        <>
          <ErrorBoundary fallback={<div className="map map-loading">De kaart kon niet worden geladen. De lijst hieronder werkt wel.</div>}>
            <Suspense fallback={<div className="map map-loading">Kaart laden…</div>}>
              <MapView place={state.place} radiusKm={state.radiusKm} inRange={counted} others={others} />
            </Suspense>
          </ErrorBoundary>
          <p className="muted small">
            {inRange.length} {inRange.length === 1 ? 'filiaal' : 'filialen'} binnen {state.radiusKm} km, waarvan {counted.length} van aangevinkte supermarkten. Grijze stippen tellen niet mee.{' '}
            <SourceLine source={stores.source} lead="Filialen:" />
          </p>
        </>
      )}
      {state.place && !stores && meta && <p className="banner error">De filiaalgegevens ontbreken{meta.stores.reason ? ` (${meta.stores.reason})` : ''}. Daardoor tellen alle aangevinkte supermarkten mee.</p>}

      <div className="section-head">
        <h2 className="view-title">Supermarkten</h2>
        <button type="button" className="link-button" onClick={() => dispatch({ type: 'setAllChains', value: !allOn })}>
          {allOn ? 'Alles uit' : 'Alles aan'}
        </button>
      </div>
      <p className="muted small">
        {activeChains.length === 0 ? 'Er telt nu geen enkele supermarkt mee.' : `${activeChains.length} van ${CHAIN_IDS.length} tellen mee in de vergelijking.`}
      </p>
      <ul className="chain-list">
        {CHAIN_IDS.map((chain) => (
          <ChainRow key={chain} chain={chain} />
        ))}
      </ul>
      <label className="setting">
        <input type="checkbox" className="check" checked={state.useCards} onChange={(event) => dispatch({ type: 'setUseCards', value: event.target.checked })} />
        <span>
          Acties met app of klantenkaart meerekenen
          <span className="chain-range">Bijvoorbeeld de Lidl Plus-prijs. Zulke acties zijn in de lijst gemarkeerd.</span>
        </span>
      </label>
      <p className="muted small">
        Kleine formules met eigen prijzen (AH to go, SPAR express, SPAR city, SPAR university) en afhaalpunten tellen niet als filiaal.
      </p>
    </section>
  );
}
