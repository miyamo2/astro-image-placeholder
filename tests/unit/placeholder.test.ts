import { afterEach, describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { resolveConfig } from "../../src/internal/config.js";
import type { ImagePlaceholderInfo } from "../../src/types.js";
import {
  __clearMemoryCache,
  loadLocalImageInfo,
  loadRemoteImageInfo,
} from "../../src/internal/placeholder.js";
import { makePng, makeTempDir, serveImages, writePng } from "./helpers.js";

afterEach(() => {
  __clearMemoryCache();
});

describe("loadLocalImageInfo", () => {
  test("reports the natural size and a data-url placeholder", async () => {
    const dir = await makeTempDir();
    const file = await writePng(dir, "local.png", 640, 480);
    const info = await loadLocalImageInfo(file, resolveConfig({ cacheDir: dir }));

    expect(info).toBeDefined();
    expect(info?.width).toBe(640);
    expect(info?.height).toBe(480);
    expect(info?.format).toBe("png");
    expect(info?.placeholder).toStartWith("data:image/webp;base64,");
  });

  test("honours placeholderFormat and skips generation when disabled", async () => {
    const dir = await makeTempDir();
    const file = await writePng(dir, "local.png", 100, 50);

    const jpeg = await loadLocalImageInfo(
      file,
      resolveConfig({ cacheDir: dir, placeholderFormat: "jpeg" }),
    );
    expect(jpeg?.placeholder).toStartWith("data:image/jpeg;base64,");

    __clearMemoryCache();
    const off = await loadLocalImageInfo(
      file,
      resolveConfig({ cacheDir: dir, placeholder: false }),
    );
    expect(off?.width).toBe(100);
    expect(off?.placeholder).toBeUndefined();
  });

  test("returns undefined and warns instead of throwing for an unreadable file", async () => {
    const dir = await makeTempDir();
    const info = await loadLocalImageInfo(`${dir}/missing.png`, resolveConfig({ cacheDir: dir }));
    expect(info).toBeUndefined();
  });
});

describe("loadRemoteImageInfo", () => {
  test("fetches once and serves every later call from cache", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(300, 150) });
    try {
      const config = resolveConfig({ cacheDir: dir });
      const url = server.url("a.png");

      const first = await loadRemoteImageInfo(url, config);
      expect(first?.width).toBe(300);
      expect(first?.height).toBe(150);
      expect(server.hits()).toBe(1);

      // in-memory
      await loadRemoteImageInfo(url, config);
      expect(server.hits()).toBe(1);

      // and from disk, once the memoization is gone
      __clearMemoryCache();
      const fromDisk = await loadRemoteImageInfo(url, config);
      expect(fromDisk).toEqual(first as ImagePlaceholderInfo);
      expect(server.hits()).toBe(1);
    } finally {
      server.stop();
    }
  });

  test("re-generates rather than reusing an entry built with other settings", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(300, 150) });
    try {
      const url = server.url("a.png");
      const small = await loadRemoteImageInfo(url, resolveConfig({ cacheDir: dir }));

      __clearMemoryCache();
      const large = await loadRemoteImageInfo(
        url,
        resolveConfig({ cacheDir: dir, placeholderWidth: 40 }),
      );

      expect(server.hits()).toBe(2);
      expect(small?.placeholder).toBeString();
      expect(large?.placeholder).not.toBe(small?.placeholder);
      expect((await readdir(dir)).filter((f) => f.endsWith(".json"))).toHaveLength(2);
    } finally {
      server.stop();
    }
  });

  test("never fetches a url the allow list rejects", async () => {
    const dir = await makeTempDir();
    const server = serveImages({ "a.png": await makePng(10, 10) });
    try {
      const info = await loadRemoteImageInfo(
        server.url("a.png"),
        resolveConfig({ cacheDir: dir }),
        {
          isAllowed: () => false,
        },
      );
      expect(info).toBeUndefined();
      expect(server.hits()).toBe(0);
    } finally {
      server.stop();
    }
  });

  test("returns undefined for a non-ok response", async () => {
    const dir = await makeTempDir();
    const server = serveImages({});
    try {
      expect(
        await loadRemoteImageInfo(server.url("nope.png"), resolveConfig({ cacheDir: dir })),
      ).toBeUndefined();
    } finally {
      server.stop();
    }
  });
});
