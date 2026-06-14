// =========================================================
// MARKET WATCH & NEWS MODULE (marketModule.js)
// 6 Hardcoded global assets, paged in groups of 3 
// Mechanical "split-flap" text rolling animation
// Data: CoinGecko (markets) + RSS2JSON (news headlines)
// =========================================================

const blessed = require('blessed');
const https = require('https');
const store = require('../core/store');

function createMarket(grid, screen, logBox) {
  const marketBox = grid.set(0, 4, 2, 4, blessed.box, {
    label: ' MARKET WATCH ',
    border: { type: 'line' },
    tags: true,
    style: { fg: 'white', border: { fg: 'magenta' }, bg: 'black' }
  });

  const tickerBox = blessed.box({
    parent: marketBox,
    bottom: 0,
    left: 1,
    width: '95%',
    height: 1,
    tags: true,
    style: { fg: 'yellow', bg: 'black' },
    content: 'LOADING GLOBAL HEADLINES...'
  });

  const PRICES_URL = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana,ripple,binancecoin,usd-coin';
  // Local-first: Google News RSS scoped to Central Florida (Clermont/Orlando).
  // Google News RSS is reliable, no-key, and supports location queries — far
  // more "home base" than a global wire. Consumed by both the ticker and the
  // spoken News broadcast (the Walter anchor) via the signal core.
  const NEWS_RSS = 'https://news.google.com/rss/search?q=Orlando+OR+Clermont+Florida+when:2d&hl=en-US&gl=US&ceid=US:en';
  const NEWS_URL = 'https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(NEWS_RSS);

  // Google News titles arrive as "Headline - Source"; strip the trailing source
  // for a clean read, and skip obituaries / non-English noise.
  function cleanHeadline(title) {
    let t = String(title || '').replace(/\s+-\s+[^-]+$/, '').trim();
    return t;
  }
  function isUsableHeadline(title) {
    const t = String(title || '');
    if (/obituary/i.test(t)) return false;
    return t.length > 0;
  }

  const TARGET_ORDER = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'USDC'];

  let prices = [];
  let fullTickerText = 'LOADING GLOBAL HEADLINES...   ///   ';
  let tickerOffset = 0;
  
  // Animation states
  let pageIndex = 0;           // 0 or 1 (for groups 1-3, 4-6)
  let phase = 'hold';          // 'hold' -> 'rolling'
  let transitionTick = 0;
  
  const HOLD_TICKS = 50;       // Stay solid for 5 seconds (at 100ms per tick)
  const ROLL_TICKS = 8;        // Fast 0.8 second mechanical "rolling" effect
  
  // The characters the "flaps" roll through before stopping
  const ROLL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

  function formatCompact(num) {
    if (num >= 1e12) return '$' + (num / 1e12).toFixed(1) + 'T';
    if (num >= 1e9)  return '$' + (num / 1e9).toFixed(1) + 'B';
    if (num >= 1e6)  return '$' + (num / 1e6).toFixed(1) + 'M';
    return '$' + num.toLocaleString();
  }

  // Generates randomized rolling text that matches the exact length of the real text
  function generateRoll(realText) {
    let out = '';
    for (let i = 0; i < realText.length; i++) {
      // Preserve spaces and special formatting chars like $, +, % during the roll
      if (realText[i] === ' ' || realText[i] === '$' || realText[i] === '+' || realText[i] === '%' || realText[i] === '.') {
        out += realText[i];
      } else {
        out += ROLL_CHARS[Math.floor(Math.random() * ROLL_CHARS.length)];
      }
    }
    return out;
  }

  function fetchPrices() {
    const req = https.get(PRICES_URL, { headers: { 'User-Agent': 'Weather Tactical Dashboard' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        if (logBox) logBox.log('MARKET ERROR: HTTP ' + res.statusCode);
        return;
      }
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (Array.isArray(parsed)) {
            let mapped = parsed.map(c => ({
              name: c.symbol.toUpperCase(),
              price: c.current_price,
              change: c.price_change_percentage_24h || 0,
              vol: c.total_volume || 0,
              mcap: c.market_cap || 0,
              high: c.high_24h || 0
            }));
            
            prices = mapped.sort((a, b) => TARGET_ORDER.indexOf(a.name) - TARGET_ORDER.indexOf(b.name));
            if (logBox) logBox.log('MARKET: 6 CORE ASSETS SYNCED');

            // publish the headline to the signal core (consumed by the Lee anchor):
            // bitcoin's level + the day's biggest mover by absolute 24h change.
            const btc = mapped.find(c => c.name === 'BTC');
            const mover = mapped.slice().sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
            store.setSignal('market', {
              btc: btc ? { price: btc.price, change: btc.change } : null,
              mover: mover ? { name: mover.name, change: mover.change } : null,
              assets: mapped.map(c => ({ name: c.name, price: c.price, change: c.change }))
            });
          }
        } catch (e) {
          if (logBox) logBox.log('MARKET ERROR: DATA PARSE FAILED');
        }
      });
    });

    req.on('error', () => {
      if (logBox) logBox.log('MARKET ERROR: NETWORK FEED DOWN');
    });
    req.setTimeout(8000, () => req.destroy());
  }

  function fetchNews() {
    const req = https.get(NEWS_URL, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        if (logBox) logBox.log('INTEL ERROR: HTTP ' + res.statusCode);
        return;
      }
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.items && parsed.items.length > 0) {
            const clean = parsed.items
              .filter(item => isUsableHeadline(item.title))
              .map(item => cleanHeadline(item.title));
            const headlines = clean.slice(0, 8).map(h => h.toUpperCase());
            fullTickerText = headlines.join('   ///   ') + '   ///   ';
            tickerOffset = 0;
            // publish to the signal core for the spoken News broadcast
            store.setSignal('news', { headlines: clean.slice(0, 6), source: 'Central Florida' });
            if (logBox) logBox.log('INTEL: CENTRAL FLORIDA NEWS FEED SYNCED');
          }
        } catch (e) {
          if (logBox) logBox.log('INTEL ERROR: NEWS PARSE FAILED');
        }
      });
    });

    req.on('error', () => {
      if (logBox) logBox.log('INTEL ERROR: NEWS FEED DOWN');
    });
    req.setTimeout(8000, () => req.destroy());
  }

  function renderMarket() {
    if (!prices.length) return;

    let out = '{cyan-fg}ASSET  PRICE       24H     VOL      M.CAP    24H HI{/}\n';
    out += '{gray-fg}───────────────────────────────────────────────────────{/}\n';

    // During a roll, we are transitioning from the OLD page to the NEW page
    // so the characters displayed should look like the NEW page's data scrambling into place.
    const displayPageIndex = (phase === 'rolling') ? ((pageIndex + 1) % 2) : pageIndex;
    const startIndex = displayPageIndex * 3;
    const pageItems = prices.slice(startIndex, startIndex + 3);

    for (let i = 0; i < 3; i++) {
      const p = pageItems[i];
      if (!p) {
        out += '\n'; 
        continue;
      }

      const priceStr = '$' + p.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const isUp = p.change >= 0;
      const cColor = isUp ? 'green' : 'red';
      const cSign = isUp ? '+' : '';
      const changeStr = cSign + p.change.toFixed(1) + '%';
      const volStr = formatCompact(p.vol);
      const mcapStr = formatCompact(p.mcap);
      const highStr = '$' + p.high.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      if (phase === 'rolling') {
        // Fast, random alphanumeric cycling while maintaining spaces and punctuation
        out += `{gray-fg}${generateRoll(p.name).padEnd(6)}{/}` + 
               `{gray-fg}${generateRoll(priceStr).padEnd(12)}{/}` + 
               `{gray-fg}${generateRoll(changeStr).padEnd(8)}{/}` + 
               `{gray-fg}${generateRoll(volStr).padEnd(9)}{/}` + 
               `{gray-fg}${generateRoll(mcapStr).padEnd(9)}{/}` + 
               `{gray-fg}${generateRoll(highStr)}{/}\n`;
      } else {
        // Clean hold
        out += `{yellow-fg}${p.name.padEnd(6)}{/}` + 
               `{white-fg}${priceStr.padEnd(12)}{/}` + 
               `{${cColor}-fg}${changeStr.padEnd(8)}{/}` + 
               `{white-fg}${volStr.padEnd(9)}{/}` + 
               `{white-fg}${mcapStr.padEnd(9)}{/}` + 
               `{gray-fg}${highStr}{/}\n`;
      }
    }

    marketBox.setContent(out);
  }

  function renderTicker() {
    if (!fullTickerText) return;
    const width = Math.max(10, tickerBox.width - 2 || 30);
    const padded = fullTickerText + fullTickerText; 
    tickerBox.setContent(padded.slice(tickerOffset, tickerOffset + width));
    
    tickerOffset += 1;
    if (tickerOffset >= fullTickerText.length) tickerOffset = 0;
  }

  function renderAll() {
    renderTicker();

    if (prices.length) {
      if (phase === 'hold') {
        transitionTick++;
        if (transitionTick >= HOLD_TICKS) {
          phase = 'rolling';
          transitionTick = 0;
        }
      } else if (phase === 'rolling') {
        transitionTick++;
        if (transitionTick >= ROLL_TICKS) {
          pageIndex = (pageIndex + 1) % 2; // Officially flip the page
          phase = 'hold';
          transitionTick = 0;
        }
      }
      
      renderMarket();
    }

    screen.render();
  }

  fetchPrices();
  fetchNews();

  setInterval(fetchPrices, 5 * 60 * 1000);
  setInterval(fetchNews, 15 * 60 * 1000);
  // Guard each frame so one bad paint skips instead of killing the loop.
  setInterval(() => { try { renderAll(); } catch (_) {} }, 100);

  return marketBox;
}

module.exports = { createMarket };