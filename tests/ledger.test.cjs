const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const files = join(__dirname, '..', 'app');
const source = readFileSync(join(files, 'ledger.js'), 'utf8');
const reserveSource = readFileSync(join(files, 'reserves.js'), 'utf8');
const fixture = {
  version: 1,
  mode: 'personal',
  entries: [
    { id: 'old-rent', date: '2025-12-31', type: 'expense', category: 'home', cents: 592570, memo: '年末房租' },
    { id: 'old-salary', date: '2026-01-01', type: 'income', category: 'salary', cents: 700001, memo: '月薪' },
    { id: 'old-food', date: '2026-01-07', type: 'expense', category: 'food', cents: 23001, memo: '买菜' }
  ],
  budgets: { '2025-12': { home: 575000 }, '2026-01': { food: 20000 } }
};

function harness(raw = null) {
  const window = {};
  const localStorage = { getItem: () => raw, setItem: (_key, value) => { raw = value; } };
  runInNewContext(source, { window, localStorage });
  runInNewContext(reserveSource, { window, Ledger: window.Ledger });
  return { ledger: window.Ledger, reserves: window.ReserveLedger, raw: () => raw };
}

test('opening a v1 ledger preserves its stored bytes, records, cents, and monthly plans', () => {
  const original = JSON.stringify(fixture);
  const { ledger, raw } = harness(original);
  const { state, storage } = ledger.load('2026-11-29');
  assert.equal(storage, 'ready');
  assert.equal(state.version, 4);
  assert.equal(raw(), original);
  assert.equal(JSON.stringify(state.entries), JSON.stringify(fixture.entries));
  assert.equal(JSON.stringify(state.budgets), JSON.stringify(fixture.budgets));
  assert.equal(ledger.monthStats(state, '2025-12').balance, -592570);
  assert.equal(ledger.monthStats(state, '2026-01').balance, 677000);
  ledger.save(state, original);
  assert.equal(JSON.parse(raw()).version, 4);
});

test('rename and archive retain history, categories remain usable in backup and statistics', () => {
  const { ledger } = harness();
  const state = ledger.validate(fixture);
  state.categories.food = { ...state.categories.food, name: '家庭采购', active: false };
  const custom = 'custom-0123456789abcdef01234567';
  state.categories[custom] = { name: '宠物医疗', icon: 'paw', color: 'rose', type: 'expense', active: true };
  state.entries.push({ id: 'cat-vet', date: '2026-01-29', type: 'expense', category: custom, cents: 2001, memo: '' });
  const reloaded = ledger.validate(JSON.parse(JSON.stringify(state)));
  assert.equal(reloaded.categories.food.name, '家庭采购');
  assert.equal(ledger.categoryKeys(reloaded, 'expense').includes('food'), false);
  const month = ledger.monthStats(reloaded, '2026-01');
  assert.equal(month.envelopes.find(item => item.key === 'food').remaining, -3001);
  assert.equal(month.envelopes.find(item => item.key === custom).limit, 0);
  assert.equal(month.expense, 25002);
  assert.equal(ledger.monthStats(reloaded, '2026-02').envelopes.some(item => item.key === 'food'), false);
  assert.equal(ledger.validate(fixture).categories.food.name, '餐饮买菜');
});

test('rejects malformed arrays, duplicate records, invalid dates, and missing categories', () => {
  const { ledger, raw } = harness(JSON.stringify(fixture));
  const invalidValues = [
    { ...fixture, budgets: [] },
    { ...fixture, entries: [...fixture.entries, fixture.entries[0]] },
    { ...fixture, entries: [{ ...fixture.entries[0], date: '2026-02-29' }] },
    { ...fixture, entries: [{ ...fixture.entries[0], cents: 7.1 }] },
    { ...fixture, entries: [{ ...fixture.entries[0], category: 'salary' }] },
    { ...fixture, entries: [{ ...fixture.entries[0], category: 'toString' }] }
  ];
  for (const value of invalidValues) assert.throws(() => ledger.validate(value), /备份格式/);
  assert.equal(raw(), JSON.stringify(fixture));
});

