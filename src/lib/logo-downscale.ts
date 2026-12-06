import {
  LOGO_MAX_BYTES,
  LOGO_MAX_EDGE,
  LOGO_MAX_SOURCE_BYTES,
  LOGO_MIME_TYPES,
  LOGO_SCALE_STEPS,
  type LogoMimeType,
} from "./branding-limits";
import { fitWithinEdge } from "./photo-limits";

/**
 * The browser-side logo downscale (D8).
 *
 * A logo is picked once and printed small, so the file only has to be reduced to the
 * mark's own limits before it leaves the device: the same type it came in, fitted to
 * a 640 px longest edge, and re-encoded until it fits under the bucket's 300 KB. The
 * canvas keeps transparency, because a logo is usually drawn on a transparent ground
 * — the white matte the photo uploader needs would put a white box on the paper.
 *
 * This module touches `document` and is therefore only imported by the settings
 * screen.
 */

export type DownscaledLogo = {
  blob: Blob;
  mimeType: LogoMimeType;
  width: number;
  height: number;
};

function drawLogo(
  bitmap: ImageBitmap,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare a logo.");

  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

function encode(
  canvas: HTMLCanvasElement,
  mimeType: LogoMimeType,
): Promise<Blob | null> {
  // PNG ignores the quality argument; WebP uses it, and a high value keeps a mark
  // crisp at the size it is printed.
  return new Promise((resolve) =>
    canvas.toBlob(
      resolve,
      mimeType,
      mimeType === "image/webp" ? 0.92 : undefined,
    ),
  );
}

/**
 * The downscaled logo, or a message an operator can act on.
 *
 * A file the browser cannot decode is the only rejected kind of pick; a large logo is
 * reduced rather than refused. The type is checked first so HEIC and SVG get an
 * answer that names what is allowed.
 */
export async function downscaleLogo(file: File): Promise<DownscaledLogo> {
  if (file.size === 0) {
    throw new Error("That file is empty. Choose another image.");
  }
  if (file.size > LOGO_MAX_SOURCE_BYTES) {
    throw new Error("That file is larger than 2 MB. Choose another image.");
  }

  const mimeType = file.type as LogoMimeType;
  if (!LOGO_MIME_TYPES.includes(mimeType)) {
    throw new Error("Choose a PNG or WebP image for the logo.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(
      "That file could not be opened as an image. Try a PNG or WebP file.",
    );
  }

  try {
    for (const scale of LOGO_SCALE_STEPS) {
      const fitted = fitWithinEdge(
        bitmap.width,
        bitmap.height,
        Math.round(LOGO_MAX_EDGE * scale),
      );
      const blob = await encode(
        drawLogo(bitmap, fitted.width, fitted.height),
        mimeType,
      );
      if (blob && blob.size <= LOGO_MAX_BYTES) {
        return { blob, mimeType, width: fitted.width, height: fitted.height };
      }
    }
  } finally {
    bitmap.close();
  }

  throw new Error(
    "That logo could not be reduced below 300 KB. Try a smaller image.",
  );
}
