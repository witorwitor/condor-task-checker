// The Condor task file. Kept byte for byte, so that a fix changes only the values that were wrong.
(function () {
  const toBin = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return s; };
  const toBytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
  const show = s => { if (!/[\x80-\xff]/.test(s)) return s; const b = toBytes(s); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); } };
  TC.text = bytes => show(toBin(bytes));

  const NOTE = /\s*\[(Checked with Condor Task Checker[^\]]*)\]/, plain = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ß/g, 'ss').replace(/\[/g, '(').replace(/\]/g, ')').replace(/[^\x20-\x7e]/g, '_');

  class Fpl {
    constructor(bytes) {
      this.lines = []; let section = '';
      for (const part of toBin(bytes).match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) || []) {
        const text = part.replace(/[\r\n]+$/, ''), eol = part.slice(text.length), clean = text.replace(/^\xef\xbb\xbf/, ''), line = { text, eol };
        const head = /^\s*\[(.+)\]\s*$/.exec(clean), eq = clean.indexOf('=');
        if (head) section = head[1]; else if (eq > 0) { line.key = clean.slice(0, eq).trim(); line.value = show(clean.slice(eq + 1).trim()); }
        line.section = section; this.lines.push(line);
      }
      if (!this.get('Landscape', 'Task') || !(this.num('Count', 'Task') > 0)) throw new Error(TC.T('This does not look like a Condor task file.'));
      this.read();
    }
    // The landscape's airfields: cloud base is counted from the nearest one
    useAirfields(list) { this.airfields = list; this.read(); }
    find(key, section) { return this.lines.filter(l => l.key === key && (section === undefined || l.section === section)); }
    get(key, section) { const l = this.find(key, section)[0]; return l ? l.value : undefined; }
    num(key, section, other = NaN) { const v = this.get(key, section); return v === undefined || v === '' || isNaN(+v) ? other : +v; }
    // edits: [{key, section, value}]
    set(edits) {
      for (const { key, section, value } of edits) for (const l of this.find(key, section)) {
        l.text = l.text.slice(0, l.text.indexOf('=') + 1) + toBin(new TextEncoder().encode(String(value))); l.value = String(value);
      }
      this.read();
    }
    // Adds a weather zone as number 1. The others move up; everything not mentioned, such as wind, is copied from the zone it is based on.
    addZone(z) {
      const name = k => 'WeatherZone' + k, own = k => this.lines.filter(l => l.section === name(k)), copy = own(z.source).filter(l => l.key && !/^Polygon/.test(l.key)), eol = copy[0].eol;
      const put = { Name: z.name, PointCount: z.points.length, MoveDir: z.moveDir, MoveSpeed: z.moveSpeed, BorderWidth: z.border, ThermalsTemp: z.temp, ThermalsDew: z.dew, ThermalsInversionheight: z.inversion, ThermalsOverdevelopment: 0, ...z.set }, out = [`[${name(1)}]`];
      for (const l of copy) { out.push(l.key in put ? `${l.key}=${put[l.key]}` : l.text); if (l.key === 'PointCount') z.points.forEach(([x, y], i) => out.push(`Polygon${i}X=${+x.toFixed(3)}`, `Polygon${i}Y=${+y.toFixed(3)}`)); }
      out.push(''); const base = own(0), at = this.lines.indexOf(base[base.length - 1]) + 1, count = this.num('WZCount', undefined, 1);
      for (const l of this.lines) { const m = /^\s*\[WeatherZone(\d+)\]\s*$/.exec(l.text); if (m && +m[1] > 0) l.text = `[${name(+m[1] + 1)}]`; }
      this.lines.splice(at, 0, ...out.map(text => ({ text, eol }))); this.again(); this.set([{ key: 'WZCount', value: count + 1 }]);
    }
    // Takes a weather zone out, as Condor does: its lines go, the ones after it move down, and the count is one less. Zone 0, the base weather, stays.
    removeZone(k) {
      if (!(k > 0) || !this.lines.some(l => l.section === 'WeatherZone' + k)) return;
      this.lines = this.lines.filter(l => l.section !== 'WeatherZone' + k); const count = this.num('WZCount', undefined, 1);
      for (const l of this.lines) { const m = /^\s*\[WeatherZone(\d+)\]\s*$/.exec(l.text); if (m && +m[1] > k) l.text = `[WeatherZone${+m[1] - 1}]`; }
      this.again(); this.set([{ key: 'WZCount', value: count - 1 }]);
    }
    // Puts the release somewhere else, with the ground height there and its height above it. Its own weather zone goes along.
    moveRelease(x, y, ground, height) {
      const p = this.points[0], dx = x - p.x, dy = y - p.y, v = n => String(Math.fround(n)), T = (key, value) => ({ key, section: 'Task', value });      // Condor keeps places as 32-bit numbers
      const zones = TC.releaseOwn(this).flatMap(z => z.points.flatMap(([a, b], i) => [{ key: `Polygon${i}X`, section: 'WeatherZone' + z.index, value: v(a + dx) }, { key: `Polygon${i}Y`, section: 'WeatherZone' + z.index, value: v(b + dy) }]));
      this.set([{ key: 'StartHeight', value: String(Math.round(height)) }, T('TPPosX0', v(x)), T('TPPosY0', v(y)), T('TPPosZ0', String(Math.round(ground))), ...zones]);
    }
    disable(list) {
      const value = [...new Set([...this.disabled, ...list])].sort((a, b) => a - b).join(',');
      if (this.find('DisabledAirspaces', 'Task').length) return this.set([{ key: 'DisabledAirspaces', section: 'Task', value }]);
      const last = this.lines.map(l => l.section === 'Task' && !!l.key).lastIndexOf(true); this.lines.splice(last + 1, 0, { text: 'DisabledAirspaces=' + value, eol: this.lines[last].eol || '\r\n' }); this.again();
    }
    // Our note in the task description, which Condor shows with the task: [Checked with Condor Task Checker ...]. One line, plain letters; the pilot's own words around it stay as they are.
    get note() { const m = NOTE.exec(this.get('Text', 'Description') || ''); return m ? m[1] : ''; }
    setNote(note) {
      let line = this.find('Text', 'Description')[0]; if (!note && !line) return;
      if (!line) {
        const last = this.lines[this.lines.length - 1], eol = this.lines[0].eol || '\r\n', head = this.lines.findIndex(l => /^\s*\[Description\]\s*$/.test(l.text)); line = { text: 'Text=', eol };
        if (head >= 0) { this.lines[head].eol = this.lines[head].eol || eol; this.lines.splice(head + 1, 0, line); }
        else { last.eol = last.eol || eol; if (last.text.trim()) this.lines.push({ text: '', eol }); this.lines.push({ text: '[Description]', eol }, line, { text: '', eol }); }
      }
      const at = line.text.indexOf('=') + 1, own = line.text.slice(at).replace(NOTE, '').replace(/\s+$/, '');
      line.text = line.text.slice(0, at) + (note ? (own ? own + ' ' : '') + `[${plain(note)}]` : own); this.again();
    }
    again() { const f = new Fpl(this.bytes()); this.lines = f.lines; this.read(); }
    bytes() { return toBytes(this.lines.map(l => l.text + l.eol).join('')); }

    read() {
      const T = (k, i, other = 0) => this.num(k + i, 'Task', other);
      this.landscape = this.get('Landscape', 'Task'); this.count = this.num('Count', 'Task'); this.last = this.count - 1;
      this.points = Array.from({ length: this.count }, (_, i) => ({ i, name: this.get('TPName' + i, 'Task') || 'Turnpoint ' + i, x: T('TPPosX', i, NaN), y: T('TPPosY', i, NaN), z: T('TPPosZ', i), type: T('TPSectorType', i), direction: T('TPSectorDirection', i),
        radius: T('TPRadius', i), angle: T('TPAngle', i, 360), width: T('TPWidth', i), height: T('TPHeight', i), azimuth: T('TPAzimuth', i) }));
      if (this.count < 2 || this.points.some(p => !isFinite(p.x) || !isFinite(p.y))) throw new Error(TC.T('The turnpoints in this task file could not be read.'));
      this.disabled = new Set((this.get('DisabledAirspaces', 'Task') || '').split(',').filter(s => s.trim() !== '').map(Number));
      this.penalty = []; this.penaltyBad = 0;
      for (let z = 0; z < this.num('PZCount', 'Task', 0); z++) {
        const pts = []; for (let k = 0; k < 4; k++) pts.push([this.num(`PZPos${k}X${z}`, 'Task'), this.num(`PZPos${k}Y${z}`, 'Task')]);
        const base = this.num('PZBase' + z, 'Task'), top = this.num('PZTop' + z, 'Task');
        if (pts.flat().every(isFinite) && isFinite(base) && isFinite(top)) this.penalty.push({ name: 'Penalty zone ' + (z + 1), points: pts, base, top, index: z, entry: this.num('PenaltyPenaltyZoneEnterance'), minute: this.num('PZPenaltyTimeFactor' + z, 'Task') }); else this.penaltyBad++;
      }
      this.weather = TC.readWeather(this);
      this.startType = this.num('StartType', undefined, 0); this.startHeight = this.num('StartHeight', undefined, 0); this.aat = this.num('AAT', undefined, 0) === 1;
    }
  }
  TC.Fpl = Fpl;

  // Turnpoint sectors. A turnpoint's sector looks away from the two legs, the start's away from the first leg, the finish's away from the last.
  TC.sectorOf = function (fpl, i) {
    const p = fpl.points[i], unit = q => { const d = q ? Math.hypot(q.x - p.x, q.y - p.y) : 0; return d ? [(q.x - p.x) / d, (q.y - p.y) / d] : [0, 0]; };
    if (p.type === 1) return { x: p.x, y: p.y, radius: Math.max(p.width / 2, 100), half: Math.PI, axis: 0, window: true };
    const a = i > 1 ? unit(fpl.points[i - 1]) : [0, 0], b = i < fpl.last ? unit(fpl.points[i + 1]) : [0, 0]; let vx = -a[0] - b[0], vy = -a[1] - b[1];
    if (Math.hypot(vx, vy) < 1e-6) { vx = -a[1]; vy = a[0]; }
    const full = p.angle >= 360 || i === 0;
    return { x: p.x, y: p.y, radius: p.radius, half: full ? Math.PI : p.angle / 2 * Math.PI / 180, axis: Math.atan2(vy, vx), guessed: !full && p.direction !== 0 };
  };
  TC.inSector = function (s, x, y) {
    const dx = x - s.x, dy = y - s.y; if (Math.hypot(dx, dy) > s.radius) return false; if (s.half >= Math.PI) return true;
    const d = Math.atan2(dy, dx) - s.axis; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) <= s.half;
  };
  TC.sectorOutline = function (s) {
    const n = 48, out = []; for (let k = 0; k <= n; k++) { const a = s.axis - s.half + 2 * s.half * k / n; out.push([s.x + Math.cos(a) * s.radius, s.y + Math.sin(a) * s.radius]); }
    if (s.half < Math.PI) out.push([s.x, s.y]); return out;
  };
})();
