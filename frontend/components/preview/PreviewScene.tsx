"use client"

/**
 * T202m — the shared preview scene: the editor's base light rig,
 * camera formula and model mounting, used by BOTH the catalogue
 * still renderer (patch a) and the product page's live preview
 * (patch b), so a product looks the same in both. Everything here
 * mirrors DesignCanvas3D's non-environment path (see
 * PreviewStillRenderer for the rig's provenance).
 */
import { ContactShadows } from "@react-three/drei"
import { getBoxModel } from "@/components/design-editor/models/BoxModels"
import { productCameraTargetHeight } from "@/lib/editor/geometry/product-opening-camera"
import type { CardPreviewDecision } from "@/lib/preview/product-preview"

export type RenderDecision = Extract<CardPreviewDecision, { kind: "render" }>

/** The editor's framing height for this product (product-opening-camera). */
export function previewTargetY(decision: RenderDecision): number {
  return productCameraTargetHeight(
    decision.product.id,
    decision.dimensions.height,
  )
}

/** DesignCanvas3D's camera formula: distance follows the box size. */
export function previewCameraPosition(
  decision: RenderDecision,
): [number, number, number] {
  const dims = decision.dimensions
  const maxDim = Math.max(dims.length, dims.width, dims.height || 1) / 100
  const camDist = Math.max(1.6, maxDim * 2.4 + 0.9)
  return [camDist * 0.62, previewTargetY(decision) + camDist * 0.5, camDist * 0.62]
}

export function PreviewLights() {
  return (
    <>
      <ambientLight intensity={0.3} />
      <directionalLight
        position={[5, 8, 6]}
        intensity={1.1}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-far={30}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0002}
      />
      <directionalLight position={[-4, 5, -4]} intensity={0.4} />
      <directionalLight position={[0, 3, -6]} intensity={0.35} />
      <hemisphereLight intensity={0.4} groundColor="#8C8C8C" color="#ffffff" />
      <ContactShadows
        position={[0, -0.01, 0]}
        opacity={0.45}
        scale={8}
        blur={2.8}
        far={3}
        color="#3a3a3a"
      />
    </>
  )
}

/** The editor's own box model for the product, closed, untextured. */
export function PreviewModel({ decision }: { decision: RenderDecision }) {
  const BoxModel = getBoxModel(decision.modelType)
  return (
    <group position={[0, 0, 0]}>
      <BoxModel
        dimensions={decision.dimensions}
        type={decision.modelType}
        material={decision.material}
        openState={0}
      />
    </group>
  )
}
