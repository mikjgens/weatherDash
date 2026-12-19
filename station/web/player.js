import { station, connect, bulletin, speech } from './source.js';
import { createLake } from './lake.js';

const board = document.querySelector('#board');
const status = document.querySelector('#status');
const ctx = board.getContext('2d', { alpha: false });
const data = await station();
const palette = data.colors.map(([r,g,b]) => 'rgb(' + [r,g,b] + ')');
const cyan = '#51e9ed', pink = '#ff7bb9', white = '#eef9fa', dim = '#96afbc', violet = '#aa88ff';
const W = 9, H = 18;
const grid = document.createElement('canvas');
grid.width = board.width;
grid.height = board.height;
const cells = grid.getContext('2d', { alpha: false });
for (const c of [ctx, cells]) {
  c.font = '15px "DejaVu Sans Mono",monospace';
  c.textBaseline = 'middle';
}
function print(x, y, text, color = white) {
  ctx.fillStyle = color;
  Array.from(text).forEach((ch,i) => ctx.fillText(ch, (x+i)*W, (y+.5)*H, W));
}
function rect(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x*W, y*H, w*W, h*H);
}

// Rasterize the terminal's half blocks and braille dots on exact pixel boundaries.
function glyph(x,y,ch) {
  const code = ch.codePointAt(0);
  if (code >= 0x2800 && code <= 0x28ff) {
    [1,8,2,16,4,32,64,128].forEach((bit,i) => {
      if (code & bit) cells.fillRect(x+1+4*(i%2), y+1+4*(i>>1), 3, 3);
    });
  } else if (ch === '▀') cells.fillRect(x,y,W,9);
  else if (code >= 0x2581 && code <= 0x2588) {
    const h = Math.round(H*(code-0x2580)/8);
    cells.fillRect(x,y+H-h,W,h);
  } else if (ch === '│') cells.fillRect(x+4,y,1,H);
  else if (ch === '─') cells.fillRect(x,y+9,W,1);
  else if (ch !== ' ') cells.fillText(ch,x,y+H/2,W);
}
const lake = createLake();
// Pixel bounds inside the terminal's sky border, above the conditions row.
const lakeBounds = [73*W, 12*H, 22*W, 26*H];
function insideLake(x,y) {
  const [left,top,w,h] = lakeBounds;
  return x>=left && x<left+w && y>=top && y<top+h;
}
let sky;
connect(rows => {
  status.textContent = '';
  for (const [row,runs] of Object.entries(rows)) {
    let x = 0;
    const y = Number(row)*H;
    for (let i=0; i<runs.length; i+=2) {
      const attr = runs[i], chars = Array.from(runs[i+1]);
      cells.fillStyle = palette[attr & 511] || 'black';
      cells.fillRect(x,y,W*chars.length,H);
      cells.fillStyle = palette[(attr>>9)&511] || white;
      for (const ch of chars) { glyph(x,y,ch); x+=W; }
    }
  }
}, scene => { sky = scene; }, () => {
  status.textContent = 'UPLINK LOST · DATA STALE · RETRYING';
});

// Portrait uses crops from the master, so it cannot drift into a second design.
const portrait = matchMedia('(max-aspect-ratio: 6/5)');
const panels = [
  [0,0,71,10,'Radio'], [72,11,70,28,'Sky and bulletin'], [0,10,72,29,'Florida forecast'],
  [141,10,72,16,'Telemetry'], [141,25,72,14,'Airspace'], [159,39,54,16,'NWS alerts'],
  [71,0,63,10,'Markets'], [133,0,80,10,'Clocks'], [27,39,89,16,'Seismic activity'],
  [115,39,45,16,'Earthquakes'], [0,39,28,16,'Station log']
].map(([x,y,w,h,label]) => {
  const panel = document.createElement('canvas');
  panel.width = w*W;
  panel.height = h*H;
  panel.setAttribute('aria-label',label);
  document.querySelector('#panels').append(panel);
  if (label === 'Sky and bulletin') {
    panel.onclick = e => {
      const px = x*W + e.offsetX*panel.width/panel.clientWidth;
      const py = y*H + e.offsetY*panel.height/panel.clientHeight;
      if (insideLake(px,py)) lake.greet();
    };
  }
  return () => panel.getContext('2d').drawImage(board,x*W,y*H,w*W,h*H,0,0,w*W,h*H);
});

