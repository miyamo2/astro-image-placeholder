import type { ImageMetadata } from "astro";
import { readActiveConfig, resolveConfig } from "./internal/config.js";
import { loadLocalImageInfo, loadRemoteImageInfo } from "./internal/placeholder.js";
import type { ImagePlaceholderConfig, ImageSize } from "./types.js";

/**
 * Natural size of a remote image.
 *
 * `getImage()` needs the natural width up front to pick srcset candidates, and
 * that has to happen before the image service is ever consulted. This reads the
 * same disk cache the service does, so asking here does not cost an extra fetch
 * or an extra decode.
 *
 * Returns `undefined` when the image could not be fetched or decoded; a warning
 * is logged in that case.
 *
 * @param options overrides for this call. Omit it to use the config declared on
 * `image.service` in `astro.config.*` (picked up automatically when the service
 * was built with `defineImagePlaceholderService()`), falling back to the
 * package defaults.
 */
export const getRemoteImageSize = async (
  url: string,
  options?: ImagePlaceholderConfig,
): Promise<ImageSize | undefined> => {
  const config = resolveConfig(options ?? readActiveConfig());
  const info = await loadRemoteImageInfo(url, config);
  if (!info || info.width === 0 || info.height === 0) {
    return undefined;
  }
  return { width: info.width, height: info.height };
};

/**
 * Placeholder for a single image, without going through `getImage()`.
 *
 * Remote urls are handled by the image service already — reach for this when
 * the source is a **local** `ImageMetadata` (an `import`ed asset or a content
 * collection image).
 *
 * Astro strips the non-enumerable `fsPath` off `ImageMetadata` on its way into
 * the image service (`getImage()` replaces `src` with a `structuredClone` of it
 * before any hook runs, astro 7.1.6), so the service has nothing to read a local
 * file from. Passing the metadata here — where `fsPath` is still intact — is the
 * way around that.
 *
 * Reads the same cache the service does. Returns `undefined` when the image
 * could not be read, when placeholders are disabled, or when the metadata has no
 * `fsPath`.
 */
export const getImagePlaceholder = async (
  image: ImageMetadata | string,
  options?: ImagePlaceholderConfig,
): Promise<string | undefined> => {
  const config = resolveConfig(options ?? readActiveConfig());
  if (typeof image === "string") {
    return (await loadRemoteImageInfo(image, config))?.placeholder;
  }
  const fsPath = (image as ImageMetadata & { fsPath?: string }).fsPath;
  if (!fsPath) {
    return undefined;
  }
  return (await loadLocalImageInfo(fsPath, config))?.placeholder;
};

/** Name of the attribute the service exposes the placeholder as. */
export const placeholderAttributeName = (options?: ImagePlaceholderConfig): string =>
  resolveConfig(options ?? readActiveConfig()).attributeName;
