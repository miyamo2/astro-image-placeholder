/**
 * Escapes a value for interpolation into an HTML attribute or text node.
 *
 * `render` callbacks build raw HTML strings, so the values handed to them are
 * left untouched — run anything that comes from the markdown source through
 * this before splicing it in.
 */
export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
