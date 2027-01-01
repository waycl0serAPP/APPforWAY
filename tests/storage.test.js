import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryBackend, readDoc, split, Store, telegramBackend, writeDoc } from '../js/storage.js';

const task = (id, t = 'x') => ({ id, d: '05', t });

test('длинный месяц делится на части и собирается обратно', async () => {
  const be = memoryBackend();
  const doc = { days: {}, tasks: Array.from({ length: 200 }, (_, i) => task(`t${i}`, 'Задача 🙂 '.repeat(8))) };
  await writeDoc(be, 'm_2027_02', doc);
  assert.ok(be.map.size > 2);
  for (const v of be.map.values()) assert.ok(Buffer.byteLength(v) <= 4096);
  assert.deepEqual(await readDoc(be, 'm_2027_02'), doc);
  await writeDoc(be, 'm_2027_02', { days: {}, tasks: [] });
  assert.deepEqual([...be.map.keys()], ['m_2027_02']);
  assert.equal(split('🙂'.repeat(3000)).join(''), '🙂'.repeat(3000));
});

test('обрыв записи не портит старые данные', async () => {
  const be = memoryBackend();
  await writeDoc(be, 'm_2027_02', { days: {}, tasks: [task('a')] });
  const set = be.set;
  let n = 0;
  be.set = async (k, v) => { if (++n === 2) throw new Error('сеть'); return set(k, v); };
  await assert.rejects(writeDoc(be, 'm_2027_02', { tasks: [task('b', 'я'.repeat(9000))] }));
  assert.equal((await readDoc(be, 'm_2027_02')).tasks[0].id, 'a');
});

test('два устройства не затирают друг друга', async () => {
  const be = memoryBackend();
  const a = new Store(be), b = new Store(be);
  await a.load(); await b.load();
  await a.month('2027-02', (m) => { m.tasks.push(task('a')); });
  await b.month('2027-02', (m) => { m.days['08'] = { s: 'off' }; });
  assert.equal(b.data.months['2027-02'].tasks.length, 1);
  await a.load();
  assert.equal(a.data.months['2027-02'].days['08'].s, 'off');
});

test('ошибка видна, правка остаётся и сохраняется повтором', async () => {
  const be = memoryBackend();
  const s = new Store(be);
  const set = be.set;
  be.set = async () => { throw new Error('нет места'); };
  assert.equal(await s.month('2027-02', (m) => { m.fact = 5; }), false);
  assert.match(s.error, /нет места/);
  await s.load();
  assert.equal(s.data.months['2027-02'].fact, 5);
  be.set = set;
  assert.equal(await s.flush(), true);
  assert.equal((await readDoc(be, 'm_2027_02')).fact, 5);
});

test('экспорт и импорт', async () => {
  const a = new Store(memoryBackend());
  await a.month('2027-02', (m) => { m.tasks.push(task('a')); });
  await a.settings((s) => { s.job2 = 7; });
  const b = new Store(memoryBackend());
  await b.month('2027-05', (m) => { m.fact = 1; });
  await b.replaceAll(Store.parse(a.exportText()));
  await b.load();
  assert.deepEqual(b.data, a.data);
  for (const t of ['{', '{}', '{"app":"grafik","version":1,"months":{"2027-02":{"days":{"31":{}}}},"settings":{}}']) {
    assert.throws(() => Store.parse(t));
  }
});

test('CloudStorage: ошибка и отказ превращаются в исключение', async () => {
  const be = telegramBackend({
    setItem: (k, v, cb) => (k === 'e' ? cb('QUOTA') : cb(null, false)),
    getKeys: () => { throw new Error('unsupported'); },
  });
  await assert.rejects(be.set('e', ''), /QUOTA/);
  await assert.rejects(be.set('f', ''), /не сохранил/);
  await assert.rejects(be.keys(), /unsupported/);
});
