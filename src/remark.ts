import type { Image as MdastImage, Root } from "mdast";
import { visit } from "unist-util-visit";
import { getRemoteImageSize, placeholderAttributeName } from "./size.js";
import type {
  ImagePlaceholderPluginOptions,
  ImagePlaceholderRenderContext,
  ImagePlaceholderTransform,
} from "./types.js";

type GetImageOptions = Record<string, unknown>;

interface GetImageResultish {
  src: string;
  srcSet: { attribute: string };
  attributes: Record<string, any>;
}

type GetImage = (options: GetImageOptions) => Promise<GetImageResultish>;

let injectedGetImage: GetImage | undefined;

/**
 * `astro:assets` is a virtual module: it only resolves for code that goes
 * through astro's vite pipeline. Importing it lazily keeps the rest of the
 * package usable (and testable) outside of a build, and lets us explain the
 * failure when a bundler externalizes this package out of that pipeline.
 */
const resolveGetImage = async (): Promise<GetImage> => {
  if (injectedGetImage) {
    return injectedGetImage;
  }
  let module: { getImage?: GetImage };
  try {
    module = (await import("astro:assets")) as unknown as { getImage?: GetImage };
  } catch (error) {
    throw new Error(
      "[astro-image-placeholder] could not import `astro:assets`. remarkImagePlaceholder has to " +
        'run inside an astro build; if it does, add "@miyamo2/astro-image-placeholder" to ' +
        "`vite.ssr.noExternal` in astro.config so the virtual module resolves. " +
        `(cause: ${String(error)})`,
    );
  }
  if (!module.getImage) {
    throw new Error("[astro-image-placeholder] `astro:assets` did not export `getImage`");
  }
  return module.getImage;
};

/** test seam */
export const __setGetImage = (getImage: GetImage | undefined): void => {
  injectedGetImage = getImage;
};

const DEFAULT_TEST = (url: string): boolean => /^https?:\/\//i.test(url);

const DEFAULT_WIDTHS = ({
  width,
  naturalWidth,
}: {
  width: number;
  naturalWidth: number;
}): number[] => {
  // offer up to 2x of the target width, capped at the source width, so hidpi
  // screens get a sharp candidate instead of an upscaled 1x image
  const cap = Math.min(naturalWidth, width * 2);
  return cap > width ? [width, cap] : [width];
};

const DEFAULT_SIZES = (width: number): string => `(max-width: ${width}px) 100vw, ${width}px`;

/**
 * mdast transform that rewrites matching `image` nodes into the HTML returned
 * by `options.render`.
 *
 * Node walking, the async dance and the node replacement live here; the caller
 * only supplies the markup.
 */
export const remarkImagePlaceholder = (
  options: ImagePlaceholderPluginOptions,
): ImagePlaceholderTransform => {
  const test = options.test ?? DEFAULT_TEST;
  const targetWidth = options.width ?? 800;
  const widthsOf = options.widths ?? DEFAULT_WIDTHS;
  const sizesOf = options.sizes ?? DEFAULT_SIZES;
  const onError =
    options.onError ??
    ((error: unknown, url: string) => {
      console.warn(`[astro-image-placeholder] ${url}: ${String(error)}`);
    });

  return async (tree: Root): Promise<void> => {
    const nodes: MdastImage[] = [];
    visit(tree, "image", (node: MdastImage) => {
      if (node.url && test(node.url)) {
        nodes.push(node);
      }
    });
    if (nodes.length === 0) {
      return;
    }

    const getImage = await resolveGetImage();
    const attributeName = placeholderAttributeName();

    await Promise.all(
      nodes.map(async (node) => {
        try {
          const natural = await getRemoteImageSize(node.url);
          if (!natural) {
            return;
          }
          const width = Math.min(targetWidth, natural.width);
          const height = Math.round((width * natural.height) / natural.width);
          const result = await getImage({
            src: node.url,
            width,
            height,
            widths: widthsOf({ width, naturalWidth: natural.width }),
            format: options.format ?? "webp",
            quality: options.quality ?? 100,
          });

          const srcSet = result.srcSet.attribute !== "" ? result.srcSet.attribute : undefined;
          const context: ImagePlaceholderRenderContext = {
            src: result.src,
            srcSet,
            sizes: srcSet ? sizesOf(width) : undefined,
            width,
            height,
            placeholder: result.attributes[attributeName] as string | undefined,
            url: node.url,
            alt: node.alt ?? undefined,
            title: node.title ?? undefined,
          };

          // render before touching the node: a throwing callback must leave the
          // original `image` node behind, not a half-converted `html` one
          const html = options.render(context);
          const replacement = node as unknown as {
            type: string;
            value: string;
            children?: unknown;
          };
          replacement.type = "html";
          replacement.value = html;
          delete replacement.children;
        } catch (error) {
          onError(error, node.url);
        }
      }),
    );
  };
};
