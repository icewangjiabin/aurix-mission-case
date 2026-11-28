import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fixture } from './fixture.js';

let env;
let browser;
before(async () => {
  env = await fixture();
  browser = await chromium.launch({
    executablePath: process.env.BROWSER_EXECUTABLE || undefined,
    channel: process.env.BROWSER_EXECUTABLE ? undefined : 'chrome',
    headless: true
  });
});
after(async () => {
  await browser?.close();
  await env?.close();
});

async function fillInquiry(page, { mobile = false } = {}) {
  await page.goto(env.origin + (mobile ? '/inquiry?project=gcs&service=prototype' : '/?utm_source=qa&utm_campaign=sample'));
  await page.getByRole('button', { name: '允許分析' }).click();
  if (!mobile) {
    const link = page.getByRole('link', { name: '申請專案評估｜無人機主機箱', exact: true });
    await link.click();
  }
  await page.locator('#inquiry-form').waitFor({ state: 'visible' });
  await page.waitForFunction(() => typeof window.gtag === 'function');
  assert.equal(await page.locator('[name=project]').inputValue(), mobile ? 'gcs' : 'uav');
  if (mobile) assert.equal(await page.getByLabel('樣箱開發').isChecked(), true);
  else await page.getByLabel('Pelican 箱體選型').check();
  await page.getByRole('button', { name: '下一步' }).click();
  if (mobile) assert.equal(await page.locator('[name=quantity]').inputValue(), 'sample');
  else await page.locator('[name=quantity]').selectOption('small');
  await page.getByRole('button', { name: '下一步' }).click();
  assert.equal(await page.locator('[aria-current=step]').innerText(), '2. 採購需求');
  await page.locator('[name=timeline]').selectOption('month');
  await page.getByLabel('一般需求說明（選填）').fill('Synthetic equipment summary');
  await page.getByRole('button', { name: '上一步' }).click();
  assert.equal(await page.getByLabel(mobile ? '樣箱開發' : 'Pelican 箱體選型').isChecked(), true);
  await page.getByRole('button', { name: '下一步' }).click();
  assert.equal(await page.getByLabel('一般需求說明（選填）').inputValue(), 'Synthetic equipment summary');
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('button', { name: '送出詢價' }).click();
  assert.equal(await page.locator('#inquiry-success').isVisible(), false);
  await page.getByLabel('公司／機構名稱').fill('Fixture Company');
  await page.getByLabel('聯絡人').fill('Synthetic Contact');
  await page.getByLabel('Email', { exact: true }).fill(mobile ? 'mobile@example.invalid' : 'desktop@example.invalid');
  await page.locator('[name=consent]').check();
}

for (const mobile of [false, true]) {
  test(`three-step inquiry on ${mobile ? 'mobile' : 'desktop'}`, async () => {
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1400, height: 1000 },
      isMobile: mobile, hasTouch: mobile });
    await context.route('https://www.googletagmanager.com/**', route => route.fulfill({ body: '' }));
    const page = await context.newPage();
    try {
      await fillInquiry(page, { mobile });
      let posts = 0;
      page.on('request', request => {
        if (request.url().endsWith('/api/inquiry') && request.method() === 'POST') posts++;
      });
      const submit = page.getByRole('button', { name: '送出詢價' });
      if (mobile) {
        env.provider.databaseDown = true;
        await submit.click();
        await page.getByText('系統暫時無法處理，請稍後重試。').waitFor();
        assert.equal(await page.locator('#inquiry-success').isVisible(), false);
        env.provider.databaseDown = false;
        assert.equal(await page.getByLabel('公司／機構名稱').inputValue(), 'Fixture Company');
      }
      await page.locator('#inquiry-form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
      await page.getByRole('heading', { name: '詢價已收到' }).waitFor();
      const inquiryNumber = await page.locator('#inquiry-number').innerText();
      assert.match(inquiryNumber, /^AX-\d{6}-\d{4}$/);
      assert.equal(posts, mobile ? 2 : 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
      const events = await page.evaluate(() => window.dataLayer.map(item => [...item]));
      assert.equal(events.filter(item => item[1] === 'generate_lead').length, 1);
      assert.equal(events.filter(item => item[1] === 'inquiry_step_complete').length, 3);
      assert.doesNotMatch(JSON.stringify(events), /Fixture Company|Synthetic Contact|example\.invalid|Synthetic equipment summary|AX-\d|utm_source|utm_campaign/);
      assert.ok(!page.url().includes(inquiryNumber));
      if (!mobile) {
        const row = (await env.pool.query('select utm_source, utm_campaign, landing_page from inquiries where inquiry_no=$1', [inquiryNumber])).rows[0];
        assert.deepEqual(row, { utm_source: 'qa', utm_campaign: 'sample', landing_page: '/' });
      }
    } finally {
      env.provider.databaseDown = false;
      await context.close();
    }
  });
}

