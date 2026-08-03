import { afterEach, describe, expect, test } from "bun:test";
import { defineImagePlaceholderService } from "../../src/index.js";
import { __clearMemoryCache } from "../../src/internal/placeholder.js";
import {
  getImagePlaceholder,
  getRemoteImageSize,
  placeholderAttributeName,
} from "../../src/size.js";
import { makePng, makeTempDir, serveImages, writePng } from "./helpers.js";

afterEach(() => {
  __clearMemoryCache();
});

describe("getRemoteImageSize", () => {
  test("returns the natural size", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(1024, 768) });
    try {
      expect(await getRemoteImageSize(server.url("a.png"), { cacheDir: dir })).toEqual({
        width: 1024,
        height: 768,
      });
    } finally {
      server.stop();
    }
  });

  test("returns undefined instead of throwing when the image is unreachable", async () => {
    const dir = await makeTempDir();
    const server = serveImages({});
    try {
      expect(await getRemoteImageSize(server.url("a.png"), { cacheDir: dir })).toBeUndefined();
    } finally {
      server.stop();
    }
  });

  test("picks up the config declared through defineImagePlaceholderService", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir, attributeName: "data-lqip" });
    const server = serveImages({ "a.png": await makePng(64, 32) });
    try {
      expect(await getRemoteImageSize(server.url("a.png"))).toEqual({ width: 64, height: 32 });
      expect(placeholderAttributeName()).toBe("data-lqip");
    } finally {
      server.stop();
      defineImagePlaceholderService({});
    }
  });
});

describe("getImagePlaceholder", () => {
  test("builds a placeholder from local image metadata", async () => {
    const dir = await makeTempDir();
    const file = await writePng(dir, "thumb.png", 300, 200);
    const placeholder = await getImagePlaceholder(
      {
        src: "/_astro/thumb.hash.png",
        fsPath: file,
        width: 300,
        height: 200,
        format: "png",
      } as never,
      { cacheDir: dir },
    );
    expect(placeholder).toStartWith("data:image/webp;base64,");
  });

  test("returns undefined for metadata without an fsPath", async () => {
    const dir = await makeTempDir();
    expect(
      await getImagePlaceholder(
        { src: "/_astro/thumb.hash.png", width: 300, height: 200, format: "png" } as never,
        { cacheDir: dir },
      ),
    ).toBeUndefined();
  });

  test("also accepts a remote url, sharing the service's cache entry", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(200, 100) });
    try {
      const url = server.url("a.png");
      expect(await getImagePlaceholder(url, { cacheDir: dir })).toStartWith(
        "data:image/webp;base64,",
      );
      expect(await getRemoteImageSize(url, { cacheDir: dir })).toEqual({ width: 200, height: 100 });
      expect(server.hits()).toBe(1);
    } finally {
      server.stop();
    }
  });
});