test('empty months and sub-yuan amounts stay exact', () => {
  const { ledger } = harness();
  const month = ledger.monthStats(ledger.empty(), '2027-01');
  assert.equal(month.balance, 0);
  assert.equal(month.totalBudget, 0);
  assert.equal(ledger.toCents('0.10') + ledger.toCents('0.20'), 30);
  assert.equal(Number.isNaN(ledger.toCents('0.123')), true);
  assert.equal(ledger.money(-9000000000000001), '−¥90,000,000,000,000.01');
});

test('stale saves and partial or mislabelled backups preserve the last complete ledger', () => {
  const { ledger, raw } = harness();
  const a = ledger.load('2026-11-29'), b = ledger.load('2026-11-29');
  const current = ledger.save(ledger.validate(fixture), a.raw);
  assert.throws(() => ledger.save(b.state, b.raw), ledger.StorageConflict);
  const original = JSON.parse(current);
  const { reserves, ...missingReserves } = original;
  const { recurring, ...missingCycles } = original;
  for (const broken of [missingReserves, missingCycles, { ...original, version: 2 },
    { ...fixture, entries: [{ ...fixture.entries[0], reserveId: 'nonexistent' }] },
    { ...original, entries: [{ ...original.entries[0], refundOf: 'orphan' }] }]) {
    assert.throws(() => ledger.validate(broken), /备份格式/);
    assert.equal(raw(), current);
  }
  const corrupt = harness('{"version":');
  assert.equal(corrupt.ledger.load('2026-12-01').raw, '{"version":');
  assert.equal(corrupt.raw(), '{"version":');
});

test('annual actuals, monetary differences, incomplete years, and remaining allowance use monthly data', () => {
  const { ledger } = harness();
  const state = ledger.validate(fixture);
  state.budgets['2026-12'] = { food: 10000 };
  const historical = ledger.yearStats(state, '2025', '2026-07-01');
  assert.equal(historical.balance, -592570);
  assert.equal(historical.openCount, 0);
  assert.equal(historical.remaining, -17570);
  const current = ledger.yearStats(state, '2026', '2026-07-01');
  assert.equal(current.months.length, 12);
  assert.equal(current.months[1].entries.length, 0);
  assert.equal(current.closedCount, 6);
  assert.equal(current.expense, 23001);
  assert.equal(current.remaining, 6999);
  assert.equal(current.openAllowance, 6999);
  assert.equal(current.openAverage, 1166);
  assert.equal(current.plannedReduction, 3001);
  assert.equal(current.ranked[0].key, 'food');
  const future = ledger.yearStats(state, '2027', '2026-07-01');
  assert.equal(future.openCount, 12);
  assert.equal(future.expense, 0);
});

test('annual drafts preserve seasonal months, offer safe merges, and only replace the target year', () => {
  const { ledger } = harness();
  const state = ledger.validate(fixture);
  state.budgets['2027-01'] = { food: 14500 };
  state.budgets['2027-05'] = { home: 1000 };
  const draft = ledger.draftYear(state, '2027', 'actual');
  assert.equal(draft['2027-01'].food, 23001);
  assert.equal(draft['2027-02'], undefined);
  assert.equal(ledger.draftYear(state, '2027', 'budget')['2027-01'].food, 20000);
  const merged = ledger.applyYearDraft(state.budgets, '2027', draft, false);
  assert.equal(merged['2027-01'].food, 14500);
  assert.equal(merged['2027-05'].home, 1000);
  const replaced = ledger.applyYearDraft(state.budgets, '2027', draft, true);
  assert.equal(replaced['2027-05'], undefined);
  assert.equal(replaced['2027-01'].food, 23001);
  assert.equal(replaced['2026-01'].food, 20000);
  assert.equal(replaced['2025-12'].home, 575000);
  assert.equal(state.budgets['2027-01'].food, 14500);
  const oldZero = { '2027-01': { food: 0, home: 50 } };
  const filled = ledger.applyYearDraft(oldZero, '2027', draft, false);
  assert.equal(filled['2027-01'].food, 23001);
  assert.equal(filled['2027-01'].home, 50);
  assert.equal(oldZero['2027-01'].food, 0);
});

