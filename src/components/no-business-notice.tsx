import { Notice } from "@/components/ui/notice";

/**
 * Shown by screens that need an active business when the database has none. The
 * shell no longer gates the whole page on that query, so each data screen states
 * the problem where its content would be.
 */
export function NoBusinessNotice() {
  return (
    <Notice title="No business data">
      Start local Supabase (
      <code className="font-mono">npx supabase start</code>) and seed the two
      demo businesses with{" "}
      <code className="font-mono">npm run db:seed:auth</code> then{" "}
      <code className="font-mono">npm run db:seed</code>.
    </Notice>
  );
}
