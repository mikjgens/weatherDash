// weatherNarrative.js — the deterministic "delight engine" for the broadcast.
//
// This module is PURE: raw API data goes in, characterful spoken sentences come
// out. No network, no AI, no side effects. Every line you hear Alex and Samantha
// say is a number falling into a band, and each band has a voice — exactly how
// real broadcast meteorology has worked since the radio age. The thresholds are
// borrowed from the people who wrote them down: the NWS heat-index tables, the
// Beaufort wind scale, the Douglas sea state, the old mariner's barometer rules.
//
// Two house rules enforced everywhere here:
//   1. We NEVER speak the word "unknown". If a value is missing, the sentence
//      that needed it is simply dropped. A short confident brief beats a long
//      one full of holes. (Composers filter out null lines before joining.)
//   2. open-meteo hands back METRIC for half its fields regardless of the unit
//      params (visibility=m, waves=m, pressure=hPa, current=km/h). Nothing gets
//      spoken without passing through a deliberate conversion + rounding first.

// ---------------------------------------------------------------------------
// Conversions & number helpers (speech rounds; precision is for the screen).
// ---------------------------------------------------------------------------
function isNum(v) {
  return v !== null && v !== undefined && !Number.isNaN(Number(v));
}
function round(v, d = 0) {
  const p = Math.pow(10, d);
  return Math.round(Number(v) * p) / p;
}
function metersToMiles(m) { return Number(m) / 1609.344; }
function metersToFeet(m) { return Number(m) * 3.28084; }
function hpaToInHg(hpa) { return Number(hpa) * 0.0295299830714; }
function kmhToKnots(kmh) { return Number(kmh) * 0.539957; }

const DIRS = [
  'north', 'north-northeast', 'northeast', 'east-northeast',
  'east', 'east-southeast', 'southeast', 'south-southeast',
  'south', 'south-southwest', 'southwest', 'west-southwest',
  'west', 'west-northwest', 'northwest', 'north-northwest'
];
function compass(deg) {
  if (!isNum(deg)) return null;
  return DIRS[Math.round(Number(deg) / 22.5) % 16];
}

// Spoken feet with correct singular/plural ("1 foot" vs "3 feet").
function feetPhrase(meters) {
  if (!isNum(meters)) return null;
  const ft = round(metersToFeet(meters), 1);
  if (ft < 0.5) return 'under half a foot';
  return ft === 1 ? '1 foot' : ft + ' feet';
}

// Deterministic "variety" picker. Given a rotating seed (the voice module bumps
// one per brief), this returns a different element each press without ever using
// Math.random — so the same data spoken twice in a row still sounds different,
// but a given (seed, salt) is always reproducible. `salt` desynchronizes slots
// so they don't all rotate in lockstep.
function pick(pool, seed, salt) {
  if (!Array.isArray(pool) || !pool.length) return null;
  const n = (Number(seed) || 0) + (Number(salt) || 0);
  return pool[((n % pool.length) + pool.length) % pool.length];
}

// Hourly arrays are stamped on the hour ("...T03:00"), but a current-conditions
// timestamp can carry minutes ("...T03:15") from 15-minute data. Match on the
// hour prefix so the barometer trend, rain timing and sea trend actually line
// up instead of silently falling back. Returns -1 if not found.
function hourIndex(times, iso) {
  if (!Array.isArray(times) || !iso) return -1;
  const key = String(iso).slice(0, 13); // YYYY-MM-DDTHH
  for (let i = 0; i < times.length; i++) {
    if (String(times[i]).slice(0, 13) === key) return i;
  }
  return -1;
}

// "out of the west-southwest" reads far better than "from 248 degrees".
function fromCompass(deg) {
  const c = compass(deg);
  return c ? 'out of the ' + c : null;
}

