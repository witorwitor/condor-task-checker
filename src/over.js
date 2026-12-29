// Flying over airspace: the room between its top and the cloud base, or the inversion on a blue day, or the next airspace above.
// A place can be passed with enough room below all airspace (Check.MinRoom) or above some of it (Check.MinRoomAbove). Penalty zones and other airspace are treated alike.
(function () {
  // The lowest limit for thermals over the time of the task, for any place: f(x, y) -> { limit, blue, name, at: seconds, still }. `every`: metres that a moving zone may go between two looks
  // `time`: seconds after the start time, all of the task unless given
  TC.ceiling = function (fpl, t, every = 250, time = TC.flownFor(fpl, t)) {
    const w = fpl.weather; if (!w) return null;
    const zones = w.zones.map(z => { const [mx, my] = TC.zoneMoved(z, time), b = TC.bounds(z.points), e = z.border; return { z, box: [b[0] + Math.min(0, mx) - e, b[1] + Math.min(0, my) - e, b[2] + Math.max(0, mx) + e, b[3] + Math.max(0, my) + e] }; });
    return function (x, y) {
      const near = zones.filter(({ box: b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]).map(q => q.z), here = { ...w, zones: near }, steps = Math.min(2000, Math.ceil(Math.max(0, ...near.map(z => z.moveSpeed)) * time / every)); let low = null, high = -Infinity;
      for (let n = 0; n <= steps; n++) { const at = steps ? time * n / steps : 0, c = TC.weatherAt(TC.weatherLater(here, at), x, y), limit = Math.round(c.blue ? c.inversion : c.base); if (!low || limit < low.limit) low = { limit, blue: c.blue, name: c.name, at }; high = Math.max(high, limit); }
      return { ...low, still: high === low.limit };
    };
  };
  // The closed heights of all airspace at a place, joined where they touch: [[from, to, [airspace]]], from the lowest up
  const blocks = function (air, x, y, ground) {
    const list = air.flatMap(a => TC.closedAt(a, x, y, ground).map(([p, q]) => [Math.max(p, ground), q, [a]])).sort((p, q) => p[0] - q[0]), out = [];
    for (const b of list) { const last = out[out.length - 1]; if (last && b[0] <= last[1] + 5) { last[1] = Math.max(last[1], b[1]); last[2].push(...b[2]); } else out.push(b); }
    return out;
  };
  // The open heights above the lowest closed ones: [{ lo, hi, under: [airspace], next: the airspace above, or undefined where the weather is the limit }]
  const gaps = (list, limit) => list.map((b, i) => ({ lo: b[1], hi: Math.min(limit, list[i + 1] ? list[i + 1][0] : Infinity), under: b[2], next: list[i + 1] && list[i + 1][0] < limit ? list[i + 1][2][0] : undefined }));
  const CLIMB = 100;      // to get from one open height to the open height beside it, the two have to share this much

  // Works out where the task can be flown. It adds to the grid: area (a number for each cell with enough room below), upper (cell -> open heights above), open (1 where a cell can be passed);
  // and to each row along the task with too little room below: up (the best open height above), shut (true when it cannot be passed).
  // Open heights above count only where pilots can get to them from below, somewhere around the task.
  TC.passes = function (fpl, t, air, terrain, g, along) {
    const least = TC.setting(t, 'Check.MinRoom'), above = TC.setting(t, 'Check.MinRoomAbove'), { w, h, room, ground, cell, x0, y0 } = g, n = w * h, limits = new Map(), at = TC.ceiling(fpl, t, 1000), TILE = 500;
    const limit = (x, y) => { if (!at) return { limit: -Infinity }; const i = Math.floor(x / TILE), j = Math.floor(y / TILE), k = i * 1e5 + j; let c = limits.get(k); if (!c) limits.set(k, c = at((i + 0.5) * TILE, (j + 0.5) * TILE)); return c; };
    const all = fpl.weather ? [fpl.weather.base, ...fpl.weather.zones] : [], highest = Math.min(Math.max(-Infinity, ...all.map(z => TC.cloudOf(z).base)), Math.max(-Infinity, ...all.map(z => z.inversion)));
    // Which airspace lies over the cells with too little room
    const over = new Map(); for (const a of air) TC.cellsOf(g, a, o => { if (room[o] < least) { const l = over.get(o); if (l) l.push(a); else over.set(o, [a]); } });
    const upper = new Map(), area = g.area = new Int32Array(n);
    for (const [o, list] of over) {
      if (!list.some(a => TC.topAt(a, ground[o]) + above <= highest)) continue; const x = x0 + (o % w + 0.5) * cell, y = y0 + (Math.floor(o / w) + 0.5) * cell, found = gaps(blocks(list, x, y, ground[o]), limit(x, y).limit).filter(q => q.hi - q.lo >= above);
      if (found.length) upper.set(o, found.map(q => ({ lo: q.lo, hi: q.hi, area: 0 })));
    }
    // Areas joined together, over and under airspace. An area is good when it has a place with enough room below.
    const good = [false]; let count = 0;
    const flood = function (cell0, first) {
      const stack = [[cell0, first]], id = ++count; good[id] = false; if (first) first.area = id; else area[cell0] = id;
      while (stack.length) {
        const [o, q] = stack.pop(), i = o % w, lo = q ? q.lo : ground[o], hi = q ? q.hi : ground[o] + room[o]; if (!q) good[id] = true;
        for (const p of [i > 0 ? o - 1 : -1, i < w - 1 ? o + 1 : -1, o - w, o + w]) {
          if (p < 0 || p >= n) continue;
          if (!area[p] && room[p] >= least && (!q || Math.min(hi, ground[p] + room[p]) - Math.max(lo, ground[p]) >= CLIMB)) { area[p] = id; stack.push([p, null]); }
          const ups = upper.size && upper.get(p); if (ups) for (const u of ups) if (!u.area && Math.min(hi, u.hi) - Math.max(lo, u.lo) >= CLIMB) { u.area = id; stack.push([p, u]); }
        }
      }
    };
    for (let o = 0; o < n; o++) if (!area[o] && room[o] >= least) flood(o, null);
    for (const [o, list] of upper) for (const u of list) if (!u.area) flood(o, u);
    for (const [o, list] of upper) { const left = list.filter(u => good[u.area]); if (left.length) upper.set(o, left); else upper.delete(o); }
    g.upper = upper; g.open = new Uint8Array(n); for (let o = 0; o < n; o++) g.open[o] = area[o] || upper.has(o) ? 1 : 0;
    g.limit = limit; for (const r of along.rows) { const q = TC.wayOver(g, air === r.over ? air : r.over.filter(a => !a.free), limit, r, least, above); r.up = q.up; r.shut = q.shut; }
    g.wayOver = (x, y, list) => { const gr = terrain.ground(x, y); return TC.wayOver(g, list.filter(a => TC.covers(a, x, y)), limit, { x, y, ground: gr, room: TC.roomAt(list, terrain, x, y).room }, least, above); };
    return g;
  };
  // At one place: { up: the best open height above and what limits it, shut }
  TC.wayOver = function (g, air, limit, r, least, above) {
    if (r.room >= least) return { up: null, shut: false };
    const c = limit(r.x, r.y), up = gaps(blocks(air, r.x, r.y, r.ground), c.limit).sort((p, q) => (q.hi - q.lo) - (p.hi - p.lo))[0]; if (!up) return { up: null, shut: false };
    up.blue = c.blue; up.room = up.hi - up.lo; const i = Math.floor((r.x - g.x0) / g.cell), j = Math.floor((r.y - g.y0) / g.cell), o = j * g.w + i, inside = i >= 0 && j >= 0 && i < g.w && j < g.h;
    up.reached = !inside || !!g.open[o] || g.room[o] >= least; return { up, shut: !(up.room >= above && up.reached) };
  };
})();
