// Only the widgets mounted by terminal.js. Blessed normally uses a dynamic
// require to load every widget, including video and terminal emulators.
exports.Node = require('blessed/lib/widgets/node');
exports.screen = require('blessed/lib/widgets/screen');
exports.box = exports.Box = require('blessed/lib/widgets/box');
exports.List = require('blessed/lib/widgets/list');
exports.colors = require('blessed/lib/colors');
