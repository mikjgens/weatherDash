const blessed = require('blessed');
const contrib = require('blessed-contrib');

// This object holds data passed over from the Weather API
const sharedState = {
  sunrise: '--:--',
  sunset: '--:--'
};

function createClocks(grid, screen) {
  // 1. Local 24-Hour Clock
  const clockLCD = grid.set(0, 7.5, 2, 1.5, contrib.lcd, {
    label: ' LOCAL (24H) ',
    color: 'green',
    display: '00:00',
    elements: 5,
    border: { type: 'line' },
    style: { border: { fg: 'cyan' } }
  });

  // 2. The Daily Cycle Box (Sunrise / Sunset)
  const cycleBox = grid.set(0, 9, 2, 1, blessed.box, {
    label: ' CYCLE ',
    border: { type: 'line' },
    tags: true,  
    align: 'center',  
    valign: 'middle', 
    style: { fg: 'white', border: { fg: 'cyan' } },
    content: ''
  });

  // 3. Global Uplink Box
  const worldClockBox = grid.set(0, 10, 2, 2, blessed.box, {
    label: ' GLOBAL UPLINK ',
    border: { type: 'line' },
    tags: true,     style: { fg: 'green', border: { fg: 'cyan' } },
    content: '' 
  });

  setInterval(() => {
    const now = new Date();

    // ==========================================
    // 1. LOCAL CLOCK (MILITARY TIME)
    // ==========================================
    const hours24 = String(now.getHours()).padStart(2, '0');
    const minStr = String(now.getMinutes()).padStart(2, '0');
    const colon = now.getSeconds() % 2 === 0 ? ':' : ' ';
    const timeString = `${hours24}${colon}${minStr}`;

    // Get current LCD width for responsive padding
    const lcdWidth = clockLCD.width || timeString.length;
    // Center and pad the time string
    const paddedTime = timeString.padStart(
      Math.floor((lcdWidth + timeString.length) / 2),
      ' '
    ).padEnd(lcdWidth, ' ');

    clockLCD.setDisplay(paddedTime);

    // ==========================================
    // 2. SUNRISE & SUNSET CYCLE
    // ==========================================
    // This dynamically reads the data pulled by the Weather API!
    cycleBox.setContent(
      ` {cyan-fg}☼{/} ${sharedState.sunrise}\n\n` +
      ` {yellow-fg}☾{/} ${sharedState.sunset}`
    );

    // ==========================================
    // 3. WORLD CLOCKS & 60S UPLINK
    // ==========================================
    const formatTime = (tz) => new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    }).format(now);

    const sea = formatTime('America/Los_Angeles');
    const tmr = formatTime('America/Costa_Rica'); 
    const ken = formatTime('Africa/Nairobi');      
    const dxb = formatTime('Asia/Dubai');          
    const swe = formatTime('Europe/Stockholm');    
    const utc = formatTime('UTC');                 

    const minutesLeft = 59 - now.getMinutes();
    const secondsLeft = 59 - now.getSeconds();
    const minLStr = String(minutesLeft).padStart(2, '0');
    const secLStr = String(secondsLeft).padStart(2, '0');
        const alertTag = minutesLeft < 10 ? '{red-fg}' : '{yellow-fg}';
    const alertEnd = minutesLeft < 10 ? '{/red-fg}' : '{/yellow-fg}';

    const totalSlots = 14; 
    const percent = now.getSeconds() / 60;
    const filled = Math.floor(percent * totalSlots);
    
    let barVisual = '';
    for (let i = 0; i < totalSlots; i++) {
      if (i < filled) {
        if (i < totalSlots * 0.4) barVisual += '{green-fg}|{/}';
        else if (i < totalSlots * 0.75) barVisual += '{yellow-fg}|{/}';
        else barVisual += '{red-fg}|{/}';
      } else {
        barVisual += '{grey-fg}.{/}';
      }
    }

    worldClockBox.setContent(
      ` SEA ${sea} | DXB ${dxb}\n` +
      ` TMR ${tmr} | SWE ${swe}\n` +
      ` KEN ${ken} | UTC ${utc}\n` +
      `\n` +
      ` {cyan-fg}NEXT SYNC EVENT:{/}\n` +
      ` ${alertTag}T-MINUS ${minLStr}:${secLStr}${alertEnd}\n` +
      ` {cyan-fg}60s UPLINK: [${barVisual}{cyan-fg}]{/}`
    );

    screen.render();
  }, 1000);
}

// Export both the builder function AND the shared state object
module.exports = { createClocks, sharedState };
