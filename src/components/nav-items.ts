export interface NavItem {
  href: string;
  label: string;
  icon: string; // key into ICONS
  /** Phase in which the screen becomes functional (shown as a badge until then). */
  phase?: number;
  mobile?: boolean; // shown in the bottom tab bar (the rest is under "More")
  short?: string; // label in the bottom tab bar
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: "home", mobile: true, short: "Home" },
  { href: "/practice", label: "Practice", icon: "practice", mobile: true },
  { href: "/vocab", label: "Vocabulary", icon: "book", mobile: true, short: "Words" },
  { href: "/history", label: "History", icon: "history", mobile: true },
  { href: "/weak-spots", label: "Weak spots", icon: "target" },
  { href: "/exams", label: "Exams", icon: "exam", phase: 5 },
  { href: "/settings", label: "Settings", icon: "settings" },
];
