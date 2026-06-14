// avatarVisualizers.js — the library of braille visualizers for the SIGNAL CORE
// avatar. Each is a factory returning { draw(cv, frame, opts) } so it can hold
// its own state (particle positions, trail buffers, blink timers). All draw onto
// a brailleCanvas scaled to whatever size the box is, so they fill the space.
//
//   IDLE modes (number keys cycle them): torus, orbit, helix, warp, swarm
//   TALKING: face(character, talkAmp) — a real per-anchor talking head
//
// opts may carry live data ({ weather, market, ... }) so a visualizer can be
// subtly data-influenced (storms make motion violent, etc.) without a gimmicky
// readout. Cool first, data second.

// ----- IDLE: spinning 3D torus (donut.c, ported) ----------------------------
function makeTorus() {
  let A = 0, B = 0;
  return {
    name: 'TORUS', threshold: 0.12, color: 'yellow',
    draw(cv, frame, opts) {
      const PW = cv.pw, PH = cv.ph;
      const spin = 0.035 + (opts && opts.energy ? opts.energy * 0.05 : 0);
      A += spin; B += spin * 0.5;
      cv.clear();
      const R1 = PW * 0.11, R2 = PW * 0.30, K2 = PW * 1.7;
      const K1 = PW * K2 * 0.55 / (R1 + R2);
      const zbuf = new Float32Array(PW * PH);
      const cA = Math.cos(A), sA = Math.sin(A), cB = Math.cos(B), sB = Math.sin(B);
      for (let th = 0; th < 6.2832; th += 0.045) {
        const ct = Math.cos(th), st = Math.sin(th);
        for (let ph = 0; ph < 6.2832; ph += 0.012) {
          const cp = Math.cos(ph), sp = Math.sin(ph);
          const ox = R2 + R1 * ct, oy = R1 * st;
          const z = ox * (cB * cp + sA * sB * sp) + oy * (-cA * sB), ooz = 1 / (z + K2);
          const xp = (PW / 2 + K1 * ooz * (ox * (-sB * cp + sA * cB * sp) + oy * cA * cB)) | 0;
          const yp = (PH / 2 - K1 * ooz * (ox * (cA * sp) + oy * sA)) | 0;
          if (xp < 0 || xp >= PW || yp < 0 || yp >= PH) continue;
          const i = yp * PW + xp;
          if (ooz > zbuf[i]) {
            zbuf[i] = ooz;
            const L = cp * ct * sB - cA * cp * st + sA * sp + cB * (cA * st - sA * cp * ct);
            if (L > 0) cv.set(xp, yp, 0.32 + L * 0.68);
          }
        }
      }
    }
  };
}

// ----- IDLE: orbiting solar system with fading trails -----------------------
function makeOrbit() {
  let parts = null, trail = null, t = 0;
  return {
    name: 'ORBIT', threshold: 0.12, color: 'cyan',
    draw(cv, frame, opts) {
      const PW = cv.pw, PH = cv.ph;
      if (!parts || trail.length !== PW * PH) {
        trail = new Float32Array(PW * PH);
        parts = [];
        for (let i = 0; i < 11; i++) parts.push({ a: i / 11 * 6.2832, r: (0.12 + (i / 11) * 0.34) * Math.min(PW, PH), s: 0.5 + (i % 4) * 0.35 });
      }
      const speed = 0.03 + (opts && opts.energy ? opts.energy * 0.05 : 0);
      t += speed;
      for (let k = 0; k < trail.length; k++) trail[k] *= 0.9; // fade
      cv.clear();
      const cx = PW / 2, cy = PH / 2;
      cv.splat(cx | 0, cy | 0, 1, 2); // central star
      for (const p of parts) {
        p.a += p.s * speed;
        const px = cx + Math.cos(p.a) * p.r, py = cy + Math.sin(p.a) * p.r * 0.62; // elliptical
        const idx = (py | 0) * PW + (px | 0);
        if (idx >= 0 && idx < trail.length) trail[idx] = 1;
        cv.splat(px | 0, py | 0, 1, 1);
      }
      for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) { const v = trail[y * PW + x]; if (v > 0.12) cv.set(x, y, v); }
    }
  };
}

// ----- IDLE: rotating DNA double helix --------------------------------------
function makeHelix() {
  let t = 0;
  return {
    name: 'HELIX', threshold: 0.30, color: 'magenta',
    draw(cv, frame, opts) {
      const PW = cv.pw, PH = cv.ph;
      t += 0.07 + (opts && opts.energy ? opts.energy * 0.06 : 0);
      cv.clear();
      const cx = PW / 2;
      for (let y = 0; y < PH; y++) {
        const ph = (y / PH) * Math.PI * 6 + t;
        const amp = PW * 0.30 + Math.sin(ph * 0.2 + t * 0.5) * PW * 0.06;
        const x1 = cx + Math.cos(ph) * amp, x2 = cx + Math.cos(ph + Math.PI) * amp;
        const d1 = (Math.sin(ph) + 1) / 2, d2 = (Math.sin(ph + Math.PI) + 1) / 2;
        cv.splat(x1 | 0, y, 0.5 + d1 * 0.5, 1);
        cv.splat(x2 | 0, y, 0.5 + d2 * 0.5, 1);
        if (y % 4 === 0) cv.line(x1, y, x2, y, 0.4); // rungs
      }
    }
  };
}

