// =========================================================
// RADIO MODULE (radioModule.js)
// Stable VLC playback + safe visual improvements
// Adds: play/resume, pause, next, random, manual auto-next
// =========================================================

const blessed = require('blessed');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function createRadio(grid, screen, logBox) {
  const radioBox = grid.set(0, 0, 2, 4, blessed.box, {
    label: ' RADIO (SECURE) ',
    border: { type: 'line' },
    tags: true,
    style: { fg: 'white', border: { fg: 'cyan' }, bg: 'black' },
    content: '\n TRK: INITIALIZING...\n STS: BOOTING\n [P] PLAY  [N] NEXT'
  });

  const musicDir = path.join(__dirname, '..', 'music');
  const vlcPath = '/Applications/VLC.app/Contents/MacOS/VLC';

  // VLC rc volume scale is 0-256 (256 = 100%). Normal playback sits at 180;
  // a broadcast ducks it down to a soft bed so the anchors are heard over it.
  const NORMAL_VOLUME = 180;
  const DUCK_VOLUME = 55;

  let playlist = [];
  let currentTrackIndex = 0;
  let isPlaying = false;
  let isPaused = false;
  let vlcProcess = null;
  let hasStartedPlayback = false;

  let marqueeOffset = 0;
  let signalTick = 0;

  let currentTimeSec = 0;
  let currentLengthSec = 0;
  let awaitingTimeReply = false;
  let awaitingLengthReply = false;
  let autoNextLock = false;

  function safeBaseName(fileName) {
    return String(fileName || '')
      .replace(/\.(mp3|wav|mid)$/i, '')
      .trim();
  }

  function getCurrentTrackName() {
    if (!playlist.length) return 'NO MEDIA';
    return safeBaseName(playlist[currentTrackIndex]);
  }

  function getNextTrackName() {
    if (playlist.length < 2) return '---';
    const nextIndex = (currentTrackIndex + 1) % playlist.length;
    return safeBaseName(playlist[nextIndex]);
  }

  function getLaterTrackName() {
    if (playlist.length < 3) return '---';
    const laterIndex = (currentTrackIndex + 2) % playlist.length;
    return safeBaseName(playlist[laterIndex]);
  }

  function fitLine(text, width) {
    const clean = String(text || '');
    if (clean.length <= width) return clean.padEnd(width, ' ');
    return clean.slice(0, width);
  }

  function getMarqueeText(text, width) {
    const clean = String(text || '');
    if (clean.length <= width) return clean.padEnd(width, ' ');

    const spacer = '   •   ';
    const loop = clean + spacer + clean + spacer;
    const start = marqueeOffset % (clean.length + spacer.length);
    return loop.slice(start, start + width).padEnd(width, ' ');
  }

  function getSignalBars() {
    if (!isPlaying || isPaused) {
      return '{cyan-fg}▁ ▂ ▁ ▂ ▁{/}';
    }

    const patterns = [
      '▁ ▃ ▆ ▄ ▁',
      '▂ ▅ ▇ ▅ ▂',
      '▃ ▆ ▄ ▇ ▃',
      '▅ ▂ ▆ ▃ ▅',
      '▇ ▄ ▂ ▅ ▆',
      '▄ ▇ ▅ ▂ ▄'
    ];

    return '{green-fg}' + patterns[signalTick % patterns.length] + '{/}';
  }

  function formatClock(totalSeconds) {
    const safe = Math.max(0, Number(totalSeconds) || 0);
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function getTimeLine() {
    if (currentLengthSec > 0) {
      return `${formatClock(currentTimeSec)} / ${formatClock(currentLengthSec)}`;
    }
    return '--:-- / --:--';
  }

  function renderState() {
    if (!playlist.length) {
      radioBox.setContent(
        '\n' +
        '   {white-fg}○{/} STANDBY  {cyan-fg}▁ ▂ ▁ ▂ ▁{/}\n' +
        '   {cyan-fg}NOW :{/} NO MEDIA FOUND\n' +
        '   {white-fg}NEXT:{/} ---\n' +
        '   {gray-fg}LATR:{/} ---\n' +
        '   {cyan-fg}TIME:{/} --:-- / --:--\n' +
        '   {white-fg}[P]{/} PLAY  {white-fg}[O]{/} PAUSE  {white-fg}[N]{/} NEXT  {white-fg}[R]{/} RANDOM'
      );
      screen.render();
      return;
    }

    const nowLine = getMarqueeText(getCurrentTrackName(), 38);
    const nextLine = fitLine(getNextTrackName(), 38);
    const laterLine = fitLine(getLaterTrackName(), 38);

    let status = '{yellow-fg}STOPPED{/}';
    if (isPlaying && !isPaused) status = '{green-fg}PLAYING{/}';
    if (isPlaying && isPaused) status = '{yellow-fg}PAUSED{/}';

    const onAir = (isPlaying && !isPaused) ? '{red-fg}●{/} ON AIR' : '{white-fg}○{/} STANDBY';

    const content =
      '\n' +
      `   ${onAir}  ${getSignalBars()}  {cyan-fg}${status}{/}\n` +
      `   {cyan-fg}NOW :{/} ${nowLine}\n` +
      `   {white-fg}NEXT:{/} ${nextLine}\n` +
      `   {gray-fg}LATR:{/} ${laterLine}\n` +
      `   {cyan-fg}TIME:{/} ${getTimeLine()}\n` +
      `   {white-fg}[P]{/} PLAY  {white-fg}[O]{/} PAUSE  {white-fg}[N]{/} NEXT  {white-fg}[R]{/} RANDOM`;

    radioBox.setContent(content);
    screen.render();
  }

  function loadPlaylist() {
    try {
      if (!fs.existsSync(musicDir)) fs.mkdirSync(musicDir);

      const files = fs.readdirSync(musicDir);
      playlist = files.filter(f =>
        f.toLowerCase().endsWith('.mp3') ||
        f.toLowerCase().endsWith('.wav') ||
        f.toLowerCase().endsWith('.mid')
      );

      if (logBox) logBox.log(`RADIO: FOUND ${playlist.length} TRACKS IN MUSIC FOLDER`);
    } catch (err) {
      if (logBox) logBox.log('RADIO ERROR: FAILED TO READ MUSIC FOLDER');
    }
  }

  function sendVlc(command) {
    if (!vlcProcess || !vlcProcess.stdin) return;
    vlcProcess.stdin.write(command + '\n');
  }

  function resetTrackTimers() {
    currentTimeSec = 0;
    currentLengthSec = 0;
    awaitingTimeReply = false;
    awaitingLengthReply = false;
  }

  function initPlayer() {
    if (!fs.existsSync(vlcPath)) {
      radioBox.setContent('\n FATAL ERROR\n VLC NOT FOUND\n brew install --cask vlc');
      if (logBox) logBox.log('RADIO FATAL: VLC NOT INSTALLED');
      screen.render();
      return;
    }

    vlcProcess = spawn(vlcPath, ['-I', 'rc', '--no-video', '--quiet'], {
      stdio: ['pipe', 'pipe', 'ignore']
    });

    vlcProcess.on('error', () => {
      if (logBox) logBox.log('RADIO FATAL: VLC DAEMON FAILED TO START');
    });

    vlcProcess.stdout.on('data', (chunk) => {
      const text = String(chunk);
      const lines = text.split(/\r?\n/);

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (awaitingTimeReply && /^\d+$/.test(line)) {
          currentTimeSec = Number(line);
          awaitingTimeReply = false;
          continue;
        }

        if (awaitingLengthReply && /^\d+$/.test(line)) {
          currentLengthSec = Number(line);
          awaitingLengthReply = false;
          continue;
        }
      }
    });

    setTimeout(() => {
      sendVlc('volume ' + NORMAL_VOLUME);
      renderState();
    }, 500);
  }

  function playCurrent() {
    if (!vlcProcess || playlist.length === 0) return;

    const filePath = path.join(musicDir, playlist[currentTrackIndex]);

    sendVlc('clear');
    sendVlc('add ' + filePath);

    isPlaying = true;
    isPaused = false;
    hasStartedPlayback = true;
    marqueeOffset = 0;
    autoNextLock = false;
    resetTrackTimers();

    if (logBox) logBox.log('RADIO: NOW PLAYING ' + playlist[currentTrackIndex]);
    renderState();
  }

  function playResume() {
    if (!vlcProcess || playlist.length === 0) return;

    if (!hasStartedPlayback) {
      playCurrent();
      return;
    }

    if (isPaused) {
      sendVlc('pause');
      isPlaying = true;
      isPaused = false;
      if (logBox) logBox.log('RADIO: RESUMED');
      renderState();
    }
  }

  function pauseOnly() {
    if (!vlcProcess || playlist.length === 0) return;
    if (!isPlaying || isPaused) return;

    sendVlc('pause');
    isPaused = true;
    isPlaying = true;

    if (logBox) logBox.log('RADIO: PAUSED');
    renderState();
  }

  function nextTrack() {
    if (playlist.length === 0) return;

    currentTrackIndex = (currentTrackIndex + 1) % playlist.length;
    marqueeOffset = 0;
    autoNextLock = true;

    if (logBox) logBox.log('RADIO: SKIPPING TO NEXT TRACK');
    playCurrent();

    setTimeout(() => {
      autoNextLock = false;
    }, 1500);
  }

  function randomTrack() {
    if (playlist.length === 0) return;

    if (playlist.length === 1) {
      playCurrent();
      return;
    }

    let randomIndex = currentTrackIndex;
    while (randomIndex === currentTrackIndex) {
      randomIndex = Math.floor(Math.random() * playlist.length);
    }

    currentTrackIndex = randomIndex;
    marqueeOffset = 0;
    autoNextLock = true;

    if (logBox) logBox.log('RADIO: RANDOM TRACK SELECTED');
    playCurrent();

    setTimeout(() => {
      autoNextLock = false;
    }, 1500);
  }

  function pollTrackProgress() {
    if (!vlcProcess || !hasStartedPlayback || !isPlaying || isPaused) return;

    awaitingTimeReply = true;
    awaitingLengthReply = true;

    sendVlc('get_time');
    sendVlc('get_length');
  }

  function maybeAutoNext() {
    if (!isPlaying || isPaused) return;
    if (autoNextLock) return;
    if (currentLengthSec <= 0) return;
    if (currentTimeSec <= 0) return;

    const remaining = currentLengthSec - currentTimeSec;

    if (remaining <= 1) {
      autoNextLock = true;

      if (logBox) logBox.log('RADIO: TRACK ENDED - AUTO NEXT');

      setTimeout(() => {
        currentTrackIndex = (currentTrackIndex + 1) % playlist.length;
        playCurrent();

        setTimeout(() => {
          autoNextLock = false;
        }, 1500);
      }, 300);
    }
  }

  screen.key(['p', 'P'], () => {
    playResume();
  });

  screen.key(['o', 'O'], () => {
    pauseOnly();
  });

  screen.key(['n', 'N'], () => {
    nextTrack();
  });

  screen.key(['r', 'R'], () => {
    randomTrack();
  });

  screen.key(['escape', 'C-c', 'q'], () => {
    if (vlcProcess) vlcProcess.kill();
  });

  setInterval(() => {
    if (isPlaying && !isPaused) {
      marqueeOffset += 1;
    }
    signalTick += 1;
    renderState();
  }, 250);

  setInterval(() => {
    pollTrackProgress();
  }, 1000);

  setInterval(() => {
    maybeAutoNext();
  }, 800);

loadPlaylist();
  initPlayer();

  // Let a spoken broadcast DUCK the music — lower its volume so the anchors talk
  // over a soft musical bed (radio-DJ style), then bring it back up. The music
  // keeps playing the whole time; we never pause it. Only restores if WE ducked,
  // and not if the user has the radio paused/stopped.
  let duckActive = false;
  function duckForBroadcast() {
    if (isPlaying && !isPaused) {
      duckActive = true;
      sendVlc('volume ' + DUCK_VOLUME);
      if (logBox) logBox.log('RADIO: DUCKED UNDER BROADCAST');
    } else {
      duckActive = false;
    }
  }
  function unduckAfterBroadcast() {
    if (duckActive) {
      duckActive = false;
      sendVlc('volume ' + NORMAL_VOLUME);
      if (logBox) logBox.log('RADIO: VOLUME RESTORED');
    }
  }

  return {
    playCurrent: playCurrent, // This allows app.js to trigger playback
    duckForBroadcast: duckForBroadcast,
    unduckAfterBroadcast: unduckAfterBroadcast
  };
}

module.exports = { createRadio };