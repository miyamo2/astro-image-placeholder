import { afterEach, describe, expect, test } from "bun:test";
import type { Root } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { defineImagePlaceholderService } from "../../src/index.js";
import { __clearMemoryCache } from "../../src/internal/placeholder.js";
import { __setGetImage, remarkImagePlaceholder } from "../../src/remark.js";
import imagePlaceholderService from "../../src/service.js";
import type { ImagePlaceholderRenderContext } from "../../src/types.js";
import { makePng, makeTempDir, serveImages } from "./helpers.js";

afterEach(() => {
  __clearMemoryCache();
  __setGetImage(undefined);
});

const parse = (markdown: string): Root =>
  unified().use(remarkParse).parse(markdown) as unknown as Root;

/**
 * Stands in for `astro:assets`'s `getImage`, wired to the real service so the
 * placeholder reaches `render` the same way it does during a build.
 */
const installGetImage = (cacheDir: string) => {
  const imageConfig = {
    service: { entrypoint: "@miyamo2/astro-image-placeholder/service", config: { cacheDir } },
    domains: [],
    remotePatterns: [{ protocol: "http" }, { protocol: "https" }],
  } as never;
  const calls: Record<string, unknown>[] = [];
  __setGetImage(async (options) => {
    calls.push(options);
    const widths = (options.widths as number[] | undefined) ?? [];
    return {
      src: `/_astro/optimized-${options.width}.webp`,
      srcSet: {
        attribute: widths.map((w) => `/_astro/optimized-${w}.webp ${w}w`).join(", "),
      },
      attributes:
        (await imagePlaceholderService.getHTMLAttributes?.(options as never, imageConfig)) ?? {},
    };
  });
  return calls;
};

describe("remarkImagePlaceholder", () => {
  test("replaces a matching image node with the rendered html", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    const calls = installGetImage(dir);
    const server = serveImages({ "mountain.png": await makePng(1600, 900) });
    try {
      const url = server.url("mountain.png");
      const tree = parse(`![a mountain](${url} "the title")`);
      const contexts: ImagePlaceholderRenderContext[] = [];

      await remarkImagePlaceholder({
        width: 800,
        render: (context) => {
          contexts.push(context);
          return `<figure data-src="${context.src}"></figure>`;
        },
      })(tree);

      expect(contexts).toHaveLength(1);
      const context = contexts[0] as ImagePlaceholderRenderContext;
      expect(context.url).toBe(url);
      expect(context.alt).toBe("a mountain");
      expect(context.title).toBe("the title");
      expect(context.width).toBe(800);
      expect(context.height).toBe(450);
      expect(context.srcSet).toBe(
        "/_astro/optimized-800.webp 800w, /_astro/optimized-1600.webp 1600w",
      );
      expect(context.sizes).toBe("(max-width: 800px) 100vw, 800px");
      expect(context.placeholder).toStartWith("data:image/webp;base64,");

      // 2x candidate capped at the natural width
      expect(calls[0]?.widths).toEqual([800, 1600]);
      expect(calls[0]?.format).toBe("webp");
      expect(calls[0]?.quality).toBe(100);

      const node = (tree.children[0] as { children: unknown[] }).children[0] as {
        type: string;
        value: string;
        children?: unknown;
      };
      expect(node.type).toBe("html");
      expect(node.value).toBe('<figure data-src="/_astro/optimized-800.webp"></figure>');
      expect(node.children).toBeUndefined();
    } finally {
      server.stop();
    }
  });

  test("clamps the target width to the natural width", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    installGetImage(dir);
    const server = serveImages({ "small.png": await makePng(300, 200) });
    try {
      const tree = parse(`![](${server.url("small.png")})`);
      const contexts: ImagePlaceholderRenderContext[] = [];
      await remarkImagePlaceholder({
        width: 800,
        render: (c) => {
          contexts.push(c);
          return "<i></i>";
        },
      })(tree);

      expect(contexts[0]?.width).toBe(300);
      expect(contexts[0]?.height).toBe(200);
      // no 2x candidate to offer, so a single-width srcset
      expect(contexts[0]?.srcSet).toBe("/_astro/optimized-300.webp 300w");
      expect(contexts[0]?.sizes).toBe("(max-width: 300px) 100vw, 300px");
    } finally {
      server.stop();
    }
  });

  test("leaves nodes the test rejects untouched, and never calls getImage for them", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    const calls = installGetImage(dir);
    const tree = parse("![local](./relative.png)\n\n![data](data:image/png;base64,AAAA)");

    await remarkImagePlaceholder({ render: () => "<i></i>" })(tree);

    expect(calls).toHaveLength(0);
    expect((tree.children[0] as { children: { type: string }[] }).children[0]?.type).toBe("image");
    expect((tree.children[1] as { children: { type: string }[] }).children[0]?.type).toBe("image");
  });

  test("honours a custom test, widths and sizes", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    const calls = installGetImage(dir);
    const server = serveImages({ "a.png": await makePng(1000, 500) });
    try {
      const url = server.url("a.png");
      const tree = parse(`![](${url})`);
      const contexts: ImagePlaceholderRenderContext[] = [];

      await remarkImagePlaceholder({
        test: (candidate) => candidate === url,
        width: 400,
        widths: ({ width }) => [width, width * 2],
        sizes: () => "100vw",
        format: "avif",
        quality: 60,
        render: (c) => {
          contexts.push(c);
          return "<i></i>";
        },
      })(tree);

      expect(calls[0]?.widths).toEqual([400, 800]);
      expect(calls[0]?.format).toBe("avif");
      expect(calls[0]?.quality).toBe(60);
      expect(contexts[0]?.sizes).toBe("100vw");
    } finally {
      server.stop();
    }
  });

  test("leaves the node alone and reports when an image cannot be read", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    installGetImage(dir);
    const server = serveImages({});
    try {
      const tree = parse(`![](${server.url("missing.png")})`);
      await remarkImagePlaceholder({ render: () => "<i></i>" })(tree);
      expect((tree.children[0] as { children: { type: string }[] }).children[0]?.type).toBe(
        "image",
      );
    } finally {
      server.stop();
    }
  });

  test("surfaces a render failure through onError without failing the build", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    installGetImage(dir);
    const server = serveImages({ "a.png": await makePng(100, 100) });
    try {
      const tree = parse(`![](${server.url("a.png")})`);
      const errors: unknown[] = [];
      await remarkImagePlaceholder({
        render: () => {
          throw new Error("boom");
        },
        onError: (error) => errors.push(error),
      })(tree);

      expect(errors).toHaveLength(1);
      expect((tree.children[0] as { children: { type: string }[] }).children[0]?.type).toBe(
        "image",
      );
    } finally {
      server.stop();
    }
  });

  test("explains what to do when astro:assets cannot be resolved", async () => {
    const dir = await makeTempDir();
    defineImagePlaceholderService({ cacheDir: dir });
    const server = serveImages({ "a.png": await makePng(100, 100) });
    try {
      const tree = parse(`![](${server.url("a.png")})`);
      expect(remarkImagePlaceholder({ render: () => "<i></i>" })(tree)).rejects.toThrow(
        /vite\.ssr\.noExternal/,
      );
    } finally {
      server.stop();
    }
  });
});
