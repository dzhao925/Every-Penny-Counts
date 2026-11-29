window.Ledger = (() => {
  'use strict';

  const builtIns = {
    food: { name: '餐饮买菜', icon: 'basket', color: 'sage' },
    home: { name: '住房账单', icon: 'home', color: 'sand' },
    travel: { name: '出行交通', icon: 'bus', color: 'blue' },
    leisure: { name: '休闲娱乐', icon: 'spark', color: 'rose' },
    care: { name: '健康照护', icon: 'heart', color: 'leaf' },
    daily: { name: '日常购物', icon: 'bag', color: 'sand' },
    other: { name: '其他支出', icon: 'dots', color: 'sage' },
    salary: { name: '工资薪酬', icon: 'wallet' },
    extra: { name: '兼职收入', icon: 'spark' },
    refund: { name: '退款返现', icon: 'return' },
    gift: { name: '其他收入', icon: 'dots' }
  };
  const defaultIncome = ['salary', 'extra', 'refund', 'gift'];
  const categoryIcons = { basket: '餐篮', home: '房屋', bus: '公交', spark: '星光', heart: '爱心', bag: '手提袋', dots: '圆点', wallet: '钱包', return: '返还', paw: '爪印', plane: '飞机', leaf: '叶片' };
  const categoryColors = { sage: '鼠尾草绿', sand: '暖沙色', blue: '雾蓝色', rose: '陶粉色', leaf: '淡叶绿' };
  const frequencies = { monthly: 1, quarterly: 3, yearly: 12 };
  const storageKey = 'every-penny-counts-v1';
  const backupMaxBytes = 12 * 1024 * 1024;
  class StorageConflict extends Error {}
  const maxCents = 99999999999;
  const formatter = new Intl.NumberFormat('zh-CN');

  function dateKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function shiftMonth(month, shift) {
    const [year, number] = month.split('-').map(Number);
    return dateKey(new Date(year, number - 1 + shift, 1)).slice(0, 7);
  }

  function daysInMonth(month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(year, number, 0).getDate();
  }

  function validMonth(month) {
    return typeof month === 'string' && /^(19\d{2}|[2-9]\d{3})-(0[1-9]|1[0-2])$/.test(month);
  }

  function validDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const month = date.slice(0, 7);
    const day = Number(date.slice(-2));
    return validMonth(month) && day >= 1 && day <= daysInMonth(month);
  }

  function money(cents) {
    const absolute = Math.abs(cents);
    const remainder = absolute % 100;
    return `${cents < 0 ? '−' : ''}¥${formatter.format((absolute - remainder) / 100)}.${String(remainder).padStart(2, '0')}`;
  }

  function toCents(value) {
    if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return NaN;
    const [whole, fraction = ''] = value.split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  }

  function empty() {
    const categories = Object.fromEntries(Object.entries(builtIns).map(([key, category]) => [key, {
      ...category, color: category.color || 'sage', type: defaultIncome.includes(key) ? 'income' : 'expense', active: true
    }]));
    return { version: 4, mode: 'personal', demoConsent: false, categories, entries: [], budgets: {}, recurring: { rules: {}, marks: {} }, reserves: {} };
  }

  function categoryKeys(state, type, includeArchived = false) {
    return Object.keys(state.categories).filter(key => {
      const category = state.categories[key];
      return (!type || category.type === type) && (includeArchived || category.active);
    });
  }

  function demo(today) {
    const state = { ...empty(), mode: 'demo' };
    const month = today.slice(0, 7);
    const sample = [
      [1, 'home', 4650, '房租和物业'], [1, 'salary', 14500, '月度工资'],
      [2, 'food', 286.4, '周末菜市场'], [3, 'travel', 180, '交通卡充值'],
      [4, 'daily', 185.5, '厨房补给'], [5, 'home', 342.6, '水电和网络费'],
      [6, 'food', 329.8, '超市囤货'], [8, 'care', 265, '家庭药箱和牙线'],
      [8, 'leisure', 188, '周末电影'], [9, 'food', 248, '家人聚餐'],
      [10, 'travel', 121.3, '通勤和打车'], [12, 'food', 368.5, '生鲜和日常买菜'],
      [12, 'daily', 360, '换季家居用品'], [14, 'extra', 1400, '设计项目尾款'],
      [15, 'food', 192.7, '烘焙和早餐食材'], [16, 'leisure', 265, '展览和咖啡'],
      [17, 'travel', 207.5, '周末驾车出游'], [19, 'food', 268, '朋友来家吃饭'],
      [21, 'other', 79, '钥匙配制'], [23, 'leisure', 132, '书店淘书'],
      [24, 'daily', 209, '生活杂货补货'], [25, 'food', 168.6, '楼下超市补货'],
      [26, 'travel', 46, '回家打车'], [27, 'leisure', 86, '周末鲜花'],
      [28, 'food', 126, '两人晚餐']
    ];
    for (let history = 0; history < 16; history++) {
      const key = shiftMonth(month, -history);
      if (!validMonth(key)) continue;
      const availableDays = history ? daysInMonth(key) : Number(today.slice(-2));
      state.budgets[key] = { food: 240000, home: 560000, travel: 90000, leisure: 62000, care: 65000, daily: 100000, other: 40000 };
      sample.forEach(([day, category, amount, memo], index) => {
        if (day > availableDays) return;
        const type = state.categories[category].type;
        const variation = history && type === 'expense' && category !== 'home' ? [1, 1.21, 0.85, 1.11, 0.78, 0.97, 1.34][history % 7] : 1;
        if (history >= 4 && category === 'extra' && history % 3 === 1) return;
        state.entries.push({ id: `demo-${history}-${index}`, date: `${key}-${String(day).padStart(2, '0')}`, type, category, cents: Math.round(amount * 100 * variation), memo });
      });
    }
    return state;
  }

  function validate(value) {
    const invalid = () => { throw new Error('备份格式或金额、日期无效。请使用「有数」导出的 JSON 文件。'); };
    const isDictionary = item => item && typeof item === 'object' && !Array.isArray(item);
    const validAmount = (cents, min = 1) => Number.isInteger(cents) && cents >= min && cents <= maxCents;
    const validMemo = memo => typeof memo === 'string' && memo.length <= 80;
    if (!value || ![1, 2, 3, 4].includes(value.version) || !['demo', 'personal'].includes(value.mode)) invalid();
    if (value.version === 1 && ('categories' in value || 'recurring' in value)) invalid();
    if (value.version < 3 && 'reserves' in value) invalid();
    if (value.version >= 3 && (!isDictionary(value.reserves) || !isDictionary(value.recurring))) invalid();
    if (!Array.isArray(value.entries) || value.entries.length > 20000 || !isDictionary(value.budgets)) invalid();
    const categories = value.version === 1 ? empty().categories : {};
    if (value.version >= 2) {
      if (!isDictionary(value.categories) || Object.keys(value.categories).length > 200 || typeof value.demoConsent !== 'boolean') invalid();
      for (const [key, item] of Object.entries(value.categories)) {
        const knownKey = Object.hasOwn(builtIns, key) || /^custom-[a-f0-9]{24}$/.test(key);
        if (!knownKey || !isDictionary(item)) invalid();
        const { name, icon, color, type, active } = item;
        if (typeof name !== 'string' || !name.trim() || name.length > 24 || !['income', 'expense'].includes(type) || typeof active !== 'boolean') invalid();
        if (typeof icon !== 'string' || !Object.hasOwn(categoryIcons, icon) || typeof color !== 'string' || !Object.hasOwn(categoryColors, color)) invalid();
        categories[key] = { name, icon, color, type, active };
      }
    }
    const ids = new Set();
    const entries = value.entries.map(entry => {
      if (!isDictionary(entry)) invalid();
      const { id, date, type, category, cents, memo } = entry;
      if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id) || ids.has(id) || !validDate(date)) invalid();
      const linked = value.version >= 3 && type === 'refund';
      if (!linked && 'refundOf' in entry) invalid();
      if (value.version < 3 && ('reserveId' in entry || 'reserveCents' in entry)) invalid();
      if (typeof category !== 'string' || !Object.hasOwn(categories, category) || categories[category].type !== (linked ? 'expense' : type) || !validAmount(cents) || !validMemo(memo)) invalid();
      ids.add(id);
      const result = { id, date, type, category, cents, memo };
      if (linked) result.refundOf = entry.refundOf;
      if (value.version >= 3 && (Object.hasOwn(entry, 'reserveId') || Object.hasOwn(entry, 'reserveCents'))) {
        result.reserveId = entry.reserveId;
        result.reserveCents = entry.reserveCents;
      }
      return result;
    });
    checkRefunds(entries);
    const budgets = {};
    for (const [month, amounts] of Object.entries(value.budgets)) {
      if (!validMonth(month) || !amounts || typeof amounts !== 'object' || Array.isArray(amounts)) invalid();
      budgets[month] = {};
      for (const [key, cents] of Object.entries(amounts)) {
        if (!Object.hasOwn(categories, key) || categories[key].type !== 'expense' || !validAmount(cents, 0)) invalid();
        budgets[month][key] = cents;
      }
    }
    const recurring = { rules: {}, marks: {} };
    if (value.version >= 2 && value.recurring !== undefined) {
      const { rules, marks } = value.recurring ?? {};
      if (!isDictionary(rules) || !isDictionary(marks) || Object.keys(rules).length > 100 || Object.keys(marks).length > 40000) invalid();
      for (const [id, rule] of Object.entries(rules)) {
        if (!/^[a-f0-9]{24}$/.test(id) || !isDictionary(rule)) invalid();
        const { start, frequency, category, cents, memo, active } = rule;
        if (!validDate(start) || typeof frequency !== 'string' || !Object.hasOwn(frequencies, frequency) || typeof active !== 'boolean') invalid();
        if (typeof category !== 'string' || !Object.hasOwn(categories, category) || !validAmount(cents) || !validMemo(memo)) invalid();
        recurring.rules[id] = { start, frequency, category, cents, memo, active };
      }
      for (const [id, status] of Object.entries(marks)) {
        const parts = /^cycle-([a-f0-9]{24})-(\d{4}-\d{2})$/.exec(id);
        if (!parts || !Object.hasOwn(recurring.rules, parts[1]) || !validMonth(parts[2]) || !['posted', 'skipped'].includes(status) || (status === 'skipped' && ids.has(id))) invalid();
        recurring.marks[id] = status;
      }
    }
    // Retain deduplication if an older backup contains the entry without its mark.
    for (const { id } of entries) {
      const match = /^cycle-([a-f0-9]{24})-(\d{4}-\d{2})$/.exec(id);
      if (match && recurring.rules[match[1]] && validMonth(match[2])) recurring.marks[id] = 'posted';
    }
    if (Object.keys(recurring.marks).length > 40000) invalid();
    const reserves = value.version >= 3 ? window.ReserveLedger.normalize(value.reserves, categories, value.version) : {};
    const result = { version: 4, mode: value.mode, demoConsent: value.version >= 2 && value.demoConsent, categories, entries, budgets, recurring, reserves };
    window.ReserveLedger.checkAllocations(result);
    return result;
  }

  function checkRefunds(entries) {
    const originals = new Map(entries.filter(entry => entry.type === 'expense').map(entry => [entry.id, entry]));
    const totals = new Map();
    for (const entry of entries) {
      if (entry.type !== 'refund') continue;
      const original = originals.get(entry.refundOf);
      if (!original || original.category !== entry.category) throw new Error('关联退款需要保留同分类的原支出，请先处理相关退款。');
      if (entry.date < original.date) throw new Error('退款日期不能早于原支出日期。');
      const total = (totals.get(original.id) ?? 0) + entry.cents;
      if (total > original.cents) throw new Error('累计退款不能超过原支出金额。');
      totals.set(original.id, total);
    }
  }

  const expenseDelta = entry => entry.type === 'expense' ? entry.cents : entry.type === 'refund' ? -entry.cents : 0;

  function load(today) {
    let raw;
    try { raw = localStorage.getItem(storageKey); }
    catch { return { state: demo(today), storage: 'temporary' }; }
    if (raw === null) return { state: demo(today), storage: 'ready', raw };
    try { return { state: validate(JSON.parse(raw)), storage: 'ready', raw }; }
    catch { return { state: empty(), storage: 'invalid', raw }; }
  }

  function serialize(state) {
    const raw = JSON.stringify(state);
    if (raw.length > backupMaxBytes / 3 && new Blob([raw]).size > backupMaxBytes) throw new Error('账本超过 12 MB 的备份容量，本次修改未保存。');
    return raw;
  }

  function save(state, expectedRaw) {
    const next = serialize(state);
    if (localStorage.getItem(storageKey) !== expectedRaw) throw new StorageConflict();
    localStorage.setItem(storageKey, next);
    return next;
  }

  function monthStats(state, month) {
    const entries = state.entries.filter(entry => entry.date.startsWith(month));
    entries.sort((a, b) => b.date.localeCompare(a.date));
    const expenseKeys = categoryKeys(state, 'expense', true);
    const spending = Object.fromEntries(expenseKeys.map(key => [key, 0]));
    const purchases = new Set();
    let income = 0;
    let grossExpense = 0;
    let refunds = 0;
    for (const entry of entries) {
      if (entry.type === 'income') income += entry.cents;
      else {
        if (entry.type === 'refund') refunds += entry.cents;
        else {
          grossExpense += entry.cents;
          purchases.add(entry.category);
        }
        spending[entry.category] += expenseDelta(entry);
      }
    }
    const expense = grossExpense - refunds;
    const envelopes = expenseKeys.map(key => {
      const limit = state.budgets[month]?.[key] ?? 0;
      return { key, limit, spent: spending[key], hasPurchases: purchases.has(key), remaining: limit - spending[key] };
    }).filter(item => state.categories[item.key].active || item.spent || item.hasPurchases || item.limit);
    return { entries, income, expense, grossExpense, refunds, balance: income - expense, envelopes, totalBudget: envelopes.reduce((sum, item) => sum + item.limit, 0) };
  }

  function cumulative(entries, dayCount) {
    const totals = Array(dayCount).fill(0);
    for (const entry of entries) {
      const index = Number(entry.date.slice(-2)) - 1;
      if (index < dayCount) totals[index] += expenseDelta(entry);
    }
    return totals.map((total, index) => {
      totals[index] = total + (totals[index - 1] ?? 0);
      return totals[index];
    });
  }

  function yearStats(state, year, today) {
    const months = Array.from({ length: 12 }, (_, index) => {
      const key = `${year}-${String(index + 1).padStart(2, '0')}`;
      return { key, ...monthStats(state, key) };
    });
    const income = months.reduce((sum, item) => sum + item.income, 0);
    const expense = months.reduce((sum, item) => sum + item.expense, 0);
    const refunds = months.reduce((sum, item) => sum + item.refunds, 0);
    const totalBudget = months.reduce((sum, item) => sum + item.totalBudget, 0);
    const spending = new Map();
    for (const month of months) {
      for (const item of month.envelopes) {
        if (item.spent) spending.set(item.key, (spending.get(item.key) ?? 0) + item.spent);
      }
    }
    const ranked = Array.from(spending, ([key, spent]) => ({ key, spent })).filter(item => item.spent !== 0).sort((a, b) => b.spent - a.spent);
    const currentYear = today.slice(0, 4);
    const closedCount = year < currentYear ? 12 : year > currentYear ? 0 : Number(today.slice(5, 7)) - 1;
    const closedMonths = months.slice(0, closedCount);
    const closedSpent = closedMonths.reduce((sum, item) => sum + item.expense, 0);
    const closedBudget = closedMonths.reduce((sum, item) => sum + item.totalBudget, 0);
    const openCount = 12 - closedCount;
    const openAllowance = totalBudget - expense;
    const openPlanned = totalBudget - closedBudget;
    return {
      months, income, expense, refunds, balance: income - expense, totalBudget, remaining: totalBudget - expense, ranked,
      closedCount, closedSpent, closedBudget, openCount, openAllowance, openPlanned,
      openAverage: openCount ? Math.floor(Math.max(openAllowance, 0) / openCount) : 0,
      plannedReduction: Math.max(0, closedSpent - closedBudget)
    };
  }

  function draftYear(state, target, basis) {
    const source = String(Number(target) - 1);
    if (!validMonth(`${target}-01`) || !validMonth(`${source}-01`) || !['actual', 'budget'].includes(basis)) throw new Error('请选择可用于生成草案的年份和来源。');
    const draft = {};
    for (let index = 1; index <= 12; index++) {
      const suffix = `-${String(index).padStart(2, '0')}`;
      const original = source + suffix;
      const amounts = basis === 'budget' ? state.budgets[original] : Object.fromEntries(monthStats(state, original).envelopes.map(item => [item.key, item.spent]));
      const allocated = Object.entries(amounts ?? {}).filter(([, cents]) => cents > 0);
      if (allocated.some(([, cents]) => cents > maxCents)) throw new Error('来源中有分类支出超过单个预算额度上限，请手动设置。');
      if (allocated.length) draft[target + suffix] = Object.fromEntries(allocated);
    }
    return draft;
  }

  function applyYearDraft(budgets, target, draft, replace) {
    const result = { ...budgets };
    if (replace) {
      for (const key of Object.keys(result)) if (key.startsWith(`${target}-`)) delete result[key];
    }
    for (const [key, amounts] of Object.entries(draft)) {
      if (!key.startsWith(`${target}-`)) throw new Error('草案月份超出目标年份。');
      const existing = { ...result[key] };
      for (const [category, cents] of Object.entries(amounts)) {
        if (!(existing[category] > 0)) existing[category] = cents;
      }
      result[key] = existing;
    }
    return result;
  }

  function serialMonth(month) {
    return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  }

  function occurrence(ruleId, rule, month) {
    const gap = serialMonth(month) - serialMonth(rule.start);
    if (!rule.active || gap < 0 || gap % frequencies[rule.frequency]) return null;
    const day = Math.min(Number(rule.start.slice(-2)), daysInMonth(month));
    return { id: `cycle-${ruleId}-${month}`, ruleId, month, date: `${month}-${String(day).padStart(2, '0')}`, ...rule };
  }

  function scheduledForMonth(state, month) {
    const rules = Object.entries(state.recurring.rules);
    if (!rules.length) return [];
    const settled = new Set([...Object.keys(state.recurring.marks), ...state.entries.map(entry => entry.id)]);
    return rules
      .map(([id, rule]) => occurrence(id, rule, month))
      .filter(item => item && state.categories[item.category].active && !settled.has(item.id))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function dueOccurrences(state, today, limit = 20) {
    const rules = Object.entries(state.recurring.rules);
    if (!rules.length) return { count: 0, items: [] };
    const settled = new Set([...Object.keys(state.recurring.marks), ...state.entries.map(entry => entry.id)]);
    const end = today.slice(0, 7);
    let count = 0;
    const candidates = [];
    for (const [id, rule] of rules) {
      if (!rule.active || !state.categories[rule.category].active || rule.start > today) continue;
      const start = rule.start.slice(0, 7);
      const step = frequencies[rule.frequency];
      const latest = Math.floor((serialMonth(end) - serialMonth(start)) / step) * step;
      let added = 0;
      for (let offset = latest; offset >= 0; offset -= step) {
        const month = offset ? shiftMonth(start, offset) : start;
        const item = occurrence(id, rule, month);
        if (item.date > today || settled.has(item.id)) continue;
        count++;
        if (added < limit) { candidates.push(item); added++; }
      }
    }
    candidates.sort((a, b) => b.date.localeCompare(a.date));
    return { count, items: candidates.slice(0, limit) };
  }

  function resolveOccurrence(state, id, month, today, status) {
    const rule = state.recurring.rules[id];
    const item = rule && validMonth(month) ? occurrence(id, rule, month) : null;
    if (!item || item.date > today || !state.categories[item.category].active || Object.hasOwn(state.recurring.marks, item.id) || state.entries.some(entry => entry.id === item.id) || !['posted', 'skipped'].includes(status)) throw new Error('这笔计划当前无法处理，可能已处理或规则已变更。');
    if (Object.keys(state.recurring.marks).length >= 40000) throw new Error('周期处理记录已达上限。');
    if (status === 'posted' && state.entries.length >= 20000) throw new Error('账本已达 20,000 笔，暂时无法入账。');
    const { date, cents, category, memo } = item;
    const entries = status === 'posted' ? [{ id: item.id, date, cents, category, memo, type: state.categories[category].type }, ...state.entries] : state.entries;
    return { ...state, entries, recurring: { ...state.recurring, marks: { ...state.recurring.marks, [item.id]: status } } };
  }

  return { categoryKeys, categoryIcons, categoryColors, frequencies, storageKey, backupMaxBytes, StorageConflict, serialize, maxCents, dateKey, shiftMonth, daysInMonth, validMonth, validDate, money, toCents, empty, demo, validate, load, save, checkRefunds, expenseDelta, monthStats, cumulative, yearStats, draftYear, applyYearDraft, scheduledForMonth, dueOccurrences, resolveOccurrence };
})();
