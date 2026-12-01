// Captures landing-page screenshots (docs/images/*.png, 1440x900) and catalog card sources from the
// hosted example in docs/try/, which runs on the bundled synthetic sample. Build it first, then serve
// the docs folder under the repo name:
//   npm run build:example
//   mkdir -p /tmp/pdcr-site && ln -sfn "$PWD/docs" /tmp/pdcr-site/sfguide-partner-data-clean-room
//   python3 -m http.server 8741 --bind 127.0.0.1 --directory /tmp/pdcr-site
//   node scripts/capture-screenshots.mjs [http://127.0.0.1:8741] && python3 scripts/cards.py
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = `${process.argv[2] ?? 'http://127.0.0.1:8741'}/sfguide-partner-data-clean-room/try`;
mkdirSync('docs/images', { recursive: true }); mkdirSync('/tmp/pdcr-cards', { recursive: true });
const b = await chromium.launch();

async function page(theme = 'light') {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript((t) => { localStorage.setItem('pdcr-theme', t); }, theme);
  return p;
}
const shot = async (p, name, anchor) => {
  if (anchor) await scrollTo(p, anchor);
  await p.waitForTimeout(800);
  await p.screenshot({ path: `docs/images/${name}.png` });
  // Card source: the same view at 1200x750, scaled to 960x600 by cards.py. The resize reflows the page,
  // so the scroll anchor is applied again.
  const v = p.viewportSize(); await p.setViewportSize({ width: 1200, height: 750 }); await p.waitForTimeout(600);
  if (anchor) { await scrollTo(p, anchor); await p.waitForTimeout(300); }
  await p.screenshot({ path: `/tmp/pdcr-cards/${name}.png` }); await p.setViewportSize(v);
};
const scrollTo = (p, text) => p.getByText(text).first().evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -24); });

let p = await page();
await p.goto(`${BASE}/`); await p.getByText('BANK.SHARED_CARDHOLDERS_V').first().waitFor({ timeout: 20000 });
await shot(p, '01-setup');
await p.goto(`${BASE}/overlap/`); await p.getByText('Shared customers by segment and region').waitFor({ timeout: 20000 });
await shot(p, '02-overlap');
for (let i = 0; i < 3; i++) { await p.getByRole('button', { name: 'Run as the bank' }).first().click(); await p.getByText('Sending to Snowflake').waitFor({ state: 'detached', timeout: 20000 }); }
await shot(p, '03-blocked', 'Try a query the room should stop');
await p.goto(`${BASE}/lift/`); await p.getByText('Arms side by side').waitFor({ timeout: 20000 });
await shot(p, '04-lift');
await p.getByRole('button', { name: 'Explain with Cortex AI' }).click(); await p.getByText('Sample AI response').waitFor({ timeout: 20000 });
await shot(p, '05-explain', 'What does this mean for both teams?');
await p.goto(`${BASE}/activation/`); await p.getByText('Audit log').waitFor({ timeout: 20000 });
await p.getByRole('button', { name: 'Approve as Orlenby Bank' }).first().click(); await p.getByText('approves R-102:').waitFor({ timeout: 20000 });
// Wait for the reloaded list (R-102 and R-103 both approved) before exporting R-102.
await p.waitForFunction(() => [...document.querySelectorAll('button')].filter((x) => x.textContent?.includes('Export to activation')).length === 2);
await p.getByRole('button', { name: 'Export to activation' }).first().click(); await p.getByText('Export R-102:').waitFor({ timeout: 20000 });
await p.waitForFunction(() => [...document.querySelectorAll('button')].filter((x) => x.textContent?.includes('Export to activation')).length === 1);
await p.getByRole('button', { name: 'Export to activation' }).first().click(); await p.getByText('Export R-103:').waitFor({ timeout: 20000 });
await p.evaluate(() => window.scrollTo(0, 0));
await shot(p, '06-activation');
await p.close();

p = await page('dark');
await p.goto(`${BASE}/lift/`); await p.getByText('Arms side by side').waitFor({ timeout: 20000 });
await p.waitForTimeout(800); await p.screenshot({ path: 'docs/images/07-dark.png' });
await b.close();
console.log('screenshots written');
