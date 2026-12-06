import { haversine } from './server/routing';
import { loadSearchBoth, loadUnits } from './helper';
import type { Destination } from './index';
import { MapHandler } from './map-handler';
import { truncateUtf8 } from './japanese';

type Place = Destination & { name: string; displayName?: string };

export interface DictationResult extends Place { distance: string; }
export let dictationResults: DictationResult[] = [];
let lastQuery = '';
let searchGeneration = 0;
const MAX_RESULTS = 10;

function formatDistance(meters: number): string {
  if (loadUnits() === 'imperial') {
    const mi = meters / 1609.344;
    return mi >= 0.1 ? `${mi.toFixed(1)} mi` : `${Math.round(meters / 0.3048)} ft`;
  }
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function requestJson(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 10000;
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) return reject(new Error('HTTP ' + xhr.status));
      try { resolve(JSON.parse(xhr.responseText)); } catch (err) { reject(err); }
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error('Search request failed'));
    xhr.send();
  });
}

function photonDisplayName(name: string, properties: any): string {
  const tags = [properties.category || '', properties.osm_key || '', properties.osm_value || ''].join(' ').toLowerCase();
  let type = '';
  if (/bus[_ -]?(stop|station)|バス停|バス乗り場/.test(tags) || /バス停|バス乗り場/.test(name)) type = 'バス停';
  else if (/\b(railway station|railway halt|railway tram_stop|train[_ -]?station|subway[_ -]?station)\b/.test(tags) || /駅$/.test(name)) type = '駅';
  return type ? `[${type}] ${name}` : name;
}

function sendDictateResult(i: number, generation: number): void {
  if (generation !== searchGeneration || i >= dictationResults.length) return;
  const r = dictationResults[i];
  Pebble.sendAppMessage({ DICTATE_RESULT_INDEX: i, DICTATE_RESULT_NAME: truncateUtf8(r.displayName || r.name, 60), DICTATE_RESULT_DISTANCE: r.distance },
    () => sendDictateResult(i + 1, generation), (err) => console.error('Dictate result send failed: ' + err.error));
}

function validPlace(p: Place): boolean {
  return !!p.name && typeof p.lat === 'number' && typeof p.lng === 'number' && isFinite(p.lat) && isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

export async function dictateSearch(query: string, mapHandler: MapHandler, photonOnly = false): Promise<void> {
  lastQuery = query;
  const generation = ++searchGeneration;
  const pos = mapHandler.getCurrentPosition();
  if (!pos) { dictationResults = []; Pebble.sendAppMessage({ DICTATE_RESULTS_TOTAL: 0 }); return; }
  const places: Place[] = [];
  const addresses: Place[] = [];
  const q = encodeURIComponent(query);
  if (!photonOnly && /[都道府県市区町村].*[0-9０-９一二三四五六七八九十]/.test(query)) {
    try {
      const data = await requestJson('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + q);
      if (Array.isArray(data)) data.forEach((f: any) => {
        const c = f.geometry && f.geometry.coordinates;
        const p = { name: f.properties && f.properties.title, lat: c && c[1], lng: c && c[0] };
        if (validPlace(p)) addresses.push(p);
      });
    } catch (e) { console.error('Address search failed:', e); }
  }
  let poiCount = 0;
  if (!photonOnly) {
    try {
      const data = await requestJson('https://api.openpoiapi.com/v1/suggest?q=' + q + '&limit=20&center=' + pos.lng + ',' + pos.lat);
      if (data && Array.isArray(data.suggestions)) data.suggestions.forEach((item: any) => {
        const p: Place = {
          name: item.name, lat: item.lat, lng: item.lng,
          licenses: item.licenses, attributions: item.attributions,
        };
        if (validPlace(p)) { places.push(p); poiCount++; }
      });
    } catch (e) { console.error('OpenPOI search failed:', e); }
  }
  if (photonOnly || poiCount === 0 || loadSearchBoth()) {
    try {
      const data = await requestJson('https://photon.komoot.io/api/?q=' + q + '&limit=7&lat=' + pos.lat + '&lon=' + pos.lng);
      if (data && Array.isArray(data.features)) data.features.forEach((f: any) => {
        const c = f.geometry && f.geometry.coordinates;
        const properties = f.properties || {};
        const p: Place = { name: properties.name, lat: c && c[1], lng: c && c[0] };
        if (p.name) p.displayName = photonDisplayName(p.name, properties);
        if (validPlace(p) && !places.some((existing) => existing.name === p.name &&
          (existing.displayName || existing.name) === (p.displayName || p.name) &&
          haversine(existing.lat, existing.lng, p.lat, p.lng) < 30)) places.push(p);
      });
    } catch (e) { console.error('Photon search failed:', e); }
  }
  addresses.forEach((address) => {
    if (!places.some((p) => p.name === address.name)) places.push(address);
  });
  if (generation !== searchGeneration) return;
  dictationResults = places.map((p, index) => ({ p, index, distance: haversine(pos.lat, pos.lng, p.lat, p.lng) }))
    .sort((a, b) => a.distance - b.distance || a.index - b.index).slice(0, MAX_RESULTS)
    .map(({ p, distance }) => ({ ...p, distance: formatDistance(distance) }));
  Pebble.sendAppMessage({ DICTATE_RESULTS_TOTAL: dictationResults.length },
    () => sendDictateResult(0, generation), (err) => console.error('Dictate total send failed: ' + err.error));
}

export function repeatDictateSearch(mapHandler: MapHandler): void {
  if (lastQuery) dictateSearch(lastQuery, mapHandler, true);
}