test('year allowance includes November spending and handles excess and year boundaries', () => {
  const { ledger } = harness();
  const state = ledger.demo('2026-11-29');
  let stats = ledger.yearStats(state, '2026', '2026-11-29');
  assert.equal(stats.totalBudget, 12727000);
  assert.equal(stats.expense, 10420832);
  assert.equal(stats.openAllowance, 2306168);
  assert.equal(stats.openAverage, 1153084);
  assert.equal(stats.openCount, 2);
  const onPlan = ledger.empty();
  onPlan.budgets['2026-11'] = { home: 10000 };
  onPlan.entries = [{ id: 'bill', type: 'expense', category: 'home', date: '2026-11-29', cents: 3000, memo: '' }];
  assert.equal(ledger.yearStats(onPlan, '2026', '2026-11-29').plannedReduction, 0);
  assert.equal(ledger.yearStats(onPlan, '2026', '2026-11-29').openAllowance, 7000);
  state.entries.push({ id: 'excess', date: '2026-11-29', type: 'expense', category: 'home', cents: 2500000, memo: '' });
  stats = ledger.yearStats(state, '2026', '2026-11-29');
  assert.equal(stats.openAllowance, -193832);
  assert.equal(stats.openAverage, 0);
  assert.equal(ledger.yearStats(state, '2026', '2027-01-01').openCount, 0);
  state.budgets['2027-01'] = { home: 120001 };
  stats = ledger.yearStats(state, '2027', '2026-12-31');
  assert.equal(stats.openCount, 12);
  assert.equal(stats.openAverage, 10000);
  assert.equal(stats.openAllowance, 120001);
});

test('cycles honor month ends, leap years, and intervals without counting plans as actuals', () => {
  const { ledger } = harness();
  const state = ledger.empty();
  const monthly = '111111111111111111111111';
  const quarterly = '222222222222222222222222';
  const yearly = '333333333333333333333333';
  state.recurring.rules = {
    [monthly]: { start: '2026-01-31', cents: 125001, memo: '月底房租', category: 'home', frequency: 'monthly', active: true },
    [quarterly]: { start: '2026-10-31', cents: 29001, memo: '季度物业', category: 'home', frequency: 'quarterly', active: true },
    [yearly]: { start: '2024-02-29', cents: 32222, memo: '年度稿酬', category: 'extra', frequency: 'yearly', active: true }
  };
  const find = (month, id) => ledger.scheduledForMonth(state, month).find(item => item.ruleId === id);
  assert.equal(find('2026-02', monthly).date, '2026-02-28');
  assert.equal(find('2026-03', monthly).date, '2026-03-31');
  assert.equal(find('2027-01', quarterly).date, '2027-01-31');
  assert.equal(find('2027-02', quarterly), undefined);
  assert.equal(find('2028-02', yearly).date, '2028-02-29');
  assert.equal(find('2027-02', yearly).date, '2027-02-28');
  assert.equal(ledger.monthStats(state, '2027-01').expense, 0);
  assert.equal(ledger.yearStats(state, '2027', '2026-12-01').income, 0);
  assert.throws(() => ledger.resolveOccurrence(state, quarterly, '2027-01', '2027-01-30', 'posted'), /无法处理/);
});

