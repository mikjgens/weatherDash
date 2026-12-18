const path = require('path');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const narrative = require('./weatherNarrative');
const newscast = require('./newscastNarrative');
const store = require('../core/store');

// macOS ships a pile of novelty voices (Bells, Zarvox…) and the genuinely good
// ones (Enhanced/Premium) are opt-in downloads, so the voice we *want* may not
// be installed. `say -v <missing>` silently falls back to the system default —
// which is how the male "Alex" brief ended up sounding female. So instead of
// hard-coding a name, we read the installed list once and pick the best
// available voice of the right gender, preferring Enhanced/Premium quality.
//
// To get the much nicer voices: System Settings → Accessibility → Spoken
// Content → System Voice → Manage Voices… → download e.g. "Tom (Enhanced)" and
// "Ava (Premium)". They'll be picked up automatically next launch.
const MALE_VOICE_PREFS = [
  // Hand-picked for this dashboard (downloaded by the owner)
  'Jamie (Enhanced)',
  // Premium tier (best) — opt-in downloads
  'Tom (Premium)', 'Evan (Premium)', 'Nathan (Premium)', 'Aaron (Premium)',
  // Enhanced tier (very good) — opt-in downloads
  'Tom (Enhanced)', 'Evan (Enhanced)', 'Nathan (Enhanced)', 'Aaron (Enhanced)',
  'Eddy (Enhanced)', 'Reed (Enhanced)', 'Rocko (Enhanced)', 'Daniel (Enhanced)',
  // Default tier — usually preinstalled
  'Tom', 'Aaron', 'Alex', 'Daniel',
  'Reed (English (US))', 'Rocko (English (US))', 'Eddy (English (US))', 'Albert'
];

const FEMALE_VOICE_PREFS = [
  // Hand-picked for this dashboard (downloaded by the owner)
  'Matilda (Premium)',
  // Premium tier (best) — opt-in downloads
  'Ava (Premium)', 'Zoe (Premium)', 'Joelle (Premium)', 'Nicky (Premium)',
  // Enhanced tier (very good) — opt-in downloads
  'Ava (Enhanced)', 'Allison (Enhanced)', 'Samantha (Enhanced)', 'Zoe (Enhanced)',
  'Nicky (Enhanced)', 'Joelle (Enhanced)', 'Susan (Enhanced)',
  // Default tier — usually preinstalled
  'Ava', 'Samantha', 'Karen', 'Kathy',
  'Flo (English (US))', 'Sandy (English (US))', 'Shelley (English (US))'
];

function listInstalledVoices() {
  try {
    const out = spawnSync('say', ['-v', '?'], { encoding: 'utf8' });
    if (!out || out.status !== 0 || !out.stdout) return [];
    return out.stdout
      .split('\n')
      .map((line) => {
        const m = line.match(/^(.+?)\s+[a-z]{2}_[A-Z]{2}\b/);
        return m ? m[1].trim() : null;
      })
      .filter(Boolean);
  } catch (_) {
    return [];
  }
}

function pickVoice(installed, preferences, fallback) {
  for (const name of preferences) {
    if (installed.includes(name)) return name;
  }
  return fallback;
}

