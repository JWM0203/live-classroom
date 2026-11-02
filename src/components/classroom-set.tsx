"use client";

import { Component, Suspense, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { ACESFilmicToneMapping } from "three";
import { CampusRoom } from "@/components/set/campus-room";
import { CampusLoading } from "@/components/campus-loading";
import { t } from "@/lib/i18n";

type Props = Readonly<{ active?: boolean; focusScreen: boolean; children: ReactNode }>;

class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function ClassroomSet({ active = false, focusScreen, children }: Props) {
  const fallback = <div className="classroom-flat-fallback"><p>{t("ui.webglFallback")}</p><div className="campus-screen-html">{children}</div></div>;
  return <div className="classroom-set">
    <SceneBoundary fallback={fallback}>
      <Suspense fallback={<CampusLoading compact />}>
        <Canvas camera={{ fov: 40, near: .1, far: 60, position: [0, 5.7, 10] }} dpr={[1, 1.5]} fallback={<p>{t("ui.webglFallback")}</p>} gl={{ antialias: true, toneMapping: ACESFilmicToneMapping }} shadows="percentage">
          <CampusRoom active={active} focusScreen={focusScreen}>{children}</CampusRoom>
        </Canvas>
      </Suspense>
    </SceneBoundary>
  </div>;
}
