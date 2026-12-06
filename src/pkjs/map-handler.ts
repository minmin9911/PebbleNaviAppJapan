import {
  BehaviorSubject,
  catchError,
  EMPTY,
  filter,
  from,
  map,
  Observable,
  switchMap,
  takeUntil,
  take,
  tap,
} from 'rxjs';
import { MapState, renderForState, RenderOutput } from './server/stateRenderer';
import { Destination } from './index';
import { distanceToRoute, findNextStep, haversine, RouteResult, routeProgress } from './server/routing';
import {
  encodeAdaptive,
  loadExperimentalEnabled,
  loadSettings,
  loadUnits,
  saveSettings,
  loadBrightness,
  loadMapContrast,
  loadWalkTrackEnabled,
  loadShowDestinationHint,
  loadMinimumUpdateTime,
  loadVibrationDisabled,
  loadNavInfoLine2Size,
} from './helper';
import { ENABLE_LOGS } from './test-data';
import { japaneseDirection, truncateUtf8 } from './japanese';
import { WalkTrack } from './walk-track';
import { HeadingSmoother } from './heading-smoother';

type PartialMapState = Partial<MapState>;
const DEFAULT_ZOOM = 16;
const DEFAULT_CHUNK = 2000;

export const RouteMode = {
  WALKING: 0,
  CYCLING: 1,
  DRIVING: 2,
} as const;

const ROUTE_MODE_NAMES: Record<number, string> = {
  [RouteMode.WALKING]: 'walking',
  [RouteMode.CYCLING]: 'cycling',
  [RouteMode.DRIVING]: 'driving',
} as const;

export class MapHandler {
  private chunk_size: number = DEFAULT_CHUNK;
  private existingRoute: RouteResult | undefined = undefined;
  private previewZoom: number | undefined;
  private sending = false;
  private rendering = false;
  private pendingRender = false;
  private renderTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  // AppMessage has a single outbox. Keep the newest guidance while an image
  // transfer is in progress and send it as soon as the outbox is free.
  private guidanceSending = false;
  private inFlightVibrationKey: string | undefined;
  private pendingGuidance: { dict: Record<string, any>; vibrationKey?: string } | undefined;
  private pendingPreviewFailure: MapState['preview'];
  private pendingPixels: { pixels: Uint8Array; occupancy: number; preview?: MapState['preview']; tilesComplete: boolean } | undefined;
  private lastRecalc = 0;
  private lastRenderTime = 0;
  private lastRenderedState: MapState | null = null;
  private isBw = false;
  private rotationMode = false;
  private rotationStrategy: 'route' | 'heading' = 'route';
  private readonly track = new WalkTrack();
  private readonly headingSmoother = new HeadingSmoother();
  private isEmulator = false;
  private readonly mapState = new BehaviorSubject<PartialMapState>({});
  private userVerticalOffset: number | undefined = undefined;
  private lastVibrateStepKey = '';
  private arrivalSamples = 0;
  private arrived = false;
  private arrivalTimestamp = 0;

