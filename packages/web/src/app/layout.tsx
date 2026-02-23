import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nav } from "../components/nav";

export const metadata: Metadata = {
  title: "Copilot Leader",
  description: "AI agent team management dashboard",
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, sans-serif",
          display: "flex",
          minHeight: "100vh",
          backgroundColor: "#f8f9fa",
        }}
      >
        <Nav />
        <main style={{ flex: 1, padding: "2rem", overflow: "auto" }}>
          {children}
        </main>
      </body>
    </html>
  );
}
