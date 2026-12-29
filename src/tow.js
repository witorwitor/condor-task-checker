// The tow plane's path, as wickid (Condor beta team) described it on Condor's forum: straight ahead along the runway until 100 m above the ground, then the shortest way to the start point.
// ASSUMED, not from Condor: ROLL and CLIMB. Condor's own attempts to avoid terrain are left out. x grows to the west, y to the north.
(function () {
  const T = TC.T;
  const ROLL = 500, CLIMB = 0.09, TURN = 100, STEP = 30; // metres on the runway; 3 m/s up at about 120 km/h; metres above ground before the turn
  const SLACK = 10;                                      // the terrain grid is 90 m wide, so a runway is not quite flat in it
  const LOW = 20;                                        // hits count only after this much climb, or bumps beside the runway raise false alarms
  // field: { x, y, elevation }, heading in true degrees, start: { x, y }, release: metres above the field. ground(x, y) gives metres above sea level.
  // hit: the first place where terrain is above the path, or null. lowest: least room above terrain once airborne.
  TC.towPath = function (field, heading, start, release, ground) {
    const a = heading * Math.PI / 180, dx = -Math.sin(a) * STEP, dy = Math.cos(a) * STEP, points = [];
    // Some airfields have a height of 0 or below the terrain in the .apt file (Pierrelatte, Eyguieres), so the terrain counts when it is higher
    const base = Math.max(field.elevation, ground(field.x, field.y));
    let x = field.x, y = field.y, alt = base, d = 0, turned = false, hit = null, lowest = Infinity;
    while (d < 100000) {
      const far = Math.hypot(start.x - x, start.y - y); if (turned && far < STEP) break;
      if (turned) { x += (start.x - x) / far * STEP; y += (start.y - y) / far * STEP; } else { x += dx; y += dy; }
      d += STEP; if (d > ROLL) alt = Math.min(base + release, alt + STEP * CLIMB);
      const g = ground(x, y), p = { x, y, distance: d, altitude: alt, ground: g }; points.push(p);
      if (d > ROLL) lowest = Math.min(lowest, alt - g);
      if (!hit && alt >= base + Math.min(LOW, release) && g > alt + SLACK) hit = { ...p, straight: !turned };
      if (!turned && (alt - g >= TURN || d > 15000)) turned = true;
    }
    return { heading, points, hit, lowest };
  };
  // The .apt file keeps the runway direction as a whole number at byte 48; Condor 3 also writes 100000 + hundredths of a degree (128400 is 284.00)
  TC.runwayDirection = v => v >= 100000 ? (v - 100000) / 100 : v;

  const km = TC.km, num = v => Math.round(v).toLocaleString('en-GB').replace(/,/g, '\u00a0'), three = v => String(Math.round(v) % 360 || 360).padStart(3, '0');
  // Assumed: the tow plane takes off into the wind at the airfield. Returns that heading, or null when the wind does not decide: none, straight across, or changed by Condor on each flight.
  TC.takeOff = function (fpl, field) {
    if (!fpl.weather || fpl.num('RandomizeWeatherOnEachFlight', undefined, 0) === 1) return null;
    const wind = TC.windAt(fpl.weather, field.x, field.y), along = Math.cos((wind.from - field.runway) * Math.PI / 180); if (wind.speed < 0.3 || Math.abs(along) < 0.1) return null;
    return { heading: (field.runway + (along < 0 ? 180 : 0)) % 360, wind };
  };
  // With a known take-off direction only that one counts, otherwise both ends of the runway are tried
  TC.checkTow = function (fpl, t, terrain, air) {
    if (fpl.startType !== 0) return []; const group = 'Aerotow', p = fpl.points[0], field = TC.nearestAirfield(fpl.airfields, p.x, p.y), at = [p.x, p.y];
    if (!field || field.away > 3000 || !(field.runway >= 0 && field.runway <= 360)) return [{ level: 'note', group, title: T('Tow plane not checked against terrain'), text: T('The take-off runway was not found in the landscape\'s airfields.'), at }];
    const known = TC.takeOff(fpl, field), paths = (known ? [known.heading] : [field.runway, field.runway + 180]).map(h => TC.towPath(field, h % 360, fpl.points[1], fpl.startHeight, (x, y) => terrain.ground(x, y))), hits = paths.filter(q => q.hit);
    const why = known ? T`Take-off is taken to be into the wind, on runway ${three(known.heading)}°. The wind at the airfield is from ${three(known.wind.from)}°, ${num(known.wind.speed * 3.6)} km/h (${known.wind.name === 'Base' ? T('base weather') : T`weather zone ${known.wind.name}`}).` : T('The wind does not tell which way the take-off goes, so both runway directions are checked.');
    const how = T`${why} The way is worked out from a description of Condor's tow plane on its forum: straight ahead to 100 m above the ground, then the shortest way to the start, climbing about 90 m per km. Condor may steer around some terrain, which is not counted here.`;
    if (!hits.length) { const least = Math.min(...paths.map(q => q.lowest)); return [{ level: 'ok', group, title: T('Tow plane stays clear of terrain'), text: T`At least ${num(Math.max(0, least))} m above the ground on the way to the start${known ? T`, taking off on runway ${three(known.heading)}°` : T(', in both runway directions')}.`, more: how, at }]; }
    const all = hits.length === paths.length, first = hits.reduce((a, b) => b.hit.distance < a.hit.distance ? b : a), place = q => T`Runway ${three(q.heading)}°: after ${km(q.hit.distance)} km the tow plane is at ${num(q.hit.altitude)} m, the ground at ${num(q.hit.ground)} m.`;
    return [{ level: all ? 'error' : 'warn', group, title: T`Tow plane may hit terrain ${km(first.hit.distance)} km after take-off${all ? '' : T` on runway ${three(first.heading)}°`}`, same: 'tow plane',
      text: all ? T('The task needs to be changed in Condor, or converted to an airstart.') : T('The other runway direction is clear. If Condor uses this one, the task needs to be changed in Condor, or converted to an airstart.'), list: hits.map(place), more: how, at: [first.hit.x, first.hit.y], paths: hits,
      fixes: [{ label: T('Convert to airstart'), done: T('Converted to airstart'), title: T('Puts the release in the air behind the start line, where it passes the release checks best. You can drag it afterwards'), change: f => TC.toAirstart(f, fpl, t, terrain, air) }] }];
  };

  // Turns the task into an airstart: the release goes where the page's own checks have the least to say about it
  TC.toAirstart = function (f, old, t, terrain, air) {
    const now = new TC.Fpl(f.bytes()); now.useAirfields(old.airfields); now.south = old.south;      // other fixes made together with this one count
    const best = TC.findRelease(now, t, terrain, air); if (!best) throw new Error(T('No place for a release was found around the start. Change the start type in Condor.'));
    f.moveRelease(best.x, best.y, best.ground, best.height); f.set([{ key: 'StartType', value: 2 }, { key: 'TPName0', section: 'Task', value: 'NewTP' }, { key: 'TPAirport0', section: 'Task', value: 1 }]);      // as Condor writes them
  };
  const GLIDE = 20, CLEAR = 200;      // the way from the release to the start: metres forward for each metre down, and metres above terrain
  TC.findRelease = function (old, t, terrain, air) {
    const f = new TC.Fpl(old.bytes()); f.south = old.south; f.useAirfields(old.airfields); f.set([{ key: 'StartType', value: 2 }]);
    const [, b, c] = f.points, S = k => TC.setting(t, k), low = S('Check.ReleaseMin') * 1000, high = Math.max(low + 1000, S('Check.ReleaseMax') * 1000), least = S('Check.MinReleaseHeight'), room = S('Check.MinRoom'), away = c && c.i > 1 ? Math.atan2(b.y - c.y, b.x - c.x) : 0, limit = b.type !== 1 && b.height < 10000; let best = null;
    for (let d = low + 500; d < high; d += 1500) for (let k = -5; k <= 5; k++) {
      const a = away + k * Math.PI / 12, x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d; if (x < 500 || y < 500 || x > terrain.width - 500 || y > terrain.height - 500) continue;
      const ground = terrain.ground(x, y), start = terrain.ground(b.x, b.y), wanted = Math.max(least, limit ? b.height + S('Check.ReleaseAboveStart') - ground : Math.max(1000, start + 700 + d / GLIDE - ground)), heights = new Set([wanted, wanted - 200, wanted - 400].map(h => Math.min(TC.MAX_RELEASE, Math.max(least, Math.ceil(h / 50) * 50))));
      let shut = 0; for (let s = 0; s <= d; s += 1000) if (TC.roomAt(air, terrain, x + (b.x - x) * s / d, y + (b.y - y) * s / d).room < room) shut += s ? 1 : 5;
      for (const height of heights) {
        let cost = Math.abs(d - 10000) / 1000 + Math.abs(k) + height / 1000 + 10 * shut, clear = Infinity; for (let s = 0; s <= d; s += 300) clear = Math.min(clear, ground + height - s / GLIDE - terrain.ground(x + (b.x - x) * s / d, y + (b.y - y) * s / d)); if (clear < CLEAR) cost += 150;
        if (best && cost >= best.cost) continue; f.moveRelease(x, y, ground, height);
        for (const q of [...TC.checkRelease(f, t, terrain, air), ...TC.checkAirstart(f, t, terrain)]) cost += q.level === 'error' ? 1000 : q.level === 'warn' ? 100 : 0;
        if (!best || cost < best.cost) best = { x, y, ground, height, cost };
      }
    }
    return best;
  };
})();