  constructor(destroyApp: Observable<void>) {
    const info = Pebble.getActiveWatchInfo();
    let w = 144;
    let h = 168;

    switch (info.platform) {
      case 'emery':
        w = 200;
        h = 228;
        break;
      case 'gabbro':
        w = 260;
        h = 260;
        this.userVerticalOffset = 0.7;
        break;
      case 'chalk':
        w = 180;
        h = 180;
        this.userVerticalOffset = 0.6;
        break;
      case 'flint':
      case 'aplite':
      case 'diorite':
        w = 144;
        h = 168;
        this.isBw = true;
        break;
      default:
        break;
    }

    if (ENABLE_LOGS)
      console.log('Platform=' + info.platform + ' model=' + info.model + ' size=' + w + 'x' + h);

    this.isEmulator = (info.model && info.model.indexOf('qemu') !== -1) || false;

    destroyApp.pipe(take(1)).subscribe(() => {
      this.destroyed = true;
      if (this.renderTimer !== undefined) clearTimeout(this.renderTimer);
    });

    this.mapState
      .pipe(
        takeUntil(destroyApp),
        filter(
          (state): boolean =>
            state.zoom !== undefined &&
            state.height !== undefined &&
            state.width !== undefined &&
            state.currentPos !== undefined &&
            state.mode !== undefined,
        ),
        map((state: PartialMapState) => <MapState>state),
        filter(() => {
          if (!this.rendering) return true;
          this.pendingRender = true;
          return false;
        }),
        filter((state: MapState) => {
          const now = Date.now();
          const minUpdateSecs = loadMinimumUpdateTime();
          const minUpdateTimeMs = minUpdateSecs * 1000;

          if (this.lastRenderedState !== null && minUpdateTimeMs > 0) {
            const isManualAction =
              state.zoom !== this.lastRenderedState.zoom ||
              state.preview !== this.lastRenderedState.preview ||
              state.mode !== this.lastRenderedState.mode ||
              state.rotationMode !== this.lastRenderedState.rotationMode ||
              state.rotationStrategy !== this.lastRenderedState.rotationStrategy ||
              JSON.stringify(state.dest) !== JSON.stringify(this.lastRenderedState.dest) ||
              JSON.stringify(state.origin) !== JSON.stringify(this.lastRenderedState.origin);

            if (!isManualAction) {
              if (now - this.lastRenderTime < minUpdateTimeMs) {
                if (ENABLE_LOGS)
                  console.log(
                    'Throttling location update: ' +
                      (now - this.lastRenderTime) +
                      'ms since last render',
                  );
                this.scheduleRender(minUpdateTimeMs - (now - this.lastRenderTime));
                return false;
              }
            }
          }
          return true;
        }),
        tap(() => {
          if (this.renderTimer !== undefined) clearTimeout(this.renderTimer);
          this.renderTimer = undefined;
          this.pendingRender = false;
          this.rendering = true;
        }),
        tap((state) => {
          if (
            !state.preview && this.existingRoute !== undefined &&
            state.currentPos !== undefined &&
            state.dest !== undefined
          ) {
            const d = distanceToRoute(
              state.currentPos.lat,
              state.currentPos.lng,
              this.existingRoute.coordinates,
            );
            if (d > this.getRecalculationDistance() && this.canRecalc()) {
              console.log('Off route by ' + Math.round(d) + 'm, recalculating');
              this.existingRoute = undefined;
              state.origin = state.currentPos;
              this.pendingGuidance = { dict: {
                NAV_INFO_LINE1: '経路を再検索中', NAV_INFO_LINE2: '', ROUTE_ACTIVE: 0, NAV_MANEUVER: 0,
              } };
              this.flushMessages();
            }
          }
        }),
        switchMap((state) => {
          if (ENABLE_LOGS) {
            console.time('renderForState');
            console.time('pipeline');
          }
          const stateWithBrightness = { ...state, brightness: loadBrightness(), mapContrast: loadMapContrast() };
          return from(
            renderForState(
              stateWithBrightness,
              this.existingRoute,
              this.isBw,
              this.userVerticalOffset,
            ),
          ).pipe(
            tap(() => {
              if (ENABLE_LOGS) console.timeEnd('renderForState');
            }),
            map((output) => ({ output, state })),
            catchError((err) => {
              console.error('Map render error:', err);
              this.rendering = false;
              this.reportPreviewFailure(state.preview);
              if (this.pendingRender) this.scheduleRender(0);
              return EMPTY;
            }),
          );
        }),
        tap(() => (this.rendering = false)),
        tap(({ output, state }) => {
          this.lastRenderTime = Date.now();
          this.lastRenderedState = state;
          if (state.preview !== this.mapState.value.preview ||
              state.dest !== this.mapState.value.dest || state.origin !== this.mapState.value.origin) {
            this.pendingRender = true;
          } else if (state.preview) {
            this.queueBitmap(output.pixels, output.trackOccupancy, state.preview, output.tilesComplete);
          } else {
            this.onMapRendered(output, state.currentPos);
          }
          if (this.pendingRender) this.scheduleRender(0);
        }),
        catchError((err) => {
          console.error('Map pipeline error:', err);
          this.rendering = false;
          return EMPTY;
        }),
      )
      .subscribe();

    // Set initial Data (load saved settings or use defaults)
    const saved = loadSettings();
    this.track.setEnabled(loadWalkTrackEnabled());
    this.rotationMode = saved.rotationMode;
    this.rotationStrategy = saved.rotationStrategy === 'heading' ? 'heading' : 'route';
    this.mapState.next({
      ...this.mapState.value,
      zoom: saved.zoom,
      mode: saved.mode,
      width: w,
      height: h,
      rotationMode: saved.rotationMode,
      rotationStrategy: this.rotationStrategy,
    });
  }

