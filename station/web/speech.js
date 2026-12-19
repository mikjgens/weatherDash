const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const run = promisify(execFile);
// Same casting as the browser build: Walter (British) takes the Scottish voice.
const voices = { alex: 'rms', samantha: 'slt', lee: 'kal16', walter: 'awb', penny: 'slt' };

// Never interpolate headlines into a shell command or FFmpeg filter.
async function synthesize({ speaker, text }) {
  const cwd = await mkdtemp(join(tmpdir(), 'weatherdash-'));
  try {
    await writeFile(join(cwd, 'copy.txt'), text);
    const { stdout } = await run('ffmpeg', [
      '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
      'flite=textfile=copy.txt:voice=' + voices[speaker],
      '-af', 'highpass=f=85,loudnorm=I=-16:TP=-2:LRA=9', '-ar', '24000',
      '-b:a', '80k', '-f', 'mp3', 'pipe:1'
    ], { cwd, encoding: 'buffer', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
module.exports = synthesize;
