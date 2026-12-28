// The checks. Each finding: {level: error | warn | note | ok, group, title, text, edits, fixLabel, at: [x, y]}
(function () {
  const km = m => (m / 1000).toFixed(1), num = v => Math.round(v).toLocaleString('en-GB').replace(/,/g, '\u00a0');
  TC.placeName = (fpl, i) => (i === 0 ? 'Take-off' : i === 1 ? 'Start' : i === fpl.last ? 'Finish' : 'TP ' + (i - 1)) + ' (' + fpl.points[i].name + ')';
  const short = (fpl, i) => i === 0 ? 'Take-off' : i === 1 ? 'Start' : i === fpl.last ? 'Finish' : 'TP ' + (i - 1);
  TC.shortName = short;
  const REACH = 40000;         // how far around the task a way around airspace is looked for
  TC.reach = function (fpl, extra = REACH) {
    const b = TC.bounds(fpl.points.flatMap(p => { const r = Math.max(p.radius, p.width || 0, 0); return [[p.x - r, p.y - r], [p.x + r, p.y + r]]; })); return [b[0] - extra, b[1] - extra, b[2] + extra, b[3] + extra];
  };
  // Room between the ground and the lowest airspace at a place. Infinity: no airspace above it.
  TC.roomAt = function (air, terrain, x, y) {
    const g = terrain.ground(x, y); let room = Infinity, by = null;
    for (const a of air) if (TC.covers(a, x, y) && TC.topAt(a, g) > g) { const r = TC.floorAt(a, g) - g; if (r < room) { room = r; by = a; } }
    return { room, by, ground: g };
  };

  // The room everywhere around the task, on a grid
  TC.roomGrid = function (fpl, air, terrain) {
    const want = TC.reach(fpl), b = [Math.max(0, want[0]), Math.max(0, want[1]), Math.min(terrain.width, want[2]), Math.min(terrain.height, want[3])];
    const cell = Math.max(180, Math.ceil(Math.max(b[2] - b[0], b[3] - b[1]) / 1100 / 90) * 90), w = Math.max(1, Math.ceil((b[2] - b[0]) / cell)), h = Math.max(1, Math.ceil((b[3] - b[1]) / cell));
    const g = { x0: b[0], y0: b[1], cell, w, h, room: new Float32Array(w * h).fill(Infinity) }, ground = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) ground[j * w + i] = terrain.ground(b[0] + (i + 0.5) * cell, b[1] + (j + 0.5) * cell);
    for (const a of air) {
      const P = a.points; if (P.length < 3 || a.box[0] > b[2] || a.box[2] < b[0] || a.box[1] > b[3] || a.box[3] < b[1]) continue;
      const j0 = Math.max(0, Math.floor((a.box[1] - b[1]) / cell - 0.5)), j1 = Math.min(h - 1, Math.ceil((a.box[3] - b[1]) / cell - 0.5));
      for (let j = j0; j <= j1; j++) {
        const y = b[1] + (j + 0.5) * cell, cut = [];
        for (let k = 0, m = P.length - 1; k < P.length; m = k++) if ((P[k][1] > y) !== (P[m][1] > y)) cut.push((P[m][0] - P[k][0]) * (y - P[k][1]) / (P[m][1] - P[k][1]) + P[k][0]);
        cut.sort((p, q) => p - q);
        for (let k = 0; k + 1 < cut.length; k += 2) for (let i = Math.max(0, Math.ceil((cut[k] - b[0]) / cell - 0.5)), e = Math.min(w - 1, Math.floor((cut[k + 1] - b[0]) / cell - 0.5)); i <= e; i++) {
          const o = j * w + i; if (TC.topAt(a, ground[o]) > ground[o]) g.room[o] = Math.min(g.room[o], TC.floorAt(a, ground[o]) - ground[o]);
        }
      }
    }
    return g;
  };
  // Areas joined together where there is enough room: a number for each cell, 0 where there is not
  TC.areas = function (g, least) {
    const { w, h, room } = g, area = new Int32Array(w * h), stack = new Int32Array(w * h); let n = 0;
    for (let s = 0; s < w * h; s++) {
      if (area[s] || room[s] < least) continue; let top = 0; stack[top++] = s; area[s] = ++n;
      while (top) { const o = stack[--top], i = o % w; for (const q of [i > 0 ? o - 1 : -1, i < w - 1 ? o + 1 : -1, o - w, o + w]) if (q >= 0 && q < w * h && !area[q] && room[q] >= least) { area[q] = n; stack[top++] = q; } }
    }
    return area;
  };
  // Which areas a sector touches, and how much of it has too little room
  TC.sectorAreas = function (g, area, s) {
    const set = new Set(); let all = 0, shut = 0; const c = g.cell, at = (x, y) => Math.max(0, Math.min(g.h - 1, Math.floor((y - g.y0) / c))) * g.w + Math.max(0, Math.min(g.w - 1, Math.floor((x - g.x0) / c)));
    for (let j = Math.max(0, Math.floor((s.y - s.radius - g.y0) / c)); j <= Math.min(g.h - 1, (s.y + s.radius - g.y0) / c); j++) for (let i = Math.max(0, Math.floor((s.x - s.radius - g.x0) / c)); i <= Math.min(g.w - 1, (s.x + s.radius - g.x0) / c); i++) {
      if (!TC.inSector(s, g.x0 + (i + 0.5) * c, g.y0 + (j + 0.5) * c)) continue; const n = area[j * g.w + i]; all++; if (n) set.add(n); else shut++;
    }
    if (!all) { const n = area[at(s.x, s.y)]; all = 1; if (n) set.add(n); else shut = 1; }
    return { set, shut: shut / all };
  };

  // Along the straight lines of the task: ground and room at every step
  TC.alongTask = function (fpl, air, terrain) {
    const P = fpl.points, total = P.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - P[i].x, p.y - P[i].y), 0), step = Math.max(90, total / 4000), out = { rows: [], marks: [0], total: 0 };
    for (let i = 0; i < fpl.last; i++) {
      const a = P[i], b = P[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(len / step)), near = air.filter(s => s.box[0] <= Math.max(a.x, b.x) && s.box[2] >= Math.min(a.x, b.x) && s.box[1] <= Math.max(a.y, b.y) && s.box[3] >= Math.min(a.y, b.y));
      for (let k = i ? 1 : 0; k <= n; k++) {
        const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n, ground = terrain.ground(x, y), over = near.filter(s => TC.covers(s, x, y) && TC.topAt(s, ground) > ground); let room = Infinity, by = null;
        for (const s of over) { const r = TC.floorAt(s, ground) - ground; if (r < room) { room = r; by = s; } }
        out.rows.push({ d: out.total + len * k / n, leg: i, x, y, ground, over, room, by });
      }
      out.total += len; out.marks.push(out.total);
    }
    return out;
  };

  // The release: where, how high above the ground, and the weather there
  TC.release = function (fpl, terrain) {
    const p = fpl.points[0]; if (fpl.startType === 1) return null;
    const ground = terrain ? terrain.ground(p.x, p.y) : p.z; return { x: p.x, y: p.y, ground, above: fpl.startHeight, altitude: ground + fpl.startHeight, weather: fpl.weather && TC.weatherAt(fpl.weather, p.x, p.y) };
  };

  TC.checkRelease = function (fpl, t, terrain, air) {
    const out = [], group = 'Release and cloud', add = (level, title, text, more) => out.push({ level, group, title, text, ...more }), r = TC.release(fpl, terrain), margin = TC.setting(t, 'Check.CloudMargin');
    if (!r) { add('note', 'Winch launch: release not checked', 'The release height of a winch launch is not in the task file.'); return out; }
    const at = [r.x, r.y], lowest = TC.setting(t, 'Check.MinReleaseHeight'), rule = t.rules.find(q => q.key === 'StartHeight'), field = fpl.find('StartHeight')[0];
    // A button for another release height. It says so when the template wants something else.
    const height = (word, v) => {
      const off = rule && (rule.op === '=' ? v !== +rule.value : rule.op === '<' ? v > +rule.value : v < +rule.value);
      return field ? [{ label: `${word} release to ${num(v)} m`, title: `${num(v)} m above the ground, ${num(r.ground + v)} m above sea level` + (off ? '. The template asks for another height' : ''), edits: [{ key: 'StartHeight', section: field.section, value: String(v) }] }] : [];
    };
    if (r.above < lowest) add('warn', 'Release is too low', `${num(r.above)} m above the ground. Wanted: at least ${num(lowest)} m.${r.weather && !r.weather.blue && r.ground + lowest > r.weather.base - margin ? ` At ${num(lowest)} m it would be too close to the clouds, so it also needs a weather zone with higher clouds.` : ''}`, { at, fixes: height('Raise', lowest) });
    else add('ok', 'Release is high enough', `${num(r.above)} m above the ground.`, { at });
    if (air && terrain) {
      const far = TC.setting(t, 'Check.ReleaseDistance') * 1000, high = TC.setting(t, 'Check.ReleaseHeight'), inside = [], near = [];
      for (const a of air) {
        const d = TC.covers(a, r.x, r.y) ? 0 : TC.nearest(a.points, r.x, r.y), away = d ? d.d : 0; if (away > far) continue;
        const g = d ? terrain.ground(d.x, d.y) : r.ground, low = TC.floorAt(a, g), top = TC.topAt(a, g); if (top <= g) continue;
        if (!d && r.altitude >= low && r.altitude < top) inside.push({ a, away }); else if (low <= r.altitude + high && top >= r.altitude - high) near.push({ a, away });
      }
      const line = ({ a, away }) => `${a.name || a.cls} (${a.cls}), ${TC.levelText(a.low)} to ${TC.levelText(a.high)}${away ? `, ${km(away)} km away` : ', above or below the release'}`;
      const off = list => { const can = list.filter(q => !q.a.penalty), one = (l, label) => ({ label, title: 'Disables it in this task, everywhere on the map', change: f => f.disable(l.map(q => q.a.index)) }); return [...can.map(q => one([q], `Disable ${q.a.name || q.a.cls}`)), ...(can.length > 1 ? [one(can, `Disable all ${can.length}`)] : [])]; };
      const how = list => (list.some(q => q.a.penalty) ? ' A penalty zone can only be changed in Condor.' : '') + (list.some(q => !q.a.penalty) ? ' Disabling airspace counts for the whole task.' : '');
      near.sort((p, q) => p.away - q.away);
      if (inside.length) add('error', 'Release is inside airspace', `The release is at ${num(r.altitude)} m.${how(inside)}`, { at, list: inside.map(q => line(q).replace(', above or below the release', '')), fixes: off(inside) });
      if (near.length) add('warn', 'Airspace close to the release', `Within ${km(far)} km, at or near the release height of ${num(r.altitude)} m.${how(near)}`, { at, list: near.map(line), fixes: off(near) });
      if (!inside.length && !near.length) add('ok', 'Release is clear of airspace', `Released at ${num(r.altitude)} m: ${num(r.above)} m above ground of ${num(r.ground)} m. No airspace near that height within ${km(far)} km.`, { at });
    }
    if (!r.weather) { add('note', 'Cloud base not checked', 'No weather was found in this task.'); return out; }
    const w = r.weather, room = base => base - margin - r.ground, lower = base => { const v = Math.max(lowest, Math.floor(room(base) / 50) * 50); return v <= room(base) && v < r.above ? height('Lower', v) : []; };
    const sectors = Array.from({ length: fpl.last }, (_, i) => TC.sectorOf(fpl, i + 1)), z = TC.releaseZone(fpl.weather, r.x, r.y, r.altitude + margin, sectors, fpl.startType === 2 ? sectors.slice(0, 1) : []);
    const lift = () => typeof z === 'object' ? [{ label: `Add weather zone with cloud base ${num(TC.cloudOf(z).base)} m`, title: `${+km(z.points[2][0] - z.points[0][0])} by ${+km(z.points[2][0] - z.points[0][0])} km around the release, ${z.temp} °C, dew point ${z.dew} °C. Moderate thermals with low variation, slight turbulence, no cloud base variation, wind as in the base weather`, change: f => f.addZone(z) }] : [];
    const released = `Released at ${num(r.altitude)} m: ground ${num(r.ground)} m plus ${num(r.above)} m`, where = w.parts.length > 1 ? `average of the zones ${w.name}` : w.name === 'Base' ? 'base weather' : `weather zone ${w.name}`;
    if (w.blue) add('ok', 'Blue thermals at the release', `The inversion (${num(w.inversion)} m) is below cloud base (${num(w.base)} m), so there are no clouds (${where}).`, { at });
    else if (r.altitude > w.base - margin) {
      const fixes = [...lower(w.base), ...lift()], down = lower(w.base).length, tail = (down ? '' : ` It cannot be lowered enough: at least ${num(lowest)} m above the ground is wanted.`) + (typeof z === 'object' ? '' : ` A weather zone cannot be added: ${z}.`);
      add(r.altitude >= w.base ? 'error' : 'warn', r.altitude >= w.base ? 'Release is potentially in cloud' : 'Release is close to cloud base', `${released}, cloud base at about ${num(w.base)} m (${where}). At least ${num(margin)} m below cloud is wanted.${tail}`, { at, fixes });
    } else add('ok', 'Release is below cloud', `${released}, cloud base at about ${num(w.base)} m (${where}).`, { at });
    if (w.parts.length > 1) { const low = w.parts.filter(p => !p.blue && r.altitude > p.base - margin).sort((a, b) => a.base - b.base)[0]; if (low && (w.blue || r.altitude <= w.base - margin)) add('note', 'One of the overlapping zones has lower clouds', `On its own, ${low.name} has a cloud base of about ${num(low.base)} m. The average is fine, but some clouds may be lower.`, { at, fixes: lower(low.base) }); }
    if (fpl.num('RandomizeWeatherOnEachFlight', undefined, 0) === 1) add('note', 'The weather changes on each flight', 'Condor will vary the weather, so the cloud base can differ from the one worked out here.');
    return out;
  };

  TC.checkRoom = function (fpl, t, terrain, air, grid, along) {
    const out = [], group = 'Airspace', least = TC.setting(t, 'Check.MinRoom'), add = (level, title, text, more) => out.push({ level, group, title, text, ...more });
    const area = TC.areas(grid, least), sect = fpl.points.map((_, i) => i ? TC.sectorOf(fpl, i) : null), S = sect.map(s => s && TC.sectorAreas(grid, area, s)), legBad = new Set(), at = i => [fpl.points[i].x, fpl.points[i].y];
    const meet = (a, b) => new Set([...a].filter(n => b.has(n)));
    const name = r => r.by ? `${r.by.name || r.by.cls} (${r.by.cls}, from ${TC.levelText(r.by.low)})` : '';
    // Take-off to start
    const p0 = fpl.points[0], r0 = TC.roomAt(air, terrain, p0.x, p0.y), first = TC.sectorAreas(grid, area, { x: p0.x, y: p0.y, radius: 1, half: Math.PI }).set;
    if (r0.room < least) add('warn', `${short(fpl, 0)}: only ${num(r0.room)} m of room`, `Between ground and ${name(r0)}. Wanted: ${num(least)} m.`, { at: at(0) });
    else if (first.size && S[1].set.size && !meet(first, S[1].set).size) { legBad.add(0); add('error', 'Take-off to start: no way around airspace', `Every way within 40 km of the task crosses an area with less than ${num(least)} m between ground and airspace.`, { leg: 0 }); }
    // Then sector by sector, staying in areas that can be reached from the one before
    let now = null, clear = 0;
    for (let i = 1; i < fpl.count; i++) {
      const s = S[i], r = TC.roomAt(air, terrain, fpl.points[i].x, fpl.points[i].y);
      if (!s.set.size) { add('error', `${TC.placeName(fpl, i)}: not enough room`, `Less than ${num(least)} m between ground and airspace everywhere in the sector${r.room < least ? `. In its centre ${num(r.room)} m, below ${name(r)}` : ''}.`, { at: at(i) }); continue; }
      const next = now ? meet(now, s.set) : s.set;
      if (!next.size) { legBad.add(i - 1); add('error', `${short(fpl, i - 1)} to ${short(fpl, i)}: no way around airspace`, `Every way within 40 km of the task crosses an area with less than ${num(least)} m between ground and airspace.`, { leg: i - 1 }); now = s.set; } else now = next;
      if (s.shut > 0.005) add('note', `${TC.placeName(fpl, i)}: part of the sector has little room`, `${Math.max(1, Math.round(s.shut * 100))}% of the sector has less than ${num(least)} m between ground and airspace. The rest is open and can be reached.`, { at: at(i) }); else clear++;
      if (sect[i].guessed) add('note', `${TC.placeName(fpl, i)}: special sector direction`, 'This sector does not use the usual symmetrical direction. It is checked as if it did.', { at: at(i) });
    }
    if (clear === fpl.last) add('ok', 'Turnpoints have enough room', `At least ${num(least)} m between ground and airspace in every sector.`);
    // The straight lines
    let warned = 0;
    for (let leg = 0; leg < fpl.last; leg++) {
      const runs = []; let run = null;
      for (const r of along.rows) { if (r.leg !== leg) continue; if (r.room < least) { if (!run) runs.push(run = { a: r.d, b: r.d, min: r, names: new Set() }); run.b = r.d; if (r.room < run.min.room) run.min = r; run.names.add(r.by.name || r.by.cls); } else run = null; }
      if (!runs.length) continue; warned++; if (legBad.has(leg)) continue;
      const worst = runs.reduce((p, q) => q.min.room < p.min.room ? q : p), from = along.marks[leg], names = [...new Set(runs.flatMap(q => [...q.names]))];
      add('warn', `${short(fpl, leg)} to ${short(fpl, leg + 1)}: airspace on the straight line`, `Less than ${num(least)} m of room at ${runs.slice(0, 3).map(q => `${km(q.a - from)}–${km(q.b - from)} km`).join(', ')}${runs.length > 3 ? ` and ${runs.length - 3} more` : ''}. Least: ${num(worst.min.room)} m, below ${name(worst.min)}.${names.length > 1 ? ' Also: ' + names.filter(n => n !== (worst.min.by.name || worst.min.by.cls)).slice(0, 4).join(', ') + '.' : ''} ${(leg ? S[leg].set.size : first.size) && S[leg + 1].set.size ? 'Pilots can fly around it.' : ''}`, { at: [worst.min.x, worst.min.y], leg });
    }
    if (!warned && !legBad.size) add('ok', 'Legs have enough room', `At least ${num(least)} m between ground and airspace along every straight line.`);
    if (fpl.points.some(p => p.x < 0 || p.y < 0 || p.x > terrain.width || p.y > terrain.height)) add('error', 'A turnpoint is outside the landscape', 'Check that the task and the landscape belong together.');
    return out;
  };

  // Where an airstart releases, compared with the start
  TC.checkAirstart = function (fpl, t, terrain) {
    const out = [], group = 'Release and start'; if (fpl.startType !== 2) return out;
    const add = (level, title, text) => out.push({ level, group, title, text, at: [a.x, a.y] }), [a, b, c] = fpl.points, on = k => TC.setting(t, k) !== 0;
    if (on('Check.ReleaseBehindStart') && c) {
      const same = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0;
      add(same ? 'warn' : 'ok', same ? 'Release is on the side of the first leg' : 'Release is behind the start line', same ? 'Pilots could fly through the release area, and its weather zone, during the task. Move the release to the other side of the start line.' : 'It is on the other side of the start line than the first leg.');
    }
    const d = Math.hypot(a.x - b.x, a.y - b.y) / 1000, low = TC.setting(t, 'Check.ReleaseMin'), high = TC.setting(t, 'Check.ReleaseMax');
    add(d < low || d > high ? 'warn' : 'ok', d < low ? 'Release is too close to the start' : d > high ? 'Release is too far from the start' : 'Release is a good distance from the start', `${d.toFixed(1)} km. Wanted: ${low} to ${high} km.`);
    // The release's own zone: one that the release needs to be out of cloud
    const w = fpl.weather, r = TC.release(fpl, terrain), margin = TC.setting(t, 'Check.CloudMargin');
    if (on('Check.ReleaseZoneOffStart') && w) {
      const s = TC.sectorOf(fpl, 1), time = 3600 * (fpl.num('StartTimeWindow', undefined, 0) + fpl.num('RaceStartDelay', undefined, 0) + 0.5), high = x => !x.blue && r.altitude <= x.base - margin;
      const own = w.zones.filter(z => TC.zoneWeight(z, a.x, a.y) > 0 && TC.cloudOf(z).base > TC.cloudOf(w.base).base && !high(TC.weatherAt({ base: w.base, zones: w.zones.filter(q => q !== z) }, a.x, a.y)) && !TC.weatherAt({ base: w.base, zones: w.zones.filter(q => q !== z) }, a.x, a.y).blue);
      const over = own.filter(z => TC.zoneTouches(z, s, time));
      if (over.length) add('warn', 'Release weather zone reaches the start sector', `Weather zone ${over.map(z => z.name).join(', ')}, border included, touches the start sector, so pilots could use its higher clouds before the start. Make it smaller or move the release further away.`);
      else if (own.length) add('ok', 'Release weather zone is clear of the start sector', `Weather zone ${own.map(z => z.name).join(', ')}, border included.`);
    }
    return out;
  };

  // How long the task can be flown after its start time, in seconds
  TC.flownFor = function (fpl, t) {
    const P = fpl.points, km = P.slice(2).reduce((s, p, i) => s + Math.hypot(p.x - P[i + 1].x, p.y - P[i + 1].y), 0) / 1000, h = k => Math.max(0, fpl.num(k, undefined, 0));
    return 3600 * Math.min(12, h('StartTimeWindow') + h('RaceStartDelay') + Math.max(km / Math.max(20, TC.setting(t, 'Check.SlowSpeed')), fpl.aat ? h('AATTime') : 0));
  };
  // Potential rain: a zone with overdevelopment that touches a sector, its border and its movement included
  TC.checkRain = function (fpl, t) {
    const w = fpl.weather, out = [], group = 'Weather'; if (!w) return out;
    const limit = TC.setting(t, 'Check.MaxOverdevelopment'), time = TC.flownFor(fpl, t), start = fpl.num('StartTime', undefined, 0) * 60, wet = z => z.over > limit && !TC.cloudOf(z).blue;
    const clock = s => { const m = Math.round(start + s / 60) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }, percent = z => +z.over.toFixed(1) + '%', zones = w.zones.filter(wet);
    for (let i = 1; i < fpl.count; i++) {
      const s = TC.sectorOf(fpl, i), spots = TC.spotsOf(s), found = [];
      for (const z of zones) {
        const hit = TC.zoneTouches(z, s, time, spots), { from, to } = hit || {};
        if (hit) found.push(`Weather zone ${z.name}, overdevelopment ${percent(z)}, ` + (from === 0 && to >= time ? 'all the time' : from === 0 ? `until about ${clock(to)}` : to >= time ? `from about ${clock(from)}` : `from about ${clock(from)} to ${clock(to)}`));
      }
      if (wet(w.base) && spots.some(q => !w.zones.some(z => TC.zoneWeight(z, q[0], q[1]) >= 1))) found.push(`Base weather, overdevelopment ${percent(w.base)}`);
      if (found.length) out.push({ level: 'warn', group, title: `Potential rain on ${TC.placeName(fpl, i)}`, text: found.join('. ') + '.', at: [s.x, s.y] });
    }
    const minutes = Math.round(time / 60), span = `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
    if (!out.length) out.push({ level: 'ok', group, title: 'No turnpoints in rain', text: `No weather with overdevelopment above ${limit}% touches a sector from ${clock(0)} to ${clock(time)}.` });
    else out.push({ level: 'note', group, title: `Rain checked from ${clock(0)} to ${clock(time)}`, text: `Moving zones are followed for ${span}: the start window and delay, and the time for ${fpl.aat ? 'the AAT' : `the task at ${TC.setting(t, 'Check.SlowSpeed')} km/h`}.` });
    return out;
  };

  TC.checkTemplate = function (fpl, t) {
    const { wrong, missing, checked } = TC.compare(t, fpl), out = [];
    for (const w of wrong) {
      const d = TC.describe(w.key, fpl.last), s = /^WeatherZone/.test(w.section) ? ` (${fpl.get('Name', w.section) || w.section})` : '';
      out.push({ level: 'error', group: 'Template', title: (/^TP/.test(w.key) && d.group !== 'Single turnpoints' ? d.group + ': ' : '') + d.label + s, now: TC.show(d, w.value), wanted: { '=': '', '<': 'at most ', '>': 'at least ' }[w.rule.op] + TC.show(d, w.wanted), key: w.key, edits: [{ key: w.key, section: w.section, value: w.wanted }], fixLabel: 'Fix' });
    }
    if (missing.length) out.push({ level: 'note', group: 'Template', title: `${missing.length} ${missing.length === 1 ? 'setting is' : 'settings are'} not in this task`, text: missing.map(k => TC.describe(k, fpl.last).label + ' (' + k + ')').slice(0, 8).join(', ') + (missing.length > 8 ? ' and more' : '') });
    if (!wrong.length) out.push({ level: 'ok', group: 'Template', title: 'All settings match the template', text: `${checked} settings checked.` });
    if (!t.rules.some(r => r.key === 'TPHeight1')) out.push({ level: 'note', group: 'Template', title: 'No limit for the start altitude', text: `This task allows starts up to ${num(fpl.points[1].height)} m. Add "Maximum altitude" for the start to the template to check it.` });
    return out;
  };
})();
