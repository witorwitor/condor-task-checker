// The map: background, airspace, areas with little room, weather zones, sectors and the task
(function () {
  const COLOUR = TC.AIR_COLOUR = { cd: '#3987e5', e: '#3fb58a', other: '#c93f4f' };
  const OTM = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, SRTM. Map style © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)';
  const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  TC.BACKGROUNDS = { topo: { name: 'Terrain map', url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', max: 17, credit: OTM }, street: { name: 'Street map', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, credit: OSM } };
  const M = TC.map = {}; let map, tiles, layers = {}, hover, project;
  M.start = function (el) {
    map = L.map(el, { preferCanvas: true, zoomControl: true, attributionControl: true, zoomSnap: 0.5 }).setView([46, 9], 6); map.attributionControl.setPrefix('');
    for (const k of ['room', 'air', 'weather', 'task']) layers[k] = L.layerGroup().addTo(map); M.map = map; el.append($under);
    map.on('mousemove', e => { if (!waiting) requestAnimationFrame(showUnder); waiting = e.latlng; }); map.on('mouseout', () => { waiting = null; $under.hidden = true; }); map.on('zoomend', () => M.placeNames());
    for (const [k, z] of [['zones', 430], ['tasks', 450]]) { const p = map.createPane(k); p.style.zIndex = z; p.style.pointerEvents = 'none'; }      // clicks go through to the airspace below
    M.renderer = L.canvas({ pane: 'tasks' }); M.zoneRenderer = L.canvas({ pane: 'zones' });
  };
  M.background = function (id) { if (tiles) tiles.remove(); const b = TC.BACKGROUNDS[id]; tiles = L.tileLayer(b.url, { maxZoom: 18, maxNativeZoom: b.max, attribution: b.credit, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(map); };
  M.brightness = v => { map.getPane('tilePane').style.filter = `saturate(.55) brightness(${v / 100})`; };
  M.show = (k, on) => on ? layers[k].addTo(map) : layers[k].remove();
  const LL = P => P.map(([x, y]) => TC.toLatLon(project, x, y));
  const card = (...lines) => { const d = document.createElement('div'); lines.filter(Boolean).forEach((s, i) => { const e = document.createElement(i ? 'div' : 'b'); e.textContent = s; d.append(e); }); return d; };

  M.airspace = function (air, below) {
    layers.air.clearLayers();
    // big ones first, so that small ones can be clicked
    const size = a => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    for (const a of [...air].sort((p, q) => size(q) - size(p))) {
      if (!a.points.length || (!a.low.agl && a.low.v >= below)) continue; const c = COLOUR[TC.airKind(a)], ground = a.low.agl && a.low.v < 1;
      L.polygon(LL(a.points), { color: c, weight: a.penalty ? 3 : 1.5, dashArray: TC.airKind(a) === 'e' ? '6 5' : null, fillOpacity: ground ? 0.22 : 0.05, opacity: 0.9 }).bindPopup(() => card(a.name || 'No name', 'Class: ' + a.cls, 'From ' + TC.levelText(a.low) + ' to ' + TC.levelText(a.high))).addTo(layers.air);
    }
  };
  // Shades every place with less room than wanted
  M.room = function (grid, least) {
    layers.room.clearLayers(); if (!grid) return;
    const { x0, y0, cell, w, h, room } = grid, c = LL([[x0, y0], [x0 + w * cell, y0], [x0, y0 + h * cell], [x0 + w * cell, y0 + h * cell]]);
    const south = Math.min(...c.map(p => p[0])), north = Math.max(...c.map(p => p[0])), west = Math.min(...c.map(p => p[1])), east = Math.max(...c.map(p => p[1]));
    const merc = lat => Math.asinh(Math.tan(lat * Math.PI / 180)), back = m => Math.atan(Math.sinh(m)) * 180 / Math.PI, W = 900, H = Math.max(50, Math.min(1400, Math.round(W * (merc(north) - merc(south)) / ((east - west) * Math.PI / 180))));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), im = g.createImageData(W, H); let any = false;
    for (let j = 0; j < H; j++) { const lat = back(merc(north) + (merc(south) - merc(north)) * (j + 0.5) / H);
      for (let i = 0; i < W; i++) { const [x, y] = TC.fromLatLon(project, lat, west + (east - west) * (i + 0.5) / W), a = Math.floor((x - x0) / cell), b = Math.floor((y - y0) / cell);
        if (a < 0 || b < 0 || a >= w || b >= h || room[b * w + a] >= least) continue; const o = 4 * (j * W + i); any = true; im.data[o] = 250; im.data[o + 1] = 178; im.data[o + 2] = 25; im.data[o + 3] = (i + j) % 8 < 3 ? 150 : 45; } }
    g.putImageData(im, 0, 0); if (any) L.imageOverlay(cv.toDataURL(), [[south, west], [north, east]], { interactive: false }).addTo(layers.room);
  };
  // Puts each zone's name inside its zone where no turnpoint name covers it, or else close beside it
  let names = [];
  M.placeNames = function () {
    const frame = map.getContainer().getBoundingClientRect(), taken = [...map.getContainer().querySelectorAll('.leaflet-tooltip.strong')].map(e => { const r = e.getBoundingClientRect(); return [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top]; });
    for (const { marker, place, box } of names) {
      const P = place.map(q => { const c = map.latLngToContainerPoint(q); return [c.x, c.y]; }), b = TC.bounds(P), w = box.offsetWidth / 2 + 4, h = box.offsetHeight / 2 + 3, cx = P.reduce((t, q) => t + q[0], 0) / P.length, cy = P.reduce((t, q) => t + q[1], 0) / P.length; let best = [cx, cy], least = Infinity;
      for (let i = 0; i <= 30; i++) for (let j = 0; j <= 30; j++) {
        const x = b[0] - w + (b[2] - b[0] + 2 * w) * i / 30, y = b[1] - h + (b[3] - b[1] + 2 * h) * j / 30, whole = [[-w, -h], [w, -h], [w, h], [-w, h]].every(([u, v]) => TC.inside(P, x + u, y + v));
        const cost = Math.hypot(x - cx, y - cy) + (whole ? 0 : 1000) + (taken.some(r => x - w < r[2] && x + w > r[0] && y - h < r[3] && y + h > r[1]) ? 5000 : 0); if (cost < least) { least = cost; best = [x, y]; }
      }
      marker.setLatLng(map.containerPointToLatLng(best)); taken.push([best[0] - w, best[1] - h, best[0] + w, best[1] + h]);
    }
  };
  M.weather = function (w) {
    layers.weather.clearLayers(); names = []; if (!w) return;
    // As in CLK: a solid line for the zone, a dashed one for the outer edge of its border, a light tint between them. Drawn where they are at the start.
    const o = { renderer: M.zoneRenderer, interactive: false }, pen = (P, w, dash) => { L.polygon(P, { ...o, color: '#000', opacity: 0.45, weight: w + 2.5, dashArray: dash, fill: false }).addTo(layers.weather); L.polygon(P, { ...o, color: '#c78bff', weight: w, dashArray: dash, fill: false }).addTo(layers.weather); };
    for (const z of w.zones) {
      const inner = LL(z.points), c = TC.cloudOf(z);
      if (z.border > 0) { const edge = LL(TC.zoneEdge(z.points, z.border)); L.polygon([edge, inner], { ...o, stroke: false, fillColor: '#aa5aff', fillOpacity: 0.2, fillRule: 'evenodd' }).addTo(layers.weather); pen(edge, 1.2, '7 5'); }
      pen(inner, 2.2, null);
      const label = document.createElement('div'), small = document.createElement('small'); label.textContent = z.name; small.textContent = c.blue ? 'blue thermals' : 'cloud base ' + Math.round(c.base / 10) * 10 + ' m'; if (z.over > 0 && !c.blue) small.textContent += `, OD ${+z.over.toFixed(1)}%`; 
      if (z.moveSpeed > 0.01) { const a = document.createElement('span'), move = document.createElement('span'); a.className = 'arrow'; a.textContent = '↑'; a.style.transform = `rotate(${z.moveDir}deg)`; move.className = 'move'; move.append(a, Math.round(z.moveSpeed * 3.6) + ' km/h'); label.append(' ', move); }      // MoveDir is where it goes to, as in CLK
      label.append(small);
      const marker = L.marker(inner[0], { pane: 'zones', interactive: false, keyboard: false, icon: L.divIcon({ className: 'zone', html: label, iconSize: [0, 0] }) }).addTo(layers.weather); names.push({ marker, place: inner, box: label });
    }
    M.placeNames();
  };
  M.task = function (fpl, p, around) {
    project = p; const T = layers.task; T.clearLayers(); const o = { renderer: M.renderer }, pts = fpl.points.map(q => [q.x, q.y]);
    L.polyline(LL(pts), { ...o, color: '#0f1115', weight: 6, opacity: 0.8, interactive: false }).addTo(T); L.polyline(LL(pts), { ...o, color: '#fff', weight: 2.5, interactive: false }).addTo(T);
    if (around) L.polygon(LL(Array.from({ length: 72 }, (_, k) => [pts[0][0] + Math.cos(k * Math.PI / 36) * around, pts[0][1] + Math.sin(k * Math.PI / 36) * around])), { ...o, color: '#fff', weight: 1.2, dashArray: '3 5', fill: false, interactive: false }).addTo(T);      // where airspace near the release is looked for
    const middle = (Math.min(...pts.map(q => q[0])) + Math.max(...pts.map(q => q[0]))) / 2;      // names point outwards
    fpl.points.forEach((q, i) => {
      const side = i === 1 ? 'bottom' : q.x > middle ? 'left' : 'right';
      if (i) L.polygon(LL(TC.sectorOutline(TC.sectorOf(fpl, i))), { ...o, color: '#ffd54a', weight: 2, fillOpacity: 0.15, interactive: false }).addTo(T);
      L.circleMarker(LL([[q.x, q.y]])[0], { ...o, radius: i ? 4 : 6, color: '#0f1115', weight: 2, fillColor: i ? '#ffd54a' : '#fff', fillOpacity: 1 }).bindTooltip(TC.shortName(fpl, i) + ': ' + q.name, { permanent: true, direction: side, offset: side === 'bottom' ? [0, 8] : [side === 'left' ? -8 : 8, 0], className: 'tag strong' }).addTo(T);
    });
    if (hover) { hover.remove(); hover = null; }
  };
  M.fit = fpl => { const b = TC.reach(fpl, 4000); map.fitBounds(LL([[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]), { padding: [20, 20] }); };
  M.go = (x, y, zoom) => { const p = TC.toLatLon(project, x, y); map.setView(p, zoom ? Math.max(map.getZoom(), 10.5) : map.getZoom()); M.point(x, y); };
  M.point = function (x, y) { if (x === null) { if (hover) hover.remove(); hover = null; return; } const p = TC.toLatLon(project, x, y); if (!hover) hover = L.circleMarker(p, { renderer: M.renderer, radius: 8, color: '#338ced', weight: 3, fillOpacity: 0.2, interactive: false }).addTo(map); else hover.setLatLng(p); };
  // The airspaces at the mouse, the highest on top, as in the cross section
  let below = null, waiting = null;
  M.under = d => { below = d; $under.hidden = true; };
  const $under = document.createElement('div'); $under.id = 'under'; $under.hidden = true;
  function showUnder() {
    const e = waiting; waiting = null; if (!e || !below) { $under.hidden = true; return; }
    const [x, y] = TC.fromLatLon(project, e.lat, e.lng), t = below.terrain; if (x < 0 || y < 0 || x > t.width || y > t.height) { $under.hidden = true; return; }
    const b = t.box, known = x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3], ground = known ? t.ground(x, y) : 0, list = below.air.filter(a => TC.covers(a, x, y) && TC.topAt(a, ground) > ground).sort((p, q) => TC.floorAt(q, ground) - TC.floorAt(p, ground) || TC.topAt(q, ground) - TC.topAt(p, ground));
    const line = (cls, name, range) => { const d = document.createElement('div'), n = document.createElement('b'), r = document.createElement('span'); d.className = cls; n.textContent = name; r.textContent = range; d.append(n, r); return d; }, over = list.length - 14;
    $under.replaceChildren(...(over > 0 ? [line('more', `${over} more above`, '')] : []), ...list.slice(Math.max(0, over)).map(a => line('air ' + TC.airKind(a), `${a.name || 'No name'} (${a.cls})`, `${TC.levelText(a.low)} to ${TC.levelText(a.high)}`)), ...(list.length ? [] : [line('more', 'No active airspace', '')]), ...(known ? [line('ground', 'Ground', Math.round(ground) + ' m')] : []));
    $under.hidden = false;
  }
  M.size = () => map.invalidateSize();
})();