const music = new Audio(), voice = new Audio();
let audio, analyser, level, mix, bins;
let track = 0, automatic = true, busy = false, segment = null, notice = '', lastSlot;
const desks = { b:'weather', i:'news', k:'market', t:'total' };
const schedule = ['weather','news','market','weather'];
function sound() {
  if (!audio) {
    audio = new AudioContext();
    mix = audio.createMediaStreamDestination();
    analyser = audio.createAnalyser();
    analyser.fftSize = 2048;
    // Smoothing applies per reading. At 30 readings a second this keeps the
    // bars' rise and fall as gentle as the default was at ten.
    analyser.smoothingTimeConstant = .93;
    bins = new Uint8Array(analyser.frequencyBinCount);
    level = audio.createGain();
    const master = audio.createDynamicsCompressor();
    master.connect(audio.destination);
    master.connect(mix);
    audio.createMediaElementSource(music).connect(analyser).connect(level).connect(master);
    audio.createMediaElementSource(voice).connect(master);
  }
  return audio.resume();
}
function message(text) {
  notice = text;
  setTimeout(() => { if (notice === text) notice = ''; }, 5000);
}
function play(index) {
  if (index !== undefined || !music.src) {
    track = (index ?? track) % data.tracks.length;
    music.src = '/music/' + track;
  }
  return music.play().catch(() => message('PRESS PLAY TO ENABLE AUDIO'));
}
music.onended = () => play(track+1);
async function report(desk) {
  if (busy) { voice.muted = !voice.muted; return; }
  busy = true;
  voice.muted = false;
  try {
    const list = await bulletin(desk);
    if (!list.length) return message(desk.toUpperCase()+' FEED UNAVAILABLE');
    for (const item of list) {
      const url = URL.createObjectURL(await speech(item));
      try {
        voice.src = url;
        level.gain.setTargetAtTime(.14,audio.currentTime,.18);
        await new Promise((resolve,reject) => {
          voice.onended = resolve;
          voice.onerror = reject;
          voice.play().then(() => { segment = item; },reject);
        });
      } finally {
        URL.revokeObjectURL(url);
        segment = null;
      }
    }
  } catch { message('VOICE LINK UNAVAILABLE'); }
  finally {
    level.gain.setTargetAtTime(1,audio.currentTime,.3);
    busy = false;
  }
}
// Eastern and UTC quarter-hour boundaries coincide, including on DST changes.
function checkSchedule() {
  const slot = Math.floor(Date.now()/900000);
  if (lastSlot !== undefined && slot !== lastSlot && automatic && !music.paused && !busy) {
    report(schedule[slot%4]);
  }
  lastSlot = slot;
}

function clock(t) {
  t = Math.floor(t||0);
  return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
}
function radio() {
  rect(0,0,71,10,'black');
  rect(0,0.5,71,1/H,cyan);
  rect(.5,.5,1/W,10,cyan);
  rect(1,0,23,1,'black');
  print(2,0,'LAKE COUNTY / RADIO',cyan);
  print(2,1,music.paused?'○ STANDBY':'● PLAYING',music.paused?dim:pink);
  print(14,1,data.tracks[track].toUpperCase(),white);
  print(55,1,clock(music.currentTime)+' / '+clock(music.duration),cyan);
  print(2,2,'MIKEL JORGENSEN  //  WEATHERDASH ORIGINALS',dim);
  print(57,2,'STEREO  48K',violet);
  if (analyser) analyser.getByteFrequencyData(bins);
  for (let i=0;i<67;i++) {
    const k = Math.floor(2*Math.pow(400,i/67));
    const value = bins ? bins[k]/255 : 0;
    const size = Math.round(value*32);
    ctx.fillStyle = i<43 ? violet : pink;
    ctx.fillRect((i+2)*W,7*H-size*2-1,8,size*2+1);
  }
  rect(2,7.3,67,.12,'#203347');
  rect(2,7.3,67*(music.currentTime/music.duration||0),.12,cyan);
  print(2,8,'NEXT  /  '+data.tracks[(track+1)%data.tracks.length].toUpperCase(),cyan);
  print(2,9,notice || (music.paused?'[P] TUNE IN  ·  PRESS PLAY FOR MUSIC + SCHEDULED REPORTS':
    'ON THE QUARTER HOUR   /   :00 WX   :15 NEWS   :30 MARKETS   :45 WX'),notice?pink:white);
}
function transcript() {
  if (!segment) return;
  const {text,speaker,title} = segment;
  const count = Math.ceil(text.length * Math.min(1,voice.currentTime/(voice.duration||Infinity)));
  rect(95,12,46,26,'black');
  print(96,13,(voice.muted?'MUTED':'● ON AIR')+'   /   '+speaker.toUpperCase(),pink);
  print(96,14,title,cyan);
  const lines = [''];
  for (const word of text.slice(0,count).split(/\s+/)) {
    if (lines.at(-1).length+word.length>42) lines.push('');
    lines[lines.length-1] += word+' ';
  }
  lines.slice(-20).forEach((s,i) => print(96,16+i,s.slice(0,43),white));
  print(96,37,clock(voice.currentTime)+'  /  '+clock(voice.duration)+'     [B] MUTE',cyan);
}

