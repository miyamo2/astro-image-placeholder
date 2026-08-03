import path from "node:path";
import type { ImagePlaceholderConfig, ResolvedImagePlaceholderConfig } from "../types.js";

/**
 * Bumped whenever the shape of a cache entry — or the meaning of the values in
 * it — changes. It is part of the cache key, so old entries are simply never
 * looked up again instead of being read back as garbage.
 */
export const CACHE_VERSION = 1;

export const DEFAULT_CACHE_DIR = path.join(".cache", "remote-image-meta");

export const DEFAULTS: ResolvedImagePlaceholderConfig = {
  placeholder: true,
  placeholderWidth: 20,
  placeholderQuality: 50,
  placeholderFormat: "webp",
  attributeName: "data-placeholder",
  cacheDir: DEFAULT_CACHE_DIR,
  concurrency: 8,
};

export const resolveConfig = (
  config: ImagePlaceholderConfig | undefined,
): ResolvedImagePlaceholderConfig => {
  const cacheDir = config?.cacheDir ?? DEFAULTS.cacheDir;
  return {
    placeholder: config?.placeholder ?? DEFAULTS.placeholder,
    placeholderWidth: config?.placeholderWidth ?? DEFAULTS.placeholderWidth,
    placeholderQuality: config?.placeholderQuality ?? DEFAULTS.placeholderQuality,
    placeholderFormat: config?.placeholderFormat ?? DEFAULTS.placeholderFormat,
    attributeName: config?.attributeName ?? DEFAULTS.attributeName,
    cacheDir: path.isAbsolute(cacheDir) ? cacheDir : path.join(process.cwd(), cacheDir),
    concurrency: config?.concurrency ?? DEFAULTS.concurrency,
  };
};

/**
 * `getRemoteImageSize()` is called from user land, outside of any image service
 * hook, so it has no `imageConfig` to read the service config off of. Both
 * `defineImagePlaceholderService()` (evaluated while `astro.config.*` is loaded)
 * and the service hooks themselves publish the active config here so the two
 * sides derive the same cache key and share the same cache entry.
 *
 * A `globalThis` symbol rather than a module-level variable: the service
 * entrypoint and the package's main entrypoint may end up as separate module
 * instances depending on how the consuming bundler externalizes them.
 */
const ACTIVE_CONFIG = Symbol.for("@miyamo2/astro-image-placeholder.activeConfig");

type GlobalWithConfig = typeof globalThis & {
  [ACTIVE_CONFIG]?: ImagePlaceholderConfig;
};

export const publishActiveConfig = (config: ImagePlaceholderConfig | undefined): void => {
  if (config) {
    (globalThis as GlobalWithConfig)[ACTIVE_CONFIG] = config;
  }
};

export const readActiveConfig = (): ImagePlaceholderConfig | undefined =>
  (globalThis as GlobalWithConfig)[ACTIVE_CONFIG];
