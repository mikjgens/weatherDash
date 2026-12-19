const { EventEmitter } = require('events');
const urls = require('./manifest.json').feeds;

// Emulate the small https.get interface used by the existing desk modules.
exports.get = (url, options, callback = options) => {
  const req = new EventEmitter();
  const controller = new AbortController();
  let timer;
  req.destroy = () => controller.abort();
  req.setTimeout = (ms, handler) => { timer = setTimeout(handler, ms); };
  fetch('/feed/' + urls.indexOf(url), {signal:controller.signal}).then(async response => {
    if (response.status === 401) location.reload();
    const res = new EventEmitter();
    res.statusCode = response.status;
    res.resume = () => {};
    callback(res);
    res.emit('data', await response.text());
    res.emit('end');
  }).catch(err => req.emit('error',err)).finally(()=>clearTimeout(timer));
  return req;
};
