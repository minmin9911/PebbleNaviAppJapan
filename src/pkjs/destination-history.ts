import type { Destination } from './index';

const KEY = 'destination_history';
const LIMIT = 20;

function valid(d: any): d is Destination {
  return d && typeof d.lat === 'number' && isFinite(d.lat) && Math.abs(d.lat) <= 90 &&
    typeof d.lng === 'number' && isFinite(d.lng) && Math.abs(d.lng) <= 180;
}

export function loadDestinationHistory(): Destination[] {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(data) ? data.filter(valid).slice(0, LIMIT) : [];
  } catch (e) {
    console.error('Destination history load failed:', e);
    return [];
  }
}

export function rememberDestination(destination: Destination): void {
  if (!valid(destination)) return;
  const history = loadDestinationHistory().filter((d) =>
    d.lat !== destination.lat || d.lng !== destination.lng,
  );
  const { lat, lng, name, licenses, attributions } = destination;
  history.unshift({ lat, lng, name, licenses, attributions });
  try { localStorage.setItem(KEY, JSON.stringify(history.slice(0, LIMIT))); }
  catch (e) { console.error('Destination history save failed:', e); }
}
