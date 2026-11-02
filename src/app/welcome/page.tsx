"use client";

import Link from "next/link";
import { TeacherArt } from "@/components/teacher-art";
import { UiIcon } from "@/components/ui-icon";
import { LanguageToggle } from "@/components/language-toggle";
import { useLocale } from "@/hooks/use-locale";
import { t } from "@/lib/i18n";
import { ClassroomSet } from "@/components/classroom-set";
import { ClassroomIdleScreen } from "@/components/classroom-idle-screen";

export default function WelcomePage() {
  useLocale();
  return <main className="welcome-screen scene-shell scene-welcome">
    <ClassroomSet focusScreen={false}><ClassroomIdleScreen /></ClassroomSet>
    <header><Link className="campus-brand" href="/"><span className="brand-mark"><TeacherArt variant="avatar" /></span><strong>{t("ui.brand")}</strong></Link><LanguageToggle /></header>
    <div className="welcome-screen-body"><div className="welcome-seal"><div className="welcome-watermark" /><TeacherArt variant="explaining" /></div><p className="campus-eyebrow">{t("ui.tagline")}</p><h1>{t("ui.welcomeTitle")}</h1><p>{t("ui.welcomeSubtitle")}</p><Link className="campus-button" href="/">{t("ui.enterClassroom")}<UiIcon name="arrow" /></Link></div>
    <footer>{t("ui.homeFooter")}</footer>
  </main>;
}
