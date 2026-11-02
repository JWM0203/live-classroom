"use client";

import { useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, RoundedBox } from "@react-three/drei";
import { CatmullRomCurve3, Vector3 } from "three";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { UiIcon } from "@/components/ui-icon";

type Point = [number, number, number];

function Block({ position, size, color, radius = .08 }: { position: Point; size: Point; color: string; radius?: number }) {
  return <RoundedBox args={size} position={position} radius={radius} smoothness={3} castShadow receiveShadow><meshStandardMaterial color={color} roughness={.65} /></RoundedBox>;
}

function Curve({ points, radius = .012, color = "#46525c" }: { points: Point[]; radius?: number; color?: string }) {
  const curve = useMemo(() => new CatmullRomCurve3(points.map((point) => new Vector3(...point))), [points]);
  return <mesh><tubeGeometry args={[curve, 12, radius, 5, false]} /><meshStandardMaterial color={color} roughness={.7} /></mesh>;
}

function SealPart({ position, scale, color = "#c5cdd4", rotation = [0, 0, 0], glossy = false }: { position: Point; scale: Point; color?: string; rotation?: Point; glossy?: boolean }) {
  return <mesh position={position} scale={scale} rotation={rotation} castShadow><sphereGeometry args={[1, 32, 24]} /><meshPhysicalMaterial color={color} roughness={glossy ? .08 : .82} clearcoat={glossy ? 1 : .05} /></mesh>;
}

/** A seal sculpture built from smooth volumes. No clothing, ears, wings, or props. */
export function SealModel() {
  return <group>
    <SealPart position={[0, 1.13, 0]} scale={[.7, 1.0, .52]} />
    <SealPart position={[0, 1.99, .025]} scale={[.6, .66, .52]} />
    <SealPart position={[0, 1.05, .28]} scale={[.5, .74, .29]} color="#e8edef" />
    {[-1, 1].map((side) => <group key={side}>
      <SealPart position={[side * .67, 1.08, .04]} scale={[.16, .56, .12]} rotation={[0, 0, side * .48]} color="#b1bdc8" />
      <SealPart position={[side * .23, .14, .08]} scale={[.22, .36, .105]} rotation={[.35, 0, -side * .38]} color="#adb9c4" />
      <SealPart position={[side * .245, 2.11, .445]} scale={[.158, .205, .095]} color="#101923" glossy />
      <SealPart position={[side * .245 - .035, 2.18, .53]} scale={[.038, .049, .02]} color="#fff" glossy />
      <SealPart position={[side * .16, 1.85, .5]} scale={[.225, .16, .16]} color="#86929c" />
      <Curve points={[[side * .12, 2.39, .425], [side * .23, 2.44, .415], [side * .34, 2.405, .405]]} radius={.035} color="#77818b" />
      {[0, 1, 2].map((index) => <Curve key={index} points={[[side * .27, 1.87 - index * .052, .61], [side * .47, 1.88 - index * .085, .61], [side * .66, 1.86 - index * .13, .55]]} radius={.008} />)}
    </group>)}
    <SealPart position={[0, 1.965, .625]} scale={[.105, .075, .07]} color="#28313b" glossy />
    <Curve points={[[0, 1.91, .64], [0, 1.8, .625], [-.1, 1.77, .61]]} radius={.009} />
    <Curve points={[[0, 1.8, .625], [.1, 1.77, .61]]} radius={.009} />
  </group>;
}

function Desk({ x, z }: { x: number; z: number }) {
  return <group position={[x, 0, z]}>
    <Block size={[1.65, .11, .88]} position={[0, .94, 0]} color="#e1d4c0" radius={.05} />
    {[-.65, .65].map((side) => <Block key={side} size={[.06, .91, .65]} position={[side, .46, 0]} color="#a7b9cd" radius={.025} />)}
    <Block size={[.79, .13, .7]} position={[0, .58, .78]} color="#678bc4" radius={.06} />
    <Block size={[.79, .68, .11]} position={[0, .96, 1.1]} color="#678bc4" radius={.05} />
    {[-.29, .29].map((side) => <Block key={side} size={[.05, .55, .55]} position={[side, .27, .8]} color="#8199b4" radius={.02} />)}
  </group>;
}

