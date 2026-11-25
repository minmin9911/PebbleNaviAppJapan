"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadDestinationHistory = loadDestinationHistory;
exports.rememberDestination = rememberDestination;
var KEY = 'destination_history';
var LIMIT = 20;
function valid(d) {
    return d && typeof d.lat === 'number' && isFinite(d.lat) && Math.abs(d.lat) <= 90 &&
        typeof d.lng === 'number' && isFinite(d.lng) && Math.abs(d.lng) <= 180;
}
function loadDestinationHistory() {
    try {
        var data = JSON.parse(localStorage.getItem(KEY) || '[]');
        return Array.isArray(data) ? data.filter(valid).slice(0, LIMIT) : [];
    }
    catch (e) {
        console.error('Destination history load failed:', e);
        return [];
    }
}
function rememberDestination(destination) {
    if (!valid(destination))
        return;
    var history = loadDestinationHistory().filter(function (d) {
        return d.lat !== destination.lat || d.lng !== destination.lng;
    });
    var lat = destination.lat, lng = destination.lng, name = destination.name, licenses = destination.licenses, attributions = destination.attributions;
    history.unshift({ lat: lat, lng: lng, name: name, licenses: licenses, attributions: attributions });
    try {
        localStorage.setItem(KEY, JSON.stringify(history.slice(0, LIMIT)));
    }
    catch (e) {
        console.error('Destination history save failed:', e);
    }
}
