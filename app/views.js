window.Views = (() => {
  'use strict';

  const { categoryKeys, money, shiftMonth, daysInMonth, expenseDelta, monthStats, cumulative } = Ledger;
  const glyphs = {
    plus: 'M8 16h16M16 8v16', left: 'm19 9-7 7 7 7', right: 'm13 9 7 7-7 7',
    calendar: 'M7 9h18v17H7zM7 14h18M12 6v6m8-6v6m-8 7h2m4 0h2',
    arrow: 'M6 16h19m-7-7 7 7-7 7', up: 'M16 24V8m-6 6 6-6 6 6', down: 'M16 8v16m-6-6 6 6 6-6',
    basket: 'M6 13h20l-3 12H9Zm4 0 4-7m8 7-4-7m-5 11v4m6-4v4',
    home: 'm5 15 11-9 11 9m-4-3v13H9V12m5 13v-8h4v8',
    bus: 'M8 23V10c0-4 16-4 16 0v13Zm0-10h16M7 25h3m12 0h3m-13-6h1m6 0h1',
    spark: 'M16 4c1 7 5 11 12 12-7 1-11 5-12 12C15 21 11 17 4 16 11 15 15 11 16 4Z',
    heart: 'M16 25 7 16a5.5 5.5 0 0 1 9-6.5 5.5 5.5 0 0 1 9 6.5Z',
    bag: 'M8 11h16l2 15H6Zm4 2V9a4 4 0 0 1 8 0v4',
    dots: 'M8 16h1m6 0h2m6 0h1', wallet: 'M24 12V8H8v17h17V12H8m17 4h-6v5h6',
    return: 'M12 9 7 14l5 5m-5-5h12a5 5 0 0 1 0 10h-3', close: 'm9 9 14 14M23 9 9 23',
    edit: 'm8 21-1 5 5-1L25 12l-4-4ZM18 11l4 4',
    save: 'M16 6v14m-5-5 5 5 5-5M7 22v5h18v-5', upload: 'M16 22V8m-5 5 5-5 5 5M7 22v5h18v-5',
    book: 'M6 8h9l1 3 1-3h9v15h-9l-1 2-1-2H6ZM16 11v14',
    paw: 'M12 21c2-4 6-4 8 0s-2 5-4 4c-2 1-6 0-4-4ZM7 16a2 3-25 1 0 4-2 2 3-25 1 0-4 2Zm5-6a2 3-12 1 0 4-1 2 3-12 1 0-4 1Zm7-1a2 3 14 1 0 4 1 2 3 14 1 0-4-1Zm4 6a2 3 24 1 0 4 2 2 3 24 1 0-4-2Z',
    plane: 'm6 22 8-7-5-6 2-2 7 5 5-5 3-1-1 3-5 5 5 7-2 2-6-5-7 8-2-1 2-4Z',
    leaf: 'M8 24C4 11 15 7 25 7c0 12-5 20-17 17Zm0 0 11-11'
  };

  function icon(name) {
    return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[name]}"/></svg>`;
  }

  function escape(value) {
    return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  const monthName = month => `${Number(month.slice(-2))} 月`;
  const dateName = date => `${Number(date.slice(5, 7))} 月 ${Number(date.slice(-2))} 日`;
  const signed = entry => `${entry.type === 'expense' ? '−' : '+'}${money(entry.cents)}`;
  const refundPolicy = '关联退款按到账日期冲减原分类的净支出，恢复到账月份的预算余量。原支出保留在原月。';

  function sectionHeading(title, description, link, href) {
    return `<div class="section-heading"><div><h2>${title}</h2><p>${description}</p></div>${link ? `<a class="text-link" href="${href}">${link}${icon('arrow')}</a>` : ''}</div>`;
  }

  function envelope(item, categories, compact = false) {
    const category = categories[item.key];
    const name = escape(category.name);
    const width = item.limit ? Math.min(100, Math.max(0, item.spent / item.limit * 100)) : 0;
    const status = !item.limit ? '未设预算' : item.remaining < 0 ? '超出' : '可用';
    const available = item.limit ? money(Math.abs(item.remaining)) : '';
    return `<button class="envelope ${category.color} ${item.limit && item.remaining < 0 ? 'over' : ''}" data-action="budget" data-key="${item.key}" aria-label="编辑${name}预算">
      <span class="envelope-top"><span class="category-icon">${icon(category.icon)}</span><span class="envelope-name">${name}${category.active ? '' : '<small class="archived">已停用</small>'}</span>${compact ? '' : `<span class="envelope-edit">${icon('edit')}</span>`}</span>
      <strong class="envelope-value">${available || '设定预算'}</strong>
      <span class="envelope-status">${status}</span>
      <span class="meter" aria-hidden="true"><i style="width:${width}%"></i></span>
      <span class="envelope-foot"><span>净支出 ${money(item.spent)}</span>${item.limit ? `<span>${compact ? '' : '预算 '}${money(item.limit)}</span>` : ''}</span>
    </button>`;
  }

  function rows(entries, categories, compact = false) {
    if (!entries.length) return `<div class="empty"><span class="category-icon">${icon('book')}</span><p>${compact ? '这个月还没有收支记录。' : '没有符合条件的记录。'}</p>${compact ? '<button class="button secondary" data-action="new">记第一笔</button>' : ''}</div>`;
    let last = '';
    return `<div class="timeline ${compact ? 'compact' : ''}">${entries.map(entry => {
      const category = categories[entry.category];
      const refund = entry.type === 'refund';
      const title = entry.memo || (refund ? '退款' : category.name);
      const day = entry.date === last ? '' : `<h3 class="day"><time datetime="${entry.date}">${dateName(entry.date)}</time></h3>`;
      last = entry.date;
      return `${day}<button class="entry" data-action="edit" data-key="${entry.id}" aria-label="编辑${escape(title)}，${signed(entry)}">
        <span class="category-icon ${category.color || 'sage'}">${icon(refund ? 'return' : category.icon)}</span>
        <span class="entry-copy"><strong>${escape(title)}</strong><small>${refund ? '关联退款 · ' : ''}${escape(category.name)}${category.active ? '' : ' · 已停用'}${entry.reserveCents ? ` · 储备 ${money(entry.reserveCents)}` : ''}</small></span>
        <strong class="entry-amount ${entry.type}">${signed(entry)}</strong>${compact ? '' : `<span class="entry-edit">${icon('edit')}</span>`}
      </button>`;
    }).join('')}</div>`;
  }

  function overview(stats, month, state) {
    const budgetBalance = stats.totalBudget - stats.expense;
    const over = stats.envelopes.filter(item => item.limit > 0 && item.remaining < 0).length;
    const unplanned = stats.envelopes.filter(item => !item.limit && item.hasPurchases).length;
    return `<div class="overview-hero">
      <article class="balance-card">
        <img class="balance-art" src="envelope.svg" alt="" width="256" height="176">
        <div class="balance-content"><h2>当月收支结余</h2><p class="balance-amount">${money(stats.balance)}</p><p class="balance-note">当月收入 − 净支出。此为账本结余，银行余额以账户为准。</p></div>
        <div class="income-expense"><div><span>${icon('up')}收入</span><strong>${money(stats.income)}</strong></div><div><span>${icon('down')}净支出</span><strong>${money(stats.expense)}</strong></div></div>
      </article>
      <article class="receipt">
        <div class="receipt-heading"><h2>${monthName(month)}预算小票</h2><span>${state.mode === 'demo' ? '演示账本' : '我的账本'}</span></div>
        <dl><div><dt>预算总额</dt><dd>${money(stats.totalBudget)}</dd></div><div><dt>当月净支出</dt><dd>${money(stats.expense)}</dd></div>${stats.refunds ? `<div><dt>已扣除到账退款</dt><dd>${money(stats.refunds)}</dd></div>` : ''}</dl>
        <div class="receipt-total"><strong>${!stats.totalBudget ? '可设置分类预算' : budgetBalance < 0 ? '预算已超' : '预算余量'}</strong>${stats.totalBudget ? `<strong class="${budgetBalance < 0 ? 'negative' : ''}">${money(Math.abs(budgetBalance))}</strong>` : ''}</div>
        <p class="receipt-note">预算总额减去净支出，含未设预算的分类。</p>
        <div class="receipt-links">${over ? `<a class="receipt-alert" href="#budgets?show=over">${over} 个信封已超支${icon('arrow')}</a>` : ''}${unplanned ? `<a class="receipt-alert unplanned" href="#budgets?show=unplanned">${unplanned} 类支出未设预算${icon('arrow')}</a>` : ''}<a class="text-link" href="#budgets">查看预算${icon('arrow')}</a></div>
      </article></div>
      <div class="overview-detail">
        <section>${sectionHeading('预算信封', '为常用开销留出额度。', '全部信封', '#budgets')}${stats.envelopes.length ? `<div class="envelope-grid preview">${stats.envelopes.slice(0, 3).map(item => envelope(item, state.categories, true)).join('')}</div>` : '<div class="empty"><a class="text-link" href="#categories">新增支出分类</a></div>'}</section>
        <section>${sectionHeading('最近几笔', '按记账日期排列。', '收支记录', '#journal')}${rows(stats.entries.slice(0, 3), state.categories, true)}</section>
      </div>`;
  }

  function options(categories, keys, selected) {
    return keys.map(key => `<option value="${key}" ${selected === key ? 'selected' : ''}>${escape(categories[key].name)}${categories[key].active ? '' : '（已停用）'}</option>`).join('');
  }

  function journal(stats, filters, state) {
    const keys = categoryKeys(state, filters.type === 'refund' ? 'expense' : filters.type, true);
    return `<section class="journal">
      <form id="filters" class="filter-strip" aria-label="筛选记录">
        <label>从<input type="date" name="from" min="1900-01-01" max="9999-12-31" value="${filters.from}"></label>
        <label>到<input type="date" name="to" min="1900-01-01" max="9999-12-31" value="${filters.to}"></label>
        <label>收支<select name="type"><option value="">全部收支</option><option value="expense" ${filters.type === 'expense' ? 'selected' : ''}>支出</option><option value="income" ${filters.type === 'income' ? 'selected' : ''}>收入</option><option value="refund" ${filters.type === 'refund' ? 'selected' : ''}>关联退款</option></select></label>
        <label>分类<select name="category"><option value="">全部分类</option>${options(state.categories, keys, filters.category)}</select></label>
        <button class="button secondary" type="button" data-action="clear-filters">清除筛选</button>
      </form>
      ${stats.refunds ? `<p class="period-note">${refundPolicy}</p>` : ''}<div id="journal-results">${journalResults(stats, filters, state.categories)}</div></section>`;
  }

  function journalResults(stats, filters, categories) {
    if (filters.from && filters.to && filters.from > filters.to) return '<div class="empty"><p>结束日期应在开始日期当天或之后。</p></div>';
    const filtered = stats.entries.filter(entry => (!filters.from || entry.date >= filters.from) && (!filters.to || entry.date <= filters.to) && (!filters.type || entry.type === filters.type) && (!filters.category || entry.category === filters.category));
    let income = 0;
    let expense = 0;
    for (const entry of filtered) {
      if (entry.type === 'income') income += entry.cents;
      else expense += expenseDelta(entry);
    }
    return `<div class="result-summary"><strong>${filtered.length} 笔记录</strong><span>收入 <b>${money(income)}</b></span><span>净支出 <b>${money(expense)}</b></span></div>${rows(filtered, categories)}`;
  }

  function budgets(stats, month, state, filter) {
    const planned = stats.envelopes.filter(item => item.limit > 0);
    const overspent = planned.filter(item => item.remaining < 0);
    const withoutPlan = stats.envelopes.filter(item => !item.limit && item.hasPurchases);
    const shown = filter === 'over' ? overspent : filter === 'unplanned' ? withoutPlan : stats.envelopes;
    const previous = state.budgets[shiftMonth(month, -1)];
    const unallocated = stats.envelopes.filter(item => !item.limit).reduce((sum, item) => sum + item.spent, 0);
    const filters = [['', '全部信封'], ['over', `已超支 ${overspent.length}`], ['unplanned', `有支出未设预算 ${withoutPlan.length}`]];
    return `<section class="budget-page"><div class="budget-summary"><div><span>预算总额</span><strong>${money(stats.totalBudget)}</strong></div><div><span>当月净支出</span><strong>${money(stats.expense)}</strong></div><div><span>已设额度</span><strong>${planned.length} 类</strong></div>${previous && Object.values(previous).some(value => value > 0) ? '<button class="button secondary" data-action="copy-budgets">沿用上月预算</button>' : ''}</div>
      ${stats.refunds ? `<p class="period-note">${refundPolicy}</p>` : ''}
      ${withoutPlan.length || unallocated ? `<p class="budget-note">未设预算分类的合计净支出为 ${money(unallocated)}。</p>` : ''}
      ${RecurringViews.budgetNote(state, month)}
      <div class="section-controls">${ReserveViews.tabs('ordinary')}<a class="text-link" href="#categories">管理分类${icon('arrow')}</a></div>
      <div class="section-controls"><nav class="scope-tabs" aria-label="筛选预算信封">${filters.map(([key, label]) => `<a href="#budgets${key ? `?show=${key}` : ''}"${filter === key ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</nav></div>
      ${shown.length ? `<div class="envelope-grid full">${shown.map(item => envelope(item, state.categories)).join('')}</div>` : '<div class="empty"><p>当前没有符合条件的信封。</p><a class="text-link" href="#categories">管理分类</a></div>'}</section>`;
  }

  function categoryList(state) {
    function group(type, label) {
      const keys = categoryKeys(state, type, true).sort((a, b) => Number(state.categories[b].active) - Number(state.categories[a].active));
      const items = keys.map(key => {
        const item = state.categories[key];
        return `<button class="category-row" data-action="edit-category" data-key="${key}"><span class="category-icon ${item.color}">${icon(item.icon)}</span><strong>${escape(item.name)}</strong>${item.active ? '' : '<span class="archived">已停用</span>'}<span class="category-edit" aria-hidden="true">${icon('edit')}</span></button>`;
      }).join('');
      return `<section class="data-card"><div class="section-controls"><h2>${label}分类</h2><button class="button secondary" data-action="new-category" data-key="${type}">${icon('plus')}新增${label}分类</button></div>${items || '<p>还没有分类。</p>'}</section>`;
    }
    return `<a class="text-link category-back" href="#budgets">返回预算信封${icon('arrow')}</a><div class="data-grid">${group('expense', '支出')}${group('income', '收入')}</div>`;
  }

  function chart(current, previous, elapsed, days) {
    const max = Math.max(...current, ...previous, 10000);
    const step = max >= 100000 ? 100000 : 10000;
    const ceiling = Math.ceil(max / step) * step;
    const floor = Math.floor(Math.min(0, ...current, ...previous) / step) * step;
    const x = day => 76 + day / days * 604;
    const y = value => 190 - (value - floor) / (ceiling - floor) * 160;
    const line = points => `M${x(0)} ${y(0)} ` + points.map((value, index) => `L${x(index + 1).toFixed(1)} ${y(value).toFixed(1)}`).join(' ');
    const grids = [0, 1, 2, 3, 4].map(index => {
      const value = floor + (ceiling - floor) * index / 4;
      return `<line x1="76" x2="680" y1="${y(value)}" y2="${y(value)}" class="gridline"/><text x="65" y="${y(value) + 4}" text-anchor="end">${Math.round(value / 100).toLocaleString('zh-CN')}</text>`;
    }).join('');
    const labels = [1, 7, 14, 21, days].map(day => `<text x="${x(day)}" y="216" text-anchor="middle">${day} 日</text>`).join('');
    const divider = elapsed < days ? `<line x1="${x(elapsed)}" x2="${x(elapsed)}" y1="30" y2="190" class="chart-today"/>` : '';
    return `<svg class="chart" viewBox="0 0 700 227" role="img" aria-label="本月和上月累计支出折线，单位为元">${grids}${labels}${divider}
      <path d="${line(previous)}" class="chart-prev"/><path d="${line(current)} L${x(current.length)} ${y(0)} L76 ${y(0)} Z" class="chart-fill"/>
      <path d="${line(current)}" class="chart-now"/><circle cx="${x(elapsed)}" cy="${y(current.at(-1) || 0)}" r="4" class="chart-dot"/></svg>`;
  }

  function trends(stats, month, state, today) {
    const { categories } = state;
    const previousMonth = shiftMonth(month, -1);
    const priorStats = monthStats(state, previousMonth);
    const days = daysInMonth(month);
    const elapsed = month === today.slice(0, 7) ? Number(today.slice(-2)) : days;
    const previousDays = daysInMonth(previousMonth);
    const current = cumulative(stats.entries, elapsed);
    const previous = cumulative(priorStats.entries, Math.min(previousDays, days));
    const currentTotal = current.at(-1);
    const previousTotal = previous[Math.min(elapsed, previous.length) - 1];
    const delta = currentTotal - previousTotal;
    const hasPriorExpenses = priorStats.entries.some(entry => entry.type !== 'income');
    const comparison = hasPriorExpenses ? `${delta < 0 ? '少花' : delta > 0 ? '多花' : '相差'} ${money(Math.abs(delta))}` : '暂无同期比较';
    const ranked = [...stats.envelopes].filter(item => item.spent !== 0).sort((a, b) => b.spent - a.spent);
    const largest = ranked.find(item => item.spent > 0);
    const overspent = ranked.filter(item => item.limit > 0 && item.remaining < 0).sort((a, b) => a.remaining - b.remaining)[0];
    const note = largest ? `${escape(categories[largest.key].name)}净支出最高。${overspent ? ` ${escape(categories[overspent.key].name)}超出预算 ${money(-overspent.remaining)}。` : ''}` : ranked.length ? '本月退款冲减金额高于支出。' : '暂无分类净支出。';
    return `<div class="trends-grid">
      <section class="chart-card"><div class="section-heading"><div><h2>累计净支出</h2><p>和上月同一日期对照，单位 ¥</p></div></div>
        <div class="chart-legend"><span><i></i>${monthName(month)}</span><span><i></i>${monthName(previousMonth)}</span></div>${chart(current, previous, elapsed, days)}
        <div class="chart-comparison"><div><small>本月 1–${elapsed} 日</small><strong>${money(currentTotal)}</strong></div><div><small>相比上月同期</small><strong class="${delta > 0 && previousTotal ? 'negative' : ''}">${comparison}</strong></div></div>
      </section>
      <section class="breakdown"><h2>钱花在哪</h2><p>${note}</p>${stats.refunds ? `<p>${refundPolicy}</p>` : ''}<ol>${ranked.map(item => `<li><span class="category-icon ${categories[item.key].color}">${icon(categories[item.key].icon)}</span><span>${escape(categories[item.key].name)}</span><strong>${money(item.spent)}</strong></li>`).join('')}</ol></section>
    </div>`;
  }

  function data(state, storage) {
    const note = { ready: '收支与预算保存在当前浏览器。更换浏览器、设备或文件位置前，可以先导出一份。', temporary: '当前浏览器无法保存账本。关闭页面前请导出备份。', invalid: '浏览器里的账本无法读取。可以导入有效的备份来恢复。' }[storage];
    return `<div class="data-grid"><section class="data-card"><span class="category-icon sage">${icon('save')}</span><h2>备份账本</h2><p>${note}</p><p class="data-count">${state.entries.length} 笔收支 · ${Object.keys(state.budgets).length} 个月的预算</p>
    <button class="button primary" data-action="export">${icon('save')}${storage === 'invalid' ? '下载原始数据' : '导出 JSON'}</button><button class="button secondary" data-action="import">${icon('upload')}导入 JSON</button></section>
    <section class="data-card"><span class="category-icon sand">${icon('book')}</span><h2>${state.mode === 'demo' ? '开始自己的账本' : '清空账本'}</h2><p>${state.mode === 'demo' ? '当前账本含虚构示例。创建空白账本后，就可以从家里的第一笔开销开始。' : '清空当前浏览器中保存的所有记录与预算。需要留存时，可先导出备份。'}</p><button class="button secondary" data-action="empty">${state.mode === 'demo' ? '创建空白账本' : '清空记录与预算'}</button></section></div>`;
  }

  return { icon, escape, options, envelope, overview, journal, journalResults, budgets, categoryList, trends, data, refundPolicy };
})();
