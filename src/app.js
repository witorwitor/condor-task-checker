// The controls: opening, checking, fixing, templates and folders
(function () {
  TC.VERSION = '0.4';
  const $ = id => document.getElementById(id), F = TC.files;
  const h = (tag, props, ...kids) => { const e = document.createElement(tag); for (const k in props || {}) if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]); else e[k] = props[k]; e.append(...kids.flat().filter(c => c !== null && c !== undefined && c !== false)); return e; };
  const mem = { get: k => { try { return localStorage.getItem('tc-' + k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('tc-' + k, v); } catch (e) { } } };
  let timer; const say = (t, long) => { $('note').textContent = t; $('note').hidden = false; clearTimeout(timer); timer = setTimeout(() => $('note').hidden = true, long ? 9000 : 4500); };
  const app = TC.app = { fpl: null, name: '', handle: null, bytes: null, land: null, template: null, templateName: '', findings: [] };
  const attempt = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); say(e.message || String(e), true); } };

  // --- pages
  const pages = ['check', 'template', 'folders', 'about'];
  function page(id) { for (const p of pages) $(p).hidden = p !== id; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id)); if (id === 'check') { TC.map.size(); TC.section.draw(); } if (id === 'template') drawEditor(); if (id === 'folders') drawFolders(); }
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => page(b.dataset.id));

  // --- the landscape of the open task
  let given = {};           // files chosen by hand: AA3.air, AA3.trn
  async function readLand() {
    const fpl = app.fpl, name = fpl.landscape; let files = null;
    if (given[(name + '.air').toLowerCase()] || given[(name + '.trn').toLowerCase()]) files = { air: given[(name + '.air').toLowerCase()], trn: given[(name + '.trn').toLowerCase()] };
    else if (F.dir('condor')) files = await F.landscape(name);
    const key = files && [name, files.trn && files.trn.lastModified, files.air && files.air.lastModified].join('|');
    if (!files || !files.trn) return app.land = { name, why: files ? `The landscape ${name} has no terrain file (${name}.trn).` : F.dir('condor') ? `The landscape ${name} was not found in your Condor folder.` : null };
    let land = app.land;
    if (!land || land.key !== key) {
      const terrain = await TC.Terrain.open(files.trn); land = { name, key, terrain, all: [] };
      if (files.air) land.all = TC.readAir(new TextDecoder('windows-1252').decode(await files.air.arrayBuffer()), (lat, lon) => TC.fromLatLon(terrain.projection, lat, lon)); else land.noAir = true;
    }
    await land.terrain.load(...TC.reach(fpl)); return app.land = land;
  }

  // --- opening and checking
  async function openTask(file, handle) {
    const bytes = new Uint8Array(await file.arrayBuffer()), fpl = new TC.Fpl(bytes); Object.assign(app, { fpl, name: file.name, handle: handle || null, bytes });
    document.body.classList.add('loaded'); $('task').textContent = file.name; $('task').title = file.name; page('check'); $('list').replaceChildren(h('p', { class: 'hint' }, 'Reading the landscape…')); $('sum').replaceChildren(); $('fixes').replaceChildren();
    await check(true);
  }
  async function check(fresh) {
    const fpl = app.fpl; if (!fpl) return; const t = app.template || { rules: [], notes: [] }, out = [];
    if (app.template) out.push(...TC.checkTemplate(fpl, t)); else out.push({ level: 'note', group: 'Template', title: 'No template chosen', text: 'Choose one above, or make one from this task on the Templates page.' });
    let land; try { land = await readLand(); } catch (e) { land = app.land = { name: fpl.landscape, why: e.message }; }
    const terrain = land.terrain || null; let air = null, grid = null, along = null; const least = TC.setting(t, 'Check.MinRoom');
    if (terrain) {
      air = land.all.filter(a => !fpl.disabled.has(a.index) && a.points.length).concat(fpl.penalty.map(TC.penaltyAsAir)); app.air = air;
      out.push(...TC.checkRelease(fpl, t, terrain, air));
      if (air.length) { grid = TC.roomGrid(fpl, air, terrain); along = TC.alongTask(fpl, air, terrain); out.push(...TC.checkRoom(fpl, t, terrain, air, grid, along)); } else { along = TC.alongTask(fpl, air, terrain); out.push({ level: 'ok', group: 'Airspace', title: 'No active airspace', text: land.noAir ? `The landscape ${land.name} has no airspace file.` : 'All airspace is disabled in this task.' }); }
      const most = Math.max(-1, ...fpl.disabled); if (most >= land.all.length && !land.noAir) out.push({ level: 'warn', group: 'Airspace', title: 'The airspace file does not fit this task', text: `The task disables airspace number ${most + 1}, but your ${land.name} has only ${land.all.length}. The task was probably made with another version of the landscape, so the wrong airspace may be left out.` });
      if (land.all.bad) out.push({ level: 'note', group: 'Airspace', title: 'Some airspace lines could not be read', text: `${land.all.bad} lines or heights in ${land.name}.air. Where a height is unclear, the careful value is used.` });
    } else {
      out.push(...TC.checkRelease(fpl, t, null, null));
      out.push({ level: 'warn', group: 'Airspace', title: 'Airspace not checked', text: land.why || `Choose your Condor folder to check airspace and to see the map of ${fpl.landscape}.`, act: () => page('folders'), actLabel: 'Folders' });
    }
    const start = out.findIndex(f => f.group === 'Airspace'); out.splice(start < 0 ? out.length : start, 0, ...TC.checkAirstart(fpl, t, terrain));
    out.push(...TC.checkRain(fpl, t));
    if (fpl.penaltyBad) out.push({ level: 'warn', group: 'Airspace', title: 'Penalty zones could not be read', text: `${fpl.penaltyBad} penalty zones of this task are not checked or shown.` });
    app.findings = out; app.grid = grid; app.along = along; showFindings();
    document.body.classList.toggle('crossed', !!along);
    if (terrain) { TC.map.task(fpl, terrain.projection, fpl.startType === 1 ? 0 : TC.setting(t, 'Check.ReleaseDistance') * 1000); TC.map.airspace(+$('below').value ? air : [], +$('below').value); TC.map.room(grid, least); TC.map.weather(fpl.weather); if (fresh) { TC.map.size(); TC.map.fit(fpl); TC.map.placeNames(); } }
    TC.map.under(terrain ? { air, terrain } : null);
    TC.section.set(along ? { along, fpl, least, release: TC.release(fpl, terrain) } : null);
  }
  const SIGN = { error: '×', warn: '!', note: 'i', ok: '✓' }, ORDER = { error: 0, warn: 1, note: 2, ok: 3 };
  function showFindings() {
    const all = app.findings, n = l => all.filter(f => f.level === l).length, many = (k, a, b) => `${k} ${k === 1 ? a : b}`, e = n('error'), w = n('warn');
    const chip = (l, t) => h('span', { class: l }, h('i', { class: 'mark', ariaHidden: true, style: 'font-style:normal' }, SIGN[l]), t);
    $('sum').replaceChildren(...(e || w ? [e && chip('error', many(e, 'error', 'errors')), w && chip('warn', many(w, 'warning', 'warnings'))].filter(Boolean) : [chip('ok', 'No problems found')]));
    const fixable = all.filter(f => f.edits);
    $('fixes').replaceChildren(...(fixable.length ? [h('button', { class: 'main', id: 'fixAll', onclick: attempt(() => fix(fixable)) }, fixable.length === 1 ? 'Fix 1 setting' : `Fix all ${fixable.length} settings`), h('span', { class: 'hint' }, app.handle ? 'Overwrites the task file.' : 'Downloads the fixed task file.')] : []));
    const groups = [...new Set(all.map(f => f.group))];
    $('list').replaceChildren(...groups.flatMap(g => [h('h2', {}, g), ...all.filter(f => f.group === g).sort((a, b) => ORDER[a.level] - ORDER[b.level]).map(row)]));
  }
  function row(f) {
    const go = f.at || f.leg !== undefined, move = () => { if (!app.land || !app.land.terrain) return; const P = app.fpl.points, a = f.at || [(P[f.leg].x + P[f.leg + 1].x) / 2, (P[f.leg].y + P[f.leg + 1].y) / 2]; TC.map.go(a[0], a[1], !!f.at); };
    const press = fn => ev => { ev.stopPropagation(); fn(); };
    return h('div', { class: `item ${f.level}${go ? ' go' : ''}`, onclick: go ? move : () => { }, title: go ? 'Show on the map' : '' }, h('i', { class: 'mark', style: 'font-style:normal', ariaLabel: { error: 'Error', warn: 'Warning', note: 'Note', ok: 'Fine' }[f.level] }, SIGN[f.level]),
      h('div', {}, h('b', {}, f.title), f.now !== undefined && h('p', {}, 'Now ', h('s', {}, f.now), ', template: ', h('em', {}, f.wanted)), f.text && h('p', {}, f.text), f.list && h('ul', {}, f.list.map(x => h('li', {}, x))), (f.fixes || []).map(x => h('button', { class: 'big', title: x.title || '', onclick: press(attempt(() => fix([x]))) }, x.label)), f.act && h('button', { class: 'big', onclick: press(f.act) }, f.actLabel)),
      f.edits && h('button', { onclick: press(attempt(() => fix([f]))) }, f.fixLabel));
  }
  async function fix(list) {
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    if (app.handle) {
      const now = new Uint8Array(await (await app.handle.getFile()).arrayBuffer());
      if (!equal(now, app.bytes)) { await openTask(await app.handle.getFile(), app.handle); return say('The task was changed outside this page in the meantime, so it was opened again. Nothing was fixed yet.', true); }
    }
    const fpl = new TC.Fpl(app.bytes); fpl.set(list.flatMap(f => f.edits || [])); for (const f of list) if (f.change) f.change(fpl); const bytes = fpl.bytes();
    if (app.handle) await F.write(app.handle, bytes); else F.download(app.name, bytes);
    const bad = () => app.findings.filter(f => f.level === 'error' || f.level === 'warn').map(f => f.title), before = new Set(bad());
    app.fpl = fpl; app.bytes = bytes; await check(); const fresh = bad().filter(x => !before.has(x));
    say((app.handle ? `Saved in ${app.name}.` : `${app.name} was downloaded. Put it in place of the old file.`) + (fresh.length ? ` This brought up something new: ${fresh.join(', ')}.` : ''), fresh.length);
  }

  // --- choosing a task
  const browse = attempt(async () => {
    if (!window.showOpenFilePicker) return $('file').click();
    let got; try { got = await window.showOpenFilePicker({ id: 'task', types: [{ description: 'Condor tasks', accept: { 'application/octet-stream': ['.fpl'] } }] }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
    $('tasks').close(); await openTask(await got[0].getFile(), got[0]);
  });
  let known = [];
  function listTasks() {
    const q = $('find').value.trim().toLowerCase(), list = known.filter(t => (t.path + t.name).toLowerCase().includes(q)).slice(0, 200);
    $('taskList').replaceChildren(...(list.length ? list.map(t => h('button', { onclick: attempt(async () => { $('tasks').close(); await openTask(await t.handle.getFile(), t.handle); }) }, h('span', {}, h('small', {}, t.path), t.name), h('time', {}, new Date(t.time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })))) : [h('p', { class: 'hint' }, 'No tasks found.')]));
  }
  const open = attempt(async () => { if (F.waiting().length) await allow(); if (!F.dir('tasks')) return browse(); $('find').value = ''; $('taskList').replaceChildren(h('p', { class: 'hint' }, 'Looking for tasks…')); $('tasks').showModal(); known = await F.tasks(); listTasks(); });
  $('open').onclick = $('open2').onclick = open; $('browse').onclick = browse; $('find').oninput = listTasks; $('closeTasks').onclick = () => $('tasks').close();
  $('file').onchange = attempt(async () => { const f = $('file').files[0]; $('file').value = ''; $('tasks').close(); if (f) await openTask(f, null); });
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  addEventListener('drop', attempt(async e => {
    e.preventDefault(); document.body.classList.remove('drop'); const items = [...e.dataTransfer.items].filter(i => i.kind === 'file'), got = await Promise.all(items.map(async i => { const file = i.getAsFile(); let handle = null; if (i.getAsFileSystemHandle) try { handle = await i.getAsFileSystemHandle(); } catch (x) { } return { file, handle: handle && handle.kind === 'file' ? handle : null }; }));
    const t = got.find(g => /\.fpl$/i.test(g.file.name)); takeLand(got.map(g => g.file)); if (t) await openTask(t.file, t.handle); else if (app.fpl) await check(true); else if (!got.some(g => /\.(air|trn)$/i.test(g.file.name))) say('That is not a Condor task (.fpl).');
  }));
  const takeLand = files => { for (const f of files) if (/\.(air|trn)$/i.test(f.name)) given[f.name.toLowerCase()] = f; };
  $('hand').onclick = () => $('fileL').click(); $('fileL').onchange = attempt(async () => { takeLand($('fileL').files); $('fileL').value = ''; if (app.fpl) { page('check'); await check(true); } else say('Landscape files are ready. Now open a task.'); });

  // --- folders
  const allow = async () => { await F.askAll(); await foldersChanged(); };
  async function foldersChanged() { showAllow(); await listTemplates(); if (app.fpl) await check(!app.land || !app.land.terrain); }
  function showAllow() { const w = F.waiting(); $('allow').hidden = !w.length; $('first').textContent = !F.can ? 'This browser cannot open folders. It works best in Chrome or Edge on a computer. Here you can still open single files.' : w.length ? 'Your folders are remembered. The browser asks once more; choose "Allow on every visit" if it offers that.' : !F.dirs.condor ? 'First time here? Choose your Condor folder on the Folders page, so that airspace and terrain can be read.' : ''; }
  $('allow').onclick = attempt(allow);
  function drawFolders() {
    $('folderText').textContent = F.can ? 'Choose each folder once. This browser remembers them. When it asks again on a later visit, choose "Allow on every visit" if it offers that, and it will not ask any more.' : 'This browser cannot open folders. Use Chrome or Edge on a computer for that. Here, templates are kept in the browser, and a fixed task is downloaded.';
    $('folderList').replaceChildren(...Object.entries(F.KINDS).map(([k, v]) => { const d = F.dirs[k]; return h('div', { class: 'folder' }, h('div', {}, h('b', {}, v.name + (d ? `: ${d.handle.name}` : '')), h('p', {}, d && !d.open ? 'Waiting for your permission. ' : '', v.what)), d && !d.open && h('button', { class: 'main', onclick: attempt(async () => { await allow(); drawFolders(); }) }, 'Allow'), h('button', { class: d ? '' : 'main', disabled: !F.can, onclick: attempt(async () => { if (await F.choose(k)) { await foldersChanged(); drawFolders(); } }) }, d ? 'Change' : 'Choose folder')); }));
  }

  // --- templates
  let names = [], edit = null, changed = false;
  async function listTemplates() {
    names = await F.templates(); const last = mem.get('template') || '', fill = (el, first) => { el.replaceChildren(h('option', { value: '' }, first), ...names.map(n => h('option', { value: n }, n))); };
    fill($('pick'), 'No template'); fill($('pick2'), 'Choose a template'); const want = names.includes(app.templateName) ? app.templateName : names.includes(last) ? last : '';
    if (want) await useTemplate(want, true); else { app.template = null; app.templateName = ''; if (!changed) edit = null; } $('pick').value = $('pick2').value = app.templateName; if (!$('template').hidden) drawEditor();
  }
  // The page's own checks always stand in the editor, with their usual values when the file does not mention them
  const withChecks = t => ({ ...t, rules: [...Object.entries(TC.DEFAULTS).filter(([k]) => !t.rules.some(r => r.key === k)).map(([key, v]) => ({ key, op: '=', value: String(v) })), ...t.rules] });
  async function useTemplate(name, quiet) {
    const text = name ? await F.readTemplate(name) : undefined; app.template = text === undefined ? null : TC.parseTemplate(text); app.templateName = app.template ? name : ''; if (!quiet || name) mem.set('template', app.templateName);
    if (!changed) { edit = app.template ? { name, ...withChecks(TC.parseTemplate(text)) } : null; } $('pick').value = $('pick2').value = app.templateName;
  }
  const mayLeave = () => !changed || confirm('Leave the changes to this template unsaved?');
  const pick = el => attempt(async () => { if (!mayLeave()) { $('pick').value = $('pick2').value = app.templateName; return; } changed = false; await useTemplate(el.value); if (!$('template').hidden) drawEditor(); await check(); });
  $('pick').onchange = pick($('pick')); $('pick2').onchange = pick($('pick2'));
  const touch = () => { changed = true; $('dirty').textContent = 'Not saved yet.'; };
  function drawEditor() {
    $('where').textContent = F.dir('templates') ? `Folder: ${F.dirs.templates.handle.name}` : 'Kept in this browser. Choose a templates folder on the Folders page to keep them as files.'; $('dirty').textContent = changed ? 'Not saved yet.' : '';
    $('newFrom').disabled = !app.fpl; for (const id of ['saveT', 'exportT', 'add', 'addKey', 'tName']) $(id).disabled = !edit; $('tName').value = edit ? edit.name : ''; if (!edit) return $('rules').replaceChildren(h('p', { class: 'hint' }, 'Choose a template above, or make a new one.'));
    const have = new Set(edit.rules.map(r => r.key)), offer = new Set(); const like = TC.templateFrom(app.fpl || SAMPLE); for (const r of like.rules) offer.add(r.key); for (const l of (app.fpl || SAMPLE).lines) if (l.key && ['Plane', 'GameOptions'].includes(l.section)) offer.add(l.key);
    const groups = {}; for (const k of offer) if (!have.has(k)) { const d = TC.describe(k); (groups[d.group] = groups[d.group] || []).push([k, d.label]); }
    $('addKey').replaceChildren(...TC.GROUPS.filter(g => groups[g]).map(g => { const o = h('optgroup', { label: g }); o.append(...groups[g].map(([k, l]) => h('option', { value: k }, l === k ? k : `${l} (${k})`))); return o; }));
    const by = {}; for (const r of edit.rules) { const g = TC.describe(r.key).group; (by[g] = by[g] || []).push(r); }
    $('rules').replaceChildren(...TC.GROUPS.filter(g => by[g]).flatMap(g => [h('h3', {}, g), h('table', {}, h('tbody', {}, by[g].map(ruleRow)))]));
  }
  function ruleRow(r) {
    const d = TC.describe(r.key), own = r.key.startsWith('Check.'), label = `${d.group}: ${d.label}`; let field;
    if (d.list && d.list[+r.value] !== undefined) field = h('select', { ariaLabel: label, onchange: e => { r.value = e.target.value; touch(); } }, Object.entries(d.list).map(([v, t]) => h('option', { value: v, selected: +v === +r.value }, t)));
    else field = h('input', { ariaLabel: label, type: d.kind === 'date' ? 'date' : d.kind === 'clock' ? 'time' : 'text', inputMode: TC.numeric(d) ? 'decimal' : 'text', value: TC.toField(d, r.value), onchange: e => { const v = TC.fromField(d, e.target.value.replace(',', TC.numeric(d) ? '.' : ',')); if (v === null || (TC.numeric(d) && isNaN(+v)) || /[=<>]/.test(v)) { say('That value cannot be used here.'); e.target.value = TC.toField(d, r.value); return; } r.value = v; touch(); } });
    const op = own || d.list || !(TC.numeric(d) || !isNaN(+r.value)) ? h('span', { class: 'hint' }, own ? '' : 'exactly') : h('select', { ariaLabel: 'Compare ' + label, onchange: e => { r.op = e.target.value; touch(); } }, [['=', 'exactly'], ['<', 'at most'], ['>', 'at least']].map(([v, t]) => h('option', { value: v, selected: v === r.op }, t)));
    return h('tr', {}, h('td', {}, d.label, h('code', {}, r.key)), h('td', {}, op), h('td', {}, field, d.unit && d.kind !== 'date' && h('span', { class: 'hint' }, ' ' + d.unit), d.named && h('span', { class: 'hint' }, ' ' + Object.entries(d.named).map(([v, t]) => `(${v} = ${t})`).join(' '))), h('td', {}, !own && h('button', { ariaLabel: 'Remove ' + label, onclick: () => { edit.rules.splice(edit.rules.indexOf(r), 1); touch(); drawEditor(); } }, 'Remove')));
  }
  // A few settings to offer when no task is open
  const SAMPLE = (() => { const keys = ['StartType=2', 'StartHeight=1000', 'StartTime=12', 'TaskDate=46194', 'StartTimeWindow=0', 'RaceStartDelay=0.0833333358168602', 'AAT=0', 'AATTime=3', 'IconsVisibleRange=6', 'ThermalHelpersRange=3', 'TurnpointHelpersRange=6', 'AllowBugwipers=1', 'AllowPDA=1', 'AllowRealtimeScoring=1', 'AllowExternalView=0', 'AllowPadlockView=1', 'AllowSmoke=0', 'AllowPlaneRecovery=1', 'AllowHeightRecovery=1', 'AllowMidairCollisionRecovery=1', 'AllowInstructorActions=0', 'PenaltyCloudFlying=60', 'PenaltyPlaneRecovery=0', 'PenaltyHeightRecovery=100', 'PenaltyWrongWindowEnterance=0', 'PenaltyWindowCollision=100', 'PenaltyAirspaceEnterance=100', 'PenaltyPenaltyZoneEnterance=100', 'PenaltyThermalHelpers=120', 'MaxStartGroundSpeed=170', 'PenaltyStartSpeed=1', 'PenaltyHighStart=11', 'PenaltyLowFinish=1', 'MaxWingLoading=0'], tp = [0, 1, 2, 3].flatMap(i => [`TPPosX${i}=${i * 9000}`, `TPPosY${i}=${i % 2 * 9000}`, `TPSectorType${i}=0`, `TPSectorDirection${i}=0`, `TPRadius${i}=${i === 1 ? 2500 : 1000}`, `TPAngle${i}=${i === 2 ? 90 : 180}`, `TPWidth${i}=0`, `TPHeight${i}=${i === 1 ? 2000 : 10000}`, `TPAzimuth${i}=0`]); return new TC.Fpl(new TextEncoder().encode(['[Task]', 'Landscape=None', 'Count=4', ...tp, '[Weather]', 'RandomizeWeatherOnEachFlight=0', '[GameOptions]', ...keys].join('\r\n'))); })();
  const start = (t, name) => { if (!mayLeave()) return; edit = { name, ...withChecks(t) }; changed = false; touch(); drawEditor(); $('tName').focus(); $('tName').select(); };
  $('newFrom').onclick = () => start(TC.templateFrom(app.fpl), app.name.replace(/\.fpl$/i, '')); $('newEmpty').onclick = () => start({ rules: Object.entries(TC.DEFAULTS).map(([key, v]) => ({ key, op: '=', value: String(v) })), notes: [] }, 'New template');
  $('importT').onclick = () => $('fileT').click(); $('fileT').onchange = attempt(async () => { const f = $('fileT').files[0]; $('fileT').value = ''; if (!f) return; const t = TC.parseTemplate(TC.text(new Uint8Array(await f.arrayBuffer()))); if (!t.rules.length) throw new Error('No settings were found in this file.'); start(t, f.name.replace(/\.txt$/i, '')); });
  $('tName').oninput = () => { edit.name = $('tName').value; touch(); };
  $('add').onclick = () => { const k = $('addKey').value; if (!k) return; const from = TC.templateFrom(app.fpl || SAMPLE).rules.find(r => r.key === k), l = (app.fpl || SAMPLE).find(k)[0]; edit.rules.push({ key: k, op: from ? from.op : '=', value: TC.DEFAULTS[k] !== undefined ? String(TC.DEFAULTS[k]) : from ? from.value : l ? l.value : '0' }); touch(); drawEditor(); };
  $('saveT').onclick = attempt(async () => {
    const name = edit.name.trim(); if (!name || /[\\/:*?"<>|]/.test(name) || /^\.|\.$/.test(name)) throw new Error('Give the template a name without \\ / : * ? " < > |');
    const list = await F.templates(); if (name !== app.templateName && list.some(n => n.toLowerCase() === name.toLowerCase()) && !confirm(`Replace the template "${name}"?`)) return;
    await F.saveTemplate(name, TC.templateText(edit)); changed = false; app.templateName = name; mem.set('template', name); await listTemplates(); drawEditor(); await check(); say(`Template "${name}" saved.`);
  });
  $('exportT').onclick = () => F.download((edit.name.trim() || 'Template') + '.txt', TC.templateText(edit));
  addEventListener('beforeunload', e => { if (changed) e.preventDefault(); });

  // --- the map's controls
  TC.map.start($('map')); TC.section.start($('section'), $('tip')); $('version').textContent = 'v' + TC.VERSION;
  const local = location.protocol === 'file:', bg = id => { TC.map.background(id); mem.set('map', id); document.querySelectorAll('#background button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id)); };
  $('background').append(...Object.entries(TC.BACKGROUNDS).map(([id, b]) => { const e = h('button', { onclick: () => bg(id), disabled: local && id === 'street', title: local && id === 'street' ? 'OpenStreetMap only works when this page is on a website, not opened from disk' : '' }, b.name); e.dataset.id = id; return e; }));
  bg(local ? 'topo' : TC.BACKGROUNDS[mem.get('map')] ? mem.get('map') : 'topo');
  $('bright').value = mem.get('bright') || 65; const dim = () => { TC.map.brightness($('bright').value); mem.set('bright', $('bright').value); }; $('bright').oninput = dim; dim();
  $('below').value = mem.get('below') || '99999'; $('below').onchange = () => { mem.set('below', $('below').value); if (app.air && app.land.terrain) TC.map.airspace(+$('below').value ? app.air : [], +$('below').value); };
  const toggle = (id, on) => { const set = v => { $(id).setAttribute('aria-pressed', v); TC.map.show(id, v); }; set(mem.get(id) ? mem.get(id) === 'yes' : on); $(id).onclick = () => { const v = $(id).getAttribute('aria-pressed') !== 'true'; mem.set(id, v ? 'yes' : 'no'); set(v); }; }; toggle('room', true);
  $('split').onpointerdown = e => { $('split').setPointerCapture(e.pointerId); $('split').onpointermove = m => { const r = $('left').getBoundingClientRect(); $('cross').style.flexBasis = Math.max(110, Math.min(r.height - 130, r.bottom - m.clientY)) + 'px'; TC.map.size(); }; $('split').onpointerup = () => { $('split').onpointermove = null; }; };
  (attempt(async () => { await F.start(); showAllow(); await listTemplates(); }))();
})();
