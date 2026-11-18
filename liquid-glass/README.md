# Liquid glass

A vanilla JavaScript plugin that puts an iOS-style glass surface on any DOM element. It adds one layer inside the element, keeps the content clickable, and falls back to frost or a solid fill when the browser cannot render the full effect.

- No runtime dependencies.
- ES module and UMD builds.
- One stylesheet, namespaced under `.lg-*`.
- SVG refraction on Chromium, frost on Safari, iOS and Firefox.
- Reduced motion and reduced transparency support.
- One filter per instance by default.

The demo is in `demo.html`. Open it directly or serve the folder with any static server.

## Install

### Script tag

```html
<link rel="stylesheet" href="liquid-glass.css">
<script src="liquid-glass.umd.js"></script>

<div data-liquid-glass data-lg-intensity="vivid">
  Glass content
</div>
```

The UMD build scans the document for `[data-liquid-glass]` on `DOMContentLoaded`. To turn auto-init off for the whole page, put `data-lg-autoinit="false"` on `<html>`.

### ES module

```js
import LiquidGlass from './liquid-glass.js';

const glass = new LiquidGlass(document.querySelector('.card'), {
  intensity: 'vivid',
  blur: 8,
  saturate: 180,
  refraction: true
});
```

The ES module does not auto-init. Call `LiquidGlass.init()` if you want the data-attribute scan.

The CSS file is required. It holds the five visual layers, the fallback rules and the media queries. You can load it from a `<link>` tag or pass `injectStyles: true`. Injection resolves `liquid-glass.css` relative to the module URL; pass `cssUrl` if your bundler moves the file.

The minified builds are in `dist/`:

```html
<link rel="stylesheet" href="dist/liquid-glass.min.css">
<script src="dist/liquid-glass.min.js"></script>
```

## The five layers

1. Tint and frost. A translucent white fill plus `backdrop-filter: blur() saturate() brightness()`. Saturation is required; without it the glass reads as gray.
2. Refraction. A rounded-rect SDF map feeds `feDisplacementMap` on a frost child. Chromium cannot use an `feImage` map inside `backdrop-filter`, so the blur sits on the frost element and the SVG filter is applied on top of it as a normal filter. The layer's rounded overflow clips the result. Chromium only.
3. Specular rim. A bright top hairline, a dimmer bottom line, a soft white arc at the top and bottom, and a translucent border. This is what reads as glass more than blur does.
4. Depth and inner light. Outer shadows, a directional highlight placed by `lightAngle`, rim alpha scaled by `lightIntensity`, and a light inner vignette. Kept light so the backdrop stays visible.
5. Dispersion. Off by default. A screen-blended rim fringe whose strength follows `dispersion`, plus an optional slow sheen that animates `border-radius` and `opacity`, never `transform`.

The layer has two children. `.lg-frost` holds the backdrop blur and, where supported, the displacement filter. `.lg-surface` paints the tint, border and rim above the displaced frost, so the rim stays sharp.

## API

### Constructor

```js
new LiquidGlass(element, options)
```

Throws `TypeError` if `element` is not a DOM element. Calling it twice on the same element updates the existing instance and returns it.

### Static methods

| Method | Returns | Notes |
| --- | --- | --- |
| `LiquidGlass.apply(element, options)` | `LiquidGlass` | Idempotent. Creates or updates. |
| `LiquidGlass.init(root, options)` | `LiquidGlass[]` | Scans `[data-liquid-glass]`. Skips `[data-lg-autoinit="false"]`. |
| `LiquidGlass.autoInit(root, options)` | `LiquidGlass[]` | Alias for `init`. |
| `LiquidGlass.get(element)` | `LiquidGlass \| undefined` | Looks up the live instance. |
| `LiquidGlass.getAll()` | `LiquidGlass[]` | All live instances. |
| `LiquidGlass.destroyAll()` | `void` | Destroys every instance. |
| `LiquidGlass.supports` | `object` | `{ backdropFilter, refraction, ios, webkit }`. |
| `LiquidGlass.version` | `string` | Current version. |

### Instance methods

| Method | Returns | Notes |
| --- | --- | --- |
| `update(options)` | `LiquidGlass` | Merges options and re-applies. Throws after `destroy()`. |
| `refresh()` | `LiquidGlass` | Rebuilds the map with a new filter id. Use after a radius change that does not resize the element. |
| `getComputedGlassTint()` | `object` | Effective tint for contrast checks. See below. |
| `destroy()` | `void` | Removes the layer, filter, observers and listeners, and restores inline styles. Safe to call twice. |
| `dispose()` | `void` | Alias for `destroy`. |

