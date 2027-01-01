// Разбор надиктованного текста: «5 числа вождение в 15:00, потом 10 психолог» →
// [{ iso, h, t }]. Работает на устройстве, без сервера.
import { addDays, addMonths, daysInMonth, pad, weekday, ymOf } from './dates.js';

const MONTHS = ['январ[ья]', 'феврал[ья]', 'марта?', 'апрел[ья]', 'ма[йя]', 'июн[ья]', 'июл[ья]', 'августа?', 'сентябр[ья]', 'октябр[ья]', 'ноябр[ья]', 'декабр[ья]'];
const MON = MONTHS.join('|');
const DAYS = ['понедельник', 'вторник', 'сред[ау]', 'четверг', 'пятниц[ау]', 'суббот[ау]', 'воскресенье'];
const ONES = ['перв', 'втор', 'треть', 'четверт', 'пят', 'шест', 'седьм', 'восьм', 'девят'];
const TEENS = ['десят', 'одиннадцат', 'двенадцат', 'тринадцат', 'четырнадцат', 'пятнадцат', 'шестнадцат', 'семнадцат', 'восемнадцат', 'девятнадцат'];
const ORD = [...ONES, ...TEENS, 'двадцат', ...ONES.map((x) => `двадцать ${x}`), 'тридцат', 'тридцать перв'];
const ORDINAL = `(?:${[...ORD].sort((a, b) => b.length - a.length).join('|')})(?:ого|его|ое|е)`;
const HOURS = ['час', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать'];
const NOT_WORD = '(?![а-яa-z0-9])';
const PART = '(?:\\s*(утра|дня|вечера|ночи))?';

// Все совпадения с границей слова слева (без lookbehind: его нет в старых iPhone)
function scan(text, source) {
  const re = new RegExp(`(^|[^а-яa-z0-9])(?:${source})${NOT_WORD}`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    out.push({ a: m.index + m[1].length, b: m.index + m[0].length, m: m.slice(2) });
    re.lastIndex = m.index + m[0].length;
  }
  return out;
}

function times(text) {
  const noDate = `(?!\\d)(?!\\s*(?:-|го|числ|${MON}))`;
  const found = [
    ...scan(text, `(?:в|к|на)\\s+(\\d{1,2})${noDate}(?:[:.\\s]([0-5]\\d)${noDate})?(?:\\s*(?:часов|часа|час|ч))?${PART}`),
    ...scan(text, `(\\d{1,2}):([0-5]\\d)${PART}`),
    ...scan(text, `(\\d{1,2})()\\s*(?:часов|часа|час)${PART}`),
    ...scan(text, `(?:в|к)\\s+(${HOURS.join('|')})()(?:\\s*(?:часов|часа))?${PART}`),
    ...scan(text, 'в\\s+(полдень)'),
  ].map((x) => {
    const [n, min, part] = x.m;
    let h = n === 'полдень' ? 12 : HOURS.includes(n) ? HOURS.indexOf(n) + 1 : Number(n);
    if ((part === 'дня' || part === 'вечера') && h < 12) h += 12;
    else if (part === 'ночи' && h === 12) h = 0;
    else if (!part && !min && h >= 1 && h <= 6) h += 12; // «в 3» — скорее день, чем ночь
    return { a: x.a, b: x.b, h: h < 24 ? `${pad(h)}:${min || '00'}` : null };
  }).filter((x) => x.h).sort((x, y) => x.a - y.a || y.b - x.b);
  return found.filter((x, i) => !found.slice(0, i).some((p) => x.a < p.b && p.a < x.b));
}

function dayOf(n, mon, now) {
  let ym = mon ? `${now.slice(0, 4)}-${pad(mon)}` : ymOf(now);
  for (let i = 0; i < 12; i++) {
    const iso = `${ym}-${pad(n)}`;
    if (n >= 1 && n <= daysInMonth(ym) && iso >= now) return iso;
    ym = addMonths(ym, mon ? 12 : 1);
  }
  return null;
}

function dates(text, now) {
  const monthNo = (s) => MONTHS.findIndex((m) => new RegExp(`^(?:${m})$`).test(s)) + 1;
  const found = [
    ...scan(text, '(?:на\\s+)?(послезавтра|завтра|сегодня)').map((x) => ({ ...x, iso: addDays(now, { сегодня: 0, завтра: 1, послезавтра: 2 }[x.m[0]]) })),
    ...scan(text, 'через\\s+(?:(\\d{1,2})\\s+)?(день|дня|дней|неделю|недели|недель)').map((x) => ({ ...x, iso: addDays(now, Number(x.m[0] || 1) * (x.m[1].startsWith('н') ? 7 : 1)) })),
    ...scan(text, `(?:(?:в|во|на)\\s+)?(?:(следующ[а-я]+|эт[а-я]+)\\s+)?(${DAYS.join('|')})`).map((x) => {
      const wd = DAYS.findIndex((d) => new RegExp(`^${d}$`).test(x.m[1]));
      const next = x.m[0]?.startsWith('следующ');
      return { ...x, iso: next ? addDays(now, 7 - weekday(now) + wd) : addDays(now, ((wd - weekday(now) + 6) % 7) + 1) };
    }),
    ...scan(text, '(\\d{1,2})\\.(0[1-9]|1[0-2])').map((x) => ({ ...x, iso: dayOf(Number(x.m[0]), Number(x.m[1]), now) })),
    ...scan(text, `(?:на\\s+)?(\\d{1,2}|${ORDINAL})(\\s*-?\\s*го|-е)?(\\s*числа|\\s*число)?(?:\\s*(${MON}))?`).map((x) => {
      const [n, suffix, word, mon] = x.m;
      const digits = /^\d/.test(n);
      if (digits && !suffix && !word && !mon) {
        // просто число — дата, только если стоит в начале фразы и это не количество
        const before = text.slice(0, x.a), after = text.slice(x.b);
        if (!/(^|[,.;!?\n]|(^|\s)(потом|затем|еще|а|и|дальше))\s*$/.test(before) || /^\s*(час|мин|евро|€|%|раз|штук|дн|недел)/.test(after)) return {};
      }
      const day = digits ? Number(n) : ORD.indexOf(n.replace(/(ого|его|ое|е)$/, '')) + 1;
      return { ...x, iso: dayOf(day, mon ? monthNo(mon) : 0, now) };
    }),
  ].filter((x) => x.iso).sort((x, y) => x.a - y.a || y.b - x.b);
  return found.filter((x, i) => !found.slice(0, i).some((p) => x.a < p.b && p.a < x.b));
}

const W = (list) => new RegExp(`(^|[^а-яёa-z0-9])(?:${list})(?![а-яёa-z0-9])`, 'gi');
const FILLER = W('и тому подобное|и так далее|и т\\.? ?[дп]\\.?|у меня|там|вот|типа|короче|ну|условно|значит|как бы|пожалуйста|запиши|добавь|поставь|внеси|будет');
const EDGE = '(?:и|а|в|во|на|потом|затем|ещ[её]|дальше|есть|то что|что|также)';
function title(raw) {
  let t = raw, prev;
  do { prev = t; t = t.replace(FILLER, '$1 '); } while (t !== prev);
  t = t.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1');
  do {
    prev = t;
    t = t.replace(/^[\s,.;:!?—-]+|[\s,.;:!?—-]+$/g, '')
      .replace(new RegExp(`^${EDGE}(?=\\s|,|$)`, 'i'), '').replace(new RegExp(`(^|\\s)${EDGE}$`, 'i'), '');
  } while (t !== prev);
  return t && t[0].toUpperCase() + t.slice(1);
}

// Разрезать отрезок [a, b) по отметкам: название стоит либо после отметки, либо до неё
function cut(a, b, marks, hasText) {
  if (marks.length < 2) return [[a, b]];
  const before = hasText(a, marks[0].a);
  return marks.map((m, i) => (before
    ? [i ? marks[i - 1].end : a, i === marks.length - 1 ? b : m.end]
    : [i ? m.a : a, i === marks.length - 1 ? b : marks[i + 1].a]));
}

export function parse(source, now) {
  const text = source.toLowerCase().replace(/ё/g, 'е');
  const ts = times(text);
  let masked = text;
  for (const t of ts) masked = masked.slice(0, t.a) + '\u0001'.repeat(t.b - t.a) + masked.slice(t.b);
  const ds = dates(masked, now);
  const marks = [...ds, ...ts];
  const clean = (a, b) => {
    let out = '';
    for (let i = a; i < b; i++) out += marks.some((m) => i >= m.a && i < m.b) ? ' ' : source[i];
    return title(out);
  };
  // время сразу после даты относится к ней: «вождение 5 числа в 15:00»
  for (const d of ds) {
    const t = ts.find((x) => x.a >= d.b && /^[\s,]*$/.test(text.slice(d.b, x.a)));
    d.end = t ? t.b : d.b;
  }
  for (const t of ts) t.end = t.b;
  const out = [];
  for (const [a, b] of cut(0, text.length, ds, clean)) {
    const iso = ds.find((d) => d.a >= a && d.a < b)?.iso || now;
    const inside = ts.filter((t) => t.a >= a && t.a < b);
    for (const [c, e] of cut(a, b, inside, clean)) {
      const t = clean(c, e);
      out.push({ iso, h: inside.find((x) => x.a >= c && x.a < e)?.h, t });
    }
  }
  // «11 и 13 января тренировка»: дата без названия берёт соседнее
  out.forEach((x, i) => { x.t ||= out.slice(i).find((y) => y.t)?.t || out.slice(0, i).reverse().find((y) => y.t)?.t || ''; });
  return out.filter((x) => x.t);
}
