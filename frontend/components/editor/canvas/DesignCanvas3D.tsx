"use client"

import { installSceneCapture, sceneRevision } from "@/lib/editor/services/scene-capture"
import { assertPreviewLayers, previewFacePlan } from "@/lib/editor/services/preview-export-contract"
import { BoardStudioEnvironment } from "./BoardStudioEnvironment"
import {ProductOpeningCamera} from "./ProductOpeningCamera"
import { Canvas, useThree, useFrame } from "@react-three/fiber"
import { useState, useEffect, useCallback, useRef, useMemo, Suspense, useSyncExternalStore } from "react"
import {
  cancelPlacement,
  enterFaceView,
  getPendingPlacement,
  placePendingOnFace,
  subscribePlacement,
} from "@/lib/editor/face-placement"
import { productPreviewCoverage } from "@/lib/editor/product-preview-coverage"
import { getBoxModel, setArtworkLightScale } from "@/components/design-editor/models/BoxModels"
import { useDesignStore } from "@/lib/editor/state/store"
import { intersectionFaceId } from "@/lib/editor/geometry/intersection-face"
import { generateReliefMasks } from "@/lib/editor/services/relief-masks"
import { generateTextureFromLayers } from "@/lib/editor/services/texture-generator"
import { setTexturesPending } from "@/lib/editor/services/texture-status"
import { Stage, ContactShadows } from "@react-three/drei"
import * as THREE from "three"
import type { FaceId } from "@/lib/editor/state/types"
import { useLanguage } from "@/providers/language-provider"
import { FaceActionOverlay } from "@/components/editor/canvas/FaceActionOverlay"
import { CARTON_APPEARANCE_LABEL, CARTON_APPEARANCE_FAMILIES } from "@/lib/editor/carton-material-appearance"
import { cartonMaterialAppearanceEnabled } from "@/lib/editor/carton-material-appearance-flags"

interface DesignCanvas3DProps {
  productType?: string
}

// Batch T34 addendum (step 39): the carton appearance
// caption is a child component so that useLanguage is
// only ever called when the appearance flag is on and
// the caption is actually mounted. Step 38 called the
// hook unconditionally in the canvas component, which
// throws outside a LanguageProvider even with the flag
// off; the wrapper also gained position:relative
// unconditionally. Both are flag-conditional now, so
// with the flag off this file renders exactly as it
// did before batch T33.
function CartonAppearanceCaption() {
  const { language } = useLanguage()
  return (
    <div style={{ position: "absolute", insetInlineStart: 12, bottom: 12, zIndex: 5, background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: 8, padding: "6px 10px", fontSize: 12, color: "#92400e", maxWidth: "70%" }}>
      {CARTON_APPEARANCE_LABEL[language === "ar" ? "ar" : "en"]}
    </div>
  )
}

