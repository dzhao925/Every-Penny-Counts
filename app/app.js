(() => {
  'use strict';

  const $ = selector => document.querySelector(selector);
  const view = $('#view');
  const dialog = $('#dialog');
  const monthField = $('#month-field');
  const yearField = $('#year-field');
  const importFile = $('#import-file');
  const notice = $('#notice');
  const pages = {
    overview: ['家庭账本', '每一笔，都算数。', '收入、支出和预算余量，一页看清。'],
    journal: ['家庭账本', '收支记录', '按日期和分类回看收入与开销。点一笔就能修改。'],
    budgets: ['家庭账本', '预算信封', '点开一个信封设定本月额度，花过的每一笔会自动扣减。'],
    trends: ['家庭账本', '支出趋势', '看看这个月的开销节奏，以及钱主要花在哪里。'],
    data: ['家庭账本', '账本数据', '用一份 JSON 文件备份或转移整本账。'],
    categories: ['家庭账本', '收支分类', '给分类取个好认的名字。停用以后，旧记录和预算仍会保留。'],
    recurring: ['家庭账本', '周期收支', '工资、房租和其他固定项目，到期手动确认入账。'],
    reserves: ['家庭账本', '储备信封', '为保险、旅行和其他大额支出逐月预留。']
  };
  const newFilters = () => ({ from: '', to: '', type: '', category: '' });
  const today = () => Ledger.dateKey();
  let { state, storage, raw } = Ledger.load(today());
  let saving = false;
  let storageChanged = false;
  let month = today().slice(0, 7);
  let filters = newFilters();
  let page = 'overview';
  let budgetFilter = '';
  let yearly = false;
  let demoAllowed = false;
  let noticeTimer;
  let dialogTrigger;
  let onConfirm;
  let resumeDemoAction;

  function render() {
    const stats = Ledger.monthStats(state, month);
    const year = month.slice(0, 4);
    const [label, title, description] = pages[page];
    const annualTitle = page === 'budgets' ? '年度预算' : '年度收支';
    $('#page-kicker').textContent = state.mode === 'demo' ? `${label} · 演示数据` : label;
    $('#page-title').textContent = yearly ? annualTitle : title;
    $('#page-description').textContent = yearly ? (page === 'budgets' ? '按月份和分类安排全年的预算，再逐月核对实际支出。' : '回看十二个月的收入、支出与预算。') : description;
    document.title = `${yearly ? annualTitle : title} · 有数`;
    const period = $('#period-picker');
    period.hidden = !['budgets', 'trends'].includes(page);
    if (!period.hidden) period.innerHTML = `<a href="#${page}"${!yearly ? ' aria-current="true"' : ''}>月度</a><a href="#${page}?scope=year"${yearly ? ' aria-current="true"' : ''}>年度</a>`;
    $('#month-picker').hidden = yearly || ['data', 'categories'].includes(page);
    $('#year-picker').hidden = !yearly;
    monthField.value = month;
    yearField.value = year;
    $('#month-text').textContent = `${month.slice(0, 4)} 年 ${Number(month.slice(-2))} 月`;
    $('[data-action=previous]').disabled = month === '1900-01';
    $('[data-action=next]').disabled = month === '9999-12';
    $('[data-action=previous-year]').disabled = year === '1900';
    $('[data-action=next-year]').disabled = year === '9999';
    const section = { reserves: 'budgets', categories: 'budgets', recurring: 'journal' }[page] ?? page;
    for (const link of document.querySelectorAll('[data-page]')) {
      if (link.dataset.page === section) link.setAttribute('aria-current', section === page ? 'page' : 'location');
      else link.removeAttribute('aria-current');
    }
    const views = {
      overview: () => RecurringViews.journalLink(state, today(), true) + Views.overview(stats, month, state),
      journal: () => RecurringViews.journalLink(state, today()) + Views.journal(stats, filters, state),
      budgets: () => yearly ? YearViews.budgets(state, year, month, today()) : Views.budgets(stats, month, state, budgetFilter),
      trends: () => yearly ? YearViews.trends(state, year, today()) : Views.trends(stats, month, state, today()),
      data: () => Views.data(state, storage),
      categories: () => Views.categoryList(state),
      recurring: () => RecurringViews.list(state, month, today()),
      reserves: () => ReserveViews.list(state, month, today())
    };
    const storageLabel = { ready: state.mode === 'demo' ? '演示账本 · 可创建空白账本' : '数据保存在此浏览器', invalid: '本地数据需要恢复', temporary: '临时账本 · 请导出备份' };
    $('#storage-label').textContent = storageLabel[storage];
    view.innerHTML = (storage === 'invalid' && page !== 'data' ? '<p class="warning">本地账本无法读取。<a href="#data">前往数据页恢复</a>。</p>' : '') + views[page]();
  }

  function route(moveFocus) {
    const [requested, query = ''] = location.hash.slice(1).split('?');
    page = Object.hasOwn(pages, requested) ? requested : 'overview';
    const params = new URLSearchParams(query);
    const show = params.get('show');
    budgetFilter = ['over', 'unplanned'].includes(show) ? show : '';
    yearly = ['budgets', 'trends'].includes(page) && params.get('scope') === 'year';
    const picked = params.get('month');
    if (Ledger.validMonth(picked) && picked !== month) {
      month = picked;
      filters = newFilters();
    }
    render();
    if (moveFocus) {
      $('#content').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function announce(message) {
    notice.textContent = message;
    notice.classList.add('visible');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.classList.remove('visible'), 5500);
  }

  function refreshStorage(message) {
    if (storage === 'temporary') return;
    const latest = Ledger.load(today());
    if (latest.storage === 'temporary') { announce('暂时无法读取本地存储，当前账本仍可导出。'); return; }
    if (latest.raw === raw && latest.storage === storage) return;
    ({ state, storage, raw } = latest);
    demoAllowed = false;
    filters = newFilters();
    if (dialog.open) {
      const form = dialog.querySelector('form');
      form.dataset.stale = 'true';
      for (const button of form.querySelectorAll('button:not([data-action="close"])')) button.disabled = true;
      formError(form, '另一页面已更新账本。本表单未写入。可以复制已填内容，关闭后请核对最新记录再操作。');
    }
    render();
    announce(message);
  }

  // Plain HTTP origins may lack Web Locks. An exclusive IndexedDB transaction
  // serializes the same compare-and-save operation without storing ledger data.
  function saveWithLock(write) {
    if (navigator.locks) return navigator.locks.request(Ledger.storageKey, write);
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(Ledger.storageKey + '-writer', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('writer');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const database = open.result;
        const tx = database.transaction('writer', 'readwrite');
        let saved, error;
        tx.objectStore('writer').get(0).onsuccess = () => {
          try { saved = write(); } catch (cause) { error = cause; }
        };
        tx.oncomplete = tx.onabort = () => {
          database.close();
          if (saved !== undefined) resolve(saved);
          else reject(error || tx.error || new Error('无法锁定账本'));
        };
      };
    });
  }

  async function persist(next, message, afterSave) {
    if (saving) return;
    saving = true;
    view.setAttribute('aria-busy', 'true');
    const expected = raw;
    const submittingForm = dialog.open ? dialog.querySelector('form') : null;
    try {
      if (storage === 'temporary') {
        Ledger.serialize(next);
        message += ' 当前为临时账本，请导出备份。';
      } else {
        raw = await saveWithLock(() => {
          if (submittingForm && (!dialog.open || !submittingForm.isConnected)) throw new DOMException('已取消保存', 'AbortError');
          return Ledger.save(next, expected);
        });
        storage = 'ready';
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error instanceof Ledger.StorageConflict) {
        refreshStorage('另一页面已更新账本。本次修改未写入，请核对最新记录后重试。');
      } else {
        const reason = error.message?.includes('12 MB') ? error.message : '浏览器保存失败，账本未更改。请导出备份，释放存储空间后重试。';
        if (dialog.open) formError(dialog.querySelector('form'), reason);
        else announce(reason);
      }
      return;
    } finally {
      saving = false;
      view.removeAttribute('aria-busy');
      if (storageChanged) {
        storageChanged = false;
        queueMicrotask(() => refreshStorage('已同步此浏览器另一页面的账本。'));
      }
    }
    state = next;
    if (dialog.open) dialog.close();
    render();
    announce(message);
    afterSave?.();
  }

  function canEdit() {
    if (storage !== 'invalid') return true;
    announce('请先到数据页恢复账本。');
    return false;
  }

  function confirmDemo(callback) {
    if (state.mode !== 'demo' || state.demoConsent || demoAllowed) return true;
    confirmAction('当前是演示账本', '建议先创建个人账本，再录入家庭收支。也可以继续编辑虚构示例，所有改动会留在演示账本中。', '创建个人账本', actions.empty, '<button type="button" class="button secondary" data-action="allow-demo">继续编辑演示</button>');
    resumeDemoAction = callback;
    return false;
  }

  function dialogBody(label, contents, formId, submit, additional = '') {
    if (!dialog.open) dialogTrigger = document.activeElement;
    onConfirm = undefined;
    dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${Views.escape(label)}</h2><button class="icon-button" type="button" data-action="close" aria-label="关闭">${Views.icon('close')}</button></div>
      <form id="${formId}">${contents}<p class="form-error" role="alert" hidden></p><div class="dialog-actions">${additional}<button type="button" class="button secondary" data-action="close">取消</button><button class="button ${submit === '确认删除' || submit === '确认清空' ? 'danger' : 'primary'}" type="submit">${submit}</button></div></form>`;
    if (!dialog.open) dialog.showModal();
    (dialog.querySelector('[autofocus]') ?? dialog.querySelector('button[data-action=close]')).focus();
  }

  function entryChoices(type, existing) {
    const keys = Ledger.categoryKeys(state, type);
    if (existing && state.categories[existing].type === type && !keys.includes(existing)) keys.unshift(existing);
    return keys.length ? Views.options(state.categories, keys, existing) : '<option value="">请先新增分类</option>';
  }

  function openEntry(entry) {
    if (!canEdit() || !confirmDemo(() => openEntry(entry))) return;
    if (entry?.type === 'refund') { openRefund(entry.refundOf, entry); return; }
    const type = entry?.type ?? (Ledger.categoryKeys(state, 'expense').length ? 'expense' : 'income');
    const defaultDate = today().slice(0, 7) === month ? today() : `${month}-01`;
    const refunds = entry?.type === 'expense' ? state.entries.filter(item => item.refundOf === entry.id) : [];
    const refunded = refunds.reduce((sum, item) => sum + item.cents, 0);
    const refundAction = entry?.type === 'expense' && refunded < entry.cents ? `<button type="button" class="button secondary" data-action="refund" data-key="${entry.id}">登记退款</button>` : '';
    const refundHistory = refunds.length ? `<div class="refund-summary"><strong>累计已退 ${Ledger.money(refunded)}</strong><ul>${refunds.map(item => `<li><button class="text-button" type="button" data-action="edit" data-key="${item.id}">${item.date} · ${Ledger.money(item.cents)}${item.memo ? ` · ${Views.escape(item.memo)}` : ''}</button></li>`).join('')}</ul></div>` : '';
    dialogBody(entry ? '编辑记录' : '记一笔', `
      <fieldset class="type-toggle"><legend class="sr-only">收支类型</legend>
        <label><input type="radio" name="type" value="expense" ${type === 'expense' ? 'checked' : ''}><span>支出</span></label>
        <label><input type="radio" name="type" value="income" ${type === 'income' ? 'checked' : ''}><span>收入</span></label>
      </fieldset>
      <label class="field">金额（元）<input type="text" name="amount" inputmode="decimal" autocomplete="off" required maxlength="12" placeholder="0.00" value="${entry ? (entry.cents / 100).toFixed(2) : ''}" autofocus></label>
      <div class="field-pair"><label class="field">日期<input type="date" name="date" min="1900-01-01" max="9999-12-31" value="${entry?.date ?? defaultDate}" required></label>
      <label class="field">分类<select name="category" aria-label="分类">${entryChoices(type, entry?.category)}</select></label></div>
      <div id="reserve-fields"></div>
      <a class="text-link entry-categories" href="#categories" data-close-dialog>管理分类${Views.icon('arrow')}</a>
      <label class="field">备注 <span class="optional">可选</span><input type="text" name="memo" maxlength="80" placeholder="例如：周末菜市场" value="${Views.escape(entry?.memo ?? '')}"></label>${refundHistory}`, 'entry-form', '保存记录', `${entry ? `<button class="text-button negative remove-entry" type="button" data-action="delete" data-key="${entry.id}">删除记录</button>` : ''}${refundAction}`);
    const form = dialog.querySelector('form');
    form.dataset.key = entry?.id ?? '';
    if (refunds.length) {
      form.querySelector('[value=income]').disabled = true;
      for (const option of form.elements.category.options) option.disabled = option.value !== entry.category;
      form.querySelector('.refund-summary').insertAdjacentHTML('beforeend', '<p>已有退款关联，原支出的类型和分类已锁定。</p>');
    }
    renderReserveFields(form, entry?.reserveId, entry?.reserveCents ? (entry.reserveCents / 100).toFixed(2) : '');
  }

  function renderReserveFields(form, selected = '', amount = '') {
    const { type, category } = form.elements;
    const matches = type.value === 'expense' ? Object.entries(state.reserves).filter(([, plan]) => plan.category === category.value) : [];
    const target = form.querySelector('#reserve-fields');
    if (!matches.length) { target.replaceChildren(); return; }
    const plans = matches.map(([id, plan]) => `<option value="${id}"${id === selected ? ' selected' : ''}>${Views.escape(plan.name)}</option>`).join('');
    target.innerHTML = `<div class="field-pair"><label class="field">使用储备信封<select name="reserveId"><option value="">不使用储备</option>${plans}</select></label><label class="field"${selected && matches.some(([id]) => id === selected) ? '' : ' hidden'}>使用金额（元）<input type="text" name="reserveAmount" inputmode="decimal" maxlength="12" value="${Views.escape(amount)}"></label></div>`;
  }

  function openRefund(originalId, entry) {
    const original = state.entries.find(item => item.id === originalId && item.type === 'expense');
    if (!original) return;
    const available = original.cents - state.entries.reduce((sum, item) => item.refundOf === originalId && item.id !== entry?.id ? sum + item.cents : sum, 0);
    if (available <= 0) { announce('这笔支出已全额退款。'); return; }
    const originalName = original.memo || state.categories[original.category].name;
    dialogBody(entry ? '编辑退款' : '登记退款', `<div class="refund-summary"><strong>原支出</strong><button type="button" class="text-button" data-action="edit" data-key="${original.id}">${original.date} · ${Views.escape(originalName)} · ${Ledger.money(original.cents)}</button><p>本次最多可退 <strong>${Ledger.money(available)}</strong>。退款冲减到账月份的分类支出，相应恢复预算余量。</p></div>
      <label class="field">退款金额（元）<input type="text" name="amount" inputmode="decimal" required maxlength="12" value="${entry ? (entry.cents / 100).toFixed(2) : ''}" autofocus></label>
      <label class="field">到账日期<input type="date" name="date" min="${original.date}" max="9999-12-31" required value="${entry?.date ?? (today() < original.date ? original.date : today())}"></label>
      <label class="field">备注 <span class="optional">可选</span><input type="text" name="memo" maxlength="80" value="${Views.escape(entry?.memo ?? '')}"></label>`, 'refund-form', '保存退款', entry ? `<button type="button" class="text-button negative remove-entry" data-action="delete" data-key="${entry.id}">删除退款</button>` : '');
    Object.assign(dialog.querySelector('form').dataset, { key: entry?.id ?? '', original: original.id });
  }

  function openBudget(key) {
    if (!canEdit()) return;
    const item = Ledger.monthStats(state, month).envelopes.find(item => item.key === key);
    dialogBody(`编辑${state.categories[key].name}预算`, `<p class="dialog-note">${$('#month-text').textContent}已花 <strong>${Ledger.money(item.spent)}</strong>。额度设为 0 时，会取消这个月的分类预算。</p><label class="field">每月额度（元）<input type="text" name="amount" inputmode="decimal" autocomplete="off" maxlength="12" required placeholder="0.00" value="${item.limit ? (item.limit / 100).toFixed(2) : ''}" autofocus></label>`, 'budget-form', '保存预算');
    dialog.querySelector('form').dataset.key = key;
    dialog.querySelector('form').dataset.month = month;
  }

  function confirmAction(title, description, submit, callback, additional = '') {
    dialogBody(title, `<p class="dialog-note">${Views.escape(description)}</p>`, 'confirm-form', submit, additional);
    onConfirm = callback;
  }

  function formError(form, message) {
    const error = form.querySelector('.form-error');
    error.textContent = message;
    error.hidden = false;
    error.scrollIntoView({ block: 'nearest' });
  }

  function recordId() {
    return [...crypto.getRandomValues(new Uint8Array(12))].map(value => value.toString(16).padStart(2, '0')).join('');
  }

  function saveEntry(form, values) {
    const { type, date, category, memo } = values;
    const cents = Ledger.toCents(values.amount.trim());
    if (!(cents > 0 && cents <= Ledger.maxCents)) return formError(form, '请输入大于 0 且最多两位小数的金额。');
    if (!Ledger.validDate(date)) return formError(form, '请输入有效日期。');
    const key = form.dataset.key;
    const existing = state.entries.find(item => item.id === key);
    if (!Object.hasOwn(state.categories, category) || state.categories[category].type !== type || (!state.categories[category].active && existing?.category !== category)) return formError(form, '请选择可用的分类。也可以先到分类页新增。');
    const entry = { id: key || recordId(), date, type, category, cents, memo: memo.trim() };
    if (values.reserveId) {
      const reserveCents = Ledger.toCents(values.reserveAmount.trim());
      if (!(reserveCents > 0 && reserveCents <= cents)) return formError(form, '储备使用金额须大于 0，且不能超过支出金额。');
      Object.assign(entry, { reserveId: values.reserveId, reserveCents });
    }
    saveTransaction(form, entry, '记录已保存。');
  }

  function saveRefund(form, values) {
    const original = state.entries.find(item => item.id === form.dataset.original);
    const cents = Ledger.toCents(values.amount.trim());
    if (!original || !Ledger.validDate(values.date) || !(cents > 0 && cents <= Ledger.maxCents)) return formError(form, '请输入有效到账日期及大于 0 的金额，金额最多两位小数。');
    const entry = { id: form.dataset.key || recordId(), date: values.date, type: 'refund', category: original.category, cents, memo: values.memo.trim(), refundOf: original.id };
    saveTransaction(form, entry, '退款已保存。');
  }

  function saveTransaction(form, entry, message) {
    const key = form.dataset.key;
    if (!key && state.entries.length >= 20000) return formError(form, '账本已达 20,000 笔。');
    const entries = key ? state.entries.map(item => item.id === key ? entry : item) : [entry, ...state.entries];
    const next = { ...state, entries, demoConsent: state.demoConsent || demoAllowed };
    try { Ledger.checkRefunds(entries); ReserveLedger.checkAllocations(next); }
    catch (error) { return formError(form, error.message); }
    const save = () => {
      persist(next, message, () => {
        if (month !== entry.date.slice(0, 7)) changeMonth(entry.date.slice(0, 7));
      });
    };
    const original = key && state.entries.find(item => item.id === key);
    if (original && (original.reserveId !== entry.reserveId || original.reserveCents !== entry.reserveCents)) confirmAction('更改储备使用？', '储备余额将按修改后的关联和金额重新计算。', '确认更改', save);
    else save();
  }

  function deleteTransaction(key) {
    if (state.entries.some(item => item.refundOf === key)) {
      formError(dialog.querySelector('form'), '这笔支出仍有关联退款。请先处理这些退款，再删除原支出。');
      return;
    }
    const next = { ...state, entries: state.entries.filter(item => item.id !== key) };
    try { ReserveLedger.checkAllocations(next); }
    catch (error) { formError(dialog.querySelector('form'), error.message); return; }
    confirmAction('删除这笔记录？', '删除后，涉及月份的收支、预算与储备会重新计算。', '确认删除', () => persist(next, '记录已删除。'));
  }

  function nextReserveMonth(plan) {
    const next = Ledger.shiftMonth(today().slice(0, 7), 1);
    if (!Ledger.validMonth(next)) return next;
    return plan.startMonth > next ? plan.startMonth : next;
  }

  function openReserve(key) {
    if (!canEdit()) return;
    const item = state.reserves[key];
    const start = item?.startMonth ?? (month > today().slice(0, 7) ? month : today().slice(0, 7));
    const endpoint = Ledger.shiftMonth(start, 11);
    const defaultTarget = Ledger.validMonth(endpoint) ? `${endpoint}-${Ledger.daysInMonth(endpoint)}` : '9999-12-31';
    const effective = item ? nextReserveMonth(item) : start;
    const rate = item ? ReserveLedger.rateAt(item, effective) : 0;
    const stopAtGoal = !item || !!ReserveLedger.termsAt(item, effective)?.stopAtCents;
    const linked = item && state.entries.some(entry => entry.reserveId === key);
    const remove = item && !linked ? `<button type="button" class="text-button negative remove-entry" data-action="delete-reserve" data-key="${key}">删除信封</button>` : '';
    const controls = item && !item.endedMonth ? `${rate ? `<button type="button" class="text-button" data-action="pause-reserve" data-key="${key}">暂停预留</button>` : ''}<button type="button" class="text-button negative" data-action="end-reserve" data-key="${key}">结束计划</button>` : '';
    dialogBody(item ? '调整储备信封' : '新建储备信封', `
      <label class="field">名称<input type="text" name="name" required maxlength="36" value="${Views.escape(item?.name ?? '')}" autofocus></label>
      <div class="field-pair"><label class="field">关联支出分类<select name="category"${item ? ' disabled' : ''}>${entryChoices('expense', item?.category)}</select></label><label class="field">开始月份<input name="start" type="month" required min="1900-01" max="9999-12" value="${start}"${item ? ' readonly' : ''}></label></div>
      <div class="field-pair"><label class="field">目标金额（元）<input type="text" name="target" inputmode="decimal" required maxlength="12" value="${item ? (item.targetCents / 100).toFixed(2) : ''}"></label><label class="field">目标日期<input type="date" name="targetDate" min="1900-01-01" max="9999-12-31" required value="${item?.targetDate ?? defaultTarget}"></label></div>
      ${item?.endedMonth ? `<p class="dialog-note">自 ${item.endedMonth} 起停止预留。结转余额可继续用于同分类的支出。</p>` : `<label class="field">每月计划预留（元）<input type="text" name="rate" inputmode="decimal" required maxlength="12" value="${item ? (rate / 100).toFixed(2) : ''}"></label>`}
      ${item?.endedMonth ? '' : `<label class="field">达标后的预留<select name="policy"><option value="stop"${stopAtGoal ? ' selected' : ''}>达标后停止</option><option value="continue"${stopAtGoal ? '' : ' selected'}>继续积累</option></select></label>`}
      <p class="dialog-note">${item?.endedMonth ? '' : item ? `月度预留和达标方式自 ${effective} 起生效。` : '从开始月份的月初预留。'}选择达标停止时，最后一期只补足差额，达标后使用储备也不会自动重启。${linked ? '此信封有关联支出，可结束计划以保留历史。' : ''}</p>`, 'reserve-form', '保存信封', remove + controls);
    dialog.querySelector('form').dataset.key = key ?? '';
  }

  function saveReserve(form, values) {
    const key = form.dataset.key;
    const old = state.reserves[key];
    const name = values.name.trim();
    const category = old?.category ?? values.category;
    const startMonth = old?.startMonth ?? values.start;
    const targetCents = Ledger.toCents(values.target.trim());
    const targetDate = values.targetDate;
    const rate = old?.endedMonth ? 0 : Ledger.toCents(values.rate.trim());
    if (!name || !state.categories[category] || state.categories[category].type !== 'expense') return formError(form, '请输入名称，并选择支出分类。');
    if (!Ledger.validMonth(startMonth) || !Ledger.validDate(targetDate) || targetDate.slice(0, 7) < startMonth) return formError(form, '目标日期须在开始月份或之后。');
    if (!(targetCents > 0 && targetCents <= Ledger.maxCents) || !(rate >= 0 && rate <= ReserveLedger.maxRate)) return formError(form, '请输入有效的目标金额和每月预留，最多两位小数。');
    if (!old && Object.keys(state.reserves).length >= 100) return formError(form, '最多可创建 100 个储备信封。');
    const cap = values.policy === 'stop' ? targetCents : null;
    let plan = { name, category, startMonth, targetDate, targetCents, rates: old?.rates ?? [], endedMonth: old?.endedMonth ?? null };
    if (!old) plan = ReserveLedger.changeRate(plan, startMonth, rate, cap);
    if (old && !plan.endedMonth) {
      const effective = nextReserveMonth(plan);
      if (!Ledger.validMonth(effective)) return formError(form, '下一月份已超出可用日期范围。');
      if (ReserveLedger.rateAt(old, effective) !== rate || (ReserveLedger.termsAt(old, effective)?.stopAtCents ?? null) !== cap) plan = ReserveLedger.changeRate(plan, effective, rate, cap);
    }
    storeReserve(key || recordId(), plan, '储备信封已保存。');
  }

  function storeReserve(key, item, message) {
    const next = { ...state, reserves: { ...state.reserves, [key]: item } };
    try { ReserveLedger.normalize(next.reserves, state.categories); ReserveLedger.checkAllocations(next); }
    catch (error) { formError(dialog.querySelector('form'), error.message); return; }
    persist(next, message);
  }

  function stopReserve(key, ending) {
    const item = state.reserves[key];
    const effective = nextReserveMonth(item);
    if (!Ledger.validMonth(effective)) return formError(dialog.querySelector('form'), '下一月份已超出可用日期范围。');
    const title = ending ? '结束储备计划？' : '暂停预留？';
    const plan = ending ? { ...item, endedMonth: effective } : ReserveLedger.changeRate(item, effective, 0);
    confirmAction(title, `从 ${effective} 起停止新增预留。已累积额度与历史支出继续保留。`, ending ? '确认结束' : '确认暂停', () => storeReserve(key, plan, ending ? '储备计划已结束。' : '储备预留已暂停。'));
  }

  function saveBudget(form, amount) {
    const cents = Ledger.toCents(amount.trim());
    if (!(cents >= 0 && cents <= Ledger.maxCents)) return formError(form, '请输入非负金额，最多两位小数。');
    const { month: target, key } = form.dataset;
    const next = { ...state.budgets[target] };
    const removing = cents === 0 && next[key] > 0;
    if (cents === 0) delete next[key];
    else next[key] = cents;
    const budgets = { ...state.budgets, [target]: next };
    if (!Object.keys(next).length) delete budgets[target];
    if (removing) confirmAction('取消这个月的额度？', '这个信封的额度会取消，已记录的收支仍然保留。', '确认取消额度', () => persist({ ...state, budgets }, '额度已取消。'));
    else persist({ ...state, budgets }, '预算已保存。');
  }

  function choiceOptions(choices, selected) {
    return Object.entries(choices).map(([key, label]) => `<option value="${key}"${key === selected ? ' selected' : ''}>${label}</option>`).join('');
  }

  function openCategory(type, key) {
    if (!canEdit()) return;
    const item = key ? state.categories[key] : { type, name: '', icon: 'dots', color: 'sage', active: true };
    const group = item.type === 'expense' ? '支出' : '收入';
    const activeLabel = item.active ? '停用分类' : '恢复使用';
    const toggle = key ? `<button type="button" class="text-button remove-entry" data-action="toggle-category" data-key="${key}">${activeLabel}</button>` : '';
    dialogBody(key ? `编辑${group}分类` : `新增${group}分类`, `
      <label class="field">分类名称<input type="text" name="name" value="${Views.escape(item.name)}" maxlength="24" required autofocus></label>
      <div class="field-pair"><label class="field">图标<select name="icon">${choiceOptions(Ledger.categoryIcons, item.icon)}</select></label><label class="field">颜色<select name="color">${choiceOptions(Ledger.categoryColors, item.color)}</select></label></div>
      <p class="category-preview"><span class="category-icon ${item.color}" id="icon-preview">${Views.icon(item.icon)}</span>分类样式预览</p>`, 'category-form', '保存分类', toggle);
    Object.assign(dialog.querySelector('form').dataset, { key: key ?? '', type: item.type });
  }

  function saveCategory(form, values) {
    const name = values.name.trim();
    const { key, type } = form.dataset;
    if (!name) return formError(form, '请输入分类名称。');
    if (!key && Object.keys(state.categories).length >= 200) return formError(form, '账本最多支持 200 个分类。');
    const duplicate = Ledger.categoryKeys(state, type, true).some(id => id !== key && state.categories[id].name.toLowerCase() === name.toLowerCase());
    if (duplicate) return formError(form, '已有同名分类，请换一个名称。');
    const categories = { ...state.categories, [key || `custom-${recordId()}`]: { name, type, icon: values.icon, color: values.color, active: key ? state.categories[key].active : true } };
    persist({ ...state, categories }, '分类已保存。');
  }

  function openYearDraft() {
    if (!canEdit()) return;
    const year = month.slice(0, 4);
    dialogBody(`为 ${year} 年生成草案`, `<p class="dialog-note">按 ${Number(year) - 1} 年每个月、每个分类的金额生成。之后可以修改任意月份的信封。</p>
      <label class="field">参考来源<select name="basis" autofocus><option value="actual">上一年已入账支出</option><option value="budget">上一年预算</option></select></label>`, 'draft-form', '预览草案');
    dialog.querySelector('form').dataset.year = year;
  }

  function previewYearDraft(form, basis) {
    const year = form.dataset.year;
    let draft;
    try { draft = Ledger.draftYear(state, year, basis); }
    catch (error) { return formError(form, error.message); }
    const amounts = Object.values(draft).flatMap(Object.values);
    if (!amounts.length) return formError(form, '这个来源没有可生成的额度。请选择其他来源，或手动安排。');
    const existing = Object.entries(state.budgets).filter(([key]) => key.startsWith(`${year}-`));
    const total = amounts.reduce((sum, value) => sum + value, 0);
    dialogBody(`确认写入 ${year} 年预算？`, `<p class="dialog-note">草案覆盖 ${Object.keys(draft).length} 个月、${amounts.length} 个额度，合计 ${Ledger.money(total)}（未计现有额度）。只写入 ${year} 年。</p>
      ${existing.length ? '<label class="field">现有额度处理方式<select name="apply"><option value="merge">保留现有额度，只补上空白分类</option><option value="replace">清除该年全部旧额度，替换为草案</option></select></label>' : ''}`, 'apply-draft-form', '确认写入');
    onConfirm = values => {
      const budgets = Ledger.applyYearDraft(state.budgets, year, draft, values.apply === 'replace');
      persist({ ...state, budgets }, '年度草案已写入，可继续逐月调整。');
    };
  }

  function openRecurring(key) {
    if (!canEdit() || !confirmDemo(() => openRecurring(key))) return;
    const item = state.recurring.rules[key];
    const type = item ? state.categories[item.category].type : Ledger.categoryKeys(state, 'expense').length ? 'expense' : 'income';
    const toggle = item ? `<button type="button" class="text-button remove-entry" data-action="toggle-cycle" data-key="${key}">${item.active ? '停用规则' : '恢复规则'}</button>` : '';
    dialogBody(item ? '编辑周期规则' : '新增周期项目', `
      <p class="dialog-note">按开始日期的日号重复，短月使用月末。修改只影响待入账项目。</p>
      <div class="field-pair"><label class="field">收支类型<select name="type"><option value="expense" ${type === 'expense' ? 'selected' : ''}>支出</option><option value="income" ${type === 'income' ? 'selected' : ''}>收入</option></select></label><label class="field">分类<select name="category" aria-label="分类">${entryChoices(type, item?.category)}</select></label></div>
      <div class="field-pair"><label class="field">重复<select name="frequency">${choiceOptions(RecurringViews.intervals, item?.frequency || 'monthly')}</select></label><label class="field">开始日期<input type="date" name="start" min="1900-01-01" max="9999-12-31" required value="${item?.start ?? today()}"></label></div>
      <label class="field">金额（元）<input type="text" name="amount" inputmode="decimal" maxlength="12" required value="${item ? (item.cents / 100).toFixed(2) : ''}" autofocus></label>
      <label class="field">备注 <span class="optional">可选</span><input type="text" name="memo" maxlength="80" value="${Views.escape(item?.memo ?? '')}"></label>
      <a class="text-link entry-categories" href="#categories" data-close-dialog>管理分类${Views.icon('arrow')}</a>`, 'cycle-form', '保存规则', toggle);
    dialog.querySelector('form').dataset.key = key ?? '';
  }

  function saveRecurring(form, values) {
    const key = form.dataset.key;
    const old = state.recurring.rules[key];
    const { category, frequency, start, memo, type } = values;
    const cents = Ledger.toCents(values.amount.trim());
    if (!(cents > 0 && cents <= Ledger.maxCents)) return formError(form, '请输入大于 0 且最多两位小数的金额。');
    if (!Ledger.validDate(start) || !Object.hasOwn(Ledger.frequencies, frequency)) return formError(form, '请选择有效的日期和周期。');
    if (!Object.hasOwn(state.categories, category) || state.categories[category].type !== type || (!state.categories[category].active && old?.category !== category)) return formError(form, '请选择可用的分类。');
    if (!old && Object.keys(state.recurring.rules).length >= 100) return formError(form, '最多可保存 100 条周期规则。');
    const rules = { ...state.recurring.rules, [key || recordId()]: { start, frequency, category, cents, memo: memo.trim(), active: old?.active ?? true } };
    persist({ ...state, demoConsent: state.demoConsent || demoAllowed, recurring: { ...state.recurring, rules } }, '周期规则已保存。');
  }

  function confirmOccurrence(ruleId, target, status) {
    if (!canEdit() || !confirmDemo(() => confirmOccurrence(ruleId, target, status))) return;
    const item = Ledger.scheduledForMonth(state, target).find(plan => plan.ruleId === ruleId);
    if (!item || item.date > today()) { announce('这笔计划尚未到期或已经处理。'); return; }
    const description = `${item.date} · ${item.memo || state.categories[item.category].name} · ${Ledger.money(item.cents)}。`;
    const posting = status === 'posted';
    confirmAction(posting ? '确认记入账本？' : '跳过这一期？', description + (posting ? '将按此到期日期计入实际收支。' : '本期将不再提醒，也不会入账。'), posting ? '确认记入' : '确认跳过', () => {
      try {
        const next = Ledger.resolveOccurrence(state, ruleId, target, today(), status);
        persist({ ...next, demoConsent: state.demoConsent || demoAllowed }, posting ? '周期项目已入账。' : '已跳过本期。');
      } catch (error) { formError(dialog.querySelector('form'), error.message); }
    });
  }

  function changeMonth(next) {
    if (!Ledger.validMonth(next)) { monthField.value = month; return; }
    month = next;
    filters = newFilters();
    const url = new URL(location.href);
    const [routeName, query = ''] = url.hash.slice(1).split('?');
    const params = new URLSearchParams(query);
    if (!['data', 'categories'].includes(page)) {
      params.set('month', month);
      url.hash = `${routeName || page}?${params}`;
      history.replaceState(null, '', url);
    }
    render();
  }

  function changeYear(next) {
    const year = String(next);
    if (!/^\d{4}$/.test(year) || !Ledger.validMonth(`${year}-01`)) { yearField.value = month.slice(0, 4); return; }
    changeMonth(year + month.slice(4));
  }

  function exportBackup() {
    const blob = new Blob([storage === 'invalid' ? raw : Ledger.serialize(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `youshu-${storage === 'invalid' ? 'recovery-' : ''}${today()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    announce('已准备 JSON 备份文件。');
  }

  async function importBackup(file) {
    if (!file) return;
    try {
      if (file.size > Ledger.backupMaxBytes) throw new Error('备份文件不能超过 12 MB。');
      let raw;
      try { raw = JSON.parse(await file.text()); }
      catch { throw new Error('无法读取此 JSON 文件。'); }
      const backup = Ledger.validate(raw);
      confirmAction('导入备份', `这份备份含 ${backup.entries.length} 笔收支、${Object.keys(backup.budgets).length} 个月的预算、${Object.keys(backup.reserves).length} 个储备信封及 ${Object.keys(backup.recurring.rules).length} 条周期规则。确认后会替换当前整本账。`, '确认导入', () => persist(backup, '备份已导入。', () => {
        demoAllowed = false;
        const latest = backup.entries.reduce((max, entry) => entry.date > max ? entry.date : max, '');
        const latestBudget = Object.keys(backup.budgets).sort().at(-1);
        changeMonth(latest ? latest.slice(0, 7) : latestBudget ?? today().slice(0, 7));
        location.hash = 'overview';
      }));
    } catch (error) { announce(error.message); }
  }

  const actions = {
    new: () => openEntry(),
    edit: id => { const entry = state.entries.find(item => item.id === id); if (entry) openEntry(entry); },
    'allow-demo': () => {
      demoAllowed = true;
      resumeDemoAction?.();
      resumeDemoAction = undefined;
    },
    'new-category': type => openCategory(type),
    'edit-category': key => openCategory(state.categories[key].type, key),
    'toggle-category': key => {
      const item = state.categories[key];
      const active = !item.active;
      const store = () => persist({ ...state, categories: { ...state.categories, [key]: { ...item, active } } }, active ? '分类已恢复。' : '分类已停用。');
      if (active) store();
      else confirmAction(`停用「${item.name}」？`, '已有记录和预算仍然保留。新增记录时将不再列出这个分类。', '确认停用', store);
    },
    budget: openBudget,
    previous: () => changeMonth(Ledger.shiftMonth(month, -1)),
    next: () => changeMonth(Ledger.shiftMonth(month, 1)),
    'previous-year': () => changeYear(Number(month.slice(0, 4)) - 1),
    'next-year': () => changeYear(Number(month.slice(0, 4)) + 1),
    'plan-month': key => {
      changeMonth(key);
      document.querySelector(`.year-month[data-key="${key}"]`)?.focus({ preventScroll: true });
    },
    'draft-year': openYearDraft,
    'new-reserve': () => openReserve(),
    'edit-reserve': openReserve,
    'delete-reserve': key => confirmAction('删除这个储备信封？', `「${state.reserves[key].name}」没有关联支出。删除会移除它的预留计划和各月规划额度，实际收支不变。`, '确认删除', () => {
      try { persist(ReserveLedger.remove(state, key), '储备信封已删除。'); }
      catch (error) { formError(dialog.querySelector('form'), error.message); }
    }),
    'pause-reserve': key => stopReserve(key, false),
    'end-reserve': key => stopReserve(key, true),
    'new-cycle': () => openRecurring(),
    'edit-cycle': openRecurring,
    'toggle-cycle': key => {
      const item = state.recurring.rules[key];
      const active = !item.active;
      const save = () => persist({ ...state, recurring: { ...state.recurring, rules: { ...state.recurring.rules, [key]: { ...item, active } } } }, active ? '规则已恢复。' : '规则已停用。');
      confirmAction(active ? '恢复这条规则？' : '停用这条规则？', active ? '会重新列出从开始日期起尚未处理的到期项目。' : '待处理项目会停止提醒，历史入账和确认记录仍保留。', active ? '确认恢复' : '确认停用', save);
    },
    'post-cycle': (key, button) => confirmOccurrence(key, button.dataset.month, 'posted'),
    'skip-cycle': (key, button) => confirmOccurrence(key, button.dataset.month, 'skipped'),
    close: () => dialog.close(),
    refund: key => openRefund(key),
    delete: deleteTransaction,
    'clear-filters': () => { filters = newFilters(); render(); $('#filters input').focus(); },
    'copy-budgets': () => {
      if (!canEdit()) return;
      const previous = state.budgets[Ledger.shiftMonth(month, -1)];
      const copy = () => persist({ ...state, budgets: { ...state.budgets, [month]: { ...previous } } }, '已沿用上月预算。');
      if (Object.keys(state.budgets[month] ?? {}).length) confirmAction('沿用上月预算？', '上月的各类额度会替换本月的额度。', '确认沿用', copy);
      else copy();
    },
    export: exportBackup,
    import: () => importFile.click(),
    empty: () => confirmAction(state.mode === 'demo' ? '创建空白账本？' : '清空这本账？', '当前所有收支、退款、预算、储备、周期规则及自定义分类都会被清除。需要留一份时，请先导出备份。', '确认清空', () => persist(Ledger.empty(), '空白账本已就绪。', () => {
      demoAllowed = false; changeMonth(today().slice(0, 7)); location.hash = 'overview';
    }))
  };

  document.addEventListener('click', event => {
    if (event.target.closest('.skip')) {
      event.preventDefault();
      $('#content').focus();
      return;
    }
    if (event.target.closest('[data-close-dialog]')) dialog.close();
    const button = event.target.closest('button[data-action]');
    if (button) actions[button.dataset.action]?.(button.dataset.key, button);
  });

  document.addEventListener('change', event => {
    const field = event.target;
    if (field === monthField) changeMonth(field.value);
    if (field === yearField) changeYear(field.value);
    if (field === importFile) { importBackup(field.files[0]); field.value = ''; }
    if (field.form?.id === 'filters') {
      filters[field.name] = ['from', 'to'].includes(field.name) && !Ledger.validDate(field.value) ? '' : field.value;
      if (field.name === 'type') {
        const keys = Ledger.categoryKeys(state, field.value === 'refund' ? 'expense' : field.value, true);
        if (!keys.includes(filters.category)) filters.category = '';
        field.form.elements.category.innerHTML = `<option value="">全部分类</option>${Views.options(state.categories, keys, filters.category)}`;
      }
      $('#journal-results').innerHTML = Views.journalResults(Ledger.monthStats(state, month), filters, state.categories);
    }
    if (field.form?.id === 'entry-form' && field.name === 'type') {
      const entry = state.entries.find(item => item.id === field.form.dataset.key);
      field.form.elements.category.innerHTML = entryChoices(field.value, entry?.category);
    }
    if (field.form?.id === 'entry-form' && ['type', 'category'].includes(field.name)) renderReserveFields(field.form);
    if (field.form?.id === 'entry-form' && field.name === 'reserveId') field.form.elements.reserveAmount.closest('label').hidden = field.value === '';
    if (field.form?.id === 'cycle-form' && field.name === 'type') {
      const rule = state.recurring.rules[field.form.dataset.key];
      field.form.elements.category.innerHTML = entryChoices(field.value, rule?.category);
    }
    if (field.form?.id === 'category-form' && ['icon', 'color'].includes(field.name)) {
      const preview = $('#icon-preview');
      preview.className = `category-icon ${field.form.elements.color.value}`;
      preview.innerHTML = Views.icon(field.form.elements.icon.value);
    }
  });

  document.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.stale) return;
    const values = Object.fromEntries(new FormData(form));
    if (form.id === 'entry-form') saveEntry(form, values);
    if (form.id === 'refund-form') saveRefund(form, values);
    if (form.id === 'reserve-form') saveReserve(form, values);
    if (form.id === 'budget-form') saveBudget(form, values.amount);
    if (form.id === 'category-form') saveCategory(form, values);
    if (form.id === 'draft-form') previewYearDraft(form, values.basis);
    if (form.id === 'apply-draft-form') onConfirm?.(values);
    if (form.id === 'cycle-form') saveRecurring(form, values);
    if (form.id === 'confirm-form') onConfirm?.();
  });

  dialog.addEventListener('close', () => {
    if (dialogTrigger?.isConnected) dialogTrigger.focus();
    else if (!dialog.open) $('#content').focus({ preventScroll: true });
  });
  window.addEventListener('hashchange', () => route(true));
  window.addEventListener('storage', event => {
    if (event.key !== Ledger.storageKey && event.key !== null) return;
    if (saving) { storageChanged = true; return; }
    refreshStorage('已同步此浏览器另一页面的账本。');
  });
  for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = Views.icon(element.dataset.icon);
  if (monthField.type !== 'month') {
    monthField.parentElement.classList.add('month-fallback');
    monthField.setAttribute('placeholder', 'YYYY-MM');
    monthField.setAttribute('maxlength', '7');
  }
  route(false);
})();
