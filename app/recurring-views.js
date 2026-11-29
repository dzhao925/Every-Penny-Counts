window.RecurringViews = (() => {
  'use strict';

  const { icon, escape } = Views;
  const { money, dueOccurrences, scheduledForMonth } = Ledger;
  const intervals = { monthly: '每月', quarterly: '每季度', yearly: '每年' };

  function journalLink(state, today, quiet = false) {
    const { count } = dueOccurrences(state, today, 0);
    if (!count && quiet) return '';
    return `<aside class="recurring-link"><span>${count ? `${count} 笔周期收支待确认` : '可设置工资、房租等周期项目'}</span><a class="text-link" href="#recurring">${count ? '查看到期项目' : '周期收支'}${icon('arrow')}</a></aside>`;
  }

  function budgetNote(state, month) {
    const expense = scheduledForMonth(state, month).filter(item => state.categories[item.category].type === 'expense');
    if (!expense.length) return '';
    const cents = expense.reduce((sum, item) => sum + item.cents, 0);
    return `<p class="budget-note">${expense.length} 笔待入账周期支出共 ${money(cents)}，供规划参考。<a class="text-link" href="#recurring?month=${month}">查看周期项目${icon('arrow')}</a></p>`;
  }

  function list(state, month, today) {
    const due = dueOccurrences(state, today);
    const { categories } = state;
    function identity(item) {
      const category = categories[item.category];
      return `<span class="category-icon ${category.color}">${icon(category.icon)}</span><span class="cycle-name"><strong>${escape(item.memo || category.name)}</strong><small>${escape(category.name)}${category.active ? '' : ' · 分类已停用'}</small></span>`;
    }
    const amount = item => `${categories[item.category].type === 'income' ? '+' : '−'}${money(item.cents)}`;
    const pending = due.items.map(item => `<li class="cycle-due">${identity(item)}<time datetime="${item.date}">${item.date}</time><strong class="cycle-amount">${amount(item)}</strong><div class="cycle-actions"><button class="button primary" data-action="post-cycle" data-key="${item.ruleId}" data-month="${item.month}">确认入账</button><button class="text-button" data-action="skip-cycle" data-key="${item.ruleId}" data-month="${item.month}">跳过本期</button></div></li>`).join('');
    const rules = Object.entries(state.recurring.rules).map(([key, item]) => `<button class="category-row" data-action="edit-cycle" data-key="${key}">${identity(item)}<span class="cycle-frequency">${intervals[item.frequency]} · ${amount(item)}<small>从 ${item.start} 起${item.active ? '' : ' · 已停用'}</small></span><span class="category-edit">${icon('edit')}</span></button>`).join('');
    const plans = scheduledForMonth(state, month);
    const schedule = plans.map(item => `<li>${identity(item)}<time datetime="${item.date}">${item.date.slice(5)}</time><strong class="cycle-amount">${amount(item)}</strong></li>`).join('');
    return `<div class="section-controls"><a class="text-link" href="#journal">返回收支记录${icon('arrow')}</a><button class="button primary" data-action="new-cycle">${icon('plus')}新增周期项目</button></div>
      <section class="data-card cycle-section"><h2>到期提醒${due.count ? ` · ${due.count} 笔` : ''}</h2><p>确认后按到期日期入账。待确认和跳过的项目不会计入实际收支。</p>${due.count ? `<ul class="cycle-list">${pending}</ul>${due.count > due.items.length ? `<p class="period-note">这里列出最近 ${due.items.length} 笔，处理后可看到更早到期的项目。</p>` : ''}` : '<p class="period-note">当前没有待确认的到期项目。</p>'}</section>
      <div class="data-grid cycle-grid"><section class="data-card"><h2>周期规则</h2>${rules || '<p>还未设置周期规则。</p>'}</section><section class="data-card"><h2>${Number(month.slice(5))} 月待入账计划</h2><p>包括尚未到期的项目，供预算参考。</p>${schedule ? `<ul class="cycle-list cycle-schedule">${schedule}</ul>` : '<p>这个月没有待入账计划。</p>'}</section></div>`;
  }

  return { intervals, journalLink, budgetNote, list };
})();