function Planter({ x, z }: { x: number; z: number }) {
  return <group position={[x, 0, z]}>
    <mesh position={[0, .36, 0]} castShadow><cylinderGeometry args={[.36, .28, .65, 24]} /><meshStandardMaterial color="#e9eff5" roughness={.8} /></mesh>
    {[0, 1, 2, 3, 4].map((index) => {
      const angle = index * 1.7;
      return <mesh key={index} position={[Math.cos(angle) * .21, 1.06 + index * .08, Math.sin(angle) * .21]} rotation={[Math.sin(angle) * .4, angle, .4]} scale={[.16, .52, .075]} castShadow><sphereGeometry args={[1, 12, 12]} /><meshStandardMaterial color={index % 2 ? "#608e80" : "#81a99a"} roughness={.85} /></mesh>;
    })}
  </group>;
}

function RoomCamera({ active, focusScreen }: { active: boolean; focusScreen: boolean }) {
  const { camera, size } = useThree();
  const lookAt = useRef(new Vector3(0, 3, -3.8));
  const target = useMemo(() => new Vector3(), []);
  useFrame((_, delta) => {
    const narrow = size.width < 700;
    const focused = active && focusScreen;
    const panel = active ? Math.min(350, size.width * .27) : Math.min(550, size.width * .42);
    // Full-screen scene throughout. Pan around the floating controls, then dolly toward the TV.
    const usableWidth = narrow ? size.width - 36 : size.width - panel - 84;
    const distance = narrow
      ? (focused ? 3.3 : 5.0) / Math.tan(Math.PI / 9) / (usableWidth / size.height)
      : focused ? Math.max(7.3, 3.3 / Math.tan(Math.PI / 9) / (usableWidth / size.height)) : 16;
    const pan = narrow ? 0 : (panel + 26) / size.height * distance * Math.tan(Math.PI / 9);
    const cameraY = narrow ? focused ? .8 : 4.2 : focused ? 3.7 : 6.1;
    const lookY = narrow ? focused ? .8 : -1 : focused ? 3.7 : 2.65;
    target.set(pan, cameraY, -1.17 + distance);
    const amount = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 1 - Math.exp(-delta * 2.1);
    camera.position.lerp(target, amount);
    lookAt.current.lerp(new Vector3(pan, lookY, -1.17), amount);
    camera.lookAt(lookAt.current);
  });
  return null;
}

