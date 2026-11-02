"use client";

import Link from "next/link";
import { LanguageToggle } from "@/components/language-toggle";
import { SettingsPanel } from "@/components/settings-panel";
import { TeacherArt } from "@/components/teacher-art";
import { t } from "@/lib/i18n";
import type { SessionMode } from "@/lib/classroom-contract";

export function AppHeader({ mode, showStatus, onShowStatusChange }: Readonly<{ mode: SessionMode | null; showStatus: boolean; onShowStatusChange: (value: boolean) => void }>) {
  return (
    <header className="campus-header">
      <a className="skip-link" href="#main-content">{t("ui.skip")}</a>
      <div className="campus-header-inner">
        <Link className="campus-brand" href="/"><span className="brand-mark"><TeacherArt variant="avatar" /></span><strong>{t("ui.brand")}</strong></Link>
        <nav className="campus-nav" aria-label={t("ui.navLabel")}>
          <Link href="/" aria-current={mode === null ? "page" : undefined}>{t("ui.navHome")}</Link>
          <Link href="/replay" aria-current={mode === "replay" ? "page" : undefined}>{t("ui.navLibrary")}</Link>
          <Link href="/live" aria-current={mode === "live" ? "page" : undefined}>{t("ui.navCreate")}</Link>
        </nav>
        <div className="campus-header-tools"><LanguageToggle /><SettingsPanel mode={mode} showStatus={showStatus} onShowStatusChange={onShowStatusChange} /></div>
      </div>
    </header>
  );
}
