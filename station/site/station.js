// Public 11-character YouTube VIDEO IDs only. Never put a stream key here.
const video = { stream: '', replay: '' };
const picture = document.querySelector('#picture');
const image = picture.querySelector('img');
const channel = document.querySelector('#channel');
const mode = document.querySelector('#mode');
const caption = mode.textContent;
const buttons = document.querySelectorAll('nav button');
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', timeStyle: 'medium'
});
function clock() {
  document.querySelector('time').textContent = eastern.format(new Date()) + ' ET';
}
clock();
setInterval(clock, 1000);

function show(source) {
  picture.querySelector('iframe')?.remove();
  const id = video[source];
  image.hidden = Boolean(id);
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.id === source));
  channel.hidden = !id;
  mode.textContent = caption;
  if (!id) return;
  mode.textContent = source === 'stream' ? 'YOUTUBE · Check player for live status' : 'REPLAY · Data is historical';
  channel.href = 'https://www.youtube.com/watch?v=' + id;
  const player = document.createElement('iframe');
  player.title = 'weatherDash ' + source;
  player.allowFullscreen = true;
  player.allow = 'encrypted-media; picture-in-picture';
  player.src = 'https://www.youtube-nocookie.com/embed/' + id;
  picture.append(player);
}

for (const b of buttons) {
  b.hidden = b.id !== 'still' && !/^[\w-]{11}$/.test(video[b.id]);
  if (!b.hidden) b.onclick = () => show(b.id);
}
document.querySelector('nav button:not([hidden])').click();
