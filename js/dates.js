// Календарные даты как целые номера дней. Без миллисекунд и часовых поясов:
// перевод часов не может ничего сдвинуть.
export const TZ = 'Europe/Tallinn';
export const pad = (n, w = 2) => String(n).padStart(w, '0');
export const mod = (a, b) => ((a % b) + b) % b;

// Номер дня по григорианскому календарю (1970-01-01 = 0)
export function dayNumber(iso) {
  let [y, m, d] = iso.split('-').map(Number);
  if (m <= 2) y -= 1;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDayNumber(n) {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return `${pad(yoe + era * 400 + (m <= 2 ? 1 : 0), 4)}-${pad(m)}-${pad(d)}`;
}

export const addDays = (iso, n) => fromDayNumber(dayNumber(iso) + n);
export const weekday = (iso) => mod(dayNumber(iso) + 3, 7); // 0 = понедельник
export const ymOf = (iso) => iso.slice(0, 7);

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + m - 1 + n;
  return `${pad(Math.floor(t / 12), 4)}-${pad(mod(t, 12) + 1)}`;
}
export const daysInMonth = (ym) => dayNumber(`${addMonths(ym, 1)}-01`) - dayNumber(`${ym}-01`);
export const monthDays = (ym) =>
  Array.from({ length: daysInMonth(ym) }, (_, i) => `${ym}-${pad(i + 1)}`);

export function isDate(s) {
  return typeof s === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(s) && fromDayNumber(dayNumber(s)) === s;
}

// Сколько минут прошло с полуночи в Таллине
export function nowMinutes(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return Number(p.hour) * 60 + Number(p.minute);
}

export function today(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
