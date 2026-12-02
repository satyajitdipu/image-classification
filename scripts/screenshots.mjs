// End-to-end check that also refreshes docs/screenshots. Run `npm run build` first.
// Uses installed Chrome, a throwaway data folder and the real models.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from '../server/app.mjs';
import { classify } from '../server/classifier.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-shots-'));
const { server, io, flush } = createServer({ dataDir: dir, classify, buildDir: path.resolve('build') });
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome' });
const problems = [];

async function newUser(name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 940 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
  await page.goto(`${base}/whiteboard/demo`);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill('demo-password');
  if (name === 'alex') await shot(page, 'signup');
  await page.locator('form').getByRole('button', { name: 'Sign up' }).click();
  await page.getByText('Live', { exact: true }).waitFor();
  return page;
}
const shot = (page, name) => page.screenshot({ path: `docs/screenshots/${name}.png` });
const objects = async (page) =>
  // What a fresh visitor of the board would be served.
  page.evaluate(() => fetch('/api/health').then(() => null)).then(() => {
    flush();
    return JSON.parse(fs.readFileSync(path.join(dir, 'boards.json'), 'utf8')).boards.demo ?? [];
  });
async function expectCount(page, n) {
  for (let i = 0; i < 40; i++) {
    if ((await objects(page)).length === n) return;
    await page.waitForTimeout(100);
  }
  assert.equal((await objects(page)).length, n);
}
/** The canvas as small greyscale blocks, so anti-aliasing differences average out. */
const blocks = (page) => page.locator('canvas.lower-canvas').evaluate((c) => {
  const small = document.createElement('canvas');
  small.width = 120;
  small.height = 70;
  const ctx = small.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, 120, 70);
  return [...ctx.getImageData(0, 0, 120, 70).data].filter((_, k) => k % 4 === 1);
});
async function expectSame(a, b) {
  for (let i = 0; i < 40; i++) {
    const [x, y] = [await blocks(a), await blocks(b)];
    if (x.every((v, k) => Math.abs(v - y[k]) < 25)) return;
    await a.waitForTimeout(100);
  }
  await a.screenshot({ path: path.join(os.tmpdir(), 'vb-a.png') });
  await b.screenshot({ path: path.join(os.tmpdir(), 'vb-b.png') });
  assert.fail('The two users see different boards (vb-a.png and vb-b.png in the temp folder)');
}

try {
  const guest = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await guest.goto(base);
  await guest.getByText('Create account').waitFor();
  await shot(guest, 'home');
  await guest.close();

  const a = await newUser('alex');
  const b = await newUser('jordan');
  const tool = (page, label) => page.getByRole('button', { name: label, exact: true }).click();
  const box = await a.locator('canvas.upper-canvas').boundingBox();
  const drag = async (page, points) => {
    await page.mouse.move(box.x + points[0][0], box.y + points[0][1]);
    await page.mouse.down();
    for (const [x, y] of points.slice(1)) await page.mouse.move(box.x + x, box.y + y, { steps: 6 });
    await page.mouse.up();
  };
  const text = async (page, x, y, value) => {
    await tool(page, 'Text');
    await page.mouse.click(box.x + x, box.y + y);
    await page.keyboard.type(value);
    await tool(page, 'Select and move');
    await page.mouse.click(box.x + 1100, box.y + 620);
  };

  await a.getByLabel('Colour').fill('#0d6efd');
  await tool(a, 'Rectangle');
  await drag(a, [[100, 120], [360, 260]]);
  await expectCount(a, 1);
  await a.getByLabel('Colour').fill('#d6336c');
  await tool(a, 'Ellipse');
  await drag(a, [[640, 110], [900, 270]]);
  await expectCount(a, 2);
  await tool(a, 'Line');
  await drag(a, [[365, 190], [635, 190]]);
  await expectCount(a, 3);
  await text(a, 160, 175, 'Upload image');
  await text(a, 715, 175, 'Prediction');
  await expectCount(a, 5);
  await tool(b, 'Pen');
  await drag(b, [[120, 420], [220, 360], [320, 460], [430, 370], [540, 450]]);
  await expectCount(b, 6);
  await expectSame(a, b);
  await a.getByText('alex, jordan').waitFor();
  await shot(a, 'whiteboard');

  // Moving, undo, redo, erase, clear and reload all reach the other user.
  const before = JSON.stringify(await objects(a));
  await tool(a, 'Select and move');
  await drag(a, [[101, 121], [141, 161]]);
  await a.waitForTimeout(400);
  assert.notEqual(JSON.stringify(await objects(a)), before, 'move is saved');
  await tool(a, 'Undo');
  await a.waitForTimeout(400);
  assert.equal(JSON.stringify(await objects(a)), before, 'undo restores the position');
  await tool(b, 'Eraser');
  await b.mouse.click(box.x + 500, box.y + 190);
  await expectCount(b, 5);
  await tool(b, 'Undo');
  await expectCount(b, 6);
  await tool(b, 'Redo');
  await expectCount(b, 5);
  await b.getByRole('button', { name: 'Clear' }).click();
  await expectCount(b, 0);
  await tool(b, 'Undo');
  await expectCount(b, 5);
  await b.mouse.move(5, 5);
  await a.mouse.move(5, 5);
  await expectSame(a, b);
  await a.reload();
  await a.getByText('Live', { exact: true }).waitFor();
  await expectSame(a, b);
  for (const [label, ext] of [['Save PNG', 'png'], ['Save PDF', 'pdf']]) {
    const [download] = await Promise.all([a.waitForEvent('download'), tool(a, label)]);
    assert.equal(download.suggestedFilename(), `whiteboard-demo.${ext}`);
    assert.ok(fs.statSync(await download.path()).size > 1000);
  }

  // Classification with the real models.
  await a.getByRole('link', { name: 'Classify image' }).click();
  await a.getByLabel('Choose an image').setInputFiles('docs/sample.jpg');
  await a.getByText('Looks safe').first().waitFor({ timeout: 300000 });
  console.log('Top label:', await a.locator('.progress').first().locator('..').innerText());
  assert.match(await a.locator('.card').first().innerText(), /bald eagle/i);
  await shot(a, 'classify');

  // Mobile: no sideways scrolling.
  for (const route of ['/', '/upload', '/whiteboard/demo']) {
    await a.setViewportSize({ width: 390, height: 844 });
    await a.goto(base + route);
    await a.waitForTimeout(800);
    const [scroll, width] = await a.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(scroll <= width, `${route} scrolls sideways: ${scroll} > ${width}`);
  }
  await shot(a, 'mobile');

  await a.getByLabel('Toggle menu').click();
  await a.getByText('Log out').click();
  await a.getByRole('heading', { name: 'Log in' }).waitFor();
  assert.deepEqual(problems, []);
  console.log('All end-to-end checks passed.');
} finally {
  await browser.close();
  io.close();
  flush();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit();
