"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendDestinationsToWatch = sendDestinationsToWatch;
var helper_1 = require("./helper");
var japanese_1 = require("./japanese");
function sendDestinationsToWatch(destinations) {
    if (destinations === void 0) { destinations = (0, helper_1.loadDestinations)(); }
    var names = destinations.slice(0, 30).map(function (d) {
        return (0, japanese_1.truncateUtf8)(d.name || d.lat + ',' + d.lng, 60);
    });
    function sendNext(i) {
        if (i >= names.length) {
            return;
        }
        Pebble.sendAppMessage({
            SELECTED_DEST_INDEX: i,
            DEST_NAME: names[i],
        }, function () { return sendNext(i + 1); }, function (err) { return console.error('Destination send failed:', err.error); });
    }
    Pebble.sendAppMessage({ DEST_NAMES_TOTAL: names.length }, function () { return sendNext(0); }, function (err) { return console.error('DEST_NAMES_TOTAL send failed:', err.error); });
}
