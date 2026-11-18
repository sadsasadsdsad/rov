/*! LiquidGlass v1.0.0 | MIT | ES-module build: liquid-glass.js */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (typeof define === 'function' && define.amd) define([], factory);
  else root.LiquidGlass = factory();
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';
/**
 * LiquidGlass: iOS-style liquid glass for any DOM element.
 *
 * Design notes (read before changing the filter code):
 * - The effect is a *backdrop* effect. The host element's own background is
 *   suppressed while the instance is alive and restored by destroy().
 * - The glass lives in one absolutely positioned span inside the host, with a
 *   frost child and a surface child. It is painted below the host's content
 *   (z-index:-1) but above the host's background, because the host is given a
 *   stacking context. User content keeps its normal flow and stays clickable.
 * - Refraction is progressive: frost (everywhere) -> SVG displacement
 *   (Chromium only). Safari/iOS/Firefox stay on the pure frost path.
 *
 * @version 1.0.0
 * @license MIT
 */

const VERSION = '1.0.0';
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const MODULE_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || (typeof location !== 'undefined' ? location.href : '');

/** @type {Record<string, Record<string, number>>} */
const PRESETS = {
  subtle: { blur: 4, saturate: 150, opacity: 0.18, refraction: 0.45 },
  vivid: { blur: 2, saturate: 185, opacity: 0.24, refraction: 0.62 },
  vision: { blur: 1, saturate: 205, opacity: 0.30, refraction: 0.85 }
};

// Press adds a small amount of travel without rebuilding the map. The map is
// reused and only the feDisplacementMap scale changes, so a tap costs one
// filter swap instead of a canvas pass.
const PRESS_BOOST = 1.22;

// ---------------------------------------------------------------------------
// Environment detection
// ---------------------------------------------------------------------------

const NAV = typeof navigator !== 'undefined' ? navigator : { userAgent: '', platform: '', maxTouchPoints: 0 };
const UA = NAV.userAgent || '';
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (NAV.platform === 'MacIntel' && (NAV.maxTouchPoints || 0) > 1);
const IS_WEBKIT = /AppleWebKit/.test(UA) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/i.test(UA);
const IS_CHROMIUM = /Chrome|Chromium|Edg|OPR/i.test(UA) && !IS_IOS;
const SUPPORTS_BACKDROP = !!(typeof CSS !== 'undefined' && CSS.supports &&
  (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)')));
// Chromium applies a normal SVG filter on top of the backdrop-filter result,
// which lets feImage feed feDisplacementMap. Safari and Firefox may paint the
// blur but not the displaced copy, so they stay on the frost path.
const SUPPORTS_REFRACTION = !!(SUPPORTS_BACKDROP && IS_CHROMIUM && !IS_IOS && !IS_WEBKIT);

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const REDUCED_TRANSPARENCY_QUERY = '(prefers-reduced-transparency: reduce)';

// ---------------------------------------------------------------------------
// Shared registries / observers
// ---------------------------------------------------------------------------

/** @type {WeakMap<Element, LiquidGlass>} */
const instances = new WeakMap();
/** @type {Map<string, {id:string, filter:SVGFilterElement, refs:number}>} */
const sharedFilters = new Map();
/** @type {Set<LiquidGlass>} */
const animatedSet = new Set();
let scrollListenerBound = false;
let scrollTimer = 0;
let svgRoot = null;
let filterSeq = 0;
const nestedWarnings = new WeakSet();

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const clamp = (v, min, max) => v < min ? min : v > max ? max : v;
const num = (v, fallback, min, max) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return clamp(Number.isFinite(n) ? n : fallback, min, max);
};
const bool = (v, fallback) => {
  if (v == null || v === '') return fallback;
  if (typeof v === 'boolean') return v;
  return !/^(false|0|no|off)$/i.test(String(v));
};
const oneOf = (v, allowed, fallback) => allowed.includes(v) ? v : fallback;

