// The landscape's terrain file (.trn): 36 bytes about the map, then a height every 90 m, column by column from the right edge, each from the bottom up.
(function () {
  const T = TC.T;
  class Terrain {
    static async open(file) {
      const v = new DataView(await file.slice(0, 36).arrayBuffer()), t = new Terrain();
      t.file = file; t.w = v.getInt32(0, true); t.h = v.getInt32(4, true); t.cell = Math.abs(v.getFloat32(8, true));
      t.projection = { originE: v.getFloat32(20, true), originN: v.getFloat32(24, true), zone: v.getInt32(28, true), south: String.fromCharCode(v.getUint8(32)) === 'S' };
      const p = t.projection; if (!(t.w > 0 && t.h > 0 && t.cell > 1 && p.zone >= 1 && p.zone <= 60) || file.size < 36 + 2 * t.w * t.h) throw new Error(T('This terrain file has a layout that is not known.'));
      t.width = (t.w - 1) * t.cell; t.height = (t.h - 1) * t.cell; return t;
    }
    // Reads only the part that is needed
    async load(x0, y0, x1, y1) {
      const c = this.cell, fit = (v, n) => Math.max(0, Math.min(n - 1, v));
      const a = fit(Math.floor(x0 / c), this.w), b = fit(Math.ceil(x1 / c) + 1, this.w), d = fit(Math.floor(y0 / c), this.h), e = fit(Math.ceil(y1 / c) + 1, this.h);
      const cols = b - a + 1, rows = e - d + 1, out = new Uint16Array(cols * rows);
      for (let k = 0; k < cols; k += 256) {
        const n = Math.min(256, cols - k), from = 36 + 2 * (a + k) * this.h, v = new Uint16Array(await this.file.slice(from, from + 2 * n * this.h).arrayBuffer());
        for (let i = 0; i < n; i++) out.set(v.subarray(i * this.h + d, i * this.h + d + rows), (k + i) * rows);
      }
      this.part = { a, d, cols, rows, out }; this.box = [a * c, d * c, b * c, e * c];
    }
    ground(x, y) {
      const { a, d, cols, rows, out } = this.part, u = Math.max(0, Math.min(cols - 1.001, x / this.cell - a)), v = Math.max(0, Math.min(rows - 1.001, y / this.cell - d)), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, o = i * rows + j;
      return (out[o] * (1 - q) + out[o + 1] * q) * (1 - p) + (out[o + rows] * (1 - q) + out[o + rows + 1] * q) * p;
    }
  }
  TC.Terrain = Terrain;
})();
