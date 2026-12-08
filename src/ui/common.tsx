import { Component, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CHAINS, type ChainId } from '../shared/chains';
import type { SourceRef } from '../shared/types';
import { ageInDays, formatDayTime, shortSourceLabel, sourceCaption, sourceTime } from './format';
import { BasketIcon, CloseIcon, MinusIcon, PlusIcon } from './icons';

export function ChainBadge({ chain, short = false }: { chain: ChainId; short?: boolean }) {
  const info = CHAINS[chain];
  return (
    <span className="chain" style={{ '--chain': info.color } as CSSProperties}>
      <i className="chain-dot" />
      {short ? info.short : info.name}
    </span>
  );
}

export function ChainDot({ chain }: { chain: ChainId }) {
  return <i className="chain-dot" style={{ '--chain': CHAINS[chain].color } as CSSProperties} title={CHAINS[chain].name} />;
}

export function Stepper({ value, min = 1, max = 99, onChange, label }: { value: number; min?: number; max?: number; onChange: (value: number) => void; label: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label="Eén minder">
        <MinusIcon size={16} />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label="Eén meer">
        <PlusIcon size={16} />
      </button>
    </div>
  );
}

/** Bron en datum bij een prijs. Wordt oranje als de prijs ouder is dan drie dagen. */
export function SourceTag({ source, prefix }: { source: SourceRef; prefix?: string }) {
  const old = ageInDays(source) > 3;
  const time = sourceTime(source);
  return (
    <span className={old ? 'source source-old' : 'source'} title={`Bron: ${source.label}${time ? `, bijgewerkt ${formatDayTime(time)}` : ''}`}>
      {prefix}
      {sourceCaption(source)}
      {old ? ' (verouderd)' : ''}
    </span>
  );
}

export function SourceLine({ source, lead }: { source: SourceRef; lead: string }) {
  const time = sourceTime(source);
  return (
    <span className="source">
      {lead}{' '}
      {source.url ? (
        <a href={source.url} target="_blank" rel="noreferrer">
          {shortSourceLabel(source)}
        </a>
      ) : (
        shortSourceLabel(source)
      )}
      {time ? `, bijgewerkt ${formatDayTime(time)}` : ''}
    </span>
  );
}

/** Venster dat op mobiel van onderen inschuift en op desktop in het midden staat. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Sluiten">
            <CloseIcon />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/**
 * Productfoto. Wordt rechtstreeks van de server van de supermarkt geladen (niet gekopieerd);
 * zonder foto of als laden mislukt, staat er een neutraal vlak.
 */
export function Thumb({ src, size = 44 }: { src: string | null | undefined; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const style = { width: size, height: size } as CSSProperties;
  if (!src || failed === src) {
    return (
      <span className="thumb thumb-empty" style={style} aria-hidden="true">
        <BasketIcon size={Math.round(size * 0.45)} />
      </span>
    );
  }
  return (
    <img
      className="thumb"
      style={style}
      src={src}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  );
}

/** Vangt een fout in een deel van de app op, zodat de rest blijft werken. */
export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
