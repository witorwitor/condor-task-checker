// Airspace files (.air, OpenAir). The order matters: a task's list of disabled airspaces counts the AC lines from 0.
(function () {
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
      if (k === 'AC') { a = { index: list.length, cls: rest, name: '', low: null, high: null, points: [] }; list.push(a); dir = 1; centre = null; continue; }
      if (!a) continue;
      if (k === 'AN') a.name = rest;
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
  // Like Condor: C and D blue, E green, everything else red
  TC.airKind = a => /^(C|D|CTR|CTA|TMA)$/i.test(a.cls) ? 'cd' : /^E$/i.test(a.cls) ? 'e' : 'other';
  TC.levelText = l => l.agl ? (l.v < 1 ? 'ground' : Math.round(l.v) + ' m above ground') : Math.round(l.v) + ' m';
  TC.penaltyAsAir = z => ({ index: -1, cls: 'Penalty zone', name: z.name, low: { v: z.base, agl: z.base <= 0 }, high: { v: z.top, agl: false }, points: z.points, box: TC.bounds(z.points), penalty: true });
  TC.floorAt = (a, ground) => a.low.agl ? ground + a.low.v : Math.max(a.low.v, ground);
  TC.topAt = (a, ground) => a.high.agl ? ground + a.high.v : a.high.v;
  TC.covers = (a, x, y) => x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3] && TC.inside(a.points, x, y);
})();
