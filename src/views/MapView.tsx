import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { CHAINS } from '../shared/chains';
import type { StoreInRange } from '../shared/geo';
import type { Place } from '../state/appState';
import { formatDistance } from '../ui/format';

interface Props {
  place: Place;
  radiusKm: number;
  /** Filialen binnen de straal van ketens die aanstaan. */
  inRange: StoreInRange[];
  /** Overige filialen in de buurt: buiten de straal of van uitgevinkte ketens. */
  others: StoreInRange[];
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** Kaart met de zoekcirkel en de filialen (OpenStreetMap via Leaflet). */
export default function MapView({ place, radiusKm, inRange, others }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bijdragers',
    }).addTo(instance);
    map.current = instance;
    layer.current = L.layerGroup().addTo(instance);
    return () => {
      instance.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    const group = layer.current;
    if (!instance || !group) return;
    group.clearLayers();

    const center = L.latLng(place.lat, place.lon);
    // Eerst het beeld zetten: Leaflet tekent lagen pas als de kaart een middelpunt en zoom heeft.
    instance.fitBounds(center.toBounds(radiusKm * 2000), { padding: [12, 12] });
    L.circle(center, { radius: radiusKm * 1000, color: '#1f6f4a', weight: 2, fillColor: '#1f6f4a', fillOpacity: 0.07 }).addTo(group);
    L.circleMarker(center, { radius: 6, color: '#ffffff', weight: 2, fillColor: '#1d1b16', fillOpacity: 1 })
      .bindTooltip(escapeHtml(place.label))
      .addTo(group);

    for (const store of others) {
      L.circleMarker([store.lat, store.lon], { radius: 4, color: '#8a857b', weight: 1, fillColor: '#b9b4a9', fillOpacity: 0.8 })
        .bindPopup(`<strong>${escapeHtml(CHAINS[store.chain].name)}</strong><br>${escapeHtml(store.address || store.name)}<br>${formatDistance(store.distanceKm)} · telt niet mee`)
        .addTo(group);
    }
    for (const store of inRange) {
      const chain = CHAINS[store.chain];
      L.circleMarker([store.lat, store.lon], { radius: 8, color: '#ffffff', weight: 2, fillColor: chain.color, fillOpacity: 1 })
        .bindPopup(`<strong>${escapeHtml(chain.name)}</strong><br>${escapeHtml(store.address || store.name)}<br>${formatDistance(store.distanceKm)}`)
        .addTo(group);
    }
  }, [place, radiusKm, inRange, others]);

  return <div ref={container} className="map" role="application" aria-label={`Kaart met filialen binnen ${radiusKm} km van ${place.label}`} />;
}
