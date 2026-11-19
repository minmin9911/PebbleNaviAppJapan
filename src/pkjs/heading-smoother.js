"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HeadingSmoother = void 0;
/** Smooth directions on a circle: e.g. 359° and 1° remain near north. */
var HeadingSmoother = /** @class */ (function () {
    function HeadingSmoother() {
    }
    /** Ignore invalid headings and hold last direction at very low reported speed. */
    HeadingSmoother.prototype.update = function (heading, speed) {
        if (heading == null || !isFinite(heading) || heading < 0 || heading >= 360 ||
            (speed != null && isFinite(speed) && speed < 0.5))
            return this.get();
        var angle = heading * Math.PI / 180;
        var nx = Math.cos(angle), ny = Math.sin(angle);
        if (this.x === undefined || this.y === undefined) {
            this.x = nx;
            this.y = ny;
        }
        else {
            this.x = this.x * 0.65 + nx * 0.35;
            this.y = this.y * 0.65 + ny * 0.35;
        }
        return this.get();
    };
    HeadingSmoother.prototype.get = function () {
        if (this.x === undefined || this.y === undefined)
            return undefined;
        return (Math.atan2(this.y, this.x) * 180 / Math.PI + 360) % 360;
    };
    return HeadingSmoother;
}());
exports.HeadingSmoother = HeadingSmoother;
