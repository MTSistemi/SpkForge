// Screenshots of the manuals, in Italian and English, from the demo instance.
//
//   npm run build -w @spkforge/web && node tools/manual/shots.ts
//
// writes packages/web/public/guide/<key>.<lang>.jpg and the sizes the page needs
// in packages/web/src/guide/shots.json. Needs Google Chrome, or another
// Chromium given as CHROME=<path of the executable>.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type FrameLocator, type Locator, type Page } from 'playwright-core';
import { DEMO_TOKEN, DEMO_URL, startDemo } from './demo.ts';

const OUT = new URL('../../packages/web/public/guide/', import.meta.url);
const SIZES = new URL('../../packages/web/src/guide/shots.json', import.meta.url);
const PAD = 14;
const sizes: Record<string, [number, number]> = {};

/** Photograph the area around `area`; each of `clicks` gets a ring and its number. */
async function shot(page: Page, name: string, area: Locator | Locator[], clicks: Locator[] = []): Promise<void> {
  const boxes = await Promise.all([area].flat().map((l) => l.boundingBox()));
  const marks = await Promise.all(clicks.map((l) => l.boundingBox()));
  if ([...boxes, ...marks].some((b) => !b)) throw new Error(`${name}: something to show is not on the page`);
  await page.evaluate((rects) => {
    for (const [i, r] of rects.entries()) {
      const ring = document.createElement('div');
      ring.className = 'manual-mark';
      ring.style.cssText = `position:absolute;z-index:9999;pointer-events:none;box-sizing:border-box;left:${r.x + scrollX - 5}px;top:${r.y + scrollY - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;border:3px solid #d6204e;border-radius:9px`;
      const dot = document.createElement('div');
      dot.textContent = String(i + 1);
      dot.style.cssText = `position:absolute;left:-14px;${r.y < 24 ? 'bottom' : 'top'}:-14px;width:25px;height:25px;border-radius:50%;background:#d6204e;color:#fff;font:700 14px/25px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff`;
      ring.append(dot);
      document.body.append(ring);
    }
  }, marks.map((b) => b!));
  const all = boxes.map((b) => b!);
  const x = Math.max(0, Math.min(...all.map((b) => b.x)) - PAD);
  const y = Math.max(0, Math.min(...all.map((b) => b.y)) - PAD);
  const width = Math.round(Math.min(page.viewportSize()!.width, Math.max(...all.map((b) => b.x + b.width)) + PAD) - x);
  const height = Math.round(Math.max(...all.map((b) => b.y + b.height)) + PAD - y);
  await page.screenshot({ path: fileURLToPath(new URL(`${name}.jpg`, OUT)), type: 'jpeg', quality: 82, clip: { x, y, width, height } });
  await page.evaluate(() => { for (const m of document.querySelectorAll('.manual-mark')) m.remove(); });
  sizes[name] = [width, height];
}

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
async function photograph(lang: 'it' | 'en'): Promise<void> {
  const demo = await startDemo({ lang });
  const it = lang === 'it';
  const context = await browser.newContext({
    viewport: { width: 1180, height: 4000 }, deviceScaleFactor: 1.5, locale: it ? 'it-IT' : 'en-GB', timezoneId: 'Europe/Rome', reducedMotion: 'reduce', colorScheme: 'light', bypassCSP: true,
  });
  context.setDefaultTimeout(10_000);
  // The icons carry the public address of the demo: hand them over from the demo itself.
  await context.route(`${DEMO_URL}**`, async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(DEMO_URL, `${demo.site}/`) }) }));
  const page = await context.newPage();
  // Messages that come and go would cover something at random.
  await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.head.append(Object.assign(document.createElement('style'), { textContent: '.toasts{display:none}' })); }));
  page.on('pageerror', (e) => { throw e; });
  const button = (root: Page | Locator | FrameLocator, name: string | RegExp) => root.getByRole('button', { name, exact: typeof name === 'string' });

  // The public site.
  await page.goto(`${demo.site}/`);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.locator('.pkg-link').first().waitFor();
  await shot(page, `home.${lang}`, [page.locator('.site-header'), page.locator('.hero')], [button(page.locator('.plate'), it ? 'Copia' : 'Copy')]);
  await shot(page, `language.${lang}`, [page.locator('.header-bar'), page.locator('.hero .kicker')], [page.locator('.header-tools .seg').first(), page.locator('.header-tools .seg-icons')]);
  const fit = page.locator('#fit');
  await fit.getByRole('combobox').first().fill('DS920');
  const model = page.getByRole('option', { name: /DS920\+/ }).first();
  await shot(page, `fit-search.${lang}`, fit.locator('.wrap').first(), [fit.locator('.picker-field'), model]);
  await model.click();
  await fit.getByRole('link', { name: it ? 'Scarica' : 'Download' }).first().waitFor();
  await shot(page, `fit.${lang}`, fit.locator('.wrap').first(), [fit.getByRole('link', { name: it ? 'Scarica' : 'Download' }).first()]);

  await page.goto(`${demo.site}/p/zt-syno-net`);
  const versions = page.locator('.pkgpage-versions');
  await versions.waitFor();
  await shot(page, `package.${lang}`, [page.locator('.pkgpage-head'), page.locator('.callout')]);
  await shot(page, `versions.${lang}`, [versions.locator('.section-head'), versions.locator('tbody').first()], [versions.locator('.vget a').first()]);
  await shot(page, `verify.${lang}`, page.locator('.verify-panel'), [page.locator('.verify-panel select')]);

  // The panel.
  await page.goto(`${demo.site}/admin`);
  await page.locator('.signin-card input').fill(DEMO_TOKEN);
  const signIn = button(page, it ? 'Accedi' : 'Sign in');
  await shot(page, `admin-login.${lang}`, page.locator('.signin-card'), [page.locator('.signin-card input'), signIn]);
  await signIn.click();
  await page.locator('.releases .btn-primary').waitFor();
  await page.locator('.atable').waitFor();
  await shot(page, `admin-home.${lang}`, [page.locator('.admin-bar-inner'), page.locator('.kpis')]);

  const imports = page.locator('#adm-import');
  const run = imports.locator('.btn-primary').first();
  await shot(page, `admin-import.${lang}`, imports, [imports.locator('.seg-channel'), run]);
  await run.click();
  await imports.locator('.uploads li').nth(4).waitFor();
  await page.waitForTimeout(300);
  await shot(page, `admin-imported.${lang}`, imports);

  const upload = page.locator('#adm-upload');
  await shot(page, `admin-upload.${lang}`, upload, [upload.locator('.linklike')]);
  await upload.locator('input[type=file]').setInputFiles(demo.uploads);
  await upload.locator('.upload[data-state=published]').waitFor();
  await upload.locator('.upload[data-state=rejected]').waitFor();
  await page.waitForTimeout(300);
  await shot(page, `admin-uploaded.${lang}`, upload);

  const files = page.locator('#adm-files');
  const row = files.locator('tbody tr').filter({ hasText: 'zt-syno-net_x86_64_1.16.2-19.spk' });
  await shot(page, `admin-files.${lang}`, [files.locator('.panel-head'), files.locator('tbody tr').nth(5)], [row.locator('.seg-channel')]);
  const old = files.locator('tbody tr').filter({ hasText: 'zt-syno-net_armv8_1.16.2-17.spk' }).first();
  await old.locator('.btn-danger').click();
  await shot(page, `admin-withdraw.${lang}`, [old, files.locator('.confirm-row')], [old.locator('.btn-danger'), files.locator('.btn-danger-solid')]);
  await button(files, it ? 'Annulla' : 'Cancel').click();
  const withdrawn = page.locator('#adm-withdrawn');
  await shot(page, `admin-restore.${lang}`, withdrawn, [button(withdrawn, it ? 'Ripristina' : 'Restore').first()]);
  await shot(page, `admin-rejected.${lang}`, page.locator('#adm-rejected'));
  await shot(page, `admin-stats.${lang}`, page.locator('#adm-stats'));
  const maint = page.locator('#adm-maint');
  await maint.locator('.btn').click();
  await maint.locator('.reindex').waitFor();
  await shot(page, `admin-maintenance.${lang}`, maint, [maint.locator('.btn')]);

  // The ZeroTier window of the package.
  const dsm = await context.newPage();
  await dsm.setViewportSize({ width: 900, height: 640 });
  await dsm.goto(`${demo.dsm}/`);
  const app = dsm.frameLocator('iframe');
  const main = app.locator('main');
  await app.locator('.zt-net').nth(1).waitFor();
  await shot(dsm, `app.${lang}`, main);
  await app.locator('#join-id').fill('a1b2c3d4e5f6073a');
  const join = app.locator('#join button');
  await shot(dsm, `app-join.${lang}`, main, [app.locator('#join-id'), join]);
  await join.click();
  await app.locator('.zt-net-help').waitFor();
  await shot(dsm, `app-denied.${lang}`, main, [app.locator('#node-id')]);
  const leaving = app.locator('.zt-net').filter({ hasText: 'a1b2c3d4e5f60729' });
  await shot(dsm, `app-leave.${lang}`, leaving, [leaving.locator('.zt-danger')]);
  await leaving.locator('.zt-danger').click();
  await shot(dsm, `app-leave-confirm.${lang}`, leaving, [leaving.locator('.zt-danger')]);

  await context.close();
  await demo.close();
}
await Promise.all([photograph('it'), photograph('en')]);
await browser.close();
writeFileSync(SIZES, `${JSON.stringify(sizes, Object.keys(sizes).sort(), 2)}\n`);
console.log(`${Object.keys(sizes).length} screenshots`);
