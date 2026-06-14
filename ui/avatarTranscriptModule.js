const blessed = require('blessed');
const createAvatarAnimationModule = require('./avatarAnimationModule');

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

  const avatar = createAvatarAnimationModule(shellBox, screen);

  const transcriptBox = blessed.box({
    parent: shellBox,
    top: 0,
    left: '34%',
    width: '66%',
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

  function renderTranscript(extraFooter = '') {
    let body = currentTranscript;

    if (!body || !body.trim()) {
      body = '{gray-fg}Awaiting voice traffic...{/gray-fg}';
    }

    const footer = extraFooter ? '\n\n' + extraFooter : '';
    transcriptBox.setContent(body + footer);
    transcriptBox.setScrollPerc(100);
    screen.render();
  }

  function getTimeStampLine(prefix) {
    const now = new Date();
    return `{blue-fg}${prefix} ${now.toLocaleTimeString()}{/blue-fg}`;
  }

  function clearTranscriptForNewSession() {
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
      renderTranscript('{gray-fg}Segment complete.{/gray-fg}');
      if (typeof done === 'function') done();
      return;
    }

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

    speechActive = false;
    avatar.setTalking(false);
    renderTranscript('{gray-fg}Segment complete.{/gray-fg}');
  }

  function endBroadcast() {
    speechActive = false;
    avatar.setTalking(false);
    currentTranscript += getTimeStampLine('BROADCAST END:');
    renderTranscript('{green-fg}Transmission archived in aux buffer.{/green-fg}');
  }

  function abortTyping() {
    if (typingTimer) {
      clearInterval(typingTimer);
      typingTimer = null;
    }

    speechActive = false;
    avatar.setTalking(false);
    renderTranscript('{red-fg}Transmission interrupted.{/red-fg}');
  }

  function resetToIdle() {
    abortTyping();
    currentTranscript = '';
    renderTranscript();
    avatar.reset();
    screen.render();
  }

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