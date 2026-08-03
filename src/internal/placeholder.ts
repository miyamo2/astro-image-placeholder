import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import pLimit, { type LimitFunction } from "p-limit";
import { imageMetadata } from "astro/assets/utils";
import type {
  ImagePlaceholderInfo,
  PlaceholderFormat,
  ResolvedImagePlaceholderConfig,
} from "../types.js";
import { CACHE_VERSION } from "./config.js";

const MIME_TYPES: Record<PlaceholderFormat, string> = {
  webp: "image/webp",
  jpeg: "image/jpeg",
  png: "image/png",
  avif: "image/avif",
};

/** A source image, identified without having to read its bytes first. */
interface ImageSource {
  /** stable identity of the bytes; part of the cache key */
  identity: string;
  /** shown in warnings */
  label: string;
  read: () => Promise<Uint8Array>;
}

/**
 * The disk cache is shared by `getRemoteSize`, `getHTMLAttributes` and
 * `getRemoteImageSize`, so a single fetch + decode serves all three. The key
 * covers the generation parameters as well as the source: changing
 * `placeholderWidth` and friends must not read back a placeholder built with
 * the previous settings.
 */
const cacheKeyOf = (identity: string, config: ResolvedImagePlaceholderConfig): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        v: CACHE_VERSION,
        identity,
        placeholder: config.placeholder,
        width: config.placeholderWidth,
        quality: config.placeholderQuality,
        format: config.placeholderFormat,
      }),
    )
    .digest("hex");

const limiters = new Map<number, LimitFunction>();

const limiterFor = (concurrency: number): LimitFunction => {
  let limit = limiters.get(concurrency);
  if (!limit) {
    limit = pLimit(concurrency);
    limiters.set(concurrency, limit);
  }
  return limit;
};

const inflight = new Map<string, Promise<ImagePlaceholderInfo | undefined>>();

const buildPlaceholder = async (
  bytes: Uint8Array,
  config: ResolvedImagePlaceholderConfig,
): Promise<string | undefined> => {
  if (!config.placeholder) {
    return undefined;
  }
  const { default: sharp } = await import("sharp");
  const resized = sharp(bytes).resize({ width: config.placeholderWidth });
  const quality = config.placeholderQuality;
  const encoded =
    config.placeholderFormat === "jpeg"
      ? resized.jpeg({ quality })
      : config.placeholderFormat === "png"
        ? resized.png({ quality })
        : config.placeholderFormat === "avif"
          ? resized.avif({ quality })
          : resized.webp({ quality });
  const buffer = await encoded.toBuffer();
  return `data:${MIME_TYPES[config.placeholderFormat]};base64,${buffer.toString("base64")}`;
};

const describe = async (
  source: ImageSource,
  config: ResolvedImagePlaceholderConfig,
): Promise<ImagePlaceholderInfo> => {
  const bytes = await source.read();
  // astro's own probe, so the dimensions the service reports are exactly the
  // ones core would have inferred (including the EXIF portrait swap)
  const metadata = await imageMetadata(bytes, source.label);
  const placeholder = await buildPlaceholder(bytes, config);
  return {
    width: metadata.width,
    height: metadata.height,
    format: metadata.format,
    ...(metadata.orientation === undefined ? {} : { orientation: metadata.orientation }),
    ...(placeholder === undefined ? {} : { placeholder }),
  };
};

const load = (
  source: ImageSource,
  config: ResolvedImagePlaceholderConfig,
): Promise<ImagePlaceholderInfo | undefined> => {
  const key = cacheKeyOf(source.identity, config);
  const memoized = inflight.get(key);
  if (memoized) {
    return memoized;
  }
  const promise = (async (): Promise<ImagePlaceholderInfo | undefined> => {
    const cacheFile = path.join(config.cacheDir, `${key}.json`);
    try {
      return JSON.parse(await readFile(cacheFile, "utf-8")) as ImagePlaceholderInfo;
    } catch {
      // cache miss
    }
    try {
      return await limiterFor(config.concurrency)(async () => {
        const info = await describe(source, config);
        await mkdir(config.cacheDir, { recursive: true });
        await writeFile(cacheFile, JSON.stringify(info));
        return info;
      });
    } catch (error) {
      console.warn(`[astro-image-placeholder] ${source.label}: ${String(error)}`);
      return undefined;
    }
  })();
  inflight.set(key, promise);
  return promise;
};

export interface RemoteFetchGuard {
  /** rejects urls the astro image config does not allow before anything is fetched */
  isAllowed?: (url: string) => boolean;
}

export const loadRemoteImageInfo = (
  url: string,
  config: ResolvedImagePlaceholderConfig,
  guard: RemoteFetchGuard = {},
): Promise<ImagePlaceholderInfo | undefined> =>
  load(
    {
      identity: `remote:${url}`,
      label: url,
      read: async () => {
        if (guard.isAllowed && !guard.isAllowed(url)) {
          throw new Error("remote image is not allowed by the astro image config");
        }
        const response = await fetch(url, { redirect: "follow" });
        if (!response.ok) {
          throw new Error(`failed to fetch image (${response.status})`);
        }
        // a redirect can land somewhere the allow list would have rejected
        if (guard.isAllowed && response.url && !guard.isAllowed(response.url)) {
          throw new Error(`redirected to a url that is not allowed: ${response.url}`);
        }
        return new Uint8Array(await response.arrayBuffer());
      },
    },
    config,
  );

export const loadLocalImageInfo = async (
  fsPath: string,
  config: ResolvedImagePlaceholderConfig,
): Promise<ImagePlaceholderInfo | undefined> => {
  let identity = `local:${fsPath}`;
  try {
    const stats = await stat(fsPath);
    identity = `local:${fsPath}:${stats.size}:${stats.mtimeMs}`;
  } catch {
    // let the read below produce the warning
  }
  return load(
    {
      identity,
      label: fsPath,
      read: () => readFile(fsPath),
    },
    config,
  );
};

/** test seam — the in-memory memoization is process-wide otherwise */
export const __clearMemoryCache = (): void => {
  inflight.clear();
};

export const __cacheKeyOf = cacheKeyOf;
