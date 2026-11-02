"use client";

import { useEffect, useRef, useState } from "react";
import { chooseLocale, useLocale } from "@/hooks/use-locale";
import { t, type Locale } from "@/lib/i18n";
import type { SessionMode } from "@/lib/classroom-contract";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { ORIGINAL_THEME_KEY } from "@/components/theme-controller";
import { UiIcon } from "@/components/ui-icon";
import Link from "next/link";

type SettingsPanelProps = Readonly<{
  /** Which entrance this page is, or null on the home screen. Read-only: the page decides, not this. */
  mode: SessionMode | null;
  showStatus: boolean;
  onShowStatusChange: (value: boolean) => void;
}>;

// The classroom's own settings menu: a dark list panel anchored to the ⚙ button in the corner tools.
// There is no run-mode switch any more — replay and generation are two separate pages, so the panel
// only reports which one the teacher is on and keeps the display preferences.
export function SettingsPanel({ mode, showStatus, onShowStatusChange }: SettingsPanelProps) {
  const locale = useLocale();
  const [originalTheme, changeOriginalTheme] = useStoredFlag(ORIGINAL_THEME_KEY);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        rootRef.current?.querySelector("button")?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const languageOption = (value: Locale, label: string) => (
    <button
      aria-pressed={locale === value}
      className={`settings-choice${locale === value ? " settings-choice-active" : ""}`}
      key={value}
      lang={value}
      onClick={() => chooseLocale(value)}
      type="button"
    >
      {label}
    </button>
  );

  const pageLabel = mode === "replay"
    ? t("ui.navLibrary")
    : mode === "live"
      ? t("ui.navCreate")
      : t("ui.navHome");

  return (
    <div className="settings-root" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-label={open ? t("settings.close") : t("settings.open")}
        className={`settings-button${open ? " settings-button-open" : ""}`}
        onClick={() => setOpen((value) => !value)}
        title={open ? t("settings.close") : t("settings.open")}
        type="button"
      >
        <UiIcon name="settings" />
        <span className="settings-button-label">{t("settings.open")}</span>
      </button>

      {open && (
        <section aria-label={t("settings.title")} className="settings-panel" role="dialog">
          <div className="settings-panel-head"><strong>{t("settings.title")}</strong><button type="button" aria-label={t("settings.close")} onClick={() => { setOpen(false); rootRef.current?.querySelector("button")?.focus(); }}>×</button></div>
          <div className="settings-row">
            <span className="settings-label">{t("ui.theme")}</span>
            <span className="settings-value settings-choices">
              <button className={`settings-choice${!originalTheme ? " settings-choice-active" : ""}`} aria-pressed={!originalTheme} onClick={() => changeOriginalTheme(false)} type="button">{t("ui.themeCampus")}</button>
              <button className={`settings-choice${originalTheme ? " settings-choice-active" : ""}`} aria-pressed={originalTheme} onClick={() => changeOriginalTheme(true)} type="button">{t("ui.themeOriginal")}</button>
            </span>
          </div>
          <div className="settings-row">
            <span className="settings-label">{t("settings.language")}</span>
            <span className="settings-value settings-choices">
              {languageOption("zh-CN", "中文")}
              {languageOption("en", "English")}
            </span>
          </div>

          <div className="settings-row">
            <span className="settings-label">{t("settings.page")}</span>
            <span className="settings-value">{pageLabel}</span>
          </div>

          <div className="settings-row">
            <span className="settings-label">{t("settings.status")}</span>
            <button
              aria-pressed={showStatus}
              className={`settings-switch${showStatus ? " settings-switch-on" : ""}`}
              onClick={() => onShowStatusChange(!showStatus)}
              type="button"
            >
              <span className="settings-switch-knob" aria-hidden="true" />
              <span className="settings-switch-text">{showStatus ? t("settings.on") : t("settings.off")}</span>
            </button>
          </div>

          <div className="settings-row settings-row-stacked settings-row-muted">
            <Link href="/welcome" className="text-button">{t("ui.welcomePage")} →</Link>
            <small className="settings-hint">{t("ui.settingsNote")}</small>
          </div>
        </section>
      )}
    </div>
  );
}
