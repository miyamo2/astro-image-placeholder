# @miyamo2/astro-image-placeholder

[![npm](https://img.shields.io/npm/v/@miyamo2/astro-image-placeholder)](https://www.npmjs.com/package/@miyamo2/astro-image-placeholder)
[![license](https://img.shields.io/npm/l/@miyamo2/astro-image-placeholder)](./LICENSE)

Blur / LQIP placeholders for Astro images.

Astro already does the hard parts of image handling — build-time optimization of
remote urls, aspect-ratio completion, `srcset` / `sizes` generation, and caching
of the generated files. The one thing it has no answer for is the *placeholder*:
a tiny inlined version of the image to show while the real one loads.

This package fills that gap, and nothing else:

- a **custom image service** that attaches the placeholder to every
  `getImage()` result as `data-placeholder`, and that puts remote dimension
  probing on a disk cache instead of re-fetching every image on every build
- a **remark visitor** that rewrites images in markdown bodies, so the only
  thing you write is the markup

Requires `astro@^5 || ^6 || ^7` and `sharp`.

On astro 5 everything works except `getRemoteSize`, which is a v6 addition —
astro 5 simply ignores that hook. This only costs you the cached dimension
probe behind `inferSize: true`; if you call `getRemoteImageSize()` to pick your
own `widths` (as below), you lose nothing.

```bash
npm install @miyamo2/astro-image-placeholder
```

## Setup

```ts
// astro.config.ts
import { defineConfig } from "astro/config";
import { imagePlaceholderService } from "@miyamo2/astro-image-placeholder";

export default defineConfig({
  image: {
    service: imagePlaceholderService,
    // the allow list is still yours to set; images it rejects are never fetched
    domains: ["images.example.com"],
  },
});
```

Use `defineImagePlaceholderService(config)` instead of the bare object when you
want to change the defaults:

```ts
import { defineImagePlaceholderService } from "@miyamo2/astro-image-placeholder";

image: {
  service: defineImagePlaceholderService({
    placeholderWidth: 24,          // default 20
    placeholderQuality: 40,        // default 50
    placeholderFormat: "webp",     // default "webp"
    attributeName: "data-lqip",    // default "data-placeholder"
    cacheDir: ".cache/image-meta", // default ".cache/remote-image-meta"
    concurrency: 8,                // default 8
    // sharp service options are accepted too
    webp: { effort: 4 },
  }),
}
```

Calling it (rather than using the bare object) also lets `getRemoteImageSize()`
and `getImagePlaceholder()` see the configuration, so every entry point derives
the same cache key and shares one cache entry per source image.

## Remote images

The service does the work. `getImage()` returns the placeholder alongside
everything else:

```ts
import { getImage } from "astro:assets";
import { getRemoteImageSize } from "@miyamo2/astro-image-placeholder";

const url = "https://images.example.com/mountain.jpg";

// `getImage()` needs the natural width up front to pick srcset candidates, and
// that happens before the service is ever consulted. This reads the same cache
// the service does, so it costs no extra fetch.
const size = await getRemoteImageSize(url);
const width = Math.min(800, size.width);
const height = Math.round((width * size.height) / size.width);

const result = await getImage({
  src: url,
  width,
  height,
  widths: [width, Math.min(size.width, width * 2)],
  format: "webp",
});

result.src;                            // /_astro/mountain.abcd1234.webp
result.srcSet.attribute;               // "... 800w, ... 1600w"
result.attributes["data-placeholder"]; // data:image/webp;base64,...
```

Passing `layout: "constrained"` to `getImage()` lets Astro pick `widths` and
`sizes` for you, in which case you do not need `getRemoteImageSize()` at all.

## Local images

Local images need one explicit call:

```ts
import { getImage } from "astro:assets";
import { getImagePlaceholder } from "@miyamo2/astro-image-placeholder";
import thumbnail from "../assets/thumbnail.png";

const result = await getImage({ src: thumbnail, width: 800, format: "webp" });
const placeholder = await getImagePlaceholder(thumbnail);
```

The service cannot cover this case: `getImage()` replaces `src` with a
`structuredClone` of the metadata before it calls any hook, and `fsPath` is a
non-enumerable property, so it does not survive the clone (astro 7.1.6). Handing
the metadata to `getImagePlaceholder()` — where `fsPath` is still intact — is the
way around it. It reads the same cache as everything else.

## The lazy-load pattern

The placeholder is a data url, meant to sit in the **background** of a wrapper
element while the real `<img loading="lazy">` is absolutely positioned on top of
it. The browser paints the placeholder immediately and the real image covers it
once it has loaded, with no JavaScript and no load event to listen for:

```astro
---
const placeholder = result.attributes["data-placeholder"];
---
<span
  style={`position: relative; display: block; max-width: ${width}px;` +
         (placeholder ? ` background-image: url('${placeholder}'); background-size: cover;` : "")}
>
  <!-- reserves the intrinsic size so the wrapper works in auto-sized containers -->
  <span style={`display: block; padding-bottom: ${(height / width) * 100}%;`}></span>
  <img
    src={result.src}
    srcset={result.srcSet.attribute}
    sizes={`(max-width: ${width}px) 100vw, ${width}px`}
    loading="lazy"
    decoding="async"
    style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover;"
  />
</span>
```

Two things matter here: the placeholder goes on the **wrapper**, not on the
`<img>`, and the `<img>` must be **stacked over** it rather than replacing it.
Setting the placeholder as the `<img>`'s own background does not work — the
browser paints the loaded image over its own background box anyway.

> Because the placeholder is exposed as an HTML attribute, Astro's `<Image />`
> component will spread it onto the `<img>` element, where it is dead weight
> (a base64 string on every image tag). Use `getImage()` and build the wrapper
> yourself, or set `placeholder: false` for projects that only use `<Image />`.

## Markdown bodies

`remarkImagePlaceholder` walks the mdast, matches `image` nodes, resolves each
one through `getRemoteImageSize()` + `getImage()`, and swaps the node for the
HTML your `render` callback returns. Node walking, the async handling and the
node replacement stay in the plugin; the markup is yours:

```ts
import { remarkImagePlaceholder, escapeHtml } from "@miyamo2/astro-image-placeholder";

const transform = remarkImagePlaceholder({
  width: 800,
  render: (ctx) => `
    <span class="resp-image-wrapper" style="position:relative;display:block;max-width:${ctx.width}px;">
      <a href="${escapeHtml(ctx.url)}" target="_blank" rel="noopener">
        <span style="display:block;padding-bottom:${(ctx.height / ctx.width) * 100}%;${
          ctx.placeholder ? `background-image:url('${ctx.placeholder}');background-size:cover;` : ""
        }"></span>
        <img
          alt="${escapeHtml(ctx.alt ?? "")}"
          src="${ctx.src}"
          srcset="${ctx.srcSet ?? ""}"
          sizes="${ctx.sizes ?? ""}"
          style="position:absolute;top:0;left:0;width:100%;height:100%;"
          loading="lazy"
          decoding="async"
        />
      </a>
    </span>`,
});
```

So a body containing

```md
![a mountain](https://images.example.com/mountain.jpg)
```

comes out as that markup, with `src` / `srcset` / the placeholder filled in at
build time.

The return value is a plain `(tree: Root) => Promise<void>`, so it drops into a
`unified()` pipeline as a plugin, or into any place that takes an mdast
transform:

```ts
unified().use(remarkParse).use(() => transform);
```

Values on the render context come from the markdown source unescaped — run
anything you splice into markup through the exported `escapeHtml`.

### Run it at render time, not during content-layer sync

`remarkImagePlaceholder` calls `getImage()`, and `getImage()` is only usable
while pages are being rendered — from a page, a layout, `getStaticPaths()`, or
anything they call. Do **not** call it from a content collection loader's
`load()`.

Rendering markdown at sync time and caching the HTML in the content store is an
appealing idea, and it breaks the build. Resolving the image service from the
sync module graph leaves a stale service instance behind in
`globalThis.astroAsset`, and image generation later fails against a Vite
environment that has since been torn down. The error you get names neither the
loader nor this package:

```
Unable to generate optimized image for /_astro/….png:
MissingSharp: Could not find Sharp. Please install Sharp (`sharp`) manually …
```

— on astro 7.1.6, with sharp installed and working. Other versions and
pipelines report the same underlying problem as `Vite module runner has been
closed`, failing the whole article render. Both mean the same thing: the call
happened too early.

Sync itself succeeds either way, so the failure surfaces well after the code
that caused it. If you see either message, look for a `getImage()` — or a
markdown render that reaches one — inside a loader.

### Options

| option | default | |
| --- | --- | --- |
| `render` | *(required)* | builds the HTML for a matched image |
| `test` | `/^https?:\/\//` | decides which `image` nodes are rewritten |
| `width` | `800` | target width, clamped to the natural width |
| `widths` | target + a 2x candidate capped at the natural width | srcset candidates |
| `sizes` | `(max-width: {w}px) 100vw, {w}px` | return `undefined` to omit |
| `format` / `quality` | `"webp"` / `100` | passed to `getImage()` |
| `onError` | logs a warning | called when an image fails; the node is left as-is |

An image that cannot be fetched or decoded never fails the build — it is
reported and the original markdown node is left untouched.

### If `astro:assets` fails to resolve

`remarkImagePlaceholder` imports `astro:assets` lazily, and that virtual module
only exists for code inside Astro's Vite pipeline. This resolves out of the box
in a normal build — including from `node_modules`, so no `noExternal` entry is
normally needed. If a bundler configuration externalizes this package out of
that pipeline you will get an error saying so, fixed with:

```ts
vite: { ssr: { noExternal: ["@miyamo2/astro-image-placeholder"] } }
```

## Caching

Dimensions and the placeholder are produced by a single fetch and a single
decode per source image, and written to one JSON file under `cacheDir`. The key
covers the source *and* the generation settings, so changing `placeholderWidth`
(or any other placeholder option) regenerates rather than reading back a value
built with the old settings.

Keep `cacheDir` between CI runs to avoid re-fetching every remote image on every
build. It is separate from Astro's own `<cacheDir>/assets` cache for generated
image files.

## Comparison

[`@unpic/placeholder`](https://github.com/ascorbic/unpic-placeholder) builds CSS
gradient placeholders, largely at runtime. This one generates real downscaled
images with sharp at build time, caches them on disk, hooks into
`ImageService.getRemoteSize` / `getHTMLAttributes` so a single `getImage()` call
returns the placeholder, and ships the markdown visitor.

## License

MIT
