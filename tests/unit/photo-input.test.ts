import { describe, expect, it } from "vitest";
import {
  photoPathMatchesMime,
  photoRecordSchema,
  photoRemoveSchema,
  photoUploadRequestSchema,
} from "@/lib/photo-input";
import {
  fitWithinEdge,
  MAX_DELIVERY_PHOTOS,
  MAX_LINE_PHOTOS,
  orderPhotoFileId,
  ORDER_PHOTO_BUCKET,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE,
  photoStoragePath,
} from "@/lib/photo-limits";

/**
 * The photo upload's contract (S4, R4/R11) is shared by a browser that downscales
 * and a server that does not trust it, so the sizing maths, the path shape and the
 * request checks are tested where both sides can read them.
 */

const business = "6b1c0f2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e";
const order = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const photo = "9f8e7d6c-5b4a-4321-8fed-cba987654321";

describe("the photo limits", () => {
  it("fits a photo inside 1600 px without stretching it", () => {
    expect(fitWithinEdge(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithinEdge(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithinEdge(3000, 3000)).toEqual({ width: 1600, height: 1600 });
  });

  it("never upscales a small photo", () => {
    expect(fitWithinEdge(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithinEdge(PHOTO_MAX_EDGE, PHOTO_MAX_EDGE)).toEqual({
      width: 1600,
      height: 1600,
    });
  });

  it("keeps a hairline image at one pixel rather than zero", () => {
    expect(fitWithinEdge(1, 4000)).toEqual({ width: 1, height: 1600 });
    expect(fitWithinEdge(0, 0)).toEqual({ width: 1, height: 1 });
    expect(fitWithinEdge(Number.NaN, 10)).toEqual({ width: 1, height: 1 });
  });

  it("names the object the table's path check expects", () => {
    expect(photoStoragePath(business, order, photo, "image/jpeg")).toBe(
      `${business}/purchase-orders/${order}/${photo}.jpg`,
    );
    expect(photoStoragePath(business, order, photo, "image/webp")).toBe(
      `${business}/purchase-orders/${order}/${photo}.webp`,
    );

    expect(
      orderPhotoFileId(
        `${business}/purchase-orders/${order}/${photo}.jpg`,
        business,
        order,
      ),
    ).toBe(photo);
  });

  it("refuses a path built for another business or order", () => {
    const path = `${business}/purchase-orders/${order}/${photo}.jpg`;

    expect(
      orderPhotoFileId(path, "00000000-0000-4000-8000-000000000000", order),
    ).toBeNull();
    expect(
      orderPhotoFileId(path, business, "00000000-0000-4000-8000-000000000000"),
    ).toBeNull();
    // A traversal, a foreign extension and a loose file name are all refused.
    expect(
      orderPhotoFileId(
        `${business}/purchase-orders/${order}/../../${photo}.jpg`,
        business,
        order,
      ),
    ).toBeNull();
    expect(
      orderPhotoFileId(
        `${business}/purchase-orders/${order}/${photo}.gif`,
        business,
        order,
      ),
    ).toBeNull();
    expect(
      orderPhotoFileId(
        `${business}/purchase-orders/${order}/photo.jpg`,
        business,
        order,
      ),
    ).toBeNull();
  });

  it("keeps the stored extension and the MIME type in step", () => {
    const jpg = `${business}/purchase-orders/${order}/${photo}.jpg`;
    expect(photoPathMatchesMime(jpg, "image/jpeg")).toBe(true);
    expect(photoPathMatchesMime(jpg, "image/png")).toBe(false);
  });

  it("caps a line at two photos and a delivery at three", () => {
    expect(MAX_LINE_PHOTOS).toBe(2);
    expect(MAX_DELIVERY_PHOTOS).toBe(3);
    expect(PHOTO_MAX_BYTES).toBe(307_200);
    expect(ORDER_PHOTO_BUCKET).toBe("attachments");
  });
});

describe("the photo request schemas", () => {
  const upload = {
    orderId: order,
    mimeType: "image/jpeg" as const,
    sizeBytes: 240_000,
    width: 1600,
    height: 1200,
  };

  it("takes a downscaled photo", () => {
    expect(photoUploadRequestSchema.safeParse(upload).success).toBe(true);
    // Form fields arrive as strings; the numbers are coerced, not trusted blindly.
    expect(
      photoUploadRequestSchema.safeParse({
        ...upload,
        sizeBytes: "240000",
        width: "1600",
      }).success,
    ).toBe(true);
    expect(
      photoRecordSchema.safeParse({
        ...upload,
        storagePath: `${business}/purchase-orders/${order}/${photo}.jpg`,
      }).success,
    ).toBe(true);
  });

  it("refuses an empty, oversized or wrongly typed photo", () => {
    expect(
      photoUploadRequestSchema.safeParse({ ...upload, sizeBytes: 0 }).success,
    ).toBe(false);
    expect(
      photoUploadRequestSchema.safeParse({ ...upload, sizeBytes: 307_201 })
        .success,
    ).toBe(false);
    expect(
      photoUploadRequestSchema.safeParse({
        ...upload,
        mimeType: "image/svg+xml",
      }).success,
    ).toBe(false);
    expect(
      photoUploadRequestSchema.safeParse({ ...upload, width: 1601 }).success,
    ).toBe(false);
    expect(
      photoUploadRequestSchema.safeParse({ ...upload, height: 0 }).success,
    ).toBe(false);
    expect(
      photoUploadRequestSchema.safeParse({ ...upload, orderId: "nope" })
        .success,
    ).toBe(false);
  });

  it("takes ids for a removal and nothing else", () => {
    expect(
      photoRemoveSchema.safeParse({ orderId: order, photoId: photo }).success,
    ).toBe(true);
    expect(
      photoRemoveSchema.safeParse({ orderId: order, photoId: "photo.jpg" })
        .success,
    ).toBe(false);
    expect(photoRemoveSchema.safeParse({ orderId: order }).success).toBe(false);
  });
});
