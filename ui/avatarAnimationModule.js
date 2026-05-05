var blessed = require('blessed');

function createAvatarAnimationModule(parentBox, screen) {
  var signalBox = blessed.box({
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

  var activeChars = ['', '⠂', '', '⠐', '⠠', '⢀', '⣀', '⣄', '⣤', '⣶', '⣿'];
  var activeSpeaker = 'alex';
  var talking = false;
  var animationTimer = null;
  var frameTick = 0;

  function getTheme(name) {
    if (name === 'samantha') {
      return { color: 'magenta', tag: 'magenta-fg', text: 'SAMANTHA CHANNEL' };
    }
    return { color: 'cyan', tag: 'cyan-fg', text: 'ALEX CHANNEL' };
  }

  // Glitch/Scan effect for the source text
  function getGlitchText(text) {
    if (talking || Math.random() > 0.15) return text;
    var chars = text.split('');
    var glitchIdx = Math.floor(Math.random() * chars.length);
    chars[glitchIdx] = Math.random() > 0.5 ? '_' : '█';
    return chars.join('');
  }

  function buildSignalGrid(widthChars, heightRows) {
    if (!talking) {
      var rows = [];
      var time = frameTick * 0.12; // Doubled speed for "snappier" motion
      var breathe = 0.75 + 0.25 * Math.sin(frameTick * 0.08);

      for (var cy = 0; cy < heightRows; cy++) {
        var line = '';
        for (var cx = 0; cx < widthChars; cx++) {
          var mask = 0;
          for (var py = 0; py < 4; py++) {
            for (var px = 0; px < 2; px++) {
              var sx = (cx * 2) + px;
              var sy = (cy * 4) + py;
              var dx = (sx - widthChars) / widthChars;
              var dy = (sy - heightRows * 2) / (heightRows * 2);
              var dist = Math.sqrt(dx * dx + dy * dy);
              var angle = Math.atan2(dy, dx) + (time * 0.8);
              
              // Higher base value (0.6) to prevent total blackouts
              var val = 0.6 + Math.sin(dist * 10.0 - time * 2.5) * 0.4;
              val += Math.cos(angle * 4.0 + time) * 0.3;
              
              if (val * breathe > 0.55) {
                var dotMap = [0x1, 0x8, 0x2, 0x10, 0x4, 0x20, 0x40, 0x80];
                mask |= dotMap[py * 2 + px];
              }
            }
          }
          line += String.fromCharCode(0x2800 + mask);
        }
        rows.push(line);
      }
      return rows.join('\n');
    }

    // Active mode remains high-energy waves
    var rows = [];
    for (var y = 0; y < heightRows; y++) {
      var line = '';
      for (var x = 0; x < widthChars; x++) {
        var wave = Math.sin((x * 0.6) + (frameTick * 0.5)) + Math.cos((y * 1.2) + (frameTick * 0.3));
        if (talking) wave += Math.sin((frameTick * 1.2) + (x * 0.8)) * 1.5;
        line += activeChars[Math.max(0, Math.min(Math.floor((wave + 4) * 1.2), activeChars.length - 1))];
      }
      rows.push(line);
    }
    return rows.join('\n');
  }

  function buildFrame() {
    var theme = getTheme(activeSpeaker);
    var glitchedSource = getGlitchText(theme.text);
    
    // Chromesthesia Pulse
    if (!talking) {
      var glow = Math.sin(frameTick * 0.1);
      signalBox.style.fg = glow > 0 ? theme.color : 'white';
      signalBox.style.border.fg = glow > 0 ? theme.color : 'white';
    } else {
      signalBox.style.fg = theme.color;
      signalBox.style.border.fg = theme.color;
    }

    var signalArt = buildSignalGrid(14, 16);

    // Added the requested line break between SOURCE and STATUS
    var content = 
`\n${signalArt}\n
{white-fg}SOURCE:{/white-fg}
{${theme.tag}}${glitchedSource}{/${theme.tag}}

{white-fg}STATUS:{/white-fg}
${talking ? '{green-fg}VOICE ACTIVE{/green-fg}' : '{gray-fg}QUANTUM FLUX{/gray-fg}'}`;

    signalBox.setContent(content);
  }

  function startLoop() {
    if (animationTimer) clearInterval(animationTimer);
    animationTimer = setInterval(function() {
      frameTick += 1;
      buildFrame();
      screen.render();
    }, talking ? 70 : 100); // 100ms idle is much smoother for 3D rotation
  }

  function setSpeaker(name) {
    activeSpeaker = (name === 'samantha') ? 'samantha' : 'alex';
    buildFrame();
  }

  function setTalking(state) {
    talking = !!state;
    buildFrame();
    startLoop();
  }

  function reset() {
    activeSpeaker = 'alex';
    talking = false;
    frameTick = 0;
    startLoop();
  }

  function destroy() {
    if (animationTimer) clearInterval(animationTimer);
  }

  buildFrame();
  startLoop();

  return { setSpeaker: setSpeaker, setTalking: setTalking, reset: reset, destroy: destroy };
}

module.exports = createAvatarAnimationModule;