"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { NAV_ITEMS } from "./nav-items";
import { OnlineBanner } from "./online-banner";

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

/**
 * Responsive shell: left sidebar on desktop (lg+), bottom tab bar on mobile.
 * Test screens add their own right-hand side panel (timer/navigation) via <SplitLayout>.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="hidden lg:flex lg:flex-col lg:gap-1 lg:border-r lg:border-border lg:bg-surface lg:px-3 lg:py-5 sticky top-0 h-dvh">
        <div className="px-3 pb-5">
          <div className="text-[15px] font-semibold tracking-tight">TOEFL Prep</div>
          <div className="text-xs text-muted">iBT · 2026 format</div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Main">
          {NAV_ITEMS.map((item) => {
            const active = isActive(path, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? "bg-accent-soft text-fg font-medium" : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Icon name={item.icon} className="size-[18px]" />
                <span className="flex-1">{item.label}</span>
                {item.phase && <PhaseBadge phase={item.phase} />}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="pt-safe sticky top-0 z-20 border-b border-border bg-bg/90 backdrop-blur lg:hidden">
          <div className="flex h-12 items-center px-4 text-[15px] font-semibold tracking-tight">TOEFL Prep</div>
        </header>
        <OnlineBanner />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>

      <nav
        aria-label="Main"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {NAV_ITEMS.filter((i) => i.mobile).map((item) => {
            const active = isActive(path, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${active ? "text-accent" : "text-muted"}`}
                >
                  <Icon name={item.icon} className="size-[22px]" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

export function PhaseBadge({ phase }: { phase: number }) {
  return (
    <span className="rounded-full border border-border px-1.5 py-px text-[10px] font-medium text-muted">P{phase}</span>
  );
}

/** Two-column layout for test screens: content + side panel (timer/navigation) on desktop. */
export function SplitLayout({ children, side }: { children: ReactNode; side: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="min-w-0">{children}</div>
      <aside className="order-first lg:order-last lg:sticky lg:top-8 lg:self-start">{side}</aside>
    </div>
  );
}
