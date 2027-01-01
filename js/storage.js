// Хранилище: Telegram CloudStorage, а вне Telegram — localStorage.
// Ключи: settings и m_ГГГГ_ММ. Длинное значение делится на части:
// в основном ключе остаётся {"parts":[ключи],"len":n}, сами части лежат рядом.
import { DEFAULT_SETTINGS } from './payroll.js';
import { isDate } from './dates.js';
import { CATS } from './expenses.js';

export const MAX_BYTES = 4000; // лимит Telegram 4096 символов; считаем в байтах, с запасом
const TIMEOUT = 15000;
const enc = new TextEncoder();
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ---------- где хранить ---------- */

export function telegramBackend(cs) {
  const call = (name, ...args) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Telegram не ответил, проверь интернет')), TIMEOUT);
    const done = (fn, v) => { clearTimeout(t); fn(v); };
    try {
      cs[name](...args, (err, res) => (err ? done(reject, new Error(`Telegram: ${err}`)) : done(resolve, res)));
    } catch (e) { done(reject, new Error(`Telegram: ${e.message || e}`)); }
  });
  return {
    name: 'telegram',
    keys: () => call('getKeys'),
    async get(keys) {
      const out = {};
      for (let i = 0; i < keys.length; i += 50) Object.assign(out, await call('getItems', keys.slice(i, i + 50)));
      return out;
    },
    set: async (k, v) => {
      if (await call('setItem', k, v) === false) throw new Error('Telegram не сохранил данные');
    },
    del: (k) => call('removeItem', k),
  };
}

export function localBackend(ls) {
  const PRE = 'grafik:';
  return {
    name: 'local',
    keys: async () => Object.keys(ls).filter((k) => k.startsWith(PRE)).map((k) => k.slice(PRE.length)),
    get: async (keys) => Object.fromEntries(keys.map((k) => [k, ls.getItem(PRE + k) || ''])),
    set: async (k, v) => ls.setItem(PRE + k, v),
    del: async (k) => ls.removeItem(PRE + k),
  };
}

export function memoryBackend() {
  const m = new Map();
  return {
    name: 'memory', map: m,
    keys: async () => [...m.keys()],
    get: async (keys) => Object.fromEntries(keys.map((k) => [k, m.get(k) || ''])),
    set: async (k, v) => { m.set(k, v); },
    del: async (k) => { m.delete(k); },
  };
}

/* ---------- части ---------- */

