import { publishActiveConfig } from "./internal/config.js";
import type { ImagePlaceholderServiceConfig } from "./service.js";
import type { ImageServiceEntrypoint } from "./types.js";

export { escapeHtml } from "./internal/html.js";
export { remarkImagePlaceholder } from "./remark.js";
export { getImagePlaceholder, getRemoteImageSize, placeholderAttributeName } from "./size.js";
export type { ImagePlaceholderServiceConfig } from "./service.js";
export type {
  ImagePlaceholderConfig,
  ImagePlaceholderInfo,
  ImagePlaceholderPluginOptions,
  ImagePlaceholderRenderContext,
  ImagePlaceholderTransform,
  ImageServiceEntrypoint,
  ImageSize,
  PlaceholderFormat,
  ResolvedImagePlaceholderConfig,
} from "./types.js";

/** Module specifier astro loads the image service from. */
export const SERVICE_ENTRYPOINT = "@miyamo2/astro-image-placeholder/service";

/**
 * Ready-to-use value for `image.service` in `astro.config.*`:
 *
 * ```ts
 * import { imagePlaceholderService } from "@miyamo2/astro-image-placeholder";
 *
 * export default defineConfig({
 *   image: { service: imagePlaceholderService },
 * });
 * ```
 *
 * Use {@link defineImagePlaceholderService} to change the defaults.
 */
export const imagePlaceholderService: ImageServiceEntrypoint<ImagePlaceholderServiceConfig> = {
  entrypoint: SERVICE_ENTRYPOINT,
  config: {},
};

/**
 * Same as {@link imagePlaceholderService}, with placeholder and sharp options.
 *
 * Calling this (rather than using the bare object) also lets
 * {@link getRemoteImageSize} see the configuration, so both sides of the cache
 * agree on the cache key.
 */
export const defineImagePlaceholderService = (
  config: ImagePlaceholderServiceConfig = {},
): ImageServiceEntrypoint<ImagePlaceholderServiceConfig> => {
  publishActiveConfig(config);
  return { entrypoint: SERVICE_ENTRYPOINT, config };
};
