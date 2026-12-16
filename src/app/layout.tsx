import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Explain Anything",
  description: "Turn a question into an interactive experiment.",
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
