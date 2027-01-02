// Templates: the text files of the first task checker. KEY=value (exactly), KEY<value (at most), KEY>value (at least).
// TP...A = all turnpoints between start and finish, TP...F = finish, 1 = start, 0 = take-off. Lines with # are notes.
// The settings of this page's own checks live in the same file: Check.MinRoom and the others in TC.DEFAULTS.
(function () {
  const T = TC.T;
  TC.DEFAULTS = { 'Check.MinRoom': 1000, 'Check.MinRoomAbove': 1000, 'Check.AllowedClasses': 'W, GSEC, E, G', 'Check.EdgeDistance': 11, 'Check.MinStartHeight': 1500, 'Check.StartBelowCloud': 200, 'Check.MinFinishHeight': 300, 'Check.CloudMargin': 200, 'Check.MaxOverdevelopment': 0, 'Check.SlowSpeed': 80, 'Check.MinReleaseHeight': 200, 'Check.ReleaseDistance': 5, 'Check.ReleaseHeight': 300, 'Check.ReleaseBehindStart': 1, 'Check.ReleaseMin': 5, 'Check.ReleaseMax': 20, 'Check.ReleaseAboveStart': 500, 'Check.ReleaseZoneOffStart': 1 };
  const OWN = TC.OWN = 'Extra checks';      // not in the task file
  // The extra checks, in the order and under the headings of the Templates page
  TC.OWN_PARTS = { Airspace: ['MinRoom', 'MinRoomAbove', 'AllowedClasses'], Turnpoints: ['EdgeDistance'], Start: ['MinStartHeight', 'StartBelowCloud'], Finish: ['MinFinishHeight'], Release: ['MinReleaseHeight', 'CloudMargin', 'ReleaseDistance', 'ReleaseHeight'], 'In-air start only': ['ReleaseBehindStart', 'ReleaseMin', 'ReleaseMax', 'ReleaseAboveStart', 'ReleaseZoneOffStart'], Rain: ['MaxOverdevelopment', 'SlowSpeed'] };
  const yes = { 0: 'No', 1: 'Yes' };
  const TP = { SectorType: ['Sector type', { list: { 0: 'Classic', 1: 'Window' } }], SectorDirection: ['Sector direction', {}], Radius: ['Radius', { unit: 'm' }], Angle: ['Sector angle', { unit: '°' }], Altitude: ['Window altitude', { unit: 'm' }], Width: ['Minimum altitude', { unit: 'm' }], Height: ['Maximum altitude', { unit: 'm' }], Azimuth: ['Direction', { unit: '°' }], PosX: ['Position X', { unit: 'm' }], PosY: ['Position Y', { unit: 'm' }], PosZ: ['Ground height', { unit: 'm' }], Airport: ['Airport', { list: yes }], Name: ['Name', {}] };
  const K = {
    'Check.MinRoom': ['Room needed between ground and airspace', { unit: 'm' }, OWN], 'Check.CloudMargin': ['Release at least this far below cloud base', { unit: 'm' }, OWN],
    'Check.MinRoomAbove': ['Room needed above airspace to fly over it, up to the cloud base or the inversion', { unit: 'm' }, OWN],
    'Check.AllowedClasses': ['Airspace classes without penalty in Condor', { text: true, hint: 'As far as known, Condor gives no penalty in these. Where W overlaps other airspace, W counts.' }, OWN],
    'Check.EdgeDistance': ['Turnpoints at least this far from the edge of the landscape (0 for no check)', { unit: 'km', hint: 'Measured at the place in the sector that is farthest from the edge. As far as known, gliders cannot fly in the outermost 5.8 km.' }, OWN],
    'Check.MinStartHeight': ['Maximum start altitude at least this high above the ground at the start (0 for no check)', { unit: 'm' }, OWN],
    'Check.StartBelowCloud': ['Maximum start altitude at least this far below the cloud base at the start (0 for no check)', { unit: 'm' }, OWN],
    'Check.MinFinishHeight': ['Minimum finish altitude at least this high above the ground at the finish (0 for no check)', { unit: 'm' }, OWN],
    'Check.MinReleaseHeight': ['Release at least this high above the ground', { unit: 'm' }, OWN],
    'Check.ReleaseDistance': ['No airspace this close to the release', { unit: 'km' }, OWN], 'Check.ReleaseHeight': ['Airspace near the release counts when this close to its height', { unit: 'm' }, OWN],
    'Check.ReleaseBehindStart': ['Check that the release is behind the start line, away from the first leg', { list: yes }, OWN], 'Check.ReleaseMin': ['Least distance from release to start', { unit: 'km' }, OWN], 'Check.ReleaseMax': ['Greatest distance from release to start', { unit: 'km' }, OWN], 'Check.ReleaseZoneOffStart': ['Check that the release weather zone stays off the start sector', { list: yes }, OWN],
    'Check.ReleaseAboveStart': ['Release at least this far above the maximum start altitude', { unit: 'm' }, OWN],
    'Check.MaxOverdevelopment': ['Rain warning when overdevelopment is above', { unit: '%' }, OWN], 'Check.SlowSpeed': ['Slowest speed around the task, for the rain check', { unit: 'km/h' }, OWN],
    Landscape: ['Landscape', {}, 'Task'], TaskDate: ['Task date', { kind: 'date' }, 'Start and time'], StartTime: ['Start time', { kind: 'clock' }, 'Start and time'], StartTimeWindow: ['Start time window', { kind: 'minutes', unit: 'min' }, 'Start and time'], RaceStartDelay: ['Race start delay', { kind: 'minutes', unit: 'min' }, 'Start and time'], AATTime: ['AAT time', { kind: 'minutes', unit: 'min' }, 'Start and time'], AAT: ['Assigned area task (AAT)', { list: yes }, 'Start and time'],
    StartType: ['Start type', { list: { 0: 'Aerotow', 1: 'Winch', 2: 'Airstart' } }, 'Start and time'], StartHeight: ['Aerotow or airstart height', { unit: 'm' }, 'Start and time'], MaxStartGroundSpeed: ['Maximum start ground speed', { unit: 'km/h' }, 'Limits'], MaxWingLoading: ['Max wing loading', { unit: 'kg/m²', named: { 0: 'unlimited' } }, 'Limits'], BreakProb: ['Rope break probability', { unit: '%', hint: 'Checked for aerotow and winch launches.' }, 'Start and time'], RopeLength: ['Rope length', { unit: 'm', hint: 'Checked for aerotow launches.' }, 'Start and time'], MaxTeams: ['Maximum teams', {}, 'Limits'], AcroFlight: ['Acro box', { list: yes }, 'Limits'],
    IconsVisibleRange: ['Plane icons range', { unit: 'km' }, 'Realism'], ThermalHelpersRange: ['Thermal helpers range', { unit: 'km' }, 'Realism'], TurnpointHelpersRange: ['Turnpoint helpers range', { unit: 'km' }, 'Realism'],
    AllowBugwipers: ['Allow bug wipers', { list: yes }, 'Realism'], AllowPDA: ['Allow PDA', { list: yes }, 'Realism'], AllowRealtimeScoring: ['Allow realtime scoring', { list: yes }, 'Realism'], AllowExternalView: ['Allow external view', { list: yes }, 'Realism'], AllowPadlockView: ['Allow padlock view', { list: yes }, 'Realism'], AllowSmoke: ['Allow smoke', { list: yes }, 'Realism'], AllowPlaneRecovery: ['Allow plane recovery', { list: yes }, 'Realism'], AllowHeightRecovery: ['Allow height recovery', { list: yes }, 'Realism'], AllowMidairCollisionRecovery: ['Allow mid-air collision recovery', { list: yes }, 'Realism'], AllowInstructorActions: ['Allow instructor actions', { list: yes }, 'Realism'],
    PenaltyCloudFlying: ['Cloud flying, per minute', { unit: 'p' }, 'Penalties'], PenaltyPlaneRecovery: ['Plane recovery', { unit: 'p' }, 'Penalties'], PenaltyHeightRecovery: ['Height recovery', { unit: 'p' }, 'Penalties'], PenaltyWrongWindowEnterance: ['Wrong window entrance', { unit: 'p' }, 'Penalties'], PenaltyWindowCollision: ['Window collision', { unit: 'p' }, 'Penalties'], PenaltyAirspaceEnterance: ['Airspace entrance', { unit: 'p' }, 'Penalties'], PenaltyPenaltyZoneEnterance: ['Penalty zone entrance', { unit: 'p' }, 'Penalties'], PenaltyThermalHelpers: ['Thermal helpers, per minute', { unit: 'p' }, 'Penalties'], PenaltyStartSpeed: ['Start speed penalty, per km/h', { unit: 'p' }, 'Penalties'], PenaltyHighStart: ['High start penalty, per m', { unit: 'p', named: { 11: 'not started' } }, 'Penalties'], PenaltyLowFinish: ['Low finish penalty, per m', { unit: 'p' }, 'Penalties'],
    RandomizeWeatherOnEachFlight: ['Randomize weather on each flight', { list: yes }, 'Weather'], ThermalsTemp: ['Temperature', { unit: '°C' }, 'Weather'], ThermalsDew: ['Dew point', { unit: '°C' }, 'Weather'], ThermalsInversionheight: ['Inversion height', { unit: 'm' }, 'Weather'], WindDir: ['Wind direction', { unit: '°' }, 'Weather'], WindSpeed: ['Wind speed', { unit: 'm/s' }, 'Weather'],
    Class: ['Plane class', {}, 'Plane'], Name: ['Plane or zone name', {}, 'Plane'], Skin: ['Skin', {}, 'Plane'], Water: ['Water', { unit: 'kg' }, 'Plane'], FixedMass: ['Fixed ballast', { unit: 'kg' }, 'Plane'], Bugwipers: ['Bug wipers', { list: yes }, 'Plane']
  };
  TC.GROUPS = [OWN, 'Take-off', 'Start', 'All turnpoints', 'Single turnpoints', 'Finish', 'Start and time', 'Limits', 'Realism', 'Penalties', 'Weather', 'Plane', 'Task', 'Other'];
  // key -> {label, group, ...how to show it}
  TC.describe = function (key, last) {
    const m = /^TP([A-Za-z]+?)(\d+|A|F)$/.exec(key), t = m && TP[m[1]];
    if (t) {
      const group = m[2] === 'A' ? 'All turnpoints' : m[2] === 'F' || +m[2] === last ? 'Finish' : m[2] === '1' ? 'Start' : m[2] === '0' ? 'Take-off' : 'Single turnpoints', prefix = group === 'Single turnpoints' ? `TP ${+m[2] - 1}: ` : '';
      return { label: prefix + t[0], group, ...t[1] };
    }
    const k = K[key]; return k ? { label: k[0], group: k[2], ...k[1] } : { label: key, group: 'Other' };
  };
  const DAY0 = Date.UTC(1899, 11, 30);
  // Seasons by whole months, turned round south of the equator. Dates are Condor's day numbers.
  const SEASONS = { spring: 2, summer: 5, autumn: 8, winter: 11 }, MONTHS = { spring: 'March to May', summer: 'June to August', autumn: 'September to November', winter: 'December to February' }, OTHER = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
  TC.SEASONS = Object.keys(SEASONS);
  TC.seasonOf = (day, south) => { const m = new Date(DAY0 + Math.floor(day) * 864e5).getUTCMonth(), s = TC.SEASONS.find(k => (m - SEASONS[k] + 12) % 12 < 3); return south ? OTHER[s] : s; };
  TC.seasonMonths = (season, south) => T(MONTHS[south ? OTHER[season] : season]);
  // The 15th of the season's middle month, in the same year as the given day
  TC.midSeason = (season, day, south) => (Date.UTC(new Date(DAY0 + Math.floor(day) * 864e5).getUTCFullYear(), (SEASONS[south ? OTHER[season] : season] + 1) % 12, 15) - DAY0) / 864e5;
  TC.show = function (d, value) {
    const n = +value; if (value === '' || value === undefined || isNaN(n)) return String(value ?? '');
    if (d.list) return d.list[n] ?? String(value); if (d.named && d.named[n]) return d.named[n];
    if (d.kind === 'date') return new Date(DAY0 + n * 864e5).toLocaleDateString(TC.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (d.kind === 'clock') { const min = Math.round(n * 60); return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
    if (d.kind === 'minutes') return +(n * 60).toFixed(1) + ' min';
    return +n.toFixed(3) + (d.unit ? (d.unit === '°' ? '' : ' ') + d.unit : '');
  };
  // What stands in an input field, and back. Condor stores hours and days.
  TC.toField = (d, v) => d.kind === 'date' ? new Date(DAY0 + Math.floor(+v || 0) * 864e5).toISOString().slice(0, 10) : d.kind === 'clock' ? TC.show(d, v) : d.kind === 'minutes' ? String(+((+v || 0) * 60).toFixed(2)) : String(v);
  TC.fromField = function (d, s) {
    if (d.kind === 'date') return s ? String((Date.parse(s + 'T00:00:00Z') - DAY0) / 864e5) : null;
    if (d.kind === 'clock') { const m = /^(\d+):(\d+)/.exec(s); return m ? String(Math.fround(+m[1] + m[2] / 60)) : null; }
    if (d.kind === 'minutes') return s.trim() === '' || isNaN(+s) ? null : String(Math.fround(+s / 60));
    return s.trim() === '' && !d.text ? null : s.trim();
  };
  TC.numeric = d => !!(d.unit || d.kind || d.named);

  // Settings that start with a usual limit when they are added to a template, not with the task's own value. RopeLength may have both a least and a greatest value; Condor allows 30 to 80 m.
  const USUAL = { BreakProb: [['<', '0']], RopeLength: [['>', '30'], ['<', '80']] }, pair = (a, op) => a.key === 'RopeLength' && a.op !== op && a.op !== '=' && op !== '=';
  TC.toAdd = (key, rules) => { const own = rules.filter(r => r.key === key); return own.some(r => r.op === '=') ? [] : (USUAL[key] || []).filter(([op]) => !own.some(r => r.op === op)).map(([op, value]) => ({ key, op, value })); };
  // The start time may also lie between two times: {op: 'between', value: from, to}. In the file that is a line with > and one with <, which other programs understand too.
  TC.canSpan = key => key === 'StartTime';
  const minutes = h => String(Math.fround(Math.round(h * 60) / 60));
  // Around a time: an hour before and after it, within the day
  TC.spanAround = v => ({ op: 'between', value: minutes(Math.max(0, (+v || 0) - 1)), to: minutes(Math.min(23 + 59 / 60, (+v || 0) + 1)) });
  TC.midSpan = r => minutes((+r.value + +r.to) / 2);
  TC.inRule = (r, v) => same(v, r.value) || (r.op === 'between' && same(v, r.to)) || (r.op === '<' ? +v < +r.value : +v > +r.value && (r.op !== 'between' || +v < +r.to));
  // The kinds of launch a setting means something for. Condor's manual gives the break probability for the winch only; aerotow tasks carry it as well.
  const LAUNCH = { BreakProb: [0, 1], RopeLength: [0] };

  TC.parseTemplate = function (text) {
    const rules = [], notes = [];
    for (const raw of text.replace(/\ufeff/g, '').split(/\r\n|\n|\r/)) {
      const line = raw.trim(); if (!line) continue; if (line[0] === '#') { notes.push(line); continue; }
      const m = /^([^=<>]+?)\s*([=<>])\s*(.*)$/.exec(line); if (!m) continue;
      // A season for the task date has a line of its own, which other programs skip: as TaskDate=summer they could write the word into a task
      if (m[1] === 'Check.TaskSeason') { m[3] = m[3].toLowerCase(); if (!TC.SEASONS.includes(m[3])) continue; m[1] = 'TaskDate'; m[2] = 'season'; }
      const other = TC.canSpan(m[1]) && rules.find(r => r.key === m[1] && r.op + m[2] in { '><': 1, '<>': 1 }), [from, to] = other ? other.op === '>' ? [other.value, m[3]] : [m[3], other.value] : [];
      if (other && +from <= +to) { Object.assign(other, { op: 'between', value: from, to }); continue; }
      const old = rules.find(r => r.key === m[1] && !pair(r, m[2])); if (old) { old.op = m[2]; old.value = m[3]; } else rules.push({ key: m[1], op: m[2], value: m[3] });      // the last one counts, as before
    }
    return { rules, notes };
  };
  TC.templateText = function (t) {
    const own = '# Extra checks of the task checker. These are not in the FPL file.', rest = '# Settings in the FPL file', out = t.notes.filter(n => n !== own && n !== rest); let group = null;
    for (const r of [...t.rules].map((r, i) => ({ ...r, g: TC.describe(r.key).group, i })).sort((a, b) => TC.GROUPS.indexOf(a.g) - TC.GROUPS.indexOf(b.g) || a.i - b.i)) { if (r.g !== group) { if (out.length) out.push(''); if (r.g === OWN) out.push(own); else if (group === OWN || group === null) out.push(rest); } group = r.g; out.push(r.op === 'season' ? 'Check.TaskSeason=' + r.value : r.op === 'between' ? `${r.key}>${r.value}\r\n${r.key}<${r.to}` : r.key + r.op + r.value); }
    return out.join('\r\n') + '\r\n';
  };
  TC.setting = (t, key) => { const r = t && t.rules.find(r => r.key === key), n = r ? +r.value : NaN; return isFinite(n) && n >= 0 ? n : TC.DEFAULTS[key]; };

  const same = (a, b) => { if (a === b) return true; if (a === '' || b === '' || isNaN(+a) || isNaN(+b)) return false; return Math.abs(a - b) <= 1e-5 * Math.max(1e-3, Math.abs(+b)); };
  TC.keysOf = function (key, fpl) {
    const m = /^(TP[A-Za-z]+?)([AF])$/.exec(key); if (!m || fpl.find(key).length) return [key];
    return m[2] === 'F' ? [m[1] + fpl.last] : Array.from({ length: Math.max(0, fpl.last - 2) }, (_, i) => m[1] + (i + 2));
  };
  // Every setting of the task that breaks a rule -> [{rule, key, section, value, wanted}], and rules the task has nothing for
  TC.compare = function (t, fpl) {
    const wrong = [], missing = []; let checked = 0; const exact = new Set(t.rules.map(r => r.key));
    for (const r of t.rules) {
      if (r.key.startsWith('Check.') || (LAUNCH[r.key] && !LAUNCH[r.key].includes(fpl.startType))) continue;
      for (const key of TC.keysOf(r.key, fpl)) {
        if (key !== r.key && exact.has(key)) continue;                                   // a rule for one turnpoint goes before the one for all
        const lines = fpl.find(key); if (!lines.length) { missing.push(key); continue; }
        for (const l of lines) {
          checked++; const v = +l.value, w = +r.value;
          if (r.op === 'season') { if (isNaN(v) || TC.seasonOf(v, fpl.south) !== r.value) wrong.push({ rule: r, key, section: l.section, value: l.value, wanted: String(TC.midSeason(r.value, v || 46194, fpl.south)) }); continue; }
          if (r.op === 'between') { if (!TC.inRule(r, l.value)) wrong.push({ rule: r, key, section: l.section, value: l.value, wanted: TC.midSpan(r) }); continue; }
          if (r.op === '=' ? !same(l.value, r.value) : isNaN(v) || isNaN(w) ? false : r.op === '<' ? v > w && !same(l.value, r.value) : v < w && !same(l.value, r.value)) wrong.push({ rule: r, key, section: l.section, value: l.value, wanted: r.value });
        }
      }
    }
    return { wrong, missing, checked };
  };
  TC.templateFrom = function (fpl) {
    const skip = /^TP(Name|PosX|PosY|PosZ|Airport|Altitude)\d+$/, rules = Object.entries(TC.DEFAULTS).map(([key, v]) => ({ key, op: '=', value: String(v) })), seen = new Set();
    for (const l of fpl.lines) {
      if (!l.key || !['Task', 'GameOptions', 'Weather'].includes(l.section) || skip.test(l.key)) continue;
      let key = l.key; const m = /^(TP[A-Za-z]+?)(\d+)$/.exec(key);
      if (m) { const i = +m[2]; if (i === 0) continue; key = i === fpl.last ? m[1] + 'F' : i === 1 ? key : m[1] + 'A'; }
      if (seen.has(key) || ['Landscape', 'Count', 'PZCount', 'DisabledAirspaces', 'WZCount', 'RandSeed'].includes(key) || /^PZ/.test(key)) continue;
      seen.add(key); if (USUAL[key]) rules.push(...TC.toAdd(key, [])); else rules.push({ key, op: key === 'TPHeight1' ? '<' : '=', value: l.value });
    }
    return { rules, notes: [] };
  };
})();