  private scheduleRender(delay: number): void {
    if (this.destroyed || this.renderTimer !== undefined) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = undefined;
      if (!this.destroyed) this.mapState.next({ ...this.mapState.value });
    }, Math.max(0, delay));
  }

  public setChunkSize(size: number): void {
    if (this.isEmulator) return;
    if (!loadExperimentalEnabled()) return;
    this.chunk_size = Math.max(DEFAULT_CHUNK, size - 128);
    if (ENABLE_LOGS) console.log('Chunk size set to', size);
  }

  public onSettingsChanged(): void {
    this.track.setEnabled(loadWalkTrackEnabled());
    this.lastRenderTime = 0;
    this.lastRenderedState = null;
    const saved = loadSettings();
    this.rotationMode = saved.rotationMode;
    this.rotationStrategy = saved.rotationStrategy === 'heading' ? 'heading' : 'route';
    this.mapState.next({
      ...this.mapState.value,
      rotationMode: this.rotationMode,
      rotationStrategy: this.rotationStrategy,
      trackSegments: this.track.getSegments(),
      trackCanConnect: this.track.hasCurrentSegment(),
    });
  }

  public getRouteMode(): number {
    const mode = this.mapState.value.mode;
    if (mode === 'walking') return 0;
    if (mode === 'cycling') return 1;
    return 2;
  }

  public getRotationMode(): number {
    return !this.rotationMode ? 0 : this.rotationStrategy === 'heading' ? 2 : 1;
  }

  public updatePosition(pos: GeolocationPosition): void {
    if (ENABLE_LOGS) console.info('updatePosition');

    this.track.update(pos, this.mapState.value.mode);
    const smoothedHeading = this.headingSmoother.update(pos.coords.heading, pos.coords.speed);
    const currentPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const route = this.existingRoute;
    const destination = this.mapState.value.dest;
    if (route && destination && !this.arrived) {
      const accuracy = pos.coords.accuracy;
      const distance = haversine(currentPos.lat, currentPos.lng, destination.lat, destination.lng);
      // Do not treat a low-quality fix as proof of arrival. Require two fixes
      // inside the arrival radius to reduce a single GPS jump triggering it.
      if (isFinite(accuracy) && accuracy <= 30 && distance <= 30) {
        if (isFinite(pos.timestamp) && pos.timestamp > this.arrivalTimestamp) {
          this.arrivalTimestamp = pos.timestamp;
          if (++this.arrivalSamples >= 2) this.arrived = true;
        }
      } else {
        this.arrivalSamples = 0;
      }
    }
    if (route && this.mapState.value.dest) {
      const nextStep = findNextStep(route, currentPos) || undefined;
      // Guidance is independent of map rendering and its minimum interval.
      this.sendRouteToWatch({ route, nextStep }, currentPos);
    }
    this.mapState.next({
      ...this.mapState.value,
      currentPos,
      bearing: pos.coords.heading ?? undefined,
      smoothedHeading,
      trackSegments: this.track.getSegments(),
      trackCanConnect: this.track.hasCurrentSegment(),
    });
  }

  public showPreview(destination: Destination, token: number): void {
    const state = this.mapState.value;
    if (!state.preview) this.previewZoom = state.zoom;
    this.mapState.next({ ...state, zoom: 17, preview: { lat: destination.lat, lng: destination.lng, token } });
  }

  public closePreview(): void {
    const state = this.mapState.value;
    if (!state.preview) return;
    const zoom = this.previewZoom ?? state.zoom;
    this.previewZoom = undefined;
    this.mapState.next({ ...state, preview: undefined, zoom });
  }

  public selectRoute(destination: Destination): void {
    if (ENABLE_LOGS) console.info('selectRoute');

    this.arrivalSamples = 0;
    this.arrived = false;
    this.arrivalTimestamp = 0;
    this.clearManeuver();
    this.lastVibrateStepKey = '';
    this.existingRoute = undefined;
    const state = this.mapState.value;

    const zoom = state.preview ? (this.previewZoom ?? state.zoom) : state.zoom;
    this.previewZoom = undefined;
    this.mapState.next({
      ...state,
      preview: undefined,
      zoom,
      dest: destination,
      origin: state.currentPos,
    });
  }

  public getCurrentPosition(): { lat: number; lng: number } | undefined {
    return this.mapState.value.currentPos;
  }

  public getRouteCoords(): [number, number][] | undefined {
    return this.existingRoute?.coordinates;
  }

  public resetRoute(): void {
    if (ENABLE_LOGS) console.info('resetRoute');

    this.arrivalSamples = 0;
    this.arrived = false;
    this.arrivalTimestamp = 0;
    this.clearManeuver();
    this.lastVibrateStepKey = '';
    this.existingRoute = undefined;
    this.mapState.next({
      ...this.mapState.value,
      dest: undefined,
      origin: undefined,
    });
  }

  public setMode(mode: number): void {
    console.log('setMode', mode);

    const name = ROUTE_MODE_NAMES[mode];
    if (name) {
      this.track.setMode(name);
      this.clearManeuver();
      this.existingRoute = undefined;
      this.mapState.next({
        ...this.mapState.value,
        mode: name,
        trackSegments: this.track.getSegments(),
        trackCanConnect: this.track.hasCurrentSegment(),
      });
      const s = this.mapState.value;
      saveSettings({ zoom: s.zoom!, mode: name, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
    }
  }

  public setRotationMode(value: number): void {
    const selected = value === 1 || value === 2 ? value : 0;
    this.rotationMode = selected !== 0;
    if (selected !== 0) this.rotationStrategy = selected === 2 ? 'heading' : 'route';
    this.mapState.next({ ...this.mapState.value, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
    const s = this.mapState.value;
    saveSettings({ zoom: s.zoom!, mode: s.mode!, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
  }

  public zoom(zoom: number): void {
    if (ENABLE_LOGS) console.info('zoom', zoom);

    const state = this.mapState.value;

    let newZoom = state.zoom ? state.zoom + zoom : DEFAULT_ZOOM;
    newZoom = Math.max(1, Math.min(18, newZoom));

    this.mapState.next({
      ...state,
      zoom: newZoom,
    });
    if (!state.preview) saveSettings({ zoom: newZoom, mode: state.mode!, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
  }

  private clearManeuver(): void {
    this.pendingGuidance = { dict: { NAV_MANEUVER: 0, ARRIVED: 0 } };
    this.flushMessages();
  }

  private canRecalc(): boolean {
    const now = Date.now();
    if (now - this.lastRecalc < 30000) return false;
    this.lastRecalc = now;
    return true;
  }

  private onMapRendered(
    renderOutput: RenderOutput,
    currentPos?: { lat: number; lng: number },
  ): void {
    this.existingRoute = renderOutput.route;

    // Queue guidance behind any active image transfer, and serialize the
    // following image with it rather than competing for the AppMessage outbox.
    const latestPos = this.mapState.value.currentPos || currentPos;
    const nextStep = renderOutput.route && latestPos
      ? findNextStep(renderOutput.route, latestPos) || undefined
      : undefined;
    this.sendRouteToWatch({ route: renderOutput.route, nextStep }, latestPos);
    this.queueBitmap(renderOutput.pixels, renderOutput.trackOccupancy);
  }

  private queueBitmap(pixels: Uint8Array, occupancy: number, preview?: MapState['preview'], tilesComplete = true): void {
    this.pendingPixels = { pixels, occupancy, preview, tilesComplete };
    this.flushMessages();
  }

  private reportPreviewFailure(preview?: MapState['preview']): void {
    if (!preview || preview !== this.mapState.value.preview) return;
    this.pendingPreviewFailure = preview;
    this.flushMessages();
  }

  private flushMessages(): void {
    if (this.sending || this.guidanceSending) return;
    if (this.pendingPreviewFailure) {
      const preview = this.pendingPreviewFailure;
      this.pendingPreviewFailure = undefined;
      if (preview !== this.mapState.value.preview) { this.flushMessages(); return; }
      this.guidanceSending = true;
      Pebble.sendAppMessage({ DICTATE_PREVIEW_READY: -preview.token }, () => {
        this.guidanceSending = false;
        this.flushMessages();
      }, (err) => {
        console.error('Preview failure notification failed: ' + err.error);
        this.guidanceSending = false;
        this.flushMessages();
      });
      return;
    }
    if (this.pendingGuidance) {
      const item = this.pendingGuidance;
      this.pendingGuidance = undefined;
      this.guidanceSending = true;
      this.inFlightVibrationKey = item.vibrationKey;
      Pebble.sendAppMessage(item.dict, () => {
        this.guidanceSending = false;
        this.inFlightVibrationKey = undefined;
        if (item.vibrationKey) this.lastVibrateStepKey = item.vibrationKey;
        this.flushMessages();
      }, (err) => {
        console.error('Route info send failed: ' + err.error);
        this.guidanceSending = false;
        this.inFlightVibrationKey = undefined;
        // Preserve a failed turn warning until the next location update can
        // retry it. Do not spin indefinitely if the watch is disconnected.
        this.flushMessages();
      });
      return;
    }
    if (this.pendingPixels) {
      const image = this.pendingPixels;
      this.pendingPixels = undefined;
      this.sendBitmapToWatch(image.pixels, image.occupancy, image.preview, image.tilesComplete);
    }
  }

  private sendBitmapToWatch(pixels: Uint8Array, occupancy: number, preview?: MapState['preview'], tilesComplete = true): void {
    this.sending = true;

    // Reserve dictionary space for the final chunk metadata.
    const chunkSize = Math.max(1, this.chunk_size - 32);
    let compressed: Uint8Array;
    try {
      if (ENABLE_LOGS) console.time('compress');
      compressed = encodeAdaptive(pixels);
      if (ENABLE_LOGS) console.timeEnd('compress');
    } catch (e) {
      console.error('Compression failed:', e);
      this.sending = false;
      this.reportPreviewFailure(preview);
      this.flushMessages();
      return;
    }
    const totalChunks = Math.ceil(compressed.length / chunkSize);
    if (ENABLE_LOGS)
      console.log(
        'sendBitmapToWatch: pixels=' +
          pixels.length +
          ' bytes, compressed=' +
          compressed.length +
          ', chunks=' +
          totalChunks,
      );

    const MAX_RETRIES = 3;

    if (ENABLE_LOGS) console.time('sendBitmap');

    const sendChunk = (index: number, retries: number = MAX_RETRIES): void => {
      if (index >= totalChunks) {
        this.sending = false;
        this.flushMessages();
        if (ENABLE_LOGS) {
          console.timeEnd('sendBitmap');
          console.timeEnd('pipeline');
          console.log('Finished sending chunk ' + totalChunks);
        }
        return;
      }

      const start = index * chunkSize;
      const end = Math.min(start + chunkSize, compressed.length);
      const bytes: number[] = [];
      for (let i = start; i < end; i++) {
        bytes.push(compressed[i]);
      }

      if (ENABLE_LOGS)
        console.log('Sending chunk ' + index + '/' + totalChunks + ' (' + bytes.length + ' bytes)');

      Pebble.sendAppMessage(
        {
          IMAGE_CHUNK_INDEX: index,
          IMAGE_CHUNKS_TOTAL: totalChunks,
          IMAGE_CHUNK_DATA: bytes,
          ...(index === totalChunks - 1 ? { TRACK_OCCUPANCY: occupancy,
            ...(preview && preview === this.mapState.value.preview ? { DICTATE_PREVIEW_READY: tilesComplete ? preview.token : -preview.token } : {}) } : {}),
        },
        () => {
          sendChunk(index + 1);
          if (ENABLE_LOGS) console.log('Chunk ' + index + ' acked');
        },
        (err: any) => {
          console.error('Chunk ' + index + ' failed: ' + JSON.stringify(err.error));
          if (retries > 0) {
            const delay = (MAX_RETRIES - retries + 1) * 1000;
            if (ENABLE_LOGS)
              console.log(
                'Retrying chunk ' + index + ' in ' + delay + 'ms (' + retries + ' retries left)',
              );
            setTimeout(() => sendChunk(index, retries - 1), delay);
          } else {
            console.error('Giving up on chunk ' + index + ' after ' + MAX_RETRIES + ' retries');
            this.sending = false;
            this.reportPreviewFailure(preview);
            this.flushMessages();
          }
        },
      );
    };

    sendChunk(0);
  }

  private sendRouteToWatch(output: Pick<RenderOutput, 'route' | 'nextStep'>, currentPos?: { lat: number; lng: number }): void {
    const dict: Record<string, any> = {};
    dict.ARRIVED = this.arrived ? 1 : 0;
    const units = loadUnits();
    dict.NAV_MANEUVER = 0;
    let vibrationKey: string | undefined;

    if (!output.route) {
      if (loadShowDestinationHint()) {
        dict.NAV_INFO_LINE1 = '目的地を選択';
        dict.NAV_INFO_LINE2 = 'スマホで目的地を追加';
      } else {
        dict.NAV_INFO_LINE1 = '';
        dict.NAV_INFO_LINE2 = '';
      }
      dict.ROUTE_ACTIVE = 0;
    } else {
      let remainingDist = output.route.distance;
      let remainingDuration = output.route.duration;

      if (currentPos) {
        const progress = routeProgress(output.route.coordinates, currentPos);
        remainingDist = Math.max(0, output.route.distance - progress.cumDist);
        remainingDuration =
          output.route.distance > 0
            ? output.route.duration * (remainingDist / output.route.distance)
            : output.route.duration;
      }

      const d = remainingDist;
      const m = Math.round(remainingDuration / 60);
      const h = Math.floor(m / 60);
      const mins = m % 60;
      const time = h > 0 ? (mins > 0 ? `${h}時間${mins}分` : `${h}時間`) : `${m}分`;

      // Navigation Info 2st Line
      if (units === 'imperial') {
        const mi = d / 1609.344;
        dict.NAV_INFO_LINE1 =
          mi >= 0.1 ? `${mi.toFixed(1)} mi  ${time}` : `${Math.round(d / 0.3048)} ft  ${time}`;
      } else {
        dict.NAV_INFO_LINE1 =
          d >= 1000 ? `${(d / 1000).toFixed(1)} km  ${time}` : `${Math.round(d)} m  ${time}`;
      }
      dict.ROUTE_ACTIVE = 1;

      // Navigation Info 1st Line
      const ns = output.nextStep;
      if (ns && isFinite(ns.remainingDist) && ns.remainingDist > 0) {
        const directions: Record<string, number> = {
          left: 1, 'sharp left': 1, right: 2, 'sharp right': 2,
          straight: 3, 'slight left': 4, 'slight right': 5, uturn: 6,
        };
        const direction = directions[ns.step.modifier || ''] || 0;
        if (direction) {
          const distance = Math.min(1000000, Math.round(ns.remainingDist));
          dict.NAV_MANEUVER = distance * 16 + (units === 'imperial' ? 8 : 0) + direction;
        }
      }
      if (ns && Math.round(ns.remainingDist) > 0) {
        const stepDist =
          units === 'imperial'
            ? `${Math.round(ns.remainingDist / 0.3048)} ft`
            : `${Math.round(ns.remainingDist)} m`;

        const size = loadNavInfoLine2Size();
        if (size == 'small') {
          dict.NAV_INFO_LINE2 = `${japaneseDirection(ns.step.modifier)} ${truncateUtf8(ns.step.name || '', 90)} (${stepDist})`;
        } else {
          dict.NAV_INFO_LINE2 = `${japaneseDirection(ns.step.modifier)} (${stepDist})`;
        }
      } else {
        dict.NAV_INFO_LINE2 = '';
      }

      // Vibration
      const mode = this.mapState.value.mode;
      const vibrationDisabled = loadVibrationDisabled();

      if (mode !== 'driving' && !vibrationDisabled) {
        let vibratePattern = 0;

        if (ns && ns.step.modifier && Math.round(ns.remainingDist) > 0) {
          const stepKey = `${ns.step.location.lat},${ns.step.location.lng}`;
          const isWalk = mode === 'walking';
          const isCycle = mode === 'cycling';
          const dist = ns.remainingDist;
          if (
            stepKey !== this.lastVibrateStepKey &&
            stepKey !== this.inFlightVibrationKey &&
            ((isWalk && dist <= 10) || (isCycle && dist <= 30))
          ) {
            const mod = ns.step.modifier;
            if (mod === 'left' || mod === 'sharp left') {
              vibratePattern = 1;
            } else if (mod === 'right' || mod === 'sharp right') {
              vibratePattern = 2;
            }
            if (vibratePattern !== 0) {
              vibrationKey = stepKey;
            }
          }
        }

        dict.VIBRATE_PATTERN = vibratePattern;
      }
    }

    this.pendingGuidance = { dict, vibrationKey };
    this.flushMessages();
  }

  private getRecalculationDistance() {
    switch (this.mapState.value.mode) {
      case 'walking':
        return 15;
      case 'cycling':
        return 45;
      default:
        return 100;
    }
  }
}
