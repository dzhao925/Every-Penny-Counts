window.ReserveViews = (() => {
  'use strict';

  const { escape, icon } = Views;
  const { money, daysInMonth } = Ledger;

  function tabs(current) {
    return `<nav class="scope-tabs" aria-label="信封类型"><a href="#budgets"${current === 'ordinary' ? ' aria-current="true"' : ''}>普通信封</a><a href="#reserves"${current === 'reserves' ? ' aria-current="true"' : ''}>储备信封</a></nav>`;
  }

  function list(state, month, today) {
    const end = `${month}-${daysInMonth(month)}`;
    const date = month === today.slice(0, 7) ? today : end;
    const cards = ReserveLedger.snapshots(state, date).map(item => {
      const category = state.categories[item.category];
      const meter = Math.min(100, item.available / item.targetCents * 100);
      const capped = ReserveLedger.termsAt(item, month)?.stopAtCents;
      const estimate = item.reached && capped === item.targetCents ? '本轮已达标，预留已停止' : item.gap === 0 ? '所选日期已达到目标' : item.targetDate <= date ? '目标日已到，当前可用未达目标' : item.forecastReached || item.projected >= item.targetCents ? '按现计划预计达成' : `目标日预计还差 ${money(item.targetCents - item.projected)}`;
      return `<button class="envelope reserve-card ${category.color}" data-action="edit-reserve" data-key="${item.id}" aria-label="调整${escape(item.name)}储备信封">
        <span class="envelope-top"><span class="category-icon">${icon(category.icon)}</span><span class="envelope-name">${escape(item.name)}<small class="archived">${escape(category.name)} · ${item.status}</small></span><span class="envelope-edit">${icon('edit')}</span></span>
        <strong class="envelope-value">${money(item.available)}</strong><span class="envelope-status">计划可用 · 累计预留 ${money(item.planned)}${item.planned > item.available ? ` · 已净使用 ${money(item.planned - item.available)}` : ''}</span>
        <span class="meter" aria-hidden="true"><i style="width:${meter}%"></i></span>
        <span class="envelope-foot"><span>目标 ${money(item.targetCents)} · ${item.targetDate}</span><span>当前差额 ${money(item.gap)}</span></span><span class="reserve-estimate">${estimate}${item.status === '进行中' ? ` · ${capped ? '达标后停止' : '继续积累'}` : ''}</span>
      </button>`;
    });
    return `<div class="section-controls">${tabs('reserves')}<button class="button primary" data-action="new-reserve">${icon('plus')}新建储备信封</button></div>
      <p class="reserve-intro">截至 ${date}${date > today ? '（计划预览）' : ''}。每月月初按计划累加预留，未用额度续到下月。这里是规划额度；真实支出仍在记账时登记。</p>
      ${cards.length ? `<div class="envelope-grid full reserve-grid">${cards.join('')}</div>` : '<div class="empty"><p>还没有储备信封。可以从保险、旅行或宠物医疗开始规划。</p></div>'}`;
  }

  return { list, tabs };
})();
