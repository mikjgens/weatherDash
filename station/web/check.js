// Run against npm run web. No external requests beyond the station's own feeds.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const base = 'http://127.0.0.1:' + (process.env.PORT || 8787);
const get = (url, options) => fetch(base + url, { signal: AbortSignal.timeout(15000), ...options });

test('a new viewer gets the full 213 by 60 terminal', async () => {
  const response = await get('/frames');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let line = '';
  try {
    while (line.split('\n\n').length < 3) {
      const chunk = await reader.read();
      assert.ok(!chunk.done);
      line += chunk.value;
    }
  } finally { await reader.cancel(); }
  const [sky, board] = line.split('\n\n');
  assert.ok(sky.startsWith('event: sky\ndata: '));
  assert.ok(JSON.parse(sky.split('\n')[1].slice(6)).key);
  const rows = JSON.parse(board.slice(6));
  assert.equal(Object.keys(rows).length, 60);
  const text = Object.values(rows).map(row => row.filter((_, i) => i%2).join('')).join('\n');
  for (const panel of ['CLERMONT SKY', 'FL THEATER', 'LIVE TRANSCRIPT', 'MARKET WATCH',
    'SEISMIC ACTIVITY', 'FL WARNING SIREN', 'AIRSPACE', 'LOCAL TELEMETRY', 'GLOBAL UPLINK']) {
    assert.ok(text.includes(panel), panel);
  }
  if (/ALERT GRID\s+(OFFLINE|STALE|CONNECTING)/.test(text)) assert.doesNotMatch(text, /ALL CLEAR/);
});

test('bundled tracks support seeking and reject invalid offsets', async () => {
  const { tracks } = await (await get('/station')).json();
  assert.ok(tracks.length > 0);
  const clip = await get('/music/0', { headers: { Range: 'bytes=64-127' } });
  assert.equal(clip.status, 206);
  assert.equal((await clip.arrayBuffer()).byteLength, 64);
  assert.equal((await get('/music/0', { headers: { Range: 'bytes=200-100' } })).status, 416);
  assert.equal((await get('/music/' + tracks.length)).status, 404);
});

test('only generated report IDs can request audio', async () => {
  assert.equal((await get('/speech/arbitrary-text')).status, 404);
  const synthesize = require('./speech');
  const audio = await synthesize({ speaker: 'alex', text: 'Good evening, Clermont.' });
  assert.ok(audio.length > 1000);
});
