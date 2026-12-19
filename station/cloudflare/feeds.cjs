// Discover the fixed set of URLs by running the same startup probes offline.
// This runs in a build-only subprocess. No caller-supplied URLs reach the proxy.
const https = require('node:https');
const { EventEmitter } = require('node:events');
const urls = new Set();
https.get = url => {
  urls.add(url);
  const req = new EventEmitter();
  req.setTimeout = () => {};
  return req;
};
process.chdir('../..');
require('../web/terminal')();
setTimeout(() => {
  const radar = [...urls].find(u => u.startsWith('https://api.adsb.lol/'));
  urls.add(radar.replace('api.adsb.lol','api.airplanes.live'));
  if (urls.size !== 35) throw new Error('Review feed count: ' + urls.size);
  process.stdout.write(JSON.stringify([...urls].sort()), () => process.exit(0));
}, 3000);
