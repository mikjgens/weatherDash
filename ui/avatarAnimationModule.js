const blessed = require('blessed');

function createAvatarAnimationModule(parentBox, screen) {
  const signalBox = blessed.box({
    parent: parentBox,
    top: 0,
    left: 0,
    width: '34%',
    height: '100%',
    tags: true,
    border: { type: 'line' },
    label: ' SIGNAL CORE ',
    valign: 'middle',
    align: 'center',
    style: {
      fg: 'cyan',
      border: { fg: 'cyan' },
      bg: 'black'
    },
    content: ''
  });

  const idleChars = [' ', '⠁', '⠂', '⠄', '⠈', '⠐'];
  const activeChars = ['⠁', '⠂', '⠄', '⠐', '⠠', '⢀', '⣀', '⣄', '⣤', '⣶', '⣿'];

  let activeSpeaker = 'alex';
  let talking = false;
  let animationTimer = null;
  let frameTick = 0;

  function getTheme(name) {
    if (name === 'samantha') {
      return {
        color: 'magenta',
        sourceTag: 'magenta-fg',
        sourceText: 'SAMANTHA CHANNEL'
      };
    }

    return {
      color: 'cyan',
      sourceTag: 'cyan-fg',
      sourceText: 'ALEX CHANNEL'
    };
  }

  function pickChar(level, isTalking) {
    const pool = isTalking ? activeChars : idleChars;
    const safe = Math.max(0, Math.min(level, pool.length - 1));
    return pool[safe];
  }

  function buildSignalGrid(widthChars, heightRows) {
    const rows = [];
    const centerX = Math.floor(widthChars / 2);
    const centerY = Math.floor(heightRows / 2);

    for (let y = 0; y < heightRows; y += 1) {
      let line = '';

      for (let x = 0; x < widthChars; x += 1) {
        const distX = Math.abs(x - centerX);
        const distY = Math.abs(y - centerY);

        const waveA = Math.sin((x * 0.55) + (frameTick * 0.45));
        const waveB = Math.cos((y * 1.15) + (frameTick * 0.28));
        const waveC = Math.sin((distX * 0.9) - (frameTick * 0.42));
        const waveD = Math.cos((distY * 1.25) + (frameTick * 0.22));

        let energy = waveA + waveB + waveC + waveD;

        if (talking) {
          const centerBand = Math.max(0, 7 - distX);
          const speechPulse = Math.sin((frameTick * 0.95) + (x * 0.75));
          const verticalBloom = Math.cos((frameTick * 0.35) - (distY * 0.8));
          energy += (centerBand * 0.95) + (speechPulse * 1.3) + (verticalBloom * 0.8);
        } else {
          const idleDrift = Math.cos((frameTick * 0.12) + (distY * 0.55));
          energy += idleDrift * 0.45;
        }

        const rawLevel = talking
          ? Math.floor((energy + 6.6) * 0.78)
          : Math.floor((energy + 4.2) * 0.36);

        const maxLevel = talking ? activeChars.length - 1 : idleChars.length - 1;
        line += pickChar(Math.max(0, Math.min(rawLevel, maxLevel)), talking);
      }

      rows.push(line);
    }

    return rows.join('\n');
  }

  function buildFrame() {
    const theme = getTheme(activeSpeaker);

    signalBox.style.fg = theme.color;
    signalBox.style.border.fg = theme.color;

    const signalArt = buildSignalGrid(14, 16);

    const content =
`\n${signalArt}\n
{white-fg}SOURCE:{/white-fg}
{${theme.sourceTag}}${theme.sourceText}{/${theme.sourceTag}}

{white-fg}STATUS:{/white-fg}
${talking ? '{green-fg}VOICE ACTIVE{/green-fg}' : '{gray-fg}STANDBY{/gray-fg}'}`;

    signalBox.setContent(content);
  }

  function startLoop() {
    if (animationTimer) {
      clearInterval(animationTimer);
    }

    animationTimer = setInterval(() => {
      frameTick += 1;
      buildFrame();
      screen.render();
    }, talking ? 80 : 220);
  }

  function setSpeaker(name) {
    activeSpeaker = name === 'samantha' ? 'samantha' : 'alex';
    buildFrame();
    screen.render();
  }

  function setTalking(state) {
    talking = !!state;
    buildFrame();
    startLoop();
    screen.render();
  }

  function reset() {
    activeSpeaker = 'alex';
    talking = false;
    frameTick = 0;
    buildFrame();
    startLoop();
    screen.render();
  }

  function destroy() {
    if (animationTimer) {
      clearInterval(animationTimer);
      animationTimer = null;
    }
  }

  buildFrame();
  startLoop();

  return {
    setSpeaker,
    setTalking,
    reset,
    destroy
  };
}

module.exports = createAvatarAnimationModule;