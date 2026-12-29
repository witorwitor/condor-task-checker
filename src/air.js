// Airspace files (.air, OpenAir). The order matters: a task's list of disabled airspaces counts the AC lines from 0.
(function () {
  const T = TC.T;
  const FT = 0.3048;
  // -> {v: metres, agl: above ground?}
  TC.level = function (s) {
    const u = String(s || '').toUpperCase().replace(/\s+/g, ' ').trim(); let m;
    if (/^(GND|SFC|SURFACE)/.test(u)) return { v: 0, agl: true };
    if (/^UNL/.test(u)) return { v: 30000, agl: false };
    if ((m = /^FL ?(\d+)/.exec(u))) return { v: +m[1] * 100 * FT, agl: false };
    if (!(m = /^([\d.]+) ?(FT|F\b|M(?!SL))?/.exec(u))) return null;
    return { v: +m[1] * (m[2] && m[2][0] === 'M' ? 1 : FT), agl: /AGL|GND|SFC|ASFC/.test(u) };      // no unit means feet
  };
  function places(s, project) {
    const out = [], re = /(\d+):(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?\s*([NS])[\s,]*(\d+):(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?\s*([EW])/gi; let m;
    while ((m = re.exec(s))) {
      const lat = (+m[1] + m[2] / 60 + (m[3] || 0) / 3600) * (/s/i.test(m[4]) ? -1 : 1), lon = (+m[5] + m[6] / 60 + (m[7] || 0) / 3600) * (/w/i.test(m[8]) ? -1 : 1);
      out.push(project(lat, lon));
    }
    return out;
  }
  const NM = 1852;
  // project: (lat, lon) -> Condor metres
  TC.readAir = function (text, project) {
    const list = []; let a = null, centre = null, dir = 1, bad = 0;
    const arc = (c, r, from, to) => { let d = to - from; if (dir > 0) while (d <= 0) d += 2 * Math.PI; else while (d >= 0) d -= 2 * Math.PI; const n = Math.max(2, Math.ceil(Math.abs(d) / 0.08)); for (let k = 0; k <= n; k++) { const t = from + d * k / n; a.points.push([c[0] - Math.sin(t) * r, c[1] + Math.cos(t) * r]); } };
    const bearing = (c, p) => Math.atan2(-(p[0] - c[0]), p[1] - c[1]);
    for (const raw of text.split(/\r\n|\n|\r/)) {
      const line = raw.replace(/\*.*$/, '').trim(); if (!line) continue;
      const k = line.slice(0, 2).toUpperCase(), rest = line.slice(2).trim();
      if (k === 'AC') { a = { index: list.length, cls: rest, type: '', name: '', low: null, high: null, points: [] }; list.push(a); dir = 1; centre = null; continue; }
      if (!a) continue;
      if (k === 'AN') a.name = rest;
      else if (k === 'AY') a.type = rest;                     // some files say more than the class: P, Q, R, W
      else if (k === 'AL') { a.lowText = rest; a.low = TC.level(rest); }
      else if (k === 'AH') { a.highText = rest; a.high = TC.level(rest); }
      else if (k === 'DP') { const p = places(rest, project); if (p.length) a.points.push(p[0]); else bad++; }
      else if (/^V\s+X\s*=/i.test(line)) { centre = places(line, project)[0] || null; if (!centre) bad++; }
      else if (/^V\s+D\s*=/i.test(line)) dir = line.includes('-') ? -1 : 1;
      else if (k === 'DC') { const r = parseFloat(rest) * NM; if (centre && r > 0) for (let i = 0; i <= 72; i++) a.points.push([centre[0] + Math.cos(i * Math.PI / 36) * r, centre[1] + Math.sin(i * Math.PI / 36) * r]); else bad++; }
      else if (k === 'DB') { const p = places(rest, project); if (centre && p.length === 2) arc(centre, Math.hypot(p[0][0] - centre[0], p[0][1] - centre[1]), bearing(centre, p[0]), bearing(centre, p[1])); else bad++; }
      else if (k === 'DA') { const v = rest.split(',').map(parseFloat); if (centre && v.length === 3 && v.every(isFinite)) arc(centre, v[0] * NM, v[1] * Math.PI / 180, v[2] * Math.PI / 180); else bad++; }
    }
    for (const s of list) {
      if (!s.low || !s.high) { bad++; s.low = s.low || { v: 0, agl: true }; s.high = s.high || { v: 30000, agl: false }; }     // unreadable: the careful assumption
      if (s.points.length < 3) { s.points = []; bad++; } s.box = TC.bounds(s.points);
    }
    list.bad = bad; return list;
  };
  // Which airspace costs no penalty, from its class (the AC line), so that it works for every landscape. Condor's manual does not say. From its forum
  // (viewtopic.php?p=192702, January 2025): none in W, E and G, and W goes before any airspace it overlaps. The forum also says that a type (AY line) W or GSEC
  // counts as W. A pilot found a class C zone of type W to be plain class C in Condor, so the type is left out for the other classes: a wrong "allowed" costs points, a wrong warning does not.
  // The one exception is unclassified airspace, seen in Condor: type W is green (allowed here, but it opens nothing), type R is closed.
  const WAVE = /^(W|GSEC)$/i;
  TC.isAllowed = function (t) {
    const rule = t.rules.find(r => r.key === 'Check.AllowedClasses'), classes = (rule ? rule.value : TC.DEFAULTS['Check.AllowedClasses']).toUpperCase().split(/[,;]/).map(s => s.trim()).filter(Boolean);
    return a => !a.penalty && (classes.includes(a.cls.toUpperCase()) || (/^UNCLASSIFIED$/i.test(a.cls) && WAVE.test(a.type) && classes.includes('W')));
  };
  // An active wave airspace opens any other airspace where the two overlap, in area and in height, but no penalty zone.
  // Marks what is allowed (free), and gives every other airspace the wave airspaces that may open it. Returns the airspace that is still to stay out of.
  // `off`: it costs nothing in this task. Condor takes points for entering airspace, and for a penalty zone both for entering and for every minute inside (manual, Penalty zone entrance).
  TC.freeAirspace = fpl => fpl.num('PenaltyAirspaceEnterance') === 0;
  TC.freeZone = z => z.entry === 0 && !(z.minute > 0);
  TC.sortAir = function (t, air, fpl) {
    const allowed = TC.isAllowed(t), none = !!fpl && TC.freeAirspace(fpl); for (const a of air) { a.off = a.penalty ? !!a.none : none; a.free = a.off || allowed(a); } const wave = air.filter(a => a.free && WAVE.test(a.cls));
    for (const a of air) a.waves = a.free || a.penalty ? [] : wave.filter(w => w.box[0] <= a.box[2] && w.box[2] >= a.box[0] && w.box[1] <= a.box[3] && w.box[3] >= a.box[1]);
    return air.filter(a => !a.free);
  };
  // The wave airspaces that open a part of this airspace at a place inside it
  TC.openedBy = (a, x, y, ground) => (a.waves || []).filter(w => TC.covers(w, x, y) && Math.min(TC.topAt(w, ground), TC.topAt(a, ground)) - Math.max(TC.floorAt(w, ground), TC.floorAt(a, ground)) > 5);
  // The heights that are still closed at a place inside it, from the lowest up: [[from, to]]
  TC.closedAt = function (a, x, y, ground) {
    const top = TC.topAt(a, ground); if (top <= ground) return []; let left = [[TC.floorAt(a, ground), top]];
    if (a.waves && a.waves.length) for (const w of TC.openedBy(a, x, y, ground)) { const lo = TC.floorAt(w, ground), hi = TC.topAt(w, ground); left = left.flatMap(([p, q]) => hi <= p || lo >= q ? [[p, q]] : [[p, lo], [hi, q]].filter(([m, n]) => n - m > 5)); }      // a few metres are rounding
    return left;
  };
  // The lowest closed height at a place inside it. Infinity: nothing is closed.
  TC.shutFrom = (a, x, y, ground) => { if (!a.waves || !a.waves.length) return TC.topAt(a, ground) > ground ? TC.floorAt(a, ground) : Infinity; const c = TC.closedAt(a, x, y, ground); return c.length ? c[0][0] : Infinity; };
  // Like Condor: C and D blue, what is allowed (free: W, E, G) green, everything else red
  TC.airKind = a => a.free && !a.off ? 'free' : /^(C|D|CTR|CTA|TMA)$/i.test(a.cls) ? 'cd' : /^E$/i.test(a.cls) ? 'e' : 'other';
  TC.levelText = l => l.agl ? (l.v < 1 ? T('ground') : T`${Math.round(l.v)} m above ground`) : Math.round(l.v) + ' m';
  TC.penaltyAsAir = z => ({ index: -1, cls: 'Penalty zone', name: z.name, low: { v: z.base, agl: z.base <= 0 }, high: { v: z.top, agl: false }, points: z.points, box: TC.bounds(z.points), penalty: true, zone: z.index, none: TC.freeZone(z) });
  TC.floorAt = (a, ground) => a.low.agl ? ground + a.low.v : Math.max(a.low.v, ground);
  TC.topAt = (a, ground) => a.high.agl ? ground + a.high.v : a.high.v;
  // For every list of airspaces: the one nearest to the ground first
  TC.lowFirst = ground => (p, q) => TC.floorAt(p, ground) - TC.floorAt(q, ground) || TC.topAt(p, ground) - TC.topAt(q, ground);
  TC.covers = (a, x, y) => x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3] && TC.inside(a.points, x, y);
})();