export function split(text, max = MAX_BYTES) {
  const out = [];
  let cur = '', size = 0;
  for (const ch of text) { // по символам, чтобы не разрезать эмодзи
    const n = enc.encode(ch).length;
    if (size + n > max) { out.push(cur); cur = ''; size = 0; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out;
}

function parseHead(key, raw) {
  if (!raw) return { doc: null, parts: [] };
  let v;
  try { v = JSON.parse(raw); } catch { throw new Error(`Данные ${key} повреждены`); }
  return v && Array.isArray(v.parts) ? { parts: v.parts, len: v.len } : { doc: v, parts: [] };
}
function joinParts(key, head, values) {
  const text = head.parts.map((p) => values[p] || '').join('');
  if (text.length !== head.len) throw new Error(`Данные ${key} прочитаны не полностью`);
  return JSON.parse(text);
}

export async function readDoc(be, key) {
  const head = parseHead(key, (await be.get([key]))[key]);
  return head.parts.length ? joinParts(key, head, await be.get(head.parts)) : head.doc;
}

// Сначала новые части, потом основной ключ: обрыв посередине не портит старые данные
export async function writeDoc(be, key, doc) {
  let old = [];
  try { old = parseHead(key, (await be.get([key]))[key]).parts; } catch { /* битое значение перезаписываем */ }
  const text = JSON.stringify(doc);
  const chunks = split(text);
  if (chunks.length === 1) {
    await be.set(key, text);
  } else {
    const rev = Math.random().toString(36).slice(2, 8);
    const parts = chunks.map((_, i) => `${key}_${rev}_${i}`);
    for (let i = 0; i < parts.length; i++) await be.set(parts[i], chunks[i]);
    await be.set(key, JSON.stringify({ parts, len: text.length }));
  }
  // Данные уже сохранены; неудалённая старая часть только занимает ключ
  for (const p of old) await be.del(p).catch(() => {});
}

async function removeDoc(be, key) {
  let parts = [];
  try { parts = parseHead(key, (await be.get([key]))[key]).parts; } catch { /* всё равно удаляем */ }
  await be.del(key);
  for (const p of parts) await be.del(p).catch(() => {});
}

/* ---------- проверка данных ---------- */

const bad = (what) => { throw new Error(`Неверные данные: ${what}`); };
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isNum = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < 1e7;
export const isTime = (x) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const STATUSES = ['off', 'day', 'night', 'sick', 'vac', 'skip'];

export function checkMonth(m, ym) {
  if (!isObj(m)) bad(ym);
  const out = { ...m, days: m.days ?? {}, tasks: m.tasks ?? [] };
  if (!isObj(out.days) || !Array.isArray(out.tasks)) bad(ym);
  for (const [d, v] of Object.entries(out.days)) {
    if (!isDate(`${ym}-${d}`) || !isObj(v)) bad(`день ${ym}-${d}`);
    if (v.s !== undefined && !STATUSES.includes(v.s)) bad(`статус ${ym}-${d}`);
    if (v.a !== undefined && !(Array.isArray(v.a) && v.a.length === 2 && v.a.every(isTime))) bad(`часы ${ym}-${d}`);
  }
  const ids = new Set();
  for (const t of out.tasks) {
    if (!isObj(t) || typeof t.id !== 'string' || ids.has(t.id) || typeof t.t !== 'string'
      || !isDate(`${ym}-${t.d}`) || (t.h !== undefined && !isTime(t.h)) || (t.e !== undefined && t.e !== 1)) bad(`задача в ${ym}`);
    ids.add(t.id);
  }
  if (out.exp !== undefined) {
    if (!Array.isArray(out.exp)) bad(`траты ${ym}`);
    const seen = new Set();
    for (const e of out.exp) {
      if (!isObj(e) || typeof e.id !== 'string' || seen.has(e.id) || typeof e.t !== 'string' || !isDate(`${ym}-${e.d}`)
        || !Number.isInteger(e.c) || e.c <= 0 || !Object.hasOwn(CATS, e.g)) bad(`трата в ${ym}`);
      seen.add(e.id);
    }
  }
  for (const k of ['norm', 'bonus', 'job2', 'fact']) if (out[k] !== undefined && !isNum(out[k])) bad(`${k} в ${ym}`);
  return out;
}

export function checkSettings(s) {
  if (!isObj(s)) bad('настройки');
  const out = { ...clone(DEFAULT_SETTINGS), ...s };
  if (!Array.isArray(out.rates) || !out.rates.every((r) => isObj(r) && isDate(r.from) && isNum(r.rate))) bad('ставки');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (typeof v === 'number' && !isNum(out[k])) bad(k);
  if (out.saveBase !== null && !(Number.isFinite(out.saveBase) && Math.abs(out.saveBase) < 1e8)) bad('сбережения');
  if (typeof out.payOT !== 'boolean') bad('payOT');
  return out;
}

const keyOf = (ym) => `m_${ym.replace('-', '_')}`;
const ymOfKey = (key) => key.slice(2).replace('_', '-');
const MONTH_KEY = /^m_\d{4}_(0[1-9]|1[0-2])$/;
const isEmpty = (m) => Object.keys(m).every((k) =>
  m[k] === undefined || (typeof m[k] === 'object' && Object.keys(m[k]).length === 0));

/* ---------- состояние приложения ---------- */

// Изменение — функция над документом. Она сразу применяется в памяти, а при записи
// повторяется поверх свежих данных из облака: телефон и компьютер не затирают друг друга.
export class Store {
  constructor(backend, { onStatus = () => {}, onRemote = () => {} } = {}) {
    Object.assign(this, { be: backend, onStatus, onRemote });
    this.data = { settings: clone(DEFAULT_SETTINGS), months: {} };
    this.pending = [];
    this.error = null;
    this.chain = Promise.resolve();
  }

  lock(fn) {
    const p = this.chain.then(fn);
    this.chain = p.catch(() => {});
    return p;
  }

  check(key, raw) {
    return key === 'settings' ? checkSettings(raw ?? {}) : checkMonth(raw ?? {}, ymOfKey(key));
  }

  put(key, doc) {
    for (const op of this.pending) if (op.key === key) op.fn(doc);
    if (key === 'settings') this.data.settings = doc; else this.data.months[ymOfKey(key)] = doc;
  }

  load() {
    return this.lock(async () => {
      const keys = (await this.be.keys()).filter((k) => k === 'settings' || MONTH_KEY.test(k));
      const raw = await this.be.get(keys);
      const heads = keys.map((k) => [k, parseHead(k, raw[k])]);
      const parts = await this.be.get(heads.flatMap(([, h]) => h.parts));
      const docs = heads.map(([k, h]) => [k, this.check(k, h.parts.length ? joinParts(k, h, parts) : h.doc)]);
      const before = JSON.stringify(this.data);
      this.data = { settings: clone(DEFAULT_SETTINGS), months: {} };
      for (const [k, d] of docs) this.put(k, d);
      for (const op of this.pending) if (!docs.some(([k]) => k === op.key)) this.put(op.key, this.check(op.key, null));
      if (JSON.stringify(this.data) !== before) this.onRemote();
    });
  }

  settings(fn) { return this.update('settings', fn); }
  month(ym, fn) { return this.update(keyOf(ym), fn); }

  update(key, fn) {
    const ym = ymOfKey(key);
    fn(key === 'settings' ? this.data.settings : (this.data.months[ym] ??= { days: {}, tasks: [] }));
    this.pending.push({ key, fn });
    return this.flush();
  }

  // true — всё сохранено. Ошибка не теряется: правка остаётся в очереди до повтора.
  flush() {
    this.onStatus();
    return this.lock(async () => {
      try {
        while (this.pending.length) {
          const { key } = this.pending[0];
          const ops = this.pending.filter((o) => o.key === key);
          const doc = this.check(key, await readDoc(this.be, key));
          for (const o of ops) o.fn(doc);
          if (key !== 'settings' && isEmpty(doc)) await removeDoc(this.be, key);
          else await writeDoc(this.be, key, doc);
          this.pending = this.pending.filter((o) => !ops.includes(o));
          const before = JSON.stringify(this.data);
          this.put(key, doc);
          if (JSON.stringify(this.data) !== before) this.onRemote();
        }
        this.error = null;
      } catch (e) {
        this.error = e.message || String(e);
      }
      this.onStatus();
      return !this.error;
    });
  }

  exportText() {
    return JSON.stringify({ app: 'grafik', version: 1, exportedAt: new Date().toISOString(), ...this.data });
  }

  static parse(text) {
    let v;
    try { v = JSON.parse(text); } catch { throw new Error('Это не JSON: файл или текст повреждён'); }
    if (!isObj(v) || v.app !== 'grafik' || v.version !== 1 || !isObj(v.months)) {
      throw new Error('Это не резервная копия «Мой график»');
    }
    const months = {};
    for (const [ym, m] of Object.entries(v.months)) {
      if (!MONTH_KEY.test(keyOf(ym))) bad(`месяц ${ym}`);
      months[ym] = checkMonth(m, ym);
    }
    return { settings: checkSettings(v.settings), months };
  }

  // Полная замена данных. Лишнее удаляется в самом конце.
  replaceAll(next) {
    return this.lock(async () => {
      const keep = new Set(['settings']);
      await writeDoc(this.be, 'settings', next.settings);
      for (const [ym, m] of Object.entries(next.months)) {
        if (isEmpty(m)) continue;
        keep.add(keyOf(ym));
        await writeDoc(this.be, keyOf(ym), m);
      }
      for (const k of await this.be.keys()) if (MONTH_KEY.test(k) && !keep.has(k)) await removeDoc(this.be, k);
      this.pending = [];
      this.error = null;
      this.data = clone(next);
      this.onStatus();
    });
  }
}