test('staff UI login, case update, activity, CSV and logout', async () => {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  try {
    await page.goto(env.origin + '/admin/inquiries');
    await page.getByRole('heading', { name: '員工登入' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: '案件列表' }).isVisible(), false);
    await page.getByLabel('Email').fill('admin@example.invalid');
    await page.getByLabel('密碼', { exact: true }).fill('fixture-password');
    await page.getByRole('button', { name: '登入', exact: true }).click();
    await page.getByRole('heading', { name: '案件列表' }).waitFor();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '匯出 CSV' }).click();
    assert.equal((await download).suggestedFilename(), 'aurix-inquiries.csv');
    await page.getByRole('link', { name: /^AX-/ }).first().click();
    await page.locator('#case-editor [name=status]').selectOption('quoted');
    await page.getByLabel('報價金額（新台幣）').fill('15000');
    await page.getByRole('button', { name: '儲存案件' }).click();
    await page.getByText('案件已儲存。').waitFor();
    await page.getByLabel('聯繫內容').fill('Synthetic callback');
    await page.getByRole('button', { name: '新增聯繫紀錄' }).click();
    await page.getByText('Synthetic callback', { exact: true }).waitFor();
    await page.getByRole('button', { name: '登出' }).click();
    await page.getByRole('heading', { name: '員工登入' }).waitFor();
    assert.equal(await page.getByText('Synthetic callback', { exact: true }).isVisible(), false);
  } finally { await context.close(); }
});

test('public sitemap, canonical metadata and existing internal paths', async () => {
  const xml = await (await fetch(env.origin + '/sitemap.xml')).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]));
  const expected = ['/', '/about', '/pelican', '/custom-foam', '/rack-case', '/uav-case', '/gcs-case',
    '/mission-set', '/oem-program', '/non-red-supply-chain', '/articles', '/articles/uav-mission-case-design',
    '/articles/non-red-supply-chain-documents', '/inquiry', '/privacy'];
  assert.deepEqual(urls.map(url => url.pathname).sort(), expected.sort());
  const pages = new Map();
  for (const original of urls) {
    const response = await fetch(env.origin + original.pathname);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(`rel="canonical" href="https://aurix.com.tw${original.pathname === '/' ? '' : original.pathname}"`), original.pathname);
    pages.set(original.pathname, html);
    for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(match[1]);
  }
  const refs = new Set(['/assets/images/pelican-og.jpg', '/assets/images/pelican-foam-og.jpg']);
  for (const [page, html] of pages) {
    for (const [, link] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
      if (!link.startsWith('/') || link.startsWith('//')) continue;
      const target = new URL(link, env.origin);
      if (target.pathname.startsWith('/assets/')) refs.add(target.pathname);
      else {
        assert.ok(pages.has(target.pathname), page + ' → ' + link);
        if (target.hash) assert.ok(pages.get(target.pathname).includes(`id="${target.hash.slice(1)}"`), page + ' → ' + link);
      }
    }
  }
  for (const path of refs) assert.equal((await fetch(env.origin + path)).status, 200, path);
  assert.ok(!urls.some(url => url.pathname.startsWith('/admin')));
  assert.equal((await fetch(env.origin + '/missing-route')).status, 404);
  assert.match(await (await fetch(env.origin + '/robots.txt')).text(), /Disallow: \/admin\//);
});

test('Pelican first screen, menu and category prefills are preserved', async () => {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 },
      isMobile: mobile, hasTouch: mobile
    });
    try {
      await page.goto(env.origin);
      await page.getByRole('button', { name: '拒絕分析' }).click();
      assert.equal(await page.locator('#hero h1').textContent(), '為關鍵設備打造專業防護');
      assert.deepEqual(await page.locator('main > section').evaluateAll(sections => sections.map(section => section.id)),
        ['hero', 'pelican-series', 'uav-solutions', 'custom-foam', 'sourcing', 'oem', 'rack-extension',
          'case-examples', 'technical-knowledge', 'enterprise-inquiry']);
      assert.deepEqual(await page.locator('#primary-navigation a').allTextContents(),
        ['Pelican 防護箱', '無人機設備箱', '客製泡棉', '企業專案', '瑞克箱', '技術資源', '關於奧銳', '專案詢價']);
      const img = await page.locator('#hero img').evaluate(element => ({
        source: new URL(element.currentSrc).pathname, loaded: element.complete && element.naturalWidth > 0
      }));
      assert.deepEqual(img, { source: '/assets/images/mission-case-system' + (mobile ? '-mobile' : '') + '.webp', loaded: true });
      if (mobile) {
        const menu = page.getByRole('button', { name: '開啟選單' });
        await menu.click();
        assert.ok(await page.getByRole('link', { name: 'Pelican 防護箱', exact: true }).isVisible());
        await page.keyboard.press('Escape');
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
      }
      for (const [path, value, service] of [['/pelican', 'pelican', 'selection'], ['/custom-foam', 'cnc-foam', 'foam'], ['/rack-case', 'rack', null]]) {
        await page.goto(env.origin + path);
        await page.locator('main').getByRole('link', { name: '申請專案評估', exact: true }).click();
        assert.equal(await page.locator('[name=project]').inputValue(), value);
        if (service) assert.ok(await page.locator(`[name=services][value="${service}"]`).isChecked());
      }
    } finally { await page.close(); }
  }
});
