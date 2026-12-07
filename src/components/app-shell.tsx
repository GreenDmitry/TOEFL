"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { NAV_ITEMS } from "./nav-items";
import { OnlineBanner } from "./online-banner";

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

function LogoMark({ className = "size-8" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`${className} grid shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-accent to-sec-listening text-[13px] font-bold tracking-tight text-white shadow-sm`}
    >
      5.5
    </span>
  );
}

/**
 * Responsive shell: left sidebar on desktop (lg+), bottom tab bar on mobile.
 * Test screens add their own right-hand side panel (timer/navigation) via <SplitLayout>.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh lg:flex lg:flex-col lg:border-r lg:border-border lg:bg-surface lg:px-4 lg:py-6">
        <Link href="/" className="mb-8 flex items-center gap-3 px-2">
          <LogoMark />
          <span>
            <span className="block text-[15px] font-semibold leading-tight tracking-tight">TOEFL Prep</span>
            <span className="block text-xs text-muted">iBT · 2026 format</span>
          </span>
        </Link>
        <nav className="flex flex-col gap-1" aria-label="Main">
          {NAV_ITEMS.map((item) => {
            const active = isActive(path, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                  active ? "bg-accent-soft font-semibold text-accent" : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                {active && <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-accent" />}
                <Icon name={item.icon} className="size-[18px]" />
                <span className="flex-1">{item.label}</span>
                {item.phase && <PhaseBadge phase={item.phase} />}
              </Link>
            );
          })}
        </nav>
        <p className="mt-auto px-3 text-[11px] leading-relaxed text-muted">Target 5.5 · C1 · personal edition</p>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="pt-safe sticky top-0 z-20 border-b border-border bg-bg/85 backdrop-blur-md lg:hidden">
          <div className="flex h-14 items-center gap-2.5 px-4">
            <LogoMark className="size-7" />
            <span className="text-[15px] font-semibold tracking-tight">TOEFL Prep</span>
          </div>
        </header>
        <OnlineBanner />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-32 pt-6 sm:px-6 lg:px-10 lg:pb-14 lg:pt-10">{children}</main>
      </div>

      <nav aria-label="Main" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/90 backdrop-blur-md lg:hidden">
        <ul className="grid grid-cols-5">
          {NAV_ITEMS.filter((i) => i.mobile).map((item) => {
            const active = isActive(path, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] ${active ? "font-semibold text-accent" : "text-muted"}`}
                >
                  {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-accent" />}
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
  return <span className="rounded-full bg-surface-2 px-1.5 py-px text-[10px] font-semibold text-muted">P{phase}</span>;
}

/** Two-column layout for test screens: content + side panel (timer/navigation) on desktop. */
export function SplitLayout({ children, side }: { children: ReactNode; side: ReactNode }) {
  if (!side) return <div className="min-w-0">{children}</div>;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_264px]">
      <div className="min-w-0">{children}</div>
      <aside className="order-first lg:sticky lg:top-10 lg:order-last lg:self-start">{side}</aside>
    </div>
  );
}
