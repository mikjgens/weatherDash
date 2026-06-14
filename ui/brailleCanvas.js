// brailleCanvas.js — a tiny pixel buffer that renders to Unicode braille.
// Each terminal char is a 2x4 dot cell, so a W-char x H-row box gives a
// (2W)x(4H) pixel canvas. This is the shared substrate for every avatar
// visualizer (3D shapes, particle systems, faces) so we can port real
// graphics math directly and render it densely instead of one sparse field.
//
// Dot bit layout inside a cell (Unicode U+2800 + mask):
//     (0,0)=0x01  (1,0)=0x08
//     (0,1)=0x02  (1,1)=0x10
//     (0,2)=0x04  (1,2)=0x20
//     (0,3)=0x40  (1,3)=0x80
const DOT = [
  [0x01, 0x02, 0x04, 0x40], // left column,  rows 0..3
  [0x08, 0x10, 0x20, 0x80]  // right column, rows 0..3
];

function createBrailleCanvas(pw, ph) {
  // brightness buffer, 0..1; max-blended so overlapping draws keep the brightest
  let buf = new Float32Array(pw * ph);

  function clear() { buf.fill(0); }

  function set(x, y, v) {
    x = x | 0; y = y | 0;
    if (x < 0 || y < 0 || x >= pw || y >= ph) return;
    const i = y * pw + x;
    if (v > buf[i]) buf[i] = v;
  }

  // soft round dot — sets a pixel plus a little falloff, so particles/lines
  // read as solid rather than single specks
  function splat(x, y, v, r) {
    r = r || 1;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d <= r) set(x + dx, y + dy, v * (1 - d / (r + 1)));
      }
    }
  }

  // Bresenham line
  function line(x0, y0, x1, y1, v) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      set(x0, y0, v);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function fillEllipse(cx, cy, rx, ry, v) {
    for (let y = -ry; y <= ry; y++) {
      for (let x = -rx; x <= rx; x++) {
        if ((x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1) set(cx + x, cy + y, v);
      }
    }
  }

  function strokeEllipse(cx, cy, rx, ry, v, thick) {
    thick = thick || 1;
    for (let a = 0; a < Math.PI * 2; a += 0.02) {
      for (let t = 0; t < thick; t++) {
        set(cx + Math.cos(a) * (rx - t), cy + Math.sin(a) * (ry - t), v);
      }
    }
  }

  // Render to braille text. `threshold` controls density (lower = denser/solid).
  function toBraille(threshold) {
    const th = threshold === undefined ? 0.18 : threshold;
    const cols = pw >> 1, rows = ph >> 2;
    const out = [];
    for (let cy = 0; cy < rows; cy++) {
      let lineStr = '';
      for (let cx = 0; cx < cols; cx++) {
        let mask = 0;
        for (let px = 0; px < 2; px++) {
          for (let py = 0; py < 4; py++) {
            const v = buf[(cy * 4 + py) * pw + (cx * 2 + px)];
            if (v > th) mask |= DOT[px][py];
          }
        }
        lineStr += String.fromCharCode(0x2800 + mask);
      }
      out.push(lineStr);
    }
    return out.join('\n');
  }

  return {
    pw, ph,
    clear, set, splat, line, fillEllipse, strokeEllipse, toBraille,
    get: (x, y) => buf[y * pw + x]
  };
}

module.exports = { createBrailleCanvas };
