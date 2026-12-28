// The checks. Each finding: {level: error | warn | note | ok, group, title, text, edits, fixLabel, at: [x, y]}
(function () {
  const T = TC.T;
  const km = TC.km, num = v => Math.round(v).toLocaleString('en-GB').replace(/,/g, '\u00a0');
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
    for (const a of air) if (TC.covers(a, x, y)) { const r = TC.shutFrom(a, x, y, g) - g; if (r < room) { room = r; by = a; } }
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
          const o = j * w + i; g.room[o] = Math.min(g.room[o], TC.shutFrom(a, b[0] + (i + 0.5) * cell, y, ground[o]) - ground[o]);
        }
      }
    }
    return g;
  };
  // The patches of airspace down to the ground that a straight line of the task crosses: 1 for each of their cells
  TC.crossed = function (g, along) {
    const { w, h, room, cell } = g, out = new Uint8Array(w * h), stack = [], take = o => { if (!out[o] && room[o] < 1) { out[o] = 1; stack.push(o); } };
    for (const r of along.rows) { const i = Math.floor((r.x - g.x0) / cell), j = Math.floor((r.y - g.y0) / cell); if (i >= 0 && j >= 0 && i < w && j < h) take(j * w + i); }
    while (stack.length) { const o = stack.pop(), i = o % w; if (i > 0) take(o - 1); if (i < w - 1) take(o + 1); if (o >= w) take(o - w); if (o < w * (h - 1)) take(o + w); }
    return out;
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
        for (const s of over) { if (s.free) continue; const r = TC.shutFrom(s, x, y, ground) - ground; if (r < room) { room = r; by = s; } }
        out.rows.push({ d: out.total + len * k / n, leg: i, x, y, ground, over, room, by });
      }
      out.total += len; out.marks.push(out.total);
    }
    return out;
  };

  // Where an active wave airspace opens other airspace: at the release, along the lines and in the sectors -> [[airspace, wave airspace]]
  TC.waveOpens = function (fpl, air, terrain, along) {
    const found = new Map(), some = air.filter(a => a.waves && a.waves.length); if (!some.length) return [];
    const look = (x, y, ground, list) => { for (const a of list) if (TC.covers(a, x, y)) for (const w of TC.openedBy(a, x, y, ground)) found.set(a.index + ' ' + w.index, [a, w]); };
    for (const r of along.rows) look(r.x, r.y, r.ground, r.over.filter(a => a.waves && a.waves.length));
    for (let i = 1; i < fpl.count; i++) { const s = TC.sectorOf(fpl, i), n = 12; for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) { const x = s.x + s.radius * j / n, y = s.y + s.radius * k / n; if (TC.inSector(s, x, y)) look(x, y, terrain.ground(x, y), some); } }
    const g = Math.min(...along.rows.map(r => r.ground)), low = TC.lowFirst(g); return [...found.values()].sort((p, q) => low(p[0], q[0]));
  };

  // The release: where, how high above the ground, and the weather there
  TC.release = function (fpl, terrain) {
    const p = fpl.points[0]; if (fpl.startType === 1) return null;
    const ground = terrain ? terrain.ground(p.x, p.y) : p.z; return { x: p.x, y: p.y, ground, above: fpl.startHeight, altitude: ground + fpl.startHeight, weather: fpl.weather && TC.weatherAt(fpl.weather, p.x, p.y) };
  };

  // Condor allows a release up to 1500 m above the ground. This page never sets more than this; a higher value that is in the task already may stay.
  TC.MAX_RELEASE = 1400; TC.CONDOR_RELEASE = 1500;
  // An airstart's height above the ground: 'high' and 'ground' (at or below it) are never saved, 'low' is less than the template wants
  // In whole metres, as shown: worked out from two altitudes, exactly 1500 m can come out a hair above it.
  TC.releaseState = (fpl, height, least, above = Math.round(height)) => fpl.startType !== 2 ? (above < least ? 'low' : 'ok') : above > TC.CONDOR_RELEASE ? 'high' : above <= 0 ? 'ground' : above < least ? 'low' : 'ok';
  // What the template says about a value: true when it fits
  TC.fits = (rule, v) => !rule || (rule.op === '=' ? v === +rule.value : rule.op === '<' ? v <= +rule.value : v >= +rule.value);
  // A button for another release height. It says so when the template wants something else.
  const heightFix = function (fpl, t, r, word, v) {
    const field = fpl.find('StartHeight')[0], off = !TC.fits(t.rules.find(q => q.key === 'StartHeight'), v); if (!field || v > TC.MAX_RELEASE) return [];
    return [{ label: T`${word} release to ${num(v)} m`, title: T`${num(v)} m above the ground, ${num(r.ground + v)} m above sea level` + (off ? T('. The template asks for another height') : ''), edits: [{ key: 'StartHeight', section: field.section, value: String(v) }] }];
  };

  // The same for the maximum start altitude. Only where it settles the matter: within the template, and as high above the ground as wanted. Otherwise `why` says what is in the way.
  const startFix = function (fpl, t, terrain, word, v) {
    const s = fpl.points[1], line = fpl.find('TPHeight1')[0], ground = terrain ? terrain.ground(s.x, s.y) : s.z, least = TC.setting(t, 'Check.MinStartHeight'), rule = t.rules.find(q => q.key === 'TPHeight1'); if (!line || s.type === 1) return { fixes: [], why: '' };
    const why = !TC.fits(rule, v) ? T`the template asks for ${{ '=': T('exactly'), '<': T('at most'), '>': T('at least') }[rule.op]} ${num(rule.value)} m` : v <= s.width ? T`the minimum start altitude is ${num(s.width)} m` : v - Math.round(ground) < Math.max(1, least) ? T`that is less than ${num(least)} m above the ground at the start` : '';
    return { why, fixes: why ? [] : [{ label: T`${word} start altitude to ${num(v)} m`, title: T`Maximum start altitude, ${num(v - ground)} m above the ground at the start`, edits: [{ key: 'TPHeight1', section: line.section, value: String(v) }] }] };
  };

  TC.checkRelease = function (fpl, t, terrain, air) {
    const out = [], group = 'Release and cloud', add = (level, title, text, more) => out.push({ level, group, title, text, ...more }), r = TC.release(fpl, terrain), margin = TC.setting(t, 'Check.CloudMargin');
    if (!r) { add('note', T('Winch launch: release not checked'), T('The release height of a winch launch is not in the task file.')); return out; }
    const at = [r.x, r.y], lowest = TC.setting(t, 'Check.MinReleaseHeight');
    const height = (word, v) => heightFix(fpl, t, r, word, v);
    const state = TC.releaseState(fpl, r.above, lowest), wanted = fpl.points[1].height + TC.setting(t, 'Check.ReleaseAboveStart');
    if (state === 'high') add('error', T('Release is too high above the ground'), T`${num(r.above)} m above the ground. Condor allows ${num(TC.CONDOR_RELEASE)} m.` + (fpl.points[1].type !== 1 && fpl.points[1].height < 10000 && r.ground + TC.MAX_RELEASE < wanted ? T` At ${num(TC.MAX_RELEASE)} m here it would be ${num(Math.abs(r.ground + TC.MAX_RELEASE - fpl.points[1].height))} m ${r.ground + TC.MAX_RELEASE < fpl.points[1].height ? T('below') : T('above')} the maximum start altitude, and at least ${num(TC.setting(t, 'Check.ReleaseAboveStart'))} m above is wanted. Higher ground is better.` : ''), { at, fixes: height(T('Lower'), TC.MAX_RELEASE) });
    else if (state === 'ground') add('error', T('Release is below the ground'), T`The ground here is at ${num(r.ground)} m, and the release at ${num(r.altitude)} m.`, { at, fixes: height(T('Raise'), lowest) });
    else if (state === 'low') add('warn', T('Release is too low'), T`${num(r.above)} m above the ground. Wanted: at least ${num(lowest)} m.${r.weather && !r.weather.blue && r.ground + lowest > r.weather.base - margin ? T` At ${num(lowest)} m it would be too close to the clouds, so it also needs a weather zone with higher clouds.` : ''}`, { at, fixes: height(T('Raise'), lowest) });
    else add('ok', T('Release is high enough'), T`${num(r.above)} m above the ground.`, { at });
    if (air && terrain) {
      const far = TC.setting(t, 'Check.ReleaseDistance') * 1000, high = TC.setting(t, 'Check.ReleaseHeight'), inside = [], near = [], opened = [];
      const close = (a, x, y) => TC.closedAt(a, x, y, terrain.ground(x, y)).some(([lo, hi]) => lo <= r.altitude + high && hi >= r.altitude - high);
      for (const a of air) {
        const d = TC.covers(a, r.x, r.y) ? 0 : TC.nearest(a.points, r.x, r.y), away = d ? d.d : 0; if (away > far) continue;
        if (a.waves && a.waves.length) {      // a wave airspace may open only a part of it, so look all around the release
          if (!d) { const shut = TC.closedAt(a, r.x, r.y, r.ground); if (shut.some(([lo, hi]) => r.altitude >= lo && r.altitude < hi)) { inside.push({ a, away }); continue; } const by = TC.openedBy(a, r.x, r.y, r.ground).filter(w => r.altitude >= TC.floorAt(w, r.ground) && r.altitude < TC.topAt(w, r.ground)); if (by.length && r.altitude >= TC.floorAt(a, r.ground) && r.altitude < TC.topAt(a, r.ground)) opened.push([a, by[0]]); }
          let least = Infinity; for (let i = -24; i <= 24; i++) for (let j = -24; j <= 24; j++) { const m = Math.hypot(i, j) * far / 24, x = r.x + i * far / 24, y = r.y + j * far / 24; if (m <= far && m < least && TC.covers(a, x, y) && close(a, x, y)) least = m; }
          if (d && away < least && close(a, d.x, d.y)) least = away; if (least < Infinity) near.push({ a, away: least }); continue;
        }
        const g = d ? terrain.ground(d.x, d.y) : r.ground, low = TC.floorAt(a, g), top = TC.topAt(a, g); if (top <= g) continue;
        if (!d && r.altitude >= low && r.altitude < top) inside.push({ a, away }); else if (low <= r.altitude + high && top >= r.altitude - high) near.push({ a, away });
      }
      const line = ({ a, away }) => T`${a.name || a.cls} (${a.cls}), ${TC.levelText(a.low)} to ${TC.levelText(a.high)}${away ? T`, ${km(away)} km away` : T(', above or below the release')}`;
      const off = list => { const can = list.filter(q => !q.a.penalty), one = (l, label) => ({ label, title: T('Disables it in this task, everywhere on the map'), change: f => f.disable(l.map(q => q.a.index)) }); return [...can.map(q => one([q], T`Disable ${q.a.name || q.a.cls}`)), ...(can.length > 1 ? [one(can, T`Disable all ${can.length}`)] : [])]; };
      const how = list => (list.some(q => q.a.penalty) ? T(' A penalty zone can only be changed in Condor.') : '') + (list.some(q => !q.a.penalty) ? T(' Disabling airspace counts for the whole task.') : '');
      const low = TC.lowFirst(r.ground); near.sort((p, q) => low(p.a, q.a)); inside.sort((p, q) => low(p.a, q.a)); opened.sort((p, q) => low(p[0], q[0]));
      if (inside.length) add('error', T('Release is inside airspace'), T`The release is at ${num(r.altitude)} m.${how(inside)}`, { at, list: inside.map(q => line(q).replace(T(', above or below the release'), '')), fixes: off(inside) });
      if (near.length) add('warn', T('Airspace close to the release'), T`Within ${km(far)} km, at or near the release height of ${num(r.altitude)} m.${how(near)}`, { at, list: near.map(line), fixes: off(near) });
      if (opened.length) add('note', T('Release is in airspace opened by wave airspace'), T`The release is at ${num(r.altitude)} m. Gliders may fly there because the wave airspace is active.`, { at, list: opened.map(([a, w]) => T`${a.name || a.cls} (${a.cls}), by ${w.name || w.cls} (${w.cls})`) });
      if (!inside.length && !near.length) add('ok', T('Release is clear of airspace'), T`Released at ${num(r.altitude)} m: ${num(r.above)} m above ground of ${num(r.ground)} m. No airspace near that height within ${km(far)} km.`, { at });
    }
    if (!r.weather) { add('note', T('Cloud base not checked'), T('No weather was found in this task.')); return out; }
    const w = r.weather, room = base => base - margin - r.ground, lower = base => { const v = Math.max(lowest, Math.min(TC.MAX_RELEASE, Math.floor(room(base) / 50) * 50)); return v <= room(base) && v < r.above ? height(T('Lower'), v) : []; };
    const sectors = Array.from({ length: fpl.last }, (_, i) => TC.sectorOf(fpl, i + 1)), mine = TC.releaseOwn(fpl), z = TC.releaseZone({ base: fpl.weather.base, zones: fpl.weather.zones.filter(q => !mine.includes(q)) }, r.x, r.y, r.altitude + margin, sectors, fpl.startType === 2 ? sectors.slice(0, 1) : []);
    const lift = () => typeof z === 'object' ? [{ label: T`${mine.length ? T('Replace release weather zone, new') : T('Add weather zone with')} cloud base ${num(TC.cloudOf(z).base)} m`, title: T`${Math.round((z.points[2][0] - z.points[0][0]) / 100) / 10} by ${Math.round((z.points[2][0] - z.points[0][0]) / 100) / 10} km around the release, ${z.temp} °C, dew point ${z.dew} °C. Moderate thermals with low variation, slight turbulence, no cloud base variation, wind as in the base weather`, change: f => { for (const q of [...mine].reverse()) f.removeZone(q.index); f.addZone(z); } }] : [];
    const gap = Math.round(w.base) - Math.round(r.altitude), heights = T`Release ${num(r.altitude)} m, cloud base ${num(w.base)} m.`, where = w.parts.length > 1 ? T`average of the zones ${w.name}` : w.name === 'Base' ? T('base weather') : T`weather zone ${w.name}`, field = fpl.weather.field, from = field ? T` Condor counts it from ${field.name} airfield (${num(field.elevation)} m), so it shows about ${num(w.base - field.elevation)} m agl.` : '';
    const more = T`The release is ${num(r.above)} m above the ground, which is at ${num(r.ground)} m. The cloud base comes from the ${where}.${from}`;
    if (!field) add('note', T('Cloud base may be higher than shown'), T`Condor counts cloud base from the nearest airfield, but the landscape's airfields (${fpl.landscape}.apt) were not found. Here it is counted from sea level.`);
    if (w.blue) add('ok', T('Blue thermals at the release'), T`The inversion (${num(w.inversion)} m) is below cloud base (${num(w.base)} m), so there are no clouds (${where}).`, { at });
    else if (r.altitude > w.base - margin) {
      const fixes = [...lower(w.base), ...lift()], down = lower(w.base).length, tail = (down ? '' : T` It cannot be lowered enough: at least ${num(lowest)} m above the ground is wanted.`) + (typeof z === 'object' ? '' : T` A weather zone cannot be added: ${z}.`);
      add(r.altitude >= w.base ? 'error' : 'warn', gap < 0 ? T`Release is potentially in cloud, ${num(-gap)} m above the cloud base` : gap ? T`Release is only ${num(gap)} m below the cloud base` : T('Release is right at the cloud base'), T`${heights} At least ${num(margin)} m below is wanted.${tail}`, { at, fixes, more, same: r.altitude >= w.base ? 'in cloud' : 'near cloud' });
    } else add('ok', T`Release is ${num(gap)} m below the cloud base`, heights, { at, more });
    if (w.parts.length > 1) { const low = w.parts.filter(p => !p.blue && r.altitude > p.base - margin).sort((a, b) => a.base - b.base)[0]; if (low && (w.blue || r.altitude <= w.base - margin)) add('note', T('One of the overlapping zones has lower clouds'), T`On its own, ${low.name} has a cloud base of about ${num(low.base)} m. The average is fine, but some clouds may be lower.`, { at, fixes: lower(low.base) }); }
    if (fpl.num('RandomizeWeatherOnEachFlight', undefined, 0) === 1) add('note', T('The weather changes on each flight'), T('Condor will vary the weather, so the cloud base can differ from the one worked out here.'));
    return out;
  };

  TC.checkRoom = function (fpl, t, terrain, air, grid, along) {
    const out = [], group = 'Airspace', least = TC.setting(t, 'Check.MinRoom'), add = (level, title, text, more) => out.push({ level, group, title, text, ...more });
    const area = TC.areas(grid, least), sect = fpl.points.map((_, i) => i ? TC.sectorOf(fpl, i) : null), S = sect.map(s => s && TC.sectorAreas(grid, area, s)), legBad = new Set(), at = i => [fpl.points[i].x, fpl.points[i].y];
    const meet = (a, b) => new Set([...a].filter(n => b.has(n)));
    const name = r => r.by ? `${r.by.name || r.by.cls} (${r.by.cls}, ${r.ground + r.room > TC.floorAt(r.by, r.ground) + 5 ? T`opened by wave airspace up to ${num(r.ground + r.room)} m` : T`from ${TC.levelText(r.by.low)}`})` : '';
    // Take-off to start
    const p0 = fpl.points[0], r0 = TC.roomAt(air, terrain, p0.x, p0.y), first = TC.sectorAreas(grid, area, { x: p0.x, y: p0.y, radius: 1, half: Math.PI }).set;
    if (r0.room < least) add('warn', T`${short(fpl, 0)}: only ${num(r0.room)} m of room`, T`Between ground and ${name(r0)}. Wanted: ${num(least)} m.`, { at: at(0) });
    else if (first.size && S[1].set.size && !meet(first, S[1].set).size) { legBad.add(0); add('error', T('Take-off to start: no way around airspace'), T`Every way within 40 km of the task crosses an area with less than ${num(least)} m between ground and airspace.`, { leg: 0 }); }
    // Then sector by sector, staying in areas that can be reached from the one before
    let now = null, clear = 0;
    for (let i = 1; i < fpl.count; i++) {
      const s = S[i], r = TC.roomAt(air, terrain, fpl.points[i].x, fpl.points[i].y);
      if (!s.set.size) { add('error', T`${TC.placeName(fpl, i)}: not enough room`, T`Less than ${num(least)} m between ground and airspace everywhere in the sector${r.room < least ? T`. In its centre ${num(r.room)} m, below ${name(r)}` : ''}.`, { at: at(i) }); continue; }
      const next = now ? meet(now, s.set) : s.set;
      if (!next.size) { legBad.add(i - 1); add('error', T`${short(fpl, i - 1)} to ${short(fpl, i)}: no way around airspace`, T`Every way within 40 km of the task crosses an area with less than ${num(least)} m between ground and airspace.`, { leg: i - 1 }); now = s.set; } else now = next;
      if (s.shut > 0.005) add('note', T`${TC.placeName(fpl, i)}: part of the sector has little room`, T`${Math.max(1, Math.round(s.shut * 100))}% of the sector has less than ${num(least)} m between ground and airspace. The rest is open and can be reached.`, { at: at(i) }); else clear++;
      if (sect[i].guessed) add('note', T`${TC.placeName(fpl, i)}: special sector direction`, T('This sector does not use the usual symmetrical direction. It is checked as if it did.'), { at: at(i) });
    }
    if (clear === fpl.last) add('ok', T('Turnpoints have enough room'), T`At least ${num(least)} m between ground and airspace in every sector.`);
    // The straight lines
    let warned = 0;
    for (let leg = 0; leg < fpl.last; leg++) {
      const runs = []; let run = null;
      for (const r of along.rows) { if (r.leg !== leg) continue; if (r.room < least) { if (!run) runs.push(run = { a: r.d, b: r.d, min: r, names: new Set() }); run.b = r.d; if (r.room < run.min.room) run.min = r; run.names.add(r.by.name || r.by.cls); } else run = null; }
      if (!runs.length) continue; warned++; if (legBad.has(leg)) continue;
      const worst = runs.reduce((p, q) => q.min.room < p.min.room ? q : p), from = along.marks[leg], names = [...new Set(runs.flatMap(q => [...q.names]))];
      add('warn', T`${short(fpl, leg)} to ${short(fpl, leg + 1)}: airspace on the straight line`, T`Less than ${num(least)} m of room at ${runs.slice(0, 3).map(q => `${km(q.a - from)}–${km(q.b - from)} km`).join(', ')}${runs.length > 3 ? T` and ${runs.length - 3} more` : ''}. Least: ${num(worst.min.room)} m, below ${name(worst.min)}.${names.length > 1 ? T(' Also: ') + names.filter(n => n !== (worst.min.by.name || worst.min.by.cls)).slice(0, 4).join(', ') + '.' : ''} ${(leg ? S[leg].set.size : first.size) && S[leg + 1].set.size ? T('Pilots can fly around it.') : ''}`, { at: [worst.min.x, worst.min.y], leg });
    }
    if (!warned && !legBad.size) add('ok', T('Legs have enough room'), T`At least ${num(least)} m between ground and airspace along every straight line.`);
    if (fpl.points.some(p => p.x < 0 || p.y < 0 || p.x > terrain.width || p.y > terrain.height)) add('error', T('A turnpoint is outside the landscape'), T('Check that the task and the landscape belong together.'));
    return out;
  };

  // The maximum start altitude above the ground at the start point. Without a maximum there is nothing to check.
  TC.checkStart = function (fpl, t, terrain) {
    const s = fpl.points[1], least = TC.setting(t, 'Check.MinStartHeight'); if (!(least > 0) || s.type === 1 || s.height >= 10000 || !fpl.find('TPHeight1').length) return [];
    const ground = terrain ? terrain.ground(s.x, s.y) : s.z, above = Math.round(s.height) - Math.round(ground), low = above < least, facts = T`Maximum start altitude ${num(s.height)} m, ground at the start ${num(ground)} m.`, up = low ? startFix(fpl, t, terrain, T('Raise'), Math.ceil((Math.round(ground) + least) / 10) * 10) : { fixes: [] };
    return [{ level: low ? 'warn' : 'ok', group: 'Start', title: !low ? T`Start is up to ${num(above)} m above the ground` : above > 0 ? T`Task start is low, only ${num(above)} m above the ground` : T`Task start is ${above ? T`${num(-above)} m below` : T('at')} the ground`, same: 'low start',
      text: low ? T`${facts} Wanted: at least ${num(least)} m above the ground, so ${num(ground + least)} m or more.${up.why ? T` But ${up.why}.` : ''}` : facts, fixes: up.fixes, at: [s.x, s.y] }];
  };

  const clockOf = (fpl, seconds) => { const m = Math.round(fpl.num('StartTime', undefined, 0) * 60 + seconds / 60) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  // How high thermals go at the finish point: to the cloud base, or to the inversion where that is lower (blue thermals). The lowest while the zones move during the task: { limit, blue, name, at: seconds, still }
  TC.finishCeiling = function (fpl, t) {
    const w = fpl.weather, p = fpl.points[fpl.last]; if (!w) return null;
    const time = TC.flownFor(fpl, t), fastest = Math.max(0, ...w.zones.map(z => z.moveSpeed)), steps = Math.min(2000, Math.ceil(fastest * time / 250)); let low = null, high = -Infinity;
    for (let n = 0; n <= steps; n++) { const at = steps ? time * n / steps : 0, c = TC.weatherAt(TC.weatherLater(w, at), p.x, p.y), limit = Math.round(c.blue ? c.inversion : c.base); if (!low || limit < low.limit) low = { limit, blue: c.blue, name: c.name, at }; high = Math.max(high, limit); }
    return { ...low, still: high === low.limit };
  };
  // Nobody can finish above the clouds, or above the inversion on a blue day
  TC.checkFinishClouds = function (fpl, t) {
    const p = fpl.points[fpl.last], c = TC.finishCeiling(fpl, t); if (!c || p.type === 1 || p.width <= 0) return [];
    const over = Math.round(p.width) - c.limit, facts = c.blue ? T`Minimum finish altitude ${num(p.width)} m, inversion at the finish ${num(c.limit)} m (${c.name}).` : T`Minimum finish altitude ${num(p.width)} m, cloud base at the finish ${num(c.limit)} m (${c.name}).`;
    return [{ level: over > 0 ? 'warn' : 'ok', group: 'Finish', same: 'finish clouds', at: [p.x, p.y], fixes: [],
      title: c.blue ? over > 0 ? T`Minimum finish altitude is ${num(over)} m above the inversion, with blue thermals` : T('Minimum finish altitude is not above the inversion') : over > 0 ? T`Minimum finish altitude is ${num(over)} m above the cloud base` : T('Minimum finish altitude is not above the cloud base'),
      text: facts + (c.still ? '' : T` That is the lowest during the task, at about ${clockOf(fpl, c.at)}, as the weather zones move.`) }];
  };

  // Whether the minimum finish altitude is high enough above the ground at the finish. The button takes the next full 100 m above sea level, so never less than wanted.
  TC.checkFinish = function (fpl, t, terrain) {
    const p = fpl.points[fpl.last], least = TC.setting(t, 'Check.MinFinishHeight'), line = fpl.find('TPWidth' + fpl.last)[0]; if (!(least > 0) || p.type === 1 || !line) return [];
    const ground = Math.round(terrain ? terrain.ground(p.x, p.y) : p.z), above = Math.round(p.width) - ground, low = p.width <= 0 || above < least, rules = t.rules.filter(q => q.key === 'TPWidthF' || q.key === 'TPWidth' + fpl.last), need = Math.ceil((ground + least) / 100) * 100;
    const v = Math.max(need, ...rules.filter(q => q.op === '>').map(q => +q.value)), clash = rules.find(q => !TC.fits(q, v)), facts = p.width > 0 ? T`Minimum finish altitude ${num(p.width)} m, ground at the finish ${num(ground)} m.` : T`Ground at the finish ${num(ground)} m.`;
    const top = TC.finishCeiling(fpl, t), why = !low ? '' : clash ? T`the template asks for ${{ '=': T('exactly'), '<': T('at most'), '>': T('at least') }[clash.op]} ${num(clash.value)} m` : v >= p.height ? T`the maximum finish altitude is ${num(p.height)} m` : top && v > top.limit ? top.blue ? T`the inversion at the finish is at ${num(top.limit)} m, with blue thermals` : T`the cloud base at the finish is ${num(top.limit)} m` : '';
    return [{ level: low ? 'warn' : 'ok', group: 'Finish', title: !low ? T`Finish is at least ${num(above)} m above the ground` : p.width <= 0 ? T('No minimum finish altitude') : above > 0 ? T`Finish is low, only ${num(above)} m above the ground` : T`Minimum finish altitude is ${above ? T`${num(-above)} m below` : T('at')} the ground`, same: 'low finish',
      text: low ? T`${facts} Wanted: at least ${num(least)} m above the ground, so ${num(ground + least)} m or more.` + (why ? T` It cannot be raised to ${num(v)} m here: ${why}.` : '') : facts, at: [p.x, p.y],
      fixes: low && !why ? [{ label: T`Raise finish altitude to ${num(v)} m`, title: T`Minimum finish altitude, ${num(v - ground)} m above the ground at the finish`, edits: [{ key: line.key || 'TPWidth' + fpl.last, section: line.section, value: String(v) }] }] : [] }];
  };

  // Where an airstart releases, compared with the start
  TC.checkAirstart = function (fpl, t, terrain) {
    const out = [], group = 'Release and start'; if (fpl.startType !== 2) return out;
    const add = (level, title, text, fixes) => out.push({ level, group, title, text, at: [a.x, a.y], fixes }), [a, b, c] = fpl.points, on = k => TC.setting(t, k) !== 0, drag = terrain ? T(' You can drag the release on the map.') : '';
    if (on('Check.ReleaseBehindStart') && c) {
      const same = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0;
      add(same ? 'warn' : 'ok', same ? T('Release is on the side of the first leg') : T('Release is behind the start line'), same ? T('Pilots could fly through the release area, and its weather zone, during the task. Move the release to the other side of the start line.') + drag : T('It is on the other side of the start line than the first leg.'));
    }
    const d = Math.hypot(a.x - b.x, a.y - b.y) / 1000, low = TC.setting(t, 'Check.ReleaseMin'), high = TC.setting(t, 'Check.ReleaseMax');
    add(d < low || d > high ? 'warn' : 'ok', d < low ? T('Release is too close to the start') : d > high ? T('Release is too far from the start') : T('Release is a good distance from the start'), T`${km(d * 1000)} km. Wanted: ${low} to ${high} km.${d < low || d > high ? drag : ''}`);
    // High enough to glide to the start. Both heights are above sea level.
    const above = TC.setting(t, 'Check.ReleaseAboveStart');
    if (b.type === 1 || b.height >= 10000) add('note', T('Release not compared with the start altitude'), b.type === 1 ? T('The start is a window, which has no maximum start altitude.') : T('This task has no maximum start altitude.'));
    else {
      const r = TC.release(fpl, terrain), more = r.altitude - b.height, need = Math.max(TC.setting(t, 'Check.MinReleaseHeight'), Math.ceil((b.height + above - r.ground) / 10) * 10), w = r.weather, down = Math.floor((Math.round(r.altitude) - above) / 10) * 10, lower = startFix(fpl, t, terrain, T('Lower'), down);
      const facts = T`Released at ${num(r.altitude)} m, ${num(Math.abs(more))} m ${more < 0 ? T('below') : T('above')} the maximum start altitude of ${num(b.height)} m.`;
      if (more >= above) add('ok', T('Release is high enough above the start altitude'), facts);
      else add('warn', T('Release is too low for the start altitude'), T`${facts} Wanted: at least ${num(above)} m above.` + (need > TC.MAX_RELEASE ? T` That takes ${num(need)} m above the ground here, and this page sets no more than ${num(TC.MAX_RELEASE)} m. Move the release to higher ground, or lower the maximum start altitude.${drag}`
        : w && !w.blue && r.ground + need > w.base - TC.setting(t, 'Check.CloudMargin') ? T(' Raising it brings it too close to the clouds here, so it also needs a weather zone with higher clouds, or a lower maximum start altitude.') : '') + (lower.why ? T` The start altitude cannot be lowered to ${num(down)} m instead: ${lower.why}.` : ''), [...heightFix(fpl, t, r, T('Raise'), need), ...lower.fixes]);
    }
    // The release's own zone: one that the release needs to be out of cloud
    const w = fpl.weather, r = TC.release(fpl, terrain), margin = TC.setting(t, 'Check.CloudMargin');
    if (on('Check.ReleaseZoneOffStart') && w) {
      const s = TC.sectorOf(fpl, 1), time = 3600 * (fpl.num('StartTimeWindow', undefined, 0) + fpl.num('RaceStartDelay', undefined, 0) + 0.5), high = x => !x.blue && r.altitude <= x.base - margin;
      const own = w.zones.filter(z => TC.zoneWeight(z, a.x, a.y) > 0 && TC.cloudOf(z).base > TC.cloudOf(w.base).base && !high(TC.weatherAt({ base: w.base, zones: w.zones.filter(q => q !== z) }, a.x, a.y)) && !TC.weatherAt({ base: w.base, zones: w.zones.filter(q => q !== z) }, a.x, a.y).blue);
      for (const z of TC.releaseOwn(fpl)) if (!own.includes(z)) own.push(z);
      const over = own.filter(z => TC.zoneTouches(z, s, time));
      if (over.length) add('warn', T('Release weather zone reaches the start sector'), T`Weather zone ${over.map(z => z.name).join(', ')}, border included, touches the start sector, so pilots could use its higher clouds before the start. Move the release further away, or remove the zone.${drag}`);
      else if (own.length) add('ok', T('Release weather zone is clear of the start sector'), T`Weather zone ${own.map(z => z.name).join(', ')}, border included.`);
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
    const limit = TC.setting(t, 'Check.MaxOverdevelopment'), time = TC.flownFor(fpl, t), wet = z => z.over > limit && !TC.cloudOf(z).blue;
    const clock = s => clockOf(fpl, s), percent = z => +z.over.toFixed(1) + '%', zones = w.zones.filter(wet);
    for (let i = 1; i < fpl.count; i++) {
      const s = TC.sectorOf(fpl, i), spots = TC.spotsOf(s), found = [];
      for (const z of zones) {
        const hit = TC.zoneTouches(z, s, time, spots), { from, to } = hit || {};
        if (hit) found.push(T`Weather zone ${z.name}, overdevelopment ${percent(z)}, ` + (from === 0 && to >= time ? T('all the time') : from === 0 ? T`until about ${clock(to)}` : to >= time ? T`from about ${clock(from)}` : T`from about ${clock(from)} to ${clock(to)}`));
      }
      if (wet(w.base) && spots.some(q => !w.zones.some(z => TC.zoneWeight(z, q[0], q[1]) >= 1))) found.push(T`Base weather, overdevelopment ${percent(w.base)}`);
      if (found.length) out.push({ level: 'warn', group, title: T`Potential rain on ${TC.placeName(fpl, i)}`, text: found.join('. ') + '.', at: [s.x, s.y] });
    }
    const minutes = Math.round(time / 60), span = `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
    if (!out.length) out.push({ level: 'ok', group, title: T('No turnpoints in rain'), text: T`No weather with overdevelopment above ${limit}% touches a sector from ${clock(0)} to ${clock(time)}.` });
    else out.push({ level: 'note', group, title: T`Rain checked from ${clock(0)} to ${clock(time)}`, text: T`Moving zones are followed for ${span}: the start window and delay, and the time for ${fpl.aat ? T('the AAT') : T`the task at ${TC.setting(t, 'Check.SlowSpeed')} km/h`}.` });
    return out;
  };

  // The minimum finish altitude, counted from the ground at the finish point. Below the ground is fine.
  TC.finishHeight = function (fpl, terrain) {
    const p = fpl.points[fpl.last], over = Math.round(p.width - (terrain ? terrain.ground(p.x, p.y) : p.z)); return T`${num(Math.abs(over))} m ${over < 0 ? T('below') : T('above')} ground`;
  };

  // The maximum start altitude, counted from the ground at the start point. The check is TC.checkStart; there is no greatest value.
  TC.startHeight = function (fpl, terrain) {
    const p = fpl.points[1], over = Math.round(p.height) - Math.round(terrain ? terrain.ground(p.x, p.y) : p.z); return T`${num(Math.abs(over))} m ${over < 0 ? T('below') : T('above')} ground`;
  };

  // The heights that can be typed in on the page: {key, label, hint, value, wrong(v) -> why it cannot be, or null}
  TC.heights = function (fpl, t, terrain) {
    const out = [], r = TC.release(fpl, terrain), start = fpl.points[1], rule = key => t.rules.find(q => q.key === key), word = q => ({ '=': T('exactly'), '<': T('at most'), '>': T('at least') }[q.op] + ` ${num(q.value)} m`), whole = v => Number.isInteger(v) ? null : T('Use a whole number of metres.');
    const byRule = (key, v) => TC.fits(rule(key), v) ? null : T`The template asks for ${word(rule(key))}.`, least = TC.setting(t, 'Check.MinReleaseHeight');
    if (r && fpl.find('StartHeight').length) out.push({ key: 'StartHeight', explain: TC.explain('StartHeight'), label: T('Release height above ground (m)'), value: r.above, hint: T`Now released at ${num(r.altitude)} m above sea level`, wrong: v => whole(v) || (v > TC.MAX_RELEASE ? T`This page sets no more than ${num(TC.MAX_RELEASE)} m above the ground.` : v < least ? T`At least ${num(least)} m above the ground is wanted.` : byRule('StartHeight', v)) });
    if (start.type !== 1 && fpl.find('TPHeight1').length) { const low = Math.max(start.width, terrain ? terrain.ground(start.x, start.y) : start.z); out.push({ key: 'TPHeight1', explain: TC.explain('TPHeight1'), label: 'Maximum start altitude (m)', value: start.height, hint: T`Above sea level, ${TC.startHeight(fpl, terrain)}`, wrong: v => whole(v) || (v <= low ? T`It has to be above ${num(low)} m, the ${start.width >= low ? T('minimum start altitude') : T('ground at the start')}.` : v > 10000 ? T('At most 10 000 m.') : byRule('TPHeight1', v)) }); }
    // The finish may be as low as wanted, below the ground too, and the template does not hold it back: its own check reports a difference
    const end = fpl.points[fpl.last], key = 'TPWidth' + fpl.last; if (end.type !== 1 && fpl.find(key).length) out.push({ key, explain: TC.explain('finish'), label: 'Minimum finish altitude (m)', value: end.width, hint: T('Above sea level') + (end.width > 0 ? `, ${TC.finishHeight(fpl, terrain)}` : T(', 0 for none')), wrong: v => whole(v) || (v < 0 ? T('Use 0 or more.') : v > end.height ? T`The maximum finish altitude is ${num(end.height)} m.` : null) });
    return out;
  };

  // The task's weather zones, each with a button to take it out
  TC.listZones = function (fpl) {
    const zones = fpl.weather ? fpl.weather.zones : []; if (!zones.length) return [];
    return [{ level: 'note', group: 'Weather', title: T`${zones.length} weather {0:zone|zones} in this task`, text: T('Besides the base weather, which always stays.'), fixes: zones.map(z => ({ label: T`Remove ${z.name}`, title: T('The task file waits for your approval'), change: f => f.removeZone(z.index) })) }];
  };

  TC.checkTemplate = function (fpl, t) {
    const { wrong, missing, checked } = TC.compare(t, fpl), out = [];
    for (const w of wrong) {
      const d = TC.describe(w.key, fpl.last), s = /^WeatherZone/.test(w.section) ? ` (${fpl.get('Name', w.section) || w.section})` : '';
      if (w.rule.op === 'season') { out.push({ level: 'warn', group: 'Template', title: d.label, explain: TC.explain(w.key), now: `${TC.show(d, w.value)} (${T(TC.seasonOf(+w.value, fpl.south))})`, wanted: `${T(w.rule.value)} (${TC.seasonMonths(w.rule.value, fpl.south)})`, key: w.key, text: T`The button sets ${TC.show(d, w.wanted)}.${fpl.south === undefined ? T(' Counted as north of the equator, because the landscape is not open.') : fpl.south ? T(' This landscape is south of the equator.') : ''}`, edits: [{ key: w.key, section: w.section, value: w.wanted }], fixLabel: T('Fix') }); continue; }
      const high = w.key === 'StartHeight' && +w.wanted > TC.MAX_RELEASE;
      out.push({ level: 'error', group: 'Template', title: (/^TP/.test(w.key) && d.group !== 'Single turnpoints' ? d.group + ': ' : '') + d.label + s, explain: TC.explain(w.key), now: TC.show(d, w.value), wanted: { '=': '', '<': T('at most '), '>': T('at least ') }[w.rule.op] + TC.show(d, w.wanted), key: w.key, ...(high ? { text: T`This page sets no release height above ${num(TC.MAX_RELEASE)} m, so this can only be changed in Condor.` } : { edits: [{ key: w.key, section: w.section, value: w.wanted }], fixLabel: T('Fix') }) });
    }
    if (missing.length) out.push({ level: 'note', group: 'Template', title: T`${missing.length} {0:setting is|settings are} not in this task`, text: missing.map(k => TC.describe(k, fpl.last).label + ' (' + k + ')').slice(0, 8).join(', ') + (missing.length > 8 ? T(' and more') : '') });
    if (!wrong.length) out.push({ level: 'ok', group: 'Template', title: T('All settings match the template'), text: T`${checked} {0:setting|settings} checked.` });
    if (!t.rules.some(r => r.key === 'TPHeight1')) out.push({ level: 'note', group: 'Template', title: T('No limit for the start altitude'), text: T`This task allows starts up to ${num(fpl.points[1].height)} m. Add "Maximum altitude" for the start to the template to check it.` });
    return out;
  };
})();
