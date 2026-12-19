const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { build } = require('esbuild');
const { nodeModulesPolyfillPlugin } = require('esbuild-plugins-node-modules-polyfill');
const files = fs.readdirSync('../../music').filter(n => n.endsWith('.mp3')).sort();
const directory = fs.mkdtempSync(path.resolve('.build-'));
const flite = 'node_modules/@echogarden/flite-wasi';
const feeds = JSON.parse(execFileSync(process.execPath,['feeds.cjs']));
const sizes = files.map(f => fs.statSync('../../music/'+f).size);
fs.writeFileSync('manifest.json', JSON.stringify({feeds,sizes}));
const aliases = {
  'blessed': 'blessed.cjs', 'blessed-contrib': 'contrib.cjs',
  'fs': 'files.cjs', 'https': 'requests.cjs', './source.js': 'browser.js'
};
async function bundle() {
  await build({
    entryPoints: {player:'../web/player.js', speech:'speech.js'},
    outdir:directory, external:['term.js','pty.js','zlib'],format:'esm', bundle:true, minify:true,
    define:{global:'globalThis',__dirname:'"/"',TRACKS:JSON.stringify(files.map(f => f.split(' - Mikel Jorgensen')[0])),
      TERMINFO:JSON.stringify(fs.readFileSync('../../node_modules/blessed/usr/xterm-256color').toString('base64'))},
    plugins:[{name:'studio',setup(b) {
      // The browser polyfill exposes assert.ok instead of a callable namespace.
      b.onLoad({filter:/blessed\/lib\/tput\.js$/}, ({path:file}) => ({
        contents:fs.readFileSync(file,'utf8').replace("require('assert')","require('assert').ok")
      }));
      b.onResolve({filter:/^(blessed|blessed-contrib|fs|https|\.\/source\.js)$/}, ({path:name}) => ({path:path.resolve(aliases[name])}));
    }},nodeModulesPolyfillPlugin({globals:{process:true,Buffer:true},modules:{
      process:true,buffer:true,path:true,events:true,util:true,assert:true,stream:true,
      string_decoder:true,child_process:'empty',net:'empty',tty:'empty'
    }})]
  });
  fs.copyFileSync('../web/index.html',directory+'/index.html');
  fs.copyFileSync(flite+'/flite.wasm',directory+'/flite.wasm');
  fs.copyFileSync(flite+'/COPYING',directory+'/flite-license.txt');
  files.forEach((f,i)=>fs.copyFileSync('../../music/'+f,directory+'/'+i+'.mp3'));
  fs.rmSync('dist',{recursive:true,force:true});
  fs.renameSync(directory,'dist');
}
bundle().catch(e=>{console.error(e.message);process.exitCode=1});
