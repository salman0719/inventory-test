import { getActiveBusiness } from "@/lib/businesses";
import { findOrderPhotoPath, signPhotoPaths } from "@/lib/order-photos";
import { getSessionUser } from "@/lib/session";

/**
 * One order photo, streamed to the browser.
 *
 * The gallery used to link straight at a signed storage URL, and that URL dies five
 * minutes after the panel signed it: an order left open past that answered a click
 * with storage's `InvalidJWT`. The link names the photo row instead, and this route
 * signs the object when it is asked for, so the address in the tab is as valid as
 * the session and the membership are.
 *
 * It streams the object rather than redirecting to a fresh signed URL for the same
 * reason: a redirect would hand the browser another five-minute address, and
 * reloading that tab would fail exactly the way this fixes. The photo never goes
 * through an image optimiser, because the bytes that were stored are the evidence.
 */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function missing(): Response {
  return new Response("Not found", { status: 404 });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) return missing();

  const { active } = await getActiveBusiness(user.id);
  if (!active) return missing();

  // Checked before the query: the column is a uuid, so a stored id that is not one
  // would be a cast error rather than a miss.
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return missing();

  // Scoped to the business the session is looking at, so a photo from another
  // business reads as missing rather than as someone else's image.
  const storagePath = await findOrderPhotoPath(user.id, active.id, id);
  if (!storagePath) return missing();

  let signedUrl: string;
  try {
    const signed = await signPhotoPaths([storagePath]);
    const url = signed.get(storagePath);
    if (!url) {
      return new Response("That photo is unavailable right now.", {
        status: 503,
      });
    }
    signedUrl = url;
  } catch {
    return new Response("That photo is unavailable right now.", {
      status: 503,
    });
  }

  let upstream: globalThis.Response;
  try {
    upstream = await fetch(signedUrl);
  } catch {
    return new Response("That photo could not be loaded.", { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel().catch(() => undefined);
    return new Response("That photo could not be loaded.", { status: 502 });
  }

  const headers = new Headers({
    "content-type":
      upstream.headers.get("content-type") ?? "application/octet-stream",
    // A photo is only served to a signed-in member of the business, so no shared
    // cache may keep it; the browser re-asks and gets a fresh signature each time.
    "cache-control": "private, no-store",
  });
  const length = upstream.headers.get("content-length");
  if (length) headers.set("content-length", length);

  return new Response(upstream.body, { status: 200, headers });
}
