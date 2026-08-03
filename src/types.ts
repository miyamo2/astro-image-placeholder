import type { ImageInputFormat } from "astro";
import type { Root } from "mdast";

/** Output format of the generated placeholder. */
export type PlaceholderFormat = "webp" | "jpeg" | "png" | "avif";

/**
 * Placeholder generation / caching options.
 *
 * These are passed through `image.service.config` in `astro.config.*`, so every
 * value has to be JSON-serializable.
 */
export interface ImagePlaceholderConfig {
  /**
   * Set to `false` to skip placeholder generation entirely (the service still
   * caches remote dimensions through `getRemoteSize`).
   *
   * @default true
   */
  placeholder?: boolean;
  /**
   * Width, in pixels, the source image is downscaled to before it is inlined as
   * a data URL. Keep this small — the result is embedded in the HTML.
   *
   * @default 20
   */
  placeholderWidth?: number;
  /**
   * Encoder quality used for the placeholder.
   *
   * @default 50
   */
  placeholderQuality?: number;
  /**
   * Encoder format used for the placeholder.
   *
   * @default "webp"
   */
  placeholderFormat?: PlaceholderFormat;
  /**
   * Name of the HTML attribute the placeholder data URL is exposed as. It ends
   * up in `getImage()`'s `result.attributes`.
   *
   * @default "data-placeholder"
   */
  attributeName?: string;
  /**
   * Directory the metadata cache (dimensions + placeholder) is written to,
   * relative to `process.cwd()` when not absolute.
   *
   * @default ".cache/remote-image-meta"
   */
  cacheDir?: string;
  /**
   * Maximum number of images decoded (and remote images fetched) in parallel.
   *
   * @default 8
   */
  concurrency?: number;
}

/** {@link ImagePlaceholderConfig} with every default filled in. */
export interface ResolvedImagePlaceholderConfig {
  placeholder: boolean;
  placeholderWidth: number;
  placeholderQuality: number;
  placeholderFormat: PlaceholderFormat;
  attributeName: string;
  cacheDir: string;
  concurrency: number;
}

/** Dimensions and placeholder of a single source image. */
export interface ImagePlaceholderInfo {
  width: number;
  height: number;
  format?: ImageInputFormat;
  orientation?: number;
  /** data URL of the downscaled image, absent when generation failed or is disabled */
  placeholder?: string;
}

/** Shape `image.service` expects in `astro.config.*`. */
export interface ImageServiceEntrypoint<T = ImagePlaceholderConfig> {
  entrypoint: string;
  config: T;
}

/** Natural size of a source image, as returned by {@link getRemoteImageSize}. */
export interface ImageSize {
  width: number;
  height: number;
}

/** Everything {@link ImagePlaceholderPluginOptions.render} gets to build its markup with. */
export interface ImagePlaceholderRenderContext {
  /** optimized image url (`getImage()`'s `src`) */
  src: string;
  /** width-descriptor srcset, absent when only one candidate was generated */
  srcSet?: string;
  /** `sizes` value paired with `srcSet` */
  sizes?: string;
  /** rendered width, in pixels */
  width: number;
  /** rendered height, in pixels */
  height: number;
  /** placeholder data URL, absent when generation failed or is disabled */
  placeholder?: string;
  /** original url of the markdown `image` node */
  url: string;
  /** `alt` of the markdown `image` node */
  alt?: string;
  /** `title` of the markdown `image` node */
  title?: string;
}

export interface ImagePlaceholderPluginOptions {
  /**
   * Decides which `image` nodes are rewritten.
   *
   * @default (url) => /^https?:\/\//.test(url)
   */
  test?: (url: string) => boolean;
  /**
   * Target rendered width, in pixels. Clamped to the image's natural width.
   *
   * @default 800
   */
  width?: number;
  /**
   * Output format handed to `getImage()`.
   *
   * @default "webp"
   */
  format?: string;
  /**
   * Output quality handed to `getImage()`.
   *
   * @default 100
   */
  quality?: number | string;
  /**
   * Overrides the srcset candidate widths. By default the target width is
   * offered alongside a 2x candidate capped at the natural width.
   */
  widths?: (context: { width: number; naturalWidth: number }) => number[];
  /**
   * Builds the `sizes` attribute. Returning `undefined` omits it.
   *
   * @default (width) => `(max-width: ${width}px) 100vw, ${width}px`
   */
  sizes?: (width: number) => string | undefined;
  /** Turns a matched image into an HTML string. Markup is the caller's job. */
  render: (context: ImagePlaceholderRenderContext) => string;
  /**
   * Called when an image could not be processed. The node is left untouched.
   *
   * @default logs a warning
   */
  onError?: (error: unknown, url: string) => void;
}

/** An mdast transform, compatible with unified's remark plugins. */
export type ImagePlaceholderTransform = (tree: Root) => Promise<void>;