// ----- IDLE: warp starfield -------------------------------------------------
function makeWarp() {
  let stars = null;
  return {
    name: 'WARP', threshold: 0.20, color: 'blue',
    draw(cv, frame, opts) {
      const PW = cv.pw, PH = cv.ph;
      if (!stars) stars = Array.from({ length: 150 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
      const speed = 0.012 + (opts && opts.energy ? opts.energy * 0.02 : 0);
      cv.clear();
      const cx = PW / 2, cy = PH / 2;
      for (const s of stars) {
        s.z -= speed;
        if (s.z <= 0.02) { s.x = Math.random() * 2 - 1; s.y = Math.random() * 2 - 1; s.z = 1; }
        const px = cx + (s.x / s.z) * cx, py = cy + (s.y / s.z) * cy;
        cv.splat(px | 0, py | 0, Math.min(1, (1 - s.z) * 1.2), (1 - s.z) > 0.7 ? 1 : 0);
      }
    }
  };
}

// ----- IDLE: living swarm (boids) -------------------------------------------
function makeSwarm() {
  let boids = null;
  return {
    name: 'SWARM', threshold: 0.20, color: 'green',
    draw(cv, frame, opts) {
      const PW = cv.pw, PH = cv.ph;
      if (!boids) boids = Array.from({ length: 34 }, () => ({ x: Math.random() * PW, y: Math.random() * PH, vx: Math.random() - 0.5, vy: Math.random() - 0.5 }));
      const energy = opts && opts.energy ? opts.energy : 0.2;
      cv.clear();
      const cx = PW / 2, cy = PH / 2;
      for (const b of boids) {
        let ax = 0, ay = 0, n = 0, sx = 0, sy = 0;
        for (const o of boids) {
          if (o === b) continue;
          const dx = o.x - b.x, dy = o.y - b.y, d2 = dx * dx + dy * dy;
          if (d2 < 90) { ax += o.vx; ay += o.vy; sx += dx; sy += dy; n++; }
          if (d2 < 14 && d2 > 0) { b.vx -= dx / d2; b.vy -= dy / d2; } // separation
        }
        if (n) { b.vx += (ax / n - b.vx) * 0.05 + (sx / n) * 0.0008; b.vy += (ay / n - b.vy) * 0.05 + (sy / n) * 0.0008; }
        b.vx += (cx - b.x) * 0.0009; b.vy += (cy - b.y) * 0.0009; // cohesion to centre
        const sp = Math.hypot(b.vx, b.vy) || 1, max = 0.7 + energy * 1.5;
        b.vx = b.vx / sp * max; b.vy = b.vy / sp * max;
        b.x += b.vx; b.y += b.vy;
        if (b.x < 0) b.x += PW; if (b.x >= PW) b.x -= PW;
        if (b.y < 0) b.y += PH; if (b.y >= PH) b.y -= PH;
        cv.splat(b.x | 0, b.y | 0, 1, 1);
      }
    }
  };
}

// ----- TALKING: the AI core ("the signal IS the AI") ------------------------
// NOT a human face — a full-panel wall of braille: a central core that breathes
// with the voice, concentric energy rings that pulse with the speech envelope,
// rotating spokes, over a churning data weave that fills the whole panel. The
// host tints it to the speaking anchor's color. Reads as a real AI vocalizing.
function makeCore() {
  return {
    name: 'CORE', threshold: 0.55,
    draw(cv, frame, opts) {
      const talk = opts && typeof opts.talk === 'number' ? opts.talk : 0;
      const PW = cv.pw, PH = cv.ph, cx = PW / 2, cy = PH / 2, t = frame * 0.18;
      cv.clear();
      for (let y = 0; y < PH; y++) {
        const dy = (y - cy) / (PH * 0.5);
        for (let x = 0; x < PW; x++) {
          const dx = (x - cx) / (PW * 0.5);
          const dist = Math.sqrt(dx * dx + dy * dy), ang = Math.atan2(dy, dx);
          // churning data weave — fills the whole panel
          let v = 0.30 + 0.20 * Math.sin(dist * 9 - t * 2 + Math.sin(ang * 3 + t));
          // slow rotating spokes
          v += 0.28 * Math.max(0, Math.sin(ang * 6 + t * 1.5));
          // expanding energy rings, intensity driven by the speech envelope
          v += talk * 0.7 * Math.max(0, Math.sin(dist * 13 - t * 4));
          // central core that breathes with the voice
          const coreR = 0.10 + talk * 0.16;
          if (dist < coreR) v = 1; else if (dist < coreR + 0.04) v = Math.max(v, 0.85);
          cv.set(x, y, v);
        }
      }
    }
  };
}

const IDLE_FACTORIES = [makeTorus, makeOrbit, makeHelix, makeWarp, makeSwarm];

module.exports = { IDLE_FACTORIES, makeCore };
