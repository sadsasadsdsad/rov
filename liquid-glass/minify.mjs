/**
 * Minify the UMD build and the stylesheet.
 *
 * Terser options are kept in one place so the size report in README.md can be
 * reproduced. Property mangling is limited to names that start with `_`, which
 * covers the internal fields only. Public methods and option keys stay intact.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { minify } from 'terser';
import { transform } from 'esbuild';

mkdirSync('dist', { recursive: true });

const js = readFileSync('liquid-glass.umd.js', 'utf8');
const jsResult = await minify(js, {
  ecma: 2020,
  compress: {
    passes: 5,
    unsafe: true,
    unsafe_arrows: true,
    unsafe_methods: true,
    unsafe_comps: true,
    unsafe_math: true,
    booleans_as_integers: true,
    hoist_funs: true,
    hoist_vars: true
  },
  mangle: {
    properties: { regex: /^_/ }
  },
  format: {
    comments: /^!/
  }
});

if (!jsResult.code) throw new Error('terser produced no output');
writeFileSync('dist/liquid-glass.min.js', jsResult.code);

const css = readFileSync('liquid-glass.css', 'utf8');
const cssResult = await transform(css, { loader: 'css', minify: true });
writeFileSync('dist/liquid-glass.min.css', cssResult.code);

console.log('dist/liquid-glass.min.js  ' + jsResult.code.length + ' bytes');
console.log('dist/liquid-glass.min.css ' + cssResult.code.length + ' bytes');