let recorder;
function record() {
  if (recorder?.state === 'recording') return recorder.stop();
  if (!window.MediaRecorder || !board.captureStream) return message('RECORDING UNAVAILABLE');
  const stream = board.captureStream(10);
  stream.addTrack(mix.stream.getAudioTracks()[0]);
  const chunks = [];
  recorder = new MediaRecorder(stream, {videoBitsPerSecond: 5500000});
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onstop = () => {
    stream.getVideoTracks()[0].stop();
    const file = document.createElement('a');
    file.href = URL.createObjectURL(new Blob(chunks,{type:chunks[0].type}));
    file.download = 'weatherDash.' + (chunks[0].type.includes('mp4')?'mp4':'webm');
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href),30000);
  };
  recorder.start(1000);
  const take = recorder;
  setTimeout(() => { if (take.state === 'recording') take.stop(); },600000);
}
const buttons = { p:'PLAY', n:'NEXT', b:'WEATHER', i:'NEWS', k:'MARKET', t:'TOTAL', c:'AUTO', f:'FULL' };
const mobile = {};
for (const [key,label] of Object.entries(buttons)) {
  const el = document.createElement('button');
  el.textContent = label;
  el.onclick = () => command(key);
  document.querySelector('nav').append(el);
  mobile[key] = el;
}
function command(key) {
  if (key === 'f') {
    if (portrait.matches) {
      document.body.classList.toggle('wide');
      window.scrollTo(0,0);
    } else if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
    return;
  }
  if (!(key in buttons) && !['v','o','r'].includes(key)) return;
  sound();
  if (key in desks) report(desks[key]);
  if (key==='p') music.paused ? play() : music.pause();
  if (key==='o') music.pause();
  if (key==='n') play(track+1);
  if (key==='r') play(track+1+Math.floor(Math.random()*(data.tracks.length-1)));
  if (key==='c') automatic = !automatic;
  if (key==='v') record();
}
document.addEventListener('keydown',e => {
  if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) command(e.key.toLowerCase());
});
const controls = [...Object.keys(buttons),'v'];
board.onclick = e => {
  const x = e.offsetX / board.clientWidth, y = e.offsetY / board.clientHeight;
  if (insideLake(x*board.width,y*board.height)) lake.greet();
  else if (y>55/60) command(controls[Math.floor(x*controls.length)]);
  else if (x<1/3 && y<.18) command('p');
};
function draw() {
  ctx.drawImage(grid,0,0);
  // Leave the terminal border and conditions row in place. Render once for
  // the master recording and all portrait crops.
  if (sky) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(lake.frame(sky, performance.now()/1000), ...lakeBounds);
  }
  radio();
  transcript();
  const labels = {...buttons,p:music.paused?'PLAY':'PAUSE', c:automatic?'AUTO ON':'AUTO OFF',
    v:recorder?.state==='recording'?'STOP REC':'RECORD'};
  labels.f = document.body.classList.contains('wide') ? 'STACK' : 'FULL';
  for (const key of ['p','c','f']) {
    if (mobile[key].textContent !== labels[key]) mobile[key].textContent = labels[key];
  }
  rect(0,55,214,5,'#051417');
  rect(0,55,214,1.5,cyan);
  print(2,55.25,'weatherDash   //   CLERMONT, FLORIDA     +     28.54 N   81.76 W      ·      EASTERN TIME', 'black');
  print(141,55.25,'WEATHER BY OPEN-METEO     /     MIKEL JORGENSEN    ·    2026','black');
  controls.forEach((key,i) => {
    const x = Math.floor(213*i/controls.length)+5;
    print(x,57.75,'['+key.toUpperCase()+']',i===8?pink:cyan);
    print(x+4,57.75,labels[key],white);
  });
  if (status.textContent) { rect(0,55,213,1.5,'#ffd458'); print(2,55.25,status.textContent,'black'); }
  if (portrait.matches && !document.body.classList.contains('wide')) panels.forEach(paint => paint());
}
// Paint in step with the display, capped near 30 frames a second, so the lake,
// spectrum and transcript glide instead of stepping. The painters read the
// clock or live state, so the frame rate does not change their speed.
let painted = 0;
function tick(now) {
  requestAnimationFrame(tick);
  if (now - painted < 30) return;
  painted = now;
  draw();
}
requestAnimationFrame(tick);
// Reports stay on a timer: animation frames stop while a tab is hidden.
setInterval(checkSchedule,1000);
