export interface NavItem {
  href: string;
  label: string;
  icon: string; // key into ICONS
  /** Phase in which the screen becomes functional (shown as a badge until then). */
  phase?: number;
  mobile?: boolean; // shown in the bottom tab bar
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: "home", mobile: true },
  { href: "/practice", label: "Practice", icon: "practice", phase: 2, mobile: true },
  { href: "/exams", label: "Exams", icon: "exam", phase: 5, mobile: true },
  { href: "/history", label: "History", icon: "history", phase: 2, mobile: true },
  { href: "/weak-spots", label: "Weak spots", icon: "target", phase: 2 },
  { href: "/vocab", label: "Vocabulary", icon: "book", phase: 5 },
  { href: "/settings", label: "Settings", icon: "settings", mobile: true },
];