function lengthPx(value, base) {
  const m = String(value || '').match(/(-?\d*\.?\d+)(%|px)?/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return Math.max(0, m[2] === '%' ? n / 100 * base : n);
}

function px(value, width, height) {
  // CSSOM keeps percentage radii as "50%" and may serialise elliptical radii
  // as "12px 20px". Resolve both axes against the box and use the smaller one,
  // because the displacement map is scalar. The CSS keeps the exact value.
  const parts = String(value || '').trim().split(/\s+/);
  const horizontal = lengthPx(parts[0], width);
  const vertical = parts[1] ? lengthPx(parts[1], height) : horizontal;
  return Math.min(horizontal, vertical);
}

function cssRgb(c, alpha) {
  const a = alpha == null ? c.a : alpha;
  return `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${Math.round(a * 10000) / 10000})`;
}

function saveStyle(store, el, prop) {
  store.push([prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
}

function restoreStyle(store, el) {
  // Forward order matters: "background" shorthand must be restored before
  // background-color/background-image, otherwise it would wipe them again.
  for (let i = 0; i < store.length; i++) {
    const [prop, value, priority] = store[i];
    if (value) el.style.setProperty(prop, value, priority);
    else el.style.removeProperty(prop);
  }
}

function isReducedTransparency(options) {
  return !!(options.respectReducedTransparency && typeof matchMedia === 'function' &&
    matchMedia(REDUCED_TRANSPARENCY_QUERY).matches);
}

function effectiveTint(options, nested) {
  // `opacity` is a density control, not the CSS opacity property. Clear glass
  // needs very little white paint, so the public 0..1 value maps to 0..18%
  // white alpha. Nested glass gets a little more tint for readability.
  const base = clamp(options.opacity, 0, 1) * (nested ? 0.26 : 0.18);
  return Math.round(base * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// Feature / fallback decisions
// ---------------------------------------------------------------------------

function canRefract(options, nested) {
  return !!(SUPPORTS_REFRACTION && options.refraction && options.refractionStrength > 0 &&
    !nested && options.fallback !== 'solid');
}

function cssUrl() {
  try {
    const url = new URL('liquid-glass.css', MODULE_URL);
    return url.href;
  } catch (e) {
    return '';
  }
}

function injectStyles(options) {
  if (!options.injectStyles || typeof document === 'undefined') return null;
  const existing = document.querySelector('link[data-lg-css],style[data-lg-css]');
  if (existing) return existing;
  const href = options.cssUrl || cssUrl();
  if (!href) {
    console.warn('[LiquidGlass] injectStyles: unable to resolve liquid-glass.css; pass options.cssUrl.');
    return null;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-lg-css', '');
  (document.head || document.documentElement).appendChild(link);
  return link;
}

// ---------------------------------------------------------------------------
// SVG displacement map
// ---------------------------------------------------------------------------

/**
 * Build a rounded-rect SDF displacement map.
 *
 * Encoding contract:
 *   R/G = 128 +/- 127 * inward normal * falloff
 *   B   = 128
 *   A   = 255 (never 0: a transparent map produces no displacement)
 *
 * The map is generated at the element's aspect ratio and stretched with
 * preserveAspectRatio="none". Using percentages inside feImage causes
 * asymmetric refraction because the filter primitive region and the element
 * box resolve percentages differently, so everything here is absolute CSS px.
 *
 * @returns {{url:string, width:number, height:number, pad:number, scale:number}|null}
 */
function buildMap(width, height, radii, band, shift, softness) {
  if (width < 2 || height < 2) return null;
  // The source image must have room for the rim to sample past the element
  // edge. Without this pad the displaced pixels read as transparent and the
  // rim turns dark. The pad has to cover press travel too, otherwise a pressed
  // lens samples past the expanded frost and tears.
  const pad = Math.max(6, Math.ceil(Math.min(96, shift * PRESS_BOOST + 8)));
  const extW = width + pad * 2;
  const extH = height + pad * 2;

  // Keep the generated bitmap bounded. The map is smooth, so downsampling is
  // visually free; 120k pixels is a good quality/CPU compromise.
  const k = Math.min(1, 720 / Math.max(extW, extH), Math.sqrt(120000 / (extW * extH)));
  const cw = Math.max(2, Math.round(extW * k));
  const ch = Math.max(2, Math.round(extH * k));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(cw, ch);
  const data = image.data;

  const limit = Math.min(width, height) / 2;
  const tl = clamp(radii[0], 0, limit);
  const tr = clamp(radii[1], 0, limit);
  const br = clamp(radii[2], 0, limit);
  const bl = clamp(radii[3], 0, limit);
  const hw = width / 2;
  const hh = height / 2;

  for (let j = 0; j < ch; j++) {
    const y = (j + 0.5) / ch * extH - pad;
    const qy = y - hh;
    const bottom = qy >= 0;
    const ay = Math.abs(qy);
    for (let i = 0; i < cw; i++) {
      const x = (i + 0.5) / cw * extW - pad;
      const qx = x - hw;
      const ax = Math.abs(qx);
      const right = qx >= 0;
      const r = right ? (bottom ? br : tr) : (bottom ? bl : tl);
      const bx = hw - r;
      const by = hh - r;
      // Signed distance to the rounded rect, with the quadrant's radius.
      // q = |p| - half + r; this form also handles pills where bx or by is 0.
      const dx = ax - bx;
      const dy = ay - by;
      const ox = Math.max(dx, 0);
      const oy = Math.max(dy, 0);
      const len = Math.hypot(ox, oy);
      const dist = Math.min(Math.max(dx, dy), 0) + len - r;
      let nx = 0;
      let ny = 0;
      if (len > 0.0001) {
        nx = Math.sign(qx) * ox / len;
        ny = Math.sign(qy) * oy / len;
      } else if (dx > dy) {
        nx = Math.sign(qx) || 1;
      } else {
        ny = Math.sign(qy) || 1;
      }

      // The falloff reaches from the rim into the element. A high exponent
      // keeps the middle of the glass almost undistorted and packs the bend
      // into the last few pixels of the rim, which is what reads as a lens
      // fold instead of a soft blur. splay flattens the curve.
      const inside = -dist;
      let u = 1 - inside / band;
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      const t = Math.pow(u, Math.max(1.2, 2.6 - softness * 1.1));

      // Destination pixels near the rim sample OUTSIDE the element. The frost
      // child is expanded by pad, so those pixels exist in SourceGraphic. This
      // is what turns the edge into a real lens instead of a compressed copy of
      // the interior.
      const vx = nx * t;
      const vy = ny * t;
      const o = (j * cw + i) * 4;
      data[o] = 128 + Math.round(127 * vx);
      data[o + 1] = 128 + Math.round(127 * vy);
      data[o + 2] = 128;
      // Alpha MUST be 255. feDisplacementMap reads the map as an image; an
      // alpha of 0 makes the map fully transparent and therefore a no-op.
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  return { url: canvas.toDataURL('image/png'), pad, scale: shift };
}

function svgEl(name, attrs) {
  const node = document.createElementNS(SVG_NS, name);
  if (attrs) {
    for (const key in attrs) {
      if (attrs[key] != null) {
        if (key === 'xlink:href') node.setAttributeNS(XLINK_NS, 'xlink:href', attrs[key]);
        else node.setAttribute(key, String(attrs[key]));
      }
    }
  }
  return node;
}

function getSvgRoot() {
  if (svgRoot && svgRoot.isConnected) return svgRoot;
  svgRoot = svgEl('svg', {
    'aria-hidden': 'true',
    focusable: 'false',
    width: '0',
    height: '0',
    'data-lg-svg': ''
  });
  svgRoot.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  (document.body || document.documentElement).appendChild(svgRoot);
  return svgRoot;
}

/**
 * Create a filter. Every call gets a NEW id: browsers cache <filter> by id,
 * and reusing an id after changing the map can display the old map.
 */
function createFilter(map, width, height) {
  const root = getSvgRoot();
  const id = 'lg-f' + (++filterSeq).toString(36);
  const filter = svgEl('filter', {
    id,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    x: 0,
    y: 0,
    width: width + map.pad * 2,
    height: height + map.pad * 2,
    'color-interpolation-filters': 'sRGB'
  });

  // The frost child is expanded by map.pad on every side, so the filter region
  // starts at its own origin and the map covers the whole expanded box. The
  // host occupies the centre [pad, pad + width] inside that map.
  filter.appendChild(svgEl('feImage', {
    href: map.url,
    'xlink:href': map.url,
    x: 0,
    y: 0,
    width: width + map.pad * 2,
    height: height + map.pad * 2,
    preserveAspectRatio: 'none',
    result: 'lg-map'
  }));

  filter.appendChild(svgEl('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'lg-map',
    scale: Math.max(0.1, map.scale * 2), // channel range 0..255 => 2x scale
    xChannelSelector: 'R',
    yChannelSelector: 'G',
    result: 'lg-displaced'
  }));

  // The visible output is ONLY the displacement result. The map itself is
  // never merged into the output; a single-node feMerge also prevents engines
  // from accidentally showing the last primitive (the map) as the result.
  const merge = svgEl('feMerge', { result: 'lg-out' });
  merge.appendChild(svgEl('feMergeNode', { in: 'lg-displaced' }));
  filter.appendChild(merge);

  root.appendChild(filter);
  return { id, filter };
}

function acquireFilter(key, make) {
  const bucket = sharedFilters.get(key);
  if (bucket) {
    bucket.refs++;
    return bucket;
  }
  const created = make();
  created.refs = 1;
  sharedFilters.set(key, created);
  return created;
}

function removeFilter(entry, sharedKey) {
  if (!entry) return;
  if (sharedKey) {
    const bucket = sharedFilters.get(sharedKey);
    if (bucket) {
      bucket.refs--;
      if (bucket.refs <= 0) {
        bucket.filter.remove();
        sharedFilters.delete(sharedKey);
      }
    }
  } else {
    entry.filter.remove();
  }
  if (svgRoot && !svgRoot.firstChild) {
    svgRoot.remove();
    svgRoot = null;
  }
}

// ---------------------------------------------------------------------------
// Shared listeners (one per page, not one per element)
// ---------------------------------------------------------------------------

function observeResize(element, instance) {
  if (typeof ResizeObserver === 'undefined') return;
  instance._ro = new ResizeObserver(() => instance._scheduleRebuild());
  instance._ro.observe(element);
}

function unobserveResize(instance) {
  if (instance._ro) {
    instance._ro.disconnect();
    instance._ro = null;
  }
}

function onPageScroll() {
  const html = document.documentElement;
  if (!html.classList.contains('lg-scrolling')) html.classList.add('lg-scrolling');
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => html.classList.remove('lg-scrolling'), 180);
}

function bindScrollWillChange() {
  if (scrollListenerBound) return;
  scrollListenerBound = true;
  window.addEventListener('scroll', onPageScroll, { passive: true, capture: true });
}

function unbindScrollIfIdle() {
  if (liveInstances.size) return;
  clearTimeout(scrollTimer);
  if (scrollListenerBound) {
    window.removeEventListener('scroll', onPageScroll, { capture: true });
    scrollListenerBound = false;
  }
  if (typeof document !== 'undefined') document.documentElement.classList.remove('lg-scrolling');
}

/** @type {Set<LiquidGlass>} */
const liveInstances = new Set();

function pauseWhenHidden() {
  animatedSet.forEach(inst => inst._setPaused(document.hidden));
}

function bindVisibility(instance) {
  animatedSet.add(instance);
  if (animatedSet.size === 1 && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', pauseWhenHidden);
  }
}

function unbindVisibility(instance) {
  animatedSet.delete(instance);
  if (!animatedSet.size && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', pauseWhenHidden);
  }
}

// ---------------------------------------------------------------------------
// Main class
// ---------------------------------------------------------------------------

class LiquidGlass {
  /**
   * @param {Element} element Host element.
   * @param {LiquidGlassOptions} [options]
   * @throws {TypeError} If element is not a DOM element.
   * @returns {LiquidGlass} Existing instance when called twice on the same element.
   */
  constructor(element, options = {}) {
    if (!element || element.nodeType !== 1) {
      throw new TypeError('[LiquidGlass] Expected a DOM Element, received ' + Object.prototype.toString.call(element));
    }
    const existing = instances.get(element);
    if (existing) {
      existing.update(options);
      return existing;
    }

    this.element = element;
    // Keep the raw (explicit) options separate from the normalized result.
    // Otherwise switching intensity would inherit the previous preset's
    // already-resolved blur/saturate values and never change.
    this._raw = { ...readData(element), ...options };
    this.options = normalizeOptions(this._raw);
    this.destroyed = false;
    this.layer = null;
    this.filterEntry = null;
    this.sharedKey = '';
    this._saved = [];
    this._addedDataAttr = false;
    this._timer = 0;
    this._last = '';
    this._nested = false;
    this._map = null;
    this._dims = null;
    this._pressFilter = null;
    this._pressKey = '';
    this._pressBound = false;
    this._styleLink = null;
    this._onStyles = null;
    this._reducedMotion = typeof matchMedia === 'function' ? matchMedia(REDUCED_MOTION_QUERY) : null;
    this._init();

    instances.set(element, this);
    liveInstances.add(this);
    bindScrollWillChange();
  }

  _init() {
    const el = this.element;
    const parentGlass = el.parentElement && el.parentElement.closest('.lg-host,[data-liquid-glass]');
    this._nested = !!(parentGlass && !this.options.allowNested);
    if (this._nested && !nestedWarnings.has(el)) {
      nestedWarnings.add(el);
      console.warn('[LiquidGlass] Glass detected inside another glass element. Refraction is disabled for readability; pass { allowNested: true } if this is intentional.', el);
    }

    saveStyle(this._saved, el, 'position');
    saveStyle(this._saved, el, 'z-index');
    saveStyle(this._saved, el, 'background');
    saveStyle(this._saved, el, 'background-color');
    saveStyle(this._saved, el, 'background-image');

    const cs = getComputedStyle(el);
    this._zAuto = cs.zIndex === 'auto';
    this._origZ = el.style.getPropertyValue('z-index');
    // The host must be a containing block for the absolutely positioned layer.
    if (cs.position === 'static') el.style.setProperty('position', 'relative');
    // A stacking context keeps z-index:-1 above the host background but below
    // its content. Do not use isolation/filter/opacity here: those create a
    // backdrop root and can stop backdrop-filter from sampling the page.
    if (this.options.zIndex !== 'auto') {
      el.style.setProperty('z-index', String(this.options.zIndex));
    } else if (cs.zIndex === 'auto') {
      el.style.setProperty('z-index', '0');
    }

    // The host background must be transparent, otherwise the glass samples
    // the host's own paint instead of the page behind it. Original inline
    // values are restored by destroy().
    el.style.setProperty('background', 'transparent');

    el.classList.add('lg-host');
    if (this._nested) el.classList.add('lg-nested');
    if (!el.hasAttribute('data-liquid-glass')) {
      el.setAttribute('data-liquid-glass', '');
      this._addedDataAttr = true;
    }

    const layer = document.createElement('span');
    layer.className = 'lg-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('data-lg-layer', '');

    // Two children keep the jobs apart: the frost holds backdrop-filter and
    // the SVG displacement, while the surface keeps the tint and rim crisp.
    // The layer clips the displaced frost to its rounded box.
    const frost = document.createElement('span');
    frost.className = 'lg-frost';
    frost.setAttribute('aria-hidden', 'true');
    frost.setAttribute('data-lg-frost', '');

    const surface = document.createElement('span');
    surface.className = 'lg-surface';
    surface.setAttribute('aria-hidden', 'true');
    surface.setAttribute('data-lg-surface', '');

    layer.appendChild(frost);
    layer.appendChild(surface);
    el.insertBefore(layer, el.firstChild);
    this.layer = layer;
    this.frost = frost;
    this.surface = surface;

    this._applyVars();
    this._applyCapabilities();

    observeResize(el, this);
    if (this.options.animated) bindVisibility(this);

    injectStyles(this.options);
    this._watchInjectedStyles();
    if (this._reducedMotion && this._reducedMotion.addEventListener) {
      this._onMotion = () => this._applyCapabilities();
      this._reducedMotion.addEventListener('change', this._onMotion);
    }

    // A warning is cheaper than a broken effect when a site uses !important
    // to keep an opaque background on the host.
    const after = getComputedStyle(el);
    if (SUPPORTS_BACKDROP && (after.backgroundColor !== 'rgba(0, 0, 0, 0)' || after.backgroundImage !== 'none')) {
      console.warn('[LiquidGlass] Host background could not be suppressed (probably !important). Glass will sample the host surface.', el);
    }

    this._sync(true);
  }

  _applyVars() {
    const o = this.options;
    const s = this.layer.style;
    if (!s) return;
    s.setProperty('--lg-tint', String(effectiveTint(o, this._nested)));
    // Directional light: the angle points at the light source. -45 keeps the
    // bright spot in the upper left, matching the reference glass.
    const rad = o.lightAngle * Math.PI / 180;
    s.setProperty('--lg-lx', clamp(50 - Math.cos(rad) * 40, 4, 96).toFixed(1) + '%');
    s.setProperty('--lg-ly', clamp(50 + Math.sin(rad) * 40, 4, 96).toFixed(1) + '%');
    s.setProperty('--lg-light', String(o.lightIntensity));
    s.setProperty('--lg-dispersion', String(o.dispersion / 100));
    if (o.radius === 'auto') s.removeProperty('--lg-radius');
    else s.setProperty('--lg-radius', typeof o.radius === 'number' ? o.radius + 'px' : o.radius);
    // Preset visuals live in CSS. Inline vars are only needed for explicit
    // per-instance overrides, so switching intensity works without JS values
    // shadowing the preset class.
    if (this._raw.blur != null) s.setProperty('--lg-blur', o.blur + 'px');
    else s.removeProperty('--lg-blur');
    if (this._raw.saturate != null) s.setProperty('--lg-sat', o.saturate + '%');
    else s.removeProperty('--lg-sat');
  }

  /** @private */
  _watchInjectedStyles() {
    if (!this.options.injectStyles || typeof document === 'undefined') return;
    const link = document.querySelector('link[data-lg-css]');
    if (!link || link.tagName !== 'LINK' || link.sheet) return;
    this._styleLink = link;
    this._onStyles = () => {
      this._styleLink = null;
      this._onStyles = null;
      if (this.destroyed) return;
      // The first measure can run before the injected stylesheet lands, which
      // would bake square corners into the map. Rebuild once the CSS is ready.
      this._last = '';
      this._scheduleRebuild(0);
    };
    link.addEventListener('load', this._onStyles, { once: true });
  }

  _applyCapabilities() {
    const el = this.element;
    const o = this.options;
    const refract = canRefract(o, this._nested);

    el.classList.toggle('lg-i-subtle', o.intensity === 'subtle');
    el.classList.toggle('lg-i-vision', o.intensity === 'vision');
    el.classList.toggle('lg-solid', o.fallback === 'solid');
    el.classList.toggle('lg-no-backdrop', !SUPPORTS_BACKDROP);
    el.classList.toggle('lg-disperse', o.dispersion > 0);
    el.classList.toggle('lg-animated', !!o.animated && !this._reducedMotion?.matches);
    el.classList.toggle('lg-allow-transparency', !o.respectReducedTransparency);
    el.classList.toggle('lg-nested', this._nested);
    // Never leave a filter on engines that cannot paint the displaced copy,
    // even if a class survives an update. Do NOT add .lg-refract here: it is
    // added only after --lg-filter exists.
    if (!refract) {
      el.classList.remove('lg-refract');
      this._releaseFilter();
    }
  }

  _sync(initial) {
    this._applyVars();
    this._applyCapabilities();
    if (this.options.press) {
      this._bindPress();
    } else if (this._pressBound) {
      this._setPressed(false);
      this._unbindPress();
    }
    if (this.options.animated) {
      bindVisibility(this);
      this._setPaused(!!document.hidden);
    } else {
      unbindVisibility(this);
      this._setPaused(false);
    }
    if (canRefract(this.options, this._nested)) {
      this._scheduleRebuild(initial ? 0 : 24);
    }
  }

  _setPaused(paused) {
    if (!this.layer) return;
    this.element.classList.toggle('lg-paused', !!paused);
  }

  // -------------------------------------------------------------------------
  // Press reaction
  // -------------------------------------------------------------------------

  /** @private */
  _bindPress() {
    if (this._pressBound) return;
    this._pressBound = true;
    const el = this.element;

    this._onPressDown = (event) => {
      if (event.button > 0) return;
      const target = event.target;
      // Let native form controls keep their own press handling.
      if (target && target.closest && target.closest('input,textarea,select,option')) return;
      this._markPress(event.clientX, event.clientY);
      this._setPressed(true);
      window.addEventListener('pointerup', this._onPressUp, { passive: true });
      window.addEventListener('pointercancel', this._onPressUp, { passive: true });
      window.addEventListener('blur', this._onPressUp);
    };

    this._onPressUp = () => {
      this._setPressed(false);
      window.removeEventListener('pointerup', this._onPressUp);
      window.removeEventListener('pointercancel', this._onPressUp);
      window.removeEventListener('blur', this._onPressUp);
    };

    this._onPressKeyDown = (event) => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      this._markPress(null, null);
      this._setPressed(true);
      el.addEventListener('keyup', this._onPressKeyUp);
      el.addEventListener('blur', this._onPressBlur);
    };

    this._onPressKeyUp = (event) => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      this._setPressed(false);
      el.removeEventListener('keyup', this._onPressKeyUp);
      el.removeEventListener('blur', this._onPressBlur);
    };

    this._onPressBlur = () => {
      this._setPressed(false);
      el.removeEventListener('keyup', this._onPressKeyUp);
      el.removeEventListener('blur', this._onPressBlur);
    };

    el.addEventListener('pointerdown', this._onPressDown, { passive: true });
    if (el.matches('a[href],button,input,select,textarea,[tabindex]')) {
      el.addEventListener('keydown', this._onPressKeyDown);
    }
  }

  /** @private */
  _unbindPress() {
    if (!this._pressBound) return;
    const el = this.element;
    el.removeEventListener('pointerdown', this._onPressDown);
    el.removeEventListener('keydown', this._onPressKeyDown);
    el.removeEventListener('keyup', this._onPressKeyUp);
    el.removeEventListener('blur', this._onPressBlur);
    window.removeEventListener('pointerup', this._onPressUp);
    window.removeEventListener('pointercancel', this._onPressUp);
    window.removeEventListener('blur', this._onPressUp);
    this._pressBound = false;
    this._setPressed(false);
  }

  /** @private */
  _markPress(x, y) {
    const layer = this.layer;
    if (!layer) return;
    if (x == null || y == null) {
      layer.style.setProperty('--lg-px', '50%');
      layer.style.setProperty('--lg-py', '55%');
      return;
    }
    const rect = layer.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    layer.style.setProperty('--lg-px', clamp((x - rect.left) / rect.width * 100, 0, 100).toFixed(1) + '%');
    layer.style.setProperty('--lg-py', clamp((y - rect.top) / rect.height * 100, 0, 100).toFixed(1) + '%');
  }

  /** @private */
  _setPressed(on) {
    if (this.destroyed) return;
    this.element.classList.toggle('lg-pressed', !!on);
    const layer = this.layer;
    if (!layer || !this.filterEntry || !canRefract(this.options, this._nested)) return;
    if (on) {
      const press = this._ensurePressFilter();
      if (press) layer.style.setProperty('--lg-filter', `url(#${press.id})`);
    } else {
      layer.style.setProperty('--lg-filter', `url(#${this.filterEntry.id})`);
    }
  }

  /** @private */
  _ensurePressFilter() {
    if (!this._map || !this._dims) return null;
    const key = this._last + '|' + this._map.scale.toFixed(2);
    if (this._pressFilter && this._pressKey === key) return this._pressFilter;
    this._dropPressFilter();
    // Same map, larger travel. No canvas work, no new data URI.
    const boosted = { url: this._map.url, pad: this._map.pad, scale: this._map.scale * PRESS_BOOST };
    const made = createFilter(boosted, this._dims.width, this._dims.height);
    this._pressFilter = { id: made.id, filter: made.filter };
    this._pressKey = key;
    return this._pressFilter;
  }

  /** @private */
  _dropPressFilter() {
    if (!this._pressFilter) return;
    removeFilter(this._pressFilter, '');
    this._pressFilter = null;
    this._pressKey = '';
  }

  /** @private */
  _scheduleRebuild(delay = 120) {
    if (this.destroyed) return;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this._rebuild(), delay);
  }

  /** @private */
  _measure() {
    const layer = this.layer;
    if (!layer) return null;
    const rect = layer.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width < 2 || height < 2) return null;
    const cs = getComputedStyle(layer);
    const radii = [
      px(cs.borderTopLeftRadius, width, height),
      px(cs.borderTopRightRadius, width, height),
      px(cs.borderBottomRightRadius, width, height),
      px(cs.borderBottomLeftRadius, width, height)
    ];
    return { width, height, radii, cs };
  }

  /** @private */
  _rebuild() {
    if (this.destroyed || !this.layer) return;
    if (!canRefract(this.options, this._nested)) {
      this._releaseFilter();
      this.element.classList.remove('lg-refract');
      return;
    }
    const m = this._measure();
    if (!m) return;
    const preset = PRESETS[this.options.intensity];
    const dimsKey = `${m.width}x${m.height}:${m.radii.join(',')}:${this.options.intensity}:${this.options.refractionStrength}:${this.options.depth}:${this.options.splay}`;
    if (dimsKey === this._last && this.filterEntry) {
      // Geometry did not change, but a press may have started while the
      // filter was rebuilding. Re-apply the pressed variant for free.
      if (this.element.classList.contains('lg-pressed')) this._setPressed(true);
      return;
    }

    const minDim = Math.min(m.width, m.height);
    const maxR = Math.max(...m.radii);
    // Depth scales the lens band, splay widens its falloff. Together they let
    // a small circular element bend like the reference lens without touching
    // the displacement strength.
    const base = Math.max(12, Math.min(40, minDim * 0.32, Math.max(16, maxR * 2.2)));
    const depthScale = 0.55 + (this.options.depth / 100) * 0.9;
    const splay = this.options.splay / 100;
    const band = Math.min(96, base * depthScale * (1 + splay * 0.35));
    const strength = this.options.refractionStrength;
    const shift = Math.min(band * 1.45, band * (0.62 + preset.refraction * 0.42) * strength, 56);
    let map;
    try {
      map = buildMap(m.width, m.height, m.radii, band, shift, splay);
    } catch (err) {
      // Canvas/data-URI failures (old engines, memory pressure) must
      // degrade to frost, never throw into the host page.
      console.warn('[LiquidGlass] Displacement map failed; using frosted fallback.', err);
      map = null;
    }
    if (!map) {
      this._releaseFilter();
      this.element.classList.remove('lg-refract');
      this._last = dimsKey;
      return;
    }

    const make = () => {
      const created = createFilter(map, m.width, m.height);
      return { id: created.id, filter: created.filter, refs: 0 };
    };

    const key = this.options.sharedFilter
      ? [m.width, m.height, ...m.radii, band.toFixed(2), shift.toFixed(2), splay.toFixed(2)].join('|')
      : '';

    this._dropPressFilter();
    this._map = map;
    this._dims = m;
    const previous = this.filterEntry;
    const previousKey = this.sharedKey;
    // Reusing the same shared entry must not bump its refcount a second time.
    // A non-shared filter always gets a new id, because browsers cache filters
    // by id and the map has changed.
    const next = previous && key && previousKey === key
      ? previous
      : (key ? acquireFilter(key, make) : make());
    this.filterEntry = next;
    this.sharedKey = key;
    this._last = dimsKey;
    // Expand the frost so feDisplacementMap can sample the page outside the
    // host. The layer's rounded overflow still clips the visible result to the
    // element box, so this only feeds the lens rim.
    this.frost.style.inset = `-${map.pad}px`;
    this.layer.style.setProperty('--lg-filter', `url(#${next.id})`);
    this.element.classList.add('lg-refract');

    // The new id is already referenced by the layer. Only now is it safe to
    // drop the previous filter (browsers cache filters by id, so the old id
    // must never be reused after its map changes).
    if (previous && previous !== next) removeFilter(previous, previousKey);
    if (this.element.classList.contains('lg-pressed')) this._setPressed(true);
  }

  _releaseFilter() {
    this._dropPressFilter();
    this._map = null;
    this._dims = null;
    if (this.frost) this.frost.style.inset = '0';
    if (!this.filterEntry) {
      if (this.layer) this.layer.style.removeProperty('--lg-filter');
      return;
    }
    const entry = this.filterEntry;
    const key = this.sharedKey;
    this.filterEntry = null;
    this.sharedKey = '';
    this._last = '';
    if (this.layer) this.layer.style.removeProperty('--lg-filter');
    removeFilter(entry, key);
  }

  /**
   * Merge options and re-apply. Presets are recomputed from the original
   * explicit values, so switching intensity restores its blur/saturate defaults.
   * @param {LiquidGlassOptions} options
   * @returns {LiquidGlass}
   */
  update(options = {}) {
    if (this.destroyed) throw new Error('[LiquidGlass] Cannot update a destroyed instance.');
    this._raw = { ...this._raw, ...options };
    this.options = normalizeOptions(this._raw);
    const z = this.options.zIndex;
    if (z !== 'auto') this.element.style.setProperty('z-index', String(z));
    else if (this._zAuto) this.element.style.setProperty('z-index', '0');
    else if (this._origZ) this.element.style.setProperty('z-index', this._origZ);
    else this.element.style.removeProperty('z-index');
    this._sync(false);
    return this;
  }

  /**
   * Force a map rebuild with a brand-new filter id. Useful after a manual
   * border-radius change that ResizeObserver cannot see.
   * @returns {LiquidGlass}
   */
  refresh() {
    if (this.destroyed) return this;
    this._last = '';
    this._scheduleRebuild(0);
    return this;
  }

  /**
   * Approximate the effective tint for contrast checks. The real contrast
   * depends on the pixels behind the glass. Composite this colour over the
   * page colour under the element, then compute the WCAG ratio against the
   * text colour. The demo page has a short implementation.
   * @returns {{r:number,g:number,b:number,a:number,css:string,blur:number,saturate:number,opacity:number,solid:boolean,reducedTransparency:boolean}}
   */
  getComputedGlassTint() {
    const o = this.options;
    const reduced = isReducedTransparency(o);
    const hardSolid = reduced || o.fallback === 'solid';
    const noBackdrop = !SUPPORTS_BACKDROP;
    const color = hardSolid || noBackdrop
      ? { r: 15, g: 23, b: 42, a: 1 }
      : { r: 255, g: 255, b: 255, a: effectiveTint(o, this._nested) };
    return {
      ...color,
      css: cssRgb(color),
      blur: hardSolid || noBackdrop ? 0 : o.blur,
      saturate: hardSolid || noBackdrop ? 100 : o.saturate,
      opacity: o.opacity,
      solid: hardSolid || noBackdrop,
      reducedTransparency: reduced
    };
  }

  /**
   * Remove the layer, filter, observers and listeners, and restore inline
   * styles. Safe to call multiple times.
   * @returns {void}
   */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this._timer);
    unobserveResize(this);
    unbindVisibility(this);
    this._unbindPress();
    if (this._onStyles && this._styleLink) this._styleLink.removeEventListener('load', this._onStyles);
    this._styleLink = null;
    this._onStyles = null;
    if (this._onMotion && this._reducedMotion) this._reducedMotion.removeEventListener('change', this._onMotion);
    this._releaseFilter();

    if (this.layer && this.layer.parentNode) this.layer.remove();
    this.layer = null;
    this.frost = null;
    this.surface = null;

    const el = this.element;
    el.classList.remove('lg-host', 'lg-nested', 'lg-solid', 'lg-no-backdrop', 'lg-disperse', 'lg-pressed', 'lg-animated', 'lg-paused', 'lg-allow-transparency', 'lg-refract', 'lg-i-subtle', 'lg-i-vision');
    // restoreStyle() restores shorthand before longhands.
    restoreStyle(this._saved, el);
    if (this._addedDataAttr) el.removeAttribute('data-liquid-glass');
    this._saved = [];

    instances.delete(el);
    liveInstances.delete(this);
    unbindScrollIfIdle();
  }

  /** Alias for destroy(). */
  dispose() {
    this.destroy();
  }
}

