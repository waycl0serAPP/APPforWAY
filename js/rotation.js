// Ротация: цикл 28 дней в обе стороны от опорной даты
import { dayNumber, mod } from './dates.js';

const ANCHOR = dayNumber('2027-02-03');
const NIGHT = new Set([0, 1, 9, 10, 11, 19, 20]);
const DAY = new Set([5, 6, 14, 15, 23, 24, 25]);
// Разовые отличия графика от цикла
const EXCEPTIONS = { '2027-01-01': 'off' };

export const SHIFT_TIMES = { day: ['07:00', '19:00'], night: ['19:00', '07:00'] };

export function planned(iso) {
  if (EXCEPTIONS[iso]) return EXCEPTIONS[iso];
  const i = mod(dayNumber(iso) - ANCHOR, 28);
  return NIGHT.has(i) ? 'night' : DAY.has(i) ? 'day' : 'off';
}
