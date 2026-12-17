import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./theme-palette.css";
import "./globals.css";

// Self-hosted at build time, so every machine shows the same font (it was falling back to Segoe UI on Windows).
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "LogiWise | Logistics Decision Support",
  description: "Ship smarter. Resolve faster. Grow stronger.",
};

// Runs before the first paint: use the saved choice, otherwise follow the system setting.
const themeScript = `(function(){try{var t=localStorage.getItem("logiwise-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="light" className={inter.variable} suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
    <body>{children}</body>
  </html>;
}
