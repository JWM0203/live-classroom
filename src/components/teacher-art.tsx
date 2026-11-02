import Image from "next/image";
import { t } from "@/lib/i18n";

export function TeacherArt({ variant = "standing", className = "" }: Readonly<{ variant?: "standing" | "explaining" | "avatar"; className?: string }>) {
  return (
    <span className={`teacher-art teacher-art-${variant} ${className}`}>
      <Image alt={t("ui.teacherAlt")} src={`/teacher/assistant-${variant}.png`} width={variant === "avatar" ? 1254 : 1024} height={variant === "avatar" ? 1254 : 1536} sizes={variant === "avatar" ? "140px" : "(max-width: 700px) 190px, 270px"} loading="eager" />
    </span>
  );
}