Options you pass explicitly stay explicit. A preset fills the values you did not set. If you start with `{ intensity: 'vivid', blur: 8 }` and later call `update({ intensity: 'vision' })`, the blur stays at 8 because you set it. Pass `blur: 12` as well if you want the new preset value.

## Options

| Option | Default | Range | Notes |
| --- | --- | --- | --- |
| `intensity` | `'vivid'` | `subtle`, `vivid`, `vision` | Fills `blur`, `saturate` and `opacity`, and sets the rim values. |
| `blur` | preset | 0 to 24 px | Clamped. |
| `saturate` | preset | 100 to 250 % | Clamped. |
| `opacity` | preset | 0 to 1 | Density control, not the CSS `opacity` property. Maps to 0 to 18 percent white alpha. Nested glass uses up to 26 percent. |
| `radius` | `'auto'` | number or CSS length | `auto` reads the element's `border-radius`. |
| `refraction` | `true` | boolean | Silently ignored on engines that cannot paint it. |
| `refractionStrength` | `1` | 0 to 2 | Scales the edge displacement. `0` removes the filter entirely. |
| `depth` | `50` | 0 to 100 | Lens thickness. Scales the width of the bending band. |
| `dispersion` | `0` | 0 to 100 | Chromatic rim fringe. Live, no filter rebuild. |
| `splay` | `0` | 0 to 100 | Spreads the falloff of the lens inward and widens the band. |
| `lightAngle` | `-45` | -180 to 180 | Direction of the specular light in degrees. |
| `lightIntensity` | `1` | 0 to 1 | Scales the rim, border and highlight alpha. |
| `press` | `true` | boolean | Soft press: cached stronger lens and a light pool under the pointer. |
| `animated` | `false` | boolean | Adds a slow sheen. Paused when the page is hidden or reduced motion is on. |
| `fallback` | `'frost'` | `'frost'`, `'solid'` | Appearance when the full effect is unavailable. |
| `zIndex` | `'auto'` | number or `'auto'` | Sets the host `z-index`. |
| `respectReducedTransparency` | `true` | boolean | When true, the reduced-transparency media query turns the glass opaque. |
| `sharedFilter` | `false` | boolean | Shares one filter between elements with identical size, radius and shift. |
| `allowNested` | `false` | boolean | Allows intentional glass-on-glass. Without it, a nested instance disables refraction and logs a warning. |
| `injectStyles` | `false` | boolean | Adds a `<link>` to `liquid-glass.css`. |
| `cssUrl` | `''` | string | Overrides the injected CSS URL. |

Presets:

| Preset | Blur | Saturate | Opacity |
| --- | --- | --- | --- |
| `subtle` | 4 px | 150 % | 0.18 |
| `vivid` | 2 px | 185 % | 0.24 |
| `vision` | 1 px | 205 % | 0.30 |

## Data attributes

```html
<div
  data-liquid-glass
  data-lg-intensity="vision"
  data-lg-blur="10"
  data-lg-saturate="190"
  data-lg-opacity="0.62"
  data-lg-radius="24"
  data-lg-refraction="true"
  data-lg-refraction-strength="1"
  data-lg-depth="50"
  data-lg-dispersion="0"
  data-lg-splay="0"
  data-lg-light-angle="-45"
  data-lg-light-intensity="1"
  data-lg-press="true"
  data-lg-animated="false"
  data-lg-fallback="frost"
  data-lg-z-index="2"
  data-lg-respect-reduced-transparency="true"
  data-lg-shared-filter="false"
  data-lg-allow-nested="false">
</div>
```

Booleans accept `false`, `0`, `no` and `off` as false. Any other value is true. Numeric values are parsed with `Number()` and clamped.

## CSS variables

The layer declares these variables on itself, so theme them by targeting the layer:

```css
.card.lg-host > .lg-layer {
  --lg-border: .32;
  --lg-rim-top: .7;
  --lg-rim-bottom: .1;
  --lg-highlight: .22;
}
```

