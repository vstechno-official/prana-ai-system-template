import type { Metadata } from "next";
import { IBM_Plex_Mono, Noto_Serif_Devanagari } from "next/font/google";
import "./globals.css";

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

const notoDevanagari = Noto_Serif_Devanagari({
  subsets: ["devanagari", "latin"],
  weight: ["400", "600"],
  variable: "--font-devanagari",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Prana AI — Clinic Intake Template",
  description:
    "Open-source clinic intake and follow-up template. Lab PDF in the browser, one question at a time, a short brief for the doctor. After the visit, answers stay inside the notes that doctor locked.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${ibmPlexMono.variable} ${notoDevanagari.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link rel="stylesheet" href="https://fonts.cdnfonts.com/css/sledge" />
        <link rel="stylesheet" href="https://fonts.cdnfonts.com/css/jura" />
        <link rel="stylesheet" href="https://fonts.cdnfonts.com/css/rossalina" />
      </head>
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
