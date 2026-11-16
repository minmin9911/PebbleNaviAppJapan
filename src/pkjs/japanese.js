"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateUtf8 = truncateUtf8;
exports.japaneseDirection = japaneseDirection;
// Limit strings by UTF-8 bytes without splitting a Unicode character.
function truncateUtf8(value, maxBytes) {
    var result = '';
    var bytes = 0;
    for (var i = 0; i < value.length; i++) {
        var code = value.charCodeAt(i);
        var part = value.charAt(i);
        var length_1 = code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
        if (code >= 0xd800 && code <= 0xdbff) {
            var next = value.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                part += value.charAt(++i);
                length_1 = 4;
            }
            else {
                continue;
            }
        }
        else if (code >= 0xdc00 && code <= 0xdfff) {
            continue;
        }
        if (bytes + length_1 > maxBytes)
            break;
        result += part;
        bytes += length_1;
    }
    return result;
}
function japaneseDirection(modifier) {
    var directions = {
        'uturn': 'Uターン',
        'sharp right': '右へ大きく曲がる',
        'right': '右折',
        'slight right': '右方向',
        'straight': '直進',
        'slight left': '左方向',
        'left': '左折',
        'sharp left': '左へ大きく曲がる',
    };
    return modifier ? directions[modifier] || modifier : '';
}
