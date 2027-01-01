import test from 'node:test';
import assert from 'node:assert/strict';
import { guess, summary, frequent } from '../js/expenses.js';
import { checkMonth } from '../js/storage.js';
const e = (t, c, g, id = t + c) => ({ id, d: '01', t, c, g });

test('категория по словам и по прошлому выбору', () => {
  assert.equal(guess('Купил кофе'), 'cafe');
  assert.equal(guess('Интернет'), 'net');
  assert.equal(guess('что-то'), 'other');
  assert.equal(guess(' КОФЕ', [e('кофе', 1, 'fun')]), 'fun');
});
test('итоги: накопления отдельно от трат', () => {
  const s = summary([e('Кофе', 310, 'cafe'), e('кофе', 290, 'cafe'), e('Сыр', 10, 'food'), e('Копилка', 5000, 'save')]);
  assert.deepEqual([s.spent, s.saved], [610, 5000]);
  assert.deepEqual(s.groups.map((g) => [g.g, g.c]), [['cafe', 600], ['food', 10]]);
  assert.deepEqual(s.groups[0].items, [{ t: 'Кофе', c: 600, n: 2 }]);
  assert.equal(frequent([e('Сыр', 1, 'food'), e('Кофе', 2, 'cafe'), e('кофе', 3, 'cafe')])[0].c, 2);
});
test('проверка трат при импорте', () => {
  assert.ok(checkMonth({ exp: [e('Кофе', 310, 'cafe')] }, '2027-02'));
  for (const bad of [e('К', 1.5, 'cafe'), e('К', -1, 'cafe'), { ...e('К', 1, 'cafe'), d: '30' }, e('К', 1, 'нет')]) {
    assert.throws(() => checkMonth({ exp: [bad] }, '2027-02'));
  }
});
