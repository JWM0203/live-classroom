"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { TeacherArt } from "@/components/teacher-art";
import { UiIcon } from "@/components/ui-icon";
import { t } from "@/lib/i18n";
import { formatUsd } from "@/lib/format-usd";
import type { ClassroomConfigState } from "@/hooks/use-classroom-config";

type Props = Readonly<{
  configState: ClassroomConfigState;
  topic: string;
  locked: boolean;
  canStart: boolean;
  confirmPending: boolean;
  onTopicChange: (topic: string) => void;
  onStart: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}>;

export function CreateLessonPanel({ configState, topic, locked, canStart, confirmPending, onTopicChange, onStart, onConfirm, onCancel }: Props) {
  const config = configState.kind === "ready" ? configState.config : null;
  const pricing = config?.pricing;
  const confirmRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (confirmPending) confirmRef.current?.focus();
  }, [confirmPending]);
  const serviceReady = Boolean(config?.keyConfigured && !config.liveDisabled);
  const serviceMessage = configState.kind === "loading" ? t("ui.configLoading")
    : configState.kind === "error" ? t("ui.configError")
    : config?.liveDisabled ? t("ui.configDisabled")
    : !config?.keyConfigured ? t("ui.configMissing") : null;

  return (
    <section className="campus-create">
      <header className="workspace-heading">
        <p className="campus-eyebrow">{t("ui.createEyebrow")}</p>
        <h1>{t("ui.createTitle")}</h1>
        <p>{t("ui.createIntro")}</p>
      </header>
      <ol className="create-steps" aria-label={t("ui.createTitle")}>
        {[t("ui.stepTopic"), t("ui.stepCost"), t("ui.stepPlay")].map((label, index) => (
          <li className={index === (confirmPending ? 1 : 0) ? "step-current" : ""} aria-current={index === (confirmPending ? 1 : 0) ? "step" : undefined} key={label}><span>{index + 1}</span>{label}</li>
        ))}
      </ol>
      <div className="create-layout">
        <form className="create-form campus-panel" onSubmit={(event) => { event.preventDefault(); onStart(); }}>
          <div className="form-heading"><span className="task-icon"><UiIcon name="create" /></span><div><h2><label htmlFor="lesson-topic">{t("ui.topicLabel")}</label></h2><p id="topic-help">{t("ui.topicHint")}</p></div></div>
          <textarea ref={inputRef} id="lesson-topic" aria-describedby="topic-help" disabled={locked || confirmPending} maxLength={500} minLength={8} rows={6} onChange={(event) => onTopicChange(event.target.value)} placeholder={t("ui.topicPlaceholder")} value={topic} />
          <div className="topic-count" aria-hidden="true">{topic.length} / 500</div>
          <div className="topic-examples"><span>{t("ui.topicExamples")}</span><div>
            {(["Dns", "Network", "Model"] as const).map((key) => <button type="button" disabled={locked || confirmPending} key={key} onClick={() => { onTopicChange(t(`ui.example${key}Value`)); inputRef.current?.focus(); }}>{t(`ui.example${key}`)}</button>)}
          </div></div>
          {serviceMessage && <div className="campus-notice" role="status"><UiIcon name="info" /><div>{serviceMessage}{configState.kind === "error" && <button className="text-button" onClick={() => window.location.reload()} type="button">{t("ui.retry")}</button>}{configState.kind === "ready" && !serviceReady && <Link href="/replay">{t("ui.replayCta")} →</Link>}</div></div>}
          {confirmPending ? (
            <div className="cost-confirmation" ref={confirmRef} tabIndex={-1} role="group" aria-labelledby="confirm-heading">
              <strong id="confirm-heading">{t("ui.confirmTitle")}</strong>
              <p className="confirmed-topic">{topic}</p>
              <p>{t("ui.costEstimate")}：<strong>{pricing ? formatUsd(pricing.lessonUsd) : "—"}</strong></p>
              <div className="live-confirm-actions"><button className="campus-button" disabled={!serviceReady || !canStart} onClick={onConfirm} type="button">{t("ui.confirmAction")}</button><button className="campus-button campus-button-secondary" onClick={() => { onCancel(); window.requestAnimationFrame(() => inputRef.current?.focus()); }} type="button">{t("ui.editTopic")}</button></div>
            </div>
          ) : <div className="create-submit"><p><UiIcon name="info" />{t("ui.costConfirmationHint")}</p><button className="campus-button" disabled={!canStart || !serviceReady || topic.trim().length < 8} type="submit">{t("ui.generate")}<UiIcon name="arrow" /></button></div>}
        </form>
        <aside className="create-side">
          <section className="cost-summary campus-panel">
            <div className="cost-summary-label"><UiIcon name="clock" /><h2>{t("ui.costEstimate")}</h2></div>
            <p className="cost-amount">{pricing ? formatUsd(pricing.lessonUsd) : "—"}<span>/ {t("ui.costUnit")}</span></p>
            {pricing && <><p>{t("ui.costDetails", { clips: pricing.lessonClips, seconds: pricing.clipSeconds })}</p><p>{t("ui.costRate", { rate: formatUsd(pricing.rateUsdPerSecond) })}</p></>}
            {config && <div className="cost-language"><span>{t("ui.lessonLanguage")}</span><strong>{t(config.lessonLanguage === "zh-CN" ? "ui.languageZh" : "ui.languageEn")}</strong></div>}
          </section>
          <section className="assistant-card">
            <TeacherArt variant="explaining" />
            <div><h2>{t("ui.assistantTitle")}</h2><p>{t("ui.assistantHint")}</p></div>
          </section>
          <p className="generation-legacy"><UiIcon name="info" />{t("ui.generationIdentity")}</p>
        </aside>
      </div>
    </section>
  );
}
