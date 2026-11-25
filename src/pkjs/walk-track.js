"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WalkTrack = void 0;
var routing_1 = require("./server/routing");
// Display-only GPS filtering, adapted from AndroidTokaidoNakasendoWalker.
// Keep runs separate after GPS gaps, implausible jumps or non-walking modes.
var WalkTrack = /** @class */ (function () {
    function WalkTrack() {
        this.segments = [];
        this.pending = [];
        this.walking = false;
        this.enabled = false;
        this.count = 0;
        this.maxPoints = 1200;
    }
    WalkTrack.prototype.setEnabled = function (enabled) {
        if (enabled !== this.enabled) {
            this.enabled = enabled;
            this.resetCurrentSegment();
        }
    };
    WalkTrack.prototype.resetCurrentSegment = function () {
        this.last = undefined;
        this.smooth = undefined;
        this.pending = [];
        this.lastReceiptTime = undefined;
        this.lastSourceTime = undefined;
        this.lastClockTime = undefined;
    };
    WalkTrack.prototype.setMode = function (mode) {
        var walking = mode === 'walking';
        if (walking !== this.walking) {
            this.resetCurrentSegment();
            this.walking = walking;
        }
    };
    WalkTrack.prototype.update = function (pos, mode) {
        var _a, _b, _c;
        this.setMode(mode);
        if (!this.enabled || !this.walking)
            return;
        var c = pos.coords;
        if (!c || typeof c.latitude !== 'number' || typeof c.longitude !== 'number' || !isFinite(c.latitude) || !isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180)
            return;
        // Some providers omit accuracy or timestamps. Missing metadata should not
        // silently prevent the trail from ever starting. Clearly poor fixes are
        // still rejected; jumps are also guarded below by the movement filter.
        var accuracy = typeof c.accuracy === 'number' && isFinite(c.accuracy) && c.accuracy >= 0 ? c.accuracy : undefined;
        if (accuracy !== undefined && accuracy > 100)
            return;
        var receipt = Date.now();
        var sourceTime = typeof pos.timestamp === 'number' && isFinite(pos.timestamp) && pos.timestamp > 0 ? pos.timestamp : undefined;
        var time;
        if (!this.last) {
            time = sourceTime !== undefined ? sourceTime : receipt;
        }
        else if (sourceTime !== undefined && this.lastSourceTime !== undefined && sourceTime > this.lastSourceTime) {
            time = ((_a = this.lastClockTime) !== null && _a !== void 0 ? _a : this.last.time) + (sourceTime - this.lastSourceTime);
        }
        else {
            // A repeated provider timestamp is not proof that the coordinates are
            // unchanged. Use receipt time for changed samples; discard duplicates.
            if (c.latitude === this.last.lat && c.longitude === this.last.lng)
                return;
            time = ((_b = this.lastClockTime) !== null && _b !== void 0 ? _b : this.last.time) + Math.max(1000, receipt - ((_c = this.lastReceiptTime) !== null && _c !== void 0 ? _c : receipt));
        }
        this.lastReceiptTime = receipt;
        this.lastSourceTime = sourceTime;
        this.lastClockTime = time;
        var point = { lat: c.latitude, lng: c.longitude, time: time };
        if (!this.last)
            return this.start(point);
        var elapsed = (point.time - this.last.time) / 1000;
        if (elapsed <= 0)
            return;
        var dist = (0, routing_1.haversine)(this.last.lat, this.last.lng, point.lat, point.lng);
        if (elapsed >= 300 && dist >= 100)
            return this.start(point);
        var speed = dist / elapsed;
        if (speed > 3 && !(speed <= 4 && accuracy !== undefined && accuracy <= 25)) {
            // Re-anchor only after several coherent fixes, never drawing a line to
            // a suspicious location. This also allows recovery after a GPS jump.
            var tail = this.pending[this.pending.length - 1];
            if (tail && (point.time <= tail.time || (0, routing_1.haversine)(tail.lat, tail.lng, point.lat, point.lng) > 65))
                this.pending = [];
            this.pending.push(point);
            // Keep the first sample so frequent fixes can span 20 seconds too.
            if (this.pending.length > 3)
                this.pending.splice(1, 1);
            if (this.pending.length >= 3 && point.time - this.pending[0].time >= 20000)
                this.start(point);
            return;
        }
        this.pending = [];
        this.last = point;
        var previous = this.smooth;
        this.smooth = { lat: previous.lat * 0.35 + point.lat * 0.65, lng: previous.lng * 0.35 + point.lng * 0.65, time: point.time };
        this.add(this.smooth);
    };
    WalkTrack.prototype.hasCurrentSegment = function () {
        return this.enabled && this.walking && this.last !== undefined;
    };
    WalkTrack.prototype.getSegments = function () {
        return this.enabled && this.walking ? this.segments.map(function (segment) { return segment.slice(); }) : [];
    };
    WalkTrack.prototype.start = function (point) {
        this.last = point;
        this.smooth = point;
        this.pending = [];
        this.segments.push([]);
        this.add(point);
    };
    WalkTrack.prototype.add = function (point) {
        this.segments[this.segments.length - 1].push([point.lng, point.lat]);
        this.count++;
        while (this.count > this.maxPoints) {
            this.segments[0].shift();
            this.count--;
            if (!this.segments[0].length)
                this.segments.shift();
        }
    };
    return WalkTrack;
}());
exports.WalkTrack = WalkTrack;