// ---------------------------------------------------------------------------
// Option parsing / static API
// ---------------------------------------------------------------------------

const ATTR_MAP = {
  lgIntensity: 'intensity',
  lgBlur: 'blur',
  lgSaturate: 'saturate',
  lgOpacity: 'opacity',
  lgRadius: 'radius',
  lgRefraction: 'refraction',
  lgRefractionStrength: 'refractionStrength',
  lgDepth: 'depth',
  lgDispersion: 'dispersion',
  lgSplay: 'splay',
  lgLightAngle: 'lightAngle',
  lgLightIntensity: 'lightIntensity',
  lgPress: 'press',
  lgAnimated: 'animated',
  lgFallback: 'fallback',
  lgZIndex: 'zIndex',
  lgRespectReducedTransparency: 'respectReducedTransparency',
  lgSharedFilter: 'sharedFilter',
  lgAllowNested: 'allowNested'
};
const BOOL_KEYS = new Set(['refraction', 'animated', 'respectReducedTransparency', 'sharedFilter', 'allowNested', 'press']);
const NUM_KEYS = new Set(['blur', 'saturate', 'opacity', 'refractionStrength', 'depth', 'dispersion', 'splay', 'lightAngle', 'lightIntensity', 'zIndex']);

function readData(el) {
  const out = {};
  if (!el.dataset) return out;
  for (const attr in ATTR_MAP) {
    const value = el.dataset[attr];
    if (value === undefined) continue;
    const key = ATTR_MAP[attr];
    if (BOOL_KEYS.has(key)) out[key] = bool(value, true);
    else if (NUM_KEYS.has(key)) out[key] = Number(value);
    else if (key === 'radius' && /^\d*\.?\d+$/.test(value)) out.radius = Number(value);
    else out[key] = value;
  }
  return out;
}

