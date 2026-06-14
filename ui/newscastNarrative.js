// newscastNarrative.js — deterministic delight engine for the two non-weather
// anchors, mirroring weatherNarrative.js. Pure: signal-core data in, spoken
// sentences out. No AI. A rotating `seed` (bumped per broadcast by the voice
// module) shuffles phrasing so repeats never sound identical.
//
//   WALTER  — the news desk. Daniel (British) gravitas, a Cronkite homage.
//             Reads the Central Florida (Clermont/Orlando) headlines.
//   PENNY   — the market desk. Karen (Australian), fast trading-floor energy.
//             Calls the crypto tape, bull/bear color on every move.
//
// House rules, same as the weather engine: never speak "unknown" (a missing
// value drops its line), and keep it readable for `say`.

function isNum(v) { return v !== null && v !== undefined && !Number.isNaN(Number(v)); }
function round(v, d = 0) { const p = Math.pow(10, d); return Math.round(Number(v) * p) / p; }

function pick(pool, seed, salt) {
  if (!Array.isArray(pool) || !pool.length) return null;
  const n = (Number(seed) || 0) + (Number(salt) || 0);
  return pool[((n % pool.length) + pool.length) % pool.length];
}

function joinLines(lines) { return lines.filter(Boolean).join('\n'); }

// `say` chokes on a few symbols inside raw RSS titles; tidy them for the ear.
function sanitizeHeadline(h) {
  return String(h || '')
    .replace(/&amp;/g, ' and ')
    .replace(/&/g, ' and ')
    .replace(/[|*#_~`<>]/g, ' ')
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// WALTER — news desk
// ---------------------------------------------------------------------------
function buildNewsBrief(signals, seed) {
  const news = (signals && signals.news) || null;
  const headlines = (news && Array.isArray(news.headlines) ? news.headlines : [])
    .map(sanitizeHeadline)
    .filter(Boolean)
    .slice(0, 5);

  if (!headlines.length) {
    return { text: 'Good evening. The Central Florida news desk is still gathering the wire. Check back in a moment.', facts: { speaker: 'walter', empty: true } };
  }

  const open = pick([
    'Good evening. From the Tactical Command desk in Clermont, Florida, here is your Central Florida news brief.',
    'Good evening, and welcome to the Central Florida news brief, reporting from Clermont.',
    'Good evening. The headlines tonight, here in Central Florida.'
  ], seed, 0);

  const leadIns = ['Our top story.', 'We begin tonight with this.', 'Leading the news.'];
  const middles = ['Also tonight.', 'Developing.', 'Meanwhile.', 'Also making news.', 'Turning now to this.'];
  const lastIn = 'And finally.';

  const body = headlines.map((h, i) => {
    let lead;
    if (i === 0) lead = pick(leadIns, seed, i + 1);
    else if (i === headlines.length - 1) lead = lastIn;
    else lead = pick(middles, seed, i + 1);
    // ensure the headline ends with a period for a clean broadcast cadence
    const tail = /[.!?]$/.test(h) ? '' : '.';
    return lead + ' ' + h + tail;
  });

  const signoff = pick([
    'That is the news from Central Florida. Walter, good night.',
    'And that, as they used to say, is the way it is. From Clermont, good night.',
    'We will keep a light on at the desk. Walter, good night, Clermont.'
  ], seed, 7);

  return { text: joinLines([open, ...body, signoff]), facts: { speaker: 'walter', count: headlines.length } };
}

// ---------------------------------------------------------------------------
// PENNY — market desk
// ---------------------------------------------------------------------------
const COIN_NAMES = {
  BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'Ripple',
  BNB: 'B N B', USDC: 'U S D Coin', USDT: 'Tether', ADA: 'Cardano', DOGE: 'Dogecoin'
};
function coinName(sym) {
  if (COIN_NAMES[sym]) return COIN_NAMES[sym];
  return String(sym || '').split('').join(' '); // spell unknown tickers
}

function pricePhrase(p) {
  if (!isNum(p)) return null;
  const n = Number(p);
  if (n >= 100) return '$' + Math.round(n).toLocaleString('en-US');
  if (n >= 1) return '$' + round(n, 2);
  return round(n, 4) + ' dollars'; // sub-dollar coins read cleaner spelled out
}

// Bull/bear color ladder for a single asset's 24-hour move.
function moveColor(change, seed, salt) {
  if (!isNum(change)) return null;
  const c = round(change, 1);
  const a = Math.abs(c);
  if (c > 0) {
    if (a >= 8) return pick(['absolutely RIPPING, up ' + a + ' percent', 'on fire, screaming ' + a + ' percent higher', 'mooning, up a fat ' + a + ' percent'], seed, salt);
    if (a >= 3) return pick(['up a healthy ' + a + ' percent', 'climbing ' + a + ' percent', 'green and grinning, plus ' + a + ' percent'], seed, salt);
    return pick(['up ' + a + ' percent, ticking along', 'just in the green, plus ' + a + ' percent'], seed, salt);
  }
  if (c < 0) {
    if (a >= 8) return pick(['getting absolutely HAMMERED, down ' + a + ' percent', 'in free fall, off ' + a + ' percent', 'bleeding ' + a + ' percent, oof'], seed, salt);
    if (a >= 3) return pick(['taking a hit, down ' + a + ' percent', 'sliding ' + a + ' percent', 'in the red, off ' + a + ' percent'], seed, salt);
    return pick(['down ' + a + ' percent, just a scratch', 'slightly red, off ' + a + ' percent'], seed, salt);
  }
  return pick(['dead flat, not budging', 'flat as a tinny, going nowhere'], seed, salt);
}

function buildMarketBrief(signals, seed) {
  const market = (signals && signals.market) || null;
  const assets = (market && Array.isArray(market.assets) ? market.assets : []).filter(a => a && a.name);

  if (!assets.length) {
    return { text: 'Penny here on the market desk. The tape is still loading, loves. Give us a tick.', facts: { speaker: 'penny', empty: true } };
  }

  const open = pick([
    'Penny here on the market desk, and what a session it is, let us get into it.',
    'Right, Penny on the money desk. Hold onto your hats, here is where the numbers landed.',
    'Penny with your market check. Coffee down, eyes up, here we go.'
  ], seed, 0);

  const lines = assets.map((a, i) => {
    const color = moveColor(a.change, seed, i + 1);
    const price = pricePhrase(a.price);
    if (!color && !price) return null;
    let s = coinName(a.name) + ' is';
    if (color) s += ' ' + color;
    if (price) s += (color ? ', trading at ' : ' at ') + price;
    return s + '.';
  });

  // a little synthesizing color from the day's biggest mover
  let kicker = null;
  if (market.mover && isNum(market.mover.change)) {
    const m = market.mover;
    kicker = Math.abs(m.change) >= 8
      ? coinName(m.name) + ' is your story of the day, no contest.'
      : 'Bit of a mixed bag out there today, honestly.';
  }

  const signoff = pick([
    'That is your money. Spend it like you stole it. Penny, out.',
    'Numbers do not lie, but they do exaggerate. That is the tape. Penny, out.',
    'And that is the close from the money desk. Be greedy when others are fearful, or just buy a coffee. Penny, out.'
  ], seed, 8);

  return { text: joinLines([open, ...lines, kicker, signoff]), facts: { speaker: 'penny', count: assets.length } };
}

module.exports = {
  buildNewsBrief,
  buildMarketBrief,
  _internals: { sanitizeHeadline, moveColor, coinName, pricePhrase, pick }
};
