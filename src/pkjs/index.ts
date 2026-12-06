import './server/polyfills';
import { buildSettings, saveSettings } from './settings';
import { loadDestinations, loadShowDictation, loadNavInfoLine2Size, navInfoLine2SizeToInt, saveDestinations } from './helper';
import { fromEvent, map, Subject, takeUntil, tap } from 'rxjs';
import { sendDestinationsToWatch } from './destionations';
import { dictateSearch, dictationResults, repeatDictateSearch } from './dictation';
import { MapHandler } from './map-handler';
import { loadDestinationHistory, rememberDestination } from './destination-history';
import { DO_MOVEMENT_TESTING, ENABLE_LOGS, testAutoMove, testOverride } from './test-data';

console.log('JS App Started');

export interface Destination {
  lat: number;
  lng: number;
  name?: string;
  licenses?: string[];
  attributions?: string[];
}

const destroyApp = new Subject<void>();
const location = new Subject<GeolocationPosition>();

let navigationWatcher: number | undefined;
let mapHandler: MapHandler | undefined;
let displayedHistory: Destination[] = [];
let previewDestination: { destination: Destination; token: number } | undefined;
function startDestination(handler: MapHandler, destination: Destination): void {
  handler.selectRoute(destination);
  rememberDestination(destination);
}
const PENDING_ROUTE_KEY = 'pending_temporary_destination';
let pendingTemporaryDestination: Destination | undefined;
try {
  const pending = localStorage.getItem(PENDING_ROUTE_KEY);
  if (pending) pendingTemporaryDestination = JSON.parse(pending);
} catch (e) { console.error('Pending route parse error:', e); }

// --- Persistent event listeners (registered at module load time, before 'ready') ---

fromEvent(Pebble, 'appmessage')
  .pipe(map((event) => event.payload as any))
  .subscribe({
    next: (payload) => {
      try {
        if (ENABLE_LOGS) console.log('AppMessage received');

        if (payload.REQUEST_DESTINATIONS !== undefined) {
          if (payload.REQUEST_DESTINATIONS === 2) {
            displayedHistory = loadDestinationHistory();
            sendDestinationsToWatch(displayedHistory);
          } else sendDestinationsToWatch();
        }

        if (mapHandler !== undefined) {
          if (payload.ZOOM_DIR !== undefined) {
            mapHandler.zoom(payload.ZOOM_DIR);
          }

          if (payload.SELECTED_DEST_INDEX !== undefined) {
            const destination = loadDestinations()[payload.SELECTED_DEST_INDEX];
            if (destination) {
              startDestination(mapHandler, destination);
            } else {
              console.error('Destination not found, index', payload.SELECTED_DEST_INDEX);
            }
          }

          if (payload.HISTORY_SELECT_INDEX !== undefined) {
            const destination = displayedHistory[payload.HISTORY_SELECT_INDEX];
            if (destination) startDestination(mapHandler, destination);
          }

          if (payload.ROUTE_MODE !== undefined) {
            mapHandler.setMode(payload.ROUTE_MODE);
          }

          if (payload.ROTATION_MODE !== undefined) {
            mapHandler.setRotationMode(payload.ROTATION_MODE as number);
          }

          if (payload.MAX_MESSAGE_SIZE !== undefined) {
            mapHandler.setChunkSize(payload.MAX_MESSAGE_SIZE);
          }

          if (payload.STOP_ROUTING !== undefined) {
            mapHandler.resetRoute();
          }

          if (payload.DICTATE_TEXT !== undefined) {
            dictateSearch(payload.DICTATE_TEXT, mapHandler);
          }

          if (payload.DICTATE_SELECT_INDEX !== undefined) {
            const selection = payload.DICTATE_SELECT_INDEX as number;
            if (selection === 255) { repeatDictateSearch(mapHandler); return; }
            const idx = selection & 255;
            const result = dictationResults[idx];
            if (result) {
              const token = selection >>> 8;
              previewDestination = { destination: result, token };
              mapHandler.showPreview(result, token);
            }
          }

          if (payload.DICTATE_PREVIEW_ACTION !== undefined) {
            const action = payload.DICTATE_PREVIEW_ACTION as number;
            if (previewDestination && previewDestination.token === (action >>> 1)) {
              const destination = previewDestination.destination;
              previewDestination = undefined;
              if (action & 1) startDestination(mapHandler, destination);
              else mapHandler.closePreview();
            }
          }

          if (payload.SAVE_CURRENT_LOCATION !== undefined) {
            const pos = mapHandler.getCurrentPosition();
            if (pos) {
              const destinations = loadDestinations();
              const existing = destinations.find((d) => d.name === '保存した現在地' || d.name === 'Saved Location');
              if (existing) {
                existing.lat = pos.lat;
                existing.lng = pos.lng;
              } else {
                destinations.push({ lat: pos.lat, lng: pos.lng, name: '保存した現在地' });
              }
              saveDestinations(destinations);
              console.log('Saved current location as Saved Location');
            } else {
              console.error('No current position available to save');
            }
          }
        }
      } catch (e) {
        console.error(e);
      }
    },
    error: (err) => console.error('AppMessage subscription error:', err),
  });

