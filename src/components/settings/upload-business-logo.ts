"use client";

import {
  confirmLogoUpload,
  requestLogoUpload,
} from "@/app/(app)/settings/actions";
import type { LogoUploadResult } from "@/lib/branding-input";
import { downscaleLogo } from "@/lib/logo-downscale";

/**
 * One logo, from the picker to the business's document settings (R6, D8).
 *
 * Downscale in the browser, PUT to a short-lived signed upload URL, then confirm so
 * the row points only at an object that exists. The business and the path come from
 * the server's own session, never from this call.
 */
export async function uploadBusinessLogo(
  file: File,
): Promise<LogoUploadResult> {
  try {
    const prepared = await downscaleLogo(file);

    const target = await requestLogoUpload({
      mimeType: prepared.mimeType,
      sizeBytes: prepared.blob.size,
      width: prepared.width,
      height: prepared.height,
    });
    if (!target.ok) return target;

    const response = await fetch(target.uploadUrl, {
      method: "PUT",
      headers: { "content-type": prepared.mimeType },
      body: prepared.blob,
    });
    if (!response.ok) {
      return {
        ok: false,
        error: "The upload did not finish. Check the connection and try again.",
      };
    }

    return await confirmLogoUpload({
      storagePath: target.storagePath,
      mimeType: prepared.mimeType,
      sizeBytes: prepared.blob.size,
      width: prepared.width,
      height: prepared.height,
    });
  } catch (failure) {
    return {
      ok: false,
      error:
        failure instanceof Error
          ? failure.message
          : "That logo could not be added.",
    };
  }
}
