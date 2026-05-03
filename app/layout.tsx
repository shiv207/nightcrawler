import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nightcrawler",
  description:
    "Incident reporting map for Bengaluru with live uploads and official datasets.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
