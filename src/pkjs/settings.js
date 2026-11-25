"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildSettings = buildSettings;
exports.saveSettings = saveSettings;
var helper_1 = require("./helper");
var settings_template_1 = require("./settings-template");
function buildSettings(userLat, userLng) {
    var destinations = (0, helper_1.loadDestinations)();
    var units = (0, helper_1.loadUnits)();
    var experimental = (0, helper_1.loadExperimentalEnabled)();
    var brightness = (0, helper_1.loadBrightness)();
    var showDestHint = (0, helper_1.loadShowDestinationHint)();
    var showDictation = (0, helper_1.loadShowDictation)();
    var vibrationDisabled = (0, helper_1.loadVibrationDisabled)();
    var minUpdateTime = (0, helper_1.loadMinimumUpdateTime)();
    var navInfoLine2Size = (0, helper_1.loadNavInfoLine2Size)();
    var navSettings = (0, helper_1.loadSettings)();
    var rotation = !navSettings.rotationMode ? 'north' : navSettings.rotationStrategy === 'heading' ? 'heading' : 'route';
    var html = settings_template_1.SETTINGS_HTML;
    html = html.replace('__ROTATION_NORTH_CHECKED__', rotation === 'north' ? ' checked' : '');
    html = html.replace('__ROTATION_ROUTE_CHECKED__', rotation === 'route' ? ' checked' : '');
    html = html.replace('__ROTATION_HEADING_CHECKED__', rotation === 'heading' ? ' checked' : '');
    html = html.replace('__SEARCH_BOTH_CHECKED__', (0, helper_1.loadSearchBoth)() ? ' checked' : '');
    html = html.replace('__UNITS_METRIC_CHECKED__', units === 'metric' ? ' checked' : '');
    html = html.replace('__UNITS_IMPERIAL_CHECKED__', units === 'imperial' ? ' checked' : '');
    html = html.replace('__WALK_TRACK_CHECKED__', (0, helper_1.loadWalkTrackEnabled)() ? ' checked' : '');
    html = html.replace('__MAP_CONTRAST_CHECKED__', (0, helper_1.loadMapContrast)() ? ' checked' : '');
    html = html.replace('__EXPERIMENTAL_CHECKED__', experimental ? ' checked' : '');
    html = html.replace(/__BRIGHTNESS_VALUE__/g, String(brightness));
    html = html.replace('__SHOW_DEST_HINT_CHECKED__', showDestHint ? ' checked' : '');
    html = html.replace('__SHOW_DICTATION_CHECKED__', showDictation ? ' checked' : '');
    html = html.replace('__VIBRATION_DISABLED_CHECKED__', vibrationDisabled ? ' checked' : '');
    html = html.replace(/__MIN_UPDATE_TIME__/g, String(minUpdateTime));
    html = html.replace('__NAV_INFO_LINE2_SIZE_SMALL_CHECKED__', navInfoLine2Size === 'small' ? ' checked' : '');
    html = html.replace('__NAV_INFO_LINE2_SIZE_MIDDLE_CHECKED__', navInfoLine2Size === 'middle' ? ' checked' : '');
    html = html.replace('__NAV_INFO_LINE2_SIZE_BIG_CHECKED__', navInfoLine2Size === 'big' ? ' checked' : '');
    html = html.replace('__ROUTING_MODE__', (0, helper_1.loadSettings)().mode);
    html = html.replace('__USER_LAT__', userLat !== undefined ? String(userLat) : 'undefined');
    html = html.replace('__USER_LNG__', userLng !== undefined ? String(userLng) : 'undefined');
    html = html.replace('__HAS_USER_POS__', userLat !== undefined ? 'true' : 'false');
    // script 要素の終了タグを防ぎ、置換文字列中の $ もそのまま保持する。
    html = html.replace('__DESTINATIONS__', function () { return JSON.stringify(destinations).replace(/</g, '\\u003c'); });
    return html;
}
function saveSettings(response) {
    try {
        var data = JSON.parse(decodeURIComponent(response));
        if (data.map_rotation === 'north' || data.map_rotation === 'route' || data.map_rotation === 'heading') {
            var nav = (0, helper_1.loadSettings)();
            nav.rotationMode = data.map_rotation !== 'north';
            if (data.map_rotation !== 'north')
                nav.rotationStrategy = data.map_rotation;
            (0, helper_1.saveSettings)(nav);
        }
        if (typeof data.search_both === 'boolean')
            (0, helper_1.saveSearchBoth)(data.search_both);
        if (data.destinations) {
            (0, helper_1.saveDestinations)(data.destinations);
        }
        if (data.units) {
            (0, helper_1.saveUnits)(data.units);
        }
        if (data.experimental_enabled !== undefined) {
            (0, helper_1.saveExperimentalEnabled)(data.experimental_enabled);
        }
        if (typeof data.walk_track_enabled === 'boolean')
            (0, helper_1.saveWalkTrackEnabled)(data.walk_track_enabled);
        if (typeof data.map_contrast === 'boolean')
            (0, helper_1.saveMapContrast)(data.map_contrast);
        if (data.brightness !== undefined) {
            (0, helper_1.saveBrightness)(data.brightness);
        }
        if (data.show_destination_hint !== undefined) {
            (0, helper_1.saveShowDestinationHint)(data.show_destination_hint);
        }
        if (data.show_dictation !== undefined) {
            (0, helper_1.saveShowDictation)(data.show_dictation);
        }
        if (data.vibration_disabled !== undefined) {
            (0, helper_1.saveVibrationDisabled)(data.vibration_disabled);
        }
        if (data.minimum_update_time !== undefined) {
            (0, helper_1.saveMinimumUpdateTime)(data.minimum_update_time);
        }
        if (data.nav_info_line2_size !== undefined) {
            (0, helper_1.saveNavInfoLine2Size)(data.nav_info_line2_size);
        }
        var d = data.temporary_destination;
        if (d && typeof d.lat === 'number' && typeof d.lng === 'number' && isFinite(d.lat) && isFinite(d.lng) && Math.abs(d.lat) <= 90 && Math.abs(d.lng) <= 180) {
            return { lat: d.lat, lng: d.lng, name: typeof d.name === 'string' ? d.name : undefined };
        }
    }
    catch (err) {
        console.log('Config parse error: ' + err);
    }
    return undefined;
}
