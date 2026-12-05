import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "M.O.N.E.Y. Milestones",
  description: "A clear, calm path to financial freedom.",
  applicationName: "M.O.N.E.Y. Milestones",
  appleWebApp: {
    capable: true,
    title: "MONEY",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#f6f7f1",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <Script id="theme-bootstrap" strategy="beforeInteractive">
          {`try {
            var mode = localStorage.getItem("money-milestones-theme") || "system";
            var dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
            document.documentElement.classList.toggle("dark", dark);
            document.documentElement.style.colorScheme = dark ? "dark" : "light";
            var themeColor = document.querySelector('meta[name="theme-color"]');
            if (themeColor) themeColor.content = dark ? "#020617" : "#f6f7f1";
          } catch (error) {}`}
        </Script>
      </head>
      <body>{children}</body>
    </html>
  );
}