test('posted or skipped periods stay settled through rule edits, record deletion and backup restore', () => {
  const { ledger } = harness();
  const id = '444444444444444444444444';
  const state = ledger.empty();
  state.recurring.rules[id] = { start: '2026-06-30', cents: 34501, memo: '季度工资', category: 'salary', frequency: 'quarterly', active: true };
  assert.equal(ledger.dueOccurrences(state, '2026-09-29').count, 1);
  const posted = ledger.resolveOccurrence(state, id, '2026-06', '2026-09-30', 'posted');
  assert.equal(ledger.monthStats(posted, '2026-06').income, 34501);
  assert.throws(() => ledger.resolveOccurrence(posted, id, '2026-06', '2026-09-30', 'posted'), /无法处理/);
  const skipped = ledger.resolveOccurrence(posted, id, '2026-09', '2026-09-30', 'skipped');
  assert.equal(ledger.monthStats(skipped, '2026-09').income, 0);
  skipped.entries = [];
  skipped.recurring.rules[id].start = '2026-06-01';
  const restored = ledger.validate(JSON.parse(JSON.stringify(skipped)));
  assert.equal(ledger.dueOccurrences(restored, '2026-09-30').count, 0);
  assert.equal(ledger.dueOccurrences(restored, '2026-12-02').count, 1);
  restored.recurring.rules[id].active = false;
  assert.equal(ledger.dueOccurrences(restored, '2026-12-02').count, 0);
});

test('linked refunds restore category budgets in their own month and year, without changing ordinary income', () => {
  const { ledger } = harness();
  const state = ledger.empty();
  state.budgets = { '2026-11': { daily: 50000 }, '2027-01': { daily: 50000 } };
  state.entries = [
    { id: 'clothes', date: '2026-11-06', type: 'expense', category: 'daily', cents: 30000, memo: '' },
    { id: 'part-1', date: '2026-11-29', type: 'refund', category: 'daily', cents: 20000, memo: '', refundOf: 'clothes' },
    { id: 'part-2', date: '2027-01-05', type: 'refund', category: 'daily', cents: 9999, memo: '', refundOf: 'clothes' },
    { id: 'cashback', date: '2027-01-08', type: 'income', category: 'refund', cents: 150, memo: '' }
  ];
  const restored = ledger.validate(JSON.parse(JSON.stringify(state)));
  const november = ledger.monthStats(restored, '2026-11');
  const january = ledger.monthStats(restored, '2027-01');
  assert.equal(november.grossExpense, 30000);
  assert.equal(november.expense, 10000);
  assert.equal(november.envelopes.find(item => item.key === 'daily').remaining, 40000);
  assert.equal(january.expense, -9999);
  assert.equal(january.income, 150);
  assert.equal(january.balance, 10149);
  assert.equal(january.envelopes.find(item => item.key === 'daily').remaining, 59999);
  assert.equal(ledger.cumulative(january.entries, 8).at(-1), -9999);
  assert.equal(ledger.yearStats(restored, '2027', '2027-01-08').remaining, 59999);
  restored.entries = restored.entries.filter(item => item.id !== 'part-2');
  assert.equal(ledger.monthStats(restored, '2027-01').expense, 0);
});

test('refund validation rejects duplicate IDs, excessive totals, missing originals, dates, and category changes', () => {
  const { ledger } = harness();
  const state = ledger.empty();
  const original = { id: 'purchase', date: '2026-12-31', type: 'expense', category: 'daily', cents: 30001, memo: '' };
  const refund = { id: 'credit', date: '2027-01-01', type: 'refund', category: 'daily', cents: 30001, memo: '', refundOf: original.id };
  assert.equal(ledger.validate({ ...state, entries: [original, refund] }).entries.length, 2);
  for (const entries of [[refund], [original, refund, refund], [original, refund, { ...refund, id: 'another', cents: 1 }], [original, { ...refund, date: '2026-12-30' }], [{ ...original, category: 'food' }, refund]]) {
    assert.throws(() => ledger.validate({ ...state, entries }), /备份格式|退款/);
  }
  const { reserves, ...older } = state;
  older.categories.daily = { ...older.categories.daily, name: '家庭采购', active: false };
  older.recurring.rules['bbbbbbbbbbbbbbbbbbbbbbbb'] = { start: '2026-10-01', frequency: 'monthly', category: 'salary', cents: 600000, memo: '月薪', active: true };
  const v2 = ledger.validate({ ...older, version: 2, entries: [original] });
  assert.equal(v2.version, 4);
  assert.equal(v2.entries[0].cents, 30001);
  assert.equal(v2.categories.daily.name, '家庭采购');
  assert.equal(v2.categories.daily.active, false);
  assert.equal(v2.recurring.rules['bbbbbbbbbbbbbbbbbbbbbbbb'].cents, 600000);
  assert.equal(Object.keys(v2.reserves).length, 0);
});

