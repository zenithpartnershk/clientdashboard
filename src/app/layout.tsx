import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/700.css";
import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "Outbound dashboard", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (<html lang="en"><body><main>{children}</main></body></html>);
}