| Variable | Purpose |
| --- | --- |
| `--lg-tint` | White fill alpha. Set by JS from `opacity`. |
| `--lg-highlight` | Inner highlight alpha, placed at `--lg-lx` / `--lg-ly`. |
| `--lg-border` | Border alpha. |
| `--lg-rim-top` | Top inset hairline alpha. |
| `--lg-rim-bottom` | Bottom inset hairline alpha. |
| `--lg-light` | Global light multiplier. Set by JS from `lightIntensity`. |
| `--lg-lx`, `--lg-ly` | Highlight position. Set by JS from `lightAngle`. |
| `--lg-dispersion` | Fringe intensity 0 to 1. Set by JS from `dispersion`. |
| `--lg-px`, `--lg-py` | Press light position. Set by JS from the pointer. |
| `--lg-blur`, `--lg-sat`, `--lg-bright` | Frost values. |
| `--lg-radius` | Layer radius. Set by JS when `radius` is not `auto`. |
| `--lg-filter` | `url(#id)` for the current filter. Managed by JS. |
| `--lg-solid-bg` | Fill for the solid fallback. Defaults to `#0f172a`. |

Explicit JS options set inline values on the layer, and inline values win. Use the variables for a theme layer, not to fight the options.

## How refraction works

The plugin builds a rounded-rect signed distance field in a canvas, encodes the inward normal into the red and green channels, sets blue to 128, and sets alpha to 255. The PNG becomes an `feImage` source. `feDisplacementMap` reads red for X and green for Y. The filter output is a single `feMerge` node, so the map itself is never painted.

The map is generated at the element's aspect ratio and at a reduced resolution: the longest side is capped at 720 px and the bitmap at about 120,000 pixels. The browser stretches it with `preserveAspectRatio="none"`. A smooth map tolerates that; a sharp one would not.

The map bends the backdrop inward from every edge. The band starts at 32 percent of the short side, capped at 40 px or 2.2 times the largest radius, with a 12 px floor. `depth` scales it by `0.55 + depth / 100 * 0.9`, and `splay` adds up to 35 percent. The final band is capped at 96 px. At the `vivid` preset and `refractionStrength: 1`, the rim samples about 0.88 band widths inward. At `2` the travel hits the 1.45 band cap, or 56 px if that is smaller. Travel close to the band width is what compresses the outer pixels and makes the rim look slightly reversed instead of softly faded. The centre stays optically clean, so text keeps its shape.

The filter is a normal `filter` on `.lg-frost`, the child that already carries `backdrop-filter`. Chromium will not resolve an `feImage` used as a displacement map inside `backdrop-filter`; it paints the blur and silently drops the displacement. Applying the same filter above the blurred child works, and the layer's `overflow: hidden` plus `border-radius` clips the displaced paint to the rounded box. That clip is what creates the bright, pulled-in rim.

The filter uses `filterUnits="userSpaceOnUse"` and absolute CSS pixels. Percentages in `feImage` resolve against different reference boxes in different engines, which produces bending on one side only. The map is also padded so the filter region covers the rim while the displacement samples inward.

Every rebuild gets a new filter id. Browsers cache filters by id; reusing an id after changing the map can show the old map.

## Press feedback

`press: true` makes a glass surface feel soft.

- On pointer down the plugin adds `.lg-pressed`. The border brightens and the outer shadow softens.
- A light pool appears under the pointer. Its position comes from `--lg-px` and `--lg-py`.
- The lens bends harder. A second filter reuses the same displacement map and raises only the `feDisplacementMap` scale by 22 percent. No canvas pass and no new data URI.
- The press filter is cached per geometry and map, then dropped on rebuild, on an option change and on destroy. Release swaps back to the base filter.
- Keyboard: Space and Enter work on links, buttons, inputs and anything with `tabindex`. Window blur and pointer cancel release the state.
- With `press: false` no listeners are attached.
- Under reduced motion the state still changes, without the transition.

## Performance

- One filter per instance. `sharedFilter: true` shares a filter only when width, height, radii and shift all match. Elements that resize independently should not share.
- A press does not rebuild the map. It swaps to a cached filter that shares the map data URI, so the extra cost is one filter reference.
- Light, dispersion, tint and press feedback are CSS variables and classes. Changing them never rebuilds the displacement map.
- A per-instance `ResizeObserver` with a 120 ms debounce. The rebuild also checks the measured size and radius, so a resize event with no real change does nothing.
- No `requestAnimationFrame` loop. `animated: true` uses CSS keyframes. `visibilitychange` pauses them, and `prefers-reduced-motion` disables them.
- `will-change: backdrop-filter` is applied only while the page is scrolling or the sheen is running. It is never permanent.
- The sheen animates `border-radius` and `opacity` on a pseudo-element. It never animates `transform`. Press changes only the filter reference and CSS variables, so the filter coordinate space stays fixed.
- Blur cost grows with the painted area. Keep large glass surfaces few. A full-screen glass overlay is the expensive case.