test('incoming refunds cannot hide a purchase in an unbudgeted category', () => {
  const { ledger } = harness();
  const state = ledger.empty();
  const bill = { id: 'bill', type: 'expense', date: '2026-12-25', category: 'daily', cents: 1000, memo: '' };
  state.entries = [bill, { ...bill, id: 'new', date: '2027-01-03', cents: 300 },
    { ...bill, id: 'credit', type: 'refund', date: '2027-01-04', refundOf: 'bill' }];
  const january = ledger.monthStats(ledger.validate(state), '2027-01');
  const category = january.envelopes.find(item => item.key === 'daily');
  assert.equal(category.hasPurchases, true);
  assert.equal(category.spent, -700);
  assert.equal(january.balance, 700);
});

const reserveKey = 'ca0aca0aca0aca0aca0aca0a';
const insurance = { name: '保险储备', category: 'home', startMonth: '2027-01', targetDate: '2027-12-15', targetCents: 600000, rates: [{ month: '2027-01', cents: 50000 }], endedMonth: null };

test('reserve accumulates each month, crosses years, and pause and rate changes respect earlier months', () => {
  const { ledger, reserves } = harness();
  const state = ledger.empty();
  state.reserves[reserveKey] = insurance;
  const at = date => reserves.snapshots(state, date)[0];
  assert.equal(at('2026-12-31').available, 0);
  assert.equal(at('2027-01-01').available, 50000);
  assert.equal(at('2027-02-01').available, 100000);
  assert.equal(at('2027-06-01').available, 300000);
  assert.equal(at('2027-06-01').projected, 600000);
  assert.equal(at('2028-01-01').available, 650000);
  assert.equal(at('2027-12-01').gap, 0);
  state.reserves[reserveKey] = reserves.changeRate(insurance, '2027-07', 0);
  assert.equal(at('2027-08-01').available, 300000);
  assert.equal(at('2027-08-01').status, '已暂停');
  state.reserves[reserveKey] = reserves.changeRate(state.reserves[reserveKey], '2027-09', 20001);
  assert.equal(at('2027-10-01').available, 340002);
  state.reserves[reserveKey] = { ...state.reserves[reserveKey], endedMonth: '2027-11' };
  assert.equal(at('2028-01-01').available, 340002);
  assert.equal(at('2028-01-01').status, '已结束');
  assert.equal(ledger.yearStats(state, '2027', '2027-10-01').expense, 0);
  assert.equal(ledger.yearStats(state, '2027', '2027-10-01').totalBudget, 0);
});

