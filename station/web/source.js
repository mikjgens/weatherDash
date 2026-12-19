// Linux studio. The Cloudflare build supplies these same operations in-browser.
export async function station() {
  return (await fetch('/station')).json();
}

export function connect(update, weather, disconnected) {
  const events = new EventSource('/frames');
  events.addEventListener('sky', e => weather(JSON.parse(e.data)));
  events.onerror = disconnected;
  events.onmessage = e => update(JSON.parse(e.data));
}

export async function bulletin(desk) {
  return (await fetch('/desk/'+desk)).json();
}

export async function speech(item) {
  const reply = await fetch(item.url);
  if (!reply.ok) throw new Error('speech');
  return reply.blob();
}
