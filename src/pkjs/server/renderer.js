"use strict";
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.enhanceBaseMap = enhanceBaseMap;
exports.renderMap = renderMap;
var upng_js_1 = __importDefault(require("upng-js"));
var osm_js_1 = require("./osm.js");
function fillRect(buf, w, h, x, y, rw, rh, cr, cg, cb) {
    var x0 = Math.max(0, x);
    var y0 = Math.max(0, y);
    var x1 = Math.min(w, x + rw);
    var y1 = Math.min(h, y + rh);
    for (var row = y0; row < y1; row++) {
        for (var col = x0; col < x1; col++) {
            var idx = (row * w + col) * 4;
            buf[idx] = cr;
            buf[idx + 1] = cg;
            buf[idx + 2] = cb;
            buf[idx + 3] = 255;
        }
    }
}
function setPixel(buf, w, h, x, y, cr, cg, cb) {
    if (x < 0 || x >= w || y < 0 || y >= h)
        return;
    var idx = (y * w + x) * 4;
    buf[idx] = cr;
    buf[idx + 1] = cg;
    buf[idx + 2] = cb;
    buf[idx + 3] = 255;
}
function drawThickLine(buf, w, h, x0, y0, x1, y1, cr, cg, cb, thickness) {
    var half = Math.floor(thickness / 2);
    var dx = Math.abs(x1 - x0);
    var dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1;
    var sy = y0 < y1 ? 1 : -1;
    var err = dx + dy;
    var cx = Math.round(x0);
    var cy = Math.round(y0);
    var ex = Math.round(x1);
    var ey = Math.round(y1);
    while (true) {
        for (var cy2 = -half; cy2 <= half; cy2++) {
            for (var cx2 = -half; cx2 <= half; cx2++) {
                if (cx2 * cx2 + cy2 * cy2 <= half * half) {
                    setPixel(buf, w, h, cx + cx2, cy + cy2, cr, cg, cb);
                }
            }
        }
        if (cx === ex && cy === ey)
            break;
        var e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            cx += sx;
        }
        if (e2 <= dx) {
            err += dx;
            cy += sy;
        }
    }
}
function drawPolyline(buf, w, h, coords, zoom, vl, vt, cr, cg, cb, thickness) {
    if (coords.length < 2)
        return;
    var _a = coords[0], plng = _a[0], plat = _a[1];
    var pp = (0, osm_js_1.worldPixel)(plat, plng, zoom);
    var px = Math.round(pp.wx - vl);
    var py = Math.round(pp.wy - vt);
    for (var i = 1; i < coords.length; i++) {
        var _b = coords[i], lng = _b[0], lat = _b[1];
        var p = (0, osm_js_1.worldPixel)(lat, lng, zoom);
        var x = Math.round(p.wx - vl);
        var y = Math.round(p.wy - vt);
        // Clip to the viewport before rasterizing: a crossing line can have both
        // endpoints outside, and raw GPS jumps may otherwise be millions of pixels.
        var margin = Math.floor(thickness / 2);
        var dx = x - px, dy = y - py;
        var edges = [-dx, dx, -dy, dy];
        var q = [px + margin, w - 1 + margin - px, py + margin, h - 1 + margin - py];
        var lo = 0, hi = 1;
        var visible = true;
        for (var side = 0; side < 4; side++) {
            if (edges[side] === 0) {
                if (q[side] < 0) {
                    visible = false;
                    break;
                }
            }
            else {
                var t = q[side] / edges[side];
                if (edges[side] < 0)
                    lo = Math.max(lo, t);
                else
                    hi = Math.min(hi, t);
                if (lo > hi) {
                    visible = false;
                    break;
                }
            }
        }
        if (visible) {
            drawThickLine(buf, w, h, Math.round(px + lo * dx), Math.round(py + lo * dy), Math.round(px + hi * dx), Math.round(py + hi * dy), cr, cg, cb, thickness);
        }
        px = x;
        py = y;
    }
}
function drawFilledCircle(buf, w, h, cx, cy, radius, cr, cg, cb) {
    var r = Math.round(radius);
    for (var y = -r; y <= r; y++) {
        for (var x = -r; x <= r; x++) {
            if (x * x + y * y <= r * r) {
                setPixel(buf, w, h, Math.round(cx + x), Math.round(cy + y), cr, cg, cb);
            }
        }
    }
}
function drawCircleOutline(buf, w, h, cx, cy, radius, cr, cg, cb) {
    var r = Math.round(radius);
    for (var y = -r; y <= r; y++) {
        for (var x = -r; x <= r; x++) {
            var dist = Math.round(Math.sqrt(x * x + y * y));
            if (dist === r || dist === r - 1) {
                setPixel(buf, w, h, Math.round(cx + x), Math.round(cy + y), cr, cg, cb);
            }
        }
    }
}
function drawFilledDiamond(buf, w, h, cx, cy, size, cr, cg, cb) {
    var s = Math.round(size);
    for (var dy = -s; dy <= s; dy++) {
        var halfW = s - Math.abs(dy);
        for (var dx = -halfW; dx <= halfW; dx++) {
            setPixel(buf, w, h, Math.round(cx + dx), Math.round(cy + dy), cr, cg, cb);
        }
    }
}
function drawDiamondOutline(buf, w, h, cx, cy, size, cr, cg, cb) {
    var s = Math.round(size);
    for (var dy = -s; dy <= s; dy++) {
        var halfW = s - Math.abs(dy);
        var outerW = halfW;
        var innerW = halfW - 1;
        setPixel(buf, w, h, Math.round(cx + outerW), Math.round(cy + dy), cr, cg, cb);
        setPixel(buf, w, h, Math.round(cx - outerW), Math.round(cy + dy), cr, cg, cb);
        if (innerW >= 0) {
            setPixel(buf, w, h, Math.round(cx + innerW), Math.round(cy + dy), cr, cg, cb);
            setPixel(buf, w, h, Math.round(cx - innerW), Math.round(cy + dy), cr, cg, cb);
        }
    }
}
function drawArrow(buf, w, h, cx, cy, angle, cr, cg, cb) {
    var cosA = Math.cos(angle);
    var sinA = Math.sin(angle);
    var tip = 15;
    var back = 9;
    var wing = 9;
    var pts = [
        [0, -tip],
        [-wing, back],
        [0, 5],
        [wing, back],
    ];
    var rotated = pts.map(function (_a) {
        var px = _a[0], py = _a[1];
        return [Math.round(cx + px * cosA - py * sinA), Math.round(cy + px * sinA + py * cosA)];
    });
    var minY = Math.min.apply(Math, rotated.map(function (p) { return p[1]; }));
    var maxY = Math.max.apply(Math, rotated.map(function (p) { return p[1]; }));
    var minX = Math.min.apply(Math, rotated.map(function (p) { return p[0]; }));
    var maxX = Math.max.apply(Math, rotated.map(function (p) { return p[0]; }));
    for (var y = minY; y <= maxY; y++) {
        for (var x = minX; x <= maxX; x++) {
            if (pointInTriangle(x, y, rotated[0], rotated[1], rotated[2]) ||
                pointInTriangle(x, y, rotated[0], rotated[2], rotated[3])) {
                setPixel(buf, w, h, x, y, cr, cg, cb);
            }
        }
    }
}
function pointInTriangle(px, py, a, b, c) {
    var d1 = sign(px, py, a, b);
    var d2 = sign(px, py, b, c);
    var d3 = sign(px, py, c, a);
    var hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    var hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
}
function sign(px, py, a, b) {
    return (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
}
function markerPixel(lat, lng, zoom, vl, vt) {
    var p = (0, osm_js_1.worldPixel)(lat, lng, zoom);
    return { x: p.wx - vl, y: p.wy - vt };
}
/** Enhance only the base map, before drawing routes and markers. */
function enhanceBaseMap(buf, width, height) {
    var luminance = new Uint8Array(width * height);
    for (var i = 0; i < luminance.length; i++) {
        var p = i * 4;
        luminance[i] = Math.round(0.299 * buf[p] + 0.587 * buf[p + 1] + 0.114 * buf[p + 2]);
    }
    // Detect boundaries from the original colors before applying the contrast curve.
    var categories = new Uint8Array(width * height);
    var boundary = new Uint8Array(width * height);
    var buildingColors = [[217, 208, 201], [196, 182, 171], [248, 224, 210]];
    var roadColors = [[254, 254, 254], [247, 250, 191], [249, 132, 119]];
    var distance = function (a, b) {
        var p = a * 4, q = b * 4;
        return Math.max(Math.abs(buf[p] - buf[q]), Math.abs(buf[p + 1] - buf[q + 1]), Math.abs(buf[p + 2] - buf[q + 2]));
    };
    var matches = function (i, colors, tolerance) {
        var p = i * 4;
        return colors.some(function (color) { return Math.max(Math.abs(buf[p] - color[0]), Math.abs(buf[p + 1] - color[1]), Math.abs(buf[p + 2] - color[2])) <= tolerance; });
    };
    for (var i = 0; i < categories.length; i++) {
        categories[i] = matches(i, roadColors, 7) ? 1 : matches(i, buildingColors, 9) ? 2 : 0;
    }
    for (var _i = 0, _a = [[1, 0], [-1, 0], [0, 1], [0, -1]]; _i < _a.length; _i++) {
        var _b = _a[_i], dx = _b[0], dy = _b[1];
        var candidates = new Uint8Array(width * height);
        for (var y = 2; y < height - 2; y++) {
            for (var x = 2; x < width - 2; x++) {
                var i = y * width + x, outside = i + dx + dy * width, p = outside * 4;
                if (!categories[i] || (Math.min(buf[p], buf[p + 1], buf[p + 2]) < 150 && categories[outside] !== 1))
                    continue;
                if (distance(i, outside) < 11)
                    continue;
                if (distance(i, i - dx - dy * width) <= 12 && distance(i, i - 2 * dx - 2 * dy * width) <= 12)
                    candidates[i] = 1;
            }
        }
        for (var y = 4; y < height - 4; y++) {
            for (var x = 4; x < width - 4; x++) {
                var i = y * width + x;
                if (!candidates[i])
                    continue;
                var adjoining = 0;
                for (var _c = 0, _d = [-2, -1, 1, 2]; _c < _d.length; _c++) {
                    var step = _d[_c];
                    for (var _e = 0, _f = [-1, 0, 1]; _e < _f.length; _e++) {
                        var shift = _f[_e];
                        if (candidates[(y + step * dx + shift * dy) * width + x + step * dy + shift * dx]) {
                            adjoining++;
                            break;
                        }
                    }
                }
                if (adjoining < 3)
                    continue;
                var outside = i + dx + dy * width, p = i * 4, q = outside * 4;
                if (categories[i] === 1 && Math.min(buf[q], buf[q + 1], buf[q + 2]) >= 150 &&
                    buf[q] + buf[q + 1] + buf[q + 2] < buf[p] + buf[p + 1] + buf[p + 2]) {
                    boundary[outside] = 1;
                }
                else {
                    boundary[i] = 1;
                }
            }
        }
    }
    for (var y = 0; y < height; y++) {
        for (var x = 0; x < width; x++) {
            var i = y * width + x, p = i * 4, light = luminance[i];
            // Darken the darker side of map edges; leave uniform background alone.
            var edge = 0;
            if (x > 0)
                edge = Math.max(edge, luminance[i - 1] - light);
            if (x + 1 < width)
                edge = Math.max(edge, luminance[i + 1] - light);
            if (y > 0)
                edge = Math.max(edge, luminance[i - width] - light);
            if (y + 1 < height)
                edge = Math.max(edge, luminance[i + width] - light);
            var darken = edge > 12 ? Math.min(55, Math.round(edge * 0.65)) : 0;
            for (var c = 0; c < 3; c++) {
                var adjusted = Math.max(0, Math.min(255, Math.round((buf[p + c] - 128) * 1.18 + 128) - darken));
                buf[p + c] = boundary[i] ? Math.min(adjusted, 127) : adjusted;
            }
        }
    }
}
function renderMapNormal(input) {
    var _a;
    var width = input.width, height = input.height;
    var buf = new Uint8Array(width * height * 4);
    fillRect(buf, width, height, 0, 0, width, height, 0xf8, 0xf8, 0xf8);
    var center = (0, osm_js_1.worldPixel)(input.center.lat, input.center.lng, input.zoom);
    var offsetX = width / 2;
    var offsetY = (_a = input.userOffsetY) !== null && _a !== void 0 ? _a : height / 2;
    var vl = center.wx - offsetX;
    var vt = center.wy - offsetY;
    for (var _i = 0, _b = input.tiles; _i < _b.length; _i++) {
        var tile = _b[_i];
        try {
            var decoded = upng_js_1.default.decode(tile.buffer.buffer);
            var rgbaArr = upng_js_1.default.toRGBA8(decoded)[0];
            var rgba = new Uint8Array(rgbaArr);
            var tileX = tile.tx * osm_js_1.TILE_SIZE;
            var tileY = tile.ty * osm_js_1.TILE_SIZE;
            var screenX_1 = Math.round(tileX - vl);
            var screenY_1 = Math.round(tileY - vt);
            for (var ty = 0; ty < osm_js_1.TILE_SIZE; ty++) {
                for (var tx = 0; tx < osm_js_1.TILE_SIZE; tx++) {
                    var sx = screenX_1 + tx;
                    var sy = screenY_1 + ty;
                    if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
                        var srcIdx = (ty * osm_js_1.TILE_SIZE + tx) * 4;
                        var dstIdx = (sy * width + sx) * 4;
                        buf[dstIdx] = rgba[srcIdx];
                        buf[dstIdx + 1] = rgba[srcIdx + 1];
                        buf[dstIdx + 2] = rgba[srcIdx + 2];
                        buf[dstIdx + 3] = 255;
                    }
                }
            }
        }
        catch (_c) {
            if (input.onTileError)
                input.onTileError();
        }
    }
    if (input.mapContrast)
        enhanceBaseMap(buf, width, height);
    if (input.trackSegments) {
        for (var _d = 0, _e = input.trackSegments; _d < _e.length; _d++) {
            var segment = _e[_d];
            // The upcoming route is drawn afterwards and remains clearly visible.
            drawPolyline(buf, width, height, segment, input.zoom, vl, vt, input.isBw ? 0 : 255, 0, 0, 2);
        }
    }
    if (input.route) {
        var coords = input.route.coordinates;
        if (coords.length > 0) {
            drawPolyline(buf, width, height, coords, input.zoom, vl, vt, 255, 255, 255, 6);
            if (input.isBw) {
                drawPolyline(buf, width, height, coords, input.zoom, vl, vt, 0, 0, 0, 4);
            }
            else {
                drawPolyline(buf, width, height, coords, input.zoom, vl, vt, 51, 102, 255, 4);
            }
        }
    }
    if (input.start) {
        var origin_1 = markerPixel(input.start.lat, input.start.lng, input.zoom, vl, vt);
        drawCircleOutline(buf, width, height, origin_1.x, origin_1.y, 6, 255, 255, 255);
        drawFilledCircle(buf, width, height, origin_1.x, origin_1.y, 5, 34, 204, 102);
        drawCircleOutline(buf, width, height, origin_1.x, origin_1.y, 5, 255, 255, 255);
    }
    if (input.dest) {
        var d = markerPixel(input.dest.lat, input.dest.lng, input.zoom, vl, vt);
        drawDiamondOutline(buf, width, height, d.x, d.y, 8, 255, 255, 255);
        drawFilledDiamond(buf, width, height, d.x, d.y, 7, 255, 51, 51);
        drawDiamondOutline(buf, width, height, d.x, d.y, 7, 255, 255, 255);
    }
    if (input.currentPos) {
        var p = markerPixel(input.currentPos.lat, input.currentPos.lng, input.zoom, vl, vt);
        if (input.bearing != null) {
            drawArrow(buf, width, height, p.x, p.y, (input.bearing * Math.PI) / 180, 0x00, 0xcc, 0xff);
            var halfArrow = 9;
            for (var dy = -halfArrow; dy <= halfArrow; dy++) {
                for (var dx = -halfArrow; dx <= halfArrow; dx++) {
                    if (Math.abs(dx) <= halfArrow - Math.abs(dy) &&
                        (Math.abs(dx) <= 1 || Math.abs(dy) <= 1)) {
                        var nx = Math.round(p.x + dx);
                        var ny = Math.round(p.y + dy);
                        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                            var idx = (ny * width + nx) * 4;
                            if (buf[idx] === 0xf8 && buf[idx + 1] === 0xf8 && buf[idx + 2] === 0xf8) {
                                setPixel(buf, width, height, nx, ny, 0xff, 0xcc, 0x00);
                            }
                        }
                    }
                }
            }
        }
        else {
            drawFilledCircle(buf, width, height, p.x, p.y, 5, 0, 0xcc, 0xff);
            drawCircleOutline(buf, width, height, p.x, p.y, 5, 0, 0, 0);
        }
    }
    return buf;
}
function renderMapRotated(input) {
    var _a, _b, _c;
    var outW = (_a = input.outputWidth) !== null && _a !== void 0 ? _a : input.width;
    var outH = (_b = input.outputHeight) !== null && _b !== void 0 ? _b : input.height;
    var rotRad = (input.rotation * Math.PI) / 180;
    var cosA = Math.abs(Math.cos(rotRad));
    var sinA = Math.abs(Math.sin(rotRad));
    var outCY = (_c = input.outputUserOffsetY) !== null && _c !== void 0 ? _c : outH / 2;
    var maxDY = input.outputUserOffsetY != null
        ? Math.max(input.outputUserOffsetY, outH - input.outputUserOffsetY)
        : outH / 2;
    var expW = Math.ceil(outW * cosA + 2 * maxDY * sinA) + 1;
    var expH = Math.ceil(outW * sinA + 2 * maxDY * cosA) + 1;
    var unrotated = renderMapNormal(__assign(__assign({}, input), { width: expW, height: expH, userOffsetY: expH / 2, rotation: undefined }));
    var cosR = Math.cos(rotRad);
    var sinR = Math.sin(rotRad);
    var expCX = expW / 2;
    var expCY = expH / 2;
    var outCX = outW / 2;
    var buf = new Uint8Array(outW * outH * 4);
    var bgR = 0xf8, bgG = 0xf8, bgB = 0xf8;
    for (var y = 0; y < outH; y++) {
        for (var x = 0; x < outW; x++) {
            var dx = x - outCX;
            var dy = y - outCY;
            var sx = Math.round(expCX + dx * cosR + dy * sinR);
            var sy = Math.round(expCY - dx * sinR + dy * cosR);
            var dstIdx = (y * outW + x) * 4;
            if (sx >= 0 && sx < expW && sy >= 0 && sy < expH) {
                var srcIdx = (sy * expW + sx) * 4;
                buf[dstIdx] = unrotated[srcIdx];
                buf[dstIdx + 1] = unrotated[srcIdx + 1];
                buf[dstIdx + 2] = unrotated[srcIdx + 2];
                buf[dstIdx + 3] = 255;
            }
            else {
                buf[dstIdx] = bgR;
                buf[dstIdx + 1] = bgG;
                buf[dstIdx + 2] = bgB;
                buf[dstIdx + 3] = 255;
            }
        }
    }
    return buf;
}
function renderMap(input) {
    if (input.rotation != null) {
        return renderMapRotated(input);
    }
    return renderMapNormal(input);
}
