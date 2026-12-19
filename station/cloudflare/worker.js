import manifest from './manifest.json';
import login from './login.html';

const privateHeaders = {
  'Cache-Control':'private, no-store',
  'X-Robots-Tag':'noindex, nofollow',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'same-origin'
};
const cookie = '__Host-station';
const lifetime = 12 * 60 * 60;
const encode = value => new TextEncoder().encode(value);
const message = (status,text) => new Response(text,{status,headers:privateHeaders});
const form = (error='',status=200) => new Response(login.replace('<!--status-->',error),{
  status, headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8'}
});

async function signature(env,expires) {
  const key = await crypto.subtle.importKey('raw',encode(env.SESSION_KEY),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes = await crypto.subtle.sign('HMAC',key,encode(expires+'|'+env.PREVIEW_PASSWORD));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
function equal(a,b) {
  const x = encode(a), y = encode(b);
  return x.length === y.length && crypto.subtle.timingSafeEqual(x,y);
}
async function authenticated(req,env) {
  const pair = (req.headers.get('Cookie')||'').split(/;\s*/).find(s=>s.startsWith(cookie+'='));
  if (!pair) return false;
  const [expires,token] = pair.slice(cookie.length+1).split('.');
  return /^\d+$/.test(expires) && Number(expires)>Date.now() && token &&
    equal(token,await signature(env,expires));
}
async function signIn(req,env) {
  if (req.headers.get('Origin') !== new URL(req.url).origin) return message(403,'Forbidden');
  const key = req.headers.get('CF-Connecting-IP') || 'local';
  if (!(await env.LOGINS.limit({key})).success) return form('Wait a minute before trying again.',429);
  if (!req.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded') ||
      Number(req.headers.get('Content-Length'))>1024) return message(400,'Invalid form');
  const password = new URLSearchParams(await req.text()).get('password') || '';
  if (!equal(password,env.PREVIEW_PASSWORD)) return form('Incorrect password.',401);
  const expiry = Date.now()+lifetime*1000;
  const token = expiry+'.'+await signature(env,expiry);
  return new Response(null,{status:303,headers:{...privateHeaders,Location:'/',
    'Set-Cookie':cookie+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+lifetime}});
}

async function feed(index,ctx,origin) {
  const url = manifest.feeds[index];
  if (!url) return message(404,'No feed');
  const cache = caches.default;
  const key = new Request(origin+'/cache/'+encodeURIComponent(url));
  let data = await cache.match(key);
  if (!data) {
    const upstream = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(10000),
      headers:{'User-Agent':'weatherDash (https://mikeljorgensen.com)'}});
    if (upstream.status >= 300 && upstream.status < 400) return message(502,'Feed redirected');
    const ttl = url.includes('open-meteo.com') ? 580 : 55;
    data = new Response(upstream.ok ? upstream.body : null,{
      status:upstream.ok ? 200 : upstream.status,
      headers:{'Cache-Control':'public, max-age='+(upstream.ok?ttl:30)}
    });
    ctx.waitUntil(cache.put(key,data.clone()));
  }
  return new Response(data.body,{status:data.status,headers:{...privateHeaders,'Content-Type':'application/json'}});
}

// Safari probes the first two bytes before playing an MP3. The static asset
// binding may return a whole track even when the request includes Range.
function audioRange(asset,range,size,ctx) {
  if (!size || asset.status !== 200) return asset;
  const headers = new Headers(asset.headers);
  headers.set('Accept-Ranges','bytes');
  if (!range) return new Response(asset.body,{headers});
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  const start = Number(match?.[1]);
  const end = Math.min(size-1, Number(match?.[2] || size-1));
  if (!match || start > end) {
    asset.body.cancel();
    return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  }
  headers.set('Content-Range', 'bytes '+start+'-'+end+'/'+size);
  headers.delete('Content-Length');
  if (start === 0 && end === size-1) return new Response(asset.body,{status:206,headers});
  const stream = new FixedLengthStream(end-start+1);
  const writer = stream.writable.getWriter();
  const reader = asset.body.getReader();
  ctx.waitUntil((async () => {
    let offset = 0;
    try {
      while (offset <= end) {
        const {value,done} = await reader.read();
        if (done) break;
        if (offset + value.length > start) {
          await writer.write(value.subarray(Math.max(0,start-offset),end+1-offset));
        }
        offset += value.length;
      }
      await writer.close();
    } catch (err) {
      await writer.abort(err);
    } finally { await reader.cancel(); }
  })());
  return new Response(stream.readable,{status:206,headers});
}

export default {
  async fetch(req,env,ctx) {
    const {pathname,origin} = new URL(req.url);
    if (!env.PREVIEW_PASSWORD || !env.SESSION_KEY || env.SESSION_KEY.length<32)
      return message(503,'Studio locked. Setup incomplete.');
    if (pathname==='/login' && req.method==='POST') return signIn(req,env);
    if (!['GET','HEAD'].includes(req.method)) return message(405,'Method not allowed');
    if (!(await authenticated(req,env))) return pathname==='/' ? form() : message(401,'Sign in');
    const id = pathname.match(/^\/feed\/(\d+)$/);
    if (id) {
      try { return await feed(Number(id[1]),ctx,origin); }
      catch { return message(502,'Feed unavailable'); }
    }
    const music = pathname.match(/^\/music\/(\d+)$/);
    const file = music ? '/'+music[1]+'.mp3' : pathname==='/' ? '/index.html' : pathname;
    const headers = new Headers();
    if (req.headers.has('Range')) headers.set('Range',req.headers.get('Range'));
    const asset = await env.ASSETS.fetch(new Request(origin+file,{method:req.method,headers}));
    const result = music && req.method==='GET' ? audioRange(asset,headers.get('Range'),manifest.sizes[music[1]],ctx) : asset;
    const reply = new Response(result.body,result);
    for (const [name,value] of Object.entries(privateHeaders)) reply.headers.set(name,value);
    return reply;
  }
};
