import type { Metadata } from "next";
import { Inconsolata } from "next/font/google";
import { LOCALE, t } from "@/lib/i18n";
import "./globals.css";
import "./campus.css";
import "./campus-workspace.css";
import "./campus-scene.css";
import { ThemeController } from "@/components/theme-controller";

const inconsolata = Inconsolata({
  subsets: ["latin"],
  variable: "--font-inconsolata",
});

export const metadata: Metadata = {
  title: t("ui.brand"),
  description: t("ui.homeIntro"),
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html className={inconsolata.variable} lang={LOCALE} data-theme="classroom-lab">
      <body><ThemeController />{children}</body>
    </html>
  );
}
