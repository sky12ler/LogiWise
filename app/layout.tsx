import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LogiWise | Logistics Decision Support",
  description: "Ship smarter. Resolve faster. Grow stronger.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
