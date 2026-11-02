"use client";

import { TeacherArt } from "@/components/teacher-art";
import { t } from "@/lib/i18n";
import { useLocale } from "@/hooks/use-locale";

export function CampusLoading({ compact = false }: Readonly<{ compact?: boolean }>) {
  useLocale();
  return <div className={`campus-loading ${compact ? "campus-loading-compact" : ""}`} role="status">
    <div className="loading-mascot"><TeacherArt /><span /></div>
    <strong>{t("ui.loadingTitle")}</strong><p>{t("ui.loadingSubtitle")}</p>
    <div className="loading-track" aria-hidden="true"><span /></div>
  </div>;
}
