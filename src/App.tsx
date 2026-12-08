import { useEffect, useState, type ReactNode } from 'react';
import { AppStateProvider, useAppState } from './state/appState';
import { DataProvider, useData } from './state/data';
import { ErrorBoundary } from './ui/common';
import { formatDayTime } from './ui/format';
import { BasketIcon, ListIcon, PinIcon, TagIcon } from './ui/icons';
import { ListView } from './views/ListView';
import { OffersView } from './views/OffersView';
import { ResultView } from './views/ResultView';
import { StoresView } from './views/StoresView';

type Tab = 'lijst' | 'resultaat' | 'aanbiedingen' | 'winkels';

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'lijst', label: 'Lijst', icon: <ListIcon /> },
  { id: 'resultaat', label: 'Resultaat', icon: <BasketIcon /> },
  { id: 'aanbiedingen', label: 'Aanbiedingen', icon: <TagIcon /> },
  { id: 'winkels', label: 'Winkels', icon: <PinIcon /> },
];

const WIDE_QUERY = '(min-width: 960px)';

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(WIDE_QUERY);
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}

function Shell() {
  const [tab, setTabState] = useState<Tab>('lijst');
  // Een ander scherm begint bovenaan, niet halverwege de vorige scrollpositie.
  const setTab = (next: Tab) => {
    setTabState(next);
    window.scrollTo({ top: 0 });
  };
  const wide = useWide();
  const state = useAppState();
  const { activeChains, meta } = useData();

  // Op een breed scherm staat de lijst altijd links; rechts staat dan een van de andere schermen.
  const side = tab === 'lijst' ? 'resultaat' : tab;
  const openStores = () => setTab('winkels');
  const panel = (id: Tab) => {
    if (id === 'lijst') return <ListView openResult={() => setTab('resultaat')} />;
    if (id === 'resultaat') return <ResultView openStores={openStores} />;
    if (id === 'aanbiedingen') return <OffersView />;
    return <StoresView />;
  };

  return (
    <div className="app">
      <header className="header">
        <div className="header-inner">
          <span className="brand">
            <span className="brand-mark" aria-hidden="true">
              <ListIcon size={18} />
            </span>
            Lijstig
          </span>
          <button type="button" className="place-chip" onClick={openStores} title="Locatie en winkels instellen">
            <PinIcon size={16} />
            <span className="place-chip-text">{state.place ? `${state.place.label} · ${state.radiusKm} km` : 'Kies locatie'}</span>
            <span className="place-chip-count">
              {activeChains.length} {activeChains.length === 1 ? 'winkel' : 'winkels'}
            </span>
          </button>
        </div>
      </header>

      {wide ? (
        <main className="main wide">
          <div className="pane pane-list">{panel('lijst')}</div>
          <div className="pane pane-side">
            <nav className="tabs" aria-label="Schermen">
              {TABS.filter((t) => t.id !== 'lijst').map((t) => (
                <button key={t.id} type="button" className={side === t.id ? 'tab active' : 'tab'} onClick={() => setTab(t.id)} aria-current={side === t.id ? 'page' : undefined}>
                  {t.icon} {t.label}
                </button>
              ))}
            </nav>
            {panel(side)}
          </div>
        </main>
      ) : (
        <main className="main">
          <div className="pane">{panel(tab)}</div>
        </main>
      )}

      <footer className="footer">
        {meta ? <>Prijsdata bijgewerkt op {formatDayTime(meta.generatedAt)}. Prijzen in de winkel kunnen afwijken; bij elke prijs staat de bron.</> : 'Prijsdata laden…'}
      </footer>

      {!wide && (
        <nav className="bottom-nav" aria-label="Schermen">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? 'nav-item active' : 'nav-item'} onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
              {t.icon}
              <span>{t.label}</span>
              {t.id === 'lijst' && state.items.length > 0 && <span className="nav-badge">{state.items.length}</span>}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

export function App() {
  return (
    <AppStateProvider>
      <DataProvider>
        <ErrorBoundary
          fallback={
            <div className="crash">
              <h1>Er ging iets mis</h1>
              <p>Je lijst is bewaard. Herlaad de pagina om verder te gaan.</p>
              <button type="button" className="button primary" onClick={() => window.location.reload()}>
                Herladen
              </button>
            </div>
          }
        >
          <Shell />
        </ErrorBoundary>
      </DataProvider>
    </AppStateProvider>
  );
}
