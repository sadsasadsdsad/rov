/**
 * Build script: ES module -> UMD/IIFE bundle.
 *
 * The plugin deliberately has no runtime dependencies, so this is a small
 * textual wrapper rather than a bundler pipeline. `npm run build` additionally
 * minifies the UMD bundle and CSS with esbuild (dev dependency only).
 */
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const source = readFileSync(new URL('liquid-glass.js', root), 'utf8');

let body = source
  .replace(
    'const MODULE_URL = import.meta.url;',
    "const MODULE_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || (typeof location !== 'undefined' ? location.href : '');"
  )
  .replace('export class LiquidGlass', 'class LiquidGlass')
  .replace(/\nexport default LiquidGlass;\s*$/, '\n');

const boot = `
  // Data-attribute auto-init for the no-build <script> use case. ES module
  // users stay side-effect free and call LiquidGlass.init() themselves.
  if (typeof document !== 'undefined') {
    var boot = function () {
      if (document.documentElement.getAttribute('data-lg-autoinit') === 'false') return;
      try { LiquidGlass.init(); } catch (e) { console.warn('[LiquidGlass] auto-init failed', e); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
`;

const umd = `/*! LiquidGlass v1.0.0 | MIT | ES-module build: liquid-glass.js */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (typeof define === 'function' && define.amd) define([], factory);
  else root.LiquidGlass = factory();
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';
${body}
${boot}
  return LiquidGlass;
});
`;

writeFileSync(new URL('liquid-glass.umd.js', root), umd);
console.log('liquid-glass.umd.js written');
