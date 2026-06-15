const blessed = require('blessed');
const createWeatherSceneModule = require('./weatherSceneModule');
const store = require('../core/store');

function createAvatarTranscriptModule(parentBox, screen) {
  const shellBox = blessed.box({
    parent: parentBox,
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    tags: true,
    style: {
      fg: 'white',
      bg: 'black'
    }
  });

  // The left pane is now an always-on LIVE SKY weather scene (replaces the old
  // talking-head + idle-visualizer avatar). It runs autonomously off the weather
  // signal; the setSpeaker/setTalking/reset verbs below are kept as no-ops so the
  // broadcast plumbing is unchanged.
  const avatar = createWeatherSceneModule(shellBox, screen);

  const transcriptBox = blessed.box({
    parent: shellBox,
    top: 0,
    // Overlap the sky pane's right border by one column so dockBorders MERGES the
    // two into a single clean seam. With a plain `left:'34%'` the two borders land
    // on adjacent columns and render as a doubled `││` divider (the "broken pipe"
    // between SKY and TRANSCRIPT); the -1 / +1 offsets make them coincide.
    left: '34%-1',
    width: '66%+1',
    height: '100%',
    tags: true,
    border: { type: 'line' },
    label: ' LIVE TRANSCRIPT ',
    scrollable: true,
    alwaysScroll: true,
    keys: false,
    mouse: false,
    scrollbar: {
      ch: ' ',
      inverse: true
    },
    style: {
      fg: 'white',
      border: { fg: 'cyan' },
      bg: 'black',
      scrollbar: {
        bg: 'cyan'
      }
    },
    content: '{gray-fg}Awaiting voice traffic...{/gray-fg}'
  });

  let typingTimer = null;
  let currentTranscript = '';
  let speechActive = false;
  let broadcasting = false;
  // Handle for endBroadcast's "return to standby" timer. Held so a new broadcast
  // that starts within the 8s window can cancel it — otherwise the STALE timer
  // fires mid-new-brief, blanks the transcript and flips broadcasting=false, so
  // the idle refresher paints the standby board over a live transcript.
  let endTimer = null;
  // True only while live dictation is actively typing — drives the block cursor at
  // the dictation head (the FL telemetry typewriter has one; the transcript didn't).
  let typing = false;

  // When no anchor is on the air, the transcript panel is dead space. Fill it
  // with a live STATION STANDBY board pulled from the signal core, refreshed on
  // a slow timer. Replaced the old static "Awaiting voice traffic..." idle text.
  function buildStandbyBoard() {
    const s = store.getSignals() || {};
    const w = s.weather || {}, m = s.market || {}, q = s.seismic || {}, r = s.radar || {}, n = s.news || {};
    const L = ['{cyan-fg}━━━ STATION STANDBY ━━━{/}', ''];
    if (typeof w.temp === 'number') {
      L.push(`{white-fg}CLERMONT{/}   ${Math.round(w.temp)}°F` +
        (typeof w.feelsLike === 'number' ? `  feels ${Math.round(w.feelsLike)}°` : '') +
        (typeof w.humidity === 'number' ? `  ${Math.round(w.humidity)}% RH` : ''));
    }
    if (typeof w.windMph === 'number') {
      L.push(`{white-fg}WIND{/}       ${Math.round(w.windMph)} mph` +
        (typeof w.cape === 'number' && w.cape >= 1000 ? '   {red-fg}⚡ STORM FUEL{/}' : ''));
    }
    if (m.btc && typeof m.btc.change === 'number') {
      const up = m.btc.change >= 0;
      L.push(`{white-fg}BTC{/}        $${Math.round(m.btc.price).toLocaleString()}  {${up ? 'green' : 'red'}-fg}${up ? '+' : ''}${m.btc.change.toFixed(1)}%{/}`);
    }
    if (m.mover && typeof m.mover.change === 'number') {
      const up = m.mover.change >= 0;
      L.push(`{white-fg}TOP MOVER{/}  ${m.mover.name} {${up ? 'green' : 'red'}-fg}${up ? '+' : ''}${m.mover.change.toFixed(1)}%{/}`);
    }
    if (typeof q.mag === 'number') L.push(`{white-fg}SEISMIC{/}    M${q.mag.toFixed(1)}  ${String(q.place || '').slice(0, 24)}`);
    if (typeof r.count === 'number') L.push(`{white-fg}AIRSPACE{/}   ${r.count} tracks overhead`);
    L.push('');
    if (n.headlines && n.headlines.length) {
      L.push('{cyan-fg}── CENTRAL FLORIDA WIRE ──{/}');
      n.headlines.slice(0, 5).forEach(h => L.push(`{gray-fg}›{/} ${String(h).slice(0, 50)}`));
    }
    L.push('');
    L.push('{gray-fg}STANDING BY — [B] weather  [I] news  [K] market  [T] full broadcast{/}');
    return L.join('\n');
  }

  function renderTranscript(extraFooter = '') {
    let body = currentTranscript;

    if (!body || !body.trim()) {
      body = '{gray-fg}Awaiting voice traffic...{/gray-fg}';
    }

    const cursor = typing ? '{green-fg}█{/}' : '';
    const footer = extraFooter ? '\n\n' + extraFooter : '';
    transcriptBox.setContent(body + cursor + footer);
    transcriptBox.setScrollPerc(100);
    screen.render();
  }

  function getTimeStampLine(prefix) {
    const now = new Date();
    return `{blue-fg}${prefix} ${now.toLocaleTimeString()}{/blue-fg}`;
  }

  // ON-AIR cue: flip the transcript border red while a broadcast is live, cyan
  // when idle. One property, ridden by paint loops that already run (the 35ms
  // typing tick during a brief, the 1500ms idle refresher otherwise) — no extra
  // render, no layout move, and it only flips on segment boundaries so it can't
  // strobe. Composes with the separate [MUTED] label set by setMuted().
  function setOnAir(live) {
    transcriptBox.style.border.fg = live ? 'red' : 'cyan';
  }

  function clearTranscriptForNewSession() {
    broadcasting = true;
    setOnAir(true);
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    if (typingTimer) {
      clearInterval(typingTimer);
      typingTimer = null;
    }

    speechActive = false;
    currentTranscript = '';
    transcriptBox.setContent('{yellow-fg}--- FEED CLEARED / NEW BRIEFING ---{/yellow-fg}');
    transcriptBox.setScrollPerc(100);
    screen.render();

    setTimeout(() => {
      currentTranscript = getTimeStampLine('BROADCAST START:') + '\n\n';
      renderTranscript('{gray-fg}Receiving live dictation...{/gray-fg}');
    }, 350);
  }

  function beginSegment(speakerName, title) {
    broadcasting = true;
    setOnAir(true);
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    avatar.setSpeaker(speakerName);

    if (!currentTranscript.trim()) {
      currentTranscript = getTimeStampLine('BROADCAST START:') + '\n\n';
    }

    const speakerColors = { alex: 'cyan', samantha: 'magenta', lee: 'green', walter: 'blue', penny: 'yellow' };
    const sColor = speakerColors[speakerName] || 'cyan';
    currentTranscript += `{bold}${title}{/bold}\n`;
    currentTranscript += `{${sColor}-fg}[${speakerName.toUpperCase()}]{/} `;
    renderTranscript('{gray-fg}Voice lock acquired...{/gray-fg}');
  }

  function setSpeechActive(state) {
    speechActive = !!state;
    avatar.setTalking(speechActive);
  }

  function typeTextSynced(text, estimatedDurationMs, done) {
    if (typingTimer) {
      clearInterval(typingTimer);
      typingTimer = null;
    }

    const source = String(text || '');

    if (!source.length) {
      typing = false;
      renderTranscript('{gray-fg}Segment complete.{/gray-fg}');
      if (typeof done === 'function') done();
      return;
    }

    typing = true;

    const minDuration = 1200;
    const duration = Math.max(minDuration, Number(estimatedDurationMs) || minDuration);

    let index = 0;
    const intervalMs = 35;
    const ticks = Math.max(1, Math.ceil(duration / intervalMs));
    const charsPerTick = Math.max(1, Math.ceil(source.length / ticks));

    typingTimer = setInterval(() => {
      let added = 0;

      while (added < charsPerTick && index < source.length) {
        currentTranscript += source[index];
        index += 1;
        added += 1;
      }

      renderTranscript('{green-fg}Transcribing live audio...{/green-fg}');

      if (index >= source.length) {
        clearInterval(typingTimer);
        typingTimer = null;
        typing = false;
        currentTranscript += '\n\n';

        if (speechActive) {
          renderTranscript('{green-fg}Voice still active...{/green-fg}');
        } else {
          renderTranscript('{gray-fg}Segment complete.{/gray-fg}');
          if (typeof done === 'function') done();
        }
      }
    }, intervalMs);
  }

  function finishTypingNow() {
    if (typingTimer) {
      clearInterval(typingTimer);
      typingTimer = null;
      currentTranscript += '\n\n';
    }

    typing = false;
    speechActive = false;
    avatar.setTalking(false);
    renderTranscript('{gray-fg}Segment complete.{/gray-fg}');
  }

  function endBroadcast() {
    typing = false;
    speechActive = false;
    setOnAir(false);
    avatar.setTalking(false);
    currentTranscript += getTimeStampLine('BROADCAST END:');
    renderTranscript('{green-fg}Transmission archived in aux buffer.{/green-fg}');
    // Return to the live standby board a few seconds after sign-off. Held in
    // endTimer so a new broadcast started within this window can cancel it.
    if (endTimer) clearTimeout(endTimer);
    endTimer = setTimeout(() => { broadcasting = false; currentTranscript = ''; endTimer = null; }, 8000);
  }

  function abortTyping() {
    if (typingTimer) {
      clearInterval(typingTimer);
      typingTimer = null;
    }

    typing = false;
    speechActive = false;
    broadcasting = false;
    setOnAir(false);
    currentTranscript = '';
    avatar.setTalking(false);
    renderTranscript('{red-fg}Transmission interrupted.{/red-fg}');
  }

  function resetToIdle() {
    abortTyping();
    broadcasting = false;
    currentTranscript = '';
    renderTranscript();
    avatar.reset();
    screen.render();
  }

  // Idle refresher: while nobody's on the air, show the live standby board.
  setInterval(() => {
    try {
      if (!broadcasting && !speechActive) {
        transcriptBox.setContent(buildStandbyBoard());
        transcriptBox.setScrollPerc(0);
        screen.render();
      }
    } catch (_) { /* skip a bad standby frame */ }
  }, 1500);

  // Subtle audio-mute marker in the transcript label, toggled from the voice
  // module when the operator mutes a live brief with [B].
  function setMuted(state) {
    transcriptBox.setLabel(
      state ? ' LIVE TRANSCRIPT {red-fg}[MUTED]{/} ' : ' LIVE TRANSCRIPT '
    );
    screen.render();
  }

  return {
    setSpeaker: avatar.setSpeaker,
    setTalking: avatar.setTalking,
    setSpeechActive,
    clearTranscriptForNewSession,
    beginSegment,
    typeTextSynced,
    finishTypingNow,
    endBroadcast,
    abortTyping,
    resetToIdle,
    setMuted
  };
}

module.exports = createAvatarTranscriptModule;