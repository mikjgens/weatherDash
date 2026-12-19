const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const synthesize = require('./speech');
const terminal = require('./terminal')();
const store = require('../../core/store');
const { classify } = require('../../ui/weatherSceneModule');
const music = path.resolve(__dirname, '../../music');
const tracks = fs.readdirSync(music).filter(name => name.endsWith('.mp3')).sort();
const clients = new Set();
const clips = new Map();
const port = Number(process.env.PORT || 8787);
let previous = [];
setInterval(() => {
  if (!clients.size) return;
  const rows = terminal.rows();
  const weather = store.getSignals().weather;
  const sky = JSON.stringify({ ...classify(weather), wind: weather?.windMph || 0 });
  const delta = rows.map((row, y) => row === previous[y] ? null : [y, row]).filter(Boolean);
  previous = rows;
  for (const res of clients) {
    if (res.writableNeedDrain) { res.resetFrame = true; continue; }
    if (sky !== res.lastSky) {
      res.write('event: sky\ndata: ' + sky + '\n\n');
      res.lastSky = sky;
    }
    const changed = res.resetFrame ? rows.map((row, y) => [y, row]) : delta;
    res.resetFrame = false;
    res.write('data: {' + changed.map(([y, row]) => '"' + y + '":' + row).join(',') + '}\n\n');
  }
}, 125);

function track(req, res, file) {
  const size = fs.statSync(file).size;
  let start = 0, end = size - 1;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (m) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(end, Number(m[2]));
    }
    if (!m || start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'audio/mpeg', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes'
  });
  const input = fs.createReadStream(file, { start, end });
  res.on('close', () => input.destroy());
  input.on('error', () => res.destroy()).pipe(res);
}

function script(desk) {
  const slot = Math.floor(Date.now() / 900000);
  return terminal.bulletin(desk, slot).map(({ title, text, speaker }) => {
    const id = crypto.createHash('sha256').update(speaker + text).digest('hex');
    if (!clips.has(id)) {
      if (clips.size >= 32) clips.delete(clips.keys().next().value);
      clips.set(id, { speaker, text });
    }
    return { title, text, speaker, url: '/speech/' + id };
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url;
  const json = data => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  try {
    if (url === '/' || url === '/player.js' || url === '/lake.js' || url === '/source.js') {
      res.setHeader('Content-Type', url === '/' ? 'text/html; charset=utf-8' : 'text/javascript');
      return res.end(fs.readFileSync(path.join(__dirname, url === '/' ? 'index.html' : url.slice(1))));
    }
    if (url === '/station') return json({
      colors: require('blessed/lib/colors').vcolors,
      tracks: tracks.map(name => name.split(' - Mikel Jorgensen')[0])
    });
    if (url === '/frames') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
      res.resetFrame = true;
      clients.add(res);
      res.on('close', () => clients.delete(res));
      return;
    }
    if (/^\/music\/\d+$/.test(url)) {
      const name = tracks[Number(url.slice(7))];
      if (name) return track(req, res, path.join(music, name));
    }
    if (/^\/desk\/(weather|market|news|total)$/.test(url)) return json(script(url.slice(6)));
    const clip = url.startsWith('/speech/') && clips.get(url.slice(8));
    if (clip) {
      clip.audio ||= synthesize(clip).catch(err => { clip.audio = null; throw err; });
      const bytes = await clip.audio;
      return res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': bytes.length }).end(bytes);
    }
    res.writeHead(404).end();
  } catch (error) {
    console.error(error.message);
    res.writeHead(503).end();
  }
});
server.listen(port, '127.0.0.1', () => console.log('weatherDash web on port ' + server.address().port));
module.exports = server;
