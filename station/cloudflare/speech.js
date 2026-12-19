import { WASI, OpenFile, File, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';

const voices = {alex:'rms', samantha:'slt', lee:'awb', walter:'kal16', penny:'slt'};
let modulePromise;
self.onmessage = async ({data}) => {
  try {
    modulePromise ||= WebAssembly.compileStreaming(fetch('/flite.wasm'));
    const output = new File([]);
    const dir = new PreopenDirectory('.', [['report.wav',output]]);
    const wasi = new WASI(['flite','-voice',voices[data.speaker],'-t',data.text,'-o','report.wav'],[],[
      new OpenFile(new File([])),ConsoleStdout.lineBuffered(console.log),ConsoleStdout.lineBuffered(console.warn),dir
    ], {debug:false});
    const instance = await WebAssembly.instantiate(await modulePromise, {wasi_snapshot_preview1:wasi.wasiImport});
    if (wasi.start(instance) !== 0 || output.data.length < 44) throw new Error('No speech audio');
    postMessage(new Blob([output.data],{type:'audio/wav'}));
  } catch (e) {
    modulePromise = null;
    postMessage({error:e.message});
  }
};