export function CampusRoom({ active, focusScreen, children }: { active: boolean; focusScreen: boolean; children: ReactNode }) {
  return <>
    <RoomCamera active={active} focusScreen={focusScreen} />
    <color attach="background" args={["#e9f1f8"]} />
    <hemisphereLight args={["#f6fbff", "#adc0d2", 2.1]} />
    <directionalLight castShadow position={[-5, 9, 5]} intensity={2.5} color="#fff8ee" shadow-mapSize={[1024, 1024]} shadow-camera-left={-10} shadow-camera-right={10} shadow-camera-top={10} shadow-camera-bottom={-10} shadow-normalBias={.025} />
    <directionalLight position={[7, 6, 0]} intensity={1.2} color="#c7e5ff" />
    <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[20, 24]} /><meshStandardMaterial color="#d9e3ed" roughness={.85} /></mesh>
    <Block position={[0, 3.7, -4.8]} size={[17, 7.4, .25]} color="#f5f8fb" radius={.04} />
    <Block position={[0, .34, -4.62]} size={[17, .65, .15]} color="#93acd0" radius={.04} />
    <Block position={[-8.1, 3.3, 1.7]} size={[.2, 6.6, 13]} color="#d7e4f1" radius={.04} />
    <Block position={[8.1, 3.3, 1.7]} size={[.2, 6.6, 13]} color="#e8f0f8" radius={.04} />
    {/* A freestanding classroom TV and cart keep the original spatial playback interaction. */}
    <Block position={[-.2, 4.3, -4.52]} size={[8.8, 2.5, .18]} color="#adc4df" radius={.14} />
    <Block position={[-.2, 4.3, -4.39]} size={[8.5, 2.2, .07]} color="#e8f2f4" radius={.08} />
    <Block position={[0, 3.3, -1.65]} size={[6.65, 4.02, .65]} color="#7698c6" radius={.27} />
    <Block position={[0, 3.3, -1.30]} size={[6.4, 3.78, .16]} color="#f3f8ff" radius={.17} />
    <Block position={[0, 3.3, -1.195]} size={[6.13, 3.49, .04]} color="#172b4d" radius={.08} />
    <group name="ScreenAnchor" position={[0, 3.3, -1.165]}>
      <Html transform center distanceFactor={2.5} zIndexRange={[8, 2]}><div className="campus-screen-html">{children}</div></Html>
    </group>
    <Block position={[0, 1.17, -1.65]} size={[6.8, .19, 1.15]} color="#e8f0fa" radius={.08} />
    {[-2.5, 2.5].map((x) => <Block key={x} position={[x, .69, -1.65]} size={[.13, .89, .6]} color="#829dbd" radius={.04} />)}
    <Block position={[0, .24, -1.65]} size={[6.8, .18, 1.25]} color="#b9cbe0" radius={.08} />
    {[-2.65, 2.65].flatMap((x) => [-2.08, -1.22].map((z) => <mesh key={`${x}:${z}`} position={[x, .12, z]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[.13, .13, .12, 16]} /><meshStandardMaterial color="#52657d" roughness={.75} /></mesh>))}
    {[-1.8, 1.5, 4.8].map((z) => <group key={z} position={[-7.96, 3.45, z]} rotation-y={Math.PI / 2}>
      <Block position={[0, 0, 0]} size={[2.7, 3.9, .12]} color="#f9fcff" radius={.08} />
      <Block position={[0, 0, .08]} size={[2.46, 3.64, .06]} color="#d4e9f5" radius={.04} />
      <Block position={[0, 0, .13]} size={[.07, 3.65, .03]} color="#fff" radius={.01} />
      <Block position={[0, -.25, .13]} size={[2.48, .07, .03]} color="#fff" radius={.01} />
    </group>)}
    <group position={[5.95, 1.05, -4.07]}>
      <Block position={[0, 0, 0]} size={[2.25, 1.9, .72]} color="#dee7f1" radius={.08} />
      <Block position={[0, .47, .4]} size={[2.08, .68, .035]} color="#c0d3e4" radius={.015} />
      {Array.from({ length: 8 }, (_, index) => <Block key={index} position={[-.86 + index * .24, .6, .48]} size={[.13, .47 + (index % 3) * .06, .24]} color={["#416caf", "#84aaad", "#9fb9d4"][index % 3]} radius={.015} />)}
    </group>
    <group position={[-4.0, .09, -.25]} scale={1.1}><SealModel /></group>
    <Planter x={7.0} z={-1.9} /><Planter x={-6.7} z={-3.7} />
    {[-3.8, 0, 3.8].map((x) => <Desk key={x} x={x} z={1.8} />)}
    {[-3.8, 0, 3.8].map((x) => <Desk key={x} x={x} z={5.0} />)}
    {[-3.5, 3.5].map((x) => <group key={x}><Block position={[x, 6.7, 2.8]} size={[3.1, .14, .75]} color="#c7d5e6" radius={.04} /><Block position={[x, 6.6, 2.8]} size={[2.8, .04, .55]} color="#fffdf4" radius={.02} /></group>)}
    {!active && <Html position={[0, .55, -.6]} center zIndexRange={[10, 9]}><div className="scene-hotspots"><Link href="/replay"><UiIcon name="play" />{t("ui.navLibrary")}</Link><Link href="/live"><UiIcon name="create" />{t("ui.navCreate")}</Link></div></Html>}
    <Html position={[5.9, 4.08, -4.62]} transform center distanceFactor={4} zIndexRange={[1, 0]}><div className="room-wall-note"><span>◌</span><strong>{t("ui.brand")}</strong><small>{t("ui.roomMotto")}</small></div></Html>
  </>;
}
