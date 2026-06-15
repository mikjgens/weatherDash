// generate_icon.js — build the macOS app icon SVG from the project's OWN assets.
// A dark "command console" tile (rounded square, cyan frame, faint scanlines,
// corner ticks) with the real Florida silhouette (data/florida_geo.json) drawn
// as a glowing thermal field, and a magenta crosshair on home-base Clermont.
//
//   node scripts/generate_icon.js   ->  /tmp/wd_icon/icon.svg  (1024x1024)
// then rasterize + iconutil to AppIcon.icns (see the shell steps that follow).

const fs = require('fs');
const path = require('path');

const S = 1024;
const geo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'florida_geo.json'), 'utf8'));

// --- collect outer rings of every polygon -----------------------------------
const rings = [];
for (const f of (geo.features || [geo])) {
  const gm = f.geometry || f;
  if (gm.type === 'Polygon') rings.push(gm.coordinates[0]);
  else if (gm.type === 'MultiPolygon') gm.coordinates.forEach(poly => rings.push(poly[0]));
}

// --- projection (aspect-corrected, centred, flipped) ------------------------
let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
for (const r of rings) for (const [lon, lat] of r) {
  if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
  if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
}
const midLat = (minLat + maxLat) / 2;
const kx = Math.cos(midLat * Math.PI / 180);
const projW = (maxLon - minLon) * kx;
const projH = (maxLat - minLat);
const TARGET = 660;                       // Florida fills ~64% of the tile
const scale = TARGET / Math.max(projW, projH);
const drawW = projW * scale, drawH = projH * scale;
const ox = (S - drawW) / 2;
const oy = (S - drawH) / 2 - 6;           // nudge up a hair, optically centred
function project(lon, lat) {
  return [ ox + (lon - minLon) * kx * scale, oy + (maxLat - lat) * scale ];
}
function ringPath(r) {
  return r.map(([lon, lat], i) => {
    const [x, y] = project(lon, lat);
    return (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ') + ' Z';
}
const flPath = rings.map(ringPath).join(' ');
const [clx, cly] = project(-81.77, 28.55); // Clermont (home base)

// --- faint scanlines --------------------------------------------------------
let scan = '';
for (let y = 70; y < 960; y += 22) scan += `<line x1="64" y1="${y}" x2="960" y2="${y}"/>`;

// --- corner tick marks (tactical) -------------------------------------------
function tick(x, y, dx, dy) {
  return `<path d="M ${x} ${y + dy * 46} L ${x} ${y} L ${x + dx * 46} ${y}"/>`;
}
const ticks = tick(150, 150, 1, 1) + tick(874, 150, -1, 1) + tick(150, 874, 1, -1) + tick(874, 874, -1, -1);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b141c"/><stop offset="1" stop-color="#04080b"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="44%" r="60%">
      <stop offset="0" stop-color="#0bd0e6" stop-opacity="0.20"/>
      <stop offset="1" stop-color="#0bd0e6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="thermal" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.00" stop-color="#ff3b1f"/>
      <stop offset="0.30" stop-color="#ff9202"/>
      <stop offset="0.55" stop-color="#ffe000"/>
      <stop offset="0.78" stop-color="#38c06a"/>
      <stop offset="1.00" stop-color="#16a6dc"/>
    </linearGradient>
    <clipPath id="tile"><rect x="40" y="40" width="944" height="944" rx="220"/></clipPath>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="14"/>
    </filter>
  </defs>

  <!-- console tile -->
  <rect x="40" y="40" width="944" height="944" rx="220" fill="url(#bg)"/>
  <g clip-path="url(#tile)">
    <rect x="40" y="40" width="944" height="944" fill="url(#glow)"/>
    <g stroke="#16d6ee" stroke-width="2" opacity="0.06">${scan}</g>
    <!-- Florida: cyan halo, then thermal fill -->
    <path d="${flPath}" fill="#16d6ee" opacity="0.55" filter="url(#soft)"/>
    <path d="${flPath}" fill="url(#thermal)" stroke="#bfeeff" stroke-width="2.5" stroke-opacity="0.85"/>
    <!-- Clermont crosshair -->
    <g stroke="#ff36c6" stroke-width="6" stroke-linecap="round">
      <line x1="${clx - 26}" y1="${cly}" x2="${clx + 26}" y2="${cly}"/>
      <line x1="${clx}" y1="${cly - 26}" x2="${clx}" y2="${cly + 26}"/>
    </g>
    <circle cx="${clx}" cy="${cly}" r="15" fill="none" stroke="#ff36c6" stroke-width="5"/>
    <!-- tactical corner ticks -->
    <g stroke="#16d6ee" stroke-width="7" fill="none" opacity="0.85" stroke-linecap="round" stroke-linejoin="round">${ticks}</g>
  </g>
  <!-- frame -->
  <rect x="40" y="40" width="944" height="944" rx="220" fill="none" stroke="#16d6ee" stroke-width="10" opacity="0.9"/>
  <rect x="58" y="58" width="908" height="908" rx="200" fill="none" stroke="#16d6ee" stroke-width="2" opacity="0.25"/>
</svg>`;

fs.mkdirSync('/tmp/wd_icon', { recursive: true });
fs.writeFileSync('/tmp/wd_icon/icon.svg', svg);
console.log('wrote /tmp/wd_icon/icon.svg');
