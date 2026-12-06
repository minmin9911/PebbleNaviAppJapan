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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.MapHandler = exports.RouteMode = void 0;
var rxjs_1 = require("rxjs");
var stateRenderer_1 = require("./server/stateRenderer");
var routing_1 = require("./server/routing");
var helper_1 = require("./helper");
var test_data_1 = require("./test-data");
var japanese_1 = require("./japanese");
var walk_track_1 = require("./walk-track");
var heading_smoother_1 = require("./heading-smoother");
var DEFAULT_ZOOM = 16;
var DEFAULT_CHUNK = 2000;
exports.RouteMode = {
    WALKING: 0,
    CYCLING: 1,
    DRIVING: 2,
};
var ROUTE_MODE_NAMES = (_a = {},
    _a[exports.RouteMode.WALKING] = 'walking',
    _a[exports.RouteMode.CYCLING] = 'cycling',
    _a[exports.RouteMode.DRIVING] = 'driving',
    _a);
var MapHandler = /** @class */ (function () {
    function MapHandler(destroyApp) {
        var _this = this;
        this.chunk_size = DEFAULT_CHUNK;
        this.existingRoute = undefined;
        this.sending = false;
        this.rendering = false;
        this.pendingRender = false;
        this.destroyed = false;
        // AppMessage has a single outbox. Keep the newest guidance while an image
        // transfer is in progress and send it as soon as the outbox is free.
        this.guidanceSending = false;
        this.lastRecalc = 0;
        this.lastRenderTime = 0;
        this.lastRenderedState = null;
        this.isBw = false;
        this.rotationMode = false;
        this.rotationStrategy = 'route';
        this.track = new walk_track_1.WalkTrack();
        this.headingSmoother = new heading_smoother_1.HeadingSmoother();
        this.isEmulator = false;
        this.mapState = new rxjs_1.BehaviorSubject({});
        this.userVerticalOffset = undefined;
        this.lastVibrateStepKey = '';
        this.arrivalSamples = 0;
        this.arrived = false;
        this.arrivalTimestamp = 0;
        var info = Pebble.getActiveWatchInfo();
        var w = 144;
        var h = 168;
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
        if (test_data_1.ENABLE_LOGS)
            console.log('Platform=' + info.platform + ' model=' + info.model + ' size=' + w + 'x' + h);
        this.isEmulator = (info.model && info.model.indexOf('qemu') !== -1) || false;
        destroyApp.pipe((0, rxjs_1.take)(1)).subscribe(function () {
            _this.destroyed = true;
            if (_this.renderTimer !== undefined)
                clearTimeout(_this.renderTimer);
        });
        this.mapState
            .pipe((0, rxjs_1.takeUntil)(destroyApp), (0, rxjs_1.filter)(function (state) {
            return state.zoom !== undefined &&
                state.height !== undefined &&
                state.width !== undefined &&
                state.currentPos !== undefined &&
                state.mode !== undefined;
        }), (0, rxjs_1.map)(function (state) { return state; }), (0, rxjs_1.filter)(function () {
            if (!_this.rendering)
                return true;
            _this.pendingRender = true;
            return false;
        }), (0, rxjs_1.filter)(function (state) {
            var now = Date.now();
            var minUpdateSecs = (0, helper_1.loadMinimumUpdateTime)();
            var minUpdateTimeMs = minUpdateSecs * 1000;
            if (_this.lastRenderedState !== null && minUpdateTimeMs > 0) {
                var isManualAction = state.zoom !== _this.lastRenderedState.zoom ||
                    state.preview !== _this.lastRenderedState.preview ||
                    state.mode !== _this.lastRenderedState.mode ||
                    state.rotationMode !== _this.lastRenderedState.rotationMode ||
                    state.rotationStrategy !== _this.lastRenderedState.rotationStrategy ||
                    JSON.stringify(state.dest) !== JSON.stringify(_this.lastRenderedState.dest) ||
                    JSON.stringify(state.origin) !== JSON.stringify(_this.lastRenderedState.origin);
                if (!isManualAction) {
                    if (now - _this.lastRenderTime < minUpdateTimeMs) {
                        if (test_data_1.ENABLE_LOGS)
                            console.log('Throttling location update: ' +
                                (now - _this.lastRenderTime) +
                                'ms since last render');
                        _this.scheduleRender(minUpdateTimeMs - (now - _this.lastRenderTime));
                        return false;
                    }
                }
            }
            return true;
        }), (0, rxjs_1.tap)(function () {
            if (_this.renderTimer !== undefined)
                clearTimeout(_this.renderTimer);
            _this.renderTimer = undefined;
            _this.pendingRender = false;
            _this.rendering = true;
        }), (0, rxjs_1.tap)(function (state) {
            if (!state.preview && _this.existingRoute !== undefined &&
                state.currentPos !== undefined &&
                state.dest !== undefined) {
                var d = (0, routing_1.distanceToRoute)(state.currentPos.lat, state.currentPos.lng, _this.existingRoute.coordinates);
                if (d > _this.getRecalculationDistance() && _this.canRecalc()) {
                    console.log('Off route by ' + Math.round(d) + 'm, recalculating');
                    _this.existingRoute = undefined;
                    state.origin = state.currentPos;
                    _this.pendingGuidance = { dict: {
                            NAV_INFO_LINE1: '経路を再検索中', NAV_INFO_LINE2: '', ROUTE_ACTIVE: 0, NAV_MANEUVER: 0,
                        } };
                    _this.flushMessages();
                }
            }
        }), (0, rxjs_1.switchMap)(function (state) {
            if (test_data_1.ENABLE_LOGS) {
                console.time('renderForState');
                console.time('pipeline');
            }
            var stateWithBrightness = __assign(__assign({}, state), { brightness: (0, helper_1.loadBrightness)(), mapContrast: (0, helper_1.loadMapContrast)() });
            return (0, rxjs_1.from)((0, stateRenderer_1.renderForState)(stateWithBrightness, _this.existingRoute, _this.isBw, _this.userVerticalOffset)).pipe((0, rxjs_1.tap)(function () {
                if (test_data_1.ENABLE_LOGS)
                    console.timeEnd('renderForState');
            }), (0, rxjs_1.map)(function (output) { return ({ output: output, state: state }); }), (0, rxjs_1.catchError)(function (err) {
                console.error('Map render error:', err);
                _this.rendering = false;
                _this.reportPreviewFailure(state.preview);
                if (_this.pendingRender)
                    _this.scheduleRender(0);
                return rxjs_1.EMPTY;
            }));
        }), (0, rxjs_1.tap)(function () { return (_this.rendering = false); }), (0, rxjs_1.tap)(function (_a) {
            var output = _a.output, state = _a.state;
            _this.lastRenderTime = Date.now();
            _this.lastRenderedState = state;
            if (state.preview !== _this.mapState.value.preview ||
                state.dest !== _this.mapState.value.dest || state.origin !== _this.mapState.value.origin) {
                _this.pendingRender = true;
            }
            else if (state.preview) {
                _this.queueBitmap(output.pixels, output.trackOccupancy, state.preview, output.tilesComplete);
            }
            else {
                _this.onMapRendered(output, state.currentPos);
            }
            if (_this.pendingRender)
                _this.scheduleRender(0);
        }), (0, rxjs_1.catchError)(function (err) {
            console.error('Map pipeline error:', err);
            _this.rendering = false;
            return rxjs_1.EMPTY;
        }))
            .subscribe();
        // Set initial Data (load saved settings or use defaults)
        var saved = (0, helper_1.loadSettings)();
        this.track.setEnabled((0, helper_1.loadWalkTrackEnabled)());
        this.rotationMode = saved.rotationMode;
        this.rotationStrategy = saved.rotationStrategy === 'heading' ? 'heading' : 'route';
        this.mapState.next(__assign(__assign({}, this.mapState.value), { zoom: saved.zoom, mode: saved.mode, width: w, height: h, rotationMode: saved.rotationMode, rotationStrategy: this.rotationStrategy }));
    }
    MapHandler.prototype.scheduleRender = function (delay) {
        var _this = this;
        if (this.destroyed || this.renderTimer !== undefined)
            return;
        this.renderTimer = setTimeout(function () {
            _this.renderTimer = undefined;
            if (!_this.destroyed)
                _this.mapState.next(__assign({}, _this.mapState.value));
        }, Math.max(0, delay));
    };
    MapHandler.prototype.setChunkSize = function (size) {
        if (this.isEmulator)
            return;
        if (!(0, helper_1.loadExperimentalEnabled)())
            return;
        this.chunk_size = Math.max(DEFAULT_CHUNK, size - 128);
        if (test_data_1.ENABLE_LOGS)
            console.log('Chunk size set to', size);
    };
    MapHandler.prototype.onSettingsChanged = function () {
        this.track.setEnabled((0, helper_1.loadWalkTrackEnabled)());
        this.lastRenderTime = 0;
        this.lastRenderedState = null;
        var saved = (0, helper_1.loadSettings)();
        this.rotationMode = saved.rotationMode;
        this.rotationStrategy = saved.rotationStrategy === 'heading' ? 'heading' : 'route';
        this.mapState.next(__assign(__assign({}, this.mapState.value), { rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy, trackSegments: this.track.getSegments(), trackCanConnect: this.track.hasCurrentSegment() }));
    };
    MapHandler.prototype.getRouteMode = function () {
        var mode = this.mapState.value.mode;
        if (mode === 'walking')
            return 0;
        if (mode === 'cycling')
            return 1;
        return 2;
    };
    MapHandler.prototype.getRotationMode = function () {
        return !this.rotationMode ? 0 : this.rotationStrategy === 'heading' ? 2 : 1;
    };
    MapHandler.prototype.updatePosition = function (pos) {
        var _a;
        if (test_data_1.ENABLE_LOGS)
            console.info('updatePosition');
        this.track.update(pos, this.mapState.value.mode);
        var smoothedHeading = this.headingSmoother.update(pos.coords.heading, pos.coords.speed);
        var currentPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        var route = this.existingRoute;
        var destination = this.mapState.value.dest;
        if (route && destination && !this.arrived) {
            var accuracy = pos.coords.accuracy;
            var distance = (0, routing_1.haversine)(currentPos.lat, currentPos.lng, destination.lat, destination.lng);
            // Do not treat a low-quality fix as proof of arrival. Require two fixes
            // inside the arrival radius to reduce a single GPS jump triggering it.
            if (isFinite(accuracy) && accuracy <= 30 && distance <= 30) {
                if (isFinite(pos.timestamp) && pos.timestamp > this.arrivalTimestamp) {
                    this.arrivalTimestamp = pos.timestamp;
                    if (++this.arrivalSamples >= 2)
                        this.arrived = true;
                }
            }
            else {
                this.arrivalSamples = 0;
            }
        }
        if (route && this.mapState.value.dest) {
            var nextStep = (0, routing_1.findNextStep)(route, currentPos) || undefined;
            // Guidance is independent of map rendering and its minimum interval.
            this.sendRouteToWatch({ route: route, nextStep: nextStep }, currentPos);
        }
        this.mapState.next(__assign(__assign({}, this.mapState.value), { currentPos: currentPos, bearing: (_a = pos.coords.heading) !== null && _a !== void 0 ? _a : undefined, smoothedHeading: smoothedHeading, trackSegments: this.track.getSegments(), trackCanConnect: this.track.hasCurrentSegment() }));
    };
    MapHandler.prototype.showPreview = function (destination, token) {
        var state = this.mapState.value;
        if (!state.preview)
            this.previewZoom = state.zoom;
        this.mapState.next(__assign(__assign({}, state), { zoom: 17, preview: { lat: destination.lat, lng: destination.lng, token: token } }));
    };
    MapHandler.prototype.closePreview = function () {
        var _a;
        var state = this.mapState.value;
        if (!state.preview)
            return;
        var zoom = (_a = this.previewZoom) !== null && _a !== void 0 ? _a : state.zoom;
        this.previewZoom = undefined;
        this.mapState.next(__assign(__assign({}, state), { preview: undefined, zoom: zoom }));
    };
    MapHandler.prototype.selectRoute = function (destination) {
        var _a;
        if (test_data_1.ENABLE_LOGS)
            console.info('selectRoute');
        this.arrivalSamples = 0;
        this.arrived = false;
        this.arrivalTimestamp = 0;
        this.clearManeuver();
        this.lastVibrateStepKey = '';
        this.existingRoute = undefined;
        var state = this.mapState.value;
        var zoom = state.preview ? ((_a = this.previewZoom) !== null && _a !== void 0 ? _a : state.zoom) : state.zoom;
        this.previewZoom = undefined;
        this.mapState.next(__assign(__assign({}, state), { preview: undefined, zoom: zoom, dest: destination, origin: state.currentPos }));
    };
    MapHandler.prototype.getCurrentPosition = function () {
        return this.mapState.value.currentPos;
    };
    MapHandler.prototype.getRouteCoords = function () {
        var _a;
        return (_a = this.existingRoute) === null || _a === void 0 ? void 0 : _a.coordinates;
    };
    MapHandler.prototype.resetRoute = function () {
        if (test_data_1.ENABLE_LOGS)
            console.info('resetRoute');
        this.arrivalSamples = 0;
        this.arrived = false;
        this.arrivalTimestamp = 0;
        this.clearManeuver();
        this.lastVibrateStepKey = '';
        this.existingRoute = undefined;
        this.mapState.next(__assign(__assign({}, this.mapState.value), { dest: undefined, origin: undefined }));
    };
    MapHandler.prototype.setMode = function (mode) {
        console.log('setMode', mode);
        var name = ROUTE_MODE_NAMES[mode];
        if (name) {
            this.track.setMode(name);
            this.clearManeuver();
            this.existingRoute = undefined;
            this.mapState.next(__assign(__assign({}, this.mapState.value), { mode: name, trackSegments: this.track.getSegments(), trackCanConnect: this.track.hasCurrentSegment() }));
            var s = this.mapState.value;
            (0, helper_1.saveSettings)({ zoom: s.zoom, mode: name, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
        }
    };
    MapHandler.prototype.setRotationMode = function (value) {
        var selected = value === 1 || value === 2 ? value : 0;
        this.rotationMode = selected !== 0;
        if (selected !== 0)
            this.rotationStrategy = selected === 2 ? 'heading' : 'route';
        this.mapState.next(__assign(__assign({}, this.mapState.value), { rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy }));
        var s = this.mapState.value;
        (0, helper_1.saveSettings)({ zoom: s.zoom, mode: s.mode, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
    };
    MapHandler.prototype.zoom = function (zoom) {
        if (test_data_1.ENABLE_LOGS)
            console.info('zoom', zoom);
        var state = this.mapState.value;
        var newZoom = state.zoom ? state.zoom + zoom : DEFAULT_ZOOM;
        newZoom = Math.max(1, Math.min(18, newZoom));
        this.mapState.next(__assign(__assign({}, state), { zoom: newZoom }));
        if (!state.preview)
            (0, helper_1.saveSettings)({ zoom: newZoom, mode: state.mode, rotationMode: this.rotationMode, rotationStrategy: this.rotationStrategy });
    };
    MapHandler.prototype.clearManeuver = function () {
        this.pendingGuidance = { dict: { NAV_MANEUVER: 0, ARRIVED: 0 } };
        this.flushMessages();
    };
    MapHandler.prototype.canRecalc = function () {
        var now = Date.now();
        if (now - this.lastRecalc < 30000)
            return false;
        this.lastRecalc = now;
        return true;
    };
    MapHandler.prototype.onMapRendered = function (renderOutput, currentPos) {
        this.existingRoute = renderOutput.route;
        // Queue guidance behind any active image transfer, and serialize the
        // following image with it rather than competing for the AppMessage outbox.
        var latestPos = this.mapState.value.currentPos || currentPos;
        var nextStep = renderOutput.route && latestPos
            ? (0, routing_1.findNextStep)(renderOutput.route, latestPos) || undefined
            : undefined;
        this.sendRouteToWatch({ route: renderOutput.route, nextStep: nextStep }, latestPos);
        this.queueBitmap(renderOutput.pixels, renderOutput.trackOccupancy);
    };
    MapHandler.prototype.queueBitmap = function (pixels, occupancy, preview, tilesComplete) {
        if (tilesComplete === void 0) { tilesComplete = true; }
        this.pendingPixels = { pixels: pixels, occupancy: occupancy, preview: preview, tilesComplete: tilesComplete };
        this.flushMessages();
    };
    MapHandler.prototype.reportPreviewFailure = function (preview) {
        if (!preview || preview !== this.mapState.value.preview)
            return;
        this.pendingPreviewFailure = preview;
        this.flushMessages();
    };
    MapHandler.prototype.flushMessages = function () {
        var _this = this;
        if (this.sending || this.guidanceSending)
            return;
        if (this.pendingPreviewFailure) {
            var preview = this.pendingPreviewFailure;
            this.pendingPreviewFailure = undefined;
            if (preview !== this.mapState.value.preview) {
                this.flushMessages();
                return;
            }
            this.guidanceSending = true;
            Pebble.sendAppMessage({ DICTATE_PREVIEW_READY: -preview.token }, function () {
                _this.guidanceSending = false;
                _this.flushMessages();
            }, function (err) {
                console.error('Preview failure notification failed: ' + err.error);
                _this.guidanceSending = false;
                _this.flushMessages();
            });
            return;
        }
        if (this.pendingGuidance) {
            var item_1 = this.pendingGuidance;
            this.pendingGuidance = undefined;
            this.guidanceSending = true;
            this.inFlightVibrationKey = item_1.vibrationKey;
            Pebble.sendAppMessage(item_1.dict, function () {
                _this.guidanceSending = false;
                _this.inFlightVibrationKey = undefined;
                if (item_1.vibrationKey)
                    _this.lastVibrateStepKey = item_1.vibrationKey;
                _this.flushMessages();
            }, function (err) {
                console.error('Route info send failed: ' + err.error);
                _this.guidanceSending = false;
                _this.inFlightVibrationKey = undefined;
                // Preserve a failed turn warning until the next location update can
                // retry it. Do not spin indefinitely if the watch is disconnected.
                _this.flushMessages();
            });
            return;
        }
        if (this.pendingPixels) {
            var image = this.pendingPixels;
            this.pendingPixels = undefined;
            this.sendBitmapToWatch(image.pixels, image.occupancy, image.preview, image.tilesComplete);
        }
    };
    MapHandler.prototype.sendBitmapToWatch = function (pixels, occupancy, preview, tilesComplete) {
        var _this = this;
        if (tilesComplete === void 0) { tilesComplete = true; }
        this.sending = true;
        // Reserve dictionary space for the final chunk metadata.
        var chunkSize = Math.max(1, this.chunk_size - 32);
        var compressed;
        try {
            if (test_data_1.ENABLE_LOGS)
                console.time('compress');
            compressed = (0, helper_1.encodeAdaptive)(pixels);
            if (test_data_1.ENABLE_LOGS)
                console.timeEnd('compress');
        }
        catch (e) {
            console.error('Compression failed:', e);
            this.sending = false;
            this.reportPreviewFailure(preview);
            this.flushMessages();
            return;
        }
        var totalChunks = Math.ceil(compressed.length / chunkSize);
        if (test_data_1.ENABLE_LOGS)
            console.log('sendBitmapToWatch: pixels=' +
                pixels.length +
                ' bytes, compressed=' +
                compressed.length +
                ', chunks=' +
                totalChunks);
        var MAX_RETRIES = 3;
        if (test_data_1.ENABLE_LOGS)
            console.time('sendBitmap');
        var sendChunk = function (index, retries) {
            if (retries === void 0) { retries = MAX_RETRIES; }
            if (index >= totalChunks) {
                _this.sending = false;
                _this.flushMessages();
                if (test_data_1.ENABLE_LOGS) {
                    console.timeEnd('sendBitmap');
                    console.timeEnd('pipeline');
                    console.log('Finished sending chunk ' + totalChunks);
                }
                return;
            }
            var start = index * chunkSize;
            var end = Math.min(start + chunkSize, compressed.length);
            var bytes = [];
            for (var i = start; i < end; i++) {
                bytes.push(compressed[i]);
            }
            if (test_data_1.ENABLE_LOGS)
                console.log('Sending chunk ' + index + '/' + totalChunks + ' (' + bytes.length + ' bytes)');
            Pebble.sendAppMessage(__assign({ IMAGE_CHUNK_INDEX: index, IMAGE_CHUNKS_TOTAL: totalChunks, IMAGE_CHUNK_DATA: bytes }, (index === totalChunks - 1 ? __assign({ TRACK_OCCUPANCY: occupancy }, (preview && preview === _this.mapState.value.preview ? { DICTATE_PREVIEW_READY: tilesComplete ? preview.token : -preview.token } : {})) : {})), function () {
                sendChunk(index + 1);
                if (test_data_1.ENABLE_LOGS)
                    console.log('Chunk ' + index + ' acked');
            }, function (err) {
                console.error('Chunk ' + index + ' failed: ' + JSON.stringify(err.error));
                if (retries > 0) {
                    var delay = (MAX_RETRIES - retries + 1) * 1000;
                    if (test_data_1.ENABLE_LOGS)
                        console.log('Retrying chunk ' + index + ' in ' + delay + 'ms (' + retries + ' retries left)');
                    setTimeout(function () { return sendChunk(index, retries - 1); }, delay);
                }
                else {
                    console.error('Giving up on chunk ' + index + ' after ' + MAX_RETRIES + ' retries');
                    _this.sending = false;
                    _this.reportPreviewFailure(preview);
                    _this.flushMessages();
                }
            });
        };
        sendChunk(0);
    };
    MapHandler.prototype.sendRouteToWatch = function (output, currentPos) {
        var dict = {};
        dict.ARRIVED = this.arrived ? 1 : 0;
        var units = (0, helper_1.loadUnits)();
        dict.NAV_MANEUVER = 0;
        var vibrationKey;
        if (!output.route) {
            if ((0, helper_1.loadShowDestinationHint)()) {
                dict.NAV_INFO_LINE1 = '目的地を選択';
                dict.NAV_INFO_LINE2 = 'スマホで目的地を追加';
            }
            else {
                dict.NAV_INFO_LINE1 = '';
                dict.NAV_INFO_LINE2 = '';
            }
            dict.ROUTE_ACTIVE = 0;
        }
        else {
            var remainingDist = output.route.distance;
            var remainingDuration = output.route.duration;
            if (currentPos) {
                var progress = (0, routing_1.routeProgress)(output.route.coordinates, currentPos);
                remainingDist = Math.max(0, output.route.distance - progress.cumDist);
                remainingDuration =
                    output.route.distance > 0
                        ? output.route.duration * (remainingDist / output.route.distance)
                        : output.route.duration;
            }
            var d = remainingDist;
            var m = Math.round(remainingDuration / 60);
            var h = Math.floor(m / 60);
            var mins = m % 60;
            var time = h > 0 ? (mins > 0 ? "".concat(h, "\u6642\u9593").concat(mins, "\u5206") : "".concat(h, "\u6642\u9593")) : "".concat(m, "\u5206");
            // Navigation Info 2st Line
            if (units === 'imperial') {
                var mi = d / 1609.344;
                dict.NAV_INFO_LINE1 =
                    mi >= 0.1 ? "".concat(mi.toFixed(1), " mi  ").concat(time) : "".concat(Math.round(d / 0.3048), " ft  ").concat(time);
            }
            else {
                dict.NAV_INFO_LINE1 =
                    d >= 1000 ? "".concat((d / 1000).toFixed(1), " km  ").concat(time) : "".concat(Math.round(d), " m  ").concat(time);
            }
            dict.ROUTE_ACTIVE = 1;
            // Navigation Info 1st Line
            var ns = output.nextStep;
            if (ns && isFinite(ns.remainingDist) && ns.remainingDist > 0) {
                var directions = {
                    left: 1, 'sharp left': 1, right: 2, 'sharp right': 2,
                    straight: 3, 'slight left': 4, 'slight right': 5, uturn: 6,
                };
                var direction = directions[ns.step.modifier || ''] || 0;
                if (direction) {
                    var distance = Math.min(1000000, Math.round(ns.remainingDist));
                    dict.NAV_MANEUVER = distance * 16 + (units === 'imperial' ? 8 : 0) + direction;
                }
            }
            if (ns && Math.round(ns.remainingDist) > 0) {
                var stepDist = units === 'imperial'
                    ? "".concat(Math.round(ns.remainingDist / 0.3048), " ft")
                    : "".concat(Math.round(ns.remainingDist), " m");
                var size = (0, helper_1.loadNavInfoLine2Size)();
                if (size == 'small') {
                    dict.NAV_INFO_LINE2 = "".concat((0, japanese_1.japaneseDirection)(ns.step.modifier), " ").concat((0, japanese_1.truncateUtf8)(ns.step.name || '', 90), " (").concat(stepDist, ")");
                }
                else {
                    dict.NAV_INFO_LINE2 = "".concat((0, japanese_1.japaneseDirection)(ns.step.modifier), " (").concat(stepDist, ")");
                }
            }
            else {
                dict.NAV_INFO_LINE2 = '';
            }
            // Vibration
            var mode = this.mapState.value.mode;
            var vibrationDisabled = (0, helper_1.loadVibrationDisabled)();
            if (mode !== 'driving' && !vibrationDisabled) {
                var vibratePattern = 0;
                if (ns && ns.step.modifier && Math.round(ns.remainingDist) > 0) {
                    var stepKey = "".concat(ns.step.location.lat, ",").concat(ns.step.location.lng);
                    var isWalk = mode === 'walking';
                    var isCycle = mode === 'cycling';
                    var dist = ns.remainingDist;
                    if (stepKey !== this.lastVibrateStepKey &&
                        stepKey !== this.inFlightVibrationKey &&
                        ((isWalk && dist <= 10) || (isCycle && dist <= 30))) {
                        var mod = ns.step.modifier;
                        if (mod === 'left' || mod === 'sharp left') {
                            vibratePattern = 1;
                        }
                        else if (mod === 'right' || mod === 'sharp right') {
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
        this.pendingGuidance = { dict: dict, vibrationKey: vibrationKey };
        this.flushMessages();
    };
    MapHandler.prototype.getRecalculationDistance = function () {
        switch (this.mapState.value.mode) {
            case 'walking':
                return 15;
            case 'cycling':
                return 45;
            default:
                return 100;
        }
    };
    return MapHandler;
}());
exports.MapHandler = MapHandler;
