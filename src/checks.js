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

  // Calls f(cell, x, y) for every cell of the grid whose centre lies inside an airspace
  TC.cellsOf = function (g, a, f) {
    const { x0, y0, cell, w, h } = g, P = a.points; if (P.length < 3 || a.box[0] > x0 + w * cell || a.box[2] < x0 || a.box[1] > y0 + h * cell || a.box[3] < y0) return;
    const j0 = Math.max(0, Math.floor((a.box[1] - y0) / cell - 0.5)), j1 = Math.min(h - 1, Math.ceil((a.box[3] - y0) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * cell, cut = [];
      for (let k = 0, m = P.length - 1; k < P.length; m = k++) if ((P[k][1] > y) !== (P[m][1] > y)) cut.push((P[m][0] - P[k][0]) * (y - P[k][1]) / (P[m][1] - P[k][1]) + P[k][0]);
      cut.sort((p, q) => p - q);
      for (let k = 0; k + 1 < cut.length; k += 2) for (let i = Math.max(0, Math.ceil((cut[k] - x0) / cell - 0.5)), e = Math.min(w - 1, Math.floor((cut[k + 1] - x0) / cell - 0.5)); i <= e; i++) f(j * w + i, x0 + (i + 0.5) * cell, y);
    }
  };
  // The room everywhere around the task, on a grid
  TC.roomGrid = function (fpl, air, terrain) {
    const want = TC.reach(fpl), b = [Math.max(0, want[0]), Math.max(0, want[1]), Math.min(terrain.width, want[2]), Math.min(terrain.height, want[3])];
    const cell = Math.max(180, Math.ceil(Math.max(b[2] - b[0], b[3] - b[1]) / 1100 / 90) * 90), w = Math.max(1, Math.ceil((b[2] - b[0]) / cell)), h = Math.max(1, Math.ceil((b[3] - b[1]) / cell));
    const g = { x0: b[0], y0: b[1], cell, w, h, room: new Float32Array(w * h).fill(Infinity) }, ground = g.ground = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) ground[j * w + i] = terrain.ground(b[0] + (i + 0.5) * cell, b[1] + (j + 0.5) * cell);
    for (const a of air) TC.cellsOf(g, a, (o, x, y) => { g.room[o] = Math.min(g.room[o], TC.shutFrom(a, x, y, ground[o]) - ground[o]); });
    return g;
  };
  // The patches of airspace down to the ground that a straight line of the task crosses: 1 for each of their cells
  TC.crossed = function (g, along) {
    const { w, h, room, cell, open } = g, out = new Uint8Array(w * h), stack = [], take = o => { if (!out[o] && room[o] < 1 && !(open && open[o])) { out[o] = 1; stack.push(o); } };
    for (const r of along.rows) { const i = Math.floor((r.x - g.x0) / cell), j = Math.floor((r.y - g.y0) / cell); if (i >= 0 && j >= 0 && i < w && j < h) take(j * w + i); }
    while (stack.length) { const o = stack.pop(), i = o % w; if (i > 0) take(o - 1); if (i < w - 1) take(o + 1); if (o >= w) take(o - w); if (o < w * (h - 1)) take(o + w); }
    return out;
  };
  // Which areas a sector touches, and how much of it cannot be passed. Open heights above airspace count when they begin below `top`, the sector's maximum altitude
  TC.sectorAreas = function (g, s, top = Infinity) {
    const area = g.area, look = o => { const n = area[o], ups = g.upper.get(o); let ok = !!n; if (n) set.add(n); if (ups) for (const u of ups) if (u.lo < top) { set.add(u.area); ok = true; } return ok; };
    const set = new Set(); let all = 0, shut = 0; const c = g.cell, at = (x, y) => Math.max(0, Math.min(g.h - 1, Math.floor((y - g.y0) / c))) * g.w + Math.max(0, Math.min(g.w - 1, Math.floor((x - g.x0) / c)));
    for (let j = Math.max(0, Math.floor((s.y - s.radius - g.y0) / c)); j <= Math.min(g.h - 1, (s.y + s.radius - g.y0) / c); j++) for (let i = Math.max(0, Math.floor((s.x - s.radius - g.x0) / c)); i <= Math.min(g.w - 1, (s.x + s.radius - g.x0) / c); i++) {
      if (!TC.inSector(s, g.x0 + (i + 0.5) * c, g.y0 + (j + 0.5) * c)) continue; all++; if (!look(j * g.w + i)) shut++;
    }
    if (!all) { all = 1; if (!look(at(s.x, s.y))) shut = 1; }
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

  // One button for each airspace, which adds it to the task's list of disabled airspace. Penalty zones are not in that list. Where two have the same name, their heights tell them apart.
  const disableFixes = function (list) {
    const can = [...new Set(list)].filter(a => !a.penalty), called = a => a.name || a.cls, heights = a => `${TC.levelText(a.low)}–${TC.levelText(a.high)}`;
    return can.map(a => ({ label: T`Disable ${called(a) + (can.some(b => b !== a && called(b) === called(a)) ? `, ${heights(a)}` : '')}`, done: T`${called(a)} disabled`, title: `${called(a)} (${a.cls}), ${heights(a)}. ` + T('Disables it in this task, everywhere on the map'), change: f => f.disable([a.index]) }));
  };
  // The airspace that leaves too little room below it at any of these places, the lowest first
  const blockers = function (air, places, least) {
    const found = new Set(); let low = Infinity;
    for (const { x, y, ground } of places) { low = Math.min(low, ground); for (const a of air) if (!found.has(a) && !a.free && !a.penalty && TC.covers(a, x, y) && TC.shutFrom(a, x, y, ground) - ground < least) found.add(a); }
    return [...found].sort(TC.lowFirst(low));
  };

  // The release: where, how high above the ground, and the weather there. An airstart is released where the task begins.
  // The tow plane goes to the start point (Condor's manual), so an aerotow is released there, at the airfield's elevation plus the release height. `shift`: what a height above the ground there needs added to become the task's StartHeight.
  TC.release = function (fpl, terrain) {
    if (fpl.startType === 1) return null; const tow = fpl.startType === 0, p = fpl.points[tow ? 1 : 0], from = fpl.points[0], weather = fpl.weather && TC.weatherAt(fpl.weather, p.x, p.y);
    if (tow) {      // the airfield's height as in TC.towPath: the terrain counts when it is higher
      const field = TC.nearestAirfield(fpl.airfields, from.x, from.y), near = field && field.away <= 3000, ground = terrain ? terrain.ground(p.x, p.y) : p.z, base = near && terrain ? Math.max(field.elevation, terrain.ground(field.x, field.y)) : terrain ? terrain.ground(from.x, from.y) : from.z, altitude = base + fpl.startHeight;
      return { x: p.x, y: p.y, tow, base, ground, shift: ground - base, above: altitude - ground, altitude, weather };
    }
    const ground = terrain ? terrain.ground(p.x, p.y) : p.z; return { x: p.x, y: p.y, ground, shift: 0, above: fpl.startHeight, altitude: ground + fpl.startHeight, weather };
  };

  // Condor allows a release up to 1500 m above the ground. This page never sets more than this; a higher value that is in the task already may stay.
  TC.MAX_RELEASE = 1400; TC.CONDOR_RELEASE = 1500;
  // The release's height above the ground: 'high' (airstart only) and 'ground' (at or below it) are never saved, 'low' is less than the template wants
  // In whole metres, as shown: worked out from two altitudes, exactly 1500 m can come out a hair above it.
  TC.releaseState = (fpl, height, least, above = Math.round(height)) => fpl.startType === 2 && above > TC.CONDOR_RELEASE ? 'high' : above <= 0 ? 'ground' : above < least ? 'low' : 'ok';
  // What the template says about a value: true when it fits
  TC.fits = (rule, v) => !rule || (rule.op === '=' ? v === +rule.value : rule.op === '<' ? v <= +rule.value : v >= +rule.value);
  // A button for another release height, `v` as in the task's StartHeight. It says so when the template wants something else.
  const heightFix = function (fpl, t, r, word, v) {
    const field = fpl.find('StartHeight')[0], off = !TC.fits(t.rules.find(q => q.key === 'StartHeight'), v); if (!field || v > TC.MAX_RELEASE) return [];
    return [{ label: T`${word} release to ${num(v)} m`, done: v < fpl.startHeight ? T`Release height lowered to ${num(v)} m` : T`Release height raised to ${num(v)} m`, title: (r.tow ? T`${num(v)} m above the airfield, ${num(v - r.shift)} m above the ground at the start, ${num(r.base + v)} m above sea level` : T`${num(v)} m above the ground, ${num(r.ground + v)} m above sea level`) + (off ? T('. The template asks for another height') : ''), edits: [{ key: 'StartHeight', section: field.section, value: String(v) }] }];
  };

  // The same for the maximum start altitude. Only where it settles the matter: within the template, and as high above the ground as wanted. Otherwise `why` says what is in the way.
  const startFix = function (fpl, t, terrain, word, v) {
    const s = fpl.points[1], line = fpl.find('TPHeight1')[0], ground = terrain ? terrain.ground(s.x, s.y) : s.z, least = TC.setting(t, 'Check.MinStartHeight'), rule = t.rules.find(q => q.key === 'TPHeight1'); if (!line || s.type === 1) return { fixes: [], why: '' };
    const margin = TC.setting(t, 'Check.StartBelowCloud'), roof = margin > 0 ? TC.startCeiling(fpl, t) : null;
    const why = !TC.fits(rule, v) ? T`the template asks for ${{ '=': T('exactly'), '<': T('at most'), '>': T('at least') }[rule.op]} ${num(rule.value)} m` : v <= s.width ? T`the minimum start altitude is ${num(s.width)} m` : v - Math.round(ground) < Math.max(1, least) ? T`that is less than ${num(least)} m above the ground at the start`  : v > s.height && roof && v > roof.limit - margin ? roof.blue ? T`the inversion at the start is at ${num(roof.limit)} m, with blue thermals` : T`the cloud base at the start is ${num(roof.limit)} m` : '';
    return { why, fixes: why ? [] : [{ label: T`${word} start altitude to ${num(v)} m`, done: v < s.height ? T`Maximum start altitude lowered to ${num(v)} m` : T`Maximum start altitude raised to ${num(v)} m`, title: T`Maximum start altitude, ${num(v - ground)} m above the ground at the start`, edits: [{ key: 'TPHeight1', section: line.section, value: String(v) }] }] };
  };

  TC.checkRelease = function (fpl, t, terrain, air) {
    const out = [], group = 'Release and cloud', add = (level, title, text, more) => out.push({ level, group, title, text, ...more }), r = TC.release(fpl, terrain), margin = TC.setting(t, 'Check.CloudMargin');
    if (!r) { add('note', T('Winch launch: release not checked'), T('The release height of a winch launch is not in the task file.')); return out; }
    const at = [r.x, r.y], lowest = TC.setting(t, 'Check.MinReleaseHeight');
    const height = (word, v) => heightFix(fpl, t, r, word, v), start = fpl.points[1], raised = r.tow ? Math.ceil((lowest + r.shift) / 10) * 10 : lowest;
    const how = r.tow ? T`The tow plane goes to the start point, so the release is checked there: the airfield at ${num(r.base)} m plus the release height of ${num(fpl.startHeight)} m is ${num(r.altitude)} m above sea level. The ground at the start is at ${num(r.ground)} m.` : undefined, tooHigh = r.tow && raised > TC.MAX_RELEASE ? T` That takes a release height of ${num(raised)} m, and this page sets no more than ${num(TC.MAX_RELEASE)} m.` : '';
    const state = TC.releaseState(fpl, r.above, lowest), wanted = fpl.points[1].height + TC.setting(t, 'Check.ReleaseAboveStart');
    if (state === 'high') add('error', T('Release is too high above the ground'), T`${num(r.above)} m above the ground. Condor allows ${num(TC.CONDOR_RELEASE)} m.` + (fpl.points[1].type !== 1 && fpl.points[1].height < 10000 && r.ground + TC.MAX_RELEASE < wanted ? T` At ${num(TC.MAX_RELEASE)} m here it would be ${num(Math.abs(r.ground + TC.MAX_RELEASE - fpl.points[1].height))} m ${r.ground + TC.MAX_RELEASE < fpl.points[1].height ? T('below') : T('above')} the maximum start altitude, and at least ${num(TC.setting(t, 'Check.ReleaseAboveStart'))} m above is wanted. Higher ground is better.` : ''), { at, fixes: height(T('Lower'), TC.MAX_RELEASE) });
    else if (r.tow && (state === 'ground' || state === 'low')) add(state === 'ground' ? 'error' : 'warn', state === 'ground' ? T('Release is below the ground at the start') : T('Release is too low at the start'), T`${num(Math.abs(r.above))} m ${r.above < 0 ? T('below') : T('above')} the ground at the start point. Wanted: at least ${num(lowest)} m above.` + tooHigh + (r.weather && !r.weather.blue && r.ground + lowest > r.weather.base - margin ? T` At ${num(lowest)} m it would be too close to the clouds.` : ''), { at, more: how, fixes: height(T('Raise'), raised) });
    else if (state === 'ground') add('error', T('Release is below the ground'), T`The ground here is at ${num(r.ground)} m, and the release at ${num(r.altitude)} m.`, { at, fixes: height(T('Raise'), lowest) });
    else if (state === 'low') add('warn', T('Release is too low'), T`${num(r.above)} m above the ground. Wanted: at least ${num(lowest)} m.${r.weather && !r.weather.blue && r.ground + lowest > r.weather.base - margin ? T` At ${num(lowest)} m it would be too close to the clouds, so it also needs a weather zone with higher clouds.` : ''}`, { at, fixes: height(T('Raise'), lowest) });
    else add('ok', T('Release is high enough'), r.tow ? T`${num(r.above)} m above the ground at the start point.` : T`${num(r.above)} m above the ground.`, { at, more: how });
    if (r.tow && start.type !== 1 && start.height < 10000) {      // only for information: pilots can climb after an aerotow
      const over = Math.round(r.altitude) - Math.round(start.height);
      add('note', over ? T`Release is ${num(Math.abs(over))} m ${over < 0 ? T('below') : T('above')} the maximum start altitude` : T('Release is right at the maximum start altitude'), T`Released at ${num(r.altitude)} m, maximum start altitude ${num(start.height)} m.` + (over > 0 ? T(' Pilots have to come down below it before they start.') : T(' Pilots can still climb before they start.')), { at });
    }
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
      const off = list => disableFixes(list.map(q => q.a));
      const how = list => (list.some(q => q.a.penalty) ? T(' The heights of a penalty zone can be changed below, under Penalty zones.') : '') + (list.some(q => !q.a.penalty) ? T(' Disabling airspace counts for the whole task.') : '');
      const low = TC.lowFirst(r.ground); near.sort((p, q) => low(p.a, q.a)); inside.sort((p, q) => low(p.a, q.a)); opened.sort((p, q) => low(p[0], q[0]));
      if (inside.length) add('error', T('Release is inside airspace'), T`The release is at ${num(r.altitude)} m.${how(inside)}`, { at, list: inside.map(q => line(q).replace(T(', above or below the release'), '')), fixes: off(inside) });
      if (near.length) add('warn', T('Airspace close to the release'), T`Within ${km(far)} km, at or near the release height of ${num(r.altitude)} m.${how(near)}`, { at, list: near.map(line), fixes: off(near) });
      if (opened.length) add('note', T('Release is in airspace opened by wave airspace'), T`The release is at ${num(r.altitude)} m. Gliders may fly there because the wave airspace is active.`, { at, list: opened.map(([a, w]) => T`${a.name || a.cls} (${a.cls}), by ${w.name || w.cls} (${w.cls})`) });
      if (!inside.length && !near.length) add('ok', T('Release is clear of airspace'), T`Released at ${num(r.altitude)} m: ${num(r.above)} m above ground of ${num(r.ground)} m. No airspace near that height within ${km(far)} km.`, { at });
    }
    if (!r.weather) { add('note', T('Cloud base not checked'), T('No weather was found in this task.')); return out; }
    const w = r.weather, room = base => base - margin - r.ground, lower = base => { const v = Math.max(raised, Math.min(TC.MAX_RELEASE, Math.floor((room(base) + r.shift) / 50) * 50)); return v > 0 && v - r.shift <= room(base) && v < fpl.startHeight ? height(T('Lower'), v) : []; };
    const sectors = Array.from({ length: fpl.last }, (_, i) => TC.sectorOf(fpl, i + 1)), mine = TC.releaseOwn(fpl), z = r.tow ? null : TC.releaseZone({ base: fpl.weather.base, zones: fpl.weather.zones.filter(q => !mine.includes(q)) }, r.x, r.y, r.altitude + margin, sectors, fpl.startType === 2 ? sectors.slice(0, 1) : []);
    const lift = () => z && typeof z === 'object' ? [{ label: T`${mine.length ? T('Replace release weather zone, new') : T('Add weather zone with')} cloud base ${num(TC.cloudOf(z).base)} m`, done: mine.length ? T('Release weather zone replaced') : T('Release weather zone added'), title: T`${Math.round((z.points[2][0] - z.points[0][0]) / 100) / 10} by ${Math.round((z.points[2][0] - z.points[0][0]) / 100) / 10} km around the release, ${z.temp} °C, dew point ${z.dew} °C. Moderate thermals with low variation, slight turbulence, no cloud base variation, wind as in the base weather`, change: f => { for (const q of [...mine].reverse()) f.removeZone(q.index); f.addZone(z); } }] : [];
    const gap = Math.round(w.base) - Math.round(r.altitude), heights = T`Release ${num(r.altitude)} m, cloud base ${num(w.base)} m.`, where = w.parts.length > 1 ? T`average of the zones ${w.name}` : w.name === 'Base' ? T('base weather') : T`weather zone ${w.name}`, field = fpl.weather.field, from = field ? T` Condor counts it from ${field.name} airfield (${num(field.elevation)} m), so it shows about ${num(w.base - field.elevation)} m agl.` : '';
    const more = r.above < 0 ? T`The release is ${num(-r.above)} m below the ground, which is at ${num(r.ground)} m. The cloud base comes from the ${where}.${from}` : T`The release is ${num(r.above)} m above the ground, which is at ${num(r.ground)} m. The cloud base comes from the ${where}.${from}`;
    if (!field) add('note', T('Cloud base may be higher than shown'), T`Condor counts cloud base from the nearest airfield, but the landscape's airfields (${fpl.landscape}.apt) were not found. Here it is counted from sea level.`);
    if (w.blue) add('ok', T('Blue thermals at the release'), T`The inversion (${num(w.inversion)} m) is below cloud base (${num(w.base)} m), so there are no clouds (${where}).`, { at });
    else if (r.altitude > w.base - margin) {
      const fixes = [...lower(w.base), ...lift()], down = lower(w.base).length, tail = (down ? '' : T` It cannot be lowered enough: at least ${num(lowest)} m above the ground is wanted.`) + (typeof z !== 'string' ? '' : T` A weather zone cannot be added: ${z}.`);
      add(r.altitude >= w.base ? 'error' : 'warn', gap < 0 ? T`Release is potentially in cloud, ${num(-gap)} m above the cloud base` : gap ? T`Release is only ${num(gap)} m below the cloud base` : T('Release is right at the cloud base'), T`${heights} At least ${num(margin)} m below is wanted.${tail}`, { at, fixes, more, same: r.altitude >= w.base ? 'in cloud' : 'near cloud' });
    } else add('ok', T`Release is ${num(gap)} m below the cloud base`, heights, { at, more });
    if (w.parts.length > 1) { const low = w.parts.filter(p => !p.blue && r.altitude > p.base - margin).sort((a, b) => a.base - b.base)[0]; if (low && (w.blue || r.altitude <= w.base - margin)) add('note', T('One of the overlapping zones has lower clouds'), T`On its own, ${low.name} has a cloud base of about ${num(low.base)} m. The average is fine, but some clouds may be lower.`, { at, fixes: lower(low.base) }); }
    if (fpl.num('RandomizeWeatherOnEachFlight', undefined, 0) === 1) add('note', T('The weather changes on each flight'), T('Condor will vary the weather, so the cloud base can differ from the one worked out here.'));
    return out;
  };

  // What is above the top of airspace: the room there, and what limits it
  const limitText = u => u.next ? T`${u.next.name || u.next.cls} above it (${num(u.hi)} m)` : u.blue ? T`the inversion (${num(u.hi)} m)` : T`the cloud base (${num(u.hi)} m)`;
  const overText = (u, above) => !u || !isFinite(u.hi) ? '' : u.room <= 0 ? T` It cannot be flown over: its top (${num(u.lo)} m) is not below ${limitText(u)}.` : u.room >= above ? T(' There is room above it, but no way up to it.') : T` Above it: only ${num(u.room)} m between its top (${num(u.lo)} m) and ${limitText(u)}. Wanted: ${num(above)} m.`;
  // The lowest airspace over a place on the lines, without penalty zones
  const lowest = r => { let room = Infinity, by = null; for (const s of r.over) if (!s.free && !s.penalty) { const v = TC.shutFrom(s, r.x, r.y, r.ground) - r.ground; if (v < room) { room = v; by = s; } } return { room, by }; };
  TC.checkRoom = function (fpl, t, terrain, air, grid, along) {
    const out = [], group = 'Airspace', ZONES = 'Penalty zones', least = TC.setting(t, 'Check.MinRoom'), above = TC.setting(t, 'Check.MinRoomAbove'), add = (level, title, text, more) => out.push({ level, group, title, text, ...more }); TC.passes(fpl, t, air, terrain, grid, along);
    const sect = fpl.points.map((_, i) => i ? TC.sectorOf(fpl, i) : null), S = sect.map((s, i) => s && TC.sectorAreas(grid, s, s.window ? Infinity : fpl.points[i].height)), legBad = new Set(), at = i => [fpl.points[i].x, fpl.points[i].y];
    const meet = (a, b) => new Set([...a].filter(n => b.has(n))), called = a => a.name || a.cls;
    const name = r => r.by ? `${called(r.by)} (${r.by.cls}, ${r.ground + r.room > TC.floorAt(r.by, r.ground) + 5 ? T`opened by wave airspace up to ${num(r.ground + r.room)} m` : T`from ${TC.levelText(r.by.low)}`})` : '';
    const over = u => overText(u, above), limit = limitText, onlyZones = leg => { const l = along.rows.filter(r => r.leg === leg && r.shut); return l.length && l.every(r => r.by && r.by.penalty) ? { group: ZONES } : {}; };
    const noWay = T`Every way within 40 km of the task crosses an area with less than ${num(least)} m between ground and airspace, and less than ${num(above)} m above the airspace.`;
    // What can be disabled: on a straight line, or in a sector
    const onLine = leg => { const l = along.rows.filter(r => r.leg === leg && r.room < least), shut = l.filter(r => r.shut); return disableFixes(blockers(air, shut.length ? shut : l, least)); };
    const inSector = s => disableFixes(blockers(air, TC.spotsOf(s).map(([x, y]) => ({ x, y, ground: terrain.ground(x, y) })), least));
    // Take-off to start. Only a release in the air can be above airspace.
    const p0 = fpl.points[0], r0 = TC.roomAt(air, terrain, p0.x, p0.y), high = fpl.startType === 2 ? r0.ground + fpl.startHeight : -Infinity, first = TC.sectorAreas(grid, { x: p0.x, y: p0.y, radius: 1, half: Math.PI }, high).set, w0 = grid.wayOver(p0.x, p0.y, air);
    if (r0.room < least && (w0.shut || !w0.up || w0.up.lo >= high)) add('warn', T`${short(fpl, 0)}: only ${num(r0.room)} m of room`, T`Between ground and ${name(r0)}. Wanted: ${num(least)} m.`, { at: at(0), fixes: disableFixes(blockers(air, [{ x: p0.x, y: p0.y, ground: r0.ground }], least)) });
    else if (first.size && S[1].set.size && !meet(first, S[1].set).size) { legBad.add(0); add('error', T('Take-off to start: no way around airspace'), noWay, { leg: 0, fixes: onLine(0), ...onlyZones(0) }); }
    // Then sector by sector, staying in areas that can be reached from the one before
    let now = null, clear = 0;
    for (let i = 1; i < fpl.count; i++) {
      const s = S[i], p = fpl.points[i], r = TC.roomAt(air, terrain, p.x, p.y);
      if (!s.set.size) { const u = r.room < least ? grid.wayOver(p.x, p.y, air).up : null; add('error', T`${TC.placeName(fpl, i)}: not enough room`, T`Less than ${num(least)} m between ground and airspace everywhere in the sector${r.room < least ? T`. In its centre ${num(r.room)} m, below ${name(r)}` : ''}.` + (u && u.room >= above && u.lo >= p.height ? T` The airspace goes up to ${num(u.lo)} m, and the sector only to ${num(p.height)} m.` : over(u)), { at: at(i), fixes: inSector(sect[i]), ...(r.by && r.by.penalty ? { group: ZONES } : {}) }); continue; }
      const next = now ? meet(now, s.set) : s.set;
      if (!next.size) { legBad.add(i - 1); add('error', T`${short(fpl, i - 1)} to ${short(fpl, i)}: no way around airspace`, noWay, { leg: i - 1, fixes: onLine(i - 1), ...onlyZones(i - 1) }); now = s.set; } else now = next;
      if (s.shut > 0.005) add('note', T`${TC.placeName(fpl, i)}: part of the sector has little room`, T`${Math.max(1, Math.round(s.shut * 100))}% of the sector has too little room below and above airspace. The rest is open and can be reached.`, { at: at(i) }); else clear++;
      if (sect[i].guessed) add('note', T`${TC.placeName(fpl, i)}: special sector direction`, T('This sector does not use the usual symmetrical direction. It is checked as if it did.'), { at: at(i) });
    }
    if (clear === fpl.last) add('ok', T('Turnpoints have enough room'), T`Every sector has at least ${num(least)} m between ground and airspace, or ${num(above)} m above the airspace.`);
    // The straight lines. Penalty zones have their own section, TC.checkZones
    let warned = 0; const step = along.total / Math.max(1, along.rows.length - 1);
    for (let leg = 0; leg < fpl.last; leg++) {
      const runs = [], flown = new Map(), rows = along.rows.filter(r => r.leg === leg && r.room < least).map(r => ({ ...r, ...lowest(r) })), title = T`${short(fpl, leg)} to ${short(fpl, leg + 1)}`; let run = null;
      let last = null; for (const r of rows) { if (last && r.d - last.d > step * 1.5) run = null; last = r; if (r.shut && r.room < least) { if (!run) runs.push(run = { a: r.d, b: r.d, min: r, names: new Set() }); run.b = r.d; if (r.room < run.min.room || (r.room === run.min.room && r.up && r.up.room < run.min.up.room)) run.min = r; run.names.add(called(r.by)); } else run = null; }
      const names = [...new Set(runs.flatMap(q => [...q.names]))];
      // Airspace on the line that can be flown over everywhere: the place with the least room above it
      for (const r of rows) if (!r.shut && r.up && r.room < least) { const k = called(r.by); if (!names.includes(k) && (!flown.has(k) || r.up.room < flown.get(k).up.room)) flown.set(k, r); }
      const above2 = r => T`${num(r.up.room)} m between its top (${num(r.up.lo)} m) and ${limit(r.up)}`, list = [...flown].sort((p, q) => p[1].up.room - q[1].up.room), tail = fpl.num('RandomizeWeatherOnEachFlight', undefined, 0) ? ' ' + T('Condor will vary the weather, so the cloud base can differ from the one worked out here.') : '';
      if (runs.length) {
        warned++; if (!legBad.has(leg)) {
          const worst = runs.reduce((p, q) => q.min.room < p.min.room ? q : p), from = along.marks[leg];
          add('warn', T`${title}: airspace on the straight line`, T`Less than ${num(least)} m of room at ${runs.slice(0, 3).map(q => `${km(q.a - from)}–${km(q.b - from)} km`).join(', ')}${runs.length > 3 ? T` and ${runs.length - 3} more` : ''}. Least: ${num(worst.min.room)} m, below ${name(worst.min)}.${over(worst.min.up)}${names.length > 1 ? T(' Also: ') + names.filter(n => n !== called(worst.min.by)).slice(0, 4).join(', ') + '.' : ''} ${(leg ? S[leg].set.size : first.size) && S[leg + 1].set.size ? T('Pilots can fly around it.') : ''}`, { at: [worst.min.x, worst.min.y], leg, fixes: onLine(leg) });
        }
      }
      if (list.length === 1) add('note', T`${title}: you can fly over ${list[0][0]}`, above2(list[0][1]) + '.' + tail, { at: [list[0][1].x, list[0][1].y], leg });
      else if (list.length) add('note', T`${title}: you can fly over ${list.length} {1:airspace|airspaces}`, T`At least ${num(above)} m of room above each.` + tail, { list: list.slice(0, 8).map(([k, r]) => `${k}: ${above2(r)}`).concat(list.length > 8 ? [T`and ${list.length - 8} more`] : []), at: [list[0][1].x, list[0][1].y], leg });
    }
    if (!warned && !legBad.size && !along.rows.some(r => r.shut)) add('ok', T('Legs have enough room'), T`Every straight line has at least ${num(least)} m between ground and airspace, or ${num(above)} m above the airspace.`);
    if (fpl.points.some(p => p.x < 0 || p.y < 0 || p.x > terrain.width || p.y > terrain.height)) add('error', T('A turnpoint is outside the landscape'), T('Check that the task and the landscape belong together.'));
    return [...out.filter(f => f.group === group), ...out.filter(f => f.group !== group)];
  };

  // How far the best place of each sector is from the edge of the landscape. Gliders cannot fly in the outermost part: a quarter of a 23.04 km tile, as scenery makers describe it (Condor 2; not in a manual).
  TC.NO_FLYING = 5760;
  TC.checkEdge = function (fpl, t, terrain) {
    const least = TC.setting(t, 'Check.EdgeDistance') * 1000, group = 'Turnpoints'; if (!(least > 0)) return [];
    const inside = (x, y) => Math.min(x, y, terrain.width - x, terrain.height - y), all = fpl.points.slice(1).map((p, k) => { const s = TC.sectorOf(fpl, k + 1); return { p, name: TC.placeName(fpl, k + 1), d: Math.max(...TC.spotsOf(s).map(q => inside(...q))) }; }), bad = all.filter(q => q.d < least);
    if (!bad.length) { const q = all.reduce((a, b) => b.d < a.d ? b : a); return [{ level: 'ok', group, title: T('Turnpoints are far enough from the edge of the landscape'), text: T`The nearest is ${q.name}, ${km(q.d)} km from the edge. Wanted: at least ${km(least)} km.`, at: [q.p.x, q.p.y] }]; }
    return bad.map(q => ({ level: 'warn', group, same: 'edge ' + q.name, at: [q.p.x, q.p.y], title: q.d <= 0 ? T`${q.name} is outside the landscape` : T`${q.name} is only ${km(q.d)} km from the edge of the landscape`,
      text: T`Wanted: at least ${km(least)} km. Measured at the place in the sector that is farthest from the edge.` + (q.d < TC.NO_FLYING ? T` As far as known, Condor does not let gliders fly in the outermost ${km(TC.NO_FLYING)} km, so this sector may be out of reach.` : T` As far as known, Condor does not let gliders fly in the outermost ${km(TC.NO_FLYING)} km, so only about ${km(q.d - TC.NO_FLYING)} km are left here.`) }));
  };

  // One entry for each penalty zone: its heights, which can be changed, the room below and above, and what it costs. `around`: there is a way around everything
  TC.checkZones = function (fpl, t, terrain, all, grid, along, around) {
    const least = TC.setting(t, 'Check.MinRoom'), above = TC.setting(t, 'Check.MinRoomAbove'), group = 'Penalty zones';
    return fpl.penalty.map(z => {
      const a = all && all.find(q => q.penalty && q.zone === z.index), at = [0, 1].map(k => z.points.reduce((s, p) => s + p[k], 0) / z.points.length), low = z.base <= 0 ? T('the ground') : `${num(z.base)} m`, span = T`From ${low} to ${num(z.top)} m above sea level.`;
      const cost = [z.entry > 0 && T`${z.entry} {0:point|points} for entering`, z.minute > 0 && T`${z.minute} {0:point|points} for every minute inside`].filter(Boolean).join(', '), whole = v => !Number.isInteger(v) ? T('Use a whole number of metres.') : v < 0 || v > 10000 ? T('Use 0 to 10 000 m.') : null, line = key => fpl.find(key + z.index, 'Task')[0];
      const base = { group, at, same: 'zone ' + z.index, more: cost ? T`Penalty: ${cost}.` : undefined, fields: [
        line('PZBase') && { key: 'PZBase' + z.index, name: T`${z.name}, bottom`, label: T('Bottom (m)'), value: z.base, wrong: v => whole(v) || (v >= z.top ? T`The bottom has to be below the top (${num(z.top)} m).` : null) },
        line('PZTop') && { key: 'PZTop' + z.index, name: T`${z.name}, top`, label: T('Top (m)'), value: z.top, wrong: v => whole(v) || (v <= z.base ? T`The top has to be above the bottom (${num(z.base)} m).` : null) }].filter(Boolean) };
      if (TC.freeZone(z)) return { ...base, level: 'note', title: T`${z.name}: no penalty for flying in`, text: T`${span} It is not checked.` };
      if (!a || !grid || !grid.limit) return { ...base, level: 'note', title: T`${z.name} in this task`, text: span };
      // Where the straight lines cross it with too little room below
      const rows = along.rows.filter(r => r.over.includes(a) && TC.floorAt(a, r.ground) - r.ground < least), shut = rows.filter(r => r.shut), some = shut.length ? shut : rows, step = along.total / Math.max(1, along.rows.length - 1), legs = new Map();
      for (const r of some) { const l = legs.get(r.leg) || legs.set(r.leg, []).get(r.leg), last = l[l.length - 1]; if (last && r.d - last[1] <= step * 1.5) last[1] = r.d; else l.push([r.d, r.d]); }
      const list = [...legs].map(([leg, l]) => T`${short(fpl, leg)} to ${short(fpl, leg + 1)}` + ': ' + l.slice(0, 3).map(([p, q]) => `${km(p - along.marks[leg])}–${km(q - along.marks[leg])} km`).join(', ') + (l.length > 3 ? T` and ${l.length - 3} more` : ''));
      if (some.length) {
        const size = r => r.up ? r.up.room : -Infinity, r = some.reduce((p, q) => size(q) < size(p) ? q : p), below = Math.min(...some.map(q => TC.floorAt(a, q.ground) - q.ground)), room = T`Room below it: ${num(below)} m.`;
        if (!shut.length) return { ...base, level: 'note', title: T`You can fly over ${z.name}`, text: `${span} ${room} ` + (r.up ? T`Above it: ${num(r.up.room)} m, up to ${limitText(r.up)}.` : ''), list, at: [r.x, r.y] };
        return { ...base, level: 'warn', title: T`${z.name} is on the straight line`, text: `${span} ${room} ` + T`Wanted: ${num(least)} m.` + overText(r.up, above) + (around ? ' ' + T('Pilots can fly around it.') : ''), list, at: [r.x, r.y] };
      }
      // Away from the lines: the least room anywhere in it
      let below = Infinity, top = null; TC.cellsOf(grid, a, (o, x, y) => { below = Math.min(below, Math.max(0, TC.floorAt(a, grid.ground[o]) - grid.ground[o])); const c = grid.limit(x, y); if (!top || c.limit < top.limit) top = c; });
      const free = top ? top.limit - z.top : NaN;
      return { ...base, level: 'ok', title: T`${z.name} is not in the way`, text: span + (isFinite(below) ? ' ' + T`Room below it: ${num(below)} m.` : '') + (isFinite(free) ? ' ' + (free > 0 ? T`Above it: ${num(free)} m, up to ${limitText({ hi: top.limit, blue: top.blue })}.` : T`No room above it: ${limitText({ hi: top.limit, blue: top.blue })}.`) : '') };
    });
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
  // The list of disabled airspace holds numbers only. Condor keeps it when a task moves to another landscape, where the same numbers mean other airspace.
  TC.checkDisabled = function (fpl, all, name, terrain) {
    const most = Math.max(-1, ...fpl.disabled); if (most < all.length) return [];
    const off = all.filter(a => fpl.disabled.has(a.index)), along = TC.alongTask(fpl, off.filter(a => a.points.length), terrain), here = [...new Set(along.rows.flatMap(r => r.over))].sort(TC.lowFirst(Math.min(...along.rows.map(r => r.ground))));
    return [{ level: 'warn', group: 'Airspace', title: T('The list of disabled airspace does not fit this landscape'), text: T`The task disables airspace up to number ${most + 1}, but ${name} has only ${all.length}. The list was probably made for another landscape, or another version of this one, and stayed in the task.` + (off.length ? T` The numbers that exist here still count, so ${off.length} {0:airspace is|airspaces are} left out.` : '') + T(' Check the airspace of this task in Condor.') + (here.length ? T(' Left out on the lines of this task:') : off.length ? T(' None of them is on the lines of this task.') : ''),
      list: here.slice(0, 8).map(a => T`${a.name || a.cls} (${a.cls}), ${TC.levelText(a.low)} to ${TC.levelText(a.high)}`).concat(here.length > 8 ? [T`and ${here.length - 8} more`] : []) }];
  };
  // How long after the start time gliders may still be starting, in seconds: the window, the delay and half an hour
  TC.startsFor = fpl => 3600 * (fpl.num('StartTimeWindow', undefined, 0) + fpl.num('RaceStartDelay', undefined, 0) + 0.5);
  // The lowest cloud base, or inversion on a blue day, at the start point while gliders start
  TC.startCeiling = function (fpl, t) {
    const p = fpl.points[1], at = TC.ceiling(fpl, t, 250, TC.startsFor(fpl)); return at && at(p.x, p.y);
  };
  // Nobody should start above the clouds, but whoever wants that may: always a warning. A task without a maximum start altitude allows that too.
  TC.checkStartClouds = function (fpl, t, terrain) {
    const p = fpl.points[1], margin = TC.setting(t, 'Check.StartBelowCloud'), c = margin > 0 && p.type !== 1 && fpl.find('TPHeight1').length ? TC.startCeiling(fpl, t) : null; if (!c) return [];
    const room = c.limit - Math.round(p.height), bad = room < margin, none = p.height >= 10000, v = Math.floor((c.limit - margin) / 10) * 10, down = bad ? startFix(fpl, t, terrain, T('Lower'), v) : { fixes: [] };
    const title = c.blue ? none ? T('No maximum start altitude, so starts above the inversion are possible') : room < 0 ? T`Maximum start altitude is ${num(-room)} m above the inversion, with blue thermals` : room ? T`Maximum start altitude is ${bad ? T('only ') : ''}${num(room)} m below the inversion, with blue thermals` : T('Maximum start altitude is right at the inversion, with blue thermals')
      : none ? T('No maximum start altitude, so starts above the cloud base are possible') : room < 0 ? T`Maximum start altitude is ${num(-room)} m above the cloud base` : room ? T`Maximum start altitude is ${bad ? T('only ') : ''}${num(room)} m below the cloud base` : T('Maximum start altitude is right at the cloud base');
    const facts = c.blue ? T`Maximum start altitude ${num(p.height)} m, inversion at the start ${num(c.limit)} m (${c.name}).` : T`Maximum start altitude ${num(p.height)} m, cloud base at the start ${num(c.limit)} m (${c.name}).`;
    return [{ level: !bad ? 'ok' : 'warn', group: 'Start', same: room < 0 ? 'start above clouds' : 'start near clouds', at: [p.x, p.y], fixes: down.fixes, title,
      text: facts + (bad ? T` At least ${num(margin)} m below is wanted.` : '') + (c.still ? '' : T` That is the lowest while gliders start, at about ${clockOf(fpl, c.at)}, as the weather zones move.`) + (down.why ? T` It cannot be lowered to ${num(v)} m here: ${down.why}.` : '') }];
  };
  TC.finishCeiling = function (fpl, t) {
    const p = fpl.points[fpl.last], at = TC.ceiling(fpl, t); return at && at(p.x, p.y);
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
      fixes: low && !why ? [{ label: T`Raise finish altitude to ${num(v)} m`, done: T`Minimum finish altitude raised to ${num(v)} m`, title: T`Minimum finish altitude, ${num(v - ground)} m above the ground at the finish`, edits: [{ key: line.key || 'TPWidth' + fpl.last, section: line.section, value: String(v) }] }] : [] }];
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
      const s = TC.sectorOf(fpl, 1), time = TC.startsFor(fpl), high = x => !x.blue && r.altitude <= x.base - margin;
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
    if (r && fpl.find('StartHeight').length) out.push({ key: 'StartHeight', explain: TC.explain(r.tow ? 'towHeight' : 'StartHeight'), label: r.tow ? T('Release height above the airfield (m)') : T('Release height above ground (m)'), value: fpl.startHeight, brief: T('Release height (m)'), small: r.tow ? T`above airfield, now at ${num(r.altitude)} m` : T`above ground, now at ${num(r.altitude)} m`, hint: r.tow ? T`Now released at ${num(r.altitude)} m above sea level, ${num(Math.abs(r.above))} m ${r.above < 0 ? T('below') : T('above')} the ground at the start` : T`Now released at ${num(r.altitude)} m above sea level`, wrong: v => whole(v) || (v > TC.MAX_RELEASE ? T`This page sets no more than ${num(TC.MAX_RELEASE)} m above the ground.` : r.tow && (v <= 0 || v - r.shift < least) ? T`At least ${num(Math.max(1, Math.ceil(least + r.shift)))} m is wanted, for ${num(least)} m above the ground at the start.` : v < least ? T`At least ${num(least)} m above the ground is wanted.` : byRule('StartHeight', v)) });
    if (start.type !== 1 && fpl.find('TPHeight1').length) { const low = Math.max(start.width, terrain ? terrain.ground(start.x, start.y) : start.z); out.push({ key: 'TPHeight1', explain: TC.explain('TPHeight1'), label: 'Maximum start altitude (m)', value: start.height, small: TC.startHeight(fpl, terrain), hint: T`Above sea level, ${TC.startHeight(fpl, terrain)}`, wrong: v => whole(v) || (v <= low ? T`It has to be above ${num(low)} m, the ${start.width >= low ? T('minimum start altitude') : T('ground at the start')}.` : v > 10000 ? T('At most 10 000 m.') : byRule('TPHeight1', v)) }); }
    // The finish may be as low as wanted, below the ground too, and the template does not hold it back: its own check reports a difference
    const end = fpl.points[fpl.last], key = 'TPWidth' + fpl.last; if (end.type !== 1 && fpl.find(key).length) out.push({ key, explain: TC.explain('finish'), label: 'Minimum finish altitude (m)', value: end.width, small: end.width > 0 ? TC.finishHeight(fpl, terrain) : T('0 for none'), hint: T('Above sea level') + (end.width > 0 ? `, ${TC.finishHeight(fpl, terrain)}` : T(', 0 for none')), wrong: v => whole(v) || (v < 0 ? T('Use 0 or more.') : v > end.height ? T`The maximum finish altitude is ${num(end.height)} m.` : null) });
    return out;
  };

  // The task's weather zones, each with a button to take it out
  TC.listZones = function (fpl) {
    const zones = fpl.weather ? fpl.weather.zones : []; if (!zones.length) return [];
    return [{ level: 'note', group: 'Weather', title: T`${zones.length} weather {0:zone|zones} in this task`, text: T('Besides the base weather, which always stays.'), fixes: zones.map(z => ({ label: T`Remove ${z.name}`, done: T`${z.name} removed`, title: T('The task file waits for your approval'), change: f => f.removeZone(z.index) })) }];
  };

  TC.checkTemplate = function (fpl, t) {
    const { wrong, missing, checked } = TC.compare(t, fpl), out = [];
    for (const w of wrong) {
      const d = TC.describe(w.key, fpl.last), s = /^WeatherZone/.test(w.section) ? ` (${fpl.get('Name', w.section) || w.section})` : '';
      if (w.rule.op === 'season') { out.push({ level: 'warn', group: 'Template', title: d.label, explain: TC.explain(w.key), now: `${TC.show(d, w.value)} (${T(TC.seasonOf(+w.value, fpl.south))})`, wanted: `${T(w.rule.value)} (${TC.seasonMonths(w.rule.value, fpl.south)})`, key: w.key, text: T`The button sets ${TC.show(d, w.wanted)}.${fpl.south === undefined ? T(' Counted as north of the equator, because the landscape is not open.') : fpl.south ? T(' This landscape is south of the equator.') : ''}`, edits: [{ key: w.key, section: w.section, value: w.wanted }], fixLabel: T('Fix') }); continue; }
      if (TC.canSpan(w.key) && w.rule.op !== '=') {      // the time can be chosen; halfway between the two limits to begin with
        const r = w.rule, edit = { key: w.key, section: w.section, value: w.wanted }, wanted = r.op === 'between' ? T`from ${TC.show(d, r.value)} to ${TC.show(d, r.to)}` : (r.op === '<' ? T('at most ') : T('at least ')) + TC.show(d, r.value);
        out.push({ level: 'error', group: 'Template', title: d.label, explain: TC.explain(w.key), now: TC.show(d, w.value), wanted, key: w.key, edits: [edit], fixLabel: T('Fix'),
          time: { label: T('Set it to'), get: () => TC.toField(d, edit.value), set: text => { const v = TC.fromField(d, text); if (v === null || !TC.inRule(r, v)) return T`The template asks for a time ${wanted}.`; edit.value = v; return null; } } }); continue;
      }
      const high = w.key === 'StartHeight' && +w.wanted > TC.MAX_RELEASE;
      out.push({ level: 'error', group: 'Template', title: (/^TP/.test(w.key) && d.group !== 'Single turnpoints' ? d.group + ': ' : '') + d.label + s, explain: TC.explain(w.key), now: TC.show(d, w.value), wanted: { '=': '', '<': T('at most '), '>': T('at least ') }[w.rule.op] + TC.show(d, w.wanted), key: w.key, ...(high ? { text: T`This page sets no release height above ${num(TC.MAX_RELEASE)} m, so this can only be changed in Condor.` } : { edits: [{ key: w.key, section: w.section, value: w.wanted }], fixLabel: T('Fix') }) });
    }
    if (missing.length) out.push({ level: 'note', group: 'Template', title: T`${missing.length} {0:setting is|settings are} not in this task`, text: missing.map(k => TC.describe(k, fpl.last).label + ' (' + k + ')').slice(0, 8).join(', ') + (missing.length > 8 ? T(' and more') : '') });
    if (!wrong.length) out.push({ level: 'ok', group: 'Template', title: T('All settings match the template'), text: T`${checked} {0:setting|settings} checked.` });
    if (!t.rules.some(r => r.key === 'TPHeight1')) out.push({ level: 'note', group: 'Template', title: T('No limit for the start altitude'), text: T`This task allows starts up to ${num(fpl.points[1].height)} m. Add "Maximum altitude" for the start to the template to check it.` });
    return out;
  };
})();