test('partial reserve allocation and linked refunds transfer only available planning capacity', () => {
  const { ledger, reserves } = harness();
  const state = ledger.empty();
  state.reserves[reserveKey] = { ...insurance, startMonth: '2027-06', rates: [{ month: '2027-06', cents: 50000 }] };
  const use = { id: 'payment', type: 'expense', category: 'home', date: '2027-06-12', cents: 75000, memo: '', reserveId: reserveKey, reserveCents: 50000 };
  const refund = { id: 'refund', type: 'refund', category: 'home', date: '2027-06-14', cents: 60000, memo: '', refundOf: use.id };
  state.entries = [use, refund];
  let restored = ledger.validate(JSON.parse(JSON.stringify(state)));
  assert.equal(reserves.snapshots(restored, use.date)[0].available, 0);
  assert.equal(reserves.snapshots(restored, refund.date)[0].available, 50000);
  assert.equal(ledger.monthStats(restored, '2027-06').expense, 15000);
  assert.equal(ledger.monthStats(restored, '2027-06').envelopes.find(item => item.key === 'home').spent, 15000);
  assert.throws(() => ledger.validate({ ...state, entries: [{ ...use, reserveCents: 50001 }] }), /储备不足/);
  assert.throws(() => ledger.validate({ ...state, entries: [{ ...use, date: '2027-05-12' }] }), /信封/);
  const secondPayment = { ...use, id: 'next-payment', date: '2027-06-15' };
  restored = ledger.validate({ ...state, entries: [use, refund, secondPayment] });
  assert.equal(reserves.snapshots(restored, secondPayment.date)[0].available, 0);
  assert.throws(() => ledger.validate({ ...state, entries: [use, secondPayment] }), /储备不足/);
  assert.throws(() => ledger.validate({ ...state, entries: [{ ...use, reserveId: 'missing' }, refund] }), /信封/);
});

test('goal policy preserves v3 history, stops on the final cent and never restarts just because the reserve is spent', () => {
  const { ledger, reserves } = harness();
  const old = { ...ledger.empty(), version: 3, reserves: { [reserveKey]: insurance } };
  const state = ledger.validate(old);
  const at = date => reserves.snapshots(state, date)[0];
  assert.equal(at('2028-01-01').available, 650000);
  state.reserves[reserveKey] = { ...reserves.changeRate(insurance, '2027-03', 50000, 125001), targetCents: 125001 };
  assert.equal(at('2027-02-28').available, 100000);
  assert.equal(at('2027-03-01').planned, 125001);
  const pay = { id: 'pay', date: '2027-03-01', type: 'expense', category: 'home', cents: 125001, reserveId: reserveKey, reserveCents: 125001, memo: '' };
  state.entries = [pay];
  assert.equal(at('2028-01-01').available, 0);
  assert.equal(at('2028-01-01').status, '达标停存');
  assert.throws(() => reserves.remove(state, reserveKey), /关联支出/);
  state.entries.push({ id: 'credit', type: 'refund', category: 'home', date: '2028-01-05', cents: 11, refundOf: pay.id, memo: '' });
  assert.equal(at('2028-01-05').available, 11);
  assert.equal(ledger.yearStats(state, '2028', '2028-01-05').expense, -11);
  state.reserves[reserveKey] = reserves.changeRate(state.reserves[reserveKey], '2028-03', 600, null);
  assert.equal(at('2028-02-29').available, 11);
  assert.equal(at('2028-03-01').available, 611);
  assert.equal(ledger.validate(JSON.parse(JSON.stringify(state))).reserves[reserveKey].rates[1].stopAtCents, 125001);
  assert.throws(() => ledger.validate({ ...state, version: 3 }), /储备信封/);
  assert.equal(Object.keys(reserves.remove({ ...state, entries: [] }, reserveKey).reserves).length, 0);
  assert.ok(state.reserves[reserveKey]);
});