function PickBridge() {
  const { scene, camera, gl } = useThree()
  const isValidFace = useFaceValidity()

  useEffect(() => {
    const pickAtNdc = (ndcX: number, ndcY: number, opts?: { apply?: boolean }) => {
      const mouse = new THREE.Vector2(ndcX, ndcY)
      const raycaster = new THREE.Raycaster()
      raycaster.setFromCamera(mouse, camera)
      const hits = raycaster.intersectObject(scene, true)
      for (const hit of hits) {
        const fid = intersectionFaceId(hit)
        if (fid && isValidFace(fid)) {
          if (opts?.apply !== false) {
            useDesignStore.getState().setSelectedFace(fid as FaceId)
          }
          return fid
        }
      }
      return null
    }

    const pickAtClient = (clientX: number, clientY: number, opts?: { apply?: boolean }) => {
      const rect = gl.domElement.getBoundingClientRect()
      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
      const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1)
      return pickAtNdc(ndcX, ndcY, opts)
    }

    const faces3D = () => {
      const out: Array<{
        faceId: string
        position: [number, number, number]
        ndc: [number, number, number]
        visible: boolean
      }> = []
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        const fid = (mesh.userData as any)?.faceId as string | undefined
        if (!fid || !mesh.isMesh) return
        const pos = new THREE.Vector3()
        mesh.getWorldPosition(pos)
        const ndc = pos.clone().project(camera)
        const v =
          ndc.x >= -1 && ndc.x <= 1 && ndc.y >= -1 && ndc.y <= 1 && ndc.z >= -1 && ndc.z <= 1
        out.push({
          faceId: fid,
          position: [pos.x, pos.y, pos.z],
          ndc: [ndc.x, ndc.y, ndc.z],
          visible: v,
        })
      })
      return out
    }

    const pickScan = (opts?: { step?: number }) => {
      const step = opts?.step ?? 0.05
      const seen = new Map<string, { ndc: [number, number] }>()
      for (let y = -1; y <= 1; y += step) {
        for (let x = -1; x <= 1; x += step) {
          const fid = pickAtNdc(x, y, { apply: false })
          if (fid && !seen.has(fid)) {
            seen.set(fid, { ndc: [x, y] })
          }
        }
      }
      return Array.from(seen.entries()).map(([faceId, p]) => ({ faceId, ndc: p.ndc }))
    }

    ;(window as any).__editorPickFace = pickAtClient
    ;(window as any).__editorPickFaceAt = pickAtNdc
    ;(window as any).__editorPickScan = pickScan
    ;(window as any).__editor3DFaces = faces3D
    ;(window as any).__r3fGetter = () => {
      const s: any = (useThree as any).getState?.()
      return s
        ? {
            pointer: { x: s.pointer.x, y: s.pointer.y },
            size: { width: s.size.width, height: s.size.height },
          }
        : null
    }
    return () => {
      delete (window as any).__editorPickFace
      delete (window as any).__editorPickFaceAt
      delete (window as any).__editorPickScan
      delete (window as any).__editor3DFaces
      delete (window as any).__r3fGetter
    }
  }, [scene, camera, gl, isValidFace])

  return null
}

function CameraFillLight({ intensity, layer }: { intensity: number; layer?: number }) {
  const lightRef = useRef<THREE.DirectionalLight>(null)
  const targetRef = useRef<THREE.Object3D>(null)
  useEffect(() => {
    if (lightRef.current && targetRef.current) {
      lightRef.current.target = targetRef.current
      if (layer !== undefined) lightRef.current.layers.set(layer)
    }
  }, [layer])
  useFrame(({ camera }) => {
    // Headlight: keep the light at the camera so faces toward the viewer
    // are lit; angle to the key light still varies, preserving shading.
    lightRef.current?.position.copy(camera.position)
  })
  return (
    <>
      <directionalLight ref={lightRef} intensity={intensity} />
      <object3D ref={targetRef} position={[0, 0, 0]} />
    </>
  )
}

