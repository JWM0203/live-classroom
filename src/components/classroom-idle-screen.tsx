import { TeacherArt } from "@/components/teacher-art";
import { t } from "@/lib/i18n";

export function ClassroomIdleScreen() {
  return <div className="classroom-idle-screen">
    <TeacherArt variant="avatar" />
    <strong>{t("ui.brand")}</strong>
    <p>{t("ui.screenReady")}</p>
    <span>{t("ui.roomMotto")}</span>
  </div>;
}
