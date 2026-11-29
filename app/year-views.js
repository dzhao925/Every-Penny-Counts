window.YearViews = (() => {
  'use strict';

  const { yearStats, money } = Ledger;
  const { escape, icon, envelope } = Views;

  function totals(items) {
    return `<dl class="annual-totals">${items.map(([label, value]) => `<div><dt>${label}</dt><dd${value < 0 ? ' class="negative"' : ''}>${money(value)}</dd></div>`).join('')}</dl>`;
  }

  function trends(state, year, today) {
    const stats = yearStats(state, year, today);
    const scale = Math.max(1, ...stats.months.map(item => Math.max(item.income, Math.abs(item.expense))));
    const todayMonth = today.slice(0, 7);
    const months = stats.months.map((item, index) => {
      const empty = !item.entries.length;
      const status = item.key > todayMonth ? '未到' : item.key === todayMonth ? '进行中' : '';
      const income = item.income / scale * 100;
      const expense = Math.abs(item.expense) / scale * 100;
      return `<a class="year-compare-row" href="#journal?month=${item.key}" aria-label="查看 ${year} 年 ${index + 1} 月收支记录${empty ? '，暂无记录' : `，收入 ${money(item.income)}，净支出 ${money(item.expense)}`}"${item.key === todayMonth ? ' aria-current="date"' : ''}><span class="month-name">${index + 1} 月${status ? `<small>${status}</small>` : ''}</span>
        <span class="month-lines" aria-hidden="true"><i style="width:${income}%"></i><i class="${item.expense < 0 ? 'refund-bar' : ''}" style="width:${expense}%"></i></span>
        <span>${empty ? '—' : money(item.income)}</span><span>${empty ? '—' : money(item.expense)}</span>${icon('right')}</a>`;
    }).join('');
    const positive = stats.ranked.reduce((sum, item) => sum + Math.max(0, item.spent), 0);
    const ranking = stats.ranked.map(item => {
      const category = state.categories[item.key];
      const share = item.spent > 0 ? item.spent / positive * 100 : 0;
      return `<li><span class="category-icon ${category.color}">${icon(category.icon)}</span><span>${escape(category.name)}<small>${item.spent < 0 ? '退款净额' : `${share < 0.1 ? '&lt;0.1' : share.toFixed(1)}%`}</small></span><strong>${money(item.spent)}</strong></li>`;
    }).join('');
    const budget = stats.totalBudget ? totals([['全年预算', stats.totalBudget], ['全年净支出', stats.expense], ['预算差异', stats.remaining]]) : `<p>目前没有年度预算。全年净支出 <strong>${money(stats.expense)}</strong>。</p>`;
    return `${totals([['全年收入', stats.income], ['全年净支出', stats.expense], ['全年收支结余', stats.balance]])}
      <p class="period-note">按记账日期汇总 ${year} 年内已入账的记录。${stats.refunds ? Views.refundPolicy : ''}</p>
      <div class="trends-grid annual-trends"><section class="chart-card"><div class="section-heading"><div><h2>十二个月收支</h2><p>点开月份查看明细。横线表示当月没有记录。</p></div></div>
        <div class="year-compare-head" aria-hidden="true"><span>月份</span><span></span><span>收入</span><span>净支出</span><span></span></div>${months}</section>
        <div class="annual-side"><section class="breakdown"><div class="section-controls"><h2>预算核对</h2><a class="text-link" href="#budgets?scope=year">年度预算${icon('arrow')}</a></div>${budget}<p class="period-note">预算差异 = 全年预算 − 全年净支出。</p></section>
        <section class="breakdown annual-ranking"><h2>全年支出排名</h2>${stats.ranked.some(item => item.spent < 0) ? '<p>占比以净支出为正的分类合计为基数，退款净额单列。</p>' : ''}${ranking ? `<ol>${ranking}</ol>` : '<p>这一年还没有分类净支出。</p>'}</section></div>
      </div>`;
  }

  function remainderNote(stats) {
    if (!stats.totalBudget) return '<p class="annual-guidance">先给任意月份的信封设额度，或从上一年生成草案。</p>';
    if (stats.openAllowance < 0) return `<p class="annual-guidance over-guidance"><strong>已超出全年预算 ${money(-stats.openAllowance)}。</strong></p>`;
    if (!stats.openCount) return '<p class="annual-guidance">这一年已结束，可以通过月份查看历史预算与支出。</p>';
    const trailing = stats.openCount === 12 ? '全年 12 个月' : `剩余 ${stats.openCount} 个月（含当月）`;
    const reduction = stats.plannedReduction ? ` 此前已结束月份合计超支 ${money(stats.plannedReduction)}，余下月份需相应收紧。` : '';
    return `<div class="annual-guidance"><strong>${trailing}可用 ${money(stats.openAllowance)}，参考月均 ${money(stats.openAverage)}。</strong><p>这些月份原计划 ${money(stats.openPlanned)}。可用额度已扣除全年已入账净支出，包含当月。${reduction}</p></div>`;
  }

  function budgets(state, year, month, today) {
    const stats = yearStats(state, year, today);
    const active = stats.months.find(item => item.key === month);
    return `<section class="budget-page annual-budget">${totals([['全年预算', stats.totalBudget], ['年内净支出', stats.expense], ['全年剩余预算', stats.remaining]])}
      <p class="period-note">全年剩余预算 = 12 个月的预算总额 − 年内全部净支出，含未设预算的分类。${stats.refunds ? Views.refundPolicy : ''}</p>
      ${remainderNote(stats)}
      <div class="section-controls annual-actions"><div class="annual-tools"><a class="text-link" href="#categories">管理分类${icon('arrow')}</a><a class="text-link" href="#reserves">储备信封${icon('arrow')}</a></div>${year === '1900' ? '' : '<button class="button secondary" data-action="draft-year">从上一年生成草案</button>'}</div>
      <div class="year-months" aria-label="选择要编辑预算的月份">${stats.months.map((item, index) => `<button class="year-month${item.key === month ? ' selected' : ''}" data-action="plan-month" data-key="${item.key}" aria-pressed="${item.key === month}"><strong>${index + 1} 月</strong><span>${item.totalBudget ? money(item.totalBudget) : '未设预算'}</span></button>`).join('')}</div>
      <section class="year-envelope-panel"><div class="section-heading"><div><h2>${Number(month.slice(5))} 月的预算信封</h2><p>该月预算 ${money(active.totalBudget)} · 净支出 ${money(active.expense)}</p></div><a class="text-link" href="#budgets?month=${month}">打开月度预算${icon('arrow')}</a></div>
      ${RecurringViews.budgetNote(state, month)}
      ${active.envelopes.length ? `<div class="envelope-grid full">${active.envelopes.map(item => envelope(item, state.categories)).join('')}</div>` : '<div class="empty"><a class="text-link" href="#categories">先新增支出分类</a></div>'}</section></section>`;
  }

  return { trends, budgets };
})();
