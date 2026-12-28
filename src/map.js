// The map: background, airspace, areas with little room, weather zones, sectors and the task
(function () {
  const COLOUR = TC.AIR_COLOUR = { cd: '#3987e5', e: '#3fb58a', other: '#c93f4f' };
  const OTM = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, SRTM. Map style © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)';
  const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  TC.BACKGROUNDS = { topo: { name: 'Terrain map', url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', max: 17, credit: OTM }, street: { name: 'Street map', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, credit: OSM } };
  const M = TC.map = {}; let map, tiles, layers = {}, hover, project;
  M.start = function (el) {
    map = L.map(el, { preferCanvas: true, zoomControl: true, attributionControl: true, zoomSnap: 0.5 }).setView([46, 9], 6); map.attributionControl.setPrefix('');
    for (const k of ['room', 'air', 'weather', 'task']) layers[k] = L.layerGroup().addTo(map); M.map = map;
    map.createPane('tasks').style.zIndex = 450; M.renderer = L.canvas({ pane: 'tasks' });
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
  M.weather = function (w) {
    layers.weather.clearLayers(); if (!w) return;
    for (const z of w.zones) { const c = TC.cloudOf(z); L.polygon(LL(z.points), { color: '#c9ced6', weight: 1.5, dashArray: '2 6', fillOpacity: 0.04 }).bindTooltip('Weather zone ' + z.name, { sticky: true, className: 'tag' }).bindPopup(() => card('Weather zone ' + z.name, c.blue ? `Blue thermals up to ${Math.round(c.inversion)} m` : `Cloud base about ${Math.round(c.base)} m above ground`, `Border ${(z.border / 1000).toFixed(1)} km`)).addTo(layers.weather); }
  };
  M.task = function (fpl, p) {
    project = p; const T = layers.task; T.clearLayers(); const o = { renderer: M.renderer }, pts = fpl.points.map(q => [q.x, q.y]);
    L.polyline(LL(pts), { ...o, color: '#0f1115', weight: 6, opacity: 0.8, interactive: false }).addTo(T); L.polyline(LL(pts), { ...o, color: '#fff', weight: 2.5, interactive: false }).addTo(T);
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
  M.size = () => map.invalidateSize();
})();
