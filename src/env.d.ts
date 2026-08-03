/**
 * Minimal ambient declaration for the `astro:assets` virtual module.
 *
 * The real one ships with `astro/client`, but that pulls in the whole client
 * type surface; this package only ever touches `getImage`, and only through a
 * lazy import. `.d.ts` inputs are not re-emitted, so nothing here reaches
 * consumers.
 */
declare module "astro:assets" {
  export const getImage: (options: Record<string, unknown>) => Promise<{
    src: string;
    srcSet: { attribute: string };
    attributes: Record<string, any>;
  }>;
}