## Accessibility

### Reduced motion

The sheen stops under `prefers-reduced-motion: reduce`. The static glass stays.

### Reduced transparency

Under `prefers-reduced-transparency: reduce`, the layer becomes an opaque `#0f172a` surface with no blur and no transparency. The border and outer shadow remain, so the element still reads as a raised surface. The plugin cannot choose your text color; set it for the opaque state. The demo sets white text on solid hosts.

Opt out with `respectReducedTransparency: false`. Do this only when you have another contrast plan.

### Glass on glass

If a parent already has glass, the child disables refraction and logs one warning. Refraction over another blurred layer is noisy and hurts readability. Pass `allowNested: true` if the nesting is intentional.

### Contrast

Check contrast after the blur, not before. The pixels behind the glass are blurred and tinted, so the page color is not the color the text sits on.

```js
const glass = LiquidGlass.get(card);
const tint = glass.getComputedGlassTint();
// tint = { r, g, b, a, css, blur, saturate, opacity, solid, reducedTransparency }
```

1. Call `getComputedGlassTint()`.
2. Composite the returned color over the lightest and the darkest pixel behind the element.
3. Compute the WCAG ratio against the text color.
4. Repeat on the busiest part of the background, not only the calm part.
5. If normal text falls below 4.5:1, raise `opacity`, use `fallback: 'solid'`, or change the text color.

`fallback: 'solid'` and reduced transparency return `a: 1`, so the composite is exact. The solid fill is `#0f172a`; if you change `--lg-solid-bg`, use your value in the check, because `getComputedGlassTint()` reports the default.

The demo panel runs this estimate on every change and shows the worst case for the current background.

A text shadow can make text easier to read, but it does not change the measured contrast ratio. Do not use it as the only fix.

## Known limitations

- Refraction works in Chromium only. Safari, iOS and Firefox render the frost but do not apply the SVG displacement over the backdrop reliably, so the plugin keeps them on the frost path instead of shipping a broken `url()` filter.
- `backdrop-filter` cannot sample pixels outside the element box. The map padding is deliberate; it gives the filter region room around the rim.
- The plugin sets the host background to `transparent` inline. If your CSS sets a background with `!important`, the glass samples the host surface instead of the page, and the plugin logs a warning.
- A transform on the host or on an ancestor changes the filter coordinate space. Do not scale or rotate the glass host. Animate `border-radius` or filter parameters instead. The built-in press is safe because it changes the filter reference, not a transform.
- The displacement map is rebuilt on resize and on radius changes that resize the element. Call `refresh()` after a CSS-only radius change.
- `destroy()` restores the inline styles it saved at init. Inline changes made by other scripts while the glass was active are overwritten.
- `sharedFilter` is only safe for elements that keep identical geometry.
- The map approximates a lens. Very large radii, very small elements and `refractionStrength` near 2 can look like a funhouse mirror. The default keeps the bend strong at the rim and clean in the middle.

## Why the code looks like this

1. Alpha is 255, and the output is a single `feMerge` node. A displacement map with alpha 0 is transparent, so the filter becomes a no-op. Merging the map into the output would paint the map itself. The code does neither.
2. Every rebuild creates a new filter id. Browsers cache `<filter>` by id. Reusing an id after changing the map can show stale pixels, so the layer gets a new `url(#id)` before the old filter is removed.
3. `feImage` uses absolute pixels and `userSpaceOnUse`. Percentages resolve against different boxes and produce asymmetric bending. Absolute pixels plus a `ResizeObserver` rebuild keep the map aligned with the element.
4. Nothing scales or rotates the host. A transform on the host or an ancestor changes the coordinate space of the filter, and the refraction drifts or shears. The sheen animates `border-radius` and `opacity` on a pseudo-element. Press only swaps the filter reference and changes CSS variables.
5. Refraction is gated by an engine check in JS plus the `backdrop-filter` support probe. The SVG map is then applied as a normal filter on the frost child, because Chromium drops an `feImage` map used inside `backdrop-filter` itself. Safari, iOS and Firefox stay on the frost path, with no console errors and no invisible layer.
6. The map is padded and the layer clips the displaced frost to its rounded box. The displacement is inward, so the rim samples interior pixels, compresses them and reads as a bright, slightly reversed edge. Without the layer clip the displaced paint would spill past the corners.
7. One layer and one filter per instance, with full teardown. The constructor reuses an existing instance, `init()` skips elements it already owns, and `destroy()` removes the layer, the filter, the SVG root when empty, the observers and the listeners. A repeated call cannot stack layers.

