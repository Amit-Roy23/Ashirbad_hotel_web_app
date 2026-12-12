import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";
import { NoWheelNumber } from "@/components/no-wheel-number";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Ashirbad Hotel — Booking & Operations Management",
  description:
    "Simple, fast hotel management for Ashirbad Hotel: room dashboard, bookings, guest auto-fill, corporate billing with internal ledger, restaurant, payments, staff, expenses, reports. Light & dark mode.",
  keywords: [
    "hotel management",
    "booking",
    "billing",
    "restaurant",
    "staff",
    "ledger",
    "reports",
  ],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
          <NoWheelNumber />
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
