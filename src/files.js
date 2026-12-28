// Folders and files. In Chrome and Edge the folders are chosen once and remembered; other browsers open and download single files.
(function () {
  const F = TC.files = { can: !!window.showDirectoryPicker, dirs: {} };
  F.KINDS = {
    condor: { name: 'Condor', mode: 'read', what: 'Where Condor is installed, such as C:\\Condor3. Only read: airspace and terrain of each landscape.' },
    tasks: { name: 'Flight plans', mode: 'readwrite', what: 'Your task files, such as Documents\\Condor3\\FlightPlans. "Fix" saves here.' },
    templates: { name: 'Templates', mode: 'readwrite', what: 'Any folder you like. Every .txt file in it is offered as a template.' }
  };
  const base = new Promise(done => { try { const q = indexedDB.open('task-checker', 1); q.onupgradeneeded = () => q.result.createObjectStore('folders'); q.onsuccess = () => done(q.result); q.onerror = q.onblocked = () => done(null); } catch (e) { done(null); } });
  const stored = async (mode, act) => { const db = await base; return db && new Promise(done => { try { const q = act(db.transaction('folders', mode).objectStore('folders')); q.onsuccess = () => done(q.result); q.onerror = () => done(null); } catch (e) { done(null); } }); };
  const allowed = async (h, mode, ask) => { const how = { mode }; if (await h.queryPermission(how) === 'granted') return true; if (!ask) return false; try { return await h.requestPermission(how) === 'granted'; } catch (e) { return false; } };
  F.allowed = allowed;
  F.start = async function () { if (!F.can) return; for (const k in F.KINDS) { const h = await stored('readonly', s => s.get(k)); if (h) F.dirs[k] = { handle: h, open: await allowed(h, F.KINDS[k].mode, false) }; } };
  F.waiting = () => Object.keys(F.dirs).filter(k => !F.dirs[k].open);
  F.askAll = async function () { for (const k of F.waiting()) F.dirs[k].open = await allowed(F.dirs[k].handle, F.KINDS[k].mode, true); };
  F.choose = async function (k) {
    let h; try { h = await window.showDirectoryPicker({ id: k, mode: F.KINDS[k].mode }); } catch (e) { if (e.name === 'AbortError') return false; throw e; }
    if (k === 'condor' && !await sub(h, 'Landscapes')) throw new Error(`"${h.name}" has no Landscapes folder in it. Choose the folder where Condor is installed.`);
    F.dirs[k] = { handle: h, open: true }; await stored('readwrite', s => s.put(h, k)); return true;
  };
  F.dir = k => F.dirs[k] && F.dirs[k].open ? F.dirs[k].handle : null;
  // By name, whatever the capitals
  async function sub(dir, name, kind = 'directory') {
    try { return kind === 'file' ? await dir.getFileHandle(name) : await dir.getDirectoryHandle(name); } catch (e) { }
    for await (const h of dir.values()) if (h.kind === kind && h.name.toLowerCase() === name.toLowerCase()) return h; return null;
  }
  F.landscape = async function (name) {
    const c = F.dir('condor'), all = c && await sub(c, 'Landscapes'), dir = all && await sub(all, name); if (!dir) return null;
    const a = await sub(dir, name + '.air', 'file'), t = await sub(dir, name + '.trn', 'file'); return { air: a && await a.getFile(), trn: t && await t.getFile() };
  };
  F.tasks = async function () {
    const out = [], walk = async (dir, path, deep) => { for await (const h of dir.values()) { if (h.kind === 'directory') { if (deep < 4) await walk(h, path + h.name + ' / ', deep + 1); } else if (/\.fpl$/i.test(h.name)) out.push({ handle: h, name: h.name, path, time: (await h.getFile()).lastModified }); } };
    const d = F.dir('tasks'); if (d) await walk(d, '', 0); return out.sort((a, b) => b.time - a.time);
  };
  F.write = async function (handle, data) { if (!await allowed(handle, 'readwrite', true)) throw new Error('The browser did not get permission to change the file.'); const w = await handle.createWritable(); await w.write(data); await w.close(); };
  F.download = function (name, data) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); };

  // Templates: in the chosen folder, or else in this browser
  const box = { all() { try { return JSON.parse(localStorage.getItem('tc-templates') || '{}'); } catch (e) { return {}; } }, put(v) { localStorage.setItem('tc-templates', JSON.stringify(v)); } };
  const byName = (a, b) => a.localeCompare(b);
  F.templates = async function () { const d = F.dir('templates'); if (!d) return Object.keys(box.all()).sort(byName); const out = []; for await (const h of d.values()) if (h.kind === 'file' && /\.txt$/i.test(h.name)) out.push(h.name.slice(0, -4)); return out.sort(byName); };
  F.readTemplate = async function (name) { const d = F.dir('templates'); if (!d) return box.all()[name]; const h = await sub(d, name + '.txt', 'file'); return h ? TC.text(new Uint8Array(await (await h.getFile()).arrayBuffer())) : undefined; };
  F.saveTemplate = async function (name, text) { const d = F.dir('templates'); if (!d) { const v = box.all(); v[name] = text; box.put(v); return; } const h = await sub(d, name + '.txt', 'file') || await d.getFileHandle(name + '.txt', { create: true }); const w = await h.createWritable(); await w.write(text); await w.close(); };
})();
