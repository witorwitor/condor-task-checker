// Folders and files. In Chrome and Edge the folders are chosen once and remembered; other browsers open and download single files.
(function () {
  const T = TC.T;
  const F = TC.files = { can: !!window.showDirectoryPicker, dirs: {} };
  F.KINDS = {
    condor: { name: 'Condor', mode: 'read', what: 'Where Condor is installed, such as C:\\Condor3. Only read: airspace, airfields and terrain of each landscape.' },
    tasks: { name: 'Flight plans', mode: 'readwrite', what: 'Your task files, such as Documents\\Condor3\\FlightPlans. An approved task is saved here.' },
    templates: { name: 'Templates', mode: 'readwrite', what: 'Any folder you like. Every .txt file in it is offered as a template.' }
  };
  const base = new Promise(done => { try { const q = indexedDB.open('task-checker', 1); q.onupgradeneeded = () => q.result.createObjectStore('folders'); q.onsuccess = () => done(q.result); q.onerror = q.onblocked = () => done(null); } catch (e) { done(null); } });
  const stored = async (mode, act) => { const db = await base; return db && new Promise(done => { try { const q = act(db.transaction('folders', mode).objectStore('folders')); q.onsuccess = () => done(q.result); q.onerror = () => done(null); } catch (e) { done(null); } }); };
  const allowed = async (h, mode, ask) => { const how = { mode }; if (await h.queryPermission(how) === 'granted') return true; if (!ask) return false; try { return await h.requestPermission(how) === 'granted'; } catch (e) { return false; } };
  F.allowed = allowed;
  F.start = async function () { if (!F.can) return; for (const k in F.KINDS) { const h = await stored('readonly', s => s.get(k)); if (h) F.dirs[k] = { handle: h, open: await allowed(h, F.KINDS[k].mode, false) }; }
    for (const h of await stored('readonly', s => s.get('lands')) || []) F.lands.push({ handle: h, open: await allowed(h, 'read', false) });
  };
  F.waiting = () => [...Object.keys(F.dirs).map(k => ({ d: F.dirs[k], mode: F.KINDS[k].mode })), ...F.lands.map(d => ({ d, mode: 'read' }))].filter(x => !x.d.open);
  F.askAll = async function () { for (const { d, mode } of F.waiting()) d.open = await allowed(d.handle, mode, true); };
  F.choose = async function (k) {
    let h; try { h = await window.showDirectoryPicker({ id: k, mode: F.KINDS[k].mode }); } catch (e) { if (e.name === 'AbortError') return false; throw e; }
    if (k === 'condor' && !await sub(h, 'Landscapes')) throw new Error(T`"${h.name}" has no Landscapes folder in it. Choose the folder where Condor is installed.`);
    if (k === 'templates' && await F.inCondor(h)) throw new Error(T('That folder is inside your Condor folder, which this page never changes. Choose another one for templates.'));
    F.dirs[k] = { handle: h, open: true }; await stored('readwrite', s => s.put(h, k)); return true;
  };
  // Nothing in the Condor folder is ever changed, not even through another folder that was chosen inside it
  F.inCondor = async function (h) { const c = F.dirs.condor && F.dirs.condor.handle; if (!c || !h) return false; if (await c.isSameEntry(h)) return true; return await c.resolve(h) !== null; };
  F.dir = k => F.dirs[k] && F.dirs[k].open ? F.dirs[k].handle : null;
  // By name, whatever the capitals
  async function sub(dir, name, kind = 'directory') {
    try { return kind === 'file' ? await dir.getFileHandle(name) : await dir.getDirectoryHandle(name); } catch (e) { }
    for await (const h of dir.values()) if (h.kind === kind && h.name.toLowerCase() === name.toLowerCase()) return h; return null;
  }
  // Folders with landscapes that Condor's Landscapes folder only links to: browsers do not follow links on purpose. Any number, chosen once, only read.
  F.lands = [];
  const keepLands = () => stored('readwrite', s => s.put(F.lands.map(d => d.handle), 'lands')), exact = async (dir, name) => { try { return await dir.getFileHandle(name); } catch (e) { return null; } };
  const within = async function* (dir) { for await (const h of dir.values()) if (h.kind === 'directory') yield h; };
  // The folder with a landscape's files: the chosen folder itself, one in it, or one in its Landscapes folder. By the terrain file, as a link may have another name than its folder.
  async function landIn(dir, name) {
    const file = name + '.trn', all = await sub(dir, 'Landscapes'); if (await exact(dir, file)) return dir;
    for (const d of [dir, all]) { const l = d && await sub(d, name); if (l && await sub(l, file, 'file')) return l; }
    for (const d of [dir, all]) if (d) for await (const l of within(d)) if (await exact(l, file)) return l; return null;
  }
  // The names of the landscapes in a chosen folder
  async function namesIn(dir) {
    const out = [], own = async d => { try { for await (const h of d.values()) if (h.kind === 'file' && /\.trn$/i.test(h.name)) out.push(h.name.slice(0, -4)); } catch (e) { } };
    await own(dir); if (out.length) return out; const all = await sub(dir, 'Landscapes');
    for (const d of [dir, all]) if (d) for await (const l of within(d)) await own(l); return out;
  }
  F.landscapes = async function () {
    const c = F.dir('condor'), all = c && await sub(c, 'Landscapes'), out = new Set(); if (all) for await (const h of within(all)) out.add(h.name);
    for (const d of F.lands) if (d.open) try { for (const n of await namesIn(d.handle)) out.add(n); } catch (e) { } return [...out].sort((a, b) => a.localeCompare(b));
  };
  F.landscape = async function (name) {
    const c = F.dir('condor'), all = c && await sub(c, 'Landscapes'); let dir = all && await sub(all, name);
    if (!dir || !await sub(dir, name + '.trn', 'file')) for (const d of F.lands) if (d.open) try { const found = await landIn(d.handle, name); if (found) { dir = found; break; } } catch (e) { /* the drive is not connected */ }
    if (!dir) return null;
    const a = await sub(dir, name + '.air', 'file'), t = await sub(dir, name + '.trn', 'file'), p = await sub(dir, name + '.apt', 'file'); return { air: a && await a.getFile(), trn: t && await t.getFile(), apt: p && await p.getFile() };
  };
  // Adds a folder with linked landscapes. With a name, that landscape has to be in it.
  F.addLands = async function (name) {
    let h; try { h = await window.showDirectoryPicker({ id: 'landscapes', mode: 'read' }); } catch (e) { if (e.name === 'AbortError') return false; throw e; }
    const names = await namesIn(h); if (!names.length) throw new Error(T`No landscapes were found in "${h.name}". Choose the real folder on the other drive, not the link in Condor's folder.`);
    if (name && !await landIn(h, name)) throw new Error(T`${name} is not in "${h.name}". It has: ${names.join(', ')}.`);
    for (const d of F.lands) if (await d.handle.isSameEntry(h)) { d.open = true; return true; }
    F.lands.push({ handle: h, open: true }); await keepLands(); return true;
  };
  F.dropLands = async function (d) { F.lands = F.lands.filter(x => x !== d); await keepLands(); };
  // Where a task is in the flight plans folder. folder and file are what is remembered, where is what is shown.
  const place = path => { const d = F.dir('tasks').name, up = path.slice(0, -1); return { folder: [d, ...up].join('/'), file: [d, ...path].join('/'), where: up.length ? up.join(' / ') : d }; };
  F.placeOf = async function (h) { const d = F.dir('tasks'); let path = null; if (d && h) try { path = await d.resolve(h); } catch (e) { } if (!path || !path.length) return null; const p = place(path); return { ...p, name: p.where }; };
  F.tasks = async function () {
    const out = [], walk = async (dir, path, deep) => { for await (const h of dir.values()) { if (h.kind === 'directory') { if (deep < 4) await walk(h, [...path, h.name], deep + 1); } else if (/\.fpl$/i.test(h.name)) out.push({ handle: h, name: h.name, ...place([...path, h.name]), time: (await h.getFile()).lastModified }); } };
    const d = F.dir('tasks'); if (d) await walk(d, [], 0); return out.sort((a, b) => b.time - a.time);
  };
  F.write = async function (handle, data) { if (await F.inCondor(handle)) throw new Error(T('This file is in your Condor folder, which this page never changes.')); if (!await allowed(handle, 'readwrite', true)) throw new Error(T('The browser did not get permission to change the file.')); const w = await handle.createWritable(); await w.write(data); await w.close(); };
  F.download = function (name, data) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); };

  // Templates: in the chosen folder, or else in this browser
  const box = { all() { try { return JSON.parse(localStorage.getItem('tc-templates') || '{}'); } catch (e) { return {}; } }, put(v) { localStorage.setItem('tc-templates', JSON.stringify(v)); } };
  const byName = (a, b) => a.localeCompare(b);
  F.templates = async function () { const d = F.dir('templates'); if (!d) return Object.keys(box.all()).sort(byName); const out = []; for await (const h of d.values()) if (h.kind === 'file' && /\.txt$/i.test(h.name)) out.push(h.name.slice(0, -4)); return out.sort(byName); };
  F.readTemplate = async function (name) { const d = F.dir('templates'); if (!d) return box.all()[name]; const h = await sub(d, name + '.txt', 'file'); return h ? TC.text(new Uint8Array(await (await h.getFile()).arrayBuffer())) : undefined; };
  F.saveTemplate = async function (name, text) { const d = F.dir('templates'); if (d && await F.inCondor(d)) throw new Error(T('The templates folder is inside your Condor folder, which this page never changes.')); if (!d) { const v = box.all(); v[name] = text; box.put(v); return; } const h = await sub(d, name + '.txt', 'file') || await d.getFileHandle(name + '.txt', { create: true }); const w = await h.createWritable(); await w.write(text); await w.close(); };
})();
