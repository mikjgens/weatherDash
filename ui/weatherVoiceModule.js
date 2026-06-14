const path = require('path');
const https = require('https');
const { spawn, spawnSync } = require('child_process');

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

function createWeatherVoice(screen, logBox, avatarTranscript) {
  const LAND_LAT = 28.54;
  const LAND_LON = -81.76;

  const WEST_COAST_LAT = 27.75;
  const WEST_COAST_LON = -83.10;

  const EAST_COAST_LAT = 29.25;
  const EAST_COAST_LON = -80.75;

  const WEATHER_REFRESH_MS = 10 * 60 * 1000;

  // Resolve real, installed voices for the two characters. Alex is the male
  // inland anchor; Samantha is the female coastal anchor. Falls back to a
  // best-guess if nothing matches (say then uses the system default).
  const installedVoices = listInstalledVoices();
  const MAIN_VOICE = pickVoice(installedVoices, MALE_VOICE_PREFS, 'Daniel');
  const MAIN_RATE = 185;

  const COASTAL_VOICE = pickVoice(installedVoices, FEMALE_VOICE_PREFS, 'Samantha');
  const COASTAL_RATE = 175;

  if (logBox) {
    logBox.log('VOICE WX: ANCHOR VOICES - ALEX=' + MAIN_VOICE + ' / SAMANTHA=' + COASTAL_VOICE + '.');
  }

  const ALERT_SOUND_FILE = path.join(__dirname, '..', 'sfx', 'alertAOL.mp3');
  const ALERT_SOUND_DELAY_MS = 2600;

  let latestWeatherData = null;
  let latestWestMarineData = null;
  let latestEastMarineData = null;

  let latestMainReport = 'Weather voice module online. No cached report yet.';
  let latestWestMarineReport = 'West coast marine forecast is not cached yet.';
  let latestEastMarineReport = 'East coast marine forecast is not cached yet.';

  let lastWeatherUpdate = null;
  let isSpeaking = false;
  let isAlertSoundPlaying = false;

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

  function cleanForSpeech(text) {
    return String(text)
      .replace(/%/g, ' percent')
      .replace(/mph/g, ' miles per hour')
      .replace(/kts/g, ' knots')
      .replace(/ft/g, ' feet')
      .replace(/°F/g, ' degrees Fahrenheit')
      .replace(/°/g, ' degrees ')
      .replace(/UV/g, ' U V ')
      .split('W/m²').join(' watts per square meter')
      .replace(/inHg/g, ' inches of mercury')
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

  function degreesToCompass(deg) {
    if (deg === null || deg === undefined || Number.isNaN(Number(deg))) {
      return 'unknown direction';
    }

    const dirs = [
      'north',
      'north northeast',
      'northeast',
      'east northeast',
      'east',
      'east southeast',
      'southeast',
      'south southeast',
      'south',
      'south southwest',
      'southwest',
      'west southwest',
      'west',
      'west northwest',
      'northwest',
      'north northwest'
    ];

    const index = Math.round(Number(deg) / 22.5) % 16;
    return dirs[index];
  }

  function formatValue(value, fallback = 'unknown') {
    return value === null || value === undefined || Number.isNaN(Number(value))
      ? fallback
      : value;
  }

  function numberToWords(num) {
    const ones = [
      'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
      'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
      'seventeen', 'eighteen', 'nineteen'
    ];

    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];

    const n = Number(num);

    if (Number.isNaN(n)) return 'unknown';
    if (n < 20) return ones[n];

    const ten = Math.floor(n / 10);
    const one = n % 10;

    if (one === 0) return tens[ten];
    return tens[ten] + ' ' + ones[one];
  }

  function timeToSpeech(dateObj) {
    if (!dateObj || Number.isNaN(dateObj.getTime())) return 'an unknown time';

    let hours = dateObj.getHours();
    const minutes = dateObj.getMinutes();
    const suffix = hours >= 12 ? 'P M' : 'A M';

    hours = hours % 12;
    if (hours === 0) hours = 12;

    const hourWords = numberToWords(hours);

    if (minutes === 0) {
      return hourWords + " o'clock " + suffix;
    }

    if (minutes < 10) {
      return hourWords + ' oh ' + numberToWords(minutes) + ' ' + suffix;
    }

    return hourWords + ' ' + numberToWords(minutes) + ' ' + suffix;
  }

  function buildMainReport(parsed) {
    const current = parsed.current || {};
    const daily = parsed.daily || {};
    const spokenTime = lastWeatherUpdate ? timeToSpeech(lastWeatherUpdate) : 'an unknown time';

    const conditionText = weatherCodeToText(current.weather_code);
    const dayNightText = current.is_day ? 'daylight conditions are active' : 'night operations are active';
    const todayHigh = daily.temperature_2m_max ? daily.temperature_2m_max[0] : 'unknown';
    const todayLow = daily.temperature_2m_min ? daily.temperature_2m_min[0] : 'unknown';
    const rainChance = daily.precipitation_probability_max ? daily.precipitation_probability_max[0] : 'unknown';

    const report = `
This is the forecast at ${spokenTime}.
Current conditions in Clermont, Florida show ${conditionText}, and ${dayNightText}.
Air temperature is ${formatValue(current.temperature_2m)} degrees Fahrenheit, with an apparent temperature of ${formatValue(current.apparent_temperature)} degrees Fahrenheit.
Relative humidity is ${formatValue(current.relative_humidity_2m)} percent.
Wind speed is ${formatValue(current.wind_speed_10m)} miles per hour from ${formatValue(current.wind_direction_10m)} degrees.
Cloud cover is ${formatValue(current.cloud_cover)} percent, and visibility is ${formatValue(current.visibility)} feet.
Today's projected high is ${todayHigh} degrees Fahrenheit, and the projected low is ${todayLow} degrees Fahrenheit.
Maximum precipitation probability today is ${rainChance} percent.
Now let's go to Samantha for your coastal forecast.
    `;

    return cleanForSpeech(report);
  }

  function buildMarineReport(areaName, parsed) {
    const current = parsed.current || {};
    const hourly = parsed.hourly || {};
    const spokenTime = lastWeatherUpdate ? timeToSpeech(lastWeatherUpdate) : 'an unknown time';

    const seas = formatValue(current.wave_height);
    const seasDirection = degreesToCompass(current.wave_direction);
    const seasPeriod = formatValue(current.wave_period);

    const windWaveHeight = formatValue(current.wind_wave_height);
    const windWaveDirection = degreesToCompass(current.wind_wave_direction);
    const windWavePeriod = formatValue(current.wind_wave_period);

    const swellHeight = formatValue(current.swell_wave_height);
    const swellDirection = degreesToCompass(current.swell_wave_direction);
    const swellPeriod = formatValue(current.swell_wave_period);

    const windSpeed = formatValue(current.wind_speed_10m);
    const windDirection = degreesToCompass(current.wind_direction_10m);
    const windGust = formatValue(current.wind_gusts_10m);

    const nextSeas = hourly.wave_height ? formatValue(hourly.wave_height[1]) : 'unknown';
    const nextWind = hourly.wind_speed_10m ? formatValue(hourly.wind_speed_10m[1]) : 'unknown';
    const nextGust = hourly.wind_gusts_10m ? formatValue(hourly.wind_gusts_10m[1]) : 'unknown';

    const report = `
This is Samantha with your coastal forecast for ${areaName}.
This is the forecast at ${spokenTime}.
Seas are running ${seas} meters from the ${seasDirection}, with a dominant period of ${seasPeriod} seconds.
Wind waves are ${windWaveHeight} meters from the ${windWaveDirection}, with a period of ${windWavePeriod} seconds.
Primary swell is ${swellHeight} meters from the ${swellDirection}, with a swell period of ${swellPeriod} seconds.
Winds are ${windSpeed} miles per hour from the ${windDirection}, with gusts up to ${windGust} miles per hour.
Looking ahead to the next forecast step, seas trend near ${nextSeas} meters, with sustained winds near ${nextWind} miles per hour and gusts near ${nextGust} miles per hour.
This concludes the coastal forecast for ${areaName}.
    `;

    return cleanForSpeech(report);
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
    req.setTimeout(8000, () => req.destroy());
  }

  function refreshAllWeather() {
    if (logBox) logBox.log('VOICE WX: REFRESHING CACHED WEATHER AND COASTAL BRIEF...');

    const landUrl =
      'https://api.open-meteo.com/v1/forecast' +
      '?latitude=' + LAND_LAT +
      '&longitude=' + LAND_LON +
      '&timezone=America%2FNew_York' +
      '&temperature_unit=fahrenheit' +
      '&wind_speed_unit=mph' +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility,is_day' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max';

    const westMarineUrl =
      'https://marine-api.open-meteo.com/v1/marine' +
      '?latitude=' + WEST_COAST_LAT +
      '&longitude=' + WEST_COAST_LON +
      '&timezone=America%2FNew_York' +
      '&wind_speed_unit=mph' +
      '&current=wave_height,wave_direction,wave_period,wind_wave_height,wind_wave_direction,wind_wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
      '&hourly=wave_height,wind_speed_10m,wind_gusts_10m';

    const eastMarineUrl =
      'https://marine-api.open-meteo.com/v1/marine' +
      '?latitude=' + EAST_COAST_LAT +
      '&longitude=' + EAST_COAST_LON +
      '&timezone=America%2FNew_York' +
      '&wind_speed_unit=mph' +
      '&current=wave_height,wave_direction,wave_period,wind_wave_height,wind_wave_direction,wind_wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
      '&hourly=wave_height,wind_speed_10m,wind_gusts_10m';

    fetchJson(
      landUrl,
      (parsed) => {
        latestWeatherData = parsed;
        lastWeatherUpdate = new Date();
        latestMainReport = buildMainReport(parsed);
        if (logBox) logBox.log('VOICE WX: LAND WEATHER CACHE READY.');
      },
      () => {
        if (logBox) logBox.log('VOICE WX ERROR: LAND WEATHER FETCH FAILED.');
      }
    );

    fetchJson(
      westMarineUrl,
      (parsed) => {
        latestWestMarineData = parsed;
        latestWestMarineReport = buildMarineReport(
          "the Gulf waters off Saint Petersburg on Florida's west coast",
          parsed
        );
        if (logBox) logBox.log('VOICE WX: WEST COAST MARINE CACHE READY.');
      },
      () => {
        if (logBox) logBox.log('VOICE WX ERROR: WEST COAST MARINE FETCH FAILED.');
      }
    );

    fetchJson(
      eastMarineUrl,
      (parsed) => {
        latestEastMarineData = parsed;
        latestEastMarineReport = buildMarineReport(
          "the Atlantic waters off Daytona Beach on Florida's east coast",
          parsed
        );
        if (logBox) logBox.log('VOICE WX: EAST COAST MARINE CACHE READY.');
      },
      () => {
        if (logBox) logBox.log('VOICE WX ERROR: EAST COAST MARINE FETCH FAILED.');
      }
    );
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
      // flowing silently rather than erroring.
      if (activeChild && !activeChild._silentTimer && typeof activeChild.kill === 'function') {
        activeChild._mutedKill = true;
        try { activeChild.kill(); } catch (_) {}
      }
    } else if (isSpeaking) {
      // Unmuting during a brief: bring sound back right away by re-speaking the
      // current segment instead of waiting out its remaining silent hold.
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
    return isSpeaking || isAlertSoundPlaying;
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

  function speakLatestBrief() {
    if (isSpeaking || isAlertSoundPlaying) {
      if (logBox) logBox.log('VOICE WX: BRIEF ALREADY IN PROGRESS.');
      return;
    }

    if (externalAudioActive) {
      if (logBox) logBox.log('VOICE WX: HOLD - HOURLY CHIME IS RINGING.');
      return;
    }

    if (!latestWeatherData || !latestWestMarineData || !latestEastMarineData) {
      if (logBox) logBox.log('VOICE WX: NO FULL CACHED REPORT YET. PLEASE WAIT.');
      return;
    }

    isAlertSoundPlaying = true;

    if (logBox) {
      logBox.log('VOICE WX: PLAYING ALERT TONE BEFORE FULL BRIEF.');
    }

    playAlertSound((soundErr) => {
      isAlertSoundPlaying = false;

      if (soundErr) {
        if (logBox) {
          logBox.log('VOICE WX ERROR: ALERT SOUND FAILED - ' + soundErr.message);
          logBox.log('VOICE WX: CONTINUING WITHOUT ALERT SOUND.');
        }
      }

      setTimeout(() => {
        if (isSpeaking) {
          return;
        }

        isSpeaking = true;

        if (avatarTranscript) {
          avatarTranscript.clearTranscriptForNewSession();
        }

        if (logBox) {
          const stamp = lastWeatherUpdate ? lastWeatherUpdate.toLocaleTimeString() : 'UNKNOWN';
          logBox.log('VOICE WX: SPEAKING FULL WEATHER AND COASTAL BRIEF FROM ' + stamp + '.');
        }

        setTimeout(() => {
          runSegment(
            'alex',
            'INLAND WEATHER BRIEF',
            MAIN_VOICE,
            MAIN_RATE,
            latestMainReport,
            (mainErr) => {
              if (mainErr) {
                isSpeaking = false;
                if (avatarTranscript) avatarTranscript.abortTyping();
                if (logBox) logBox.log('VOICE WX ERROR: MAIN SAY COMMAND FAILED - ' + mainErr.message);
                return;
              }

              runSegment(
                'samantha',
                'WEST COAST MARINE',
                COASTAL_VOICE,
                COASTAL_RATE,
                latestWestMarineReport,
                (westErr) => {
                  if (westErr) {
                    isSpeaking = false;
                    if (avatarTranscript) avatarTranscript.abortTyping();
                    if (logBox) logBox.log('VOICE WX ERROR: WEST COAST SAY COMMAND FAILED - ' + westErr.message);
                    return;
                  }

                  runSegment(
                    'samantha',
                    'EAST COAST MARINE',
                    COASTAL_VOICE,
                    COASTAL_RATE,
                    latestEastMarineReport,
                    (eastErr) => {
                      isSpeaking = false;

                      if (eastErr) {
                        if (avatarTranscript) avatarTranscript.abortTyping();
                        if (logBox) logBox.log('VOICE WX ERROR: EAST COAST SAY COMMAND FAILED - ' + eastErr.message);
                        return;
                      }

                      if (avatarTranscript) {
                        avatarTranscript.endBroadcast();
                      }

                      if (logBox) logBox.log('VOICE WX: FULL BRIEF COMPLETE.');
                    }
                  );
                }
              );
            }
          );
        }, 450);
      }, ALERT_SOUND_DELAY_MS);
    });
  }

  screen.key(['b', 'B'], () => {
    // First press starts the brief; a press while it's running mutes/unmutes
    // the audio without stopping the on-screen transcript.
    if (isSpeaking || isAlertSoundPlaying) {
      toggleMute();
    } else {
      speakLatestBrief();
    }
  });

  refreshAllWeather();
  setInterval(refreshAllWeather, WEATHER_REFRESH_MS);

  return {
    speakLatestBrief,
    refreshAllWeather,
    stop,
    isBusy,
    setExternalAudioActive
  };
}

module.exports = { createWeatherVoice };