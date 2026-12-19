const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomBytes } = require('node:crypto');
const { unstable_dev } = require('wrangler');
const stationTime = require('../../core/stationTime');

test('Clermont time stays Eastern through both DST transitions', () => {
  for (const [iso,hour] of [
    ['2026-03-08T05:00Z','00'], ['2026-03-08T07:00Z','03'],
    ['2026-11-01T05:00Z','01'], ['2026-11-01T06:00Z','01']
  ]) assert.equal(stationTime(new Date(iso)).hour, hour);
});

async function studio(t, password) {
  const server = await unstable_dev('worker.js', {
    local:true, port:0, persist:false, logLevel:'error',
    vars:{PREVIEW_PASSWORD:password, SESSION_KEY:randomBytes(32).toString('hex')},
    experimental:{disableExperimentalWarning:true,disableDevRegistry:true,watch:false}
  });
  t.after(() => server.stop());
  return 'http://127.0.0.1:'+server.port;
}

test('missing password locks all requests', async t => {
  const origin = await studio(t,'');
  assert.equal((await fetch(origin+'/player.js')).status,503);
});

test('Worker authenticates before routing assets and feeds', async t => {
  const secret = randomBytes(16).toString('hex');
  const origin = await studio(t,secret);
  const login = (password,source=origin) => fetch(origin+'/login',{
    method:'POST', redirect:'manual', headers:{Origin:source}, body:new URLSearchParams({password})
  });
  assert.match(await (await fetch(origin)).text(), /Station password/);
  for (const path of ['/index.html','/player.js','/music/0','/0.mp3','/flite.wasm','/feed/5']) {
    assert.equal((await fetch(origin+path)).status,401,path);
  }
  assert.equal((await login(secret,'https://example.org')).status,403);
  assert.equal((await login('incorrect')).status,401);
  const reply = await login(secret);
  assert.equal(reply.status,303);
  const cookie = reply.headers.get('set-cookie');
  for (const flag of ['HttpOnly','Secure','SameSite=Strict','Max-Age=43200']) assert.ok(cookie.includes(flag));
  const headers = {cookie:cookie.split(';')[0]};
  assert.match(await (await fetch(origin,{headers})).text(), /id="board"/);
  for (const path of ['/player.js','/music/0','/flite.wasm']) {
    const response = await fetch(origin+path,{method:'HEAD',headers});
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('cache-control'), /no-store/);
  }
  for (const [range,length] of [['0-1',2],['65535-65544',10],['64-',null]]) {
    const clip = await fetch(origin+'/music/0',{headers:{...headers, Range:'bytes='+range}});
    assert.equal(clip.status,206);
    const bytes = require('node:fs').readFileSync('dist/0.mp3');
    const start = Number(range.split('-')[0]);
    assert.deepEqual(Buffer.from(await clip.arrayBuffer()),bytes.subarray(start,length ? start+length : undefined));
  }
  assert.equal((await fetch(origin+'/feed/9999',{headers})).status,404);
  assert.equal((await fetch(origin+'/player.js',{headers:{cookie:headers.cookie+'x'}})).status,401);
  for (let i=0;i<3;i++) await login('incorrect');
  assert.equal((await login('incorrect')).status,429);
});
