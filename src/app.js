// The controls: opening, checking, fixing, templates and folders
(function () {
  const T = TC.T;
  TC.VERSION = '0.5';
  const $ = id => document.getElementById(id), F = TC.files;
  const h = (tag, props, ...kids) => { const e = document.createElement(tag); for (const k in props || {}) if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]); else e[k] = props[k]; e.append(...kids.flat().filter(c => c !== null && c !== undefined && c !== false)); return e; };
  const mem = { get: k => { try { return localStorage.getItem('tc-' + k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('tc-' + k, v); } catch (e) { } } };
  let timer; const say = (t, long, bad) => { $('note').textContent = t; $('note').className = bad ? 'bad' : ''; $('note').hidden = false; clearTimeout(timer); if (!bad) timer = setTimeout(() => $('note').hidden = true, long ? 9000 : 4500); };
  $('note').onclick = () => $('note').hidden = true;      // a failure stays until it is clicked away or something else is told
  const app = TC.app = { fpl: null, name: '', handle: null, bytes: null, steps: [], land: null, template: null, templateName: '', findings: [] };
  const attempt = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); say(e.message || String(e), true, true); } };

  // --- pages
  const pages = ['check', 'template', 'folders', 'about'];
  function page(id) { for (const p of pages) $(p).hidden = p !== id; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id)); if (id === 'check') { TC.map.size(); TC.section.draw(); } if (id === 'template') drawEditor(); if (id === 'folders') drawFolders(); }
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => page(b.dataset.id));

  // --- the landscape of the open task
  let given = {};           // files chosen by hand: AA3.air, AA3.trn, AA3.apt
  async function readLand() {
    const fpl = app.fpl, name = fpl.landscape; let files = null;
    if (given[(name + '.air').toLowerCase()] || given[(name + '.trn').toLowerCase()]) files = { air: given[(name + '.air').toLowerCase()], trn: given[(name + '.trn').toLowerCase()], apt: given[(name + '.apt').toLowerCase()] };
    else files = await F.landscape(name);
    const key = files && [name, files.trn && files.trn.lastModified, files.air && files.air.lastModified, files.apt && files.apt.lastModified].join('|');
    if (!files || !files.trn) return app.land = { name, why: files ? T`The landscape ${name} has no terrain file (${name}.trn).` : F.dir('condor') ? T`The landscape ${name} could not be found in your Condor folder. If it is stored elsewhere and Condor only has a link to it, choose the folder where your landscapes really are. You do this once; every landscape in it is then found by its name.` + await F.landscapes().then(l => l.length ? T` Found so far: ${l.join(', ')}.` : '') : null };
    let land = app.land;
    if (!land || land.key !== key) {
      const terrain = await TC.Terrain.open(files.trn); land = { name, key, terrain, all: [] }; land.airfields = files.apt ? TC.readAirfields(await files.apt.arrayBuffer(), (lat, lon) => TC.fromLatLon(terrain.projection, lat, lon)) : [];
      if (files.air) land.all = TC.readAir(new TextDecoder('windows-1252').decode(await files.air.arrayBuffer()), (lat, lon) => TC.fromLatLon(terrain.projection, lat, lon)); else land.noAir = true;
    }
    await land.terrain.load(...TC.reach(fpl)); return app.land = land;
  }

  // --- opening and checking
  // The template that was last used with the tasks of a folder comes back with the next task from there
  const perFolder = () => { try { return JSON.parse(mem.get('folder-templates') || '{}'); } catch (e) { return {}; } };
  function keepForFolder() { if (!app.folder) return; const all = perFolder(); if (app.templateName) all[app.folder] = app.templateName; else delete all[app.folder]; mem.set('folder-templates', JSON.stringify(all)); }
  async function templateOfFolder(place) {
    app.folder = place ? place.folder : ''; const name = place && perFolder()[place.folder], other = name && name !== app.templateName && !changed && names.includes(name);
    if (other) { await useTemplate(name, true); if (!$('template').hidden) drawEditor(); } else if (app.templateName) keepForFolder(); return other ? name : '';
  }
  async function openTask(file, handle, sure) {
    if (!sure && unsaved() && !confirm(T`The changes to ${app.name} are not saved. Open another task and lose them?`)) return;
    const locked = !!handle && await F.inCondor(handle);      // read only: changes are downloaded
    const bytes = new Uint8Array(await file.arrayBuffer()), fpl = new TC.Fpl(bytes); Object.assign(app, { fpl, name: file.name, handle: locked ? null : handle || null, locked, bytes, first: bytes, steps: [] });
    seen.marks.clear(); document.body.classList.add('loaded'); $('task').textContent = file.name; $('task').title = file.name; page('check'); $('list').replaceChildren(h('p', { class: 'hint' }, T('Reading the landscape…'))); $('sum').replaceChildren(); $('fixes').replaceChildren(); $('approve').replaceChildren();
    const place = await F.placeOf(handle), own = await templateOfFolder(place); if (place) mem.set('opened', JSON.stringify([[place.file, Date.now()], ...lately().filter(q => q[0] !== place.file)].slice(0, 20)));
    await check(true); if (own) say(T`Template ${own}, as last used for the tasks in ${place.name}.`);
  }
  const lately = () => { try { return JSON.parse(mem.get('opened') || '[]'); } catch (e) { return []; } };      // tasks opened here: [path, when]
  async function check(fresh) {
    const fpl = app.fpl; if (!fpl) return; const t = app.template || { rules: [], notes: [] }, out = [];
    let land; $('missing').hidden = true; try { land = await readLand(); } catch (e) { land = app.land = { name: fpl.landscape, why: e.message }; }
    fpl.useAirfields(land.airfields);
    fpl.south = land.terrain ? land.terrain.projection.south : undefined;      // the seasons are the other way round there
    if (app.template) out.push(...TC.checkTemplate(fpl, t)); else out.push({ level: 'note', group: 'Template', title: T('No template chosen'), text: T('Choose one above, or make one from this task on the Templates page.') });
    const terrain = land.terrain || null; let air = null, grid = null, along = null; const least = TC.setting(t, 'Check.MinRoom');
    if (terrain) {
      air = land.all.filter(a => !fpl.disabled.has(a.index) && a.points.length).concat(fpl.penalty.map(TC.penaltyAsAir)); app.air = air;
      const all = air; air = TC.sortAir(t, all, fpl);      // the free ones are only drawn
      const none = TC.freeAirspace(fpl) && all.some(a => !a.penalty);
      // An airstart needs a release in the air, not only another start type
      const type = fpl.startType !== 2 && out.find(f => f.key === 'StartType' && f.edits && +f.edits[0].value === 2); if (type) { const all = air; Object.assign(type, { edits: undefined, change: f => TC.toAirstart(f, fpl, t, terrain, all), fixLabel: T('Convert'), text: T('The button also puts the release in the air behind the start line. You can drag it afterwards.') }); }
      out.push(...TC.checkRelease(fpl, t, terrain, none && !air.length ? null : air));
      along = TC.alongTask(fpl, all, terrain);
      if (air.length) { grid = TC.roomGrid(fpl, air, terrain); out.push(...TC.checkRoom(fpl, t, terrain, air, grid, along)); } else if (!none) out.push({ level: 'ok', group: 'Airspace', title: T('No active airspace'), text: land.noAir ? T`The landscape ${land.name} has no airspace file.` : all.length ? T('Gliders may fly in all airspace that is active in this task.') : T('All airspace is disabled in this task.') });
      if (none) out.push({ level: 'note', group: 'Airspace', title: T('No penalty for entering airspace in this task'), text: T('So airspace is not checked, near the release either. On the map and in the cross section it is faint.') });
      const free = [...new Set(along.rows.flatMap(r => r.over.filter(a => a.free && !a.off)))].sort(TC.lowFirst(Math.min(...along.rows.map(r => r.ground)))); if (free.length) out.push({ level: 'note', group: 'Airspace', title: T`Gliders may fly in ${free.length} {0:airspace|airspaces} along the task`, text: T('Not checked, because the template allows their class.'), list: free.slice(0, 8).map(a => `${a.name || T('No name')} (${a.cls})`).concat(free.length > 8 ? [T`and ${free.length - 8} more`] : []) });
      const opens = TC.waveOpens(fpl, air, terrain, along), part = ([a, w]) => T`${a.name || T('No name')} (${a.cls}), by ${w.name || T('No name')} (${w.cls})`;
      if (opens.length) out.push({ level: 'note', group: 'Airspace', title: T('Flight through other airspace allowed by wave airspace'), text: T('An active wave airspace opens these where the two overlap, both on the map and in height. Outside it they are checked as usual.'), list: opens.slice(0, 8).map(part).concat(opens.length > 8 ? [T`and ${opens.length - 8} more`] : []) });
      if (!land.noAir) out.push(...TC.checkDisabled(fpl, land.all, land.name, terrain));
      if (land.all.bad) out.push({ level: 'note', group: 'Airspace', title: T('Some airspace lines could not be read'), text: T`${land.all.bad} {0:line or height|lines or heights} in ${land.name}.air. Where a height is unclear, the careful value is used.` });
    } else {
      app.air = null; TC.map.clear(); $('missingName').textContent = T`No map for ${app.name}`; $('missingWhy').textContent = land.why || T`Choose your Condor folder, so that the landscape ${fpl.landscape} can be read.`; $('missing').hidden = false; $('missingLand').hidden = !F.can; 
      out.push(...TC.checkRelease(fpl, t, null, null));
      out.unshift({ level: 'error', group: 'Landscape', title: T('Landscape not available'), text: T`${land.why || T`Choose your Condor folder to read ${fpl.landscape}.`} Without it there is no map and no cross section, and airspace is not checked.`, act: () => page('folders'), actLabel: T('Folders') });
      out.push({ level: 'warn', group: 'Airspace', title: T('Airspace not checked'), text: land.why || T`Choose your Condor folder to check airspace and to see the map of ${fpl.landscape}.`, act: () => page('folders'), actLabel: T('Folders') });
    }
    out.push(...TC.checkZones(fpl, t, terrain, app.air, grid, along, !out.some(f => f.level === 'error' && (f.group === 'Airspace' || f.group === 'Penalty zones'))));
    const start = out.findIndex(f => f.group === 'Airspace'); out.splice(start < 0 ? out.length : start, 0, ...TC.checkStart(fpl, t, terrain), ...TC.checkStartClouds(fpl, t, terrain), ...TC.checkFinish(fpl, t, terrain), ...TC.checkFinishClouds(fpl, t), ...TC.checkAirstart(fpl, t, terrain), ...(terrain ? TC.checkTow(fpl, t, terrain, air) : []));
    if (terrain) out.push(...TC.checkEdge(fpl, t, terrain));
    out.push(...TC.checkRain(fpl, t), ...TC.listZones(fpl));
    if (fpl.penaltyBad) out.push({ level: 'warn', group: 'Airspace', title: T('Penalty zones could not be read'), text: T`${fpl.penaltyBad} {0:penalty zone|penalty zones} of this task {0:is|are} not checked or shown.` });
    app.findings = out; app.checked = fpl; app.grid = grid; app.along = along; showFindings(); showDraft(); showHeights(TC.heights(fpl, t, terrain));
    document.body.classList.toggle('crossed', !!along); if (fresh) { TC.section.scale(0); $('autoScale').setAttribute('aria-pressed', true); }
    if (terrain) { TC.map.task(fpl, terrain.projection, { around: fpl.startType === 1 ? 0 : TC.setting(t, 'Check.ReleaseDistance') * 1000, onMove: fpl.startType === 2 ? moveRelease : null, terrain, least: TC.setting(t, 'Check.MinReleaseHeight'), above: TC.setting(t, 'Check.ReleaseAboveStart'), tow: out.flatMap(f => f.paths || []) }); TC.map.airspace(+$('below').value ? app.air : [], +$('below').value); TC.map.room(grid, along); if (fresh) zone = null; showWeather(); if (fresh) { TC.map.size(); TC.map.fit(fpl); TC.map.placeTags(); TC.map.placeNames(); } }
    TC.map.under(terrain ? { air: app.air, terrain } : null);
    if (!terrain) { if (fresh) zone = null; showWeather(); }
    TC.section.set(along ? { along, fpl, least, release: TC.release(fpl, terrain) } : null);
  }
  // The weather of one zone below the map, in place of the cross section. Only shown.
  let zone = null, sky = false;      // zone: { index, name } of the chosen one, null for the base weather
  const zonesNow = () => { const w = app.fpl && app.fpl.weather; return w ? [w.base, ...w.zones] : []; };
  const chosenAt = all => { const i = zone ? all.findIndex(z => z.index === zone.index && z.name === zone.name) : 0; return i >= 0 ? i : Math.max(0, all.findIndex(z => z.name === zone.name)); };
  function showWeather() {
    const all = zonesNow(), i = chosenAt(all), z = all[i]; $('cross').classList.toggle('sky', sky); $('weather').hidden = !sky; $('showCross').setAttribute('aria-pressed', !sky); $('showWeather').setAttribute('aria-pressed', sky);
    if (app.fpl && app.land && app.land.terrain) TC.map.weather(app.fpl.weather, sky && i ? z : null, pickZone);
    $('zoneBar').hidden = !sky || !z; $('zoneBody').hidden = !z; $('noWeather').hidden = !!z; $('noWeather').textContent = app.fpl ? T('No weather was found in this task.') : T('The weather appears here when a task is open.'); if (!z || !sky) return;
    $('zoneName').textContent = z.name; $('zoneCount').textContent = all.length > 1 ? T`${i + 1} of ${all.length}` : ''; $('zoneBack').hidden = $('zoneNext').hidden = all.length < 2;
    $('zoneSky').replaceChildren(TC.skyPicture(z)); $('zoneValues').replaceChildren(...TC.skyValues(z, app.fpl.weather.field).map(column => h('div', {}, column.map(([head, rows]) => { const show = v => v.number === undefined ? [v] : [h('span', { class: 'raw', title: T('The number in the task file. The word Condor shows for it is not known here.') }, v.number)];
      return h('section', {}, h('h3', {}, head), h('dl', {}, rows.flatMap(r => [h('dt', {}, r.name, r.key && TC.explain(r.key) && h('small', {}, TC.explain(r.key))), h('dd', { class: r.variation ? '' : 'only' }, show(r.value)), r.variation && h('dd', { class: 'vary' }, 'Variation: ', show(r.variation)), r.more && h('dd', { class: 'more' }, r.more)]))); }))));
  }
  const choose = z => { zone = { index: z.index, name: z.name }; showWeather(); }, panel = on => { sky = on; showWeather(); if (!on) TC.section.draw(); else $('tip').hidden = true; }, turn = by => { const all = zonesNow(); choose(all[(chosenAt(all) + by + all.length) % all.length]); };
  function pickZone(z) { sky = true; choose(z); }
  $('showCross').onclick = () => panel(false); $('showWeather').onclick = () => panel(true); $('zoneBack').onclick = () => turn(-1); $('zoneNext').onclick = () => turn(1);
  // While the weather is shown, a click anywhere on the map shows the weather there. Where zones overlap, the next click takes the next one.
  TC.map.onPlace = (x, y) => { const all = zonesNow(); if (!sky || !all.length) return; const here = all.slice(1).filter(z => TC.zoneWeight(z, x, y) > 0); choose(here.length ? here[(here.indexOf(all[chosenAt(all)]) + 1) % here.length] : all[0]); };
  const SIGN = { error: '×', warn: '!', note: 'i', ok: '✓' }, ORDER = { error: 0, warn: 1, note: 2, ok: 3 };
  // Warnings the user has marked as seen, by what they say, so a warning that changes comes back. Not kept: opening the task again shows them all.
  const seen = {
    marks: new Set(), says: f => [f.title, f.now, f.wanted, f.text, f.more, ...(f.list || [])].filter(Boolean).join(' | '),
    has: f => f.level === 'warn' && seen.marks.has(seen.says(f)), turn(f) { const t = seen.says(f); if (!seen.marks.delete(t)) seen.marks.add(t); }
  };
  const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  function showFindings() {
    const all = app.findings, n = l => all.filter(f => f.level === l).length, e = n('error'), s = all.filter(seen.has).length, w = n('warn') - s;
    const chip = (l, t) => h('span', { class: l }, h('i', { class: 'mark', ariaHidden: true, style: 'font-style:normal' }, SIGN[l]), t);
    $('sum').replaceChildren(...(e || w ? [e && chip('error', T`${e} {0:error|errors}`), w && chip('warn', T`${w} {0:warning|warnings}`)].filter(Boolean) : s ? [] : [chip('ok', T('No problems found'))]), ...(s ? [chip('ok', T`${s} {0:warning|warnings} acknowledged`)] : []), ...(w ? [h('p', { class: 'hint', id: 'eyeHint' }, h('i', { innerHTML: EYE, ariaHidden: 'true' }), T('Click the eye to acknowledge a warning'))] : []));
    const fixable = all.filter(f => f.fixLabel && !seen.has(f)), made = app.checked;
    $('fixes').replaceChildren(...(fixable.length ? [h('button', { class: 'main', id: 'fixAll', onclick: attempt(() => mend(made, fixable, fixable.length === 1 ? fixable[0].title : T`${fixable.length} settings`)) }, fixable.length === 1 ? T('Fix 1 setting') : T`Fix all ${fixable.length} settings`), h('span', { class: 'hint' }, T('Changed here first. The task file waits for your approval.'))] : []));
    showApprove(e, w, s); const groups = [...new Set(all.map(f => f.group))];
    $('list').replaceChildren(...groups.flatMap(g => [h('h2', {}, T(g)), ...all.filter(f => f.group === g).sort((a, b) => ORDER[a.level] - ORDER[b.level]).map(row)]));
  }
  const saveButton = $('save');      // beside Approve task, where it stays when that part is drawn again
  // The note in the task description that says what the task was checked against
  function showApprove(errors, warnings, accepted) {
    const now = app.fpl.note, many = (k, a) => `${k} ${a}${k === 1 ? '' : 's'}`, left = [errors && T`${errors} {0:error|errors}`, warnings && T`${warnings} {0:warning|warnings}`].filter(Boolean).join(T(' and ')), day = new Date(), date = `${day.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][day.getMonth()]} ${day.getFullYear()}`;
    const note = `Checked with Condor Task Checker against template ${app.templateName} on ${date}: ${accepted ? `no errors, ${many(accepted, 'warning')} accepted` : 'no problems found'}`, why = !app.template ? T('Choose a template first.') : left ? T`Possible when there are no errors and every warning is fixed or acknowledged. Still open: ${left}.` : '';
    const same = (() => { const f = new TC.Fpl(app.fpl.bytes()); f.setNote(note); return f.note === now; })() && !why && !unsaved(), waiting = app.steps.filter(x => !x.saved).length;
    $('approve').className = same ? 'done' : ''; $('approve').replaceChildren(...[
      now && h('p', {}, h('b', {}, same ? T('Approved. ') : T('Approved before. ')), T`In the task description: "${now}"`),
      !same && h('button', { id: 'approveTask', class: why ? '' : 'main', disabled: !!why, onclick: attempt(() => approve(note)) }, now ? T('Approve again') : T('Approve task')), saveButton, now && h('button', { id: 'dropNote', onclick: attempt(() => fix([{ note: true, change: f => f.setNote('') }], T('Note removed'))) }, T('Remove note')),
      !same && h('p', { class: 'hint' }, why || (app.handle ? T('Saves the task') : T('Downloads the task')) + (waiting ? T` with your ${waiting} {0:change|changes}` : '') + T` and writes in its description, which Condor shows: "${note}"`)].filter(Boolean));
  }
  function row(f) {
    const go = f.at || f.leg !== undefined, move = () => { if (!app.land || !app.land.terrain) return; const P = app.fpl.points, a = f.at || [(P[f.leg].x + P[f.leg + 1].x) / 2, (P[f.leg].y + P[f.leg + 1].y) / 2]; TC.map.go(a[0], a[1], !!f.at); };
    const made = app.checked;
    const press = fn => ev => { ev.stopPropagation(); fn(); };
    const ok = seen.has(f), eye = f.level === 'warn' && h('button', { class: 'eye', ariaPressed: String(ok), ariaLabel: T('Acknowledged'), title: ok ? T('You acknowledged this warning. Press to make it a warning again.') : T('Acknowledge: this warning is fine'), innerHTML: EYE, onclick: press(() => { const at = [$('results'), $('scroller')].map(e => [e, e.scrollTop]), i = [...document.querySelectorAll('#list .eye')].indexOf(document.activeElement); seen.turn(f); showFindings(); for (const [e, y] of at) e.scrollTop = y; const again = document.querySelectorAll('#list .eye')[i]; if (again) again.focus({ preventScroll: true }); }) });
    return h('div', { class: `item ${ok ? 'ok seen' : f.level}${go ? ' go' : ''}`, onclick: go ? move : () => { }, title: go ? T('Show on the map') : '' }, h('i', { class: 'mark', style: 'font-style:normal', ariaLabel: { error: T('Error'), warn: T('Warning'), note: T('Note'), ok: T('Fine') }[ok ? 'ok' : f.level] }, SIGN[ok ? 'ok' : f.level]),
      h('div', {}, h('b', {}, f.title), f.explain && h('p', { class: 'explain' }, f.explain), ok && h('p', { class: 'was' }, T('Warning, acknowledged')), f.now !== undefined && h('p', {}, T('Now '), h('s', {}, f.now), T(', template: '), h('em', {}, f.wanted)), f.time && h('p', { class: 'settime' }, h('label', { onclick: ev => ev.stopPropagation() }, f.time.label, h('input', { type: 'time', value: f.time.get(), onchange: ev => { const why = f.time.set(ev.target.value); if (why) { say(why); ev.target.value = f.time.get(); } } }))), f.text && h('p', { class: f.more ? 'lead' : '' }, f.text), f.more && h('p', { class: 'more' }, f.more), f.list && h('ul', {}, f.list.map(x => h('li', {}, x))), f.fields && f.fields.length > 0 && h('div', { class: 'fields', onclick: ev => ev.stopPropagation() }, f.fields.map(q => h('label', {}, h('span', {}, q.label), number(q, q.name)))), (f.fixes || []).map(x => h('button', { class: 'big', title: x.title || '', onclick: press(attempt(() => mend(made, [x], x.done || x.label))) }, x.label)), f.act && h('button', { class: 'big', onclick: press(f.act) }, f.actLabel)),
      f.fixLabel && h('button', { onclick: press(attempt(() => mend(made, [f], f.title))) }, f.fixLabel), eye);
  }
  // Another program may have written the task in the meantime
  async function outside() { if (!app.handle) return false; const a = new Uint8Array(await (await app.handle.getFile()).arrayBuffer()), b = app.bytes; return a.length !== b.length || a.some((v, i) => v !== b[i]); }
  const reopen = async () => openTask(await app.handle.getFile(), app.handle, true);
  // Whether the page holds something that is not in the file
  const unsaved = () => { if (!app.fpl) return false; const a = app.fpl.bytes(), b = app.bytes; return a.length !== b.length || a.some((v, i) => v !== b[i]); };
  // False when the file was changed elsewhere: then it is never written over, but opened again
  async function untouched() {
    if (!await outside()) return true;
    if (!unsaved()) { await reopen(); say(T('The task was changed outside this page in the meantime, so it was opened again. Nothing was written.'), true); } else if (confirm(T`${app.name} was changed outside this page in the meantime. Open it again and lose the changes that are not saved?`)) await reopen();
    return false;
  }
  async function write() { const bytes = app.fpl.bytes(); if (app.handle) await F.write(app.handle, bytes); else F.download(app.name, bytes); app.bytes = bytes; for (const s of app.steps) s.saved = true; }
  const saved = () => app.handle ? T`Saved in ${app.name}.` : T`${app.name} was downloaded. Put it in place of the old file.`;
  // Changes the task on the page and checks it again. The file waits until the task is approved, or saved without approval.
  // A button's fix belongs to the task it was worked out for. While another change is on its way, or after it, the fix is worked out again first, so pressing it does nothing until then.
  let mending = false;
  async function mend(made, list, name) { if (mending || app.fpl !== made) return; mending = true; try { await fix(list, name); } finally { mending = false; } }
  async function fix(list, name) {
    if (!unsaved() && !await untouched()) return;
    const old = app.fpl, fpl = new TC.Fpl(old.bytes()); fpl.set(list.flatMap(f => f.edits || [])); for (const f of list) if (f.change) f.change(fpl); const lost = !list.some(f => f.note) && !!fpl.note; if (lost) fpl.setNote('');      // it was about the task as it was
    if (!list.some(f => f.move) && fpl.startHeight > TC.MAX_RELEASE && fpl.startHeight > old.startHeight) throw new Error(T`This page sets no release height above ${TC.MAX_RELEASE} m.`);
    app.steps.push({ fpl: old, name, saved: false }); app.fpl = fpl;
    const bad = () => app.findings.filter(f => f.level === 'error' || f.level === 'warn'), id = f => f.same || f.title, before = new Set(bad().map(id)); await check(); const fresh = bad().filter(f => !before.has(id(f))).map(f => f.title);
    say(T('Changed here, not in the task file yet.') + (lost ? T(' The "checked" note was taken out of the task description, because the task changed.') : '') + (fresh.length ? T` This brought up something new: ${fresh.join(', ')}.` : ''), fresh.length);
  }
  // Approving is what writes the file: all changes together, with the note
  async function approve(note) {
    if (unsafe()) return say(unsafe()); if (!await untouched()) return;
    const old = app.fpl, fpl = new TC.Fpl(old.bytes()); fpl.setNote(note); const step = { fpl: old, name: T('Task approved'), saved: false }; app.steps.push(step); app.fpl = fpl;
    try { await write(); } catch (e) { app.steps.pop(); app.fpl = old; throw new Error(T`Nothing was saved. ${e.message}`); }
    await check(); say(T`Approved. ${saved()}`);
  }
  const moveRelease = attempt(async (x, y) => {
    const land = app.land.terrain, fit = (v, most) => Math.max(0, Math.min(most, v)); x = fit(x, land.width); y = fit(y, land.height);
    const from = app.fpl.points[0]; await land.load(...TC.reach(app.fpl)); const altitude = land.ground(from.x, from.y) + app.fpl.startHeight;      // stays the same above sea level
    await land.load(x - 500, y - 500, x + 500, y + 500); const ground = land.ground(x, y); await fix([{ move: true, change: f => f.moveRelease(x, y, ground, altitude - ground) }], T('Release moved'));
  });
  // Why the task must not be saved as it is, or null. A height that is in the file already, or was when it was opened, may stay.
  const unsafe = () => {
    if ([app.bytes, app.first].some(b => app.fpl.startHeight === new TC.Fpl(b).startHeight)) return null; const state = TC.releaseState(app.fpl, app.fpl.startHeight, 0);
    return state === 'high' ? T`The release is more than ${TC.CONDOR_RELEASE} m above the ground, which Condor does not allow. Lower it or move it first.` : state === 'ground' ? T('The release is below the ground. Raise it or move it first.') : null;
  };
  $('save').onclick = attempt(async () => { if (unsafe()) return say(unsafe()); if (!await untouched()) return; await write(); showDraft(); say(saved()); });
  // Takes back the last change on the page
  $('undo').onclick = attempt(async () => {
    const last = app.steps[app.steps.length - 1]; if (!last) return;
    app.steps.pop(); app.fpl = last.fpl; await check(); say(T`Undone: ${last.name}.` + (last.saved ? T(' The task file still has it, until you approve or save the task again.') : ''), last.saved);
  });
  $('undoAll').onclick = attempt(async () => { app.fpl = new TC.Fpl(app.bytes); app.steps = app.steps.filter(s => s.saved); await check(); say(T('Back to the saved task.')); });
  // A field for a number in the task file: a change goes into the task on this page at once
  const number = (q, name) => h('input', { type: 'number', step: 50, value: q.value, onchange: attempt(async e => {
    const v = e.target.value === '' ? NaN : +e.target.value, why = v === q.value ? null : q.wrong(v); if (why || v === q.value) { e.target.value = q.value; if (why) say(why); return; }
    const [line] = app.fpl.find(q.key); await fix([{ edits: [{ key: q.key, section: line.section, value: String(v) }] }], `${name} ${v} m`);
  }) });
  function showHeights(list) {
    $('heights').replaceChildren(...list.map(q => h('label', { title: `${q.label}. ${q.hint}` }, h('span', {}, q.brief || q.label, q.explain && h('small', { class: 'explain' }, q.explain)), number(q, q.label.replace(/ \(m\)$/, '')), h('span', { class: 'hint' }, q.small))));
  }
  function showDraft() {
    const open = unsaved(), n = app.steps.length, waiting = app.steps.filter(s => !s.saved).length, why = open ? unsafe() : null;
    $('draft').hidden = !n && !open; $('draft').classList.toggle('open', open); $('unsaved').hidden = $('save').hidden = !open; $('undo').hidden = !n; $('undoAll').hidden = !open || waiting < 2; document.title = (open ? '* ' : '') + T('Condor task checker');
    $('draftHead').textContent = !open ? T('All changes are saved') : waiting ? T`${waiting} unsaved {0:change|changes}` : T('Not the same as the task file'); const last = n ? T`Last change: ${app.steps[n - 1].name}` : '';
    $('save').disabled = !!why; $('saveHint').textContent = why || ''; const file = (open ? T`The task file is only ${app.handle ? T('changed') : T('downloaded')} when you press "Approve task" or "Save without approval".` : '') + (open && app.locked ? T(' It is in your Condor folder, which this page never changes, so it is downloaded.') : '');
    $('draft').title = [last && last + '.', file].filter(Boolean).join('\n'); $('undo').title = last; $('undoAll').title = T('Back to the task file');      // one line on the page, the rest when pointing at it
  }

  // --- choosing a task
  const browse = attempt(async () => {
    if (!window.showOpenFilePicker) return $('file').click();
    let got; try { got = await window.showOpenFilePicker({ id: 'task', types: [{ description: T('Condor tasks'), accept: { 'application/octet-stream': ['.fpl'] } }] }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
    $('tasks').close(); await openTask(await got[0].getFile(), got[0]);
  });
  let known = [], shown = '';      // shown: the folder that was clicked, '' for the recent tasks
  function listTasks() {
    const q = $('find').value.trim().toLowerCase(), opened = new Map(lately()), when = t => Math.max(t.time, opened.get(t.file) || 0), count = new Map(); for (const t of known) count.set(t.folder, (count.get(t.folder) || 0) + 1);
    const folders = [...count.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), name = f => known.find(t => t.folder === f).where;
    const list = q ? known.filter(t => (t.where + ' / ' + t.name).toLowerCase().includes(q)).slice(0, 200) : shown ? known.filter(t => t.folder === shown) : [...known].sort((a, b) => when(b) - when(a)).slice(0, 10);
    const tab = (f, label, n) => h('button', { ariaPressed: String(!q && shown === f), title: label, onclick: () => { shown = f; $('find').value = ''; listTasks(); $('taskList').scrollTop = 0; } }, h('span', {}, label), n > 0 && h('small', {}, String(n)));
    $('folderNames').replaceChildren(tab('', T('Recent'), 0), ...folders.map(f => tab(f, name(f), count.get(f))));
    $('taskList').replaceChildren(...(list.length ? list.map(t => h('button', { onclick: attempt(async () => { $('tasks').close(); try { await openTask(await t.handle.getFile(), t.handle); } catch (e) { console.error(e); throw new Error(T`${t.name} could not be opened. ${e.message}`); } }) }, h('span', {}, t.name, (q || !shown) && h('small', {}, t.where)), h('time', {}, new Date(t.time).toLocaleDateString(TC.locale, { day: 'numeric', month: 'short', year: 'numeric' })))) : [h('p', { class: 'hint' }, T('No tasks found.'))]));
  }
  const open = attempt(async () => { if (F.waiting().length) await allow(); if (!F.dir('tasks')) return browse(); $('find').value = ''; shown = ''; $('folderNames').replaceChildren(); $('taskList').replaceChildren(h('p', { class: 'hint' }, T('Looking for tasks…'))); $('tasks').showModal(); known = await F.tasks(); listTasks(); });
  $('open').onclick = $('open2').onclick = open; $('browse').onclick = browse; $('find').oninput = listTasks; $('closeTasks').onclick = () => $('tasks').close();
  $('file').onchange = attempt(async () => { const f = $('file').files[0]; $('file').value = ''; $('tasks').close(); if (f) await openTask(f, null); });
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  addEventListener('drop', attempt(async e => {
    e.preventDefault(); document.body.classList.remove('drop'); const items = [...e.dataTransfer.items].filter(i => i.kind === 'file'), got = await Promise.all(items.map(async i => { const file = i.getAsFile(); let handle = null; if (i.getAsFileSystemHandle) try { handle = await i.getAsFileSystemHandle(); } catch (x) { } return { file, handle: handle && handle.kind === 'file' ? handle : null }; }));
    const t = got.find(g => /\.fpl$/i.test(g.file.name)); takeLand(got.map(g => g.file)); if (t) await openTask(t.file, t.handle); else if (app.fpl) await check(true); else if (!got.some(g => /\.(air|trn|apt)$/i.test(g.file.name))) say(T('That is not a Condor task (.fpl).'));
  }));
  const takeLand = files => { for (const f of files) if (/\.(air|trn|apt)$/i.test(f.name)) given[f.name.toLowerCase()] = f; };
  $('hand').onclick = () => $('fileL').click(); $('fileL').onchange = attempt(async () => { takeLand($('fileL').files); $('fileL').value = ''; if (app.fpl) { page('check'); await check(true); } else say(T('Landscape files are ready. Now open a task.')); });

  // --- folders
  const allow = async () => { await F.askAll(); await foldersChanged(); };
  async function foldersChanged() { showAllow(); await listTemplates(); if (app.fpl) await check(!app.land || !app.land.terrain); }
  const disk = location.protocol === 'file:';      // Chrome keeps no access for pages opened from the disk
  const hint = () => T('Choose "Allow on every visit" if your browser offers it. One click covers all folders.') + (disk ? T(' It lasts until the browser is closed.') : '');
  function showAllow() { const w = F.waiting(); $('allow').hidden = $('allowHint').hidden = !w.length; $('allowHint').textContent = hint(); $('first').textContent = !F.can ? T('This browser cannot open folders. It works best in Chrome or Edge on a computer. Here you can still open single files.') : w.length ? T('Your folders are remembered. ') + T('Press "Allow access to folders" at the top.') : !F.dirs.condor ? T('First time here? Choose your Condor folder on the Folders page, so that airspace and terrain can be read.') : ''; }
  $('allow').onclick = attempt(allow);
  function drawFolders() {
    $('folderText').textContent = F.can ? T('Choose each folder once. This browser remembers them. ') + (F.waiting().length ? T`Now press "Allow" for one of them. ${hint()}` : disk ? T('It asks for access again after it was closed, because this page is opened from your disk.') : T('On your next visit it asks for access once more. Choose "Allow on every visit" then.')) : T('This browser cannot open folders. Use Chrome or Edge on a computer for that. Here, templates are kept in the browser, and a fixed task is downloaded.');
    $('folderList').replaceChildren(...Object.entries(F.KINDS).map(([k, v]) => { const d = F.dirs[k]; return h('div', { class: 'folder' }, h('div', {}, h('b', {}, T(v.name) + (d ? `: ${d.handle.name}` : '')), h('p', {}, d && !d.open ? h('span', { class: 'ask' }, T('Waiting for your permission. ')) : '', T(v.what))), d && !d.open && h('button', { class: 'main', onclick: attempt(async () => { await allow(); drawFolders(); }) }, T('Allow')), h('button', { class: d ? '' : 'main', disabled: !F.can, onclick: attempt(async () => { if (await F.choose(k)) { await foldersChanged(); drawFolders(); } }) }, d ? T('Change') : T('Choose folder'))); }),
      h('div', { class: 'folder' }, h('div', {}, h('b', {}, T('Landscapes on other drives') + (F.lands.length ? ':' : '')), h('p', {}, T('Only needed if your Condor Landscapes folder has links to landscapes stored elsewhere. Browsers do not follow such links. Choose the real folder that holds them; every landscape in it is found by its name. Only read.')), F.lands.map(d => h('p', { class: 'land' }, h('b', {}, d.handle.name), d.open ? '' : T(' (waiting for your permission)'), ' ', h('button', { onclick: attempt(async () => { await F.dropLands(d); await foldersChanged(); drawFolders(); }) }, T('Remove'))))),
        F.lands.some(d => !d.open) && h('button', { class: 'main', onclick: attempt(async () => { await allow(); drawFolders(); }) }, T('Allow')), h('button', { disabled: !F.can, onclick: attempt(async () => { if (await F.addLands()) { await foldersChanged(); drawFolders(); } }) }, T('Add folder'))));
  }

  // --- templates
  let names = [], edit = null, changed = false;
  // The example is built into the page. A template of the same name in the user's folder goes before it.
  let example = false;
  const readTemplate = name => example && name === TC.EXAMPLE.name ? TC.EXAMPLE.text : F.readTemplate(name);
  async function listTemplates() {
    names = await F.templates(); example = !names.some(n => n.toLowerCase() === TC.EXAMPLE.name.toLowerCase()); if (example) names.push(TC.EXAMPLE.name); const last = mem.get('template') || '', fill = (el, first) => { el.replaceChildren(h('option', { value: '' }, first), ...names.map((n, i) => h('option', { value: n }, example && i === names.length - 1 ? T`${n} (example)` : n))); };
    fill($('pick'), T('No template')); fill($('pick2'), T('Choose a template')); const want = names.includes(app.templateName) ? app.templateName : names.includes(last) ? last : '';
    if (want) await useTemplate(want, true); else { app.template = null; app.templateName = ''; if (!changed) edit = null; } $('pick').value = $('pick2').value = app.templateName; if (!$('template').hidden) drawEditor();
  }
  // The page's own checks always stand in the editor, with their usual values when the file does not mention them
  const withChecks = t => ({ ...t, rules: [...Object.entries(TC.DEFAULTS).filter(([k]) => !t.rules.some(r => r.key === k)).map(([key, v]) => ({ key, op: '=', value: String(v) })), ...t.rules] });
  async function useTemplate(name, quiet) {
    const text = name ? await readTemplate(name) : undefined; app.template = text === undefined ? null : TC.parseTemplate(text); app.templateName = app.template ? name : ''; if (!quiet || name) mem.set('template', app.templateName);
    if (!changed) { edit = app.template ? { name, ...withChecks(TC.parseTemplate(text)) } : null; } $('pick').value = $('pick2').value = app.templateName;
  }
  const mayLeave = () => !changed || confirm(T('Leave the changes to this template unsaved?'));
  const pick = el => attempt(async () => { if (!mayLeave()) { $('pick').value = $('pick2').value = app.templateName; return; } changed = false; await useTemplate(el.value); if (app.fpl) keepForFolder(); if (!$('template').hidden) drawEditor(); await check(); });
  $('pick').onchange = pick($('pick')); $('pick2').onchange = pick($('pick2'));
  const touch = () => { changed = true; $('dirty').textContent = T('Not saved yet.'); };
  function drawEditor() {
    $('where').textContent = F.dir('templates') ? T`Folder: ${F.dirs.templates.handle.name}` : T('Kept in this browser. Choose a templates folder on the Folders page to keep them as files.'); $('dirty').textContent = changed ? T('Not saved yet.') : '';
    $('newFrom').disabled = !app.fpl; for (const id of ['saveT', 'exportT', 'add', 'addKey', 'tName']) $(id).disabled = !edit; $('tName').value = edit ? edit.name : ''; if (!edit) return $('rules').replaceChildren(h('p', { class: 'hint' }, T`Choose a template above, or make a new one.${example ? T` To see what a template can look like, choose the example, ${TC.EXAMPLE.name}. Press Save to keep a copy of it that you can change.` : ''}`));
    const have = new Set(edit.rules.map(r => r.key).filter(k => !TC.toAdd(k, edit.rules).length)), offer = new Set(); const like = TC.templateFrom(app.fpl || SAMPLE); for (const r of like.rules) offer.add(r.key); for (const l of (app.fpl || SAMPLE).lines) if (l.key && ['Plane', 'GameOptions'].includes(l.section)) offer.add(l.key);
    const groups = {}; for (const k of offer) if (!have.has(k)) { const d = TC.describe(k); (groups[d.group] = groups[d.group] || []).push([k, d.label]); }
    $('addKey').replaceChildren(...TC.GROUPS.filter(g => groups[g]).map(g => { const o = h('optgroup', { label: g }); o.append(...groups[g].map(([k, l]) => h('option', { value: k }, l === k ? k : `${l} (${k})`))); return o; }));
    const by = {}; for (const r of edit.rules) { const g = TC.describe(r.key).group; (by[g] = by[g] || []).push(r); }
    const table = list => h('table', {}, h('tbody', {}, list.map(ruleRow))), own = Object.entries(TC.OWN_PARTS).map(([name, keys]) => [name, keys.map(k => edit.rules.find(r => r.key === 'Check.' + k)).filter(Boolean)]);
    $('rules').replaceChildren(h('section', { class: 'own' }, h('h2', {}, T('Extra checks, not in the FPL file')), h('p', { class: 'hint' }, T('Condor has no such settings. Only this page uses them, to check a task. They are kept in the template.')), own.flatMap(([name, list]) => [h('h3', {}, T(name)), table(list)])),
      h('h2', {}, T('Settings in the FPL file')), h('p', { class: 'hint' }, T('These are compared with the task, and can be corrected in it. Only the settings listed here are checked. "All turnpoints" means every turnpoint between start and finish.')), ...TC.GROUPS.filter(g => by[g] && g !== TC.OWN).flatMap(g => [h('h3', {}, g), h('table', {}, h('tbody', {}, by[g].map(ruleRow)))]));
  }
  function ruleRow(r) {
    const d = TC.describe(r.key), own = r.key.startsWith('Check.'), label = `${own ? T(d.group) : d.group}: ${own ? T(d.label) : d.label}`; let field;
    if (r.op === 'season') field = h('select', { ariaLabel: label, onchange: e => { r.value = e.target.value; touch(); drawEditor(); } }, TC.SEASONS.map(v => h('option', { value: v, selected: v === r.value }, (s => s[0].toUpperCase() + s.slice(1))(T(v)))));
    else if (d.list && d.list[+r.value] !== undefined) field = h('select', { ariaLabel: label, onchange: e => { r.value = e.target.value; touch(); } }, Object.entries(d.list).map(([v, t]) => h('option', { value: v, selected: +v === +r.value }, own ? T(t) : t)));
    else { const input = (name, get, put) => h('input', { class: d.text ? 'wide' : '', ariaLabel: name, type: d.kind === 'date' ? 'date' : d.kind === 'clock' ? 'time' : 'text', inputMode: TC.numeric(d) ? 'decimal' : 'text', value: TC.toField(d, get()), onchange: e => { const v = TC.fromField(d, e.target.value.replace(',', TC.numeric(d) ? '.' : ',')); if (v === null || (TC.numeric(d) && isNaN(+v)) || /[=<>]/.test(v)) { say(T('That value cannot be used here.')); e.target.value = TC.toField(d, get()); return; } const why = put(v); if (why) { say(why); e.target.value = TC.toField(d, get()); return; } touch(); } });
      const order = (from, to) => +from > +to ? T('The earliest time has to be before the latest.') : null, set = (k, v) => { r[k] = v; return null; };
      field = r.op !== 'between' ? input(label, () => r.value, v => set('value', v)) : h('span', { class: 'span' }, input(T`${label}, earliest`, () => r.value, v => order(v, r.to) || set('value', v)), T(' and '), input(T`${label}, latest`, () => r.to, v => order(r.value, v) || set('to', v))); }
    const op = own || d.list || !(TC.numeric(d) || !isNaN(+r.value)) ? h('span', { class: 'hint' }, own ? '' : T('exactly')) : h('select', { ariaLabel: T`Compare ${label}`, onchange: e => { const was = r.op, day = () => +((app.fpl || SAMPLE).find(r.key)[0] || { value: 46194 }).value; r.op = e.target.value; if (r.op === 'between') Object.assign(r, TC.spanAround(r.value)); else if (was === 'between') { if (r.op === '=') r.value = TC.midSpan(r); else if (r.op === '<') r.value = r.to; delete r.to; } if (r.op === 'season') r.value = TC.seasonOf(+r.value, app.fpl && app.fpl.south); else if (was === 'season') r.value = String(TC.midSeason(r.value, day(), app.fpl && app.fpl.south)); touch(); if ([r.op, was].some(q => q === 'season' || q === 'between')) drawEditor(); } }, [['=', T('exactly')], ['<', T('at most')], ['>', T('at least')], ...(d.kind === 'date' ? [['season', T('in season')]] : []), ...(TC.canSpan(r.key) ? [['between', T('between')]] : [])].map(([v, t]) => h('option', { value: v, selected: v === r.op }, t)));
    return h('tr', {}, h('td', {}, own ? T(d.label) : d.label, !own && TC.explain(r.key) && h('div', { class: 'explain' }, TC.explain(r.key)), !own && h('code', {}, r.key)), h('td', {}, op), h('td', {}, field, d.unit && d.kind !== 'date' && h('span', { class: 'hint' }, ' ' + d.unit), d.hint && h('div', { class: 'hint' }, T(d.hint)), r.op === 'season' && h('div', { class: 'hint' }, T`${TC.seasonMonths(r.value)}, any year. South of the equator: ${TC.seasonMonths(r.value, true)}.`), d.named && h('span', { class: 'hint' }, ' ' + Object.entries(d.named).map(([v, t]) => `(${v} = ${t})`).join(' '))), h('td', {}, !own && h('button', { ariaLabel: T`Remove ${label}`, onclick: () => { edit.rules.splice(edit.rules.indexOf(r), 1); touch(); drawEditor(); } }, T('Remove'))));
  }
  // A few settings to offer when no task is open
  const SAMPLE = (() => { const keys = ['StartType=2', 'StartHeight=1000', 'StartTime=12', 'TaskDate=46194', 'StartTimeWindow=0', 'RaceStartDelay=0.0833333358168602', 'AAT=0', 'AATTime=3', 'IconsVisibleRange=6', 'ThermalHelpersRange=3', 'TurnpointHelpersRange=6', 'AllowBugwipers=1', 'AllowPDA=1', 'AllowRealtimeScoring=1', 'AllowExternalView=0', 'AllowPadlockView=1', 'AllowSmoke=0', 'AllowPlaneRecovery=1', 'AllowHeightRecovery=1', 'AllowMidairCollisionRecovery=1', 'AllowInstructorActions=0', 'PenaltyCloudFlying=60', 'PenaltyPlaneRecovery=0', 'PenaltyHeightRecovery=100', 'PenaltyWrongWindowEnterance=0', 'PenaltyWindowCollision=100', 'PenaltyAirspaceEnterance=100', 'PenaltyPenaltyZoneEnterance=100', 'PenaltyThermalHelpers=120', 'MaxStartGroundSpeed=170', 'PenaltyStartSpeed=1', 'PenaltyHighStart=11', 'PenaltyLowFinish=1', 'MaxWingLoading=0', 'BreakProb=0', 'RopeLength=50'], tp = [0, 1, 2, 3].flatMap(i => [`TPPosX${i}=${i * 9000}`, `TPPosY${i}=${i % 2 * 9000}`, `TPSectorType${i}=0`, `TPSectorDirection${i}=0`, `TPRadius${i}=${i === 1 ? 2500 : 1000}`, `TPAngle${i}=${i === 2 ? 90 : 180}`, `TPWidth${i}=0`, `TPHeight${i}=${i === 1 ? 2000 : 10000}`, `TPAzimuth${i}=0`]); return new TC.Fpl(new TextEncoder().encode(['[Task]', 'Landscape=None', 'Count=4', ...tp, '[Weather]', 'RandomizeWeatherOnEachFlight=0', '[GameOptions]', ...keys].join('\r\n'))); })();
  const start = (t, name) => { if (!mayLeave()) return; edit = { name, ...withChecks(t) }; changed = false; touch(); drawEditor(); $('tName').focus(); $('tName').select(); };
  $('newFrom').onclick = () => start(TC.templateFrom(app.fpl), app.name.replace(/\.fpl$/i, '')); $('newEmpty').onclick = () => start({ rules: Object.entries(TC.DEFAULTS).map(([key, v]) => ({ key, op: '=', value: String(v) })), notes: [] }, T('New template'));
  $('importT').onclick = () => $('fileT').click(); $('fileT').onchange = attempt(async () => { const f = $('fileT').files[0]; $('fileT').value = ''; if (!f) return; const t = TC.parseTemplate(TC.text(new Uint8Array(await f.arrayBuffer()))); if (!t.rules.length) throw new Error(T('No settings were found in this file.')); start(t, f.name.replace(/\.txt$/i, '')); });
  $('tName').oninput = () => { edit.name = $('tName').value; touch(); };
  $('add').onclick = () => { const k = $('addKey').value; if (!k) return; const usual = TC.toAdd(k, edit.rules); if (usual.length) { edit.rules.push(...usual); touch(); return drawEditor(); } const from = TC.templateFrom(app.fpl || SAMPLE).rules.find(r => r.key === k), l = (app.fpl || SAMPLE).find(k)[0]; const value = TC.DEFAULTS[k] !== undefined ? String(TC.DEFAULTS[k]) : from ? from.value : l ? l.value : '0'; edit.rules.push(TC.canSpan(k) ? { key: k, ...TC.spanAround(value) } : { key: k, op: from ? from.op : '=', value }); touch(); drawEditor(); };
  $('saveT').onclick = attempt(async () => {
    const name = edit.name.trim(); if (!name || /[\\/:*?"<>|]/.test(name) || /^\.|\.$/.test(name)) throw new Error(T('Give the template a name without \\ / : * ? " < > |'));
    const list = await F.templates(); if (name !== app.templateName && list.some(n => n.toLowerCase() === name.toLowerCase()) && !confirm(T`Replace the template "${name}"?`)) return;
    await F.saveTemplate(name, TC.templateText(edit)); changed = false; app.templateName = name; mem.set('template', name); if (app.fpl) keepForFolder(); await listTemplates(); drawEditor(); await check(); say(T`Template "${name}" saved.`);
  });
  $('exportT').onclick = () => F.download((edit.name.trim() || 'Template') + '.txt', TC.templateText(edit));
  addEventListener('beforeunload', e => { if (changed || unsaved()) e.preventDefault(); });

  // --- the map's controls
  // --- languages: what was chosen here, or else what the browser prefers
  const wantLang = () => { const all = TC.languages().map(l => l[0]), own = mem.get('lang'); return all.includes(own) ? own : (navigator.languages || [navigator.language]).map(l => String(l).slice(0, 2).toLowerCase()).find(l => all.includes(l)) || 'en'; };
  const showVersion = () => { $('version').textContent = T`v${TC.VERSION}, updated ${new Date(TC.BUILT).toLocaleString(TC.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`; };
  TC.setLang(wantLang()); TC.translatePage(document.body);
  $('lang').replaceChildren(...TC.languages().map(([code, name]) => h('option', { value: code }, name))); $('lang').value = TC.lang;
  $('lang').onchange = attempt(async () => {
    const marked = app.findings.map((f, i) => seen.has(f) ? i : -1).filter(i => i >= 0); TC.setLang($('lang').value); mem.set('lang', TC.lang); TC.translatePage(document.body); showVersion(); showWeather(); $('note').hidden = true; $('tip').hidden = true;
    document.querySelectorAll('#background button').forEach(b => { b.textContent = T(TC.BACKGROUNDS[b.dataset.id].name); }); await listTemplates(); drawEditor(); drawFolders(); showAllow();
    if (app.fpl) { await check(); seen.marks.clear(); for (const i of marked) if (app.findings[i] && app.findings[i].level === 'warn') seen.turn(app.findings[i]); showFindings(); }
  });
  TC.map.start($('map')); TC.section.start($('section'), $('tip')); showVersion();
  const local = location.protocol === 'file:', bg = id => { TC.map.background(id); mem.set('map', id); document.querySelectorAll('#background button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id)); };
  $('background').append(...Object.entries(TC.BACKGROUNDS).map(([id, b]) => { const e = h('button', { onclick: () => bg(id), disabled: local && id === 'street', title: local && id === 'street' ? T('OpenStreetMap only works when this page is on a website, not opened from disk') : '' }, T(b.name)); e.dataset.id = id; return e; }));
  bg(local ? 'topo' : TC.BACKGROUNDS[mem.get('map')] ? mem.get('map') : 'topo');
  $('bright').value = mem.get('bright') || 65; const dim = () => { TC.map.brightness($('bright').value); mem.set('bright', $('bright').value); }; $('bright').oninput = dim; dim();
  $('missingLand').onclick = attempt(async () => { if (await F.addLands(app.fpl.landscape)) await foldersChanged(); });
  $('missingFolders').onclick = () => page('folders');
  $('below').value = mem.get('below') || '99999'; $('below').onchange = () => { mem.set('below', $('below').value); if (app.air && app.land.terrain) TC.map.airspace(+$('below').value ? app.air : [], +$('below').value); };
  const scale = how => $('autoScale').setAttribute('aria-pressed', !TC.section.scale(how)); $('lower').onclick = () => scale(-1); $('higher').onclick = () => scale(1); $('autoScale').onclick = () => scale(0);
  const toggle = (id, on) => { const set = v => { $(id).setAttribute('aria-pressed', v); TC.map.show(id, v); }; set(mem.get(id) ? mem.get(id) === 'yes' : on); $(id).onclick = () => { const v = $(id).getAttribute('aria-pressed') !== 'true'; mem.set(id, v ? 'yes' : 'no'); set(v); }; }; toggle('room', true);
  $('split').onpointerdown = e => { $('split').setPointerCapture(e.pointerId); $('split').onpointermove = m => { const r = $('left').getBoundingClientRect(); $('cross').style.flexBasis = Math.max(110, Math.min(r.height - 130, r.bottom - m.clientY - $('panels').offsetHeight)) + 'px'; TC.map.size(); }; $('split').onpointerup = () => { $('split').onpointermove = null; }; };
  (attempt(async () => { await F.start(); showAllow(); await listTemplates(); }))();
})();
