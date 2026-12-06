import {
  fitWithinEdge,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE,
  PHOTO_QUALITY_STEPS,
  PHOTO_SCALE_STEPS,
  PHOTO_SOURCE_MAX_BYTES,
} from "./photo-limits";

/**
 * The browser-side downscale (R11, D10): a photo is made report-sized before it
 * leaves the device, so storage never holds a 12 MP file that a 52 mm receipt
 * appendix cannot use.
 *
 * Decoded through `createImageBitmap`, which applies the EXIF orientation while it
 * decodes, then re-encoded as JPEG on a white matte. Re-encoding drops EXIF, GPS
 * included. Quality steps down first; if 300 KiB is still out of reach, the pixels
 * step down too.
 *
 * This module touches `document` and is therefore only imported by the gallery.
 */

export type DownscaledPhoto = {
  blob: Blob;
  width: number;
  height: number;
};

function canvasToJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
}

function drawOnWhite(
  bitmap: ImageBitmap,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare a photo.");

  // JPEG has no alpha channel: a transparent PNG would otherwise come out black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

/**
 * The downscaled JPEG, or a message an operator can act on.
 *
 * A file the browser cannot decode is the only rejected kind of pick: a 48 MP
 * phone photo is reduced rather than refused.
 */
export async function downscalePhoto(file: File): Promise<DownscaledPhoto> {
  if (file.size === 0) {
    throw new Error("That file is empty. Choose another photo.");
  }
  if (file.size > PHOTO_SOURCE_MAX_BYTES) {
    throw new Error("That file is larger than 10 MB. Choose another photo.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(
      "That file could not be opened as an image. Try a JPEG or PNG.",
    );
  }

  try {
    for (const scale of PHOTO_SCALE_STEPS) {
      const fitted = fitWithinEdge(
        bitmap.width,
        bitmap.height,
        Math.round(PHOTO_MAX_EDGE * scale),
      );
      const canvas = drawOnWhite(bitmap, fitted.width, fitted.height);

      for (const quality of PHOTO_QUALITY_STEPS) {
        const blob = await canvasToJpeg(canvas, quality);
        if (blob && blob.size <= PHOTO_MAX_BYTES) {
          return { blob, width: fitted.width, height: fitted.height };
        }
      }
    }
  } finally {
    bitmap.close();
  }

  throw new Error(
    "That photo could not be reduced below 300 KB. Try a smaller image.",
  );
}
