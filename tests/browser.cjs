const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.YOUSHU_PLAYWRIGHT || 'playwright-core');

const base = pathToFileURL(join(__dirname, '..', 'app', 'index.html')).href;
const systemEdge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.YOUSHU_BROWSER || (existsSync(systemEdge) ? systemEdge : undefined);
const now = new Date('2026-11-29T08:30:00+08:00');
const key = 'every-penny-counts-v1';
const v1 = {
  version: 1, mode: 'personal',
  entries: [{ id: 'old', date: '2026-11-23', type: 'expense', category: 'food', cents: 23500, memo: '旧记账' }],
  budgets: { '2026-11': { food: 20000, home: 100000 }, '2026-10': { food: 18000 } }
};

async function click(page, name) {
  await page.getByRole('button', { name, exact: typeof name === 'string' }).click();
  await page.locator('#view[aria-busy]').waitFor({ state: 'detached' });
}

async function go(page, route) {
  await page.goto(`${base}#${route}`);
  await page.waitForURL(url => url.hash === `#${route}`);
}

async function assertText(page, selector, pattern) {
  assert.match(await page.locator(selector).textContent(), pattern);
}

async function backup(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), click(page, '导出 JSON')]);
  return readFile(await download.path());
}

async function chooseFile(page, bytes) {
  await page.locator('#import-file').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: bytes });
}

