// Траты: категории и подсчёт за месяц. Суммы хранятся в целых центах.
// Запись: { id, d: 'ДД', t: название, c: центы, g: категория }
export const SAVE = 'save';
export const CATS = {
  food: ['Продукты', /продукт|магазин|еда|хлеб|молок|мяс|овощ|фрукт|rimi|maxima|selver|prisma|lidl|coop/],
  cafe: ['Кофе и кафе', /коф|кафе|ресторан|обед|ужин|бургер|пицц|суши|доставк|wolt|bolt food/],
  smoke: ['Сигареты', /сигарет|табак|вейп|стик/],
  home: ['Жильё', /квартир|аренд|коммунал|электрич|отоплен|ипотек/],
  net: ['Связь и подписки', /интернет|связь|телефон|подписк|spotify|netflix|youtube/],
  sport: ['Спорт', /спорт|трениров|фитнес|бассейн/],
  health: ['Здоровье', /аптек|врач|лекарств|стоматолог|психолог|анализ/],
  move: ['Транспорт', /бензин|такси|автобус|поезд|парков|вожден|машин|bolt/],
  fun: ['Развлечения', /кино|игр|концерт|бар|подар|steam/],
  clothes: ['Одежда и вещи', /одежд|обув|куртк|футболк|техник/],
  other: ['Другое', null],
  [SAVE]: ['Отложил', /отложи|накоплен|копилк|сбережен/],
};

const norm = (t) => t.trim().toLowerCase().replace(/ё/g, 'е');

// Категория: как в прошлый раз для такого же названия, иначе по словам
export function guess(text, history = []) {
  const t = norm(text);
  if (!t) return 'other';
  const past = history.find((e) => norm(e.t) === t);
  if (past) return past.g;
  return Object.keys(CATS).find((g) => CATS[g][1]?.test(t)) || 'other';
}

// Последние разные названия — для записи в одно нажатие
export function frequent(history, n = 6) {
  const seen = new Map();
  for (const e of history) {
    const k = norm(e.t);
    if (seen.has(k)) seen.get(k).n++; else seen.set(k, { e, n: 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, n).map((x) => x.e);
}

export function summary(list) {
  const groups = new Map();
  let spent = 0, saved = 0;
  for (const e of list) {
    if (e.g === SAVE) saved += e.c; else spent += e.c;
    if (!groups.has(e.g)) groups.set(e.g, { g: e.g, c: 0, items: new Map() });
    const g = groups.get(e.g);
    g.c += e.c;
    const k = norm(e.t);
    const it = g.items.get(k) || { t: e.t, c: 0, n: 0 };
    it.c += e.c; it.n++;
    g.items.set(k, it);
  }
  const sorted = [...groups.values()]
    .map((g) => ({ ...g, items: [...g.items.values()].sort((a, b) => b.c - a.c) }))
    .sort((a, b) => b.c - a.c);
  return { spent, saved, groups: sorted.filter((g) => g.g !== SAVE), savings: sorted.find((g) => g.g === SAVE) || null };
}
