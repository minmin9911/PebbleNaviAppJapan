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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.dictationResults = void 0;
exports.dictateSearch = dictateSearch;
exports.repeatDictateSearch = repeatDictateSearch;
var routing_1 = require("./server/routing");
var helper_1 = require("./helper");
var japanese_1 = require("./japanese");
exports.dictationResults = [];
var lastQuery = '';
var searchGeneration = 0;
var MAX_RESULTS = 10;
function formatDistance(meters) {
    if ((0, helper_1.loadUnits)() === 'imperial') {
        var mi = meters / 1609.344;
        return mi >= 0.1 ? "".concat(mi.toFixed(1), " mi") : "".concat(Math.round(meters / 0.3048), " ft");
    }
    return meters >= 1000 ? "".concat((meters / 1000).toFixed(1), " km") : "".concat(Math.round(meters), " m");
}
function requestJson(url) {
    return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = 10000;
        xhr.onload = function () {
            if (xhr.status < 200 || xhr.status >= 300)
                return reject(new Error('HTTP ' + xhr.status));
            try {
                resolve(JSON.parse(xhr.responseText));
            }
            catch (err) {
                reject(err);
            }
        };
        xhr.onerror = xhr.ontimeout = function () { return reject(new Error('Search request failed')); };
        xhr.send();
    });
}
function photonDisplayName(name, properties) {
    var tags = [properties.category || '', properties.osm_key || '', properties.osm_value || ''].join(' ').toLowerCase();
    var type = '';
    if (/bus[_ -]?(stop|station)|バス停|バス乗り場/.test(tags) || /バス停|バス乗り場/.test(name))
        type = 'バス停';
    else if (/\b(railway station|railway halt|railway tram_stop|train[_ -]?station|subway[_ -]?station)\b/.test(tags) || /駅$/.test(name))
        type = '駅';
    return type ? "[".concat(type, "] ").concat(name) : name;
}
function sendDictateResult(i, generation) {
    if (generation !== searchGeneration || i >= exports.dictationResults.length)
        return;
    var r = exports.dictationResults[i];
    Pebble.sendAppMessage({ DICTATE_RESULT_INDEX: i, DICTATE_RESULT_NAME: (0, japanese_1.truncateUtf8)(r.displayName || r.name, 60), DICTATE_RESULT_DISTANCE: r.distance }, function () { return sendDictateResult(i + 1, generation); }, function (err) { return console.error('Dictate result send failed: ' + err.error); });
}
function validPlace(p) {
    return !!p.name && typeof p.lat === 'number' && typeof p.lng === 'number' && isFinite(p.lat) && isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}
function dictateSearch(query_1, mapHandler_1) {
    return __awaiter(this, arguments, void 0, function (query, mapHandler, photonOnly) {
        var generation, pos, places, addresses, q, data, e_1, poiCount, data, e_2, data, e_3;
        if (photonOnly === void 0) { photonOnly = false; }
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    lastQuery = query;
                    generation = ++searchGeneration;
                    pos = mapHandler.getCurrentPosition();
                    if (!pos) {
                        exports.dictationResults = [];
                        Pebble.sendAppMessage({ DICTATE_RESULTS_TOTAL: 0 });
                        return [2 /*return*/];
                    }
                    places = [];
                    addresses = [];
                    q = encodeURIComponent(query);
                    if (!(!photonOnly && /[都道府県市区町村].*[0-9０-９一二三四五六七八九十]/.test(query))) return [3 /*break*/, 4];
                    _a.label = 1;
                case 1:
                    _a.trys.push([1, 3, , 4]);
                    return [4 /*yield*/, requestJson('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + q)];
                case 2:
                    data = _a.sent();
                    if (Array.isArray(data))
                        data.forEach(function (f) {
                            var c = f.geometry && f.geometry.coordinates;
                            var p = { name: f.properties && f.properties.title, lat: c && c[1], lng: c && c[0] };
                            if (validPlace(p))
                                addresses.push(p);
                        });
                    return [3 /*break*/, 4];
                case 3:
                    e_1 = _a.sent();
                    console.error('Address search failed:', e_1);
                    return [3 /*break*/, 4];
                case 4:
                    poiCount = 0;
                    if (!!photonOnly) return [3 /*break*/, 8];
                    _a.label = 5;
                case 5:
                    _a.trys.push([5, 7, , 8]);
                    return [4 /*yield*/, requestJson('https://api.openpoiapi.com/v1/suggest?q=' + q + '&limit=20&center=' + pos.lng + ',' + pos.lat)];
                case 6:
                    data = _a.sent();
                    if (data && Array.isArray(data.suggestions))
                        data.suggestions.forEach(function (item) {
                            var p = {
                                name: item.name, lat: item.lat, lng: item.lng,
                                licenses: item.licenses, attributions: item.attributions,
                            };
                            if (validPlace(p)) {
                                places.push(p);
                                poiCount++;
                            }
                        });
                    return [3 /*break*/, 8];
                case 7:
                    e_2 = _a.sent();
                    console.error('OpenPOI search failed:', e_2);
                    return [3 /*break*/, 8];
                case 8:
                    if (!(photonOnly || poiCount === 0 || (0, helper_1.loadSearchBoth)())) return [3 /*break*/, 12];
                    _a.label = 9;
                case 9:
                    _a.trys.push([9, 11, , 12]);
                    return [4 /*yield*/, requestJson('https://photon.komoot.io/api/?q=' + q + '&limit=7&lat=' + pos.lat + '&lon=' + pos.lng)];
                case 10:
                    data = _a.sent();
                    if (data && Array.isArray(data.features))
                        data.features.forEach(function (f) {
                            var c = f.geometry && f.geometry.coordinates;
                            var properties = f.properties || {};
                            var p = { name: properties.name, lat: c && c[1], lng: c && c[0] };
                            if (p.name)
                                p.displayName = photonDisplayName(p.name, properties);
                            if (validPlace(p) && !places.some(function (existing) { return existing.name === p.name &&
                                (existing.displayName || existing.name) === (p.displayName || p.name) &&
                                (0, routing_1.haversine)(existing.lat, existing.lng, p.lat, p.lng) < 30; }))
                                places.push(p);
                        });
                    return [3 /*break*/, 12];
                case 11:
                    e_3 = _a.sent();
                    console.error('Photon search failed:', e_3);
                    return [3 /*break*/, 12];
                case 12:
                    addresses.forEach(function (address) {
                        if (!places.some(function (p) { return p.name === address.name; }))
                            places.push(address);
                    });
                    if (generation !== searchGeneration)
                        return [2 /*return*/];
                    exports.dictationResults = places.map(function (p, index) { return ({ p: p, index: index, distance: (0, routing_1.haversine)(pos.lat, pos.lng, p.lat, p.lng) }); })
                        .sort(function (a, b) { return a.distance - b.distance || a.index - b.index; }).slice(0, MAX_RESULTS)
                        .map(function (_a) {
                        var p = _a.p, distance = _a.distance;
                        return (__assign(__assign({}, p), { distance: formatDistance(distance) }));
                    });
                    Pebble.sendAppMessage({ DICTATE_RESULTS_TOTAL: exports.dictationResults.length }, function () { return sendDictateResult(0, generation); }, function (err) { return console.error('Dictate total send failed: ' + err.error); });
                    return [2 /*return*/];
            }
        });
    });
}
function repeatDictateSearch(mapHandler) {
    if (lastQuery)
        dictateSearch(lastQuery, mapHandler, true);
}
