import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Totality Content Intelligence",
  description: "Content operations for Ber Mitchell, Totality Real Estate and Totality Capital Advisory",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#0E1A24] text-slate-100 font-sans">{children}</body>
    </html>
  );
}
