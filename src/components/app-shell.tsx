import Link from "next/link";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { signOut } from "@/app/(app)/actions";
import { isPlatformAdmin } from "@/lib/admin";
import { getActiveBusiness } from "@/lib/businesses";
import { PAGE_CONTENT_ID } from "@/lib/nav";
import { getSessionUser } from "@/lib/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { AppNav } from "./app-nav";
import { BusinessSwitcher } from "./business-switcher";
import { BusinessSwitcherSkeleton, LoadingAnnouncement } from "./skeletons";

/**
 * The application shell: Direction C rail, a compact top bar carrying the demo
 * business selector and the signed-in user, and a content column.
 *
 * The shell stays synchronous so the rail and top bar paint immediately; both
 * requests that need the network (session, then membership-filtered businesses)
 * sit in their own Suspense boundaries.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-surface text-ink">
      <AppNav />
      {/* The phone's More sheet makes this column inert while it is open. */}
      <div id={PAGE_CONTENT_ID} className="min-[600px]:pl-[76px]">
        <header className="app-chrome sticky top-0 z-30 flex min-h-[52px] items-center gap-3 border-b border-line bg-surface px-3 min-[600px]:min-h-[46px] min-[600px]:px-4">
          {/* The rail carries the wordmark from 600px up; below that the rail is
              gone, so it moves into the header and stays the home link. */}
          <Link
            href="/"
            aria-label="Stk home"
            className="inline-flex min-h-[44px] items-center text-[14px] font-bold tracking-tight text-ink min-[600px]:hidden"
          >
            Stk
          </Link>
          <Suspense
            fallback={
              <>
                <LoadingAnnouncement label="Loading business" />
                <BusinessSwitcherSkeleton />
              </>
            }
          >
            <BusinessSelectorSlot />
          </Suspense>
          <div className="ml-auto">
            <Suspense fallback={null}>
              <UserMenu />
            </Suspense>
          </div>
        </header>
        <main className="mobile-tab-space mx-auto w-full max-w-[1180px] px-3 py-5 min-[600px]:px-5">
          {children}
        </main>
      </div>
    </div>
  );
}

async function BusinessSelectorSlot() {
  const user = await getSessionUser();
  if (!user) return null;
  const { businesses, active } = await getActiveBusiness(user.id);
  return <BusinessSwitcher businesses={businesses} active={active} />;
}

async function UserMenu() {
  const user = await getSessionUser();
  if (!user) return null;

  // One indexed lookup inside this Suspense boundary, because a reviewer who also
  // owns a business never hits the gate's redirect and would otherwise have no way
  // into `/admin`. Desktop only: reviewing is a wide-screen job, and the phone header
  // has no room for another control between the switcher and Sign out.
  const admin = await isPlatformAdmin(user.id);

  return (
    <div className="flex items-center gap-2">
      {admin ? (
        // Deliberately the same box as Sign out: same height, border, padding,
        // text size and hover. A quieter style read as a disabled control next to
        // it, and anything with different metrics broke the header's baseline.
        <Link
          href="/admin"
          className="control hidden items-center rounded border border-line bg-surface px-3 text-[12px] font-medium hover:border-accent hover:text-accent min-[600px]:inline-flex"
        >
          Admin
        </Link>
      ) : null}
      {/* Scanning is a shelf job rather than a section, so the shortcut sits in
          the header with the account controls, ahead of the address rather than
          after it. Below 600px there is no room for a second word beside Sign
          out, so the phone keeps the 44px target and the word goes to a screen
          reader only. */}
      <ButtonLink
        href="/scan"
        variant="secondary"
        className="min-w-[44px] px-2 min-[600px]:px-3"
      >
        <ScanIcon />
        <span className="sr-only min-[600px]:not-sr-only">Scan</span>
      </ButtonLink>
      <span className="hidden max-w-[220px] truncate text-[11px] text-ink-muted min-[600px]:inline">
        {user.email}
      </span>
      <form action={signOut}>
        <Button type="submit">Sign out</Button>
      </form>
    </div>
  );
}

/** A viewfinder with a scan line, at the 15px the header's label is set to. */
function ScanIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" />
      <path d="M4 12h16" />
    </svg>
  );
}
