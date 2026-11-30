import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create an account — Stk" };

export default function RegisterPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-panel px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-3 flex items-baseline gap-2">
          <span className="text-[17px] font-bold tracking-tight">Stk</span>
          <span className="text-[11px] uppercase tracking-[0.07em] text-ink-muted">
            Inventory
          </span>
        </div>
        <div className="rounded border border-line bg-surface p-5">
          <div className="flex flex-col gap-4">
            <PageHeader
              size="sm"
              title="Create an account"
              description="One account per business owner. We review every registration before the business opens."
            />
            <RegisterForm />
          </div>
        </div>
        <p className="mt-3 text-[11px] text-ink-faint">
          Already have an account?{" "}
          <Link href="/sign-in" className="underline hover:text-accent">
            Sign in
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
