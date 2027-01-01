// Государственные праздники Эстонии для любого года
import { addDays, pad } from './dates.js';

export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const t = h + l - 7 * m + 114;
  return `${pad(y, 4)}-${pad(Math.floor(t / 31))}-${pad((t % 31) + 1)}`;
}

const cache = new Map();
export function holidays(y) {
  if (!cache.has(y)) {
    const e = easter(y);
    cache.set(y, new Map([
      [`${y}-01-01`, 'Новый год'],
      [`${y}-02-24`, 'День независимости'],
      [addDays(e, -2), 'Страстная пятница'],
      [e, 'Пасха'],
      [`${y}-05-01`, 'Праздник весны'],
      [addDays(e, 49), 'Троица'],
      [`${y}-06-23`, 'День победы'],
      [`${y}-06-24`, 'Янов день'],
      [`${y}-08-20`, 'День восстановления независимости'],
      [`${y}-12-24`, 'Сочельник'],
      [`${y}-12-25`, 'Рождество'],
      [`${y}-12-26`, 'Второй день Рождества'],
    ]));
  }
  return cache.get(y);
}
export const holidayName = (iso) => holidays(Number(iso.slice(0, 4))).get(iso) || null;
