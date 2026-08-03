import { describe, expect, test } from "bun:test";
import path from "node:path";
import { DEFAULTS, resolveConfig } from "../../src/internal/config.js";
import { __cacheKeyOf } from "../../src/internal/placeholder.js";
import { escapeHtml } from "../../src/internal/html.js";

describe("resolveConfig", () => {
  test("fills in the documented defaults", () => {
    const config = resolveConfig(undefined);
    expect(config.placeholder).toBe(true);
    expect(config.placeholderWidth).toBe(20);
    expect(config.placeholderQuality).toBe(50);
    expect(config.placeholderFormat).toBe("webp");
    expect(config.attributeName).toBe("data-placeholder");
    expect(config.concurrency).toBe(8);
  });

  test("resolves a relative cacheDir against cwd and leaves absolute ones alone", () => {
    expect(resolveConfig(undefined).cacheDir).toBe(path.join(process.cwd(), DEFAULTS.cacheDir));
    expect(resolveConfig({ cacheDir: "tmp/meta" }).cacheDir).toBe(
      path.join(process.cwd(), "tmp/meta"),
    );
    expect(resolveConfig({ cacheDir: "/var/cache/meta" }).cacheDir).toBe("/var/cache/meta");
  });
});

describe("cache key", () => {
  const base = resolveConfig(undefined);

  test("is stable for the same source and settings", () => {
    expect(__cacheKeyOf("remote:https://example.com/a.png", base)).toBe(
      __cacheKeyOf("remote:https://example.com/a.png", base),
    );
  });

  test("changes with the source", () => {
    expect(__cacheKeyOf("remote:https://example.com/a.png", base)).not.toBe(
      __cacheKeyOf("remote:https://example.com/b.png", base),
    );
  });

  // the bug this package was extracted to fix: keying on the url alone meant a
  // changed placeholder setting read back the value built with the old one
  test.each([
    ["placeholderWidth", { placeholderWidth: 32 }],
    ["placeholderQuality", { placeholderQuality: 80 }],
    ["placeholderFormat", { placeholderFormat: "jpeg" as const }],
    ["placeholder", { placeholder: false }],
  ])("changes with %s", (_name, override) => {
    expect(__cacheKeyOf("remote:https://example.com/a.png", base)).not.toBe(
      __cacheKeyOf("remote:https://example.com/a.png", resolveConfig(override)),
    );
  });

  test("does not change with cacheDir or concurrency", () => {
    expect(__cacheKeyOf("remote:https://example.com/a.png", base)).toBe(
      __cacheKeyOf(
        "remote:https://example.com/a.png",
        resolveConfig({ cacheDir: "/elsewhere", concurrency: 2 }),
      ),
    );
  });
});

describe("escapeHtml", () => {
  test("escapes the characters that break out of an attribute", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});
