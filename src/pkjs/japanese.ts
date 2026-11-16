// Limit strings by UTF-8 bytes without splitting a Unicode character.
export function truncateUtf8(value: string, maxBytes: number): string {
  let result = '';
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    let part = value.charAt(i);
    let length = code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        part += value.charAt(++i);
        length = 4;
      } else {
        continue;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    if (bytes + length > maxBytes) break;
    result += part;
    bytes += length;
  }
  return result;
}

export function japaneseDirection(modifier?: string): string {
  const directions: Record<string, string> = {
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
