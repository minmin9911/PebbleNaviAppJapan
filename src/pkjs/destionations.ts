import { loadDestinations } from './helper';
import { truncateUtf8 } from './japanese';
import type { Destination } from './index';

export function sendDestinationsToWatch(destinations: Destination[] = loadDestinations()): void {
  const names = destinations.slice(0, 30).map(function (d) {
    return truncateUtf8(d.name || d.lat + ',' + d.lng, 60);
  });

  function sendNext(i: number) {
    if (i >= names.length) {
      return;
    }
    Pebble.sendAppMessage(
      {
        SELECTED_DEST_INDEX: i,
        DEST_NAME: names[i],
      },
      () => sendNext(i + 1),
      (err) => console.error('Destination send failed:', err.error),
    );
  }

  Pebble.sendAppMessage(
    { DEST_NAMES_TOTAL: names.length },
    () => sendNext(0),
    (err) => console.error('DEST_NAMES_TOTAL send failed:', err.error),
  );
}
