import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

export const IMAGE_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Find image_1.png/jpg/jpeg/webp beside the process working directory. */
export function findMediaPath(
  kind: string,
  index: number,
  mimeTypes = IMAGE_MIME_TYPES,
): string {
  for (const suffix of Object.keys(mimeTypes)) {
    const path = `${kind}_${index}${suffix}`;
    if (existsSync(path)) return path;
  }
  const expected = Object.keys(mimeTypes).join('/');
  throw new Error(`Expected ${kind}_${index}${expected}`);
}

export async function readMediaB64(path: string): Promise<string> {
  const data = await readFile(path);
  if (data.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(
      `Image exceeds the ${MAX_IMAGE_BYTES / 1024 / 1024} MB limit`,
    );
  }
  return Buffer.from(data).toString('base64');
}

export function mediaDataUrl(
  path: string,
  mediaB64: string,
  mimeTypes = IMAGE_MIME_TYPES,
): string {
  const mimeType = mimeTypes[extname(path).toLowerCase()];
  if (!mimeType)
    throw new Error(`Unsupported image file type: ${extname(path)}`);
  return `data:${mimeType};base64,${mediaB64}`;
}

export async function imagePathToDataUrl(path: string): Promise<string> {
  return mediaDataUrl(path, await readMediaB64(path));
}

/** Convenience helper matching the image_1.* layout used in NVIDIA examples. */
export async function findImageDataUrl(index = 1): Promise<string> {
  return imagePathToDataUrl(findMediaPath('image', index));
}