function SceneCaptureBridge({revision, ready}: {revision: string; ready: boolean}) {
  const {gl, scene, camera} = useThree()
  const stableCamera=useRef({matrix:"",frames:0})
  useFrame(()=>{camera.updateMatrixWorld();const matrix=camera.matrixWorld.elements.join(",")+camera.projectionMatrix.elements.join(",");const previous=stableCamera.current;stableCamera.current={matrix,frames:matrix===previous.matrix?previous.frames+1:0}})
  useEffect(() => installSceneCapture(async () => {
    const state = useDesignStore.getState()
    if (productPreviewCoverage(state.model.type).family !== "mailer") throw new Error("Scene capture currently supports the mailer model only.")
    if (!ready || sceneRevision(state.model,state.layers,state.canvas,state.ui.boxOpenState) !== revision) throw new Error("Wait for the current artwork to finish rendering.")
    assertPreviewLayers(state.layers.filter(l => l.visible))
    previewFacePlan(state.model.dimensions,state.model.faces,72)
    if (state.canvas.backgroundImage) throw new Error("Scene capture does not support canvas background images.")
    if(state.layers.some(l => l.visible && !state.model.faces.some(f => f.id === l.faceId))) throw new Error("Artwork refers to a missing face.")
    await document.fonts.ready
    await generateTextureFromLayers(state.layers,state.model,{scale:4,strictAssets:true,backgroundColor:state.canvas.backgroundColor})
    const validated = useDesignStore.getState()
    if (sceneRevision(validated.model,validated.layers,validated.canvas,validated.ui.boxOpenState) !== revision) throw new Error("The design changed during capture. Capture again.")
    if (gl.getContext().isContextLost()) throw new Error("The 3D renderer is unavailable. Reopen the editor.")
    const width=gl.domElement.width, height=gl.domElement.height
    let surfaces = 0
    const outlines: THREE.Object3D[] = []
    scene.traverse(o => {
      if ((o as any).__m7dFaceOutline && o.visible) outlines.push(o)
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      if (mesh.userData.faceId) surfaces++
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      if (materials.some(m => m?.userData.artworkReady === false)) throw new Error("Wait for the printed material to finish loading.")
    })
    const pose=scene.getObjectByName("mailer-construction")?.userData.openingPose
    const framing=camera.userData.openingCamera
    if(!pose || !framing || pose.target!==state.ui.boxOpenState || pose.progress!==pose.target || framing.target!==state.ui.boxOpenState || framing.progress!==framing.target || stableCamera.current.frames<2) throw new Error("Wait for the lid and camera to stop moving before capturing.")
    if (!surfaces) throw new Error("The product model is not ready.")
    const element = gl.domElement
    if (element.width < 16 || element.height < 16 || element.width * element.height > 16000000) throw new Error("The current 3D viewport size cannot be captured.")
    let blob: Blob
    try {
      outlines.forEach(o => {o.visible = false})
      gl.render(scene,camera)
      const encoded = element.toDataURL("image/png")
      if (!encoded.startsWith("data:image/png;base64,")) throw new Error("The scene image could not be encoded.")
      const bytes=Uint8Array.from(atob(encoded.split(",")[1]),c=>c.charCodeAt(0))
      if(bytes.length<24) throw new Error("The scene image is empty.")
      blob=new Blob([bytes],{type:"image/png"})
    } finally {
      outlines.forEach(o => {o.visible = true})
    }
    const now = useDesignStore.getState()
    if (sceneRevision(now.model,now.layers,now.canvas,now.ui.boxOpenState) !== revision) throw new Error("The design changed during capture. Capture again.")
    if(element.width!==width || element.height!==height) throw new Error("The viewport changed during capture. Capture again.")
    return {blob,url:URL.createObjectURL(blob),width,height,revision}
  }),[gl,scene,camera,ready,revision])
  return null
}