/**
 * @typedef {Object} LiquidGlassOptions
 * @property {'subtle'|'vivid'|'vision'} [intensity='vivid'] Visual preset.
 * @property {number} [blur=2] Backdrop blur in px, clamped 0..24.
 * @property {number} [saturate=185] Backdrop saturation in %, clamped 100..250.
 * @property {number} [opacity=0.24] Tint density 0..1 (maps to 0-18% white alpha).
 * @property {number|string} [radius='auto'] Rounded-rect radius; auto reads border-radius.
 * @property {boolean} [refraction=true] Enable SVG edge refraction where supported.
 * @property {number} [refractionStrength=1] Displacement multiplier, clamped 0..2.
 * @property {number} [depth=50] Lens thickness 0..100. Higher values reach further into the element.
 * @property {number} [dispersion=0] Chromatic fringe 0..100.
 * @property {number} [splay=0] Spread of the lens falloff 0..100.
 * @property {number} [lightAngle=-45] Specular light direction in degrees, -180..180.
 * @property {number} [lightIntensity=1] Rim and highlight strength 0..1.
 * @property {boolean} [press=true] Soft press reaction with a slightly stronger lens.
 * @property {boolean} [animated=false] Add a slow specular sheen (no rAF loop).
 * @property {'frost'|'solid'} [fallback='frost'] Appearance when glass cannot render.
 * @property {number|'auto'} [zIndex='auto'] Host z-index.
 * @property {boolean} [respectReducedTransparency=true] Honour the a11y media query.
 * @property {boolean} [sharedFilter=false] Share identical filters between elements.
 * @property {boolean} [allowNested=false] Allow intentional glass-on-glass.
 * @property {boolean} [injectStyles=false] Inject a link to liquid-glass.css.
 * @property {string} [cssUrl=''] Custom CSS URL for injectStyles.
 */

