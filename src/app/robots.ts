import type { MetadataRoute } from "next";

/**
 * Nothing that carries a token is for a crawler.
 *
 * An invite token is a credential for one address: `/invite/<token>` and
 * `/join/<token>` put it in the path, and a link pasted somewhere public would
 * otherwise be indexed and could be opened by whoever finds it first. The auth routes
 * are listed for the same reason — a confirmation or recovery link carries its own
 * code. The three invite routes also set `robots: noindex` themselves, because a
 * crawler that ignores this file still reads the page's own metadata.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/invite/", "/join/", "/auth/", "/sign-in", "/register"],
      },
    ],
  };
}
