const blessed = require('blessed');

function createAuxiliaryModule(grid, screen) {
  const outerBox = grid.set(2, 4, 6, 4, blessed.box, {
    label: ' AUXILIARY MODULE ',
    border: { type: 'line' },
    tags: true,
    style: {
      fg: 'white',
      border: { fg: 'cyan' },
      bg: 'black'
    }
  });

  const avatarPanel = blessed.box({
    parent: outerBox,
    top: 0,
    left: 0,
    width: '36%',
    height: '100%',
    tags: true,
    border: { type: 'line' },
    label: ' COMPANION ',
    style: {
      fg: 'white',
      border: { fg: 'blue' },
      bg: 'black'
    }
  });

  const avatarViewport = blessed.box({
    parent: avatarPanel,
    top: 1,
    left: 1,
    width: '90%',
    height: 11,
    tags: true,
    style: {
      fg: 'cyan',
      bg: 'black'
    },
    content: ''
  });

  const infoCard = blessed.box({
    parent: avatarPanel,
    bottom: 1,
    left: 1,
    width: '90%',
    height: 8,
    tags: true,
    border: { type: 'line' },
    label: ' ID CARD ',
    style: {
      fg: 'white',
      border: { fg: 'blue' },
      bg: 'black'
    },
    content: ''
  });

  const transcriptPanel = blessed.box({
    parent: outerBox,
    top: 0,
    left: '36%',
    width: '64%',
    height: '100%',
    tags: true,
    border: { type: 'line' },
    label: ' TRANSCRIPT LEDGER ',
    style: {
      fg: 'white',
      border: { fg: 'magenta' },
      bg: 'black'
    }
  });

  const statusStrip = blessed.box({
    parent: transcriptPanel,
    top: 0,
    left: 1,
    width: '95%',
    height: 1,
    tags: true,
    style: {
      fg: 'yellow',
      bg: 'black'
    },
    content: '{yellow-fg}STATUS:{/} IDLE'
  });

  const transcriptBox = blessed.box({
    parent: transcriptPanel,
    top: 1,
    left: 1,
    width: '95%',
    height: '82%',
    tags: true,
    scrollable: true,
    alwaysScroll: true,
    keys: false,
    vi: false,
    mouse: false,
    scrollbar: {
      ch: ' ',
      style: {
        bg: 'magenta'
      }
    },
    style: {
      fg: 'white',
      bg: 'black'
    },
    content: '{gray-fg}Awaiting transmission...{/}'
  });

  const stampBox = blessed.box({
    parent: transcriptPanel,
    bottom: 0,
    left: 1,
    width: '95%',
    height: 2,
    tags: true,
    style: {
      fg: 'cyan',
      bg: 'black'
    },
    content: '{cyan-fg}LAST EVENT:{/} SYSTEM READY'
  });

  let activeSpeaker = 'alex';
  let speaking = false;
  let mouthOpen = false;
  let eyeFrame = 0;
  let transcriptLines = [];
  let currentTypingTimer = null;
  let clearFlashTimer = null;

  const alexIdleFrames = [
`  {cyan-fg}╔════════╗{/}
  {cyan-fg}║ .    . ║{/}
  {cyan-fg}║   --   ║{/}
  {cyan-fg}║  \\__/  ║{/}
  {cyan-fg}╚════════╝{/}
   {white-fg}ALEX{/}`,

`  {cyan-fg}╔════════╗{/}
  {cyan-fg}║ o    o ║{/}
  {cyan-fg}║   --   ║{/}
  {cyan-fg}║  \\__/  ║{/}
  {cyan-fg}╚════════╝{/}
   {white-fg}ALEX{/}`,

`  {cyan-fg}╔════════╗{/}
  {cyan-fg}║ o    . ║{/}
  {cyan-fg}║   --   ║{/}
  {cyan-fg}║  \\__/  ║{/}
  {cyan-fg}╚════════╝{/}
   {white-fg}ALEX{/}`,

`  {cyan-fg}╔════════╗{/}
  {cyan-fg}║ .    o ║{/}
  {cyan-fg}║   --   ║{/}
  {cyan-fg}║  \\__/  ║{/}
  {cyan-fg}╚════════╝{/}
   {white-fg}ALEX{/}`
  ];

  const alexTalkFrames = [
`  {cyan-fg}╔════════╗{/}
  {cyan-fg}║ o    o ║{/}
  {cyan-fg}║   --   ║{/}
  {cyan-fg}║  \\__/  ║{/}
  {cyan-fg}╚════════╝{/}
   {white-fg}ALEX{/}`,

`  {cyan-fg}╔════════╗{/}
  {cyan-fg}║ o    o ║{/}
  {cyan-fg}║   --   ║{/}
  {cyan-fg}║  \\oo/  ║{/}
  {cyan-fg}╚════════╝{/}
   {white-fg}ALEX{/}`
  ];

  const samanthaIdleFrames = [
`  {magenta-fg}╔════════╗{/}
  {magenta-fg}║ ◕    ◕ ║{/}
  {magenta-fg}║  \\__/  ║{/}
  {magenta-fg}║  /~~\\  ║{/}
  {magenta-fg}╚════════╝{/}
 {white-fg}SAMANTHA{/}`,

`  {magenta-fg}╔════════╗{/}
  {magenta-fg}║ ◔    ◔ ║{/}
  {magenta-fg}║  \\__/  ║{/}
  {magenta-fg}║  /~~\\  ║{/}
  {magenta-fg}╚════════╝{/}
 {white-fg}SAMANTHA{/}`,

`  {magenta-fg}╔════════╗{/}
  {magenta-fg}║ ◕    ◔ ║{/}
  {magenta-fg}║  \\__/  ║{/}
  {magenta-fg}║  /~~\\  ║{/}
  {magenta-fg}╚════════╝{/}
 {white-fg}SAMANTHA{/}`,

`  {magenta-fg}╔════════╗{/}
  {magenta-fg}║ ◔    ◕ ║{/}
  {magenta-fg}║  \\__/  ║{/}
  {magenta-fg}║  /~~\\  ║{/}
  {magenta-fg}╚════════╝{/}
 {white-fg}SAMANTHA{/}`
  ];

  const samanthaTalkFrames = [
`  {magenta-fg}╔════════╗{/}
  {magenta-fg}║ ◕    ◕ ║{/}
  {magenta-fg}║  \\__/  ║{/}
  {magenta-fg}║  /~~\\  ║{/}
  {magenta-fg}╚════════╝{/}
 {white-fg}SAMANTHA{/}`,

`  {magenta-fg}╔════════╗{/}
  {magenta-fg}║ ◕    ◕ ║{/}
  {magenta-fg}║  \\oo/  ║{/}
  {magenta-fg}║  /~~\\  ║{/}
  {magenta-fg}╚════════╝{/}
 {white-fg}SAMANTHA{/}`
  ];

  function timeStamp() {
    const now = new Date();
    return now.toLocaleTimeString();
  }

  function updateInfoCard(modeText) {
    if (activeSpeaker === 'alex') {
      infoCard.setContent(
        '{cyan-fg}UNIT:{/} ALEX-01\n' +
        '{cyan-fg}ROLE:{/} INLAND WX\n' +
        '{cyan-fg}STATE:{/} ' + modeText + '\n' +
        '{cyan-fg}STYLE:{/} NES COMPANION\n' +
        '{cyan-fg}LINK:{/} LIVE'
      );
      avatarPanel.style.border.fg = 'blue';
      infoCard.style.border.fg = 'blue';
      avatarViewport.style.fg = 'cyan';
    } else {
      infoCard.setContent(
        '{magenta-fg}UNIT:{/} SAMANTHA-02\n' +
        '{magenta-fg}ROLE:{/} COASTAL WX\n' +
        '{magenta-fg}STATE:{/} ' + modeText + '\n' +
        '{magenta-fg}STYLE:{/} NES COMPANION\n' +
        '{magenta-fg}LINK:{/} LIVE'
      );
      avatarPanel.style.border.fg = 'magenta';
      infoCard.style.border.fg = 'magenta';
      avatarViewport.style.fg = 'magenta';
    }
  }

  function renderAvatar() {
    let content = '';

    if (activeSpeaker === 'alex') {
      if (speaking) {
        content = mouthOpen ? alexTalkFrames[1] : alexTalkFrames[0];
      } else {
        content = alexIdleFrames[eyeFrame % alexIdleFrames.length];
      }
    } else {
      if (speaking) {
        content = mouthOpen ? samanthaTalkFrames[1] : samanthaTalkFrames[0];
      } else {
        content = samanthaIdleFrames[eyeFrame % samanthaIdleFrames.length];
      }
    }

    avatarViewport.setContent(content);
    screen.render();
  }

  function renderTranscript() {
    if (!transcriptLines.length) {
      transcriptBox.setContent('{gray-fg}Awaiting transmission...{/}');
    } else {
      transcriptBox.setContent(transcriptLines.join('\n\n'));
      transcriptBox.setScrollPerc(100);
    }
    screen.render();
  }

  function flashReset() {
    statusStrip.setContent('{red-fg}STATUS:{/} BUFFER CLEARED / NEW TRANSMISSION');
    transcriptBox.setContent('{black-fg}{yellow-bg} ... LEDGER CLEARED ... {/}');
    stampBox.setContent('{yellow-fg}RESET:{/} ' + timeStamp());
    screen.render();

    if 
