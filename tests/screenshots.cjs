const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.YOUSHU_PLAYWRIGHT || 'playwright-core');

const root = join(__dirname, '..');
const url = pathToFileURL(join(root, 'app', 'index.html')).href;
const output = process.env.YOUSHU_SCREENSHOTS || join(root, 'screenshots');
const browserPath = process.env.YOUSHU_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

async function main() {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: browserPath });
  const errors = [], outbound = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, offline: true, timezoneId: 'Asia/Shanghai' });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('request', request => { if (/^(https?|wss?):/i.test(request.url())) outbound.push(request.url()); });
    page.on('websocket', socket => outbound.push(socket.url()));
    await page.clock.setFixedTime(new Date('2026-11-29T10:00:00+08:00'));
    const go = route => page.goto(url + '#' + route);
    async function click(name) {
      await page.getByRole('button', { name, exact: typeof name === 'string' }).click();
      await page.locator('#view[aria-busy]').waitFor({ state: 'detached' });
    }
    async function shot(name) {
      await page.locator('#notice.visible').waitFor({ state: 'detached', timeout: 8000 });
      await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
      await page.screenshot({ path: join(output, name), type: 'jpeg', quality: 91, animations: 'disabled' });
    }
    await go('reserves?month=2026-11');
    for (const [name, category, start, target, rate, due, policy] of [
      ['家庭保单续费', 'home', '2026-07', '6000', '500', '2027-06-15', 'stop'],
      ['冬日旅行', 'travel', '2026-08', '4500', '1200', '2026-12-18', 'stop'],
      ['家庭健康备用金', 'care', '2026-09', '3000', '500', '2027-02-28', 'continue']
    ]) {
      await click('新建储备信封');
      const form = page.locator('#reserve-form');
      for (const [key, value] of Object.entries({ name, start, target, rate, targetDate: due })) await form.locator(`[name=${key}]`).fill(value);
      await form.locator('[name=category]').selectOption(category);
      await form.locator('[name=policy]').selectOption(policy);
      await click('保存信封');
    }
    await go('journal?month=2026-11');
    await click(/编辑家庭药箱和牙线/);
    await click('继续编辑演示');
    await page.locator('[name=reserveId]').selectOption({ label: '家庭健康备用金' });
    await page.locator('[name=reserveAmount]').fill('150');
    await click('保存记录');
    await click('确认更改');
    await click('记一笔');
    await page.locator('#entry-form [name=amount]').fill('85');
    await page.locator('#entry-form [name=category]').selectOption('daily');
    await page.locator('#entry-form [name=memo]').fill('雨伞');
    await click('保存记录');
    await click(/编辑雨伞，/);
    await click('登记退款');
    await page.locator('#refund-form [name=amount]').fill('85');
    await page.locator('#refund-form [name=memo]').fill('雨伞退货');
    await click('保存退款');
    await go('overview');
    assert.match(await page.locator('.receipt').textContent(), /到账退款¥85.00/);
    await shot('01-overview.jpg');
    await go('reserves');
    assert.match(await page.locator('.reserve-grid').textContent(), /达标停存.*¥4,500.00.*¥1,350.00.*已净使用 ¥150.00/s);
    await shot('02-reserves.jpg');
    await go('budgets?scope=year');
    assert.match(await page.locator('.annual-guidance').textContent(), /¥23,061.68.*¥11,530.84/s);
    await shot('03-year-budget.jpg');
    await page.setViewportSize({ width: 360, height: 900 });
    await go('trends?scope=year');
    await page.locator('.year-compare-row').first().waitFor();
    await shot('04-year-trends-phone.jpg');
    for (const width of [360, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ['overview', 'journal', 'budgets', 'trends', 'budgets?scope=year', 'trends?scope=year', 'reserves', 'data', 'categories', 'recurring']) {
        await go(route);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${width}px · ${route}`);
      }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
    console.log('PASS: four real captures from one ledger, 50 viewport/route checks, no console errors or network requests.');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