fromEvent(Pebble, 'showConfiguration').subscribe(() => {
  console.log('showConfiguration event');
  try {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        Pebble.openURL(
          'data:text/html,' +
            encodeURIComponent(buildSettings(pos.coords.latitude, pos.coords.longitude)),
        );
      },
      () => {
        Pebble.openURL('data:text/html,' + encodeURIComponent(buildSettings()));
      },
      { enableHighAccuracy: false, timeout: 5000 },
    );
  } catch (e) {
    console.error(e);
  }
});

fromEvent(Pebble, 'webviewclosed').subscribe((e) => {
  console.log('webviewclosed event');
  try {
    if (e.response) {
      const temporaryDestination = saveSettings(e.response);
      mapHandler?.onSettingsChanged();
      if (temporaryDestination) {
        if (mapHandler && mapHandler.getCurrentPosition()) {
          pendingTemporaryDestination = undefined;
          localStorage.removeItem(PENDING_ROUTE_KEY);
          startDestination(mapHandler, temporaryDestination);
        } else {
          pendingTemporaryDestination = temporaryDestination;
          localStorage.setItem(PENDING_ROUTE_KEY, JSON.stringify(temporaryDestination));
        }
      }
      Pebble.sendAppMessage(
        {
          SHOW_DICTATION: loadShowDictation() ? 1 : 0,
          ROTATION_MODE: mapHandler?.getRotationMode() ?? 0,
          NAV_INFO_LINE2_SIZE: navInfoLine2SizeToInt(loadNavInfoLine2Size()),
        },
        () => {},
        (err) => console.error('SHOW_DICTATION send failed: ' + err.error),
      );
    }
  } catch (e) {
    console.error(e);
  }
});

// --- Session lifecycle ---

fromEvent(Pebble, 'ready')
  .pipe(
    tap(() => {
      destroyApp.next();
      if (navigationWatcher !== undefined) {
        navigator.geolocation.clearWatch(navigationWatcher);
        navigationWatcher = undefined;
      }
    }),
  )
  .subscribe(() => {
    try {
      console.log('PebbleKit JS ready! Setting up new session.');

      mapHandler = new MapHandler(destroyApp);

      // Sync saved settings to watch on connect
      Pebble.sendAppMessage(
        {
          ROUTE_MODE: mapHandler.getRouteMode(),
          ROTATION_MODE: mapHandler.getRotationMode(),
          SHOW_DICTATION: loadShowDictation() ? 1 : 0,
          NAV_INFO_LINE2_SIZE: navInfoLine2SizeToInt(loadNavInfoLine2Size()),
        },
        () => {},
        (err) => console.error('Initial state send failed: ' + err.error),
      );

      location.pipe(takeUntil(destroyApp)).subscribe({
        next: (pos: GeolocationPosition) => {
          if (ENABLE_LOGS) console.log('geolocation event');
          mapHandler?.updatePosition(pos);
          if (mapHandler && pendingTemporaryDestination) {
            startDestination(mapHandler, pendingTemporaryDestination);
            pendingTemporaryDestination = undefined;
            localStorage.removeItem(PENDING_ROUTE_KEY);
          }
        },
        error: (err) => console.error('Location subscription error:', err),
      });

      navigationWatcher = navigator.geolocation.watchPosition(
        (pos) => {
          if (!DO_MOVEMENT_TESTING) location.next(testOverride(pos));
        },
        console.error,
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
        },
      );

      console.log('App initialized');
    } catch (e) {
      console.error(e);
    }
  });

testAutoMove(location, () => mapHandler?.getRouteCoords());
