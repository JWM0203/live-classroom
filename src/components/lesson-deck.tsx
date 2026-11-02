"use client";

import { TeacherArt } from "@/components/teacher-art";
import { ClassroomIdleScreen } from "@/components/classroom-idle-screen";
import { t } from "@/lib/i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { hasBufferedClip, playToFirstFrame, remainingSegments } from "@/components/playback-media";
import type {
  ClientPlaybackSegment,
  PlaybackReport,
  SceneId,
} from "@/lib/classroom-types";

const SLOTS = [0, 1, 2] as const;
type Slot = (typeof SLOTS)[number];
type GeneratedClientSegment = Extract<ClientPlaybackSegment, { kind: "generated" }>;

type Assignment = Readonly<{
  segment: GeneratedClientSegment;
  ready: boolean;
  token: number;
  loadStartedAtMs: number;
  failed: boolean;
}>;

type Active = Readonly<{
  segment: ClientPlaybackSegment;
  slot: Slot | null;
}>;

type Activation =
  | Readonly<{ kind: "started" }>
  | Readonly<{ kind: "advanced"; finishedSceneId: SceneId }>;

type PendingActivation = Readonly<{
  segment: GeneratedClientSegment;
  activation: Activation;
}>;

export type LessonPlaybackIntent = Readonly<{
  epoch: number;
  running: boolean;
  status: "idle" | "priming" | "playing" | "buffering" | "ended";
  playing: ClientPlaybackSegment | null;
  ready: readonly ClientPlaybackSegment[];
  requiredRunway: number;
}>;

export type SignoffState =
  | Readonly<{ kind: "queued"; topic: string }>
  | Readonly<{
      kind: "picks";
      picks: readonly string[];
      countdown: number | null;
      busyTopic: string | null;
      onPick(topic: string): void;
      onCancel(): void;
    }>
  | null;

type LessonDeckProps = Readonly<{
  phase: "idle" | "preparing" | "priming" | "live" | "buffering" | "draining" | "complete";
  signoff: SignoffState;
  topic: string | null;
  warning: string | null;
  intent: LessonPlaybackIntent;
  onEvent(report: PlaybackReport): void;
  music: Readonly<{ enabled: boolean; toggle(): void }>;
  controlsTarget?: HTMLElement | null;
}>;

function TuningScreen() {
  return (
    <div className="surf-channel surf-bars">
      <TeacherArt />
      <div className="surf-osd">
        <strong>
          {t("ui.preparingVideo")}
          <span className="loading-dots"><i /><i /><i /></span>
        </strong>
        <small>{t("ui.preparingDetail")}</small>
      </div>
    </div>
  );
}

