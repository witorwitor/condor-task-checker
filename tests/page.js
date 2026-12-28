// Opens the page in Chrome with made-up folders, and uses it.  node tests/page.js <page.html> <task.fpl> <template.txt> <landscape.air> <landscape.trn> <pictures folder>
const fs = require('fs'), http = require('http'), path = require('path'), assert = require('assert'), { chromium } = require('playwright');
const [html, task, tpl, air, trn, pics] = process.argv.slice(2);
const files = { '/': html, '/a.fpl': task, '/t.txt': tpl, '/x.air': air, '/x.trn': trn };
const server = http.createServer((q, r) => { const f = files[q.url]; if (!f) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': q.url === '/' ? 'text/html' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0);
(async () => {
  const url = `http://localhost:${server.address().port}/`, b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost' } } : {}), ctx = await b.newContext({ viewport: { width: 1600, height: 950 } }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); p.on('dialog', d => d.accept());
  await p.goto(url); await p.screenshot({ path: path.join(pics, '1-empty.png') });
  // folders in the browser's private file system stand in for real ones
  await p.evaluate(async () => {
    const root = await navigator.storage.getDirectory(), put = async (d, n, data) => { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(data); await w.close(); }, get = async u => (await fetch(u)).blob();
    const c = await root.getDirectoryHandle('Condor3', { create: true }), l = await (await c.getDirectoryHandle('Landscapes', { create: true })).getDirectoryHandle('AA3', { create: true }); await put(l, 'AA3.air', await get('/x.air')); await put(l, 'AA3.trn', await get('/x.trn'));
    const f = await root.getDirectoryHandle('FlightPlans', { create: true }), text = await (await get('/a.fpl')).text(); await put(f, 'a.fpl', text); const sub = await f.getDirectoryHandle('Club', { create: true });
    await put(sub, 'broken.fpl', text.replace('TPHeight1=2000', 'TPHeight1=2600').replace('TPRadius3=800', 'TPRadius3=3000').replace('AllowSmoke=0', 'AllowSmoke=1').replace('PenaltyHighStart=11', 'PenaltyHighStart=1').replace('ThermalsTemp=36.21875', 'ThermalsTemp=20').replace(/DisabledAirspaces=.*/, 'DisabledAirspaces=1'));
    const t = await root.getDirectoryHandle('Templates', { create: true }); await put(t, 'Example.txt', await get('/t.txt'));
  });
  const stub = () => { window.showDirectoryPicker = async ({ id }) => (await navigator.storage.getDirectory()).getDirectoryHandle({ condor: 'Condor3', tasks: 'FlightPlans', templates: 'Templates' }[id]); };
  await p.evaluate(stub); await p.click('[data-id=folders]');
  for (let i = 0; i < 3; i++) { await p.click('#folderList .main'); await p.waitForFunction(n => document.querySelectorAll('#folderList .main').length === n, 2 - i); }
  await p.screenshot({ path: path.join(pics, '2-folders.png') });
  await p.click('[data-id=check]'); await p.click('#open2'); await p.click('#taskList button:has-text("a.fpl")'); await p.waitForSelector('#list .item:has-text("Legs")');
  await p.selectOption('#pick', 'Example'); await p.waitForSelector('#list:has-text("All settings match")'); assert.match(await p.textContent('#sum'), /2 warnings/); assert.match(await p.textContent('#list'), /Potential rain on Finish/); await p.waitForTimeout(2500);
  const box = await p.locator('#section').boundingBox(); await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6); await p.screenshot({ path: path.join(pics, '3-good.png') });
  // remembered after a refresh
  await p.reload(); await p.waitForFunction(() => document.getElementById('pick').value === 'Example'); console.log('ok  folders and template remembered');
  await p.click('#open2'); await p.fill('#find', 'broken'); await p.click('#taskList button'); await p.waitForSelector('#fixAll'); console.log('   ', await p.textContent('#sum'), '|', await p.textContent('#fixes')); await p.waitForTimeout(2500); assert.equal(await p.locator('.zone').count(), 3); assert.match(await p.textContent('.leaflet-zones-pane'), /Lower CB.*10 km\/h/); assert.equal(await p.locator('.zone .arrow').count(), 2); assert.equal(await p.evaluate(() => { const R = s => [...document.querySelectorAll(s)].map(e => e.getBoundingClientRect()), T = R('.leaflet-tooltip.strong'); return R('.zone > div').filter(a => T.some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)).length; }), 0); await p.mouse.click(560, 350); await p.waitForSelector('.leaflet-popup:has-text("Class:")'); console.log('ok  airspace can be clicked, zones shown'); await p.screenshot({ path: path.join(pics, '4-broken.png') });
  await p.click('#fixAll'); await p.waitForSelector('#list:has-text("All settings match")'); await p.click('button:has-text("Lower release")'); await p.waitForSelector('#list:has-text("Release is below cloud")');
  const saved = await p.evaluate(async () => (await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('FlightPlans')).getDirectoryHandle('Club')).getFileHandle('broken.fpl')).getFile()).text()); assert(/TPHeight1=2200\r/.test(saved) && /TPRadius3=800\r/.test(saved) && /AllowSmoke=0\r/.test(saved) && /PenaltyHighStart=11\r/.test(saved) && /StartHeight=1050\r/.test(saved)); console.log('ok  fixes written over the task file');
  // changed by Condor in the meantime
  await p.evaluate(async () => { const h = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('FlightPlans')).getDirectoryHandle('Club')).getFileHandle('broken.fpl'), t = await (await h.getFile()).text(), w = await h.createWritable(); await w.write(t); await w.close(); });
  // template editor
  await p.click('[data-id=template]'); await p.screenshot({ path: path.join(pics, '5-template.png') }); await p.fill('[aria-label="Start: Maximum altitude"]', '1900'); await p.press('[aria-label="Start: Maximum altitude"]', 'Tab'); await p.selectOption('#addKey', 'Check.MinRoom'); await p.click('#add'); await p.fill('#tName', 'My club'); await p.click('#saveT'); await p.waitForFunction(() => document.getElementById('pick').value === 'My club');
  const made = await p.evaluate(async () => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Templates')).getFileHandle('My club.txt')).getFile()).text()); assert(/TPHeight1<1900/.test(made) && /Check.MinRoom=1000/.test(made) && /RaceStartDelay=0.0833333358168602/.test(made)); await p.click('[data-id=check]'); await p.waitForSelector('#list:has-text("at most 1900 m")'); console.log('ok  template changed, saved under a new name and used');
  await p.click('[data-id=template]'); await p.click('#newFrom'); assert(await p.locator('#rules tr').count() > 40); await p.click('[data-id=about]'); await p.screenshot({ path: path.join(pics, '6-about.png') });
  assert.deepStrictEqual(errors, []);
  // a browser that cannot open folders
  const q = await ctx.newPage(); await q.addInitScript(() => { delete window.showDirectoryPicker; delete window.showOpenFilePicker; }); await q.goto(url); await q.setInputFiles('#file', { name: 'a.fpl', mimeType: 'text/plain', buffer: Buffer.from(fs.readFileSync(task, 'latin1').replace('ThermalsTemp=36.21875', 'ThermalsTemp=20'), 'latin1') }); await q.waitForSelector('text=Airspace not checked'); await q.click('[data-id=folders]'); await q.setInputFiles('#fileL', [air, trn].map(f => f)); await q.waitForSelector('#list:has-text("Legs have enough room")', { state: 'attached' }); const [d] = await Promise.all([q.waitForEvent('download'), q.click('button:has-text("Lower release")')]); assert.equal(d.suggestedFilename(), 'a.fpl'); console.log('ok  works without folder access');
  // opened from disk
  const r = await ctx.newPage(); await r.goto('file://' + html); assert(await r.locator('#background button:has-text("Street")').isDisabled()); console.log('ok  opens from disk');
  await b.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
