import type { Destination } from './index';
import {
  loadSearchBoth,
  saveSearchBoth,
  loadDestinations,
  loadUnits,
  saveDestinations,
  saveUnits,
  loadExperimentalEnabled,
  saveExperimentalEnabled,
  loadSettings,
  saveSettings as saveNavSettings,
  loadWalkTrackEnabled,
  saveWalkTrackEnabled,
  loadMapContrast,
  saveMapContrast,
  loadBrightness,
  saveBrightness,
  loadShowDestinationHint,
  saveShowDestinationHint,
  loadShowDictation,
  saveShowDictation,
  loadVibrationDisabled,
  saveVibrationDisabled,
  loadMinimumUpdateTime,
  saveMinimumUpdateTime,
  loadNavInfoLine2Size,
  saveNavInfoLine2Size,
} from './helper';
import { SETTINGS_HTML } from './settings-template';

export function buildSettings(userLat?: number, userLng?: number): string {
  const destinations = loadDestinations();
  const units = loadUnits();
  const experimental = loadExperimentalEnabled();
  const brightness = loadBrightness();
  const showDestHint = loadShowDestinationHint();
  const showDictation = loadShowDictation();
  const vibrationDisabled = loadVibrationDisabled();
  const minUpdateTime = loadMinimumUpdateTime();
  const navInfoLine2Size = loadNavInfoLine2Size();

  const navSettings = loadSettings();
  const rotation = !navSettings.rotationMode ? 'north' : navSettings.rotationStrategy === 'heading' ? 'heading' : 'route';
  let html = SETTINGS_HTML;
  html = html.replace('__ROTATION_NORTH_CHECKED__', rotation === 'north' ? ' checked' : '');
  html = html.replace('__ROTATION_ROUTE_CHECKED__', rotation === 'route' ? ' checked' : '');
  html = html.replace('__ROTATION_HEADING_CHECKED__', rotation === 'heading' ? ' checked' : '');
  html = html.replace('__SEARCH_BOTH_CHECKED__', loadSearchBoth() ? ' checked' : '');
  html = html.replace('__UNITS_METRIC_CHECKED__', units === 'metric' ? ' checked' : '');
  html = html.replace('__UNITS_IMPERIAL_CHECKED__', units === 'imperial' ? ' checked' : '');
  html = html.replace('__WALK_TRACK_CHECKED__', loadWalkTrackEnabled() ? ' checked' : '');
  html = html.replace('__MAP_CONTRAST_CHECKED__', loadMapContrast() ? ' checked' : '');
  html = html.replace('__EXPERIMENTAL_CHECKED__', experimental ? ' checked' : '');
  html = html.replace(/__BRIGHTNESS_VALUE__/g, String(brightness));
  html = html.replace('__SHOW_DEST_HINT_CHECKED__', showDestHint ? ' checked' : '');
  html = html.replace('__SHOW_DICTATION_CHECKED__', showDictation ? ' checked' : '');
  html = html.replace('__VIBRATION_DISABLED_CHECKED__', vibrationDisabled ? ' checked' : '');
  html = html.replace(/__MIN_UPDATE_TIME__/g, String(minUpdateTime));
  html = html.replace('__NAV_INFO_LINE2_SIZE_SMALL_CHECKED__', navInfoLine2Size === 'small' ? ' checked' : '');
  html = html.replace('__NAV_INFO_LINE2_SIZE_MIDDLE_CHECKED__', navInfoLine2Size === 'middle' ? ' checked' : '');
  html = html.replace('__NAV_INFO_LINE2_SIZE_BIG_CHECKED__', navInfoLine2Size === 'big' ? ' checked' : '');
  html = html.replace('__ROUTING_MODE__', loadSettings().mode);
  html = html.replace('__USER_LAT__', userLat !== undefined ? String(userLat) : 'undefined');
  html = html.replace('__USER_LNG__', userLng !== undefined ? String(userLng) : 'undefined');
  html = html.replace('__HAS_USER_POS__', userLat !== undefined ? 'true' : 'false');
  // script 要素の終了タグを防ぎ、置換文字列中の $ もそのまま保持する。
  html = html.replace('__DESTINATIONS__', () => JSON.stringify(destinations).replace(/</g, '\\u003c'));
  return html;
}

export function saveSettings(response: string): Destination | undefined {
  try {
    const data = JSON.parse(decodeURIComponent(response));
    if (data.map_rotation === 'north' || data.map_rotation === 'route' || data.map_rotation === 'heading') {
      const nav = loadSettings();
      nav.rotationMode = data.map_rotation !== 'north';
      if (data.map_rotation !== 'north') nav.rotationStrategy = data.map_rotation;
      saveNavSettings(nav);
    }
    if (typeof data.search_both === 'boolean') saveSearchBoth(data.search_both);
    if (data.destinations) {
      saveDestinations(data.destinations);
    }
    if (data.units) {
      saveUnits(data.units);
    }
    if (data.experimental_enabled !== undefined) {
      saveExperimentalEnabled(data.experimental_enabled);
    }
    if (typeof data.walk_track_enabled === 'boolean') saveWalkTrackEnabled(data.walk_track_enabled);
    if (typeof data.map_contrast === 'boolean') saveMapContrast(data.map_contrast);
    if (data.brightness !== undefined) {
      saveBrightness(data.brightness);
    }
    if (data.show_destination_hint !== undefined) {
      saveShowDestinationHint(data.show_destination_hint);
    }
    if (data.show_dictation !== undefined) {
      saveShowDictation(data.show_dictation);
    }
    if (data.vibration_disabled !== undefined) {
      saveVibrationDisabled(data.vibration_disabled);
    }
    if (data.minimum_update_time !== undefined) {
      saveMinimumUpdateTime(data.minimum_update_time);
    }
    if (data.nav_info_line2_size !== undefined) {
      saveNavInfoLine2Size(data.nav_info_line2_size);
    }
    const d = data.temporary_destination;
    if (d && typeof d.lat === 'number' && typeof d.lng === 'number' && isFinite(d.lat) && isFinite(d.lng) && Math.abs(d.lat) <= 90 && Math.abs(d.lng) <= 180) {
      return { lat: d.lat, lng: d.lng, name: typeof d.name === 'string' ? d.name : undefined };
    }
  } catch (err) {
    console.log('Config parse error: ' + err);
  }
  return undefined;
}
