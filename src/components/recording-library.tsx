"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRecordings } from "@/hooks/use-recordings";
import { getLocale, t } from "@/lib/i18n";
import { UiIcon } from "@/components/ui-icon";
import type { RecordingKind, RecordingSummary } from "@/lib/classroom-contract";

type RecordingLibraryProps = Readonly<{
  canStart: boolean;
  onPlay: (recording: RecordingSummary) => void;
}>;

type LanguageFilter = "all" | "zh-CN" | "en";
type SortOrder = "newest" | "oldest";

// Full lessons first: that is what a teacher projects. Test clips and half-saved runs stay visible,
// but below, so nobody starts a lesson expecting twelve scenes and gets one.
const SECTIONS: readonly { kind: RecordingKind; titleKey: "library.sectionLessons" | "library.sectionClips" | "library.sectionPartial" }[] = [
  { kind: "lesson", titleKey: "library.sectionLessons" },
  { kind: "clip", titleKey: "library.sectionClips" },
  { kind: "partial", titleKey: "library.sectionPartial" },
];

const NO_RECORDINGS: readonly RecordingSummary[] = [];

function dateLabel(savedAt: string | null): string | null {
  if (!savedAt) return null;
  const date = new Date(savedAt);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(getLocale(), { year: "numeric", month: "short", day: "numeric" });
}

