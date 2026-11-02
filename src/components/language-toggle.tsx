"use client";

import { chooseLocale, useLocale } from "@/hooks/use-locale";
import { t } from "@/lib/i18n";

// A two-state pill: the active language is highlighted, one click flips to the other.
export function LanguageToggle() {
  const locale = useLocale();
  const next = locale === "zh-CN" ? "en" : "zh-CN";
  return (
    <button
      aria-label={t("language.switchTo")}
      className="language-toggle"
      onClick={() => chooseLocale(next)}
      title={t("language.switchTo")}
      type="button"
    >
      <span className={locale === "zh-CN" ? "language-toggle-active" : undefined} lang="zh-CN">中文</span>
      <span aria-hidden="true" className="language-toggle-divider">/</span>
      <span className={locale === "en" ? "language-toggle-active" : undefined} lang="en">EN</span>
    </button>
  );
}