export function DesignCanvas3D({ productType }: DesignCanvas3DProps) {
  const model = useDesignStore((s) => s.model)
  const layers = useDesignStore((s) => s.layers)
  const canvas = useDesignStore((s) => s.canvas)
  const boxOpenState = useDesignStore((s) => s.ui.boxOpenState)

  const selectedFace = useDesignStore((s) => s.ui.selectedFace)
  const setSelectedFace = useDesignStore((s) => s.setSelectedFace)
  const isValidFace = useFaceValidity()

  // Q4: click-a-face placement + face-view entry. `pointedFace` is
  // the face under the cursor (hover) or just clicked; the overlay
  // offers that face's flat view, and while a placement is pending
  // a click commits the pending element onto the clicked face.
  const pendingPlacement = useSyncExternalStore(subscribePlacement, getPendingPlacement, getPendingPlacement)
  const [pointedFace, setPointedFace] = useState<FaceId | null>(null)

  // Leaving the 3D view cancels a pending placement — it creates
  // nothing (the placement module's stated rule).
  useEffect(() => () => cancelPlacement(), [])
  // Esc cancels a pending placement.
  useEffect(() => {
    if (!pendingPlacement) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") cancelPlacement()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [pendingPlacement])

  // M7-D: physical-surface pick. The primary (and only) face resolution path is
  // the explicit mesh.userData.faceId, validated against ProductStructure faces.
  // No normal-based guessing, array indices or hard-coded coordinates.
  // R3F forwards the handler once per intersected descendant mesh (in
  // distance order). Resolve the physical surface under the cursor as the
  // NEAREST tagged hit rather than trusting the single e.object (which would
  // be last-write-wins and favor the farthest face).
  const resolveFaceFromEvent = (e: any): FaceId | null => {
    if (!e?.intersections?.length) return null
    const nearestTagged = (e.intersections as any[])
      .map((h: any) => ({
        faceId: intersectionFaceId(h),
        distance: h?.distance,
      }))
      .find((h: any) => h.faceId && isValidFace(h.faceId))
    return nearestTagged ? (nearestTagged.faceId as FaceId) : null
  }

  const handleFaceSelect = (e: any) => {
    // Preserve orbit interaction: dragging the view must never select a face.
    if (typeof e.delta === "number" && e.delta > 6) return
    const faceId = resolveFaceFromEvent(e)
    if (!faceId) return
    setPointedFace(faceId)
    // Q4: while a placement is pending, the click places the
    // pending element on this face instead of merely selecting it.
    if (getPendingPlacement()) {
      placePendingOnFace(useDesignStore, faceId)
      return
    }
    setSelectedFace(faceId)
  }

  const handleFaceHover = (e: any) => {
    const faceId = resolveFaceFromEvent(e)
    setPointedFace((prev) => (prev === faceId ? prev : faceId))
  }

  const reliefMasks = useMemo(() => generateReliefMasks(layers, model), [layers, model])
  const [faceTextures, setFaceTextures] = useState<Record<string, string>>({})
  const revision = sceneRevision(model,layers,canvas,boxOpenState)
  const [textureRevision, setTextureRevision] = useState("")

  // Generate textures for each face — keyed by the SAME stable Face IDs used on
  // the 3D meshes, so 2D artwork maps deterministically onto picked faces.
  useEffect(() => {
    let active = true
    const updateTextures = async () => {
      setTexturesPending(true)
      try {
        const textures = await generateTextureFromLayers(layers, model, {
          scale: 4,
          backgroundColor: canvas.backgroundColor,
        })
        if (active) {
          setFaceTextures(textures)
          setTextureRevision(revision)
        }
      } catch (error) {
        console.error("Error generating textures:", error)
      } finally {
        setTexturesPending(false)
      }
    }
    updateTextures()
    return () => {
      active = false
    }
  }, [layers, model, canvas, boxOpenState, revision])

  const type = model.type.replace(/_/g, "-")
  const BoxModel = getBoxModel(type)

  // Camera distance follows the box size: small cartons and large shipping
  // boxes must both fit the frame (previously fixed, which cropped big boxes
  // and swallowed small ones, and an open lid filled the whole view).
  const boostWhite = useMemo(() => {
    if (model.boardSpecification || productPreviewCoverage(model.type).family !== "mailer") return false
    const m = (model.material || "").toLowerCase()
    // أبيض مستورد family only; Egyptian white (local / corrugated-white)
    // intentionally stays duller, and kraft is untouched.
    return (
      (m.includes("white") || m.includes("coated") || m.includes("premium") || m.startsWith("paper-")) &&
      !m.includes("local") &&
      !m.startsWith("corrugated-white")
    )
  }, [model.material, model.boardSpecification, model.type])

  // Gated test hooks (editorDebug URL param only): __editorStore handle and a
  // noBoost override for same-build boost on/off comparisons.
  const debugOn = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("editorDebug")
  const boostActive = boostWhite && !(debugOn && new URLSearchParams(window.location.search).has("noBoost"))
  // Set during render (not an effect) so child BoxModels resolve printed-face
  // materials with the current scale in the same pass.
  setArtworkLightScale(boostActive ? 0.32 : 1)

  // Test/debug handle, same pattern as __editorSpinBox: lets Playwright
  // deselect layers and switch materials without fighting sidebar UI.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("editorDebug")) return
    ;(window as any).__editorStore = useDesignStore
    return () => {
      delete (window as any).__editorStore
    }
  }, [])

  const appearanceOn = cartonMaterialAppearanceEnabled()
  // The caption follows the same family gate as the appearance itself
  // (BoxModels' useProductStock): non-carton families render exactly as
  // before, with no caption and no caption-anchoring position:relative.
  const captionOn = appearanceOn && CARTON_APPEARANCE_FAMILIES.has(productPreviewCoverage(model.type).family ?? "")
  const dims = model.dimensions
  const maxDim = Math.max(dims.length, dims.width, dims.height || 1) / 100
  const camDist = Math.max(1.6, maxDim * 2.4 + 0.9)
  const camPos: [number, number, number] = [camDist * 0.62, camDist * 0.5, camDist * 0.62]

  return (
    <div className="w-full h-full" style={{ background: "#f8f8f8", position: captionOn ? "relative" : undefined }} onMouseLeave={() => setPointedFace(null)}>
      {captionOn && <CartonAppearanceCaption />}
      {(pendingPlacement || pointedFace) && (
        // Q4: a zero-height relative anchor for the face-action
        // overlay — the overlay positions itself against this
        // anchor, so the wrapper above keeps its pre-Q4 style.
        <div className="relative w-full" style={{ height: 0, zIndex: 6 }}>
          <FaceActionOverlay pointedFace={pointedFace} />
        </div>
      )}
      <Canvas
        key={camDist.toFixed(2)}
        shadows
        dpr={[1, 2]}
        camera={{ position: camPos, fov: 38 }}
        onCreated={({ camera }) => camera.layers.enable(1)}
        gl={{
          antialias: true,
          // AgX: no ACES warm hue-skew in mid-tones, so white board stays
          // neutral instead of rendering cream.
          toneMapping: THREE.AgXToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        {/* خلفية رمادية فاتحة */}
        <color attach="background" args={["#f8f8f8"]} />

        <SceneCaptureBridge revision={revision} ready={textureRevision === revision} />
        <PickBridge />
        <FaceHighlight selectedFace={selectedFace} />
        {/* Q4: the pointed (hovered) face gets its own outline in a
            distinct colour, so hover and selection never read as
            the same state. */}
        {pointedFace && pointedFace !== selectedFace && (
          <FaceHighlight selectedFace={pointedFace} color="#f59e0b" />
        )}

        {/* إضاءة واقعية للكرتون */}
        {(model.boardSpecification || (productPreviewCoverage(model.type).family && productPreviewCoverage(model.type).family !== "mailer")) && <BoardStudioEnvironment />}
        <ambientLight intensity={0.3} />

        {/* إضاءة رئيسية (key light) */}
        <directionalLight
          position={[5, 8, 6]}
          intensity={1.1}
          castShadow
          shadow-mapSize={[4096, 4096]}
          shadow-camera-far={30}
          shadow-camera-left={-8}
          shadow-camera-right={8}
          shadow-camera-top={8}
          shadow-camera-bottom={-8}
          shadow-bias={-0.0002}
        />

        {/* إضاءة ملء (fill light) */}
        <directionalLight position={[-4, 5, -4]} intensity={0.4} />

        {/* إضاءة خلفية (rim light) */}
        <directionalLight position={[0, 3, -6]} intensity={0.35} />

        {/* إضاءة نصف كروية للمحيط */}
        <hemisphereLight intensity={0.4} groundColor="#8C8C8C" color="#ffffff" />

        {/* إضاءة تتبع الكاميرا: ترفع الأوجه المواجهة للمشاهد بدون تسطيح الظلال */}
        <CameraFillLight intensity={0.55} />

        {/* White-board boost rig: imported white reads paper-white only
            under stronger studio light; kraft/Egyptian white stay on the
            shared rig. */}
        {boostActive && (
          <>
            {/* The box is the only lit object in this scene (background is a
                flat color, shadows are ContactShadows), so mounting this rig
                only while an imported-white material is active IS the scoping:
                kraft and Egyptian white never see it. */}
            <directionalLight position={[4, 7, 5]} intensity={5.5} />
            <directionalLight position={[-1, 3, 8]} intensity={1.8} />
            <CameraFillLight intensity={2.2} />
          </>
        )}


        {/* ظل ناعم على الأرض */}
        <ContactShadows
          position={[0, -0.01, 0]}
          opacity={0.45}
          scale={8}
          blur={2.8}
          far={3}
          color="#3a3a3a"
        />

        {/* الظل الأرضي: ContactShadows فقط — مستوى shadowMaterial كان يرسم
            ظلًا صلب الحواف يبدو كورقة بيضاء بجانب الصندوق */}

        {/* نموذج الصندوق */}
        <Suspense fallback={<LoadingBox />}>
          <SpinBox>
            <group
              position={[0, 0, 0]}
              onClick={handleFaceSelect}
              onPointerMove={handleFaceHover}
              onPointerLeave={() => setPointedFace(null)}
            >
              <BoxModel
                dimensions={model.dimensions}
                type={type}
                material={model.material}
                boardSpecification={model.boardSpecification}
                carrierHandle={model.carrierHandle}
                printCoverage={model.printCoverage}
                textures={faceTextures}
                reliefMasks={reliefMasks}
                backgroundColor={canvas.backgroundColor}
                openState={boxOpenState}
              />
            </group>
          </SpinBox>
        </Suspense>

        <ProductOpeningCamera key={model.type==='menu_card'||model.type==='thank_you_card'?'centered-card':'existing'} productType={model.type} family={productPreviewCoverage(model.type).family} dimensions={model.dimensions} open={boxOpenState} camDist={camDist}/>
      </Canvas>
    </div>
  )
}