import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nav } from "../components/nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Powerplay",
  description: "AI agent team management dashboard",
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <html lang="en">
      <body className="m-0 font-[system-ui,-apple-system,sans-serif] flex min-h-screen bg-[#f8f9fa]">
        <Nav />
        <main className="flex-1 p-8 overflow-auto">{children}</main>
      </body>
    </html>
  );
}
