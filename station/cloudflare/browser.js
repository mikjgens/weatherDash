import { PassThrough } from 'stream';
import colors from 'blessed/lib/colors';
import terminal from '../web/terminal.js';
import store from '../../core/store.js';
import scene from '../../ui/weatherSceneModule.js';

let desk;
export function station() {
  desk = terminal(new PassThrough());
  return { colors:colors.vcolors, tracks:TRACKS };
}

export function connect(update, weather) {
  let previous = [];
  setInterval(() => {
    const signal = store.getSignals().weather;
    weather({ ...scene.classify(signal), wind:signal?.windMph || 0 });
    const rows = desk.rows();
    const delta = {};
    rows.forEach((row,y) => { if (row !== previous[y]) delta[y] = JSON.parse(row); });
    previous = rows;
    update(delta);
  },125);
}

export function bulletin(name) {
  return desk.bulletin(name,Math.floor(Date.now()/900000));
}

let speaker;
export function speech(item) {
  speaker ||= new Worker('/speech.js',{type:'module'});
  return new Promise((resolve,reject) => {
    speaker.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data);
    speaker.onerror = reject;
    speaker.postMessage(item);
  });
}
