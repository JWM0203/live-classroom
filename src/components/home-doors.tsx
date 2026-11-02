"use client";

import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { TeacherArt } from "@/components/teacher-art";
import { UiIcon } from "@/components/ui-icon";
import { useClassroomConfig } from "@/hooks/use-classroom-config";
import { useRecordings } from "@/hooks/use-recordings";
import { useLocale } from "@/hooks/use-locale";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { formatUsd } from "@/lib/format-usd";
import { t } from "@/lib/i18n";
import { CampusLoading } from "@/components/campus-loading";
import { ClassroomSet } from "@/components/classroom-set";
import { ClassroomIdleScreen } from "@/components/classroom-idle-screen";

export function HomeDoors() {
  const locale = useLocale();
  const state = useClassroomConfig();
  const library = useRecordings(true);
  const [showStatus, changeShowStatus] = useStoredFlag("classroom-show-status-v1");
  const config = state.kind === "ready" ? state.config : null;
  const recordings = library.kind === "ready" ? library.recordings : [];
  const lessons = recordings.filter((item) => item.kind === "lesson").length;
  const dates = recordings.map((item) => item.savedAt ? Date.parse(item.savedAt) : NaN).filter(Number.isFinite);
  const latest = dates.length ? new Date(Math.max(...dates)).toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" }) : null;
  const serviceStatus = state.kind === "loading" ? t("ui.configLoading")
    : state.kind === "error" ? t("ui.configError")
    : !config?.keyConfigured ? t("ui.configMissing")
    : config.liveDisabled ? t("ui.configDisabled") : t("ui.configReady");
  const available = Boolean(config?.keyConfigured && !config.liveDisabled);

  return (
    <div className="campus-page scene-shell scene-home">
      <ClassroomSet focusScreen={false}><ClassroomIdleScreen /></ClassroomSet>
      {(state.kind === "loading" || library.kind === "loading") && <div className="campus-boot"><CampusLoading /></div>}
      <AppHeader mode={null} showStatus={showStatus} onShowStatusChange={changeShowStatus} />
      <main className="campus-home scene-home-panel" id="main-content">
        <section className="home-welcome">
          <div className="welcome-copy">
            <p className="campus-eyebrow"><span />{t("ui.tagline")}</p>
            <h1>{t("ui.brand")}</h1>
            <p className="welcome-intro">{t("ui.homeIntro")}</p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <div className="welcome-orbit" />
            <span className="art-note art-note-book"><UiIcon name="book" /></span>
            <TeacherArt />
            <span className="art-note art-note-check"><UiIcon name="check" /></span>
          </div>
        </section>
        <div className="task-grid">
          <section className="task-card task-replay">
            <div className="task-card-top"><span className="task-icon"><UiIcon name="library" /></span><span className="task-tag"><span className="status-dot" />{t("ui.replayBadge")}</span></div>
            <h2>{t("ui.replayTitle")}</h2>
            <p className="task-description">{t("ui.replayDescription")}</p>
            <div className="task-preview replay-preview" aria-hidden="true">
              <div className="preview-video"><UiIcon name="play" /><span /><span /></div>
              <div className="preview-lines"><strong>{t("ui.replayDiagram")}</strong><i /><i /><span className="preview-chapters"><b /><b /><b /><b /></span></div>
              <span className="preview-mini-icon"><UiIcon name="screen" /></span>
            </div>
            <div className="task-meta" aria-live="polite">
              <strong>{library.kind === "loading" ? t("ui.catalogLoading") : library.kind === "error" ? t("ui.catalogError") : recordings.length ? t("ui.lessonCounts", { lessons, clips: recordings.length - lessons }) : t("ui.catalogEmpty")}</strong>
              <span><UiIcon name="clock" />{latest ? `${t("ui.recentSaved")} · ${latest}` : t("ui.noSavedDate")}</span>
            </div>
            <Link className="campus-button task-cta" href="/replay">{t("ui.replayCta")}<UiIcon name="arrow" /></Link>
          </section>
          <section className="task-card task-create">
            <div className="task-card-top"><span className="task-icon"><UiIcon name="create" /></span><span className="task-tag">{t("ui.createBadge")}</span></div>
            <h2>{t("ui.createTitle")}</h2>
            <p className="task-description">{t("ui.createDescription")}</p>
            <div className="task-preview create-preview" aria-hidden="true">
              <span className="preview-spark"><UiIcon name="spark" /></span>
              <div className="preview-topic"><span>{t("ui.createDiagram")}</span><strong>{t("ui.diagramExample")}</strong><i /></div>
              <span className="preview-send"><UiIcon name="arrow" /></span>
            </div>
            <div className="task-meta" aria-live="polite">
              <strong>{available && config ? `${t("ui.costEstimate")} · ${formatUsd(config.pricing.lessonUsd)} / ${t("ui.costUnit")}` : serviceStatus}</strong>
              <span>{t("ui.createHint")}</span>
            </div>
            <Link className="campus-button task-cta" href="/live">{t("ui.createCta")}<UiIcon name="arrow" /></Link>
          </section>
        </div>
        <footer className="campus-home-footer"><UiIcon name="book" /><div><strong>{t("ui.homeFooter")}</strong><span>{t("ui.homeFooterDetail")}</span></div></footer>
      </main>
    </div>
  );
}
