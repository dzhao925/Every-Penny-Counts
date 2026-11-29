window.ReserveLedger = (() => {
  'use strict';

  const { validDate, validMonth, maxCents, money } = Ledger;
  const maxRate = 90000000000;
  const monthNumber = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const amount = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

  function normalize(raw, categories, version = 4) {
    const invalid = () => { throw new Error('储备信封的备份格式无效。'); };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length > 100) invalid();
    const reserves = {};
    for (const [key, item] of Object.entries(raw)) {
      if (!/^[a-f0-9]{24}$/.test(key) || !item || typeof item !== 'object' || Array.isArray(item)) invalid();
      const { name, category, startMonth, targetDate, targetCents, rates, endedMonth } = item;
      if (typeof name !== 'string' || !name.trim() || name.length > 36 || typeof category !== 'string' || !Object.hasOwn(categories, category) || categories[category].type !== 'expense') invalid();
      if (!validMonth(startMonth) || !validDate(targetDate) || targetDate.slice(0, 7) < startMonth || !amount(targetCents, 1, maxCents)) invalid();
      if (!Array.isArray(rates) || !rates.length || rates.length > 2400 || rates[0]?.month !== startMonth) invalid();
      if (endedMonth !== null && (!validMonth(endedMonth) || endedMonth < startMonth)) invalid();
      let last = '';
      const schedule = rates.map(rate => {
        if (!rate || !validMonth(rate.month) || rate.month <= last || !amount(rate.cents, 0, maxRate)) invalid();
        last = rate.month;
        if (Object.hasOwn(rate, 'stopAtCents')) {
          if (version < 4 || !amount(rate.stopAtCents, 1, maxCents)) invalid();
          return { month: rate.month, cents: rate.cents, stopAtCents: rate.stopAtCents };
        }
        return { month: rate.month, cents: rate.cents };
      });
      reserves[key] = { name, category, startMonth, targetDate, targetCents, rates: schedule, endedMonth };
    }
    return reserves;
  }

  const termsAt = (plan, month) => plan.rates.findLast(rate => rate.month <= month);
  function rateAt(plan, month) {
    if (plan.endedMonth && month >= plan.endedMonth) return 0;
    return termsAt(plan, month)?.cents ?? 0;
  }

  function allocationEvents(state) {
    const events = new Map();
    const funding = new Map();
    for (const entry of state.entries) {
      if (!Object.hasOwn(entry, 'reserveId') && !Object.hasOwn(entry, 'reserveCents')) continue;
      const plan = typeof entry.reserveId === 'string' ? state.reserves[entry.reserveId] : undefined;
      if (entry.type !== 'expense' || !plan || plan.category !== entry.category || !amount(entry.reserveCents, 1, entry.cents) || entry.date.slice(0, 7) < plan.startMonth) throw new Error('储备使用金额须在原支出范围内，且支出日期和分类须符合信封。');
      if (!events.has(entry.reserveId)) events.set(entry.reserveId, []);
      events.get(entry.reserveId).push({ date: entry.date, delta: -entry.reserveCents });
      funding.set(entry.id, { key: entry.reserveId, left: entry.reserveCents });
    }
    if (!funding.size) return events;
    const refunds = state.entries.filter(entry => entry.type === 'refund' && funding.has(entry.refundOf));
    refunds.sort((a, b) => a.date.localeCompare(b.date));
    for (const refund of refunds) {
      const use = funding.get(refund.refundOf);
      const restored = Math.min(use.left, refund.cents);
      if (restored) events.get(use.key).push({ date: refund.date, delta: restored });
      use.left -= restored;
    }
    for (const list of events.values()) list.sort((a, b) => a.date.localeCompare(b.date) || a.delta - b.delta);
    return events;
  }

  // Apply month-start accrual before dated payments and refunds. Jump over quiet months.
  function balanceAt(plan, events, day) {
    let cursor = monthNumber(plan.startMonth);
    const end = plan.endedMonth ? monthNumber(plan.endedMonth) : Infinity;
    let index = 0;
    let terms = plan.rates[0];
    let planned = 0;
    let available = 0;
    let stopped = false;

    function accrueThrough(date) {
      const until = Math.min(monthNumber(date) + 1, end);
      while (cursor < until) {
        const next = plan.rates[index + 1];
        const boundary = next ? monthNumber(next.month) : Infinity;
        if (cursor === boundary) {
          if (next.stopAtCents !== terms.stopAtCents) stopped = false;
          terms = plan.rates[++index];
          continue;
        }
        const months = Math.min(until, boundary) - cursor;
        let contribution = months * terms.cents;
        if (terms.stopAtCents) {
          contribution = stopped ? 0 : Math.min(contribution, Math.max(0, terms.stopAtCents - available));
        }
        available += contribution;
        planned += contribution;
        if (terms.stopAtCents && available >= terms.stopAtCents) stopped = true;
        cursor += months;
      }
    }

    for (const event of events) {
      if (event.date > day) break;
      accrueThrough(event.date);
      available += event.delta;
      if (available < 0) throw new Error(`「${plan.name}」在 ${event.date} 储备不足 ${money(-available)}。请调整使用金额、日期或相关记录。`);
      if (terms.stopAtCents && available >= terms.stopAtCents) stopped = true;
    }
    accrueThrough(day);
    return { planned, available, stopped };
  }

  function checkAllocations(state) {
    for (const [key, events] of allocationEvents(state)) balanceAt(state.reserves[key], events, events.at(-1).date);
  }

  function snapshots(state, date) {
    const grouped = allocationEvents(state);
    return Object.entries(state.reserves).map(([id, plan]) => {
      const events = grouped.get(id) ?? [];
      const month = date.slice(0, 7);
      const { planned, available, stopped } = balanceAt(plan, events, date);
      const gap = Math.max(0, plan.targetCents - available);
      const forecast = balanceAt(plan, events, plan.targetDate);
      const status = month < plan.startMonth ? '待开始' : plan.endedMonth && month >= plan.endedMonth ? '已结束' : stopped ? '达标停存' : rateAt(plan, month) === 0 ? '已暂停' : '进行中';
      return { id, ...plan, status, planned, available, gap, projected: forecast.available, reached: stopped, forecastReached: forecast.stopped && termsAt(plan, plan.targetDate)?.stopAtCents === plan.targetCents };
    });
  }

  function changeRate(plan, month, cents, stopAtCents = termsAt(plan, month)?.stopAtCents) {
    const rate = { month, cents };
    if (stopAtCents != null) rate.stopAtCents = stopAtCents;
    const rates = [...plan.rates.filter(rate => rate.month !== month), rate];
    rates.sort((a, b) => a.month.localeCompare(b.month));
    return { ...plan, rates };
  }

  function remove(state, key) {
    if (!Object.hasOwn(state.reserves, key)) throw new Error('找不到这个储备信封。');
    if (state.entries.some(entry => entry.reserveId === key)) throw new Error('此信封有关联支出。可以结束计划并保留历史。');
    const reserves = { ...state.reserves };
    delete reserves[key];
    return { ...state, reserves };
  }

  return { normalize, maxRate, termsAt, rateAt, checkAllocations, snapshots, changeRate, remove };
})();