function createWeatherVoice(screen, logBox, avatarTranscript, radioControls) {
  const LAND_LAT = 28.54;
  const LAND_LON = -81.76;

  const WEST_COAST_LAT = 27.75;
  const WEST_COAST_LON = -83.10;

  const EAST_COAST_LAT = 29.25;
  const EAST_COAST_LON = -80.75;

  const WEST_AREA = "the Gulf waters off Saint Petersburg on Florida's west coast";
  const EAST_AREA = "the Atlantic waters off Daytona Beach on Florida's east coast";

  const WEATHER_REFRESH_MS = 10 * 60 * 1000;

  // Resolve real, installed voices for the FIVE characters of the broadcast
  // network. Never hard-code a `say` voice — a missing one silently falls back
  // to the system default (see voice auto-resolution in CLAUDE.md). To re-cast
  // a character, reorder its preference list.
  //   Alex     — male, inland weather              (Jamie)
  //   Samantha — female, west-coast marine         (Matilda)
  //   Lee      — male, east-coast marine, chaotic  (Lee)  — glitchy fourth-wall Florida Man
  //   Walter   — male, news desk, gravitas         (Daniel, British)
  //   Penny    — female, market desk, high energy  (Karen, Australian)
  const LEE_VOICE_PREFS = ['Lee (Enhanced)', 'Lee (Premium)', 'Lee', ...MALE_VOICE_PREFS];
  const NEWS_VOICE_PREFS = ['Daniel (Enhanced)', 'Daniel', 'Oliver (Enhanced)', 'Arthur (Enhanced)', ...MALE_VOICE_PREFS];
  const MARKET_VOICE_PREFS = ['Karen (Premium)', 'Karen (Enhanced)', 'Karen', 'Moira', 'Tessa', ...FEMALE_VOICE_PREFS];

  const installedVoices = listInstalledVoices();
  const MAIN_VOICE = pickVoice(installedVoices, MALE_VOICE_PREFS, 'Daniel');
  const MAIN_RATE = 185;

  const COASTAL_VOICE = pickVoice(installedVoices, FEMALE_VOICE_PREFS, 'Samantha');
  const COASTAL_RATE = 175;

  // Lee talks fast and a little manic — a glitchy boardwalk broadcast gremlin.
  // If Lee isn't installed he falls back to another male voice (so he won't
  // accidentally double as Alex unless that's all that's available).
  const LEE_VOICE = pickVoice(installedVoices, LEE_VOICE_PREFS, MAIN_VOICE);
  const LEE_RATE = 198;

  const NEWS_VOICE = pickVoice(installedVoices, NEWS_VOICE_PREFS, 'Daniel');
  const NEWS_RATE = 178;

  const MARKET_VOICE = pickVoice(installedVoices, MARKET_VOICE_PREFS, COASTAL_VOICE);
  const MARKET_RATE = 200;

  if (logBox) {
    logBox.log('VOICE WX: ANCHORS - ALEX=' + MAIN_VOICE + ' SAMANTHA=' + COASTAL_VOICE + ' LEE=' + LEE_VOICE + '.');
    logBox.log('VOICE WX: DESKS - WALTER(NEWS)=' + NEWS_VOICE + ' PENNY(MARKET)=' + MARKET_VOICE + '.');
  }

  const ALERT_SOUND_FILE = path.join(__dirname, '..', 'sfx', 'alert.wav');
  const ALERT_SOUND_DELAY_MS = 2600;

  let latestWeatherData = null;
  let latestWestMarineData = null;
  let latestWestWind = null;
  let latestEastMarineData = null;
  let latestEastWind = null;

  // Bumped once per broadcast so the deterministic narrative engines rotate
  // their phrasing — pressing a brief repeatedly never sounds the same twice.
  let briefSeed = 0;

  let lastWeatherUpdate = null;
  let westUpdated = 0, eastUpdated = 0;
  let isSpeaking = false;
  let isAlertSoundPlaying = false;

  // Covers the ENTIRE broadcast lifecycle — from the moment a broadcast is
  // accepted, through the alert tone and the inter-stage gaps, to the last
  // segment. isSpeaking/isAlertSoundPlaying each only cover PART of that, leaving
  // a ~3s "dead window" (tone finished, speech not yet started) where isBusy()
  // wrongly read false — which let a second [B] start a duplicate broadcast and
  // let the hourly chime ring straight over the brief. This single flag closes
  // that window for both the re-entry guard and the chime's isBusy() check.
  let broadcastActive = false;

  // Set true while another module (e.g. the hourly chime) is using the
  // speakers, so a brief won't start on top of it. The chime checks isBusy()
  // before ringing; this flag is the reverse guard so [B] yields to a chime.
  let externalAudioActive = false;

  // Persistent on/off toggle for spoken audio, flipped with [B] (see the key
  // handler). When muted, `say`/`afplay` is suppressed and the brief flows
  // silently (the transcript keeps typing). Survives across briefs until toggled.
  let isMuted = false;

  // Track the currently-running `say`/`afplay` child so it can be killed on
  // exit — otherwise a mid-sentence brief keeps talking after the app quits.
  let activeChild = null;

  // The narrative engine already emits fully-spoken prose (no abbreviations),
  // so this is mainly a whitespace tidy. The symbol replacements stay as a
  // defensive net, but each abbreviation is anchored with a word boundary —
  // without \b, a bare /ft/ turns "craft" into "cra feet" and /mph/ mangles
  // anything containing it. (That was a real latent bug.)
  function cleanForSpeech(text) {
    return String(text)
      .replace(/%/g, ' percent')
      .replace(/\bmph\b/g, ' miles per hour')
      .replace(/\bkts\b/g, ' knots')
      .replace(/\bft\b/g, ' feet')
      .replace(/°F/g, ' degrees Fahrenheit')
      .replace(/°/g, ' degrees ')
      .replace(/\bUV\b/g, ' U V ')
      .split('W/m²').join(' watts per square meter')
      .replace(/\binHg\b/g, ' inches of mercury')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanForTranscript(text) {
    return String(text)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function estimateSpeechDurationMs(text, rateWpm) {
    const words = String(text).trim().split(/\s+/).filter(Boolean).length;
    const safeWords = Math.max(words, 1);
    const safeRate = Math.max(Number(rateWpm) || 180, 120);
    const minutes = safeWords / safeRate;
    return Math.ceil(minutes * 60 * 1000) + 350;
  }

  function weatherCodeToText(code) {
    const map = {
      0: 'clear sky',
      1: 'mostly clear',
      2: 'partly cloudy',
      3: 'overcast',
      45: 'fog',
      48: 'depositing rime fog',
      51: 'light drizzle',
      53: 'moderate drizzle',
      55: 'dense drizzle',
      61: 'slight rain',
      63: 'moderate rain',
      65: 'heavy rain',
      80: 'slight rain showers',
      81: 'moderate rain showers',
      82: 'violent rain showers',
      95: 'thunderstorm'
    };
    return map[code] || 'unclassified weather';
  }

  // Reports are now built fresh at SPEAK time (see buildWeatherSegments) rather
  // than at fetch time, so Lee can react to the same brief's Alex/Samantha facts
  // and a per-press seed can rotate phrasing. The fetch layer just caches raw
  // payloads. Time comes from each payload's own `current.time`, not a shared
  // timestamp — that's what killed the old "forecast at an unknown time" race.
  function tagToday(parsed) {
    const current = (parsed && parsed.current) || {};
    if (parsed && parsed.daily && current.time) parsed.daily._todayKey = current.time.slice(0, 10);
    return parsed;
  }

  // --- segment builders: each returns [{speaker,title,voice,rate,text}] -------
  function seg(speaker, title, voice, rate, text) {
    return { speaker, title, voice, rate, text: cleanForSpeech(text) };
  }

  function buildWeatherSegments(seed) {
    const land = tagToday(latestWeatherData);
    const inland = narrative.buildInlandBrief(land, weatherCodeToText((land.current || {}).weather_code));
    const west = narrative.buildMarineBrief(WEST_AREA, latestWestMarineData, latestWestWind, { handoffTo: 'lee' });
    const lee = narrative.buildLeeBrief(
      EAST_AREA, latestEastMarineData, latestEastWind,
      store.getSignals(),
      { inland: inland.facts, west: west.facts },
      seed
    );
    return [
      seg('alex', 'INLAND WEATHER BRIEF', MAIN_VOICE, MAIN_RATE, inland.text),
      seg('samantha', 'WEST COAST MARINE', COASTAL_VOICE, COASTAL_RATE, west.text),
      seg('lee', 'EAST COAST MARINE', LEE_VOICE, LEE_RATE, lee.text)
    ];
  }

  function buildNewsSegments(seed) {
    const news = newscast.buildNewsBrief(store.getSignals(), seed);
    return [seg('walter', 'CENTRAL FLORIDA NEWS', NEWS_VOICE, NEWS_RATE, news.text)];
  }

  function buildMarketSegments(seed) {
    const mkt = newscast.buildMarketBrief(store.getSignals(), seed);
    return [seg('penny', 'MARKET DESK', MARKET_VOICE, MARKET_RATE, mkt.text)];
  }

  // The "total broadcast": weather, then news, then market, with brief spoken
  // bridges so the desks hand off to each other like a real bulletin.
  function buildTotalSegments(seed) {
    const bridgeToNews = seg('alex', 'STAND BY', MAIN_VOICE, MAIN_RATE,
      'That is your complete weather picture. Stay with us — the news desk is next.');
    const bridgeToMarket = seg('walter', 'STAND BY', NEWS_VOICE, NEWS_RATE,
      'And now, over to Penny at the market desk.');
    return [
      ...buildWeatherSegments(seed),
      bridgeToNews,
      ...buildNewsSegments(seed),
      bridgeToMarket,
      ...buildMarketSegments(seed)
    ];
  }

  function weatherDataReady() {
    return !!(latestWeatherData && latestWestMarineData && latestEastMarineData);
  }
  function newsDataReady() {
    const s = store.getSignals();
    return !!(s.news && s.news.headlines && s.news.headlines.length);
  }
  function marketDataReady() {
    const s = store.getSignals();
    return !!(s.market && s.market.assets && s.market.assets.length);
  }

  function fetchJson(url, onSuccess, onError) {
    const req = https.get(url, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        onError(new Error('HTTP ' + res.statusCode));
        return;
      }
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          onSuccess(parsed);
        } catch (err) {
          onError(err);
        }
      });
    });

    req.on('error', (err) => {
      onError(err);
    });
    // Settle the failure path explicitly on timeout. A BARE req.destroy() on a
    // still-pending socket is NOT guaranteed to emit 'error', which would leave
    // this fetch's callback (and, via refreshCoast, a Promise.all) unsettled
    // forever — a slow leak of dangling closures over days of uptime. Passing an
    // error makes Node emit 'error', routing through req.on('error') exactly once.
    req.setTimeout(8000, () => req.destroy(new Error('request timeout')));
  }

  // Promise wrapper around the raw fetchJson so a marine report can wait on BOTH
  // its wave data (marine endpoint) and its wind data (forecast endpoint).
  function fetchJsonP(url) {
    return new Promise((resolve, reject) => fetchJson(url, resolve, reject));
  }

  function buildLandUrl() {
    return 'https://api.open-meteo.com/v1/forecast' +
      '?latitude=' + LAND_LAT +
      '&longitude=' + LAND_LON +
      '&timezone=America%2FNew_York' +
      '&temperature_unit=fahrenheit' +
      '&wind_speed_unit=mph' +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,dew_point_2m,' +
      'precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,' +
      'wind_gusts_10m,visibility,surface_pressure,pressure_msl,uv_index,cape,is_day' +
      '&hourly=pressure_msl,precipitation_probability,temperature_2m' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,' +
      'sunrise,sunset,daylight_duration,uv_index_max,wind_gusts_10m_max,wind_direction_10m_dominant' +
      // past_days gives us yesterday's daylight for the "X minutes longer" line
      '&past_days=1&forecast_days=2';
  }

  // Waves, swell, sea-surface temperature and surface current — the marine
  // endpoint has NO wind (it returns nulls), so wind comes from buildWindUrl.
  function buildMarineWaveUrl(lat, lon) {
    return 'https://marine-api.open-meteo.com/v1/marine' +
      '?latitude=' + lat +
      '&longitude=' + lon +
      '&timezone=America%2FNew_York' +
      '&temperature_unit=fahrenheit' +
      '&current=wave_height,wave_direction,wave_period,wind_wave_height,wind_wave_direction,' +
      'wind_wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,' +
      'sea_surface_temperature,ocean_current_velocity' +
      '&hourly=wave_height';
  }

  // Wind for an offshore point — pulled from the regular forecast API, since
  // the marine API simply doesn't carry wind variables.
  function buildWindUrl(lat, lon) {
    return 'https://api.open-meteo.com/v1/forecast' +
      '?latitude=' + lat +
      '&longitude=' + lon +
      '&timezone=America%2FNew_York' +
      '&wind_speed_unit=mph' +
      '&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m';
  }

  // Caches BOTH wave data (marine endpoint) and wind data (forecast endpoint)
  // for a coast — wind lives on the forecast API because the marine one has none.
  function refreshCoast(label, lat, lon, onReady) {
    Promise.all([
      fetchJsonP(buildMarineWaveUrl(lat, lon)),
      fetchJsonP(buildWindUrl(lat, lon))
    ])
      .then(([waves, wind]) => {
        onReady(waves, wind);
        if (logBox) logBox.log('VOICE WX: ' + label + ' MARINE CACHE READY.');
      })
      .catch(() => {
        if (logBox) logBox.log('VOICE WX ERROR: ' + label + ' MARINE FETCH FAILED.');
      });
  }

  // Push compact live conditions to the signal core so the avatar can render
  // the real weather. Null-safe: only fields that exist are published.
  function publishWeatherSignal(parsed) {
    const c = (parsed && parsed.current) || {};
    const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
    store.setSignal('weather', {
      temp: num(c.temperature_2m),
      feelsLike: num(c.apparent_temperature),
      windMph: num(c.wind_speed_10m),
      gustMph: num(c.wind_gusts_10m),
      windDir: num(c.wind_direction_10m),
      humidity: num(c.relative_humidity_2m),
      precip: num(c.precipitation),
      cape: num(c.cape),
      pressure: num(c.pressure_msl),
      code: num(c.weather_code),
      isDay: c.is_day ? 1 : 0
    });
  }

  function refreshAllWeather() {
    if (logBox) logBox.log('VOICE WX: REFRESHING CACHED WEATHER AND COASTAL DATA...');

    fetchJson(
      buildLandUrl(),
      (parsed) => {
        latestWeatherData = parsed;
        lastWeatherUpdate = new Date();
        publishWeatherSignal(parsed);
        if (logBox) logBox.log('VOICE WX: LAND WEATHER CACHE READY.');
      },
      () => {
        if (logBox) logBox.log('VOICE WX ERROR: LAND WEATHER FETCH FAILED.');
      }
    );

    refreshCoast('WEST COAST', WEST_COAST_LAT, WEST_COAST_LON, (waves, wind) => {
      westUpdated = Date.now();
      latestWestMarineData = waves;
      latestWestWind = wind;
    });

    refreshCoast('EAST COAST', EAST_COAST_LAT, EAST_COAST_LON, (waves, wind) => {
      eastUpdated = Date.now();
      latestEastMarineData = waves;
      latestEastWind = wind;
    });
  }

  // The segment currently being played, so unmuting can re-speak it from the
  // top (say can't resume a sentence mid-word). Bumped each speakCommand call;
  // a stale `say` close whose generation no longer matches is ignored.
  let currentSegment = null;
  let speakGen = 0;

  // Hold for `ms` without producing audio, then advance the brief. Used when a
  // segment is muted so the transcript animation stays roughly in sync. Exposes
  // a killable handle on activeChild so stop()/exit/unmute can cancel it.
  function holdSilently(ms, done) {
    const timer = setTimeout(() => {
      if (activeChild && activeChild._silentTimer === timer) activeChild = null;
      done(null);
    }, ms);
    activeChild = { _silentTimer: timer, kill: () => clearTimeout(timer) };
  }

  function speakCommand(voice, rate, text, done) {
    currentSegment = { voice, rate, text, done };
    const myGen = ++speakGen;

    // Already muted before this segment started — skip `say` entirely.
    if (isMuted) {
      holdSilently(estimateSpeechDurationMs(text, rate), done);
      return;
    }

    const startedAt = Date.now();
    const child = spawn('say', ['-v', voice, '-r', String(rate), text], {
      stdio: 'ignore'
    });
    activeChild = child;

    child.on('error', (error) => {
      if (myGen !== speakGen) return;
      if (activeChild === child) activeChild = null;
      done(error);
    });

    child.on('close', (code) => {
      // Superseded by an unmute/restart of this same segment — that newer call
      // owns the continuation now, so this stale close does nothing.
      if (myGen !== speakGen) return;
      if (activeChild === child) activeChild = null;

      // Muted mid-sentence: we killed `say` on purpose. Don't treat it as an
      // error — finish out this segment silently so the brief keeps flowing.
      if (child._mutedKill) {
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(estimateSpeechDurationMs(text, rate) - elapsed, 0);
        holdSilently(remaining, done);
        return;
      }

      if (code !== 0) {
        done(new Error('say exited with code ' + code));
        return;
      }
      done(null);
    });
  }

  // Re-speak the segment that's playing right now, from the top, with audio.
  // Used when the operator unmutes mid-brief so sound returns immediately
  // instead of waiting out the rest of a silent segment.
  function resumeCurrentSegment() {
    if (!currentSegment) return;
    if (activeChild && typeof activeChild.kill === 'function') {
      try { activeChild.kill(); } catch (_) {}
    }
    activeChild = null;
    const seg = currentSegment;
    speakCommand(seg.voice, seg.rate, seg.text, seg.done);
  }

  function playAlertSound(done) {
    const child = spawn('afplay', [ALERT_SOUND_FILE], {
      stdio: 'ignore'
    });
    activeChild = child;

    child.on('error', (error) => {
      if (activeChild === child) activeChild = null;
      done(error);
    });

    child.on('close', () => {
      if (activeChild === child) activeChild = null;
      done(null);
    });
  }

  function setMuteIndicator(state) {
    if (avatarTranscript && typeof avatarTranscript.setMuted === 'function') {
      avatarTranscript.setMuted(state);
    }
  }

  // [B] flips spoken audio on/off mid-brief.
  function toggleMute() {
    isMuted = !isMuted;
    setMuteIndicator(isMuted);
    if (logBox) {
      logBox.log(isMuted ? 'VOICE WX: BRIEF AUDIO MUTED.' : 'VOICE WX: BRIEF AUDIO UNMUTED.');
    }

    if (isMuted) {
      // Silence the currently-playing child. Skip silent holds (nothing to cut)
      // and tag real `say` children so their close handler keeps the brief
      // flowing silently rather than erroring. Leave the alert TONE alone — it's
      // the one deliberate sonic moment and it's short; let it ring out and the
      // (now muted) speech chain that follows simply runs silent.
      if (activeChild && !activeChild._silentTimer && !isAlertSoundPlaying &&
          typeof activeChild.kill === 'function') {
        activeChild._mutedKill = true;
        try { activeChild.kill(); } catch (_) {}
      }
      // No anchor talking now — bring the music back up to full.
      restoreRadio();
    } else if (isSpeaking) {
      // Unmuting during a brief: bring sound back right away by re-speaking the
      // current segment instead of waiting out its remaining silent hold, and
      // re-duck the music under the returning voice.
      duckRadio();
      resumeCurrentSegment();
    }
  }

  // Kill any in-flight speech/alert audio. Called by app.js on exit so the
  // dashboard doesn't keep talking after the terminal closes.
  function stop() {
    if (activeChild) {
      try { activeChild.kill(); } catch (_) {}
      activeChild = null;
    }
  }

  // True while a weather brief is actively talking — the hourly chime checks
  // this and waits rather than ringing over a brief.
  function isBusy() {
    return isSpeaking || isAlertSoundPlaying || broadcastActive;
  }

  // Let another audio source (the hourly chime) claim the speakers so a brief
  // won't start on top of it.
  function setExternalAudioActive(state) {
    externalAudioActive = !!state;
  }

  function runSegment(speakerName, title, voice, rate, spokenText, done) {
    const transcriptText = cleanForTranscript(spokenText);
    const estimatedDurationMs = estimateSpeechDurationMs(spokenText, rate);

    if (avatarTranscript) {
      avatarTranscript.beginSegment(speakerName, title);
      avatarTranscript.setSpeechActive(true);
      avatarTranscript.typeTextSynced(transcriptText, estimatedDurationMs, () => {});
    }

    speakCommand(voice, rate, spokenText, (err) => {
      if (avatarTranscript) {
        avatarTranscript.setSpeechActive(false);
        avatarTranscript.finishTypingNow();
      }
      done(err);
    });
  }

  // Walk a list of segments in order, advancing on each `say` close, aborting
  // the whole run if one segment errors. Generic over any broadcast.
  function runChain(segments, i, onAllDone) {
    if (i >= segments.length) { onAllDone(); return; }
    const s = segments[i];
    runSegment(s.speaker, s.title, s.voice, s.rate, s.text, (err) => {
      if (err) {
        isSpeaking = false;
        broadcastActive = false;
        if (avatarTranscript) avatarTranscript.abortTyping();
        restoreRadio();
        if (logBox) logBox.log('VOICE WX ERROR: SAY FAILED (' + s.title + ') - ' + err.message);
        return;
      }
      runChain(segments, i + 1, onAllDone);
    });
  }

  // Duck the music while any broadcast talks, restore it after (only if WE
  // paused it). Null-safe if the radio isn't wired.
  function duckRadio() {
    if (radioControls && typeof radioControls.duckForBroadcast === 'function') {
      try { radioControls.duckForBroadcast(); } catch (_) {}
    }
  }
  function restoreRadio() {
    if (radioControls && typeof radioControls.unduckAfterBroadcast === 'function') {
      try { radioControls.unduckAfterBroadcast(); } catch (_) {}
    }
  }

  // The one true broadcast runner: shared alert tone, transcript reset, radio
  // ducking, and the segment chain. Every broadcast ([B]/[I]/[K]/[T]) goes
  // through here, so audio coordination and mute work identically for all.
  function playBroadcast(label, buildSegments, isReady, readyMsg) {
    if (isSpeaking || isAlertSoundPlaying || broadcastActive) {
      if (logBox) logBox.log('VOICE WX: BROADCAST ALREADY IN PROGRESS.');
      return;
    }
    if (externalAudioActive) {
      if (logBox) logBox.log('VOICE WX: HOLD - HOURLY CHIME IS RINGING.');
      return;
    }
    if (!isReady()) {
      if (logBox) logBox.log('VOICE WX: ' + readyMsg);
      return;
    }

    let segments;
    try {
      segments = buildSegments(++briefSeed);
    } catch (buildErr) {
      if (logBox) logBox.log('VOICE WX ERROR: COULD NOT BUILD ' + label + ' - ' + buildErr.message);
      return;
    }
    if (!segments || !segments.length) {
      if (logBox) logBox.log('VOICE WX: NOTHING TO SAY FOR ' + label + '.');
      return;
    }

    // Claim the whole broadcast lifecycle up front (closes the dead window —
    // see the broadcastActive declaration). Cleared on completion or error.
    broadcastActive = true;
    isAlertSoundPlaying = true;
    duckRadio();
    if (logBox) logBox.log('VOICE WX: ' + label + ' - ALERT TONE.');

    playAlertSound((soundErr) => {
      isAlertSoundPlaying = false;
      if (soundErr && logBox) {
        logBox.log('VOICE WX ERROR: ALERT SOUND FAILED - ' + soundErr.message);
        logBox.log('VOICE WX: CONTINUING WITHOUT ALERT SOUND.');
      }

      setTimeout(() => {
        if (isSpeaking) return;
        isSpeaking = true;
        if (avatarTranscript) avatarTranscript.clearTranscriptForNewSession();
        if (logBox) logBox.log('VOICE WX: SPEAKING ' + label + '.');

        setTimeout(() => {
          runChain(segments, 0, () => {
            isSpeaking = false;
            broadcastActive = false;
            restoreRadio();
            if (avatarTranscript) avatarTranscript.endBroadcast();
            if (logBox) logBox.log('VOICE WX: ' + label + ' COMPLETE.');
          });
        }, 450);
      }, ALERT_SOUND_DELAY_MS);
    });
  }

  function speakLatestBrief() {
    playBroadcast('WEATHER BRIEF', buildWeatherSegments, weatherDataReady,
      'NO FULL WEATHER DATA YET. PLEASE WAIT.');
  }
  function speakNews() {
    playBroadcast('NEWS BRIEF', buildNewsSegments, newsDataReady,
      'NO NEWS FEED CACHED YET. PLEASE WAIT.');
  }
  function speakMarket() {
    playBroadcast('MARKET BRIEF', buildMarketSegments, marketDataReady,
      'NO MARKET DATA CACHED YET. PLEASE WAIT.');
  }
  function speakTotal() {
    playBroadcast('TOTAL BROADCAST', buildTotalSegments, weatherDataReady,
      'NO FULL WEATHER DATA YET. PLEASE WAIT.');
  }

  // Each broadcast key: starts that broadcast, or — if one is already running —
  // toggles mute (only one broadcast plays at a time, so any key mutes it).
  function bindBroadcastKey(keys, starter) {
    screen.key(keys, () => {
      if (isSpeaking || isAlertSoundPlaying || broadcastActive) toggleMute();
      else starter();
    });
  }
  bindBroadcastKey(['b', 'B'], speakLatestBrief); // weather
  bindBroadcastKey(['i', 'I'], speakNews);        // Central Florida news
  bindBroadcastKey(['k', 'K'], speakMarket);      // market desk
  bindBroadcastKey(['t', 'T'], speakTotal);       // full bulletin

  refreshAllWeather();
  setInterval(refreshAllWeather, WEATHER_REFRESH_MS);

  return {
    // A read-only desk for the web player. Never start Mac audio from a request.
    bulletin(desk, seed) {
      const fresh = time => time && Date.now() - time < 2 * WEATHER_REFRESH_MS;
      const weather = fresh(lastWeatherUpdate) && fresh(westUpdated) && fresh(eastUpdated);
      const news = newsDataReady() && fresh(store.updatedAt.news);
      const market = marketDataReady() && fresh(store.updatedAt.market);
      if (desk === 'news' && news) return buildNewsSegments(seed);
      if (desk === 'market' && market) return buildMarketSegments(seed);
      if (desk === 'total' && weather && news && market) return buildTotalSegments(seed);
      if (desk === 'weather' || desk === 'total') {
        if (weather) return buildWeatherSegments(seed);
        if (fresh(lastWeatherUpdate)) {
          const land = tagToday(latestWeatherData);
          const inland = narrative.buildInlandBrief(land, weatherCodeToText(land.current.weather_code));
          return [seg('alex', 'INLAND WEATHER BRIEF', MAIN_VOICE, MAIN_RATE, inland.text)];
        }
      }
      return [];
    },
    speakLatestBrief,
    speakNews,
    speakMarket,
    speakTotal,
    refreshAllWeather,
    stop,
    isBusy,
    setExternalAudioActive
  };
}

module.exports = { createWeatherVoice };