function normalizeOptions(raw) {
  const preset = PRESETS[raw.intensity] || PRESETS.vivid;
  const intensity = oneOf(raw.intensity, ['subtle', 'vivid', 'vision'], 'vivid');
  const radius = raw.radius === 'auto' || (typeof raw.radius === 'number' && raw.radius >= 0) ||
    (typeof raw.radius === 'string' && raw.radius.trim()) ? raw.radius : 'auto';
  return {
    intensity,
    blur: num(raw.blur, preset.blur, 0, 24),
    saturate: num(raw.saturate, preset.saturate, 100, 250),
    opacity: num(raw.opacity, preset.opacity, 0, 1),
    radius,
    refraction: bool(raw.refraction, true),
    refractionStrength: num(raw.refractionStrength, 1, 0, 2),
    depth: num(raw.depth, 50, 0, 100),
    dispersion: num(raw.dispersion, 0, 0, 100),
    splay: num(raw.splay, 0, 0, 100),
    lightAngle: num(raw.lightAngle, -45, -180, 180),
    lightIntensity: num(raw.lightIntensity, 1, 0, 1),
    press: bool(raw.press, true),
    animated: bool(raw.animated, false),
    fallback: oneOf(raw.fallback, ['frost', 'solid'], 'frost'),
    zIndex: raw.zIndex === 'auto' || Number.isFinite(Number(raw.zIndex)) ? (raw.zIndex === 'auto' ? 'auto' : Number(raw.zIndex)) : 'auto',
    respectReducedTransparency: bool(raw.respectReducedTransparency, true),
    sharedFilter: bool(raw.sharedFilter, false),
    allowNested: bool(raw.allowNested, false),
    injectStyles: bool(raw.injectStyles, false),
    cssUrl: typeof raw.cssUrl === 'string' ? raw.cssUrl : ''
  };
}

