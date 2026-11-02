"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LessonDeck, type SignoffState } from "@/components/lesson-deck";
import { ClassroomSet } from "@/components/classroom-set";
import { CLASSROOM_CONFIG } from "@/lib/classroom-config";
import { t } from "@/lib/i18n";
import { AppHeader } from "@/components/app-header";
import { CreateLessonPanel } from "@/components/create-lesson-panel";
import { TeacherArt } from "@/components/teacher-art";
import { UiIcon } from "@/components/ui-icon";
import { RecordingLibrary } from "@/components/recording-library";
import { StatusPanel } from "@/components/status-panel";
import { useClassroom } from "@/hooks/use-classroom";
import { useClassroomConfig } from "@/hooks/use-classroom-config";
import { useContinuousSoundtrack } from "@/hooks/use-continuous-soundtrack";
import { useLocale } from "@/hooks/use-locale";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { formatUsd } from "@/lib/format-usd";
import type { SessionMode } from "@/lib/classroom-contract";

const AUTO_ADVANCE_SECONDS = 10;
const STATUS_PANEL_STORAGE_KEY = "classroom-show-status-v1";
// Per tab, not per lesson: the teacher confirms the cost once and the next lessons start on one click.
const LIVE_CONFIRMED_STORAGE_KEY = "classroom-live-confirmed-v1";

type ClassroomProps = Readonly<{ mode: SessionMode }>;

type PlaylistLesson = ReturnType<typeof useClassroom>["playlist"][number];

function lineupStatus(lesson: PlaylistLesson): string {
  switch (lesson.kind) {
    case "waiting": return t("lineup.waiting");
    case "preparing": return t("lineup.writing");
    case "generating": return t("lineup.filming", { ready: lesson.readyScenes, target: lesson.targetScenes });
    case "ready": return t("lineup.ready");
    case "playing": return t("lineup.playing");
    case "complete": return t("lineup.complete");
    case "failed": return t("lineup.failed");
  }
}

