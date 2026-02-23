"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Dashboard", icon: "///" },
  { href: "/team", label: "Team", icon: "[T]" },
  { href: "/agents", label: "Agents", icon: "[A]" },
  { href: "/tasks", label: "Tasks", icon: "[=]" },
  { href: "/approvals", label: "Approvals", icon: "[v]" },
];

const sidebarStyle: React.CSSProperties = {
  width: 240,
  backgroundColor: "#1e293b",
  color: "#e2e8f0",
  padding: "1.5rem 0",
  display: "flex",
  flexDirection: "column",
  minHeight: "100vh",
  flexShrink: 0,
};

const titleStyle: React.CSSProperties = {
  padding: "0 1.5rem",
  marginBottom: "2rem",
};

const h1Style: React.CSSProperties = {
  fontSize: "1.25rem",
  fontWeight: 700,
  color: "#f8fafc",
  margin: 0,
};

const subtitleStyle: React.CSSProperties = {
  fontSize: "0.75rem",
  color: "#94a3b8",
  margin: "0.25rem 0 0",
};

function linkStyle(isActive: boolean): React.CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.75rem 1.5rem",
    color: isActive ? "#f8fafc" : "#94a3b8",
    backgroundColor: isActive ? "#334155" : "transparent",
    borderLeft: isActive ? "3px solid #3b82f6" : "3px solid transparent",
    textDecoration: "none",
    fontSize: "0.875rem",
    fontWeight: isActive ? 600 : 400,
    transition: "all 0.15s",
  };
}

export function Nav(): React.JSX.Element {
  const pathname = usePathname();

  return (
    <nav style={sidebarStyle}>
      <div style={titleStyle}>
        <h1 style={h1Style}>Copilot Leader</h1>
        <p style={subtitleStyle}>Agent Team Dashboard</p>
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {links.map(({ href, label, icon }) => {
          const isActive =
            href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link href={href} style={linkStyle(isActive)}>
                <span
                  style={{
                    fontSize: "0.8rem",
                    fontFamily: "monospace",
                    fontWeight: 700,
                  }}
                >
                  {icon}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