async function runP0(page) {
  await go(page, 'overview');
  await assertText(page, '#page-kicker', /演示数据/);
  await assertText(page, '.balance-card', /当月收支结余.*银行余额/s);
  await go(page, 'budgets?scope=year&month=2026-11');
  await assertText(page, '.annual-guidance', /剩余 2 个月（含当月）可用 ¥23,061.68，参考月均 ¥11,530.84/);
  await go(page, 'overview');
  await page.getByRole('link', { name: /个信封已超支/ }).click();
  await page.locator('.envelope.over[data-key=leisure]').waitFor();
  assert.equal(await page.locator('.envelope').count(), 1);
  await click(page, '记一笔');
  await assertText(page, '#dialog-title', /当前是演示账本/);
  await click(page, '创建个人账本');
  await assertText(page, '#dialog-title', /创建空白账本/);
  await click(page, '取消');
  await assertText(page, '#page-kicker', /演示数据/);
  await click(page, '记一笔');
  await click(page, '继续编辑演示');
  await page.getByLabel('金额（元）').fill('0.01');
  await click(page, '保存记录');
  await page.reload();
  await click(page, '记一笔');
  await assertText(page, '#dialog-title', /^记一笔$/);
  await page.keyboard.press('Escape');
  await go(page, 'data');
  await chooseFile(page, Buffer.from(JSON.stringify(v1)));
  await click(page, '取消');
  await assertText(page, '#page-kicker', /演示数据/);
  await chooseFile(page, Buffer.from(JSON.stringify(v1)));
  await click(page, '确认导入');
  await page.waitForURL(/#overview$/);
  await assertText(page, '.balance-amount', /−¥235.00/);
  await assertText(page, '.receipt-total', /¥965.00/);
  await go(page, 'budgets');
  await page.getByRole('link', { name: '管理分类' }).click();
  await click(page, '新增支出分类');
  await page.locator('[name=name]').fill('宠物医疗');
  await page.locator('[name=icon]').selectOption('paw');
  await page.locator('[name=color]').selectOption('rose');
  await click(page, '保存分类');
  await click(page, '新增收入分类');
  await page.locator('[name=name]').fill('兼职稿费');
  await click(page, '保存分类');
  await click(page, '记一笔');
  await page.getByLabel('金额（元）').fill('12.34');
  await page.getByLabel('分类', { exact: true }).selectOption({ label: '宠物医疗' });
  await page.locator('[name=memo]').fill('小猫检查 <b>');
  await click(page, '保存记录');
  await click(page, '记一笔');
  await page.locator('dialog label').filter({ hasText: /^收入$/ }).click();
  await page.getByLabel('金额（元）').fill('5.01');
  await page.getByLabel('分类', { exact: true }).selectOption({ label: '兼职稿费' });
  await click(page, '保存记录');
  await go(page, 'overview');
  await assertText(page, '.balance-amount', /−¥242.33/);
  await page.getByRole('link', { name: /类支出未设预算/ }).click();
  await page.getByRole('button', { name: '编辑宠物医疗预算', exact: true }).waitFor();
  assert.equal(await page.locator('.envelope').count(), 1);
  await click(page, '编辑宠物医疗预算');
  await page.locator('[name=amount]').fill('10');
  await click(page, '保存预算');
  await go(page, 'budgets?show=over');
  await page.getByRole('button', { name: '编辑宠物医疗预算' }).waitFor();
  assert.equal(await page.locator('.envelope.over').count(), 2);
  await click(page, '编辑宠物医疗预算');
  await page.locator('[name=amount]').fill('0');
  await click(page, '保存预算');
  await click(page, '取消');
  assert.equal(await page.locator('.envelope.over').count(), 2);
  await go(page, 'categories');
  await click(page, '宠物医疗');
  await page.locator('[name=name]').fill('猫猫医疗');
  await click(page, '保存分类');
  await click(page, '猫猫医疗');
  await click(page, '停用分类');
  await click(page, '确认停用');
  await click(page, '记一笔');
  assert.equal(await page.locator('#entry-form select option').filter({ hasText: '猫猫医疗' }).count(), 0);
  await page.keyboard.press('Escape');
  await go(page, 'journal');
  await page.locator('#filters [name=category]').selectOption({ label: '猫猫医疗（已停用）' });
  await assertText(page, '.entry-copy', /小猫检查 <b>.*猫猫医疗 · 已停用/s);
  assert.equal(await page.locator('.entry-copy b').count(), 0);
  await page.locator('#filters [name=from]').fill('2026-11-29');
  await page.locator('#filters [name=to]').fill('2026-11-28');
  await assertText(page, '#journal-results', /结束日期/);
  await click(page, '清除筛选');
  await click(page, /编辑小猫检查/);
  await page.getByLabel('金额（元）').fill('12.35');
  await click(page, '保存记录');
  await go(page, 'data');
  const saved = await backup(page);
  const parsed = JSON.parse(saved);
  assert.equal(parsed.version, 4);
  assert.ok(parsed.entries.some(entry => entry.cents === 1235));
  await chooseFile(page, Buffer.from('{"version":2}'));
  await page.locator('#notice').filter({ hasText: /备份格式/ }).waitFor();
  assert.deepEqual(JSON.parse(await backup(page)), parsed);
  await click(page, '清空记录与预算');
  await click(page, '确认清空');
  await page.waitForURL(/#overview$/);
  await assertText(page, '.balance-amount', /^¥0.00$/);
  await go(page, 'data');
  await chooseFile(page, saved);
  await click(page, '确认导入');
  await page.waitForURL(/#overview$/);
  await page.reload();
  await assertText(page, '.balance-amount', /−¥242.34/);
  await go(page, 'journal');
  await click(page, /编辑小猫检查/);
  await click(page, '删除记录');
  await click(page, '确认删除');
  assert.equal(await page.getByText('小猫检查 <b>', { exact: true }).count(), 0);
}

async function runP1(page) {
  await go(page, 'trends');
  await page.getByRole('link', { name: '年度', exact: true }).click();
  await page.locator('.year-compare-row').first().waitFor();
  assert.equal(await page.locator('.year-compare-row').count(), 12);
  await assertText(page, '.annual-ranking', /餐饮买菜.*100\.0%/s);
  await assertText(page, '#view > .annual-totals', /全年收支结余.*−¥229.99/s);
  await page.getByRole('link', { name: /查看 2026 年 11 月收支/ }).click();
  await page.waitForURL(/#journal\?month=2026-11$/);
  await assertText(page, '#month-text', /2026 年 11 月/);
  await assertText(page, '.result-summary', /2 笔记录/);
  await page.locator('.skip').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'content');
  assert.match(page.url(), /#journal\?month=2026-11$/);
  await go(page, 'budgets?scope=year');
  await assertText(page, '.annual-totals', /¥1,390.00/);
  await click(page, '下一年');
  assert.equal(await page.locator('#year-field').inputValue(), '2027');
  await assertText(page, '.annual-totals', /^全年预算¥0.00/);
  await click(page, '从上一年生成草案');
  await click(page, '预览草案');
  await assertText(page, '#dialog-title', /2027/);
  await click(page, '取消');
  await assertText(page, '.annual-totals', /^全年预算¥0.00/);
  await click(page, '从上一年生成草案');
  await click(page, '预览草案');
  await click(page, '确认写入');
  await assertText(page, '.annual-totals', /^全年预算¥235.00/);
  await click(page, /^11 月/);
  await click(page, '编辑餐饮买菜预算');
  await page.locator('#budget-form [name=amount]').fill('345.67');
  await click(page, '保存预算');
  await assertText(page, '.annual-totals', /^全年预算¥345.67/);
  await click(page, /^2 月/);
  await click(page, '编辑住房账单预算');
  await page.locator('#budget-form [name=amount]').fill('850');
  await click(page, '保存预算');
  await assertText(page, '.annual-totals', /^全年预算¥1,195.67/);
  await page.getByRole('link', { name: '打开月度预算' }).click();
  await page.waitForURL(/#budgets\?month=2027-02$/);
  await assertText(page, '.envelope[data-key=home]', /¥850.00/);
  await click(page, '编辑住房账单预算');
  await page.locator('#budget-form [name=amount]').fill('0');
  await click(page, '保存预算');
  await click(page, '确认取消额度');
  await page.getByRole('link', { name: '年度', exact: true }).click();
  await assertText(page, '.annual-totals', /^全年预算¥345.67/);
  await click(page, '从上一年生成草案');
  await page.locator('[name=basis]').selectOption('budget');
  await click(page, '预览草案');
  await page.locator('[name=apply]').selectOption('replace');
  await click(page, '确认写入');
  await assertText(page, '.annual-totals', /^全年预算¥1,390.00/);
  await click(page, '上一年');
  await assertText(page, '.annual-totals', /^全年预算¥1,390.00/);
  await page.locator('#year-field').fill('2025');
  await page.locator('#year-field').press('Tab');
  await assertText(page, '.annual-totals', /^全年预算¥0.00/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.getByRole('navigation', { name: '账本导航' }).getByRole('link', { name: '趋势' }).click();
  await page.getByRole('link', { name: '年度', exact: true }).click();
  await assertText(page, '.annual-ranking', /还没有分类净支出/);
}

async function runP2(page) {
  await go(page, 'journal?month=2026-11');
  await page.getByRole('link', { name: '周期收支', exact: true }).click();
  await click(page, '新增周期项目');
  await page.locator('#cycle-form [name=category]').selectOption('home');
  await page.locator('#cycle-form [name=start]').fill('2026-11-28');
  await page.locator('#cycle-form [name=amount]').fill('420.10');
  await page.locator('#cycle-form [name=memo]').fill('周期房租');
  await click(page, '保存规则');
  await assertText(page, '.cycle-section h2', /1 笔/);
  await go(page, 'overview?month=2026-11');
  await assertText(page, '.balance-amount', /−¥229.99/);
  await page.getByRole('link', { name: '查看到期项目' }).click();
  await click(page, '确认入账');
  await click(page, '取消');
  await assertText(page, '.cycle-section h2', /1 笔/);
  await click(page, '确认入账');
  await click(page, '确认记入');
  await page.reload();
  await assertText(page, '.cycle-section', /没有待确认/);
  await click(page, /周期房租/);
  await page.locator('#cycle-form [name=amount]').fill('450.20');
  await click(page, '保存规则');
  await assertText(page, '.cycle-section', /没有待确认/);
  await go(page, 'budgets?scope=year&month=2026-12');
  await assertText(page, '.year-envelope-panel .budget-note', /¥450.20.*供规划参考/);
  await assertText(page, '.annual-totals', /年内净支出¥655.10/);
  await go(page, 'journal?month=2026-11');
  await click(page, /编辑周期房租/);
  await click(page, '删除记录');
  await click(page, '确认删除');
  await go(page, 'recurring');
  await assertText(page, '.cycle-section', /没有待确认/);
  await click(page, '新增周期项目');
  await page.locator('#cycle-form [name=type]').selectOption('income');
  await page.locator('#cycle-form [name=category]').selectOption('salary');
  await page.locator('#cycle-form [name=frequency]').selectOption('yearly');
  await page.locator('#cycle-form [name=start]').fill('2026-11-29');
  await page.locator('#cycle-form [name=amount]').fill('100');
  await page.locator('#cycle-form [name=memo]').fill('年终奖金');
  await click(page, '保存规则');
  await click(page, '跳过本期');
  await click(page, '确认跳过');
  await assertText(page, '.cycle-section', /没有待确认/);
  await click(page, /周期房租/);
  await click(page, '停用规则');
  await click(page, '确认停用');
  await assertText(page, '.cycle-grid', /已停用/);
  await go(page, 'data');
  const saved = await backup(page);
  const parsed = JSON.parse(saved);
  assert.equal(Object.values(parsed.recurring.marks).sort().join(','), 'posted,skipped');
  await chooseFile(page, saved);
  await click(page, '确认导入');
  await page.waitForURL(/#overview$/);
  await go(page, 'recurring');
  await assertText(page, '.cycle-section', /没有待确认/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
}

async function runRefunds(page) {
  await go(page, 'journal?month=2026-11');
  await click(page, '记一笔');
  await page.getByLabel('金额（元）').fill('300');
  await page.getByLabel('分类', { exact: true }).selectOption('daily');
  await page.locator('#entry-form [name=memo]').fill('衣服');
  await click(page, '保存记录');
  await click(page, /编辑衣服/);
  await click(page, '登记退款');
  await page.getByLabel('退款金额（元）').fill('200');
  await page.locator('#refund-form [name=memo]').fill('衣服退款一');
  await click(page, '保存退款');
  await go(page, 'budgets?month=2026-11');
  await assertText(page, '.envelope[data-key=daily]', /净支出 ¥100.00/);
  await go(page, 'journal?month=2026-11');
  await click(page, /编辑衣服，/);
  await assertText(page, '.refund-summary', /累计已退 ¥200.00/);
  assert.equal(await page.locator('#entry-form input[value=income]').isDisabled(), true);
  assert.equal(await page.locator('#entry-form select[name=category] option:not(:disabled)').count(), 1);
  await click(page, '删除记录');
  await assertText(page, '.form-error', /仍有关联退款/);
  await click(page, '登记退款');
  await page.getByLabel('退款金额（元）').fill('100.01');
  await click(page, '保存退款');
  await assertText(page, '.form-error', /累计退款不能超过/);
  await page.getByLabel('退款金额（元）').fill('100');
  await page.locator('#refund-form [name=date]').fill('2027-01-10');
  await click(page, '保存退款');
  await assertText(page, '.result-summary', /收入 ¥0.00净支出 −¥100.00/);
  await page.locator('#filters [name=type]').selectOption('refund');
  await click(page, /编辑退款/);
  await page.getByLabel('退款金额（元）').fill('75.25');
  await click(page, '保存退款');
  await assertText(page, '.result-summary', /−¥75.25/);
  await go(page, 'data');
  const saved = await backup(page);
  const refund = JSON.parse(saved).entries.find(item => item.date === '2027-01-10');
  assert.equal(refund.cents, 7525);
  assert.equal(refund.type, 'refund');
  await chooseFile(page, saved);
  await click(page, '确认导入');
  await page.waitForURL(/#overview$/);
  await assertText(page, '.balance-amount', /^¥75.25$/);
  await go(page, 'journal?month=2027-01');
  await click(page, /编辑退款/);
  await assertText(page, '.refund-summary', /原支出.*衣服.*¥300.00/s);
  await click(page, '删除退款');
  await click(page, '确认删除');
  await assertText(page, '.result-summary', /0 笔记录/);
}

async function runReserves(page) {
  await go(page, 'budgets?month=2027-01');
  await page.getByRole('link', { name: '储备信封', exact: true }).click();
  await click(page, '新建储备信封');
  await page.locator('#reserve-form [name=name]').fill('保险储备');
  await page.locator('#reserve-form [name=category]').selectOption('home');
  await page.locator('#reserve-form [name=target]').fill('6000');
  await page.locator('#reserve-form [name=targetDate]').fill('2027-12-31');
  await page.locator('#reserve-form [name=rate]').fill('500');
  await click(page, '保存信封');
  await assertText(page, '.reserve-card .envelope-value', /¥500.00/);
  await click(page, '下个月');
  await assertText(page, '.reserve-card .envelope-value', /¥1,000.00/);
  await page.locator('#month-field').fill('2027-06');
  await assertText(page, '.reserve-card .envelope-value', /¥3,000.00/);
  await assertText(page, '.reserve-estimate', /预计达成/);
  await go(page, 'journal?month=2027-06');
  await click(page, '记一笔');
  await page.locator('#entry-form [name=category]').selectOption('home');
  await page.locator('#entry-form [name=reserveId]').selectOption({ label: '保险储备' });
  await page.getByLabel('金额（元）', { exact: true }).fill('3500');
  await page.locator('#entry-form [name=reserveAmount]').fill('3000.01');
  await page.locator('#entry-form [name=memo]').fill('保险缴费');
  await click(page, '保存记录');
  await assertText(page, '.form-error', /储备不足/);
  await page.locator('#entry-form [name=reserveAmount]').fill('2500');
  await click(page, '保存记录');
  await assertText(page, '.entry-copy', /储备 ¥2,500.00/);
  await assertText(page, '.result-summary', /净支出 ¥3,500.00/);
  await go(page, 'reserves?month=2027-06');
  await assertText(page, '.reserve-card .envelope-value', /¥500.00/);
  await go(page, 'journal?month=2027-06');
  await click(page, /编辑保险缴费/);
  await page.locator('#entry-form [name=reserveId]').selectOption('');
  await click(page, '保存记录');
  await assertText(page, '#dialog-title', /更改储备使用/);
  await click(page, '取消');
  await assertText(page, '.entry-copy', /储备 ¥2,500.00/);
  await click(page, /编辑保险缴费/);
  await click(page, '登记退款');
  await page.locator('#refund-form [name=amount]').fill('400');
  await click(page, '保存退款');
  await go(page, 'reserves?month=2027-06');
  await assertText(page, '.reserve-card .envelope-value', /¥900.00/);
  await go(page, 'data');
  const saved = await backup(page);
  assert.equal(Object.values(JSON.parse(saved).reserves)[0].targetCents, 600000);
  const invalid = JSON.parse(saved);
  invalid.entries.find(item => item.reserveId).reserveCents = 99999999;
  await chooseFile(page, Buffer.from(JSON.stringify(invalid)));
  await page.locator('#notice').filter({ hasText: /储备使用金额须在原支出范围内/ }).waitFor();
  assert.deepEqual(JSON.parse(await backup(page)), JSON.parse(saved));
  await chooseFile(page, saved);
  await click(page, '确认导入');
  await page.waitForURL(/#overview$/);
  await go(page, 'reserves?month=2027-06');
  await assertText(page, '.reserve-card .envelope-value', /¥900.00/);
  await click(page, '调整保险储备储备信封');
  await click(page, '暂停预留');
  await click(page, '确认暂停');
  await assertText(page, '.form-error', /储备不足/);
  await click(page, '取消');
  await go(page, 'budgets?scope=year&month=2027-06');
  await assertText(page, '.annual-totals', /年内净支出¥3,100.00/);
}

async function runSmallScreen(page) {
  await page.setViewportSize({ width: 360, height: 820 });
  await go(page, 'data');
  const model = JSON.parse(await backup(page));
  model.categories.home.name = 'LongUnbrokenCategoryName';
  model.entries.push({ id: 'sample-big', type: 'expense', category: 'home', memo: '视觉回归', date: '2027-06-01', cents: 99999999999 });
  await chooseFile(page, Buffer.from(JSON.stringify(model)));
  await click(page, '确认导入');
  await page.waitForURL(/#overview$/);
  await go(page, 'trends?scope=year&month=2027-06');
  await page.locator('.year-compare-row').first().waitFor();
  await assertText(page, '#view > .annual-totals', /¥1,000,003,099.99/);
  assert.ok(await page.evaluate(() => {
    const total = document.querySelector('#view > .annual-totals');
    return document.documentElement.scrollWidth === innerWidth
      && total.lastElementChild.offsetWidth === total.clientWidth
      && [...document.querySelectorAll('.year-compare-row, #year-picker button')].every(button => button.offsetHeight >= 44)
      && [...document.querySelectorAll('.annual-totals dd, .annual-ranking li strong')].every(cell => cell.scrollWidth <= cell.clientWidth);
  }));
  await go(page, 'budgets?scope=year&month=2027-06');
  await assertText(page, '.annual-guidance', /已超出全年预算/);
  assert.doesNotMatch(await page.locator('.annual-guidance').textContent(), /参考月均/);
  await go(page, 'reserves?month=2027-06');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
}

async function runReserveControls(page) {
  await go(page, 'reserves?month=2027-01');
  await click(page, '调整保险储备储备信封');
  assert.equal(await page.getByRole('button', { name: '删除信封' }).count(), 0);
  await click(page, '取消');
  await click(page, '新建储备信封');
  const form = page.locator('#reserve-form');
  await form.locator('[name=name]').fill('跨年小额测试');
  await form.locator('[name=target]').fill('11.01');
  await form.locator('[name=rate]').fill('6');
  assert.equal(await form.locator('[name=policy]').inputValue(), 'stop');
  await click(page, '保存信封');
  await go(page, 'reserves?month=2028-02');
  const card = page.getByRole('button', { name: /调整跨年小额测试/ });
  assert.match(await card.textContent(), /达标停存.*¥11.01/s);
  await card.click();
  await form.locator('[name=policy]').selectOption('continue');
  await click(page, '保存信封');
  assert.match(await card.textContent(), /¥84.00/);
  await card.click();
  await click(page, '暂停预留');
  await click(page, '确认暂停');
  assert.match(await card.textContent(), /已暂停.*¥0.00/s);
  await card.click();
  await form.locator('[name=rate]').fill('0.01');
  await click(page, '保存信封');
  assert.match(await card.textContent(), /¥0.14/);
  await card.click();
  await click(page, '结束计划');
  await click(page, '确认结束');
  assert.match(await card.textContent(), /已结束/);
  await card.click();
  await click(page, '删除信封');
  await click(page, '取消');
  await page.reload();
  await card.click();
  await click(page, '删除信封');
  await click(page, '确认删除');
  await page.reload();
  assert.equal(await card.count(), 0);
  assert.equal(await page.locator('.reserve-card').count(), 1);
}

async function runStorageAudit(browser, fallback) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, offline: true, acceptDownloads: true });
  const errors = [], outbound = [];
  ctx.on('page', tab => {
    tab.on('pageerror', error => errors.push(error.message));
    tab.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    tab.on('websocket', socket => outbound.push(socket.url()));
  });
  ctx.on('request', request => { if (/^https?:/i.test(request.url())) outbound.push(request.url()); });
  try {
    if (fallback) await ctx.addInitScript(() => {
      Object.defineProperty(navigator, 'locks', { value: undefined });
      // Delayed cross-tab notifications must never allow a stale write.
      window.addEventListener('storage', event => event.stopImmediatePropagation(), true);
    });
    const first = await ctx.newPage();
    await go(first, 'data');
    await chooseFile(first, Buffer.from(JSON.stringify(v1)));
    await click(first, '确认导入');
    await first.waitForURL(/#overview$/);
    const second = await ctx.newPage();
    await go(second, 'overview');
    const pages = [first, second];
    for (const [index, page] of pages.entries()) {
      await click(page, '记一笔');
      await page.getByLabel('金额（元）').fill('1.01');
      await page.locator('#entry-form [name=memo]').fill('并发样本' + index);
    }
    if (!fallback) await first.evaluate(async storageKey => {
      let acquired;
      const ready = new Promise(resolve => { acquired = resolve; });
      navigator.locks.request(storageKey, () => new Promise(resolve => { window.releaseWriter = resolve; acquired(); }));
      await ready;
    }, key);
    await Promise.all(pages.map(page => page.getByRole('button', { name: '保存记录' }).click()));
    if (!fallback) await first.evaluate(() => window.releaseWriter());
    for (const page of pages) await page.locator('#view[aria-busy]').waitFor({ state: 'detached' });
    const saved = await first.evaluate(k => localStorage.getItem(k), key);
    assert.equal(JSON.parse(saved).entries.length, 2);
    const losing = (await first.locator('dialog').isVisible()) ? first : second;
    await assertText(losing, '.form-error', /另一页面.*未写入/);
    assert.match(await losing.locator('[name=memo]').inputValue(), /并发样本/);
    await click(losing, '取消');
    await go(losing, 'data');
    await losing.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await chooseFile(losing, Buffer.from(JSON.stringify(v1)));
    await click(losing, '确认导入');
    await assertText(losing, '.form-error', /保存失败/);
    assert.equal(await losing.evaluate(k => localStorage.getItem(k), key), saved);
    await click(losing, '取消');
    await losing.reload();
    assert.deepEqual(JSON.parse(await backup(losing)), JSON.parse(saved));
    const damaged = '{"version":4,"entries":[';
    await losing.evaluate(([k, bytes]) => localStorage.setItem(k, bytes), [key, damaged]);
    await losing.reload();
    const [download] = await Promise.all([losing.waitForEvent('download'), click(losing, '下载原始数据')]);
    assert.equal(await readFile(await download.path(), 'utf8'), damaged);
    await chooseFile(losing, Buffer.from('{"version":4}'));
    await losing.locator('#notice').filter({ hasText: /备份格式/ }).waitFor();
    assert.equal(await losing.evaluate(k => localStorage.getItem(k), key), damaged);
    await chooseFile(losing, Buffer.from(saved));
    await click(losing, '确认导入');
    await losing.reload();
    assert.equal(await losing.evaluate(k => localStorage.getItem(k), key), saved);
    if (!fallback) {
      await go(losing, 'data');
      await click(losing, '清空记录与预算');
      await losing.evaluate(async storageKey => {
        await new Promise(ready => {
          navigator.locks.request(storageKey, () => new Promise(release => { window.releaseWriter = release; ready(); }));
        });
      }, key);
      await losing.getByRole('button', { name: '确认清空' }).click();
      await losing.keyboard.press('Escape');
      await losing.locator('dialog').waitFor({ state: 'hidden' });
      await losing.evaluate(() => window.releaseWriter());
      await losing.locator('#view[aria-busy]').waitFor({ state: 'detached' });
      assert.equal(await losing.evaluate(k => localStorage.getItem(k), key), saved);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
  } finally { await ctx.close(); }
}

async function runBudgetNavigation(page) {
  await go(page, 'data');
  await chooseFile(page, Buffer.from(JSON.stringify(v1)));
  await click(page, '确认导入');
  await go(page, 'budgets?month=2026-11');
  await click(page, '沿用上月预算');
  await click(page, '取消');
  await assertText(page, '.budget-summary', /¥1,200.00/);
  await click(page, '沿用上月预算');
  await click(page, '确认沿用');
  await assertText(page, '.budget-summary', /¥180.00/);
  await go(page, 'journal');
  await click(page, '上个月');
  await page.reload();
  await assertText(page, '#month-text', /2026 年 10 月/);
  await click(page, '下个月');
  await assertText(page, '.result-summary', /1 笔记录/);
  await go(page, 'categories');
  await click(page, '餐饮买菜');
  await click(page, '停用分类');
  await click(page, '确认停用');
  await click(page, /餐饮买菜.*已停用/);
  await click(page, '恢复使用');
  await go(page, 'trends?month=2026-11');
  await assertText(page, '.chart-comparison', /¥235.00/);
}

async function main() {
  const browser = await chromium.launch({ executablePath, headless: true });
  const pageErrors = [];
  const outbound = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true, acceptDownloads: true, timezoneId: 'Asia/Shanghai' });
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
    page.on('request', request => { if (/^(https?|wss?):/i.test(request.url())) outbound.push(request.url()); });
    page.on('websocket', socket => outbound.push(socket.url()));
    await page.clock.setFixedTime(now);
    await runP0(page);
    console.log('PASS P0: offline mobile, demo consent, v1 migration, CRUD, categories, budget alerts, filters and JSON restore.');
    await runP1(page);
    console.log('PASS P1: annual comparison, empty year, month drill-down, drafts, direct year selection and monthly consistency.');
    await runP2(page);
    console.log('PASS P2: confirmed posting, skipped periods, editing, no duplicate after deletion, planning and backup.');
    await runRefunds(page);
    console.log('PASS refunds: linked original, partial amounts, duplicate ceiling, year boundary, edit/delete and JSON restore.');
    await runReserves(page);
    console.log('PASS reserves: rollover, shortage, partial allocation, re-link confirmation, refund replenishment and JSON restore.');
    await runSmallScreen(page);
    console.log('PASS 360 px: annual totals, long categories, large amounts, 44 px touch controls and overspend messaging.');
    await runReserveControls(page);
    console.log('PASS reserve controls: stop at target, continue, pause, resume, end, protected and confirmed deletion, reload.');
    await runBudgetNavigation(page);
    console.log('PASS navigation: cancel/confirm copy budgets, month reload, restore category and monthly trend.');
    for (const fallback of [false, true]) await runStorageAudit(browser, fallback);
    console.log('PASS desktop storage: concurrent tabs (Web Locks and IndexedDB fallback), quota rollback, raw recovery and restore.');
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(outbound, []);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
