import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WaterScience Helpdesk",
  description: "Demo agent workspace for WaterScience Customer Care (Bengaluru)",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-ws-bg font-sans antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