## Sizes

Measured on this build:

| File | Minified | gzip | brotli |
| --- | --- | --- | --- |
| `dist/liquid-glass.min.js` | 18.8 KB | 6.6 KB | 5.9 KB |
| `dist/liquid-glass.min.css` | 5.0 KB | 1.3 KB | 1.1 KB |

The brief asked for 8 KB of JavaScript and 2 KB of CSS without compression. Those raw targets are not met. The map generator, the engine gating, the fallback paths and the lifecycle code are the cost. Both files fit the targets after gzip or brotli, which is how a static server sends them. Removing refraction would save several kilobytes and leave a frost-only plugin, which is not the effect this package exists to provide.

## Demo

Open `demo.html`. The page has a card, a glass navbar, a pill button, a circular lens and a data-attribute chip over a switchable background.

The settings panel controls every visual option:

- background: light, dark, stripes
- intensity: subtle, vivid, vision
- refraction percent, depth, dispersion, splay
- light angle, rim light, frost blur, saturation
- tint, card radius
- fallback: frost or solid, sheen, press, reduced transparency

It also shows the browser support flags, the current filter id, the computed tint and a contrast estimate. The buttons apply or remove the glass. Copy puts the current options code on the clipboard.

Below 1080 px the panel becomes a bottom sheet so the lab stays visible while a control changes. The settings button opens it. Escape, the close button or the backdrop closes it, and focus returns to the settings button.

`?lab=light`, `?lab=dark` and `?lab=stripes` set the starting background.

The circular lens uses `radius: '50%'`. Press it with a pointer or hold Enter: the lens gets stronger and the light follows the press point.

## Verification checklist

- [ ] Open the stripes background. Colored bands compress and reverse at the rim, not only blur. A plain blur means the browser is on the frost path.
- [ ] Move the refraction slider. The bend grows and the filter id changes. Set it to 0: the filter is removed and only frost remains.
- [ ] Move depth and splay. The band gets wider and reaches further into the element. The map rebuilds.
- [ ] Move the light angle. The highlight travels around the surface. Light intensity dims the rim without a rebuild.
- [ ] Raise dispersion. A color fringe appears at the rim without a new filter id.
- [ ] Press and hold the circular lens. The lens bends harder and the light pool follows the pointer. Release: it returns. Check that the filter id did not change.
- [ ] Tab to the lens and hold Enter. The pressed state appears, and releasing it clears without a stuck layer.
- [ ] Compare all four edges. The rim has the same weight on each side. Bending on one side only means the map is stretched.
- [ ] Resize the window. The filter id in the panel changes and the rim keeps its width.
- [ ] Open the page in Safari or on iOS. The surface is frosted, the computed `backdrop-filter` has no `url()`, and the console is clean.
- [ ] Turn on reduced transparency in the OS. The glass becomes opaque, the blur is gone, and the text is still readable.
- [ ] Turn on reduced motion and enable the sheen. Nothing animates.
- [ ] Call `LiquidGlass.destroyAll()`. No `.lg-layer`, no `<filter>`, no `<svg data-lg-svg>`, and the host inline background is restored.
- [ ] Click the counter and the action button. Both respond. The layer never takes pointer events.
- [ ] Tab through the links and controls. Focus rings stay visible.
- [ ] Run the contrast estimate on the busiest background. If normal text falls below 4.5:1, raise the tint or use the solid fallback.

## Files

```
liquid-glass.js          ES module source
liquid-glass.css         visual layers and media queries
liquid-glass.umd.js      generated UMD build
build.mjs                regenerates the UMD build
minify.mjs               minifies the UMD build and the CSS
demo.html                demo page with live settings
dist/liquid-glass.min.js minified UMD build
dist/liquid-glass.min.css minified CSS
```

Install the dev dependencies once, then run the whole build:

```sh
npm install
npm run build:all
```

`build.mjs` writes `liquid-glass.umd.js` from the ES module. `minify.mjs` runs terser and esbuild with the same options used for the sizes above. `npm run build` and `npm run minify` run the steps on their own.

## License

MIT. See `LICENSE`.
