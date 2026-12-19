import { WASI, OpenFile, File, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';

// Flite ships three male voices (rms and kal16 American, awb Scottish) and one
// female (slt, American). It has no English or Australian voice, so each anchor
// gets the right gender and the nearest accent on offer: Walter, the British
// news reader, takes the Scottish voice. Lee, the glitchy Australian, has no
// match and takes the robot. Penny shares the one female voice with Samantha,
// pitched up and quickened so the market desk is clearly a second person.
const voices = {
  alex:['rms'], samantha:['slt'], walter:['awb'],
  lee:['kal16','--setf','duration_stretch=0.92'],
  penny:['slt','--setf','int_f0_target_mean=215','--setf','duration_stretch=0.9']
};
let modulePromise;
self.onmessage = async ({data}) => {
  try {
    modulePromise ||= WebAssembly.compileStreaming(fetch('/flite.wasm'));
    const output = new File([]);
    const dir = new PreopenDirectory('.', [['report.wav',output]]);
    const wasi = new WASI(['flite','-voice',...voices[data.speaker],'-t',data.text,'-o','report.wav'],[],[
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
