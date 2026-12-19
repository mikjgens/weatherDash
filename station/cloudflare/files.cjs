exports.readFileSync = path => {
  if (path.endsWith('florida_geo.json')) return JSON.stringify(require('../../data/florida_geo.json'));
  if (path.endsWith('xterm-256color') || path.endsWith('xterm')) return Buffer.from(TERMINFO,'base64');
  throw new Error('Unknown studio asset');
};
