import { haversine } from './server/routing';

type Point = { lat: number; lng: number; time: number };
export type TrackSegments = [number, number][][];

// Display-only GPS filtering, adapted from AndroidTokaidoNakasendoWalker.
// Keep runs separate after GPS gaps, implausible jumps or non-walking modes.
export class WalkTrack {
  private segments: TrackSegments = [];
  private last?: Point;
  private smooth?: Point;
  private pending: Point[] = [];
  private walking = false;
  private enabled = false;
  private count = 0;
  private readonly maxPoints = 1200;
  private lastReceiptTime?: number;
  private lastSourceTime?: number;
  private lastClockTime?: number;

  public setEnabled(enabled: boolean): void {
    if (enabled !== this.enabled) {
      this.enabled = enabled;
      this.resetCurrentSegment();
    }
  }

  private resetCurrentSegment(): void {
    this.last = undefined;
    this.smooth = undefined;
    this.pending = [];
    this.lastReceiptTime = undefined;
    this.lastSourceTime = undefined;
    this.lastClockTime = undefined;
  }

  public setMode(mode: string | undefined): void {
    const walking = mode === 'walking';
    if (walking !== this.walking) {
      this.resetCurrentSegment();
      this.walking = walking;
    }
  }

  public update(pos: GeolocationPosition, mode: string | undefined): void {
    this.setMode(mode);
    if (!this.enabled || !this.walking) return;
    const c = pos.coords;
    if (!c || typeof c.latitude !== 'number' || typeof c.longitude !== 'number' || !isFinite(c.latitude) || !isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180) return;

    // Some providers omit accuracy or timestamps. Missing metadata should not
    // silently prevent the trail from ever starting. Clearly poor fixes are
    // still rejected; jumps are also guarded below by the movement filter.
    const accuracy = typeof c.accuracy === 'number' && isFinite(c.accuracy) && c.accuracy >= 0 ? c.accuracy : undefined;
    if (accuracy !== undefined && accuracy > 100) return;
    const receipt = Date.now();
    const sourceTime = typeof pos.timestamp === 'number' && isFinite(pos.timestamp) && pos.timestamp > 0 ? pos.timestamp : undefined;
    let time: number;
    if (!this.last) {
      time = sourceTime !== undefined ? sourceTime : receipt;
    } else if (sourceTime !== undefined && this.lastSourceTime !== undefined && sourceTime > this.lastSourceTime) {
      time = (this.lastClockTime ?? this.last.time) + (sourceTime - this.lastSourceTime);
    } else {
      // A repeated provider timestamp is not proof that the coordinates are
      // unchanged. Use receipt time for changed samples; discard duplicates.
      if (c.latitude === this.last.lat && c.longitude === this.last.lng) return;
      time = (this.lastClockTime ?? this.last.time) + Math.max(1000, receipt - (this.lastReceiptTime ?? receipt));
    }
    this.lastReceiptTime = receipt;
    this.lastSourceTime = sourceTime;
    this.lastClockTime = time;
    const point: Point = { lat: c.latitude, lng: c.longitude, time };
    if (!this.last) return this.start(point);
    const elapsed = (point.time - this.last.time) / 1000;
    if (elapsed <= 0) return;
    const dist = haversine(this.last.lat, this.last.lng, point.lat, point.lng);
    if (elapsed >= 300 && dist >= 100) return this.start(point);
    const speed = dist / elapsed;
    if (speed > 3 && !(speed <= 4 && accuracy !== undefined && accuracy <= 25)) {
      // Re-anchor only after several coherent fixes, never drawing a line to
      // a suspicious location. This also allows recovery after a GPS jump.
      const tail = this.pending[this.pending.length - 1];
      if (tail && (point.time <= tail.time || haversine(tail.lat, tail.lng, point.lat, point.lng) > 65)) this.pending = [];
      this.pending.push(point);
      // Keep the first sample so frequent fixes can span 20 seconds too.
      if (this.pending.length > 3) this.pending.splice(1, 1);
      if (this.pending.length >= 3 && point.time - this.pending[0].time >= 20000) this.start(point);
      return;
    }
    this.pending = [];
    this.last = point;
    const previous = this.smooth!;
    this.smooth = { lat: previous.lat * 0.35 + point.lat * 0.65, lng: previous.lng * 0.35 + point.lng * 0.65, time: point.time };
    this.add(this.smooth);
  }

  public hasCurrentSegment(): boolean {
    return this.enabled && this.walking && this.last !== undefined;
  }

  public getSegments(): TrackSegments {
    return this.enabled && this.walking ? this.segments.map((segment) => segment.slice()) : [];
  }

  private start(point: Point): void {
    this.last = point;
    this.smooth = point;
    this.pending = [];
    this.segments.push([]);
    this.add(point);
  }

  private add(point: Point): void {
    this.segments[this.segments.length - 1].push([point.lng, point.lat]);
    this.count++;
    while (this.count > this.maxPoints) {
      this.segments[0].shift();
      this.count--;
      if (!this.segments[0].length) this.segments.shift();
    }
  }
}
