import { afterEach, describe, expect, test } from "bun:test";
import { __clearMemoryCache } from "../../src/internal/placeholder.js";
import imagePlaceholderService, { type ImagePlaceholderServiceConfig } from "../../src/service.js";
import { makePng, makeTempDir, serveImages, writePng } from "./helpers.js";

afterEach(() => {
  __clearMemoryCache();
});

const imageConfigFor = (config: ImagePlaceholderServiceConfig) =>
  ({
    service: { entrypoint: "@miyamo2/astro-image-placeholder/service", config },
    domains: [],
    remotePatterns: [{ protocol: "http" }, { protocol: "https" }],
    endpoint: { route: "/_image" },
    layout: undefined,
    objectFit: "cover",
    objectPosition: "center",
    breakpoints: [],
    responsiveStyles: false,
  }) as never;

describe("getHTMLAttributes", () => {
  test("keeps the base attributes and adds the placeholder for a local image", async () => {
    const dir = await makeTempDir();
    const file = await writePng(dir, "thumb.png", 400, 300);

    const attributes = await imagePlaceholderService.getHTMLAttributes?.(
      {
        src: { src: "/@fs/thumb.png", fsPath: file, width: 400, height: 300, format: "png" },
        width: 200,
        height: 150,
        format: "webp",
      } as never,
      imageConfigFor({ cacheDir: dir }),
    );

    expect(attributes?.width).toBe(200);
    expect(attributes?.height).toBe(150);
    expect(attributes?.loading).toBe("lazy");
    expect(attributes?.decoding).toBe("async");
    expect(attributes?.["data-placeholder"]).toStartWith("data:image/webp;base64,");
  });

  test("adds the placeholder for a remote image and honours attributeName", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(800, 400) });
    try {
      const attributes = await imagePlaceholderService.getHTMLAttributes?.(
        { src: server.url("a.png"), width: 800, height: 400, format: "webp" } as never,
        imageConfigFor({ cacheDir: dir, attributeName: "data-lqip" }),
      );
      expect(attributes?.["data-lqip"]).toStartWith("data:image/webp;base64,");
      expect(attributes?.["data-placeholder"]).toBeUndefined();
    } finally {
      server.stop();
    }
  });

  test("does not touch the attributes when placeholders are disabled", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(80, 40) });
    try {
      const attributes = await imagePlaceholderService.getHTMLAttributes?.(
        { src: server.url("a.png"), width: 80, height: 40, format: "webp" } as never,
        imageConfigFor({ cacheDir: dir, placeholder: false }),
      );
      expect(attributes?.["data-placeholder"]).toBeUndefined();
      expect(server.hits()).toBe(0);
    } finally {
      server.stop();
    }
  });

  // what astro actually hands the hook for an `import`ed asset: `getImage()`
  // structuredClones the metadata first, and `fsPath` is non-enumerable
  test("adds nothing for image metadata that lost its fsPath", async () => {
    const dir = await makeTempDir();
    const attributes = await imagePlaceholderService.getHTMLAttributes?.(
      {
        src: { src: "/_astro/thumb.abcd1234.png", width: 400, height: 300, format: "png" },
        width: 200,
        height: 150,
        format: "webp",
      } as never,
      imageConfigFor({ cacheDir: dir }),
    );
    expect(attributes?.width).toBe(200);
    expect(attributes?.["data-placeholder"]).toBeUndefined();
  });

  test("leaves a public/ path alone instead of trying to read it", async () => {
    const dir = await makeTempDir();
    const attributes = await imagePlaceholderService.getHTMLAttributes?.(
      { src: "/images/logo.png", width: 100, height: 100, format: "webp" } as never,
      imageConfigFor({ cacheDir: dir }),
    );
    expect(attributes?.width).toBe(100);
    expect(attributes?.["data-placeholder"]).toBeUndefined();
  });
});

describe("getRemoteSize", () => {
  test("reports the natural size and shares the cache entry with the placeholder", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(500, 250) });
    try {
      const imageConfig = imageConfigFor({ cacheDir: dir });
      const size = await imagePlaceholderService.getRemoteSize?.(server.url("a.png"), imageConfig);
      expect(size).toMatchObject({ width: 500, height: 250, format: "png" });

      // one fetch covers both hooks
      const attributes = await imagePlaceholderService.getHTMLAttributes?.(
        { src: server.url("a.png"), width: 500, height: 250, format: "webp" } as never,
        imageConfig,
      );
      expect(attributes?.["data-placeholder"]).toStartWith("data:image/webp;base64,");
      expect(server.hits()).toBe(1);
    } finally {
      server.stop();
    }
  });

  test("still reports a size when placeholder generation is turned off", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(120, 60) });
    try {
      const size = await imagePlaceholderService.getRemoteSize?.(
        server.url("a.png"),
        imageConfigFor({ cacheDir: dir, placeholder: false }),
      );
      expect(size).toMatchObject({ width: 120, height: 60 });
    } finally {
      server.stop();
    }
  });

  test("falls back to core's probe when the image cannot be read", async () => {
    const dir = await makeTempDir();
    const server = serveImages({});
    try {
      // core's inferRemoteSize throws for a 404 — the point is that we delegate
      // rather than returning a bogus size of our own
      expect(
        imagePlaceholderService.getRemoteSize?.(
          server.url("missing.png"),
          imageConfigFor({ cacheDir: dir }),
        ),
      ).rejects.toThrow();
    } finally {
      server.stop();
    }
  });

  test("inherits the rest of the sharp service", () => {
    expect(typeof imagePlaceholderService.transform).toBe("function");
    expect(typeof imagePlaceholderService.parseURL).toBe("function");
    expect(typeof imagePlaceholderService.getURL).toBe("function");
    expect(typeof imagePlaceholderService.validateOptions).toBe("function");
  });
});
