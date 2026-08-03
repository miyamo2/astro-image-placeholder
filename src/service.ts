import type { ImageMetadata, ImageTransform, LocalImageService } from "astro";
import sharpService from "astro/assets/services/sharp";
import type { SharpImageServiceConfig } from "astro/assets/services/sharp";
import { isRemoteAllowed } from "astro/assets/utils";
import { inferRemoteSize } from "astro/assets/utils/inferRemoteSize.js";
import { publishActiveConfig, resolveConfig } from "./internal/config.js";
import {
  loadLocalImageInfo,
  loadRemoteImageInfo,
  type RemoteFetchGuard,
} from "./internal/placeholder.js";
import type {
  ImagePlaceholderConfig,
  ImagePlaceholderInfo,
  ResolvedImagePlaceholderConfig,
} from "./types.js";

export type ImagePlaceholderServiceConfig = SharpImageServiceConfig & ImagePlaceholderConfig;

/** the subset of astro's image config the hooks actually read */
interface ServiceImageConfig {
  service: { entrypoint: string; config: ImagePlaceholderServiceConfig };
  domains?: string[];
  remotePatterns?: Parameters<typeof isRemoteAllowed>[1]["remotePatterns"];
}

const guardFor = (imageConfig: ServiceImageConfig): RemoteFetchGuard => ({
  isAllowed: (url) =>
    isRemoteAllowed(url, {
      domains: imageConfig.domains ?? [],
      remotePatterns: imageConfig.remotePatterns ?? [],
    }),
});

const isRemoteUrl = (src: string): boolean => /^https?:\/\//i.test(src);

const infoFor = (
  src: ImageTransform["src"],
  config: ResolvedImagePlaceholderConfig,
  imageConfig: ServiceImageConfig,
): Promise<ImagePlaceholderInfo | undefined> => {
  if (typeof src === "string") {
    // anything else is a path into `public/`, which has no build-time
    // representation the service can read
    return isRemoteUrl(src)
      ? loadRemoteImageInfo(src, config, guardFor(imageConfig))
      : Promise.resolve(undefined);
  }
  // As of astro 7.1.6 this is never taken for `import`ed assets: `getImage()`
  // swaps `src` for a `structuredClone` of the metadata before it calls any
  // hook, and `fsPath` is a non-enumerable property, so the clone loses it.
  // `getImagePlaceholder(image)` covers local images instead. Kept because it is
  // correct whenever `fsPath` does survive.
  const fsPath = (src as ImageMetadata & { fsPath?: string }).fsPath;
  return fsPath ? loadLocalImageInfo(fsPath, config) : Promise.resolve(undefined);
};

/**
 * The service's own type.
 *
 * `getRemoteSize` is declared here rather than inherited: astro 5's
 * `LocalImageService` has no such member (it arrived in v6), so leaving it to
 * the inherited type makes the object literal fail its excess-property check
 * when the package is typechecked against v5. Declaring it keeps one source
 * file valid across every astro major in the peer range — v5 just never calls
 * it.
 */
export interface ImagePlaceholderImageService
  extends Omit<LocalImageService<ImagePlaceholderServiceConfig>, "getRemoteSize"> {
  getRemoteSize(url: string, imageConfig: any): Promise<Omit<ImageMetadata, "src" | "fsPath">>;
}

/**
 * Astro's sharp service, plus:
 *
 * - `getRemoteSize` — puts remote dimension probing on a disk cache instead of
 *   re-fetching every image on every build.
 * - `getHTMLAttributes` — attaches the blur placeholder as `data-placeholder`,
 *   so a single `getImage()` call returns `src`, `srcSet` and the placeholder.
 *
 * Both share one fetch, one decode and one cache entry per source image.
 *
 * This covers **remote** images. Local `import`ed assets need
 * `getImagePlaceholder(image)` — see the note on `infoFor` above.
 */
const imagePlaceholderService: ImagePlaceholderImageService = {
  ...sharpService,

  async getHTMLAttributes(options, imageConfig) {
    const typedConfig = imageConfig as unknown as ServiceImageConfig;
    publishActiveConfig(typedConfig.service.config);
    const attributes =
      (await sharpService.getHTMLAttributes?.(options, imageConfig)) ?? ({} as Record<string, any>);

    const config = resolveConfig(typedConfig.service.config);
    if (!config.placeholder) {
      return attributes;
    }
    const info = await infoFor(options.src, config, typedConfig);
    if (info?.placeholder) {
      attributes[config.attributeName] = info.placeholder;
    }
    return attributes;
  },

  async getRemoteSize(url, imageConfig) {
    const typedConfig = imageConfig as unknown as ServiceImageConfig;
    publishActiveConfig(typedConfig.service.config);
    const config = resolveConfig(typedConfig.service.config);
    const info = await loadRemoteImageInfo(url, config, guardFor(typedConfig));
    if (info?.format) {
      return {
        width: info.width,
        height: info.height,
        format: info.format,
        ...(info.orientation === undefined ? {} : { orientation: info.orientation }),
      };
    }
    // the cache entry could not be built (offline, unreadable image, …) — let
    // core do what it would have done without this service
    return inferRemoteSize(url, imageConfig as never);
  },
};

export default imagePlaceholderService;
