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
  private count = 0;
  private readonly maxPoints = 1200;

  public setMode(mode: string | undefined): void {
    const walking = mode === 'walking';
    if (walking !== this.walking) {
      this.last = undefined;
      this.smooth = undefined;
      this.pending = [];
      this.walking = walking;
    }
  }

  public update(pos: GeolocationPosition, mode: string | undefined): void {
    this.setMode(mode);
    if (!this.walking) return;
    const c = pos.coords;
    if (!isFinite(c.latitude) || !isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180 || !isFinite(c.accuracy) || c.accuracy < 0 || c.accuracy > 30 || !isFinite(pos.timestamp)) return;
    const point: Point = { lat: c.latitude, lng: c.longitude, time: pos.timestamp };
    if (!this.last) return this.start(point);
    const elapsed = (point.time - this.last.time) / 1000;
    if (elapsed <= 0) return;
    const dist = haversine(this.last.lat, this.last.lng, point.lat, point.lng);
    if (elapsed >= 300 && dist >= 100) return this.start(point);
    const speed = dist / elapsed;
    if (speed > 3 && !(speed <= 4 && c.accuracy <= 25)) {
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

  public getSegments(): TrackSegments {
    return this.walking ? this.segments.map((segment) => segment.slice()) : [];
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
