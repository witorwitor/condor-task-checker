// Checks the readers and the rules with a real task, and with copies that are broken on purpose.
// node tests/core.js <task.fpl> <template.txt> <landscape.air> <landscape.trn>
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const [task, tpl, airFile, trnFile] = process.argv.slice(2); globalThis.TC = {};
for (const s of ['geo', 'weather', 'fpl', 'air', 'terrain', 'template', 'checks']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../src', s + '.js'), 'utf8'), s);
const bytes = new Uint8Array(fs.readFileSync(task)), T = TC.parseTemplate(fs.readFileSync(tpl, 'utf8'));
const load = (...sets) => { const f = new TC.Fpl(bytes); f.set(sets.map(([key, value, section]) => ({ key, value, section }))); return f; };
(async () => {
  const f = load(); assert.deepStrictEqual(Buffer.from(f.bytes()), Buffer.from(bytes)); console.log('ok  file kept byte for byte');
  let c = TC.compare(T, f); assert.equal(c.wrong.length, 0); console.log('ok  template fits,', c.checked, 'settings');
  c = TC.compare(T, load(['TPHeight1', 2500], ['TPRadius3', 500], ['TPRadius4', 100], ['AllowSmoke', 1])); assert.deepStrictEqual(c.wrong.map(w => w.key).sort(), ['AllowSmoke', 'TPHeight1', 'TPRadius3', 'TPRadius4']);
  const g = load(['TPHeight1', 2500], ['AllowSmoke', 1]); g.set(TC.compare(T, g).wrong.map(w => ({ key: w.key, section: w.section, value: w.wanted }))); const a = g.bytes(), b = Buffer.from(bytes).toString('latin1').replace('TPHeight1=2000', 'TPHeight1=2200'); assert.equal(Buffer.from(a).toString('latin1'), b); console.log('ok  fix changes only what was wrong');
  assert.deepStrictEqual(TC.compare(TC.parseTemplate(TC.templateText(T)), f).wrong, []); assert.equal(TC.parseTemplate(TC.templateText(T)).rules.length, T.rules.length); console.log('ok  template saves and reads back');
  for (const [s, v, agl] of [['3500msl', 1066.8, false], ['2800M MSL', 2800, false], ['FL 115', 3505.2, false], ['2500FT MSL', 762, false], ['300M AGL', 300, true], ['GND', 0, true], ['500 FT AGL', 152.4, true], ['1200 m', 1200, false]]) { const l = TC.level(s); assert(Math.abs(l.v - v) < 0.1 && l.agl === agl, s); } console.log('ok  height spellings');
  const terrain = await TC.Terrain.open(new Blob([fs.readFileSync(trnFile)])), P = terrain.projection; await terrain.load(...TC.reach(f));
  for (const p of f.points) { assert(Math.abs(terrain.ground(p.x, p.y) - p.z) < 20, p.name); const [la, lo] = TC.toLatLon(P, p.x, p.y), q = TC.fromLatLon(P, la, lo); assert(Math.hypot(q[0] - p.x, q[1] - p.y) < 0.5); } console.log('ok  terrain heights and positions');
  const all = TC.readAir(fs.readFileSync(airFile, 'latin1'), (la, lo) => TC.fromLatLon(P, la, lo)); console.log('    airspaces', all.length, 'unreadable', all.bad, 'most disabled', Math.max(...f.disabled));
  var run = (f, extra = [], t = T) => { const air = all.filter(a => !f.disabled.has(a.index) && a.points.length).concat(f.penalty.map(TC.penaltyAsAir), extra), t0 = Date.now(), grid = TC.roomGrid(f, air, terrain), along = TC.alongTask(f, air, terrain); const out = [...TC.checkRelease(f, t, terrain, air), ...TC.checkRoom(f, t, terrain, air, grid, along)]; out.ms = Date.now() - t0; return plain(out); };
  var plain = o => { for (const x of o) { x.text = x.text.replace(/\u00a0/g, ' '); x.title = x.title.replace(/\u00a0/g, ' '); } return o; }; var list = o => o.map(x => `    [${x.level}] ${x.title} | ${x.text}`).join('\n'), has = (o, level, re) => assert(o.some(x => x.level === level && re.test(x.title)), level + ' ' + re + '\n' + list(o));
  const box = (x0, y0, x1, y1, low = 0, name = 'BOX') => { const points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; return { index: 9999, cls: 'R', name, low: { v: low, agl: false }, high: { v: 9000, agl: false }, points, box: TC.bounds(points) }; };
  let o = run(f); console.log(list(o), '\n   ', o.ms, 'ms'); assert(o.every(x => x.level === 'ok'));
  const p = f.points;
  o = run(f, [box(p[2].x - 9000, p[2].y - 9000, p[2].x + 9000, p[2].y + 9000)]); has(o, 'error', /^TP 1.*not enough room/); console.log('ok  covered sector is an error');
  o = run(load(['TPRadius2', 20000], ['TPAngle2', 360]), [box(p[2].x - 5000, p[2].y - 5000, p[2].x + 5000, p[2].y + 5000)]); has(o, 'note', /^TP 1.*part of the sector/); assert(!o.some(x => x.level === 'error')); console.log('ok  partly covered large sector passes');
  o = run(load(['TPRadius2', 5000], ['TPAngle2', 360]), [box(p[2].x - 15000, p[2].y - 15000, p[2].x + 15000, p[2].y - 9000), box(p[2].x - 15000, p[2].y + 9000, p[2].x + 15000, p[2].y + 15000), box(p[2].x - 15000, p[2].y - 9000, p[2].x - 9000, p[2].y + 9000), box(p[2].x + 9000, p[2].y - 9000, p[2].x + 15000, p[2].y + 9000)]); has(o, 'error', /no way around/); console.log('ok  sector closed in on all sides is an error');
  const mx = (p[1].x + p[2].x) / 2, my = (p[1].y + p[2].y) / 2; o = run(f, [box(mx - 5000, my - 5000, mx + 5000, my + 5000)]); has(o, 'warn', /^Start to TP 1: airspace/); assert(!o.some(x => x.level === 'error')); console.log('ok  airspace on a leg is a warning\n' + list(o.filter(x => x.level === 'warn')));
  o = run(f, [box(-1e6, my - 5000, 2e6, my + 5000)]); has(o, 'error', /Start to TP 1: no way around/); has(o, 'error', /TP 2 to Finish: no way around/); console.log('ok  a wall across the task is an error');
  o = run(f, [box(mx - 5000, my - 5000, mx + 5000, my + 5000, 8000)]); assert(o.every(x => x.level === 'ok')); console.log('ok  high airspace is fine');
  o = run(f, [box(p[0].x - 1000, p[0].y - 1000, p[0].x + 1000, p[0].y + 1000, 2900)]); has(o, 'error', /Release is inside/); console.log('ok  release inside airspace');
  // weather
  const R = 'WeatherZone2'; o = run(load(['ThermalsTemp', 20, R])); has(o, 'error', /potentially in cloud/); let x = o.find(x => x.edits); assert.equal(x.edits[0].value, '1050'); console.log('ok  release in cloud, offers', x.fixLabel); assert(!run(load(['ThermalsTemp', 20, R], ['StartHeight', 1050])).some(x => x.level === 'error'));
  o = run(load(['ThermalsTemp', 20, R], ['ThermalsInversionheight', 1000, R])); has(o, 'ok', /Blue thermals/); console.log('ok  blue thermals');
  o = run(load(['ThermalsTemp', 23, R])); has(o, 'warn', /close to cloud/); console.log('ok  close to cloud base');
  const over = [0, 1, 2, 3].flatMap(k => [['Polygon' + k + 'X', f.get('Polygon' + k + 'X', R), 'WeatherZone1'], ['Polygon' + k + 'Y', f.get('Polygon' + k + 'Y', R), 'WeatherZone1']]); o = run(load(...over)); console.log(list(o.slice(0, 3))); assert(o.some(x => /average/.test(x.text) && /2 465 m|2 464 m/.test(x.text))); console.log('ok  overlapping zones are averaged');
  o = run(load(...over, ['ThermalsTemp', 20, 'WeatherZone1'])); has(o, 'note', /lower clouds/); console.log('ok  note for a lower overlapping zone');
  // rain
  const rain = (...sets) => { const o = TC.checkRain(load(...sets), T); for (const x of o) x.text = x.text.replace(/\u00a0/g, ' '); return o; }, dry = ['ThermalsOverdevelopment', 0, 'WeatherZone1'], W3 = 'WeatherZone3';
  o = rain(dry); assert.equal(o.length, 1); has(o, 'ok', /No turnpoints in rain/); console.log('ok  dry\n' + list(o));
  o = rain(); has(o, 'warn', /Potential rain on Finish/); console.log(list(o));
  o = rain(dry, ['ThermalsOverdevelopment', 0.4, W3], ['MoveSpeed', 0, W3]); has(o, 'warn', /rain on TP 2/); assert(!o.some(x => /TP 1/.test(x.title)) && /40%, all the time/.test(o[0].text)); console.log('ok  zone that stands still');
  o = rain(dry, ['ThermalsOverdevelopment', 0.4, W3], ['MoveSpeed', 10, W3], ['MoveDir', 180, W3]); has(o, 'warn', /rain on TP 1/); assert(/from about 12:/.test(o.find(x => /TP 1/.test(x.title)).text)); console.log('ok  zone that moves onto a turnpoint later\n' + list(o));
  o = rain(dry, ['ThermalsOverdevelopment', 0.4, W3], ['ThermalsInversionheight', 500, W3]); has(o, 'ok', /No turnpoints in rain/); console.log('ok  no rain from blue thermals');
  assert(TC.checkRain(load(), TC.parseTemplate('Check.MaxOverdevelopment=5')).every(x => x.level === 'ok')); o = rain(dry, ['ThermalsOverdevelopment', 0.3, 'WeatherZone0']); has(o, 'warn', /rain on Start/); assert(!o.some(x => /TP 9/.test(x.title))); console.log('ok  limit from the template, and base weather');
  const pz = new TC.Fpl(new TextEncoder().encode(Buffer.from(bytes).toString('latin1').replace('PZCount=0', ['PZCount=1', ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b], k) => [`PZPos${k}X0=${p[0].x + a * 1000}`, `PZPos${k}Y0=${p[0].y + b * 1000}`]), 'PZBase0=0', 'PZTop0=5000'].join('\r\n')))); o = run(pz); has(o, 'error', /Release is inside/); console.log('ok  penalty zones count');
})().catch(e => { console.error(e); process.exit(1); });