function readLiveConfirmed(): boolean {
  try {
    return window.sessionStorage.getItem(LIVE_CONFIRMED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function Classroom({ mode }: ClassroomProps) {
  // Subscribing here re-renders the whole tree (and every `t()` call in it) when the language flips.
  useLocale();
  const classroom = useClassroom(mode);
  const { snapshot } = classroom;
  const [showStatus, changeShowStatus] = useStoredFlag(STATUS_PANEL_STORAGE_KEY);
  const configState = useClassroomConfig();
  const config = configState.kind === "ready" ? configState.config : null;
  const pricing = config?.pricing ?? null;
  const replayMode = mode === "replay";
  const liveDisabled = !replayMode && (config === null || config.liveDisabled || !config.keyConfigured);
  const [topic, setTopic] = useState("");
  const [customTopic, setCustomTopic] = useState("");
  const [queueingTopic, setQueueingTopic] = useState<string | null>(null);
  const [autoAdvanceCancelled, setAutoAdvanceCancelled] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [confirmPending, setConfirmPending] = useState(false);
  const [focusScreen, setFocusScreen] = useState(true);
  const [controlsTarget, setControlsTarget] = useState<HTMLDivElement | null>(null);
  const phase = snapshot?.phase ?? "idle";
  const experienceActive = snapshot !== null && snapshot.production.kind !== "idle";
  const music = useContinuousSoundtrack(
    Boolean(snapshot?.hasPlaybackBegun && phase !== "complete"),
  );
  const topicLocked = snapshot !== null && snapshot.production.kind !== "idle";
  const queuedTopics = useMemo(
    () => new Set(classroom.playlist.slice(1).map((lesson) => lesson.topic.toLowerCase())),
    [classroom.playlist],
  );
  const current = classroom.playlist.find((lesson) => lesson.kind === "playing")
    ?? classroom.playlist.find((lesson) => lesson.kind !== "complete" && lesson.kind !== "failed")
    ?? classroom.playlist[classroom.playlist.length - 1]
    ?? null;
  const upcoming = classroom.playlist.filter(
    (lesson) => lesson !== current && lesson.kind !== "complete" && lesson.kind !== "failed",
  );
  const aired = classroom.playlist.filter((lesson) => lesson.kind === "complete" && lesson !== current);
  // A recording can be a single five-second clip, so the plan decides the length of the bar — the
  // twelve-scene default only stands while no lesson has been planned yet.
  const targetScenes = snapshot?.lesson?.targetSceneCount ?? 12;
  const playedScenes = snapshot?.scenes.filter((scene) => scene.kind === "played").length ?? 0;
  const clipSeconds = CLASSROOM_CONFIG.clipDurationSeconds;
  const playingScene = snapshot?.scenes.find((scene) => scene.kind === "playing") ?? null;
  const playingKey = playingScene && snapshot ? `${snapshot.id}:${playingScene.number}` : null;

  // The server only reports whole scenes; assume each clip runs its nominal length and tick between updates.
  const [sceneElapsed, setSceneElapsed] = useState<{ key: string | null; seconds: number }>({ key: null, seconds: 0 });
  useEffect(() => {
    if (!playingKey) return;
    const startedAt = Date.now();
    const timer = window.setInterval(
      () => setSceneElapsed({ key: playingKey, seconds: (Date.now() - startedAt) / 1000 }),
      250,
    );
    return () => window.clearInterval(timer);
  }, [playingKey]);
  const elapsedInScene = playingKey && sceneElapsed.key === playingKey
    ? Math.min(clipSeconds, sceneElapsed.seconds)
    : 0;
  const totalSeconds = targetScenes * clipSeconds;
  const playedSeconds = Math.min(totalSeconds, playedScenes * clipSeconds + elapsedInScene);
  const secondsLeft = Math.max(0, Math.ceil(totalSeconds - playedSeconds));
  const progress = totalSeconds > 0 ? playedSeconds / totalSeconds : 0;
  const firstPick = classroom.suggestedTopics[0] ?? null;

  const queueLesson = useCallback(async (nextTopic: string) => {
    music.arm();
    setQueueingTopic(nextTopic);
    await classroom.actions.queueLesson(nextTopic);
    setQueueingTopic(null);
  }, [classroom.actions, music]);

  const [lastPhase, setLastPhase] = useState(phase);
  if (phase !== lastPhase) {
    setLastPhase(phase);
    if (phase !== "complete") setAutoAdvanceCancelled(false);
  }

  const autoAdvanceEligible =
    CLASSROOM_CONFIG.autoContinueAfterSignoff &&
    phase === "complete" &&
    classroom.queuedLessonCount === 0 &&
    firstPick !== null &&
    classroom.actions.canQueue &&
    !autoAdvanceCancelled &&
    queueingTopic === null;

  useEffect(() => {
    if (!autoAdvanceEligible || !firstPick) {
      const reset = window.setTimeout(() => setCountdown(null), 0);
      return () => window.clearTimeout(reset);
    }
    const startedAt = Date.now();
    let fired = false;
    const tick = () => {
      const left = AUTO_ADVANCE_SECONDS - Math.floor((Date.now() - startedAt) / 1000);
      setCountdown(Math.max(0, left));
      if (left <= 0 && !fired) {
        fired = true;
        void queueLesson(firstPick);
      }
    };
    const kickoff = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 250);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
    };
  }, [autoAdvanceEligible, firstPick, queueLesson]);

  const costLine = pricing
    ? t("live.costLine", {
        clips: pricing.lessonClips,
        clipSeconds: pricing.clipSeconds,
        lessonUsd: formatUsd(pricing.lessonUsd),
        rate: formatUsd(pricing.rateUsdPerSecond),
      })
    : t("live.costUnknown");

  const beginLesson = (nextTopic: string) => {
    setFocusScreen(true);
    music.arm();
    void classroom.actions.start({ topic: nextTopic, durationSeconds: 60 });
  };

  const startLesson = () => {
    if (!classroom.actions.canStart || liveDisabled || topic.trim().length < 8) return;
    // Every generated lesson is real money, so the first one in this tab is confirmed in the page.
    if (!readLiveConfirmed()) {
      setConfirmPending(true);
      return;
    }
    beginLesson(topic);
  };

  const confirmAndStart = () => {
    if (!classroom.actions.canStart || liveDisabled || topic.trim().length < 8) return;
    try {
      window.sessionStorage.setItem(LIVE_CONFIRMED_STORAGE_KEY, "1");
    } catch {
      // Storage may be blocked: the teacher is then asked again for the next lesson in this tab.
    }
    setConfirmPending(false);
    beginLesson(topic);
  };

  const playRecording = (recording: { id: string; topic: string }) => {
    if (!classroom.actions.canStart) return;
    setFocusScreen(true);
    music.arm();
    // The topic only labels the session; the recording id decides what plays. Short titles (a test
    // clip's one word) are padded because the server rejects a topic under eight characters.
    const trimmed = recording.topic.trim();
    const label = trimmed.length >= 8 ? trimmed : `${trimmed} (replay)`;
    void classroom.actions.start({ topic: label, durationSeconds: 60, recordingId: recording.id });
  };

  const addCustomTopic = () => {
    const trimmed = customTopic.trim();
    if (trimmed.length < 8 || !classroom.actions.canQueue || queueingTopic !== null) return;
    setCustomTopic("");
    void queueLesson(trimmed);
  };

  // In replay the suggested topics would only replay the same recording, so the sign-off card
  // stays a plain "thanks" and the teacher returns to the lobby with 新课程.
  const signoff: SignoffState = phase !== "complete" || replayMode
    ? null
    : upcoming[0]
      ? { kind: "queued", topic: upcoming[0].topic }
      : classroom.suggestedTopics.length > 0
        ? {
            kind: "picks",
            picks: classroom.suggestedTopics,
            countdown: autoAdvanceEligible ? countdown : null,
            busyTopic: queueingTopic,
            onPick: (pick: string) => {
              setAutoAdvanceCancelled(true);
              void queueLesson(pick);
            },
            onCancel: () => setAutoAdvanceCancelled(true),
          }
        : null;

  // The room, session hook and video deck remain mounted from entry through return to the lobby.
  // Starting a lesson changes the camera and overlay only, preserving the original 3D flow.
  return (
    <div className={`classroom-experience campus-playing scene-shell ${experienceActive ? "classroom-experience-active scene-active" : "classroom-experience-lobby scene-lobby"}`}>
      <ClassroomSet active={experienceActive} focusScreen={focusScreen}>
        <LessonDeck intent={classroom.playback} music={music} controlsTarget={controlsTarget} onEvent={classroom.actions.reportPlayback} phase={phase} signoff={signoff} topic={snapshot?.topic ?? null} warning={snapshot?.warning ?? null} />
      </ClassroomSet>
      <AppHeader mode={mode} showStatus={showStatus} onShowStatusChange={changeShowStatus} />
      <main id="main-content" className="scene-interface">
      {!experienceActive && <section className="scene-lobby-panel" aria-label={t(replayMode ? "ui.navLibrary" : "ui.navCreate")}>
        <div className="scene-panel-kicker"><span className="status-dot" />{t("ui.inClassroom")}</div>
        {replayMode ? <>
          <header className="workspace-heading library-heading"><div><p className="campus-eyebrow">{t("ui.libraryEyebrow")}</p><h1>{t("ui.navLibrary")}</h1><p>{t("ui.libraryIntro")}</p></div></header>
          <RecordingLibrary canStart={classroom.actions.canStart} onPlay={playRecording} />
        </> : <CreateLessonPanel configState={configState} topic={topic} locked={topicLocked} canStart={classroom.actions.canStart} confirmPending={confirmPending} onTopicChange={setTopic} onStart={startLesson} onConfirm={confirmAndStart} onCancel={() => setConfirmPending(false)} />}
      </section>}
      {experienceActive && <div className="playback-topline">
        <span className="playback-mode"><span className="status-dot" />{t(replayMode ? "ui.replayMode" : "ui.liveMode")}</span>
        <span>{phase === "complete" ? t("ui.lessonComplete") : t("ui.sceneProgress", { current: playingScene?.number ?? Math.min(playedScenes + 1, targetScenes), total: targetScenes })}</span>
        <div className="playback-view-actions">
          <button type="button" className="text-button" aria-pressed={focusScreen} onClick={() => setFocusScreen((value) => !value)}><UiIcon name="screen" />{t(focusScreen ? "ui.viewRoom" : "ui.focusScreen")}</button>
          <button type="button" className="text-button" disabled={!classroom.actions.canClear} onClick={() => void classroom.actions.clear()}><UiIcon name="back" />{t(replayMode ? "ui.backToLibrary" : "ui.backToCreate")}</button>
        </div>
      </div>}

      {classroom.connectionError && <div className="experience-notices"><div className="notice notice-error" role="alert">{classroom.connectionError}</div></div>}


      {experienceActive && (
        <aside className="chat-overlay guide">
          <header className="guide-header">
            <TeacherArt variant="avatar" />
            <div>
              <strong>{t("ui.playback")}</strong>
            </div>
            <div className="guide-actions">
              <button disabled={!classroom.actions.canClear} onClick={() => void classroom.actions.clear()} type="button">
                <UiIcon name="back" />{t(replayMode ? "ui.backToLibrary" : "ui.backToCreate")}
              </button>
            </div>
          </header>

          <div className="guide-body">
            <section className="guide-now">
              <div className="guide-now-head">
                <strong>{snapshot?.lesson?.title ?? current?.topic ?? snapshot?.topic ?? t("guide.tuningIn")}</strong>
                <span className="guide-label">
                  <i className="presence-dot" /> {t(phase === "complete" ? "ui.lessonComplete" : playingScene ? "ui.nowPlaying" : "ui.preparingVideo")}
                </span>
              </div>
              {snapshot?.lesson?.title && <small>{current?.topic ?? snapshot?.topic}</small>}
              <div className="guide-progress" aria-label={t("guide.percentPlayed", { percent: Math.round(progress * 100) })}>
                <span style={{ width: `${progress * 100}%` }} />
              </div>
              <div className="guide-meta">
                <span>{replayMode && ["waiting", "preparing", "generating"].includes(current?.kind ?? "preparing") ? t("ui.preparingVideo") : lineupStatus(current ?? { kind: "preparing" } as PlaylistLesson)}</span>
                <span>
                  {t("guide.timeLeft", {
                    time: `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`,
                  })}
                </span>
              </div>
            </section>

            {!replayMode && <section className="guide-section">
              <h2 className="guide-title">{t("guide.upNext")}</h2>
              {upcoming.length === 0 ? (
                <p className="guide-empty">
                  {t("ui.nothingQueued")}
                </p>
              ) : (
                <ol className="guide-queue">
                  {upcoming.map((lesson, index) => (
                    <li key={lesson.sessionId}>
                      <span>{index + 1}</span>
                      <div>
                        <p>{lesson.topic}</p>
                        <small>{lineupStatus(lesson)}</small>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>}


            {aired.length > 0 && (
              <section className="guide-section guide-aired">
                <h2 className="guide-title">{t("guide.previouslyAired")}</h2>
                <ul>
                  {aired.map((lesson) => <li key={lesson.sessionId}>{lesson.topic}</li>)}
                </ul>
              </section>
            )}
          </div>

          {/* The library lists whatever the server successfully archived. */}
          {!replayMode && phase === "complete" && (
            <Link className="guide-library-link" href="/replay">{t("guide.toLibrary")}</Link>
          )}

          {!replayMode && <div className="guide-add">
            <h2 className="guide-title">{t("guide.addToQueue")}</h2>
            <div className="guide-add-row">
            <label className="sr-only" htmlFor="custom-topic">{t("guide.addTopicLabel")}</label>
            <input
              disabled={!classroom.actions.canQueue || queueingTopic !== null}
              id="custom-topic"
              maxLength={500}
              onChange={(event) => setCustomTopic(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") addCustomTopic();
              }}
              placeholder={classroom.actions.canQueue ? t("guide.topicPlaceholder") : t("guide.queueFull")}
              value={customTopic}
            />
            <button
              className="composer-circle send-circle"
              disabled={!classroom.actions.canQueue || customTopic.trim().length < 8 || queueingTopic !== null}
              onClick={addCustomTopic}
              type="button"
            >
              +
            </button>
            </div>
            {classroom.suggestedTopics.length > 0 && (
              <div className="guide-picks">
                {classroom.suggestedTopics.map((pick) => {
                  const queued = queuedTopics.has(pick.toLowerCase());
                  return (
                    <button
                      disabled={!classroom.actions.canQueue || queued || queueingTopic !== null}
                      key={pick}
                      onClick={() => void queueLesson(pick)}
                      type="button"
                    >
                      <span>{queued ? "✓" : queueingTopic === pick ? "…" : "+"}</span>
                      {pick}
                    </button>
                  );
                })}
              </div>
            )}
          </div>}
          {replayMode && <p className="guide-empty replay-guide-hint">{t("ui.replayGuide")}</p>}
          <div className="playback-sound-controls" ref={setControlsTarget} />
          <details className="playback-status" open={showStatus} onToggle={(event) => { if (event.currentTarget.open !== showStatus) changeShowStatus(event.currentTarget.open); }}><summary>{t("ui.statusDetails")}</summary><StatusPanel snapshot={snapshot} /></details>
          {!replayMode && <p className="live-cost">{costLine}</p>}
        </aside>
      )}
    </main>
    </div>
  );
}
