"use client"

/**
 * T202m (b) — the product page's live 3D preview: one WebGL
 * context on one product page, rendering the editor's own box
 * model (via PreviewScene) at the product's catalogue default
 * dimensions in its kraft-first material. Orbit is rotate/zoom
 * only (no pan), framed exactly like the still renderer so the
 * two surfaces agree.
 */
import { Canvas } from "@react-three/fiber"
import { OrbitControls } from "@react-three/drei"
import * as THREE from "three"
import {
  PreviewLights,
  PreviewModel,
  previewCameraPosition,
  previewTargetY,
  type RenderDecision,
} from "./PreviewScene"

export function LivePreview3D({ decision }: { decision: RenderDecision }) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{
        position: previewCameraPosition(decision),
        fov: 38,
        near: 0.1,
        far: 100,
      }}
      gl={{
        antialias: true,
        toneMapping: THREE.AgXToneMapping,
        toneMappingExposure: 1.0,
      }}
    >
      <color attach="background" args={["#f8f8f8"]} />
      <PreviewLights />
      <PreviewModel decision={decision} />
      <OrbitControls
        makeDefault
        target={[0, previewTargetY(decision), 0]}
        enablePan={false}
        minDistance={1}
        maxDistance={14}
      />
    </Canvas>
  )
}
