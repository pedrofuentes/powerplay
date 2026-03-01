"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const navLinks = [
  { href: "/", label: "Dashboard", icon: "///" },
  { href: "/team", label: "Team", icon: "[T]" },
  { href: "/agents", label: "Agents", icon: "[A]" },
  { href: "/tasks", label: "Tasks", icon: "[=]" },
  { href: "/approvals", label: "Approvals", icon: "[v]" },
];

export function isNavLinkActive(href: string, pathname: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function Nav(): React.JSX.Element {
  const pathname = usePathname();

  return (
    <nav className="w-60 bg-slate-800 text-slate-200 py-6 flex flex-col min-h-screen shrink-0">
      <div className="px-6 mb-8">
        <h1 className="text-xl font-bold text-slate-50 m-0">Powerplay</h1>
        <p className="text-xs text-slate-400 mt-1 mb-0">Agent Team Dashboard</p>
      </div>
      <ul className="list-none p-0 m-0">
        {navLinks.map(({ href, label, icon }) => {
          const isActive = isNavLinkActive(href, pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-label={label}
                className={`flex items-center gap-3 py-3 px-6 no-underline text-sm transition-all duration-150 border-l-[3px] ${
                  isActive
                    ? "text-slate-50 bg-slate-700 border-l-blue-500 font-semibold"
                    : "text-slate-400 bg-transparent border-l-transparent font-normal"
                }`}
              >
                <span className="text-[0.8rem] font-mono font-bold">{icon}</span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