function SignoffCard({ signoff, topic }: Readonly<{ signoff: SignoffState; topic: string | null }>) {
  return (
    <div className="signoff-card">
      <TeacherArt variant="avatar" />
      <strong>{t("signoff.thanks")}</strong>
      {topic && <small>{topic}</small>}
      {signoff?.kind === "queued" && (
        <div className="signoff-next">
          <span className="signoff-label">{t("signoff.upNext")}</span>
          <em>{signoff.topic}</em>
          <small>{t("signoff.startingShortly")}</small>
        </div>
      )}
      {signoff?.kind === "picks" && (
        <div className="signoff-next">
          <span className="signoff-label">{t("signoff.watchNext")}</span>
          {signoff.countdown !== null && signoff.picks[0] && (
            <small className="signoff-countdown">
              {t("signoff.startingPrefix")}<b>{signoff.picks[0]}</b>
              {t("signoff.startingIn", { seconds: signoff.countdown })}
              <button onClick={signoff.onCancel} type="button">{t("signoff.cancel")}</button>
            </small>
          )}
          <div className="signoff-picks">
            {signoff.picks.map((pick) => (
              <button
                disabled={signoff.busyTopic !== null}
                key={pick}
                onClick={() => signoff.onPick(pick)}
                type="button"
              >
                {signoff.busyTopic === pick ? "…" : "▶"} {pick}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function LessonDeck({ phase, signoff, topic, warning, intent, music, onEvent, controlsTarget }: LessonDeckProps) {
  const videoRefs = useRef<[HTMLVideoElement | null, HTMLVideoElement | null, HTMLVideoElement | null]>([
    null,
    null,
    null,
  ]);
  const assignmentsRef = useRef<[Assignment | null, Assignment | null, Assignment | null]>([
    null,
    null,
    null,
  ]);
  const activeRef = useRef<Active | null>(null);
  const intentRef = useRef(intent);
  const tokenRef = useRef(0);
  const skipTimerRef = useRef<number | null>(null);
  const previousEpochRef = useRef(intent.epoch);
  const pendingActivationRef = useRef<PendingActivation | null>(null);
  const pendingGestureRef = useRef<Readonly<{ segment: GeneratedClientSegment; slot: Slot; activation: Activation }> | null>(null);
  const presentingRef = useRef<Readonly<{ slot: Slot; controller: AbortController }> | null>(null);
  const visibleSlotRef = useRef<Slot | null>(null);
  const completedRef = useRef(new Set<SceneId>());
  const activateSkippedRef = useRef<(
    segment: Extract<ClientPlaybackSegment, { kind: "skipped" }>,
    activation: Activation,
  ) => void>(() => {});
  const [visibleSlot, setVisibleSlot] = useState<Slot | null>(null);
  const [cuedSlot, setCuedSlot] = useState<Slot | null>(null);
  const [skipped, setSkipped] = useState<Extract<ClientPlaybackSegment, { kind: "skipped" }> | null>(null);
  const [gestureRequired, setGestureRequired] = useState(false);
  const [muted, setMuted] = useState(false);
  const [caption, setCaption] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [reconcileNonce, setReconcileNonce] = useState(0);
  const powered = phase !== "idle";
  const [poweringOn, setPoweringOn] = useState(false);
  const [previouslyPowered, setPreviouslyPowered] = useState(powered);
  const [justTuned, setJustTuned] = useState(false);
  const [firstFramePainted, setFirstFramePainted] = useState(false);
  const landedRef = useRef(false);

  if (powered !== previouslyPowered) {
    setPreviouslyPowered(powered);
    if (powered) setPoweringOn(true);
  }

  useEffect(() => {
    if (!poweringOn) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setPoweringOn(false), reducedMotion ? 0 : 1050);
    return () => window.clearTimeout(timer);
  }, [poweringOn]);

  useEffect(() => {
    if (!justTuned) return;
    const timer = window.setTimeout(() => setJustTuned(false), 3400);
    return () => window.clearTimeout(timer);
  }, [justTuned]);

  const reportActivation = useCallback((segment: ClientPlaybackSegment, activation: Activation) => {
    if (activation.kind === "started") {
      onEvent({ kind: "started", sceneId: segment.id, atMs: Date.now() });
      return;
    }
    onEvent({
      kind: "advanced",
      finishedSceneId: activation.finishedSceneId,
      startedSceneId: segment.id,
      atMs: Date.now(),
    });
  }, [onEvent]);

  const assignmentSlot = useCallback((sceneId: SceneId): Slot | null => {
    for (const slot of SLOTS) {
      if (assignmentsRef.current[slot]?.segment.id === sceneId) return slot;
    }
    return null;
  }, []);

  const load = useCallback((slot: Slot, segment: GeneratedClientSegment) => {
    const video = videoRefs.current[slot];
    const current = assignmentsRef.current[slot];
    if (!video || current?.segment.id === segment.id || activeRef.current?.slot === slot ||
        visibleSlotRef.current === slot || presentingRef.current?.slot === slot) return;
    tokenRef.current += 1;
    assignmentsRef.current[slot] = {
      segment,
      ready: false,
      token: tokenRef.current,
      loadStartedAtMs: Date.now(),
      failed: false,
    };
    video.pause();
    video.src = segment.videoUrl;
    video.preload = "auto";
    video.load();
    setReconcileNonce((value) => value + 1);
  }, []);

  const preloadRunway = useCallback(() => {
    const current = intentRef.current;
    const desired = remainingSegments([activeRef.current?.segment ?? current.playing, ...current.ready], completedRef.current)
      .filter((segment): segment is GeneratedClientSegment => segment?.kind === "generated")
      .slice(0, 3);
    const desiredIds = new Set(desired.map((segment) => segment.id));
    for (const segment of desired) {
      if (assignmentSlot(segment.id) !== null) continue;
      const available = (candidate: Slot) => candidate !== activeRef.current?.slot &&
        candidate !== visibleSlotRef.current && candidate !== presentingRef.current?.slot;
      const slot =
        SLOTS.find((candidate) => available(candidate) && assignmentsRef.current[candidate] === null) ??
        SLOTS.find((candidate) => {
          const assigned = assignmentsRef.current[candidate];
          return available(candidate) && assigned !== null && !desiredIds.has(assigned.segment.id);
        });
      if (slot !== undefined) load(slot, segment);
    }
  }, [assignmentSlot, load]);

  // Protect the outgoing DOM video until React has actually committed the new visible slot.
  // Reusing it immediately after setVisibleSlot would clear its src one paint too early.
  useLayoutEffect(() => { visibleSlotRef.current = visibleSlot; }, [visibleSlot]);
  useEffect(() => { preloadRunway(); }, [visibleSlot, preloadRunway]);

  const nextAfter = useCallback((activeId: SceneId): ClientPlaybackSegment | null => {
    return remainingSegments(intentRef.current.ready, completedRef.current)
      .find((segment) => segment.id !== activeId) ?? null;
  }, []);

  const activateGenerated = useCallback(async (
    segment: GeneratedClientSegment,
    activation: Activation,
  ) => {
    if (presentingRef.current || activeRef.current?.segment.id === segment.id || completedRef.current.has(segment.id)) return;
    let slot = assignmentSlot(segment.id);
    if (slot === null) {
      slot = SLOTS.find((candidate) => candidate !== activeRef.current?.slot && candidate !== visibleSlotRef.current) ?? null;
      if (slot !== null) load(slot, segment);
    }
    const assignment = slot === null ? null : assignmentsRef.current[slot];
    const video = slot === null ? null : videoRefs.current[slot];
    if (!assignment?.ready || assignment.segment.id !== segment.id || !video || slot === null) {
      pendingActivationRef.current = { segment, activation };
      if (assignment?.failed) setMediaError(t("ui.playbackLoadError"));
      return;
    }

    pendingGestureRef.current = { segment, slot, activation };
    pendingActivationRef.current = null;
    const controller = new AbortController();
    presentingRef.current = { slot, controller };
    setCuedSlot(slot);
    try {
      await playToFirstFrame(video, controller.signal);
      if (controller.signal.aborted || assignmentsRef.current[slot]?.token !== assignment.token) return;
      activeRef.current = { segment, slot };
      presentingRef.current = null;
      pendingGestureRef.current = null;
      // Commit the prepared frame with the audio start, even when 3D rendering or an occluded
      // browser window defers ordinary React updates. The outgoing slot is released after commit.
      flushSync(() => {
        setVisibleSlot(slot);
        setCuedSlot(null);
        setFirstFramePainted(true);
        if (!landedRef.current) {
          landedRef.current = true;
          setJustTuned(true);
        }
        setSkipped(null);
        setGestureRequired(false);
        setMediaError(null);
        setCaption(segment.captions[0]?.text ?? null);
      });
      reportActivation(segment, activation);
    } catch (error) {
      if (controller.signal.aborted || assignmentsRef.current[slot]?.token !== assignment.token) return;
      presentingRef.current = null;
      setCuedSlot(null);
      video.pause();
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        setGestureRequired(true);
      } else {
        setMediaError(t("ui.playbackLoadError"));
      }
    }
  }, [assignmentSlot, load, reportActivation]);

  const activateSkipped = useCallback((
    segment: Extract<ClientPlaybackSegment, { kind: "skipped" }>,
    activation: Activation,
  ) => {
    if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    activeRef.current = { segment, slot: null };
    setVisibleSlot(null);
    setSkipped(segment);
    setCaption(segment.captions[0]?.text ?? segment.summary);
    reportActivation(segment, activation);
    skipTimerRef.current = window.setTimeout(() => {
      const active = activeRef.current;
      if (!active || active.segment.id !== segment.id) return;
      activeRef.current = null;
      completedRef.current.add(segment.id);
      const next = nextAfter(segment.id);
      if (!next) {
        onEvent({ kind: "drained", finishedSceneId: segment.id, atMs: Date.now() });
        return;
      }
      const nextActivation: Activation = { kind: "advanced", finishedSceneId: segment.id };
      if (next.kind === "skipped") activateSkippedRef.current(next, nextActivation);
      else void activateGenerated(next, nextActivation);
    }, segment.durationSeconds * 1_000);
  }, [activateGenerated, nextAfter, onEvent, reportActivation]);

  useEffect(() => {
    activateSkippedRef.current = activateSkipped;
  }, [activateSkipped]);

  const reconcile = useCallback(() => {
    preloadRunway();
    const current = intentRef.current;
    if (activeRef.current || presentingRef.current || pendingActivationRef.current || pendingGestureRef.current) return;
    if (!current.running || current.status === "ended") return;
    const ready = remainingSegments(current.ready, completedRef.current);
    if (ready.length < current.requiredRunway) return;
    const openers = ready.slice(0, Math.min(2, Math.max(1, current.requiredRunway)));
    for (const segment of openers) {
      if (segment.kind !== "generated") continue;
      const slot = assignmentSlot(segment.id);
      const assigned = slot === null ? null : assignmentsRef.current[slot];
      if (assigned?.failed) setMediaError(t("ui.playbackLoadError"));
      if (!assigned?.ready) return;
    }
    const first = ready[0];
    if (!first) return;
    const activation: Activation = { kind: "started" };
    if (first.kind === "skipped") activateSkipped(first, activation);
    else void activateGenerated(first, activation);
  }, [activateGenerated, activateSkipped, assignmentSlot, preloadRunway]);

  useEffect(() => {
    intentRef.current = intent;
    if (previousEpochRef.current !== intent.epoch) {
      previousEpochRef.current = intent.epoch;
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
      presentingRef.current?.controller.abort();
      presentingRef.current = null;
      for (const slot of SLOTS) {
        const video = videoRefs.current[slot];
        if (video) {
          video.pause();
          video.removeAttribute("src");
          video.load();
        }
        assignmentsRef.current[slot] = null;
      }
      activeRef.current = null;
      pendingActivationRef.current = null;
      pendingGestureRef.current = null;
      completedRef.current.clear();
      visibleSlotRef.current = null;
      landedRef.current = false;
      setJustTuned(false);
      setFirstFramePainted(false);
      setVisibleSlot(null);
      setCuedSlot(null);
      setSkipped(null);
      setGestureRequired(false);
      setCaption(null);
      setMediaError(null);
      return;
    }
    reconcile();
  }, [intent, reconcile, reconcileNonce]);

  useEffect(() => () => {
    if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    presentingRef.current?.controller.abort();
    presentingRef.current = null;
  }, []);

  const markReady = useCallback((slot: Slot) => {
    const assignment = assignmentsRef.current[slot];
    const video = videoRefs.current[slot];
    if (!assignment || assignment.ready || assignment.failed || !video || !hasBufferedClip(video)) return;
    assignmentsRef.current[slot] = { ...assignment, ready: true };
    onEvent({
      kind: "media-ready",
      sceneId: assignment.segment.id,
      loadStartedAtMs: assignment.loadStartedAtMs,
      atMs: Date.now(),
    });
    const pending = pendingActivationRef.current;
    if (pending?.segment.id === assignment.segment.id) {
      void activateGenerated(pending.segment, pending.activation);
    }
    setReconcileNonce((value) => value + 1);
  }, [activateGenerated, onEvent]);

  const finish = useCallback((slot: Slot) => {
    const active = activeRef.current;
    if (!active || active.slot !== slot) return;
    activeRef.current = null;
    completedRef.current.add(active.segment.id);
    const next = nextAfter(active.segment.id);
    if (!next) {
      // The ended video keeps its final frame. Its slot stays protected until the incoming video
      // has presented a frame, including when the provider hasn't returned the next clip yet.
      onEvent({ kind: "drained", finishedSceneId: active.segment.id, atMs: Date.now() });
      return;
    }
    const activation: Activation = { kind: "advanced", finishedSceneId: active.segment.id };
    if (next.kind === "skipped") {
      activateSkipped(next, activation);
      return;
    }
    void activateGenerated(next, activation);
  }, [activateGenerated, activateSkipped, nextAfter, onEvent]);

  const updateCaption = useCallback((slot: Slot) => {
    const active = activeRef.current;
    const video = videoRefs.current[slot];
    if (!active || active.slot !== slot || !video) return;
    const cue = active.segment.captions.find(
      (candidate) => video.currentTime >= candidate.startSeconds && video.currentTime <= candidate.endSeconds,
    );
    setCaption(cue?.text ?? null);
  }, []);

  const retryMedia = () => {
    setMediaError(null);
    const active = activeRef.current;
    if (active?.segment.kind === "generated" && active.slot !== null && assignmentsRef.current[active.slot]?.failed) {
      // Retain the failed player's last frame while reloading the same saved URL in a spare slot.
      assignmentsRef.current[active.slot] = null;
      activeRef.current = null;
      void activateGenerated(active.segment, { kind: "started" });
      return;
    }
    const pending = pendingGestureRef.current;
    pendingGestureRef.current = null;
    for (const slot of SLOTS) {
      const assignment = assignmentsRef.current[slot];
      if (!assignment?.failed && slot !== pending?.slot) continue;
      // Reload only existing clip URLs. This never starts or retries a paid render.
      if (assignment && slot !== visibleSlotRef.current) {
        assignmentsRef.current[slot] = null;
        load(slot, assignment.segment);
      }
    }
    if (pending) void activateGenerated(pending.segment, pending.activation);
    setReconcileNonce((value) => value + 1);
  };

  const soundControls = <div className="sound-controls">
    <button aria-label={muted ? t("deck.unmuteSceneSound") : t("deck.muteSceneSound")} aria-pressed={!muted} className="sound-toggle" onClick={() => setMuted((current) => !current)} type="button">
      {muted ? t("deck.voiceOff") : t("deck.voiceOn")}
    </button>
    <button aria-label={music.enabled ? t("deck.turnMusicOff") : t("deck.turnMusicOn")} aria-pressed={music.enabled} className="sound-toggle" onClick={music.toggle} type="button">
      {music.enabled ? t("deck.musicOn") : t("deck.musicOff")}
    </button>
  </div>;

  const recoveryControls = <>
    {(warning || mediaError) && (
      <div className={controlsTarget ? "playback-recovery" : "stage-warning"} role="alert">
        <strong>{mediaError ? t("deck.playbackIssue") : t("deck.setupNeeded")}</strong>
        <span>{mediaError ?? warning}</span>
        {mediaError && <button type="button" onClick={retryMedia}>{t("ui.retryPlayback")}</button>}
      </div>
    )}
    {gestureRequired && (
      <button
        className={controlsTarget ? "playback-resume" : "resume-button"}
        onClick={() => {
          const pending = pendingGestureRef.current;
          if (pending) void activateGenerated(pending.segment, pending.activation);
        }}
        type="button"
      >
        {t("deck.continueLesson")}
      </button>
    )}
  </>;

  return (
    <div className={`lesson-stage lesson-stage-${phase} ${powered ? "" : "lesson-stage-off"}`}>
      {SLOTS.map((slot) => (
        <video
          aria-label={t("deck.videoSlotLabel", { slot: slot + 1 })}
          className={`lesson-video ${visibleSlot === slot ? "lesson-video-visible" : ""} ${cuedSlot === slot ? "lesson-video-cued" : ""}`}
          key={slot}
          muted={muted}
          onCanPlay={() => markReady(slot)}
          onCanPlayThrough={() => markReady(slot)}
          onEnded={() => finish(slot)}
          onError={() => {
            const assignment = assignmentsRef.current[slot];
            if (!assignment) return;
            assignmentsRef.current[slot] = { ...assignment, failed: true, ready: false };
            if (activeRef.current?.slot === slot || pendingActivationRef.current?.segment.id === assignment.segment.id) {
              setMediaError(t("ui.playbackLoadError"));
            }
            setReconcileNonce((value) => value + 1);
          }}
          onLoadedData={() => markReady(slot)}
          onProgress={() => markReady(slot)}
          onTimeUpdate={() => updateCaption(slot)}
          playsInline
          preload="auto"
          ref={(element) => { videoRefs.current[slot] = element; }}
        />
      ))}

      {powered && (phase === "complete" || (!skipped && (visibleSlot === null || !firstFramePainted))) && (
        <div
          className="classroom-placeholder classroom-placeholder-hold"
          aria-hidden={phase !== "complete"}
        >
          {phase === "complete" ? (
            <SignoffCard signoff={signoff} topic={topic} />
          ) : (
            <TuningScreen />
          )}
        </div>
      )}

      {justTuned && (
        <div className="channel-ident" aria-hidden="true">
          <span>{t("ui.playback")}</span>
          <strong>{t("ui.brand")}</strong>
        </div>
      )}

      {!powered && <ClassroomIdleScreen />}

      {poweringOn && <div className="tv-power-on" aria-hidden="true" />}

      {skipped && phase !== "complete" && (
        <div className="lesson-card-fallback">
          <span>{t("deck.recapLabel", { scene: skipped.number })}</span>
          <strong>{skipped.summary}</strong>
          <small>{t("deck.recapNote")}</small>
        </div>
      )}

      {caption && phase !== "complete" && <div className="lesson-caption">{caption}</div>}

      {controlsTarget ? createPortal(<>{recoveryControls}{soundControls}</>, controlsTarget) : <>{recoveryControls}{soundControls}</>}
    </div>
  );
}
