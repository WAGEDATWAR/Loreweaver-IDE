import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 2500));
const browser = await chromium.launch();
const pages = process.argv[2]?.split(',') ?? ['home'];
for (const [name, vp] of [['mobile', {width:412,height:915}], ['desktop', {width:1280,height:800}]]) {
  const page = await browser.newPage({ viewport: vp });
  await page.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  for (const p of pages) {
    if (p !== 'home') {
      const btn = page.getByRole('button', { name: new RegExp(p, 'i') }).first();
      if (await btn.count()) { await btn.click(); await page.waitForTimeout(700); }
    }
    await page.screenshot({ path: `shots/${name}-${p}.png` });
  }
  await page.close();
}
await browser.close(); server.kill();
console.log('shots done');
