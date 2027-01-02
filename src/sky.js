// The weather of one zone as a picture, like the one on the Thermals page of Condor's flight planner: heights on the left, the ground at the airfield in green,
// temperature (red) and dew point (blue-grey) from the ground up to where they meet, which is the cloud base, and the inversion. Only shown, never changed.
(function () {
  const T = TC.T, W = 420, H = 300, NS = 'http://www.w3.org/2000/svg';
  const num = v => Math.round(v).toLocaleString('en-GB').replace(/,/g, '\u00a0'), degrees = v => (+v.toFixed(1)).toFixed(1).replace('.', TC.decimal()) + '\u00a0°C';
  const el = (tag, at, text) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text !== undefined) e.textContent = text; return e; };
  // Condor's picture goes up to 8000 m and covers -20 to 44 °C. Wider only when something would not fit. Above the cloud base the air is no longer drawn.
  TC.skyPicture = function (z) {
    const c = TC.cloudOf(z), agl = c.base - z.ground, meet = z.temp - agl / 100, turn = c.blue ? Math.max(z.ground, c.inversion) : c.base;      // 1 degree for each 100 m, as in Condor's picture
    const high = Math.max(c.base + 600, isFinite(c.inversion) ? c.inversion + 300 : 0), top = high > 8000 ? Math.ceil(high / 1000) * 1000 : 8000, cold = Math.min(-20, meet - 5), warm = Math.max(44, z.temp + 8);
    const X = t => W * (t - cold) / (warm - cold), Y = m => H * (1 - m / top), s = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'sky' });
    s.append(el('title', {}, T`Weather zone ${z.name}: ` + (c.blue ? T`blue thermals up to the inversion at ${num(c.inversion)} m` : T`cloud base ${num(c.base)} m`)), el('rect', { width: W, height: H, fill: '#9ed3fd' }));
    if (z.ground > 0) s.append(el('rect', { y: Y(z.ground), width: W, height: H - Y(z.ground), fill: '#82c260' }));
    for (let m = 0; m <= top; m += 200) s.append(el('line', { x1: 0, x2: m % 1000 ? 6 : 12, y1: Y(m), y2: Y(m), stroke: '#5b87ab' }));
    for (let m = 1000; m < top; m += 1000) s.append(el('text', { x: 16, y: Y(m) + 4, fill: '#3d6486', 'font-size': 12 }, num(m) + ' m'));
    const at = (from, m) => X(from + (meet - from) * (agl ? (m - z.ground) / agl : 0)), line = (from, colour) => s.append(el('line', { x1: at(from, z.ground), y1: Y(z.ground), x2: at(from, turn), y2: Y(turn), stroke: colour, 'stroke-width': 2.5 }));
    line(z.dew, '#55799c'); line(z.temp, '#d40000');
    const label = (x, y, text, anchor = 'middle') => { const w = text.length * 7.4 + 8, left = Math.max(0, Math.min(W - w, anchor === 'end' ? x - w : x - w / 2)); s.append(el('rect', { x: left, y: y - 9, width: w, height: 18, fill: '#41647f' }), el('text', { x: left + w / 2, y: y + 4.5, 'text-anchor': 'middle', fill: '#fff', 'font-size': 13 }, text)); return [left, left + w]; };
    const cover = Math.max(0, Math.min(8, +(z.file || {}).HighCloudsCoverage || 0));      // cirrus, high up whatever the scale: more and denser streaks for each eighth
    for (let i = 0; i < cover * 6; i++) { const f = n => (Math.sin((i + 1) * n) * 1e4 % 1 + 1) % 1, w = 40 + 70 * f(12.9); s.append(el('ellipse', { cx: W * f(78.2), cy: 7 + 26 * f(37.7), rx: w, ry: 1.6 + 1.8 * f(4.1), fill: '#fff', opacity: 0.5, class: 'cirrus' })); }
    if (isFinite(c.inversion)) { const y = Y(c.inversion); s.append(el('line', { x1: 0, x2: W, y1: y, y2: y, stroke: '#5f6872', 'stroke-width': 2 })); label(W - 8, Math.max(9, y - 10), 'INVERSION', 'end'); }
    // The higher the inversion is above the cloud base, the bigger the clouds (Condor's manual)
    if (!c.blue) { const big = Math.max(1, Math.min(6, (Y(c.base) - Y(isFinite(c.inversion) ? c.inversion : c.base)) / 20)), g = el('g', { transform: `translate(${X(meet)} ${Y(c.base)}) scale(${1 + (big - 1) * 0.6} ${big})`, fill: '#f1f3f5', class: 'cloud' }); for (const [x, y, r] of [[-15, -8, 8], [-5, -14, 8], [8, -12, 9], [17, -7, 7]]) g.append(el('circle', { cx: x, cy: y, r })); g.append(el('rect', { x: -22, y: -9, width: 45, height: 9, rx: 4.5 })); s.append(g); }
    const over = z.over === undefined ? null : `OD: ${String(+z.over.toFixed(1)).replace('.', TC.decimal())}%`; if (over) s.append(el('text', { x: W - 10, y: Math.max(24, isFinite(c.inversion) ? Y(c.inversion) + 17 : 24), 'text-anchor': 'end', fill: '#173650', 'font-size': 13 }, over));
    // The two temperatures at the ground, beside each other when they are close
    const low = Math.min(H - 10, Y(z.ground) - 10), d = X(z.dew), t = X(z.temp), apart = Math.max(0, 66 - (t - d)) / 2; label(d - apart, low, degrees(z.dew)); label(t + apart, low, degrees(z.temp));
    return s;
  };
  // Condor's word for each number in the task file, as far as it was seen in both (Condor's weather page and the file saved from it). A number without a word is shown as it is, never guessed.
  const WORDS = TC.WEATHER_WORDS = {
    ThermalsTempVariation: { 1: 'Low' }, ThermalsStrength: { 2: 'Moderate' }, ThermalsStrengthVariation: { 2: 'Low' }, ThermalsWidth: { 2: 'Normal' }, ThermalsWidthVariation: { 1: 'Low', 2: 'Medium' }, ThermalsActivity: { 3: 'Normal' }, ThermalsActivityVariation: { 2: 'Medium' },
    ThermalsFlatsActivity: { 2: 'Normal' }, ThermalsTurbulence: { 1: 'Slight' }, ThermalsStreeting: { 1: 'Low' }, ThermalsBugs: { 0: 'None', 1: 'Low' }, WindDirVariation: {}, WindSpeedVariation: {}, WindTurbulence: {}
  };
  const speed = v => Math.round(v * 3.6) + ' km/h', angle = v => Math.round(v) % 360 + '°';
  // Everything Condor's weather pages show for a zone, in columns of [heading, [{ name, key, value, more, variation }]]. Names and words as in Condor.
  TC.skyValues = function (z, field) {
    const c = TC.cloudOf(z), F = z.file || {}, has = k => F[k] !== undefined && F[k] !== '', word = k => !has(k) ? null : (WORDS[k] || {})[+F[k]] || { number: F[k] }, by = (k, f) => has(k) && isFinite(+F[k]) ? f(+F[k]) : null;
    const row = (name, key, value, varies, more) => value === null || value === undefined ? [] : [{ name, key, value, variation: varies ? word(varies) : null, more }], percent = v => String(+v.toFixed(1)).replace('.', TC.decimal()) + '%';
    return [
      [[T('Clouds'), [
        ...row(T('Cloud base'), '', c.blue ? T('None') : num(c.base) + ' m', 'ThermalsTempVariation', (c.blue ? T`Blue thermals: the cloud base would be at ${num(c.base)} m, above the inversion.` : T('Above sea level.')) + ' ' + (field ? T`In Condor about ${num(c.base - field.elevation)} m agl, from ${field.name} airfield (${num(field.elevation)} m)` : T('Counted from sea level, because the airfields of the landscape were not found.'))),
        ...row('Temperature', 'ThermalsTemp', degrees(z.temp)), ...row('Dew point', 'ThermalsDew', degrees(z.dew)), ...row('Inversion height', 'ThermalsInversionheight', isFinite(c.inversion) ? num(c.inversion) + ' m' : null), ...row('Overdevelopment (OD)', 'ThermalsOverdevelopment', z.over === undefined ? null : percent(z.over)),
        ...row('High clouds coverage', 'HighCloudsCoverage', by('HighCloudsCoverage', v => v + '/8'))]]],
      [[T('Thermals'), [
        ...row('Strength', 'ThermalsStrength', word('ThermalsStrength'), 'ThermalsStrengthVariation'), ...row('Width', 'ThermalsWidth', word('ThermalsWidth'), 'ThermalsWidthVariation'), ...row('Activity', 'ThermalsActivity', word('ThermalsActivity'), 'ThermalsActivityVariation'),
        ...row('Flats activity', 'ThermalsFlatsActivity', word('ThermalsFlatsActivity')), ...row('Turbulence', 'ThermalsTurbulence', word('ThermalsTurbulence')), ...row('Streeting', 'ThermalsStreeting', word('ThermalsStreeting')), ...row('Bugs', 'ThermalsBugs', word('ThermalsBugs'))]]],
      [[T('Wind and waves'), [
        ...row('Wind direction', 'WindDir', by('WindDir', angle), 'WindDirVariation'), ...row('Wind speed', 'WindSpeed', by('WindSpeed', speed), 'WindSpeedVariation'), ...row('Wind turbulence', 'WindTurbulence', word('WindTurbulence')), ...row('Upper level wind speed', 'WindUpperSpeed', by('WindUpperSpeed', speed)),
        ...row('Airmass stability', 'WavesStability', by('WavesStability', v => v + '/10')), ...row('Airmass moisture', 'WavesMoisture', by('WavesMoisture', v => v * 10 + '%'))]],
      ...(z.points.length ? [[T('This weather zone'), [
        ...row('Movement direction', 'MoveDir', z.moveSpeed > 0.01 ? angle(z.moveDir) : T('does not move')), ...row('Movement speed', 'MoveSpeed', z.moveSpeed > 0.01 ? speed(z.moveSpeed) : null), ...row('Border zone width', 'BorderWidth', TC.km(z.border) + ' km')]]] : [])]];
  };
})();
