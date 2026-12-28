// Positions: Condor map metres (x grows to the west, from the bottom right corner) -> UTM -> latitude/longitude, and back
(function () {
  const A = 6378137, E2 = 0.00669437999014, K0 = 0.9996, EP2 = E2 / (1 - E2), RAD = Math.PI / 180;
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));

  TC.utmToLatLon = function (E, N, zone, south) {
    const x = E - 500000, y = south ? N - 1e7 : N;
    const mu = y / K0 / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256));
    const p = mu + (1.5 * e1 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + 151 * e1 ** 3 / 96 * Math.sin(6 * mu) + 1097 * e1 ** 4 / 512 * Math.sin(8 * mu);
    const s = Math.sin(p), c = Math.cos(p), t = Math.tan(p), C = EP2 * c * c, T = t * t;
    const N1 = A / Math.sqrt(1 - E2 * s * s), R1 = A * (1 - E2) / (1 - E2 * s * s) ** 1.5, D = x / (N1 * K0);
    const lat = p - N1 * t / R1 * (D ** 2 / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * EP2) * D ** 4 / 24
      + (61 + 90 * T + 298 * C + 45 * T * T - 252 * EP2 - 3 * C * C) * D ** 6 / 720);
    const lon = (D - (1 + 2 * T + C) * D ** 3 / 6 + (5 - 2 * C + 28 * T - 3 * C * C + 8 * EP2 + 24 * T * T) * D ** 5 / 120) / c;
    return [lat / RAD, lon / RAD + zone * 6 - 183];
  };

  TC.latLonToUtm = function (lat, lon, zone, south) {
    const p = lat * RAD, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p), T = t * t, C = EP2 * c * c, a = c * (lon - (zone * 6 - 183)) * RAD, N1 = A / Math.sqrt(1 - E2 * s * s);
    const M = A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * p - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * p)
      + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * p) - 35 * E2 ** 3 / 3072 * Math.sin(6 * p));
    const E = 500000 + K0 * N1 * (a + (1 - T + C) * a ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * a ** 5 / 120);
    const N = K0 * (M + N1 * t * (a * a / 2 + (5 - T + 9 * C + 4 * C * C) * a ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * a ** 6 / 720));
    return [E, south ? N + 1e7 : N];
  };

  // p: {originE, originN, zone, south}, from the landscape's terrain file
  TC.toLatLon = (p, x, y) => TC.utmToLatLon(p.originE - x, p.originN + y, p.zone, p.south);
  TC.fromLatLon = (p, lat, lon) => { const [E, N] = TC.latLonToUtm(lat, lon, p.zone, p.south); return [p.originE - E, N - p.originN]; };

  // Even-odd test, and distance to the outline
  TC.inside = function (P, x, y) {
    let r = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r;
    return r;
  };
  TC.toOutline = function (P, x, y) {
    let best = Infinity;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [ax, ay] = P[j], dx = P[i][0] - ax, dy = P[i][1] - ay, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
      best = Math.min(best, Math.hypot(x - ax - u * dx, y - ay - u * dy));
    }
    return best;
  };
  // The nearest place on an outline -> {x, y, d}
  TC.nearest = function (P, x, y) {
    let best = { d: Infinity };
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [ax, ay] = P[j], dx = P[i][0] - ax, dy = P[i][1] - ay, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0, px = ax + u * dx, py = ay + u * dy, d = Math.hypot(x - px, y - py);
      if (d < best.d) best = { x: px, y: py, d };
    }
    return best;
  };
  TC.bounds = P => P.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  // The outer edge of a zone's border, as Condor's editor and CLK draw it: each side moved out, corners cut with one point in the middle
  TC.zoneEdge = function (P, border) {
    let area = 0; const n = P.length; P.forEach(([x, y], i) => { const q = P[(i + 1) % n]; area += x * q[1] - q[0] * y; });
    const side = area > 0 ? 1 : -1, moved = P.map(([ax, ay], i) => { const [bx, by] = P[(i + 1) % n], l = Math.hypot(bx - ax, by - ay) || 1, sx = side * (by - ay) / l * border, sy = -side * (bx - ax) / l * border; return [[ax + sx, ay + sy], [bx + sx, by + sy]]; });
    return moved.flatMap(([c, d], i) => {
      const [a, b] = moved[(i + n - 1) % n], rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], q = rx * sy - ry * sx;
      if (Math.abs(q) > 1e-9) { const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / q, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / q; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [[a[0] + rx * t, a[1] + ry * t]]; }
      const [x, y] = P[i], from = Math.atan2(b[1] - y, b[0] - x); let turn = Math.atan2(c[1] - y, c[0] - x) - from; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      return [b, [x + Math.cos(from + turn / 2) * border, y + Math.sin(from + turn / 2) * border], c];
    });
  };
})();
