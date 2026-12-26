import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { RequestProgressToast } from "@/components/RequestProgressToast";
import { SiteToaster } from "@/components/ui/toast";
import { CurrencyProvider } from "@/lib/currencyContext";
import { ThemeProvider } from "@/lib/themeContext";

const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "Clearbook — Universal Accounting & Analytics for Commerce",
  description: "Real-time double-entry accounting engine, multi-currency telemetry, and order cashflow tracker",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning className={`${geistMono.variable} fy-root antialiased bg-background text-foreground min-h-screen`}>
        <ThemeProvider>
          <CurrencyProvider>
            {children}
            <RequestProgressToast />
            <SiteToaster />
          </CurrencyProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