function savedAtMs(recording: RecordingSummary): number {
  if (!recording.savedAt) return 0;
  const parsed = new Date(recording.savedAt).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function RecordingCard({
  canStart,
  onPlay,
  recording,
}: Readonly<{ canStart: boolean; onPlay: (recording: RecordingSummary) => void; recording: RecordingSummary }>) {
  const when = dateLabel(recording.savedAt);
  const historicalDemo = savedAtMs(recording) > 0 && savedAtMs(recording) < Date.parse("2026-09-06T00:00:00Z");
  const languageTag = recording.language === "zh-CN" ? t("library.tagZh") : t("library.tagEn");
  const sourceTag =
    recording.source === "live"
      ? t("library.tagLive")
      : recording.source === "clip-test"
        ? t("library.tagClipTest")
        : null;
  return (
    <li className="library-card">
      {/* No poster file exists, so the browser paints the frame itself: metadata-only load, seeking
          to 2.5 s through the media fragment. The tinted box behind it is what shows if it cannot. */}
      <div className="library-thumb" aria-hidden="true">
        <UiIcon name="play" className="library-thumb-fallback" />
        <video
          className="library-thumb-video"
          disablePictureInPicture
          muted
          playsInline
          preload="metadata"
          src={`${recording.thumbnailUrl}#t=2.5`}
          tabIndex={-1}
        />
      </div>
      <div className="library-card-text">
        {historicalDemo && <span className="library-legacy">{t("ui.legacy")}</span>}
        <strong className="library-card-title">{recording.title}</strong>
        <small className="library-card-topic">{recording.topic}</small>
        <div className="library-tags">
          <span className="library-tag" lang={recording.language}>{languageTag}</span>
          {sourceTag && <span className="library-tag">{sourceTag}</span>}
          <span className="library-tag">
            {t("ui.availableDuration", {
              scenes: recording.availableClips,
              seconds: recording.availableClips * recording.clipSeconds,
            })}
          </span>
          {when && <span className="library-tag library-tag-quiet">{when}</span>}
          {recording.kind === "partial" && (
            <span className="library-tag library-tag-warn">
              {recording.preparedBy === null
                ? t("library.partialNoPlan", { scenes: recording.availableClips })
                : t("library.partialMeta", { available: recording.availableClips, total: recording.sceneCount })}
            </span>
          )}
        </div>
      </div>
      <button
        aria-label={t("ui.playNamed", { title: recording.title })}
        className="replay-play"
        disabled={!canStart}
        onClick={() => onPlay(recording)}
        type="button"
      >
        <UiIcon name="play" /> {t("ui.play")}
      </button>
    </li>
  );
}

/**
 * The replay entrance is a library, not a picker: every saved recording is listed, grouped by what it
 * actually is (a full lesson, a single test clip, a run that lost scenes), searchable and sortable.
 */
export function RecordingLibrary({ canStart, onPlay }: RecordingLibraryProps) {
  const state = useRecordings(true);
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState<LanguageFilter>("all");
  const [order, setOrder] = useState<SortOrder>("newest");

  const all = state.kind === "ready" ? state.recordings : NO_RECORDINGS;
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matched = all.filter((recording) => {
      if (language !== "all" && recording.language !== language) return false;
      if (needle.length === 0) return true;
      return (
        recording.title.toLowerCase().includes(needle) ||
        recording.topic.toLowerCase().includes(needle)
      );
    });
    return [...matched].sort((left, right) =>
      order === "newest" ? savedAtMs(right) - savedAtMs(left) : savedAtMs(left) - savedAtMs(right),
    );
  }, [all, language, order, query]);

  const chip = (active: boolean, label: string, onClick: () => void) => (
    <button
      aria-pressed={active}
      className={`library-chip${active ? " library-chip-active" : ""}`}
      key={label}
      onClick={onClick}
      type="button"
    >
      {label}
    </button>
  );

  return (
    <div className="replay-lobby library">
      <div className="library-intro-note"><UiIcon name="check" /><span>{t("ui.libraryFree")}</span></div>
      <p className="library-legacy-note"><UiIcon name="info" />{t("ui.recordedIdentityNotice")}</p>

      {state.kind === "ready" && all.length > 0 && (
        <div className="library-toolbar">
          <label className="sr-only" htmlFor="library-search">{t("library.searchLabel")}</label>
          <input
            className="library-search"
            id="library-search"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("ui.search")}
            type="search"
            value={query}
          />
          <div className="library-chips" role="group" aria-label={t("library.filterLanguage")}>
            {chip(language === "all", t("library.filterAll"), () => setLanguage("all"))}
            {chip(language === "zh-CN", t("library.filterZh"), () => setLanguage("zh-CN"))}
            {chip(language === "en", t("library.filterEn"), () => setLanguage("en"))}
          </div>
          <div className="library-chips" role="group" aria-label={t("library.sortLabel")}>
            {chip(order === "newest", t("library.sortNewest"), () => setOrder("newest"))}
            {chip(order === "oldest", t("library.sortOldest"), () => setOrder("oldest"))}
          </div>
        </div>
      )}

      {state.kind === "loading" && <div className="library-loading" role="status"><div /><div /><div /><p>{t("library.loading")}</p></div>}
      {state.kind === "error" && <div className="library-empty-state" role="status"><UiIcon name="info" /><h2>{t("ui.libraryError")}</h2><button className="campus-button campus-button-secondary" type="button" onClick={() => window.location.reload()}>{t("ui.retry")}</button></div>}
      {state.kind === "ready" && all.length === 0 && (
        <div className="library-empty-state"><UiIcon name="folder" /><h2>{t("ui.libraryEmpty")}</h2><p>{t("ui.libraryEmptyBody")}</p><Link className="campus-button" href="/live">{t("ui.createCta")}<UiIcon name="arrow" /></Link></div>
      )}
      {state.kind === "ready" && all.length > 0 && visible.length === 0 && (
        <div className="library-empty-state" role="status"><UiIcon name="search" /><h2>{t("ui.noResults")}</h2><p>{t("ui.noResultsBody")}</p><button className="campus-button campus-button-secondary" type="button" onClick={() => { setQuery(""); setLanguage("all"); }}>{t("ui.clearFilters")}</button></div>
      )}

      {state.kind === "ready" && visible.length > 0 && (
        <div className="library-sections">
          {SECTIONS.map(({ kind, titleKey }) => {
            const items = visible.filter((recording) => recording.kind === kind);
            if (items.length === 0) return null;
            return (
              <section className="library-section" key={kind}>
                <h2 className="library-section-title">{t(titleKey)}<span>{items.length}</span></h2>
                <ul className="library-list">
                  {items.map((recording) => (
                    <RecordingCard
                      canStart={canStart}
                      key={recording.id}
                      onPlay={onPlay}
                      recording={recording}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
