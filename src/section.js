// The cross section along the straight lines of the task
(function () {
  const T = TC.T;
  const S = TC.section = {}, L = 56, R = 14, TOP = 34, B = 26; let cv, tip, data = null, rowAt = null;
  // Airspace that begins less than this above the ground is always on the picture
  const MARGIN = 3000, STEP = 500, LOWEST = 1000, HIGHEST = 15000; let own = 0, shown = 0;      // own: the top set by hand, 0 = chosen here
  S.seen = rows => { let top = 0; for (const r of rows) for (const s of r.over) { const f = TC.floorAt(s, r.ground); if (f - r.ground < MARGIN) top = Math.max(top, f + 500); } return top; };
  S.top = () => shown;
  // How: 1 higher, -1 lower, 0 back to the automatic scale
  S.scale = function (how) { own = how ? Math.max(LOWEST, Math.min(HIGHEST, how > 0 ? Math.floor(shown / STEP + 1) * STEP : Math.ceil(shown / STEP - 1) * STEP)) : 0; S.draw(); return own; };
  const num = v => Math.round(v).toLocaleString('en-GB').replace(/,/g, '\u00a0');
  S.start = function (canvas, box) {
    cv = canvas; tip = box; new ResizeObserver(() => S.draw()).observe(cv.parentElement);
    cv.addEventListener('pointermove', e => { if (!data) return; const r = cv.getBoundingClientRect(), u = (e.clientX - r.left - L) / (r.width - L - R); if (u < 0 || u > 1) return leave(); show(u * data.along.total, e.clientX - r.left, r); });
    cv.addEventListener('pointerleave', leave);
    cv.addEventListener('click', () => { if (rowAt) TC.map.go(rowAt.x, rowAt.y, false); });
  };
  function leave() { rowAt = null; tip.hidden = true; S.draw(); if (data) TC.map.point(null); }
  function show(d, px, r) {
    const rows = data.along.rows; let a = 0, b = rows.length - 1; while (a < b) { const m = (a + b) >> 1; if (rows[m].d < d) a = m + 1; else b = m; } rowAt = rows[a]; S.draw(); TC.map.point(rowAt.x, rowAt.y);
    const q = rowAt, line = (t, tag) => { const e = document.createElement(tag); e.textContent = t; return e; }, high = cv.parentElement.clientHeight;
    tip.replaceChildren(line(T`${TC.shortName(data.fpl, q.leg)} to ${TC.shortName(data.fpl, q.leg + 1)}, ${TC.km(q.d - data.along.marks[q.leg])} km`, 'h4'), line(isFinite(q.room) ? T`Room below airspace ${num(q.room)} m` : T('No airspace to stay out of above'), 'p'), ...(q.up && q.up.room > 0 && isFinite(q.up.room) ? [line(T`Room above it ${num(q.up.room)} m`, 'p')] : []), ...TC.airRows(q.over, q.ground, Math.max(2, Math.floor((high - 85) / 20)), true, q.x, q.y));
    tip.hidden = false; const w = tip.offsetWidth; tip.style.top = Math.max(2, Math.min(40, high - tip.offsetHeight - 4)) + 'px'; tip.style.left = Math.max(4, px + w + 24 > r.width ? px - w - 14 : px + 14) + 'px';
  }
  S.set = function (d) { data = d; rowAt = null; tip.hidden = true; S.draw(); };
  S.draw = function () {
    if (!cv) return; const W = cv.clientWidth, H = cv.clientHeight, k = window.devicePixelRatio || 1; cv.width = W * k; cv.height = H * k; const g = cv.getContext('2d'); g.scale(k, k); g.clearRect(0, 0, W, H); if (!data || W < 200 || H < 90) return;
    const { along, fpl, least, release } = data, rows = along.rows; g.font = '12px system-ui, "Segoe UI", sans-serif';
    let peak = 0, floor = Infinity, low = Infinity; for (const r of rows) { peak = Math.max(peak, r.ground); low = Math.min(low, r.ground); for (const s of r.over) floor = Math.min(floor, TC.floorAt(s, r.ground)); }
    const startMax = fpl.points[1].type === 0 && fpl.points[1].height > 0 && fpl.points[1].height < 9000 ? fpl.points[1].height : 0;
    const auto = Math.max(peak + 800, release ? release.altitude + 400 : 0, startMax + 400, isFinite(floor) ? Math.min(floor + 900, 7000) : 0, low + least + 400, S.seen(rows), ...rows.filter(r => r.up && !r.shut).map(r => r.up.hi + 200)), top = own || auto; shown = top;
    const X = d => L + d / along.total * (W - L - R), Y = a => TOP + (1 - a / top) * (H - TOP - B), base = H - B;
    // grid
    const step = [100, 200, 500, 1000, 2000].find(s => (H - TOP - B) / (top / s) >= 24) || 5000; g.lineWidth = 1; g.textBaseline = 'middle'; g.textAlign = 'right';
    for (let a = 0; a <= top; a += step) { g.strokeStyle = '#2c3038'; g.beginPath(); g.moveTo(L, Y(a) + 0.5); g.lineTo(W - R, Y(a) + 0.5); g.stroke(); g.fillStyle = '#a4a8af'; g.fillText(num(a) + ' m', L - 6, Y(a)); }
    g.save(); g.beginPath(); g.rect(L, TOP, W - L - R, H - TOP - B); g.clip();
    // airspace: each stretch as one shape
    const open = new Map(), shapes = [];
    rows.forEach((r, i) => { for (const s of r.over) { const o = open.get(s); if (o && o.to === i - 1) { o.to = i; o.rows.push(r); } else { const n = { s, to: i, rows: [r] }; open.set(s, n); shapes.push(n); } } });
    shapes.sort((p, q) => q.rows.length - p.rows.length);
    for (const { s, rows: q } of shapes) {
      const c = TC.AIR_COLOUR[TC.airKind(s)], x1 = X(q[0].d), x2 = Math.max(x1 + 2, X(q[q.length - 1].d)); g.beginPath(); g.moveTo(x1, Y(TC.floorAt(s, q[0].ground))); for (const r of q) g.lineTo(X(r.d), Y(TC.floorAt(s, r.ground))); g.lineTo(x2, Y(TC.floorAt(s, q[q.length - 1].ground))); g.lineTo(x2, Y(TC.topAt(s, q[q.length - 1].ground))); for (let i = q.length - 1; i >= 0; i--) g.lineTo(X(q[i].d), Y(TC.topAt(s, q[i].ground))); g.closePath();
      g.globalAlpha = s.free ? 0.05 : 0.18; g.fillStyle = c; g.fill(); g.globalAlpha = s.off ? 0.5 : 1; g.strokeStyle = c; g.lineWidth = 1.5; g.setLineDash(s.off ? [3, 7] : { e: [6, 5], free: [6, 5] }[TC.airKind(s)] || []); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    }
    // stretches with too little room
    g.fillStyle = 'rgba(250,178,25,.30)'; let run = null; rows.forEach((r, i) => { if (r.shut) run = run ?? i; if (run !== null && (!r.shut || i === rows.length - 1)) { g.fillRect(X(rows[run].d), TOP, Math.max(2, X(r.d) - X(rows[run].d)), base - TOP); run = null; } });
    // ground
    g.beginPath(); g.moveTo(X(0), base); for (const r of rows) g.lineTo(X(r.d), Y(r.ground)); g.lineTo(X(along.total), base); g.closePath(); g.fillStyle = '#4b4a40'; g.fill(); g.beginPath(); rows.forEach((r, i) => i ? g.lineTo(X(r.d), Y(r.ground)) : g.moveTo(X(r.d), Y(r.ground))); g.strokeStyle = '#b9ad8a'; g.lineWidth = 1.5; g.stroke();
    // the height needed below airspace
    g.beginPath(); rows.forEach((r, i) => i ? g.lineTo(X(r.d), Y(r.ground + least)) : g.moveTo(X(r.d), Y(r.ground + least))); g.strokeStyle = 'rgba(250,178,25,.65)'; g.lineWidth = 1; g.setLineDash([3, 4]); g.stroke(); g.setLineDash([]);
    // names of airspace, where they fit
    const used = []; g.textAlign = 'left'; for (const { s, rows: q } of shapes) { const x1 = Math.max(L, X(q[0].d)) + 6, x2 = X(q[q.length - 1].d) - 4, text = s.name || s.cls, w = g.measureText(text).width, y = Math.max(...q.map(r => -Y(TC.floorAt(s, r.ground)))) * -1 - 9; if (w > x2 - x1 || y < TOP + 6 || used.some(u => x1 < u[1] && x1 + w > u[0] && Math.abs(y - u[2]) < 14)) continue; used.push([x1, x1 + w, y]); g.fillStyle = '#efefef'; g.fillText(text, x1, y); }
    // where the task goes over airspace: the open height above it, at the place with the least
    let way = null; const ways = []; rows.forEach(r => { if (r.up && !r.shut) { if (!way) ways.push(way = { from: r, min: r }); way.to = r; if (r.up.room < way.min.up.room) way.min = r; } else way = null; });
    for (const { from, to, min } of ways) { const x = Math.round((X(from.d) + X(to.d)) / 2) + 0.5, a = Y(min.up.hi), b = Y(min.up.lo), text = num(min.up.room) + ' m'; if (b - a < 12) continue; g.strokeStyle = '#efefef'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, a); g.lineTo(x, b); for (const [y, s] of [[a, 1], [b, -1]]) { g.moveTo(x - 4, y + 5 * s); g.lineTo(x, y); g.lineTo(x + 4, y + 5 * s); } g.stroke(); g.fillStyle = '#efefef'; g.fillText(text, x + 7, (a + b) / 2); }
    // turnpoints
    g.strokeStyle = 'rgba(255,213,74,.55)'; along.marks.forEach(d => { const x = Math.round(X(d)) + 0.5; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, base); g.stroke(); });
    if (startMax) { const x = X(along.marks[1]); g.strokeStyle = '#ffd54a'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 9, Y(startMax)); g.lineTo(x + 9, Y(startMax)); g.stroke(); g.fillStyle = '#efefef'; g.fillText(T`max start ${num(startMax)} m`, x + 13, Y(startMax)); }
    if (release) { const x = release.tow ? X(along.marks[1]) - 6 : X(0) + 6, left = release.tow && x - L > 70, y = Y(release.altitude); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.fillStyle = '#efefef'; g.textAlign = left ? 'right' : 'left'; g.fillText(T('release'), left ? x - 9 : x + 9, y); g.textAlign = 'left'; }
    if (rowAt) { const x = X(rowAt.d); g.strokeStyle = '#338ced'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, base); g.stroke(); }
    g.restore();
    // names of the turnpoints above, distance below
    g.textAlign = 'left'; g.fillStyle = '#efefef'; let end = -99; along.marks.forEach((d, i) => { const t = TC.shortName(fpl, i), w = g.measureText(t).width, x = Math.max(i ? end + 10 : L - 40, Math.min(W - R - w, X(d) - w / 2)); if (x > X(d) + 25 || x + w > W) return; g.fillText(t, x, TOP - 10); end = x + w; });
    g.fillStyle = '#a4a8af'; g.textAlign = 'center'; const kmStep = [1, 2, 5, 10, 20, 50, 100, 200].find(s => (W - L - R) / (along.total / 1000 / s) >= 70) || 500; for (let d = 0; d <= along.total / 1000; d += kmStep) g.fillText(d + ' km', Math.min(W - R - 18, X(d * 1000)), H - 12);
  };
})();
