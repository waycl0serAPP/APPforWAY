// Траты: категории и подсчёт за месяц. Суммы хранятся в целых центах.
// Запись: { id, d: 'ДД', t: название, c: центы, g: категория }
export const SAVE = 'save';
// Слова — основы: «торт» подходит и к «тортик». Основы до трёх букв сравниваются целиком.
// Если подошло несколько, побеждает самая длинная.
export const CATS = {
  food: ['Продукты', 'продукт магазин супермаркет еда еды еду хлеб булк булоч батон молок молоч кефир йогурт творог сметан сыр сырок масло яйц яйца мясо мяса куриц курин свинин говядин фарш колбас сосис ветчин бекон рыб лосос креветк овощ картош картоф помидор томат огур лук морков капуст салат зелень гриб фрукт яблок банан апельсин мандарин лимон виноград ягод клубник арбуз авокадо рис греч макарон паст круп овсян мук сахар соль специ соус кетчуп майонез торт тортик пирож печень конфет шоколад мороже вафл слад снек чипс орех сухар вод вода воду минералк сок кола лимонад чай энергетик пельмен вареник пицца заморож консерв суп каш завтрак rimi рими maxima максим selver сельвер prisma призма lidl лидл coop grossi barbora'],
  cafe: ['Кофе и кафе', 'кофе кофей капучино латте эспрессо американо раф флэт матча кафе кафетер ресторан столов обед ужин ланч бизнес-ланч бургер шаурм кебаб суши ролл фастфуд макдональдс макдак mcdonalds kfc hesburger хесбургер доставка-еды wolt вольт пицц пиво пива вино вина коктейл алкогол бар паб starbucks'],
  smoke: ['Сигареты', 'сигарет сиги сижк курев табак вейп жиж электронк стик айкос iqos снюс зажигалк кальян никотин'],
  home: ['Квартира и аренда', 'аренд квартир жиль комнат хозя коммунал коммуналк электрич свет отоплен ипотек ремонт мебел диван кроват матрас стол стул ламп посуд сковород кастрюл постельн полотенц ikea икеа jysk порошок моющ уборк губк мусор бытов'],
  net: ['Связь и подписки', 'интернет связь связи телефон-счет мобильн симк сим-карт тариф роуминг подписк spotify спотифай netflix нетфликс youtube ютуб icloud telegram телеграм chatgpt claude discord дискорд нитро nitro хостинг vpn впн telia телиа elisa элиса tele2'],
  sport: ['Спорт', 'спорт спортзал зал тренировк тренер фитнес бассейн абонемент протеин креатин йог бокс футбол gym myfitness'],
  health: ['Здоровье', 'аптек врач доктор лекарств таблет витамин стоматолог зуб дантист психолог психотерап терапевт анализ больниц клиник линз очки массаж пластыр капл'],
  care: ['Уход за собой', 'стрижк парикмахер барбер барбершоп шампун гель мыло паст-зубная щетк дезодорант бритв крем парфюм духи космет маникюр'],
  move: ['Транспорт', 'бензин топлив дизель заправк такси bolt болт uber убер автобус трамва поезд электричк билет-на-поезд проездн парков машин авто шин техосмотр мойк самокат велосипед каршеринг самолет авиабилет паром'],
  study: ['Учёба', 'урок курс курсы вожден автошкол инструктор экзамен репетитор учеб книг универ школ'],
  fun: ['Развлечения', 'кино игр игра игру концерт билет театр музей клуб вечеринк боулинг бильярд подар цвет steam стим playstation ps5 xbox отел путешеств донат'],
  clothes: ['Одежда и техника', 'одежд обув кроссовк ботин куртк футболк штаны джинс кофта худи толстовк носк трус шапк перчатк рюкзак сумк наушник телефон айфон iphone ноутбук компьютер клавиатур мышк зарядк кабель чехол техник zara h&m'],
  other: ['Другое', ''],
  [SAVE]: ['Отложил', 'отлож накоплен накопи копилк сбережен инвест вклад депозит'],
};

const norm = (t) => t.trim().toLowerCase().replace(/ё/g, 'е');
const wordsOf = (t) => norm(t).split(/[^a-zа-я0-9&]+/).filter(Boolean);
const STEMS = Object.entries(CATS).flatMap(([g, [, list]]) => list.split(' ').filter(Boolean).map((x) => ({ g, parts: x.split('-') })))
  .sort((a, b) => b.parts.join('').length - a.parts.join('').length);
const fits = (word, stem) => (stem.length <= 3 ? word === stem : word.startsWith(stem));

// Категория: сначала как ты сам выбирал раньше, потом по словарю, потом по похожей записи
export function guess(text, history = []) {
  const words = wordsOf(text);
  if (!words.length) return 'other';
  const known = history.filter((e) => e.g !== 'other');
  const same = known.find((e) => wordsOf(e.t).join(' ') === words.join(' '));
  if (same) return same.g;
  const hit = STEMS.find((s) => s.parts.every((p) => words.some((w) => fits(w, p))));
  if (hit) return hit.g;
  const long = words.filter((w) => w.length > 3);
  return known.find((e) => wordsOf(e.t).some((w) => long.includes(w)))?.g || 'other';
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

// Сбережения, € : начальная сумма плюс всё, что записано как «Отложил»
const savedCents = (months) => Object.values(months).flatMap((m) => m.exp || []).filter((e) => e.g === SAVE).reduce((s, e) => s + e.c, 0);
export const savingsTotal = (base, months) => Math.round((base || 0) * 100 + savedCents(months)) / 100;
// Какой должна быть начальная сумма, чтобы сейчас получилось total
export const baseFor = (total, months) => Math.round(total * 100 - savedCents(months)) / 100;

export function savingPlan(income, pct, savedC) {
  const goal = Math.round(Math.max(0, income) * pct) / 100;
  return { goal, left: Math.max(0, Math.round(goal * 100 - savedC) / 100), living: Math.round((income - goal) * 100) / 100 };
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
