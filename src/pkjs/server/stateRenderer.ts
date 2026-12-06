import { TILE_SIZE, getTile, worldPixel } from './osm.js';
import {
  fetchRoute,
  findNextStep,
  bearingTo,
  routeProgress,
  type RouteResult,
  type RouteStep,
} from './routing.js';
import { renderMap } from './renderer.js';
import { trackOccupancy } from './track-occupancy.js';
import { quantizeToPebble, quantizeToPebble2Bit } from './pebble-palette.js';

let lastBearing: number | undefined;

export const USER_Y_OFFSET = 0.85;

export interface MapState {
  currentPos: { lat: number; lng: number };
  preview?: { lat: number; lng: number; token: number };
  bearing?: number;
  smoothedHeading?: number;
  rotationStrategy?: 'route' | 'heading';
  origin?: { lat: number; lng: number };
  dest?: { lat: number; lng: number };
  zoom: number;
  mode: string;
  width: number;
  height: number;
  rotationMode: boolean;
  trackSegments?: [number, number][][];
  trackCanConnect?: boolean;
  brightness?: number;
  mapContrast?: boolean;
}

export interface RenderOutput {
  pixels: Uint8Array;
  tilesComplete: boolean;
  trackOccupancy: number;
  route?: RouteResult;
  nextStep?: {
    step: RouteStep;
    remainingDist: number;
  };
}

export async function renderForState(
  s: MapState,
  existingRoute?: RouteResult,
  isBw: boolean = false,
  userVerticalOffset: number = USER_Y_OFFSET,
): Promise<RenderOutput> {
  let center = s.preview || s.currentPos || s.origin;

  const route =
    s.preview ? undefined : existingRoute ??
    (s.dest && s.origin ? ((await fetchRoute(s.origin, s.dest, s.mode)) ?? undefined) : undefined);

  let nextStep: { step: RouteStep; remainingDist: number } | undefined;
  if (route && s.currentPos) {
    const ns = findNextStep(route, s.currentPos);
    if (ns) nextStep = ns;
  }

  if (s.bearing != null) {
    lastBearing = s.bearing;
  }

  let mapRotation: number | undefined;
  if (!s.preview && s.rotationMode && s.rotationStrategy === 'heading') {
    if (s.smoothedHeading != null) mapRotation = -s.smoothedHeading;
  } else if (!s.preview && s.rotationMode) {
    if (nextStep && s.currentPos) {
      mapRotation = -bearingTo(s.currentPos, nextStep.step.location);
    } else if (s.bearing != null) {
      mapRotation = -s.bearing;
    } else if (lastBearing != null) {
      mapRotation = -lastBearing;
    }
  }

  const outUserOffsetY = mapRotation != null ? s.width * userVerticalOffset : undefined;

  let renderW = s.width,
    renderH = s.height;
  if (mapRotation != null) {
    const cosA = Math.abs(Math.cos((mapRotation * Math.PI) / 180));
    const sinA = Math.abs(Math.sin((mapRotation * Math.PI) / 180));
    const maxDY =
      outUserOffsetY != null ? Math.max(outUserOffsetY, s.height - outUserOffsetY) : s.height / 2;
    renderW = Math.ceil(s.width * cosA + 2 * maxDY * sinA) + 1;
    renderH = Math.ceil(s.width * sinA + 2 * maxDY * cosA) + 1;
  }

  const centerPx = worldPixel(center.lat, center.lng, s.zoom);
  const vl = centerPx.wx - renderW / 2;
  const vt = centerPx.wy - renderH / 2;

  const tileMax = 2 ** s.zoom - 1;
  const tx0 = Math.max(0, Math.min(tileMax, Math.floor(vl / TILE_SIZE)));
  const ty0 = Math.max(0, Math.min(tileMax, Math.floor(vt / TILE_SIZE)));
  const tx1 = Math.max(0, Math.min(tileMax, Math.floor((vl + renderW - 1) / TILE_SIZE)));
  const ty1 = Math.max(0, Math.min(tileMax, Math.floor((vt + renderH - 1) / TILE_SIZE)));

  const tilePromises: Promise<{ tx: number; ty: number; buffer: Uint8Array } | null>[] = [];
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      tilePromises.push(
        getTile(s.zoom, tx, ty).then((buf) => (buf ? { tx, ty, buffer: buf } : null)),
      );
    }
  }
  const tileResults = await Promise.all(tilePromises);
  const tiles = tileResults.filter(
    (t): t is { tx: number; ty: number; buffer: Uint8Array } => t !== null,
  );

  let renderRoute = route;
  if (route && s.currentPos) {
    const prog = routeProgress(route.coordinates, s.currentPos);
    if (prog.segIdx >= 0) {
      const ahead = route.coordinates.slice(prog.segIdx + 1);
      ahead.unshift([s.currentPos.lng, s.currentPos.lat]);
      if (ahead.length >= 2) {
        renderRoute = {
          ...route,
          coordinates: ahead,
          distance: route.distance - prog.cumDist,
          duration: route.duration * ((route.distance - prog.cumDist) / route.distance),
        };
      }
    }
  }

  // Extend only the displayed current walking segment to the displayed GPS
  // position. Keep the filtered history untouched for later observations.
  const displayTrack = s.trackSegments?.map((segment) => segment.slice());
  if (s.mode === 'walking' && s.trackCanConnect && displayTrack && displayTrack.length && s.currentPos) {
    const lastSegment = displayTrack[displayTrack.length - 1];
    if (lastSegment.length) lastSegment.push([s.currentPos.lng, s.currentPos.lat]);
  }

  let tilesComplete = tileResults.every((tile) => tile !== null);
  const rgba = renderMap({
    width: renderW,
    height: renderH,
    outputWidth: mapRotation != null ? s.width : undefined,
    outputHeight: mapRotation != null ? s.height : undefined,
    outputUserOffsetY: outUserOffsetY,
    zoom: s.zoom,
    center,
    start: s.preview ? undefined : s.origin,
    dest: s.preview || s.dest,
    currentPos: s.preview ? undefined : s.currentPos,
    bearing: s.bearing,
    route: renderRoute,
    trackSegments: s.preview ? undefined : displayTrack,
    tiles,
    onTileError: () => { tilesComplete = false; },
    userOffsetY: renderH / 2,
    rotation: mapRotation,
    isBw: isBw,
    mapContrast: s.mapContrast,
  });

  const pixels = isBw
    ? quantizeToPebble2Bit(rgba, s.width, s.height, s.brightness).pixels
    : quantizeToPebble(rgba, s.width, s.height).pixels;

  return {
    pixels,
    tilesComplete,
    trackOccupancy: trackOccupancy(displayTrack, center, s.zoom, s.width, s.height, mapRotation, outUserOffsetY),
    route,
    nextStep,
  };
}
