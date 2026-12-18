// =========================================================
// MARKET WATCH & NEWS MODULE (marketModule.js)
// 12 assets paged in groups of 6 (real page flip)
// Columns: ASSET PRICE 1H 24H 7D VOL MCAP
// Mechanical "split-flap" text rolling animation
// Data: CoinGecko (markets) + RSS2JSON (news headlines)
// =========================================================

const blessed = require('blessed');
const https = require('https');
const store = require('../core/store');

function createMarket(grid, screen, logBox) {
  const marketBox = grid.set(0, 4, 2, 3.5, blessed.box, {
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

  // 12 diverse assets; price_change_percentage=1h,7d unlocks the extra change fields
  const PRICES_URL = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd' +
    '&ids=bitcoin,ethereum,solana,ripple,binancecoin,dogecoin,cardano,avalanche-2,chainlink,polkadot,uniswap,litecoin' +
    '&price_change_percentage=1h,7d&order=market_cap_desc';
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

  const TARGET_ORDER = ['BTC','ETH','SOL','XRP','BNB','DOGE','ADA','AVAX','LINK','DOT','UNI','LTC'];
  const PAGE_SIZE = 6;   // assets shown at once; 2 pages × 6 = 12 total

  let prices = [];
  let fullTickerText = 'LOADING GLOBAL HEADLINES...   ///   ';
  let tickerOffset = 0;

  // Feed health + fresh-value flash state. lastPriceOk stamps every successful
  // CoinGecko sync so the header can show a live/stale dot (the only data panel
  // that had no health cue). prevPrices/flashTicks drive a brief white→yellow
  // flash on any price that changed since the last render (bounded: 12 keys).
  let lastPriceOk = 0;
  let prevPrices = {};
  let flashTicks = {};

  // Animation states — pageIndex now drives real slice offset
  let pageIndex = 0;           // 0 or 1
  let phase = 'hold';          // 'hold' → 'rolling' → flip
  let transitionTick = 0;

  const HOLD_TICKS = 60;       // 6 s per page at 100ms/tick
  const ROLL_TICKS = 8;        // 0.8 s mechanical roll
  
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
              change1h: c.price_change_percentage_1h_in_currency || 0,
              change: c.price_change_percentage_24h || 0,
              change7d: c.price_change_percentage_7d_in_currency || 0,
              vol: c.total_volume || 0,
              mcap: c.market_cap || 0,
              low: c.low_24h || 0
            }));

            prices = mapped.sort((a, b) => {
              const ai = TARGET_ORDER.indexOf(a.name);
              const bi = TARGET_ORDER.indexOf(b.name);
              return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
            });
            lastPriceOk = Date.now();
            if (logBox) logBox.log(`MARKET: ${prices.length} ASSETS SYNCED`);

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
    req.setTimeout(8000, () => req.destroy(new Error("request timeout")));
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
    req.setTimeout(8000, () => req.destroy(new Error("request timeout")));
  }

  function fmtPct(val) {
    const sign = val >= 0 ? '+' : '';
    return sign + val.toFixed(1) + '%';
  }
  function pctColor(val) { return val >= 0 ? 'green' : 'red'; }

  function renderMarket() {
    if (!prices.length) return;

    const pageNum = pageIndex + 1;
    const totalPages = Math.ceil(prices.length / PAGE_SIZE);
    const pageItems = prices.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);

    // Health dot is width-1 ON PURPOSE: the header is ~64 visible cols and the
    // real 213-wide inner is ~69, so a "● LIVE" word (+7) would overflow — a dot
    // (+2) fits with headroom. Stale = older than 2 refresh cycles (5min feed).
    const stale = !lastPriceOk || (Date.now() - lastPriceOk) > 11 * 60 * 1000;
    const dot = stale ? '{red-fg}●{/}' : '{green-fg}●{/}';
    // Separator spans the panel's REAL inner width (was a fixed 61-char literal
    // that floated short of the right edge at 213 and well short at 271).
    const sepW = Math.max(20, (marketBox.width || 63) - 2);
    const page = sepW >= 64 ? `[${pageNum}/${totalPages}]` : '';
    let out = `{cyan-fg}ASSET  PRICE        1H      24H     7D      VOL      MCAP{/} ${dot}{gray-fg}${page}{/}\n`;
    out += '{gray-fg}' + '─'.repeat(sepW) + '{/}\n';

    for (let i = 0; i < PAGE_SIZE; i++) {
      const p = pageItems[i];
      if (!p) { out += '\n'; continue; }

      const priceStr = '$' + p.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const ch1h  = fmtPct(p.change1h);
      const ch24h = fmtPct(p.change);
      const ch7d  = fmtPct(p.change7d);
      const volStr  = formatCompact(p.vol);
      const mcapStr = formatCompact(p.mcap);

      if (phase === 'rolling') {
        out += `{gray-fg}${generateRoll(p.name).padEnd(6)}{/}` +
               `{gray-fg}${generateRoll(priceStr).padEnd(13)}{/}` +
               `{gray-fg}${generateRoll(ch1h).padEnd(8)}{/}` +
               `{gray-fg}${generateRoll(ch24h).padEnd(8)}{/}` +
               `{gray-fg}${generateRoll(ch7d).padEnd(8)}{/}` +
               `{gray-fg}${generateRoll(volStr).padEnd(9)}{/}` +
               `{gray-fg}${generateRoll(mcapStr)}{/}\n`;
      } else {
        // Fresh-value flash: when a price differs from the last render, light the
        // cell yellow for ~6 frames (~0.6s) so a sync reads as a live tape tick.
        if (prevPrices[p.name] !== undefined && prevPrices[p.name] !== p.price) flashTicks[p.name] = 6;
        prevPrices[p.name] = p.price;
        const flashing = (flashTicks[p.name] || 0) > 0;
        if (flashing) flashTicks[p.name] -= 1;
        const priceCol = flashing ? 'yellow' : 'white';
        out += `{yellow-fg}${p.name.padEnd(6)}{/}` +
               `{${priceCol}-fg}${priceStr.padEnd(13)}{/}` +
               `{${pctColor(p.change1h)}-fg}${ch1h.padEnd(8)}{/}` +
               `{${pctColor(p.change)}-fg}${ch24h.padEnd(8)}{/}` +
               `{${pctColor(p.change7d)}-fg}${ch7d.padEnd(8)}{/}` +
               `{white-fg}${volStr.padEnd(9)}{/}` +
               `{white-fg}${mcapStr}{/}\n`;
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