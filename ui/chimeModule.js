const { spawn, spawnSync } = require('child_process');

// HOURLY CHIME — a town-clock striking the hour in macOS's singing "Bells"
// voice. Gives a single strike, then announces the time once, with little
// flourishes at noon, midnight, and the small hours. (It used to strike once per
// hour-number — up to twelve "Dong"s — which read as the chime repeating itself.)
//
// Guardrails baked in:
//   - Never rings over a weather brief (checks weatherVoice.isBusy()), and the
//     brief yields to the chime in return (weatherVoice.setExternalAudioActive).
//   - DUCKS the music under the strike (same duckForBroadcast/unduckAfterBroadcast
//     mechanism the broadcasts use) so the Bells don't fight a full-volume track.
//     Chime and broadcast are mutually exclusive (isBusy/externalAudioActive), so
//     sharing the radio's single duckActive flag is safe.
//   - Reads the wall clock on every tick, so a stale chime can't fire late after
//     the Mac wakes from sleep — it only rings during minute :00 of an hour it
//     hasn't already struck.
//   - Suppresses the chime for the hour the app launched in, so it never clashes
//     with the startup sound.
//   - [C] toggles it on/off; the in-flight chime is killable on exit.
//   - Falls back to the default system voice if "Bells" isn't installed.

function createHourlyChime(screen, logBox, weatherVoice, radioControls) {
  const PREFERRED_VOICE = 'Bells';
  const CHIME_RATE = 150;
  const TICK_MS = 15 * 1000;

  let enabled = true;
  let activeChild = null;
  let lastChimedKey = null;

  function log(msg) {
    if (logBox) logBox.log(msg);
  }

  // "Bells" is a default novelty voice, but don't assume — fall back to the
  // system default (no -v flag) if it was removed, so the hour still chimes.
  function resolveVoice() {
    try {
      const out = spawnSync('say', ['-v', '?'], { encoding: 'utf8' });
      const has = out && out.stdout &&
        out.stdout.split('\n').some((l) => /^Bells\s/.test(l));
      return has ? PREFERRED_VOICE : null;
    } catch (_) {
      return PREFERRED_VOICE;
    }
  }

  const chimeVoice = resolveVoice();

  function hourKey(d) {
    return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() + '-' + d.getHours();
  }

  function buildChimeText(date) {
    const h24 = date.getHours();
    const h12 = h24 % 12 || 12;

    // ONE chime strike, then announce the hour once. (Previously it struck
    // "Dong" h12 times — up to twelve in a row — which sounded like the chime
    // repeating itself over and over and broke immersion. A single strike plus
    // the spoken time is the clean "town clock announces the hour" we want.)
    const strikes = 'Dong. ';

    let announcement;
    if (h24 === 0) {
      announcement = "Midnight. All is well.";
    } else if (h24 === 12) {
      announcement = "High noon.";
    } else {
      let partOfDay;
      if (h24 < 5) partOfDay = 'in the dead of night';
      else if (h24 < 12) partOfDay = 'in the morning';
      else if (h24 < 17) partOfDay = 'in the afternoon';
      else if (h24 < 21) partOfDay = 'in the evening';
      else partOfDay = 'at night';
      announcement = 'It is ' + h12 + " o'clock " + partOfDay + '.';
    }

    return strikes + announcement;
  }

  function release(child) {
    if (activeChild === child) activeChild = null;
    if (weatherVoice && typeof weatherVoice.setExternalAudioActive === 'function') {
      weatherVoice.setExternalAudioActive(false);
    }
    // Bring the music back up. release() is the single funnel for every chime
    // exit (close / error / toggle-off / stop), so the duck can't get stranded.
    if (radioControls && typeof radioControls.unduckAfterBroadcast === 'function') {
      try { radioControls.unduckAfterBroadcast(); } catch (_) {}
    }
  }

  function ring(date) {
    const text = buildChimeText(date);

    if (weatherVoice && typeof weatherVoice.setExternalAudioActive === 'function') {
      weatherVoice.setExternalAudioActive(true);
    }
    // Duck the music under the strike so the Bells read clearly; release()
    // unducks on every exit path below. No-op if the radio isn't wired/playing.
    if (radioControls && typeof radioControls.duckForBroadcast === 'function') {
      try { radioControls.duckForBroadcast(); } catch (_) {}
    }
    log('HOURLY CHIME: ' + date.toLocaleTimeString() + (chimeVoice ? '' : ' (DEFAULT VOICE)'));

    const args = chimeVoice
      ? ['-v', chimeVoice, '-r', String(CHIME_RATE), text]
      : ['-r', String(CHIME_RATE), text];
    const child = spawn('say', args, { stdio: 'ignore' });
    activeChild = child;

    child.on('error', (err) => {
      log('CHIME ERROR: ' + err.message);
      release(child);
    });
    child.on('close', () => release(child));
  }

  function tick() {
    try {
      if (!enabled) return;

      const now = new Date();
      if (now.getMinutes() !== 0) return; // only at the top of the hour

      const key = hourKey(now);
      if (key === lastChimedKey) return; // already struck this hour

      // Don't ring over a live weather brief — leave the key unset so a later
      // tick within this same minute can still catch the hour once it's clear.
      if (weatherVoice && typeof weatherVoice.isBusy === 'function' && weatherVoice.isBusy()) {
        return;
      }

      lastChimedKey = key;
      ring(now);
    } catch (e) {
      log('CHIME ERROR: ' + e.message);
    }
  }

  function toggle() {
    enabled = !enabled;
    log(enabled ? 'HOURLY CHIME: ENABLED.' : 'HOURLY CHIME: DISABLED.');

    if (!enabled && activeChild) {
      try { activeChild.kill(); } catch (_) {}
      release(activeChild);
    }
  }

  function stop() {
    clearInterval(timer);
    if (activeChild) {
      try { activeChild.kill(); } catch (_) {}
      activeChild = null;
    }
    if (weatherVoice && typeof weatherVoice.setExternalAudioActive === 'function') {
      weatherVoice.setExternalAudioActive(false);
    }
  }

  // Suppress the chime for the hour we launched in (avoids a startup clash);
  // the first real chime is the next top-of-hour.
  lastChimedKey = hourKey(new Date());

  const timer = setInterval(tick, TICK_MS);
  screen.key(['c', 'C'], toggle);

  log('HOURLY CHIME ARMED - ' + (chimeVoice || 'DEFAULT') + ' VOICE ON THE HOUR ([C] TOGGLES)');

  return { stop, toggle };
}

module.exports = { createHourlyChime };
