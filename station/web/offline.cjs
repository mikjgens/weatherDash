// Isolate feed failures from the test runner and avoid spending public API quota.
const { parentPort } = require('node:worker_threads');
const { EventEmitter } = require('node:events');
require('node:https').get = () => {
  const request = new EventEmitter();
  request.setTimeout = () => {};
  queueMicrotask(() => request.emit('error', new Error('offline')));
  return request;
};
const server = require('./server');
server.once('listening', () => parentPort.postMessage(server.address().port));