// ---------------------------------------------------------------------------
// Time & sky (deterministic — moon phase & daylight need no network at all).
// ---------------------------------------------------------------------------
function parseLocalIso(iso) {
  // open-meteo returns naive-local ISO like "2026-06-14T15:00"; the Mac runs
  // the same timezone we requested, so a plain Date parse lands correctly.
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function clockPhrase(date) {
  if (!date) return null;
  let h = date.getHours();
  const m = date.getMinutes();
  const suffix = h >= 12 ? 'P M' : 'A M';
  h = h % 12; if (h === 0) h = 12;
  if (m === 0) return h + " o'clock " + suffix;
  if (m < 10) return h + ' oh ' + m + ' ' + suffix;
  return h + ' ' + m + ' ' + suffix;
}

// Compact spoken duration: 50202s -> "13 hours and 57 minutes".
function durationPhrase(seconds) {
  if (!isNum(seconds)) return null;
  const total = Math.round(Number(seconds) / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hp = h ? h + (h === 1 ? ' hour' : ' hours') : '';
  const mp = m ? m + (m === 1 ? ' minute' : ' minutes') : '';
  if (hp && mp) return hp + ' and ' + mp;
  return hp || mp || 'no time at all';
}

// Pure-math lunar phase. Anchored to a known new moon; synodic month = 29.53d.
function moonPhase(date) {
  const synodic = 29.530588853;
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14) / 86400000; // days
  const now = date.getTime() / 86400000;
  let age = ((now - knownNewMoon) % synodic + synodic) % synodic;
  const illum = Math.round(((1 - Math.cos((2 * Math.PI * age) / synodic)) / 2) * 100);
  let name;
  if (age < 1.85) name = 'a new moon';
  else if (age < 5.54) name = 'a waxing crescent';
  else if (age < 9.23) name = 'a first-quarter moon';
  else if (age < 12.91) name = 'a waxing gibbous moon';
  else if (age < 16.61) name = 'a full moon';
  else if (age < 20.30) name = 'a waning gibbous moon';
  else if (age < 23.99) name = 'a last-quarter moon';
  else if (age < 27.68) name = 'a waning crescent';
  else name = 'a new moon';
  return { name, illum, age };
}

// ---------------------------------------------------------------------------
// The delight ladders. Each returns a finished sentence, or null if it can't.
// ---------------------------------------------------------------------------

// Dew point is the single most "weather-radio" number there is — it's how the
// air actually FEELS, independent of temperature. The bands are the classic
// human-comfort scale every TV meteorologist keeps in their head.
function comfortFromDewPoint(dp) {
  if (!isNum(dp)) return null;
  const d = round(dp);
  let phrase;
  if (d < 50) phrase = 'crisp and dry';
  else if (d < 55) phrase = 'comfortable and pleasant';
  else if (d < 60) phrase = 'still comfortable, with just a touch of moisture';
  else if (d < 65) phrase = 'getting noticeably sticky';
  else if (d < 70) phrase = 'humid and muggy';
  else if (d < 75) phrase = 'oppressive — the air hangs heavy';
  else phrase = 'downright tropical and miserable';
  return 'The dew point is ' + d + ' degrees, which means the air is ' + phrase + '.';
}

// "Feels like" is only interesting when it diverges from the real reading —
// that gap IS the story (humidity tax in summer, wind bite in winter).
function feelsLikeSpread(actual, apparent) {
  if (!isNum(actual) || !isNum(apparent)) return null;
  const a = round(actual);
  const f = round(apparent);
  const gap = f - a;
  if (Math.abs(gap) < 3) return 'It reads ' + a + ' degrees, and that is about how it feels.';
  if (gap >= 3) {
    return 'It reads ' + a + ' degrees, but with the humidity it feels like ' + f +
      ' — that is ' + gap + ' degrees of Florida tax on top.';
  }
  return 'It reads ' + a + ' degrees, though the breeze makes it feel more like ' + f + '.';
}

// CAPE = Convective Available Potential Energy, in joules per kilogram: the
// fuel gauge for thunderstorms. You live in the lightning capital of America,
// so this one earns its place. Bands are standard severe-weather guidance.
function capeNarrative(cape) {
  if (!isNum(cape)) return null;
  const c = round(cape);
  let phrase;
  if (c < 300) phrase = 'the atmosphere is stable — storms are unlikely';
  else if (c < 1000) phrase = 'there is marginal instability aloft — an isolated shower is possible';
  else if (c < 2500) phrase = 'the atmosphere is moderately unstable — keep an eye out for afternoon thunderstorms';
  else if (c < 4000) phrase = 'instability is running high — strong thunderstorms are on the table';
  else phrase = 'the atmosphere is explosively unstable — severe storms are a real threat today';
  return 'Storm fuel, or C A P E, is measured at ' + c + ', which means ' + phrase + '.';
}

// UV index -> burn time. The minutes-to-burn figures are the EPA fair-skin
// rule of thumb. Skips itself at night (index 0) where it'd just be noise.
function uvNarrative(uvNow, uvMax) {
  const now = isNum(uvNow) ? round(uvNow) : null;
  const max = isNum(uvMax) ? round(uvMax) : null;
  if (now !== null && now < 1 && max !== null) {
    return 'The U V index is resting at zero for now, but it will climb to about ' +
      max + ' at its midday peak.';
  }
  const u = now !== null ? now : max;
  if (u === null) return null;
  let phrase;
  if (u < 3) phrase = 'low — minimal protection needed';
  else if (u < 6) phrase = 'moderate — about 45 minutes to burn for fair skin';
  else if (u < 8) phrase = 'high — roughly 25 minutes to burn, so wear a hat';
  else if (u < 11) phrase = 'very high — only about 15 minutes to burn, seek shade midday';
  else phrase = 'extreme — unprotected skin can burn in 10 minutes';
  return 'The U V index is ' + u + ', which is ' + phrase + '.';
}

// The old mariner's rule: a falling glass means weather is on the way. We
// compare the current sea-level pressure to the reading three hours ago.
function pressureTrend(currentHpa, threeHoursAgoHpa) {
  if (!isNum(currentHpa)) return null;
  const inHg = round(hpaToInHg(currentHpa), 2);
  if (!isNum(threeHoursAgoHpa)) {
    return 'The barometer stands at ' + inHg + ' inches of mercury.';
  }
  const deltaHpa = Number(currentHpa) - Number(threeHoursAgoHpa);
  let phrase;
  if (deltaHpa <= -2) phrase = 'falling steadily — a sign of unsettled weather moving in';
  else if (deltaHpa < -0.5) phrase = 'easing lower — conditions may turn over the coming hours';
  else if (deltaHpa <= 0.5) phrase = 'holding steady — expect more of the same';
  else if (deltaHpa < 2) phrase = 'edging upward — fair weather is settling in';
  else phrase = 'rising sharply — clearing and cooler air are on the way';
  return 'The barometer reads ' + inHg + ' inches of mercury and is ' + phrase + '.';
}

// Beaufort wind scale (force + name), the language sailors actually use.
function beaufort(mph) {
  if (!isNum(mph)) return null;
  const v = Number(mph);
  const table = [
    [1, 'calm'], [3, 'light air'], [7, 'a light breeze'], [12, 'a gentle breeze'],
    [18, 'a moderate breeze'], [24, 'a fresh breeze'], [31, 'a strong breeze'],
    [38, 'a near gale'], [46, 'a gale'], [54, 'a strong gale'], [63, 'a storm'],
    [72, 'a violent storm'], [Infinity, 'hurricane force']
  ];
  for (const [ceil, name] of table) if (v < ceil) return name;
  return 'hurricane force';
}

// Douglas sea-state scale, from a wave height in METERS (as the API returns).
function douglasSea(waveM) {
  if (!isNum(waveM)) return null;
  const m = Number(waveM);
  if (m < 0.1) return 'glassy and calm';
  if (m < 0.5) return 'calm with light ripples';
  if (m < 1.25) return 'smooth to slight';
  if (m < 2.5) return 'moderate';
  if (m < 4) return 'rough';
  if (m < 6) return 'very rough';
  if (m < 9) return 'high';
  return 'very high and dangerous';
}

// Sea-surface temperature -> swimmer's verdict (already Fahrenheit from API).
function waterTempNarrative(f) {
  if (!isNum(f)) return null;
  const t = round(f);
  let phrase;
  if (t < 60) phrase = 'cold — a wetsuit kind of day';
  else if (t < 70) phrase = 'brisk, but swimmable for the brave';
  else if (t < 78) phrase = 'pleasant and refreshing';
  else if (t < 86) phrase = 'bathtub-warm and inviting';
  else phrase = 'warm as a hot tub';
  return 'The water temperature is ' + t + ' degrees — ' + phrase + '.';
}

// Daylight length plus the day-over-day change — that tiny "two minutes longer
// than yesterday" is pure seasonal delight you can only get by doing the math.
function daylightNarrative(todaySec, yesterdaySec, sunrise, sunset) {
  const len = durationPhrase(todaySec);
  if (!len) return null;
  let line = 'Today brings ' + len + ' of daylight';
  if (isNum(todaySec) && isNum(yesterdaySec)) {
    const deltaSec = Math.round(Number(todaySec) - Number(yesterdaySec));
    const deltaMin = Math.abs(Math.round(deltaSec / 60));
    if (deltaMin >= 1) {
      const dir = deltaSec > 0 ? 'longer' : 'shorter';
      line += ', ' + deltaMin + (deltaMin === 1 ? ' minute ' : ' minutes ') + dir + ' than yesterday';
    } else {
      line += ', just about even with yesterday';
    }
  }
  const sr = clockPhrase(parseLocalIso(sunrise));
  const ss = clockPhrase(parseLocalIso(sunset));
  if (sr && ss) line += ', with sunrise at ' + sr + ' and sunset at ' + ss;
  return line + '.';
}

function moonNarrative(date) {
  if (!date) return null;
  const { name, illum } = moonPhase(date);
  if (name.indexOf('new moon') !== -1) {
    return 'Overhead tonight is ' + name + ', leaving the sky dark for stargazing.';
  }
  return 'Overhead tonight is ' + name + ', about ' + illum + ' percent illuminated.';
}

// Scan the coming hours for when rain odds cross into "likely" territory.
function rainTimingNarrative(times, probs, currentIso) {
  if (!Array.isArray(times) || !Array.isArray(probs)) return null;
  let start = hourIndex(times, currentIso);
  if (start < 0) start = 0;
  const horizon = Math.min(start + 14, times.length);
  let firstLikely = -1;
  let peak = 0;
  for (let i = start; i < horizon; i++) {
    const p = Number(probs[i]);
    if (!isNum(p)) continue;
    if (p > peak) peak = p;
    if (firstLikely < 0 && p >= 50) firstLikely = i;
  }
  if (firstLikely >= 0) {
    const when = clockPhrase(parseLocalIso(times[firstLikely]));
    return 'Rain becomes likely around ' + (when || 'later today') +
      ', with chances peaking near ' + Math.round(peak) + ' percent.';
  }
  if (peak >= 30) return 'There is a slight chance of a passing shower, peaking near ' + Math.round(peak) + ' percent.';
  if (peak <= 10) return 'Rain is not expected — skies stay dry through the day.';
  return null;
}

// ---------------------------------------------------------------------------
// Composers — assemble the ladders into a brief for each anchor. Each line is
// filtered for null so a missing field drops its sentence, never speaks a hole.
// ---------------------------------------------------------------------------
function joinLines(lines) {
  return lines.filter(Boolean).join('\n');
}

// Find the array index for "today" in a daily block that may include past_days.
function todayIndex(daily) {
  if (!daily || !Array.isArray(daily.time)) return 0;
  const cur = daily.time;
  // current date string in the same naive-local form the API uses
  const ref = (daily._todayKey) || null;
  if (ref) {
    const i = cur.indexOf(ref);
    if (i >= 0) return i;
  }
  // fall back to the last entry that isn't in the future relative to "now"
  return cur.length > 1 ? cur.length - 1 : 0;
}

function buildInlandBrief(land, conditionText) {
  const current = (land && land.current) || {};
  const daily = (land && land.daily) || {};
  const hourly = (land && land.hourly) || {};

  const obsTime = clockPhrase(parseLocalIso(current.time));
  const tIdx = todayIndex(daily);

  const high = daily.temperature_2m_max ? daily.temperature_2m_max[tIdx] : null;
  const low = daily.temperature_2m_min ? daily.temperature_2m_min[tIdx] : null;
  const visMiles = isNum(current.visibility) ? round(metersToMiles(current.visibility), 1) : null;

  // pressure 3h ago, from the hourly array, indexed off the current obs hour
  let p3 = null;
  if (hourly.time && hourly.pressure_msl) {
    const idx = hourIndex(hourly.time, current.time);
    if (idx >= 3) p3 = hourly.pressure_msl[idx - 3];
  }

  const windDesc = (() => {
    const dir = fromCompass(current.wind_direction_10m);
    if (!isNum(current.wind_speed_10m)) return null;
    const spd = round(current.wind_speed_10m);
    const force = beaufort(spd);
    let s = 'Winds are ' + spd + ' miles per hour';
    if (dir) s += ' ' + dir;
    if (force) s += ', ' + force;
    if (isNum(current.wind_gusts_10m) && round(current.wind_gusts_10m) - spd >= 5) {
      s += ', gusting to ' + round(current.wind_gusts_10m);
    }
    return s + '.';
  })();

  const isDay = current.is_day;
  const lines = [
    obsTime ? 'Good ' + dayPart(parseLocalIso(current.time)) + '. This is your inland forecast for Clermont, Florida, as of ' + obsTime + '.' : 'This is your inland forecast for Clermont, Florida.',
    conditionText ? 'Skies are ' + conditionText + ', and ' + (isDay ? 'daylight conditions are active' : 'we are under night skies') + '.' : null,
    feelsLikeSpread(current.temperature_2m, current.apparent_temperature),
    comfortFromDewPoint(current.dew_point_2m),
    isNum(current.relative_humidity_2m) ? 'Relative humidity is ' + round(current.relative_humidity_2m) + ' percent.' : null,
    windDesc,
    pressureTrend(current.pressure_msl, p3),
    visMiles !== null ? 'Visibility is ' + visMiles + ' miles.' : null,
    (isNum(high) && isNum(low)) ? "Today's high climbs to " + round(high) + ', with an overnight low near ' + round(low) + '.' : null,
    capeNarrative(current.cape),
    rainTimingNarrative(hourly.time, hourly.precipitation_probability, current.time),
    isDay ? uvNarrative(current.uv_index, daily.uv_index_max ? daily.uv_index_max[tIdx] : null) : null,
    // night-only sky flourishes
    !isDay ? daylightNarrativeNextDay(daily, tIdx) : daylightNarrative(daily.daylight_duration ? daily.daylight_duration[tIdx] : null, daily.daylight_duration && tIdx > 0 ? daily.daylight_duration[tIdx - 1] : null, daily.sunrise ? daily.sunrise[tIdx] : null, daily.sunset ? daily.sunset[tIdx] : null),
    !isDay ? moonNarrative(parseLocalIso(current.time)) : null,
    inlandSignoff(current, daily, tIdx),
    "Now let's go to Samantha for your coastal marine forecast."
  ];

  // Facts = the salient things Alex just said, so Lee can react to them later.
  const rainPeak = peakRainProb(hourly.time, hourly.precipitation_probability, current.time);
  const facts = {
    speaker: 'alex',
    condition: conditionText || null,
    isNight: !isDay,
    high: isNum(high) ? round(high) : null,
    low: isNum(low) ? round(low) : null,
    actualTemp: isNum(current.temperature_2m) ? round(current.temperature_2m) : null,
    feelsLike: isNum(current.apparent_temperature) ? round(current.apparent_temperature) : null,
    dewPoint: isNum(current.dew_point_2m) ? round(current.dew_point_2m) : null,
    humidity: isNum(current.relative_humidity_2m) ? round(current.relative_humidity_2m) : null,
    windMph: isNum(current.wind_speed_10m) ? round(current.wind_speed_10m) : null,
    cape: isNum(current.cape) ? round(current.cape) : null,
    uv: isNum(current.uv_index) ? round(current.uv_index) : null,
    rainPeak: rainPeak,
    moonName: !isDay ? moonPhase(parseLocalIso(current.time) || new Date()).name : null
  };
  return { text: joinLines(lines), facts };
}

// Peak rain probability over the coming hours (a number, or null).
function peakRainProb(times, probs, currentIso) {
  if (!Array.isArray(times) || !Array.isArray(probs)) return null;
  let start = hourIndex(times, currentIso);
  if (start < 0) start = 0;
  const horizon = Math.min(start + 14, times.length);
  let peak = null;
  for (let i = start; i < horizon; i++) {
    const p = Number(probs[i]);
    if (isNum(p)) peak = peak === null ? p : Math.max(peak, p);
  }
  return peak;
}

// At night, "today's daylight" is over — talk about tomorrow's sunrise instead.
function daylightNarrativeNextDay(daily, tIdx) {
  if (!daily || !daily.sunrise) return null;
  const next = tIdx + 1 < daily.sunrise.length ? tIdx + 1 : tIdx;
  const sr = clockPhrase(parseLocalIso(daily.sunrise[next]));
  if (!sr) return null;
  return 'The sun rises again at ' + sr + '.';
}

function dayPart(date) {
  if (!date) return 'day';
  const h = date.getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  if (h < 21) return 'evening';
  return 'evening';
}

// One synthesizing line that reads the whole picture — the human "so, bottom
// line" beat that makes it feel like a person and not a data dump.
function inlandSignoff(current, daily, tIdx) {
  const bits = [];
  const dp = current.dew_point_2m;
  const cape = current.cape;
  const high = daily.temperature_2m_max ? daily.temperature_2m_max[tIdx] : null;
  let mood;
  if (isNum(high) && high >= 95) mood = 'a hot one';
  else if (isNum(high) && high >= 88) mood = 'a warm day';
  else if (isNum(high) && high <= 70) mood = 'a cool day';
  else mood = 'a mild day';
  bits.push('All told, ' + mood);
  if (isNum(dp) && dp >= 70) bits.push('with that thick tropical air');
  if (isNum(cape) && cape >= 1000) bits.push('and storm energy building for the afternoon');
  return bits.join(' ') + '. Stay cool out there.';
}

function buildMarineBrief(areaName, marine, wind, opts) {
  const cur = (marine && marine.current) || {};
  const hourly = (marine && marine.hourly) || {};
  const windCur = (wind && wind.current) || {};

  const obsTime = clockPhrase(parseLocalIso(cur.time));
  const seaState = douglasSea(cur.wave_height);
  const waveFt = feetPhrase(cur.wave_height);
  const swellFt = feetPhrase(cur.swell_wave_height);
  const swellDir = fromCompass(cur.swell_wave_direction);
  const swellPer = isNum(cur.swell_wave_period) ? round(cur.swell_wave_period) : null;

  // wind comes from the FORECAST api (the marine endpoint has none) merged in
  const windLine = (() => {
    if (!isNum(windCur.wind_speed_10m)) return null;
    const spd = round(windCur.wind_speed_10m);
    const dir = fromCompass(windCur.wind_direction_10m);
    const force = beaufort(spd);
    let s = 'Winds on the water are ' + spd + ' miles per hour';
    if (dir) s += ' ' + dir;
    if (force) s += ', ' + force;
    if (isNum(windCur.wind_gusts_10m) && round(windCur.wind_gusts_10m) - spd >= 5) {
      s += ', gusting to ' + round(windCur.wind_gusts_10m);
    }
    const knots = round(kmhToKnots(windCur.wind_speed_10m * 1.609344));
    return s + ', or about ' + knots + ' knots.';
  })();

  // next-step trend from the hourly arrays (one hour out)
  let trendLine = null;
  if (hourly.time && hourly.wave_height) {
    const idx = hourIndex(hourly.time, cur.time);
    const nextIdx = idx >= 0 ? idx + 1 : 1;
    const nextFt = feetPhrase(hourly.wave_height[nextIdx]);
    if (nextFt) trendLine = 'Looking ahead an hour, seas trend near ' + nextFt + '.';
  }

  // When handing the desk to Lee on the Atlantic side, close with a pass-off
  // (and a little warning — Lee is a handful) instead of a hard sign-off.
  const handoff = opts && opts.handoffTo === 'lee';
  const closer = handoff
    ? "That's the Gulf side. Now, over to Lee on the Atlantic. Lee, try to behave."
    : 'This concludes the marine forecast for ' + areaName + '.';

  const lines = [
    'This is Samantha with your coastal marine forecast for ' + areaName + (obsTime ? ', as of ' + obsTime : '') + '.',
    seaState ? 'Seas are ' + seaState + (waveFt ? ', running about ' + waveFt : '') + '.' : null,
    (swellFt && swellDir) ? 'The primary swell is ' + swellFt + ' ' + swellDir + (swellPer !== null ? ', at a ' + swellPer + ' second period' : '') + '.' : null,
    windLine,
    waterTempNarrative(cur.sea_surface_temperature),
    currentNarrative(cur.ocean_current_velocity),
    trendLine,
    marineSignoff(cur, windCur),
    closer
  ];

  const facts = {
    speaker: 'samantha',
    area: areaName,
    waveM: isNum(cur.wave_height) ? cur.wave_height : null,
    swellM: isNum(cur.swell_wave_height) ? cur.swell_wave_height : null,
    seaState: seaState,
    windMph: isNum(windCur.wind_speed_10m) ? round(windCur.wind_speed_10m) : null,
    waterTempF: isNum(cur.sea_surface_temperature) ? round(cur.sea_surface_temperature) : null
  };
  return { text: joinLines(lines), facts };
}

// ocean_current_velocity comes back in km/h from the API.
function currentNarrative(kmh) {
  if (!isNum(kmh)) return null;
  const kt = round(kmhToKnots(kmh), 1);
  if (kt < 0.2) return null;
  return 'A surface current is running about ' + kt + ' knots.';
}

function marineSignoff(cur, windCur) {
  const wave = cur.wave_height;
  const wind = windCur.wind_speed_10m;
  if (isNum(wave) && wave < 0.5 && isNum(wind) && wind < 12) {
    return 'In short, a fine, easy day to be on the water.';
  }
  if (isNum(wave) && wave >= 2.5) {
    return 'In short, a rough day out there — small craft should use caution.';
  }
  return 'Fair conditions overall for the coast.';
}

// ===========================================================================
// LEE — the east-coast anchor. A glitchy, fourth-wall-breaking signal-gremlin
// with full Florida Man energy: stutters, talks to the viewer, and knows he
// lives inside the terminal.
// He is NOT a plain data reader: he LISTENS to what Alex and Samantha just said
// (their `facts`) and riffs on it, leads with the spiciest thing, and pulls in
// the rest of the dashboard from the signal core. Everything is deterministic —
// a rotating `seed` (bumped per brief by the voice module) shuffles phrasing so
// pressing the brief 5-6 times an hour never sounds the same twice. PG-13.
//
// Same two house rules: never speak "unknown" (missing fact → that line is just
// skipped), and any number he says is already converted/rounded.
// ===========================================================================

// Score Lee's possible reactions to Alex; higher = spicier = more Florida-man
// catnip. Returns sorted candidates [{priority, pool}], pool = phrasing options.
function alexReactions(f) {
  if (!f) return [];
  const c = [];
  const push = (priority, pool) => c.push({ priority, pool });

  if (isNum(f.high) && f.high >= 98) push(10, [
    'Alex says it is hitting ' + f.high + ' today. Cute. That is t-shirt weather down here, and I am not even WEARING the shirt.',
    f.high + ' degrees, Alex? My man, I fried an egg on my own forehead at ninety-five once. We are fine. We are FINE.',
    'Did Alex say ' + f.high + '? Hoo. That is the kind of heat that makes a man marry his box fan.'
  ]);
  else if (isNum(f.high) && f.high >= 95) push(8, [
    'A high of ' + f.high + ', Alex calls it. Adorable. I call it Tuesday.',
    'Alex is sweating over ' + f.high + ' degrees. Relax, Alex. Crank the air, grab a cold one, ride it out like the rest of us swamp people.'
  ]);

  if (isNum(f.dewPoint) && f.dewPoint >= 75) push(9, [
    'Alex called the air oppressive. Buddy, that is just Florida giving you a hug. A big, wet, unwanted hug.',
    'Dew point ' + f.dewPoint + ', Alex says. You do not breathe that air, you drink it. Through a straw. Sadly.'
  ]);
  else if (isNum(f.dewPoint) && f.dewPoint >= 70) push(6, [
    'Mugginess, Alex says. Yeah. My shirt has been stuck to my back since roughly two thousand and eleven.'
  ]);

  if (isNum(f.cape) && f.cape >= 2500) push(10, [
    'Storm fuel through the ROOF, Alex says. Good. I have been needing an excuse to stand in my yard and yell at the sky again.',
    'CAPE that high? Oh, the sky is LOADED, people. Lawn chairs out, phones up. This is free entertainment in Florida.'
  ]);
  else if (isNum(f.cape) && f.cape >= 1000) push(7, [
    'Alex flagged some storm energy building. Translation: the afternoon is gonna get loud. I love loud.'
  ]);

  if (isNum(f.rainPeak) && f.rainPeak >= 50) push(6, [
    'Rain coming, Alex says. A Florida rain. Forty-five seconds of biblical fury, then sunshine, like nothing happened. Gaslighting, but make it weather.'
  ]);

  if (isNum(f.windMph) && f.windMph < 3 && f.isNight) push(5, [
    'Dead calm and dark out, Alex? That is when the gators get romantic. Stay inside. Or do not. I am a voice in a box, not your father.'
  ]);
  else if (isNum(f.windMph) && f.windMph >= 18) push(6, [
    'Breezy inland, Alex says. Good. Maybe it will blow some of these lovebugs off my windshield.'
  ]);

  if (f.isNight && f.moonName) push(3, [
    'Alex mentioned the sky. I cannot see it. I live in here, under the green letters. But I trust him. Mostly.'
  ]);

  if (!c.length) push(1, [
    'Solid report, Alex. Real professional. Makes one of us.',
    'Thanks, Alex. You read the numbers, I read the ROOM. The room is Florida. The room is unwell.'
  ]);

  return c.sort((a, b) => b.priority - a.priority);
}

function samanthaReactions(f) {
  if (!f) return [];
  const c = [];
  const push = (priority, pool) => c.push({ priority, pool });

  if (isNum(f.waveM) && f.waveM >= 2.5) push(9, [
    'Rough on the west side, Samantha? Over here on the Atlantic we call that a kiddie pool. No offense. Some offense.'
  ]);
  else if (isNum(f.waveM) && f.waveM < 0.3) push(7, [
    'Samantha says the Gulf is like glass. GLASS. You could waterski behind a jet ski behind a, okay, I have said too much, forget I said anything.',
    'Flat as glass over there, huh. Boring. Beautiful, but boring. Come to the Atlantic, Sam, we have CHARACTER.'
  ]);
  else if (isNum(f.waveM) && f.waveM >= 1.25) push(6, [
    'Choppy on the Gulf, Samantha says. Respect. Chop builds character. And seasickness. Mostly seasickness.'
  ]);

  if (isNum(f.waterTempF) && f.waterTempF >= 85) push(8, [
    f.waterTempF + ' degree water on the Gulf, Sam? That is not an ocean, that is a SOUP. Get in. The bacteria are friendly. Mostly.'
  ]);
  else if (isNum(f.waterTempF) && f.waterTempF < 70) push(7, [
    'Cold water on the west side, Sam says. In Florida! Somebody check on the manatees, they get cranky.'
  ]);

  if (isNum(f.windMph) && f.windMph >= 18) push(6, [
    'Windy on the Gulf, huh, Sam. Hold onto your hat. And your cooler. Especially the cooler.'
  ]);

  if (!c.length) push(1, [
    'Nice work, Samantha. Smooth as ever. Now watch how the OTHER coast does it.',
    'Appreciate it, Sam. You take the sunsets, I will take the sunrises and the questionable decisions.'
  ]);

  return c.sort((a, b) => b.priority - a.priority);
}

// React to the rest of the machine — the signal core. Spiciest available wins;
// a pure-meta fourth-wall aside is always in the pool as a fallback.
function signalReactions(signals, areaWaterTemp) {
  const c = [];
  const push = (priority, pool) => c.push({ priority, pool });
  const s = signals || {};

  if (s.seismic && s.seismic.tsunami) push(10, [
    'And the signal core says a TSUNAMI flag is up somewhere on this rock. Not your coast. Probably. I am a weatherman, not a prophet, settle down.'
  ]);
  if (s.seismic && isNum(s.seismic.mag) && s.seismic.mag >= 5) push(8, [
    'Hold on, the seismographs just twitched. A magnitude ' + round(s.seismic.mag, 1) + ' cracked off near ' + (s.seismic.place || 'somewhere') + '. You felt nothing. You never do. Lucky you.',
    'OH. The earth just did a thing. Magnitude ' + round(s.seismic.mag, 1) + ', out by ' + (s.seismic.place || 'parts unknown') + '. We do not get those here. We get sinkholes. Way scarier. Whole Publix went down once.'
  ]);
  else if (s.seismic && isNum(s.seismic.count) && s.seismic.count > 0) push(4, [
    'The seismographs are gossiping, ' + s.seismic.count + ' little quakes on the board worldwide. The planet is restless. Are we not all.'
  ]);

  if (s.market && s.market.mover && isNum(s.market.mover.change) && Math.abs(s.market.mover.change) >= 8) {
    const m = s.market.mover;
    push(7, [
      'Your little money box says ' + m.name + ' is ' + (m.change >= 0 ? 'up' : 'down') + ' a screaming ' + Math.abs(round(m.change, 1)) + ' percent. Somebody is having a day. It is not me. I live in here.'
    ]);
  } else if (s.market && s.market.btc && isNum(s.market.btc.change) && Math.abs(s.market.btc.change) >= 3) {
    const b = s.market.btc;
    push(5, [
      'The ticker says Bitcoin is ' + (b.change >= 0 ? 'up' : 'down') + ' ' + Math.abs(round(b.change, 1)) + ' percent. I keep my savings in scratch-offs and canned goods, so, you know. Diversified.'
    ]);
  }

  if (s.radar && isNum(s.radar.count) && s.radar.count > 0) push(4, [
    'I count ' + s.radar.count + ' aircraft scratching across your Florida right now. Not one of them is coming for me. Not. One.'
  ]);

  // always-available pure-meta asides (fourth wall)
  push(1, [
    'You are still watching the little green letters, are you not. Good. Keeps us both employed.',
    'Somewhere above this terminal, Samantha has already gone quiet. It is just you and me and the swell now. Cozy.',
    'I can see you through the cathode glow. Kidding. Mostly. Probably. Anyway.'
  ]);

  return c.sort((a, b) => b.priority - a.priority);
}

// Lee's own east-coast data, in his voice — same ladders, different mouth.
function leeDataLines(cur, windCur, seed) {
  const lines = [];
  const seaState = douglasSea(cur.wave_height);
  const waveFt = feetPhrase(cur.wave_height);
  if (seaState) {
    lines.push(pick([
      'Out my way, the Atlantic is ' + seaState + (waveFt ? ', running about ' + waveFt : '') + '. ' + seaJoke(cur.wave_height),
      'My seas? ' + capitalize(seaState) + (waveFt ? ', call it ' + waveFt : '') + '. ' + seaJoke(cur.wave_height)
    ], seed, 1));
  }
  const swellFt = feetPhrase(cur.swell_wave_height);
  const swellDir = fromCompass(cur.swell_wave_direction);
  if (swellFt && swellDir) {
    lines.push('Swell is rolling in ' + swellFt + ' ' + swellDir + '. The ocean, doing its little breathing thing. Respect.');
  }
  if (isNum(windCur.wind_speed_10m)) {
    const spd = round(windCur.wind_speed_10m);
    const force = beaufort(spd);
    const dir = fromCompass(windCur.wind_direction_10m);
    lines.push('Wind is ' + spd + ' miles an hour' + (dir ? ' ' + dir : '') + (force ? ', ' + force : '') + '. ' + pick([
      'Perfect for losing a beach umbrella you will chase for half a mile.',
      'Just enough to make the palm trees do their little hula.',
      'Barely enough to dry the sweat. Barely.'
    ], seed, 2));
  }
  if (isNum(cur.sea_surface_temperature)) {
    const t = round(cur.sea_surface_temperature);
    lines.push('Water is ' + t + ' degrees. ' + (t >= 85
      ? 'Warm enough to poach a tourist. Dive in.'
      : t >= 78 ? 'Just right. Get in before the jellyfish RSVP.'
      : t >= 70 ? 'Bit brisk for us spoiled Floridians, but the snowbirds will call it tropical.'
      : 'Cold. For here. Manatee weather. Bundle up, sea cows.'));
  }
  return lines;
}

function seaJoke(waveM) {
  if (!isNum(waveM)) return 'The ocean is doing ocean things.';
  if (waveM < 0.3) return 'Smooth enough to propose on. Do not, though.';
  if (waveM < 1.25) return 'Just enough bump to feel alive and slightly nauseous.';
  if (waveM >= 2.5) return 'Small craft should stay home and watch me instead.';
  return 'A respectable chop. The Atlantic flexing.';
}

function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

function pickReaction(candidates, seed, salt) {
  if (!candidates.length) return null;
  // Lead with the spiciest, but let the seed occasionally drop to the runner-up
  // so identical data still varies press to press.
  const topN = Math.min(2, candidates.length);
  const chosen = candidates[((Number(seed) || 0) + (salt || 0)) % topN];
  return pick(chosen.pool, seed, salt);
}

function buildLeeBrief(areaName, marine, wind, signals, context, seed) {
  const cur = (marine && marine.current) || {};
  const windCur = (wind && wind.current) || {};
  const ctx = context || {};
  const obsTime = clockPhrase(parseLocalIso(cur.time));

  const coldOpen = pick([
    "Lee here. Lee, Lee, LEE, coming to you live from inside the machine, east coast desk, Daytona and the whole glorious Atlantic.",
    "It is, it is ME, Lee, breaking through on the east coast feed. Did you miss me? Do not answer, the microphone is one-way, tragically.",
    "Boom. Lee. Atlantic side. Still trapped in the terminal, still the best-looking voice you cannot see.",
    "And we are BACK, baby. Lee on the east coast, broadcasting from somewhere behind your screen. Hi. Hello. It is dark in here."
  ], seed, 0);

  const alexLine = pickReaction(alexReactions(ctx.inland), seed, 3);
  const samLine = pickReaction(samanthaReactions(ctx.west), seed, 5);
  const dataLines = leeDataLines(cur, windCur, seed);
  const signalLine = pickReaction(signalReactions(signals), seed, 7);

  const signoff = pick([
    "That is the Atlantic, that is Lee, and that is all the time the machine will give me. Back to you, the green letters, and whatever you call a life out there.",
    "I will be in here. I am always in here. Stay weird, Clermont. Lee, out. Way out.",
    "Catch you next refresh, you beautiful terminal-gazing weirdo. Lee, signing off before the system notices I am still talking.",
    "And that, as they do not say anywhere, is the east coast. Hug a gator. Do not actually. Lee out."
  ], seed, 9);

  const lines = [
    coldOpen + (obsTime ? ' Clock says ' + obsTime + ', for those of you keeping score.' : ''),
    alexLine,
    samLine,
    ...dataLines,
    signalLine,
    signoff
  ];
  const facts = { speaker: 'lee', area: areaName };
  return { text: joinLines(lines), facts };
}

module.exports = {
  buildInlandBrief,
  buildMarineBrief,
  buildLeeBrief,
  // exported for any future unit-checking / tinkering
  _internals: {
    comfortFromDewPoint, feelsLikeSpread, capeNarrative, uvNarrative,
    pressureTrend, beaufort, douglasSea, waterTempNarrative,
    daylightNarrative, moonPhase, rainTimingNarrative, compass, metersToMiles,
    alexReactions, samanthaReactions, signalReactions, pick
  }
};
