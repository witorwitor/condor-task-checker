// Weather zones and the cloud base. A zone counts fully inside its outline and fades out evenly over its border, as in CLK.
// Zones that overlap are averaged; a zone goes before the base weather.
(function () {
  TC.PER_DEGREE = 125;          // cloud base above ground: metres for each degree between temperature and dew point. Condor shows 3300 m for 36.2 and 10.0
  TC.readWeather = function (fpl) {
    const zones = [];
    for (let z = 0; ; z++) {
      const s = 'WeatherZone' + z; if (fpl.get('ThermalsTemp', s) === undefined) break;
      const points = []; for (let i = 0; i < fpl.num('PointCount', s, 0); i++) points.push([fpl.num(`Polygon${i}X`, s), fpl.num(`Polygon${i}Y`, s)]);
      zones.push({ name: fpl.get('Name', s) || (z ? 'Zone ' + z : 'Base'), points, border: fpl.num('BorderWidth', s, 0), over: fpl.num('ThermalsOverdevelopment', s, 0) * 100, moveDir: fpl.num('MoveDir', s, 0), moveSpeed: fpl.num('MoveSpeed', s, 0), temp: fpl.num('ThermalsTemp', s), dew: fpl.num('ThermalsDew', s), inversion: fpl.num('ThermalsInversionheight', s, Infinity) });
    }
    if (!zones.length) { const temp = fpl.num('ThermalsTemp'), dew = fpl.num('ThermalsDew'); if (isFinite(temp) && isFinite(dew)) zones.push({ name: 'Base', points: [], border: 0, temp, dew, inversion: fpl.num('ThermalsInversionheight', undefined, Infinity) }); }
    return zones.length ? { base: zones[0], zones: zones.slice(1).filter(z => z.points.length > 2 && z.points.flat().every(isFinite)) } : null;
  };
  TC.cloudOf = z => { const base = Math.max(0, TC.PER_DEGREE * (z.temp - z.dew)); return { name: z.name, base, inversion: z.inversion, blue: z.inversion < base }; };
  // How far a zone has moved so many seconds after the task's start time, in Condor's metres. As in CLK.
  TC.zoneMoved = (z, seconds) => { const d = z.moveSpeed * seconds, a = z.moveDir * Math.PI / 180; return [-Math.sin(a) * d, Math.cos(a) * d]; };
  TC.zoneWeight = (z, x, y) => TC.inside(z.points, x, y) ? 1 : z.border > 0 ? Math.max(0, 1 - TC.toOutline(z.points, x, y) / z.border) : 0;
  TC.weatherAt = function (w, x, y) {
    const near = w.zones.map(zone => ({ zone, weight: TC.zoneWeight(zone, x, y) })).filter(n => n.weight > 0), sum = near.reduce((s, n) => s + n.weight, 0), most = Math.max(0, ...near.map(n => n.weight));
    const mix = k => sum ? w.base[k] + (near.reduce((s, n) => s + n.weight * n.zone[k], 0) / sum - w.base[k]) * most : w.base[k];
    const parts = near.map(n => n.zone); if (most < 1) parts.push(w.base);
    return { parts: parts.map(TC.cloudOf), ...TC.cloudOf({ name: parts.map(p => p.name).join(' + '), temp: mix('temp'), dew: mix('dew'), inversion: near.length ? mix('inversion') : w.base.inversion }) };
  };
})();
