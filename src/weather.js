// Weather zones and the cloud base. A zone counts fully inside its outline and fades out evenly over its border, as in CLK.
// Zones that overlap are averaged; a zone goes before the base weather.
(function () {
  TC.PER_DEGREE = 125;          // cloud base above sea level: metres for each degree between temperature and dew point. Condor shows 3300 m for 36.2 and 10.0
  TC.readWeather = function (fpl) {
    const zones = [];
    for (let z = 0; ; z++) {
      const s = 'WeatherZone' + z; if (fpl.get('ThermalsTemp', s) === undefined) break;
      const points = []; for (let i = 0; i < fpl.num('PointCount', s, 0); i++) points.push([fpl.num(`Polygon${i}X`, s), fpl.num(`Polygon${i}Y`, s)]);
      zones.push({ index: z, name: fpl.get('Name', s) || (z ? 'Zone ' + z : 'Base'), points, border: fpl.num('BorderWidth', s, 0), over: fpl.num('ThermalsOverdevelopment', s, 0) * 100, moveDir: fpl.num('MoveDir', s, 0), moveSpeed: fpl.num('MoveSpeed', s, 0), temp: fpl.num('ThermalsTemp', s), dew: fpl.num('ThermalsDew', s), inversion: fpl.num('ThermalsInversionheight', s, Infinity) });
    }
    if (!zones.length) { const temp = fpl.num('ThermalsTemp'), dew = fpl.num('ThermalsDew'); if (isFinite(temp) && isFinite(dew)) zones.push({ name: 'Base', points: [], border: 0, temp, dew, inversion: fpl.num('ThermalsInversionheight', undefined, Infinity) }); }
    return zones.length ? { base: zones[0], zones: zones.slice(1).filter(z => z.points.length > 2 && z.points.flat().every(isFinite)) } : null;
  };
  TC.cloudOf = z => { const base = Math.max(0, TC.PER_DEGREE * (z.temp - z.dew)); return { name: z.name, base, inversion: z.inversion, blue: z.inversion < base }; };
  // How far a zone has moved so many seconds after the task's start time, in Condor's metres. As in CLK.
  TC.zoneMoved = (z, seconds) => { const d = z.moveSpeed * seconds, a = z.moveDir * Math.PI / 180; return [-Math.sin(a) * d, Math.cos(a) * d]; };
  // Places all over a sector, close enough together not to miss a zone
  TC.spotsOf = function (s) { const out = [[s.x, s.y]]; for (let r = 1; r <= 10; r++) for (let k = 0; k <= 32; k++) { const a = s.axis - s.half + 2 * s.half * k / 32; out.push([s.x + Math.cos(a) * s.radius * r / 10, s.y + Math.sin(a) * s.radius * r / 10]); } return out; };
  // When a zone, its border included, touches a sector in the first so many seconds -> null or {from, to}
  TC.zoneTouches = function (z, s, time, spots = TC.spotsOf(s)) {
    const b = TC.bounds(z.points), reach = z.border + s.radius, steps = Math.min(2000, Math.ceil(z.moveSpeed * time / 250)); let from = null, to = null;
    for (let n = 0; n <= steps; n++) {
      const at = steps ? time * n / steps : 0, [mx, my] = TC.zoneMoved(z, at), x = s.x - mx, y = s.y - my;
      if (x < b[0] - reach || x > b[2] + reach || y < b[1] - reach || y > b[3] + reach) continue;
      if (!spots.some(q => TC.zoneWeight(z, q[0] - mx, q[1] - my) > 0) && !z.points.some(q => TC.inSector(s, q[0] + mx, q[1] + my))) continue;
      if (from === null) from = at; to = steps ? at : time;
    }
    return from === null ? null : { from, to };
  };
  // The thermals of an added release zone. The numbers are the ones Condor saved for the words its weather page showed; no cloud base variation (0) is worked out from low = 1.
  const CALM = { ThermalsTempVariation: 0, ThermalsStrength: 2, ThermalsStrengthVariation: 2, ThermalsWidth: 2, ThermalsWidthVariation: 2, ThermalsActivity: 3, ThermalsActivityVariation: 2, ThermalsFlatsActivity: 2, ThermalsTurbulence: 1 };
  // A square zone around the release whose clouds are high enough, or the reason why there is none. 5 by 5 km, smaller where it would touch a sector; it never touches the ones in `never`.
  // It goes first, so that it counts before other zones (Condor's manual), and it is made warm enough for the average with them to be high enough too.
  TC.releaseZone = function (w, x, y, need, sectors, never) {
    if (w.zones.length + 1 >= 8) return 'the task already has 8 weather zones';
    const square = R => ({ points: [[x - R, y + R], [x - R, y - R], [x + R, y - R], [x + R, y + R]], border: 0.8 * R, moveDir: 0, moveSpeed: 0 }), sizes = [2500, 2000, 1500, 1000].map(square), free = (z, list) => !list.some(s => TC.zoneTouches(z, s, 0));
    const place = sizes.find(z => free(z, [...never, ...sectors])) || sizes.find(z => free(z, never)); if (!place) return 'it would touch the start sector';
    const from = w.base, now = TC.cloudOf(from);
    for (let warmer = 0; warmer <= 45; warmer += 0.1) {
      const spread = from.temp - from.dew + warmer, temp = Math.min(from.temp + warmer, Math.max(from.temp, 40)), dew = temp - spread; if (dew < -15) break;
      const base = TC.PER_DEGREE * spread, z = { ...place, name: 'Release', over: 0, set: CALM, temp: +temp.toFixed(2), dew: +dew.toFixed(2), inversion: Math.round(base + Math.max(300, now.inversion - now.base)), source: from.index };
      if (base < need) continue; const got = TC.weatherAt({ base: w.base, zones: [z, ...w.zones] }, x, y); if (got.base >= need && !got.blue) return z;
    }
    return 'the air would have to be too warm';
  };
  TC.zoneWeight = (z, x, y) => TC.inside(z.points, x, y) ? 1 : z.border > 0 ? Math.max(0, 1 - TC.toOutline(z.points, x, y) / z.border) : 0;
  TC.weatherAt = function (w, x, y) {
    const near = w.zones.map(zone => ({ zone, weight: TC.zoneWeight(zone, x, y) })).filter(n => n.weight > 0), sum = near.reduce((s, n) => s + n.weight, 0), most = Math.max(0, ...near.map(n => n.weight));
    const mix = k => sum ? w.base[k] + (near.reduce((s, n) => s + n.weight * n.zone[k], 0) / sum - w.base[k]) * most : w.base[k];
    const parts = near.map(n => n.zone); if (most < 1) parts.push(w.base);
    return { parts: parts.map(TC.cloudOf), ...TC.cloudOf({ name: parts.map(p => p.name).join(' + '), temp: mix('temp'), dew: mix('dew'), inversion: near.length ? mix('inversion') : w.base.inversion }) };
  };
})();
