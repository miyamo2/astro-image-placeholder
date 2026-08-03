import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

export const makeTempDir = (prefix = "aip-"): Promise<string> =>
  mkdtemp(path.join(tmpdir(), prefix));

/** A deterministic solid-colour PNG, so byte comparisons across runs hold. */
export const makePng = (
  width: number,
  height: number,
  colour: { r: number; g: number; b: number } = { r: 20, g: 120, b: 200 },
): Promise<Buffer> =>
  sharp({
    create: { width, height, channels: 3, background: colour },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();

export const writePng = async (
  dir: string,
  name: string,
  width: number,
  height: number,
): Promise<string> => {
  const file = path.join(dir, name);
  await writeFile(file, await makePng(width, height));
  return file;
};

export interface ImageServer {
  url: (name: string) => string;
  hits: () => number;
  stop: () => void;
}

/** Serves a set of in-memory images and counts requests, to prove caching. */
export const serveImages = (images: Record<string, Buffer>): ImageServer => {
  let hits = 0;
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const name = new URL(request.url).pathname.slice(1);
      const body = images[name];
      if (!body) {
        return new Response("not found", { status: 404 });
      }
      hits += 1;
      return new Response(new Uint8Array(body), {
        headers: { "content-type": "image/png" },
      });
    },
  });
  return {
    url: (name) => `http://127.0.0.1:${server.port}/${name}`,
    hits: () => hits,
    stop: () => server.stop(true),
  };
};