test('cross-year partial refunds restore only the funded portion and can finish a savings goal mid-month', () => {
  const { ledger, reserves } = harness();
  const state = ledger.empty();
  const plan = { ...insurance, startMonth: '2026-12', targetCents: 101, rates: [{ month: '2026-12', cents: 60, stopAtCents: 101 }] };
  state.reserves[reserveKey] = plan;
  const original = { id: 'coat', type: 'expense', date: '2026-12-31', category: 'home', cents: 81, reserveId: reserveKey, reserveCents: 50, memo: '' };
  const refund = { id: 'one', date: '2027-01-15', type: 'refund', category: 'home', cents: 31, refundOf: 'coat', memo: '' };
  const bill = { ...original, id: 'fee', date: '2027-01-16', cents: 75, reserveCents: 75 };
  state.entries = [bill, refund, original, { ...refund, id: 'two', date: '2027-02-01', cents: 50 }];
  const restored = ledger.validate(JSON.parse(JSON.stringify(state)));
  const at = date => reserves.snapshots(restored, date)[0];
  assert.equal(at('2026-12-31').available, 10);
  assert.equal(at('2027-01-01').available, 70);
  assert.equal(at('2027-01-15').status, '达标停存');
  assert.equal(at('2027-03-01').planned, 120);
  assert.equal(at('2027-03-01').available, 45);
  assert.equal(ledger.yearStats(restored, '2026', '2027-03-01').expense, 81);
  assert.equal(ledger.yearStats(restored, '2027', '2027-03-01').expense, -6);
  assert.throws(() => ledger.validate({ ...restored, entries: restored.entries.filter(e => e.id !== 'one') }), /储备不足/);
  assert.throws(() => ledger.validate({ ...restored, entries: restored.entries.map(e => e.id === 'fee' ? { ...e, date: '2027-01-15' } : e) }), /储备不足/);
});

test('space between rate changes, stopping, pausing and resuming agree with a month-by-month oracle', () => {
  const { ledger, reserves } = harness();
  const state = ledger.empty();
  const schedule = [{ month: '2026-11', cents: 77, stopAtCents: 245 }, { month: '2027-04', cents: 0, stopAtCents: 245 },
    { month: '2027-09', cents: 103, stopAtCents: 766 }, { month: '2028-03', cents: 21 }];
  state.reserves[reserveKey] = { ...insurance, startMonth: '2026-11', targetDate: '2028-12-30', rates: schedule };
  let placed = 0, balance = 0, previousGoal, stopped = false;
  for (let month = '2026-11'; month <= '2028-12'; month = ledger.shiftMonth(month, 1)) {
    const rate = schedule.filter(r => r.month <= month).at(-1);
    if (rate.stopAtCents !== previousGoal) stopped = false;
    previousGoal = rate.stopAtCents;
    const add = stopped ? 0 : Math.min(rate.cents, rate.stopAtCents ? Math.max(0, rate.stopAtCents - balance) : rate.cents);
    balance += add; placed += add;
    if (rate.stopAtCents && balance >= rate.stopAtCents) stopped = true;
    const cents = Math.min(balance, 15);
    state.entries.push({ id: 'bill-' + month, type: 'expense', date: month + '-09', category: 'home', cents: cents + 20, reserveCents: cents, reserveId: reserveKey, memo: '' });
    balance -= cents;
    const snapshot = reserves.snapshots(state, month + '-20')[0];
    assert.deepEqual([snapshot.available, snapshot.planned], [balance, placed], month);
  }
  assert.equal(ledger.validate(state).entries.length, 26);
});

test('zero, negative and fractional cents fail validation and repaired cycle marks survive deletion', () => {
  const { ledger } = harness();
  const rule = 'b'.repeat(24);
  const original = { id: 'cycle-' + rule + '-2028-02', category: 'salary', type: 'income', cents: 1, date: '2028-02-29', memo: '' };
  const state = ledger.empty();
  state.recurring.rules[rule] = { category: 'salary', frequency: 'yearly', start: '2028-02-29', memo: '', cents: 1, active: true };
  for (const cents of [0, -1, 0.1, ledger.maxCents + 1]) assert.throws(() => ledger.validate({ ...state, entries: [{ ...original, cents }] }));
  const restored = ledger.validate({ ...state, entries: [original] });
  restored.entries = [];
  assert.equal(ledger.dueOccurrences(restored, '2028-02-29').count, 0);
  assert.equal(ledger.dueOccurrences(restored, '2029-02-28').count, 1);
});