/**
 * Apply glass to an element. Idempotent: the same element returns the same
 * instance and the options are merged into it.
 * @param {Element} element
 * @param {LiquidGlassOptions} [options]
 * @returns {LiquidGlass}
 */
LiquidGlass.apply = function apply(element, options = {}) {
  const existing = element && element.nodeType === 1 ? instances.get(element) : null;
  if (existing) return existing.update(options);
  return new LiquidGlass(element, options);
};

/**
 * Scan a root for [data-liquid-glass] and initialise each element.
 * @param {Document|Element} [root=document]
 * @param {LiquidGlassOptions} [options]
 * @returns {LiquidGlass[]}
 */
LiquidGlass.init = function init(root = document, options = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') {
    throw new TypeError('[LiquidGlass] init() expects a Document or Element root.');
  }
  const nodes = [];
  if (root.nodeType === 1 && root.matches('[data-liquid-glass]') &&
    root.getAttribute('data-lg-autoinit') !== 'false') nodes.push(root);
  root.querySelectorAll('[data-liquid-glass]:not([data-lg-autoinit="false"])').forEach(node => nodes.push(node));
  return nodes.map(node => LiquidGlass.apply(node, options));
};

/** Alias for init(). */
LiquidGlass.autoInit = LiquidGlass.init;

/** @param {Element} element @returns {LiquidGlass|undefined} */
LiquidGlass.get = element => instances.get(element);

/** @returns {LiquidGlass[]} */
LiquidGlass.getAll = () => [...liveInstances];

/** Destroy every live instance. */
LiquidGlass.destroyAll = function destroyAll() {
  [...liveInstances].forEach(instance => instance.destroy());
};

LiquidGlass.version = VERSION;
LiquidGlass.supports = {
  backdropFilter: SUPPORTS_BACKDROP,
  refraction: SUPPORTS_REFRACTION,
  ios: IS_IOS,
  webkit: IS_WEBKIT
};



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

  return LiquidGlass;
});
