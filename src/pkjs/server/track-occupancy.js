"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maneuverCornerRects = maneuverCornerRects;
exports.trackOccupancy = trackOccupancy;
var osm_1 = require("./osm");
// Keep these rectangles in sync with draw_maneuver() in navigation.c.
function maneuverCornerRects(width, height) {
    var round2 = width === 260, round = width === 180;
    var left = round2 ? 30 : round ? 18 : 2;
    var top = round2 ? 64 : round ? 48 : 22;
    var right = round2 || round ? width - 54 - left : width - 78;
    var bottom = height - 62 - 48 - (round2 ? 30 : round ? 20 : 0) - 2;
    return [left, right, left, right].map(function (x, i) { return ({ x: x, y: i < 2 ? top : bottom, width: 54, height: 62 }); });
}
function intersects(a, b, rect) {
    // Expand the rectangle to include line thickness and rounding while the
    // bitmap is rotated. Liang-Barsky avoids sampling gaps on long segments.
    var minX = rect.x - 3, maxX = rect.x + rect.width + 3;
    var minY = rect.y - 3, maxY = rect.y + rect.height + 3;
    var dx = b.x - a.x, dy = b.y - a.y;
    var lo = 0, hi = 1;
    var p = [-dx, dx, -dy, dy];
    var q = [a.x - minX, maxX - a.x, a.y - minY, maxY - a.y];
    for (var i = 0; i < 4; i++) {
        if (p[i] === 0) {
            if (q[i] < 0)
                return false;
            continue;
        }
        var t = q[i] / p[i];
        if (p[i] < 0)
            lo = Math.max(lo, t);
        else
            hi = Math.min(hi, t);
        if (lo > hi)
            return false;
    }
    return true;
}
/** Four-bit mask: upper left, upper right, lower left, lower right. */
function trackOccupancy(segments, center, zoom, width, height, rotation, outputUserOffsetY) {
    if (!segments || !segments.length)
        return 0;
    var origin = (0, osm_1.worldPixel)(center.lat, center.lng, zoom);
    var theta = (rotation || 0) * Math.PI / 180;
    var cos = Math.cos(theta), sin = Math.sin(theta);
    var cy = rotation != null && rotation !== 0 ? (outputUserOffsetY !== null && outputUserOffsetY !== void 0 ? outputUserOffsetY : height / 2) : height / 2;
    var project = function (p) {
        var pixel = (0, osm_1.worldPixel)(p[1], p[0], zoom);
        var dx = pixel.wx - origin.wx, dy = pixel.wy - origin.wy;
        return { x: width / 2 + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
    };
    var rects = maneuverCornerRects(width, height);
    var mask = 0;
    for (var _i = 0, segments_1 = segments; _i < segments_1.length; _i++) {
        var segment = segments_1[_i];
        for (var i = 1; i < segment.length; i++) {
            var a = project(segment[i - 1]), b = project(segment[i]);
            for (var corner = 0; corner < 4; corner++) {
                if (!(mask & (1 << corner)) && intersects(a, b, rects[corner]))
                    mask |= 1 << corner;
            }
            if (mask === 15)
                return mask;
        }
    }
    return mask;
}
