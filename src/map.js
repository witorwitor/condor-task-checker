// The map: background, airspace, areas with little room, weather zones, sectors and the task
(function () {
  const T = TC.T;
  const COLOUR = TC.AIR_COLOUR = { cd: '#3987e5', e: '#3fb58a', other: '#c93f4f', free: '#3fb58a' };
  const OTM = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, SRTM. Map style © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)';
  const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  TC.BACKGROUNDS = { topo: { name: 'Terrain map', url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', max: 17, credit: OTM }, street: { name: 'Street map', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, credit: OSM } };
  const M = TC.map = {}; let map, tiles, layers = {}, hover, project;
  M.start = function (el) {
    map = L.map(el, { preferCanvas: true, zoomControl: true, attributionControl: true, zoomSnap: 0.5 }).setView([46, 9], 6); map.attributionControl.setPrefix('');
    for (const k of ['room', 'air', 'weather', 'task']) layers[k] = L.layerGroup().addTo(map); M.map = map; el.append($under);
    map.on('mousemove', e => { if (!waiting) requestAnimationFrame(showUnder); waiting = e.latlng; }); map.on('mouseout', () => { waiting = null; $under.hidden = true; }); map.on('click', e => picked(e.latlng)); map.on('moveend', () => M.placeTags()); map.on('zoomend', () => { M.placeTags(); M.placeNames(); });
    for (const [k, z] of [['zones', 430], ['tasks', 450]]) { const p = map.createPane(k); p.style.zIndex = z; p.style.pointerEvents = 'none'; }      // clicks go through to the airspace below
    M.renderer = L.canvas({ pane: 'tasks' }); M.zoneRenderer = L.canvas({ pane: 'zones' });
  };
  M.background = function (id) { if (tiles) tiles.remove(); const b = TC.BACKGROUNDS[id]; tiles = L.tileLayer(b.url, { maxZoom: 18, maxNativeZoom: b.max, attribution: b.credit, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(map); };
  // Nothing of the task before may stay when the next one cannot be drawn
  M.clear = () => { for (const k in layers) layers[k].clearLayers(); tags = []; if (hover) hover.remove(); hover = null; M.under(null); };
  M.brightness = v => { map.getPane('tilePane').style.filter = `saturate(.55) brightness(${v / 100})`; };
  M.show = (k, on) => on ? layers[k].addTo(map) : layers[k].remove();
  // onPlace: called with the place that was clicked on the map, airspace or not
  M.onPlace = null; const picked = q => { if (M.onPlace && project) M.onPlace(...TC.fromLatLon(project, q.lat, q.lng)); };
  const LL = P => P.map(([x, y]) => TC.toLatLon(project, x, y));
  const card = (...lines) => { const d = document.createElement('div'); lines.filter(Boolean).forEach((s, i) => { const e = document.createElement(i ? 'div' : 'b'); e.textContent = s; d.append(e); }); return d; };

  M.airspace = function (air, below) {
    layers.air.clearLayers();
    // big ones first, so that small ones can be clicked
    const size = a => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    for (const a of [...air].sort((p, q) => size(q) - size(p))) {
      if (!a.points.length || (!a.low.agl && a.low.v >= below)) continue; const c = COLOUR[TC.airKind(a)], ground = a.low.agl && a.low.v < 1;
      L.polygon(LL(a.points), { color: c, weight: a.penalty ? 3 : 1.5, dashArray: a.off ? '3 7' : { e: '6 5', free: '6 5' }[TC.airKind(a)] || null, fillOpacity: a.free ? 0 : ground ? 0.22 : 0.05, opacity: a.off ? 0.5 : 0.9 }).bindPopup(() => card(a.name || T('No name'), T('Class: ') + a.cls + (a.type && a.type !== a.cls ? T(', type: ') + a.type : ''), T('From ') + TC.levelText(a.low) + T(' to ') + TC.levelText(a.high), a.off ? T('No penalty in this task, so it is not checked') : a.free && T('Gliders may fly here, so it is not checked'))).on('click', e => picked(e.latlng)).addTo(layers.air);
    }
  };
  // Shades every place that cannot be passed with enough room below or above airspace: yellow, or red where the task runs through airspace that reaches the ground
  M.room = function (grid, along) {
    layers.room.clearLayers(); if (!grid) return;
    const red = along ? TC.crossed(grid, along) : null, { x0, y0, cell, w, h, open } = grid, c = LL([[x0, y0], [x0 + w * cell, y0], [x0, y0 + h * cell], [x0 + w * cell, y0 + h * cell]]);
    const south = Math.min(...c.map(p => p[0])), north = Math.max(...c.map(p => p[0])), west = Math.min(...c.map(p => p[1])), east = Math.max(...c.map(p => p[1]));
    const merc = lat => Math.asinh(Math.tan(lat * Math.PI / 180)), back = m => Math.atan(Math.sinh(m)) * 180 / Math.PI, W = 900, H = Math.max(50, Math.min(1400, Math.round(W * (merc(north) - merc(south)) / ((east - west) * Math.PI / 180))));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), im = g.createImageData(W, H); let any = false;
    for (let j = 0; j < H; j++) { const lat = back(merc(north) + (merc(south) - merc(north)) * (j + 0.5) / H);
      for (let i = 0; i < W; i++) { const [x, y] = TC.fromLatLon(project, lat, west + (east - west) * (i + 0.5) / W), a = Math.floor((x - x0) / cell), b = Math.floor((y - y0) / cell);
        if (a < 0 || b < 0 || a >= w || b >= h || open[b * w + a]) continue; const o = 4 * (j * W + i); any = true; const [r, n, l] = red && red[b * w + a] ? [214, 28, 44] : [245, 196, 0]; im.data[o] = r; im.data[o + 1] = n; im.data[o + 2] = l; im.data[o + 3] = 155; } }
    g.putImageData(im, 0, 0); if (any) L.imageOverlay(cv.toDataURL(), [[south, west], [north, east]], { interactive: false }).addTo(layers.room);
  };
  // Puts each turnpoint's name on the side of its point where it covers the least: other names, points, the edge of the map
  let tags = []; const OFFSET = { left: [-10, 0], right: [10, 0], top: [0, -10], bottom: [0, 10] };
  M.placeTags = function () {
    const size = map.getSize(), taken = tags.map(({ dot }) => { const c = map.latLngToContainerPoint(dot.getLatLng()); return [c.x - 8, c.y - 8, c.x + 8, c.y + 8]; });
    for (const { dot, side } of [...tags].sort((p, q) => p.rank - q.rank)) {
      const tip = dot.getTooltip(), el = tip.getElement(); if (!el) continue; const c = map.latLngToContainerPoint(dot.getLatLng()), w = el.offsetWidth, h = el.offsetHeight; let best = null, least = Infinity;
      const spots = [side, 'right', 'left', 'bottom', 'top'].flatMap(s => [0, -0.5, 0.5].map(k => s === 'left' || s === 'right' ? [s, 0, Math.round(k * h)] : [s, Math.round(k * w), 0]));      // straight beside the point, or shifted along it
      for (const [s, dx, dy] of spots) {
        const x = c.x + dx + (s === 'left' ? -w - 16 : s === 'right' ? 16 : -w / 2), y = c.y + dy + (s === 'top' ? -h - 16 : s === 'bottom' ? 16 : -h / 2), r = [x, y, x + w, y + h], out = Math.max(0, -x) + Math.max(0, x + w - size.x) + Math.max(0, -y) + Math.max(0, y + h - size.y + 18);      // 18: the line with the map's makers
       
        const inView = c.x >= 0 && c.y >= 0 && c.x <= size.x && c.y <= size.y, cost = (s === side ? 0 : 60) + (dx || dy ? 30 : 0) + (inView ? out * 20 : 0) + taken.reduce((t, q) => t + Math.max(0, Math.min(r[2], q[2]) - Math.max(r[0], q[0])) * Math.max(0, Math.min(r[3], q[3]) - Math.max(r[1], q[1])), 0); if (cost < least) { least = cost; best = { s, r, dx, dy }; }
      }
      tip.options.direction = best.s; tip.options.offset = L.point(OFFSET[best.s]).add([best.dx, best.dy]); tip.update(); taken.push(best.r);
    }
  };
  // Puts each zone's name inside its zone where no turnpoint name covers it, or else close beside it
  let names = [];
  M.placeNames = function () {
    const frame = map.getContainer().getBoundingClientRect(), taken = [...map.getContainer().querySelectorAll('.leaflet-tooltip.strong')].map(e => { const r = e.getBoundingClientRect(); return [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top]; });
    for (const { dot } of tags) { const c = map.latLngToContainerPoint(dot.getLatLng()); taken.push([c.x - 8, c.y - 8, c.x + 8, c.y + 8]); }
    for (const { marker, place, box } of names) {
      const P = place.map(q => { const c = map.latLngToContainerPoint(q); return [c.x, c.y]; }), b = TC.bounds(P), w = box.offsetWidth / 2 + 4, h = box.offsetHeight / 2 + 3, cx = P.reduce((t, q) => t + q[0], 0) / P.length, cy = P.reduce((t, q) => t + q[1], 0) / P.length; let best = [cx, cy], least = Infinity;
      for (let i = 0; i <= 30; i++) for (let j = 0; j <= 30; j++) {
        const x = b[0] - 2 * w + (b[2] - b[0] + 4 * w) * i / 30, y = b[1] - 4 * h + (b[3] - b[1] + 8 * h) * j / 30, whole = [[-w, -h], [w, -h], [w, h], [-w, h]].every(([u, v]) => TC.inside(P, x + u, y + v));
        const cost = Math.hypot(x - cx, y - cy) + (whole ? 0 : 1000) + (taken.some(r => x - w < r[2] && x + w > r[0] && y - h < r[3] && y + h > r[1]) ? 5000 : 0); if (cost < least) { least = cost; best = [x, y]; }
      }
      marker.setLatLng(map.containerPointToLatLng(best)); taken.push([best[0] - w, best[1] - h, best[0] + w, best[1] + h]);
    }
  };
  // chosen: the zone whose weather is shown below the map, drawn stronger. onPick: called with the zone whose name was clicked
  M.weather = function (w, chosen, onPick) {
    layers.weather.clearLayers(); names = []; if (!w) return;
    // As in CLK: a solid line for the zone, a dashed one for the outer edge of its border, a light tint between them. Drawn where they are at the start.
    const o = { renderer: M.zoneRenderer, interactive: false }, pen = (P, w, dash) => { L.polygon(P, { ...o, color: '#000', opacity: 0.45, weight: w + 2.5, dashArray: dash, fill: false }).addTo(layers.weather); L.polygon(P, { ...o, color: '#c78bff', weight: w, dashArray: dash, fill: false }).addTo(layers.weather); };
    for (const z of w.zones) {
      const on = z === chosen, inner = LL(z.points), c = TC.cloudOf(z);
      if (z.border > 0) { const edge = LL(TC.zoneEdge(z.points, z.border)); L.polygon([edge, inner], { ...o, stroke: false, fillColor: '#aa5aff', fillOpacity: on ? 0.38 : 0.2, fillRule: 'evenodd' }).addTo(layers.weather); pen(edge, on ? 2 : 1.2, '7 5'); }
      pen(inner, on ? 4.5 : 2.2, null);
      const label = document.createElement('div'), small = document.createElement('small'); label.textContent = z.name; small.textContent = c.blue ? T('blue thermals') : T`cloud base ${Math.round(c.base / 10) * 10} m`; if (z.over > 0 && !c.blue) small.textContent += `, OD ${+z.over.toFixed(1)}%`; 
      if (z.moveSpeed > 0.01) { const a = document.createElement('span'), move = document.createElement('span'); a.className = 'arrow'; a.textContent = '↑'; a.style.transform = `rotate(${z.moveDir}deg)`; move.className = 'move'; move.append(a, Math.round(z.moveSpeed * 3.6) + ' km/h'); label.append(' ', move); }      // MoveDir is where it goes to, as in CLK
      label.append(small); if (on) label.className = 'on'; if (onPick) { label.classList.add('pick'); label.title = T('Show the weather of this zone'); label.addEventListener('click', e => { e.stopPropagation(); onPick(z); }); }
      const marker = L.marker(inner[0], { pane: 'zones', interactive: false, keyboard: false, icon: L.divIcon({ className: 'zone', html: label, iconSize: [0, 0] }) }).addTo(layers.weather); names.push({ marker, place: inner, box: label });
    }
    M.placeNames();
  };
  // around: metres around the release where airspace counts. onMove: called with the new place when the release was dragged. least, above: the template's heights for the release
  M.task = function (fpl, p, { around, onMove, terrain, least, above, tow = [] }) {
    // The release's name with its height above the ground and above the maximum start altitude, for any place it is dragged to
    const num = v => Math.round(v).toLocaleString('en-GB').replace(/,/g, '\u00a0'), rel = TC.release(fpl, terrain), altitude = rel ? rel.altitude : 0, start = fpl.points[1], limit = start.type !== 1 && start.height < 10000, known = (x, y) => { const b = terrain.box; return x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3]; };
    const tag = (i, x, y) => {
      const d = document.createElement('div'); q = fpl.points[i], line = (t, cls) => { const e = document.createElement('small'); e.textContent = t; if (cls) e.className = cls; d.append(e); }; d.textContent = TC.shortName(fpl, i) + ': ' + q.name;
      if (i === 1 && q.type !== 1) { line(limit ? T`max start altitude ${num(q.height)} m` : T('no max start altitude')); if (limit) line(TC.startHeight(fpl, terrain)); } if (i === fpl.last && q.type !== 1) { line(q.width > 0 ? T`min finish altitude ${num(q.width)} m` : T('no min finish altitude')); if (q.width > 0) line(TC.finishHeight(fpl, terrain)); }
      if (!i && fpl.startType === 0) { line(T`aerotow, release ${num(fpl.startHeight)} m above the airfield`); return d; } if (i !== (fpl.startType === 0 ? 1 : 0) || !rel) return d; if (i) line(T`release at ${num(altitude)} m`);      // an aerotow is released at the start
      const agl = known(x, y) ? altitude - terrain.ground(x, y) : NaN, state = TC.releaseState(fpl, agl, least), over = altitude - start.height;
      if (isNaN(agl)) line(T('AGL: let go to see')); else line(`${num(agl)} m AGL` + ({ high: T` ↑ too high, max ${num(TC.CONDOR_RELEASE)} m`, low: T` ↓ too low, min ${num(least)} m`, ground: T(' ↓ below the ground') }[state] || ''), { high: 'red', low: 'red', ground: 'red' }[state]);
      if (limit) line(T`${num(Math.abs(over))} m ${over < 0 ? T('below') : T('above')} max start altitude`, fpl.startType === 2 && over < above ? 'red' : ''); return d;
    };
    let release = null; tags = [];
    project = p; const into = layers.task; into.clearLayers(); const o = { renderer: M.renderer }, pts = fpl.points.map(q => [q.x, q.y]);
    L.polyline(LL(pts), { ...o, color: '#0f1115', weight: 6, opacity: 0.8, interactive: false }).addTo(into); L.polyline(LL(pts), { ...o, color: '#fff', weight: 2.5, interactive: false }).addTo(into);
    if (around && rel) L.polygon(LL(Array.from({ length: 72 }, (_, k) => [rel.x + Math.cos(k * Math.PI / 36) * around, rel.y + Math.sin(k * Math.PI / 36) * around])), { ...o, color: '#fff', weight: 1.2, dashArray: '3 5', fill: false, interactive: false }).addTo(into);      // where airspace near the release is looked for
    for (const q of tow) {      // the way of a tow plane that runs into terrain, up to where it does
      const P = LL(q.points.filter(w => w.distance <= q.hit.distance).map(w => [w.x, w.y])); L.polyline(P, { ...o, color: '#ff5a5f', weight: 3, dashArray: '6 5', interactive: false }).addTo(into);
      L.circleMarker(P[P.length - 1], { ...o, radius: 7, color: '#fff', weight: 2, fillColor: '#e0313a', fillOpacity: 1, interactive: false }).addTo(into);
    }
    const middle = (Math.min(...pts.map(q => q[0])) + Math.max(...pts.map(q => q[0]))) / 2;
    fpl.points.forEach((q, i) => {
      const side = i === 1 ? 'bottom' : q.x > middle ? 'left' : 'right';      // names point outwards, unless placeTags finds a better side
      if (i) L.polygon(LL(TC.sectorOutline(TC.sectorOf(fpl, i))), { ...o, color: '#ffd54a', weight: 2, fillOpacity: 0.15, interactive: false }).addTo(into);
      const dot = L.circleMarker(LL([[q.x, q.y]])[0], { ...o, radius: i ? 4 : 6, color: '#0f1115', weight: 2, fillColor: i ? '#ffd54a' : '#fff', fillOpacity: 1 }).bindTooltip(tag(i, q.x, q.y), { permanent: true, direction: side, offset: OFFSET[side], className: 'tag strong' }).addTo(into); if (!i) release = dot; tags.push({ dot, side, rank: i === 0 ? 0 : i === 1 ? 1 : i === fpl.last ? 2 : 3 });
    });
    if (onMove) {
      const from = pts[1], first = pts[2] || from, m = L.marker(LL([pts[0]])[0], { draggable: true, autoPan: true, keyboard: false, title: T('Drag to move the release'), icon: L.divIcon({ className: 'grab', iconSize: [30, 30] }) }).addTo(into); let line = null;
      m.on('drag', () => {
        const q = m.getLatLng(), [x, y] = TC.fromLatLon(p, q.lat, q.lng); release.setLatLng(q); release.setTooltipContent(tag(0, x, y)); const at = [[q.lat, q.lng], LL([from])[0]]; if (line) line.setLatLngs(at); else { line = L.polyline(at, { ...o, color: '#338ced', weight: 2.5, dashArray: '6 5', interactive: false }).addTo(into); m.bindTooltip('', { permanent: true, direction: 'top', offset: [0, -28], className: 'tag' }); }
        m.setTooltipContent(T`${TC.km(Math.hypot(x - from[0], y - from[1]))} km from the start, ${(x - from[0]) * (first[0] - from[0]) + (y - from[1]) * (first[1] - from[1]) > 0 ? T('on the side of the first leg') : T('behind the start line')}`);
      });
      m.on('dragend', () => { const q = m.getLatLng(); onMove(...TC.fromLatLon(p, q.lat, q.lng)); });
    }
    M.placeTags(); if (hover) { hover.remove(); hover = null; }
  };
  M.fit = fpl => { const b = TC.reach(fpl, 4000); map.fitBounds(LL([[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]), { padding: [20, 20] }); };
  M.go = (x, y, zoom) => { const p = TC.toLatLon(project, x, y); map.setView(p, zoom ? Math.max(map.getZoom(), 10.5) : map.getZoom()); M.point(x, y); };
  M.point = function (x, y) { if (x === null) { if (hover) hover.remove(); hover = null; return; } const p = TC.toLatLon(project, x, y); if (!hover) hover = L.circleMarker(p, { renderer: M.renderer, radius: 8, color: '#338ced', weight: 3, fillOpacity: 0.2, interactive: false }).addTo(map); else hover.setLatLng(p); };
  // Airspaces as coloured rows, the ground on top and then upwards, so the nearest to the ground is read first. When there are too many, the highest are only counted.
  TC.airRows = function (list, ground, most, known, x, y) {
    const state = a => a.off ? T(', no penalty') : a.free ? T(', allowed') : TC.openedBy(a, x, y, ground).length ? TC.closedAt(a, x, y, ground).length ? T(', partly opened by wave') : T(', opened by wave') : '';
    const line = (cls, name, range) => { const d = document.createElement('div'), n = document.createElement('b'), r = document.createElement('span'); d.className = cls; n.textContent = name; r.textContent = range; d.append(n, r); return d; };
    const sorted = [...list].sort(TC.lowFirst(ground)), over = sorted.length - most;
    return [...(known ? [line('ground', T('Ground'), Math.round(ground) + ' m')] : []), ...sorted.slice(0, most).map(a => line('air ' + TC.airKind(a), `${a.name || T('No name')} (${a.cls}${state(a)})`, T`${TC.levelText(a.low)} to ${TC.levelText(a.high)}`)), ...(over > 0 ? [line('more', T`${over} more above`, '')] : []), ...(list.length ? [] : [line('more', T('No active airspace'), '')])];
  };
  // The airspaces at the mouse, the nearest to the ground on top, as in the cross section's list
  let below = null, waiting = null;
  M.under = d => { below = d; $under.hidden = true; };
  const $under = document.createElement('div'); $under.id = 'under'; $under.hidden = true;
  function showUnder() {
    const e = waiting; waiting = null; if (!e || !below) { $under.hidden = true; return; }
    const [x, y] = TC.fromLatLon(project, e.lat, e.lng), t = below.terrain; if (x < 0 || y < 0 || x > t.width || y > t.height) { $under.hidden = true; return; }
    const b = t.box, known = x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3], ground = known ? t.ground(x, y) : 0;
    $under.replaceChildren(...TC.airRows(below.air.filter(a => TC.covers(a, x, y) && TC.topAt(a, ground) > ground), ground, 14, known, x, y));
    $under.hidden = false;
  }
  M.size = () => map.invalidateSize();
})();
