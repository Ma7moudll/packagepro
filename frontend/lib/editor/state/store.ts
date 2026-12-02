"use client"

import {presetColourVariant} from "../preset-catalog-quote"

import { create } from "zustand"
import { nanoid } from "nanoid"
import { mmToPx, facePanel, isTwoFaceSheet } from "@/lib/editor/geometry/units"
import { invalidateStaleStoredSnapshot } from "@/lib/editor/state/stored-snapshot"
import {
  DesignCoreState,
  DesignState,
  DesignLifecycleStatus,
  HistoryState,
  Layer,
  ToolType,
  Face,
  FaceId,
  ModelState,
  CanvasState,
  CameraState,
  UIState,
} from "./types"
import {withPrintCoverageFaces} from "../print-coverage"
import {productConfiguration} from "../product-configuration"
import {CATALOGUE_CANDIDATE_MATERIALS,getCatalogueProduct,canonicalEditorType} from "../../../../shared/catalog/products"
import type { DielineBlueprint } from "../../../../shared/types/index.ts"

/** Minimal shape of EditorConfig consumed by the store (avoids circular import). */
export interface EditorConfigLike {
  product: {
    id: string; slug: string; name: string; type: string; boxType?: string; editorType?:string
    structure?: {
      type?: string
      boxType?: string
      faces?: Record<string, { width?: number; height?: number; depth?: number; label: string }>
      zones?: Record<string, Array<{ label: string; required: boolean; position: [number, number, number]; rotation?: [number, number, number] }>>
    }
    /** M8: canonical packaging blueprint — additive optional passthrough (typed from the shared schema since M8-D). */
    schemaVersion?: number
    unit?: 'mm'
    dieline?: DielineBlueprint
    prepress?: { caliperMm?: number; fluteType?: string; glueFlapToleranceMm?: number }
    /** M8-J (spec §14): product-coverage support flag — `"deferred"` products never carry a dieline. */
    support?: 'supported' | 'deferred'
    supportReason?: string
    candidateMaterials?: string[]
    candidateHandles?: string[]
    defaultHandle?: string
  }
  variant: { id: string; sku: string; sizeCode: string | null; materialCode: string | null; color?: string; printMode: string; printSides: number; finish: string; dimensions: { length: number; width: number; height: number; unit?: string } }
  material: { code: string; name: string; hex: string }
  quantity: number
  pricing?: { unitPrice: number|null; totalPrice: number|null; currency?: string }
  sessionId?: string
}

function createInitialCoreState(): DesignCoreState {
  const defaultFaces: ModelState["faces"] = [
    { id: "front", name: "Front" },
    { id: "back", name: "Back" },
    { id: "left", name: "Left" },
    { id: "right", name: "Right" },
    { id: "top", name: "Top" },
    { id: "bottom", name: "Bottom" },
    // Internal faces
    { id: "inside_front", name: "Inside Front" },
    { id: "inside_back", name: "Inside Back" },
    { id: "inside_left", name: "Inside Left" },
    { id: "inside_right", name: "Inside Right" },
    { id: "inside_top", name: "Inside Top" },
    { id: "inside_bottom", name: "Inside Bottom" },
  ]

  const initialDimensions = { length: 200, width: 150, height: 100 }

  const canvas: CanvasState = {
    width: mmToPx(initialDimensions.length), // front face (length × height) at PX_PER_MM
    height: mmToPx(initialDimensions.height),
    backgroundColor: "#d2b48c", // Default for Kraft
  }

  const model: ModelState = {
    type: "mailer_box",
    category: "boxes",
    dimensions: initialDimensions,
    material: "cardboard-kraft",
    faces: defaultFaces,
    printCoverage: "outside",
    adhesiveStrip: "none",
    finishing: "none",
    lamination: "none",
    fluteType: "E",
    colorVariant: "one_colour",
    sizePreset: "F52",
    quantity: 30,
  }

  const camera: CameraState = {
    position: [4, 4, 4],
    target: [0, 0, 0],
    zoom: 1,
  }

  const ui: UIState = {
    // Progressive disclosure: panels open on demand from the icon rails,
    // so the editor's first screen is just the preview + product settings.
    leftSidebarOpen: false,
    rightSidebarOpen: true,
    simpleMode: false,
    gridVisible: true,
    guidesVisible: true,
    selectedFace: "front",
    viewMode: "3d",
    boxOpenState: 0, // 0 = closed, 1 = fully open
  }

  return {
    canvas,
    model,
    layers: [],
    selectedLayerIds: [],
    camera,
    activeTool: "select",
    ui,
    lifecycleStatus: "DRAFT" as const,
  }
}

function wrapWithHistory(core: DesignCoreState): HistoryState<DesignCoreState> {
  return {
    past: [],
    present: core,
    future: [],
  }
}

export interface DesignStore extends DesignState {
  // Actions
  setActiveTool: (tool: ToolType) => void
  setSelectedFace: (faceId: FaceId) => void
  setCameraZoom: (zoom: number) => void
  toggleGrid: () => void
  toggleGuides: () => void
  setLeftSidebarOpen: (open: boolean) => void
  setSimpleMode: (value: boolean) => void
  setRightSidebarOpen: (open: boolean) => void
  setViewMode: (mode: "2d" | "3d" | "dieline" | "wall") => void
  setBoxOpenState: (value: number) => void
  toggleBoxOpen: () => void
  addLayer: (partial: Partial<Layer>) => string
  updateLayer: (id: string, updater: (layer: Layer) => Layer) => void
  beginLayerGesture: (id: string, stop?: () => void) => void
  previewLayerGesture: (id: string, updater: (layer: Layer) => Layer) => void
  finishLayerGesture: (cancel?: boolean) => void
  removeLayer: (id: string) => void
  clearLayers: () => void
  setSelectedLayers: (ids: string[]) => void
  reorderLayers: (idsInOrder: string[]) => void
  applyCoreState: (updater: (core: DesignCoreState) => DesignCoreState) => void
  initFromEditorConfig: (config: EditorConfigLike, options?: {preserveHistory?:boolean;transform?:(core:DesignCoreState)=>DesignCoreState}) => void
  undo: () => void
  redo: () => void
  resetHistory: () => void
  // Lifecycle actions
  setLifecycleStatus: (status: DesignLifecycleStatus) => void
  setDesignId: (id: string | undefined) => void
  isReadOnly: () => boolean
  submitDesign: (designId: string) => Promise<any>
  recallDesign: (designId: string) => Promise<any>
}

export const useDesignStore = create<DesignStore>((set, get) => {
  const initialCore = createInitialCoreState()
  const initialHistory = wrapWithHistory(initialCore)

  // Live workspace prefs (viewMode, panels, guides) must survive any state
  // replacement that rebuilds history.present.ui back over the top-level `ui`
  // (M7-C) — otherwise e.g. setSelectedFace or a history push silently reverts
  // the chosen view mode and unmounts the 2D canvas.
  const withPreservedLiveUi = (core: DesignCoreState, liveUi: UIState): UIState => ({
    ...core.ui,
    viewMode: liveUi.viewMode,
    gridVisible: liveUi.gridVisible,
    guidesVisible: liveUi.guidesVisible,
    leftSidebarOpen: liveUi.leftSidebarOpen,
    rightSidebarOpen: liveUi.rightSidebarOpen,
    simpleMode: liveUi.simpleMode,
  })

  // Transaction metadata is ephemeral: never saved in design JSON/history.
  let gesture: {id:string; before:DesignCoreState; stop?:()=>void}|undefined
  let finishingGesture=false
  const finishLayerGesture = (cancel=false) => {
    const active=gesture
    if(!active||finishingGesture)return
    // Capture the final Fabric transform while previews still belong to this
    // transaction. The re-entry guard prevents its modified event committing twice.
    finishingGesture=true
    try{active.stop?.()}finally{gesture=undefined;finishingGesture=false}
    set(state=>{
      const changed=JSON.stringify(active.before.layers)!==JSON.stringify(state.history.present.layers)
      if(cancel||!changed){
        const core={...state.history.present,layers:active.before.layers}
        return {...core,ui:withPreservedLiveUi(core,state.ui),history:{...state.history,present:core}}
      }
      return {history:{past:[...state.history.past,active.before],present:state.history.present,future:[]}}
    })
  }

  const pushToHistory = (nextCore: DesignCoreState) => {
    finishLayerGesture()
    set((state) => {
      // Revision boundary for restored dieline snapshots: a geometry-input
      // edit committed here invalidates the stored-snapshot carrier, so
      // the edited design resolves fresh geometry and a later change back
      // cannot resurrect the old snapshot. Undo/redo bypass this commit
      // and restore carriers with their revisions verbatim.
      const committed = invalidateStaleStoredSnapshot(state.history.present, nextCore)
      return {
        history: {
          past: [...state.history.past, state.history.present],
          present: committed,
          future: [],
        },
        ...committed,
        // Zustand merges partial state: omission must explicitly clear this key.
        storedDielineSnapshot: committed.storedDielineSnapshot,
        ui: withPreservedLiveUi(committed, state.ui),
      }
    })
  }

  return {
    ...initialCore,
    history: initialHistory,

    setActiveTool: (tool) => {
      set((state) => ({
        activeTool: tool,
        history: state.history,
      }))
    },

    setSelectedFace: (faceId) => {
      finishLayerGesture()
      set((state) => {
        const core = state.history.present

        // Canvas sized from the canonical face-panel mapping (§7) via mmToPx
        const panel = facePanel(core.model.dimensions, faceId)
        const canvasWidth = mmToPx(panel.w)
        const canvasHeight = mmToPx(panel.h)

        const nextCore: DesignCoreState = {
          ...core,
          canvas: {
            ...core.canvas,
            width: canvasWidth,
            height: canvasHeight,
          },
          ui: { ...core.ui, selectedFace: faceId },
        }

        return {
          ...state,
          canvas: nextCore.canvas,
          ui: withPreservedLiveUi(nextCore, state.ui),
          history: {
            past: [...state.history.past, state.history.present],
            present: nextCore,
            future: [],
          },
        }
      })
    },

    setCameraZoom: (zoom) => {
      set((state) => ({
        camera: { ...state.camera, zoom },
        history: state.history,
      }))
    },

    toggleGrid: () => {
      set((state) => ({
        ui: { ...state.ui, gridVisible: !state.ui.gridVisible },
        history: state.history,
      }))
    },

    toggleGuides: () => {
      set((state) => ({
        ui: { ...state.ui, guidesVisible: !state.ui.guidesVisible },
        history: state.history,
      }))
    },

    setLeftSidebarOpen: (open) => {
      set((state) => ({
        ui: { ...state.ui, leftSidebarOpen: open },
        history: state.history,
      }))
    },

    setSimpleMode: (value) => {
      set((state) => ({
        ui: { ...state.ui, simpleMode: value },
        history: state.history,
      }))
    },

    setRightSidebarOpen: (open) => {
      set((state) => ({
        ui: { ...state.ui, rightSidebarOpen: open },
        history: state.history,
      }))
    },

    setViewMode: (mode) => {
      finishLayerGesture()
      set((state) => ({
        ui: { ...state.ui, viewMode: mode },
        history: state.history,
      }))
    },

    setBoxOpenState: (value) => {
      set((state) => ({
        ui: { ...state.ui, boxOpenState: Math.max(0, Math.min(1, value)) },
        history: state.history,
      }))
    },

    toggleBoxOpen: () => {
      set((state) => ({
        ui: { ...state.ui, boxOpenState: state.ui.boxOpenState > 0.5 ? 0 : 1 },
        history: state.history,
      }))
    },

    addLayer: (partial) => {
      finishLayerGesture()
      const id = partial.id ?? nanoid()
      const core = get().history.present
      const faceId: FaceId = partial.faceId ?? core.ui.selectedFace

      const base: Layer = {
        id,
        type: partial.type ?? "text",
        name: partial.name ?? "Layer",
        visible: partial.visible ?? true,
        locked: partial.locked ?? false,
        opacity: partial.opacity ?? 1,
        blendMode: partial.blendMode ?? "normal",
        position: partial.position ?? { x: core.canvas.width / 2, y: core.canvas.height / 2 },
        rotation: partial.rotation ?? 0,
        scale: partial.scale ?? { x: 1, y: 1 },
        faceId,
        textProperties: partial.textProperties,
        imageProperties: partial.imageProperties,
        shapeProperties: partial.shapeProperties,
      }

      const nextCore: DesignCoreState = {
        ...core,
        layers: [...core.layers, base],
        selectedLayerIds: [id],
      }

      pushToHistory(nextCore)
      return id
    },

    beginLayerGesture: (id, stop) => {
      finishLayerGesture()
      const state=get()
      if(!state.layers.some(layer=>layer.id===id))return
      gesture={id,before:{...state.history.present,selectedLayerIds:state.selectedLayerIds,ui:{...state.history.present.ui,...state.ui}},stop}
    },
    previewLayerGesture: (id, updater) => {
      if(gesture?.id!==id){get().updateLayer(id,updater);return}
      set(state=>{
        const core={...state.history.present,layers:state.layers.map(layer=>layer.id===id?updater(layer):layer),selectedLayerIds:state.selectedLayerIds}
        return {...core,ui:withPreservedLiveUi(core,state.ui),history:{...state.history,present:core}}
      })
    },
    finishLayerGesture,

    updateLayer: (id, updater) => {
      finishLayerGesture()
      const core = get().history.present
      const nextLayers = core.layers.map((layer) => (layer.id === id ? updater(layer) : layer))
      const nextCore: DesignCoreState = {
        ...core,
        layers: nextLayers,
        // Selection is live UI state and may be newer than history.present.
        // Keep it during an edit so Fabric does not cancel an active drag.
        selectedLayerIds: get().selectedLayerIds,
      }
      pushToHistory(nextCore)
    },

    removeLayer: (id) => {
      finishLayerGesture()
      const core = get().history.present
      const nextLayers = core.layers.filter((layer) => layer.id !== id)
      const nextSelected = core.selectedLayerIds.filter((lid) => lid !== id)
      const nextCore: DesignCoreState = {
        ...core,
        layers: nextLayers,
        selectedLayerIds: nextSelected,
      }
      pushToHistory(nextCore)
    },

    clearLayers: () => {
      finishLayerGesture()
      const core = get().history.present
      const nextCore: DesignCoreState = { ...core, layers: [], selectedLayerIds: [] }
      pushToHistory(nextCore)
    },

    setSelectedLayers: (ids) => {
      if(JSON.stringify(ids)!==JSON.stringify(get().selectedLayerIds))finishLayerGesture()
      set((state) => ({
        selectedLayerIds: ids,
        history: state.history,
      }))
    },

    reorderLayers: (idsInOrder) => {
      finishLayerGesture()
      const core = get().history.present
      const layerById = new Map(core.layers.map((l) => [l.id, l]))
      const nextLayers: Layer[] = []
      idsInOrder.forEach((id) => {
        const layer = layerById.get(id)
        if (layer) nextLayers.push(layer)
      })
      const nextCore: DesignCoreState = {
        ...core,
        layers: nextLayers,
      }
      pushToHistory(nextCore)
    },

    applyCoreState: (updater) => {
      finishLayerGesture()
      const core = get().history.present
      let nextCore = updater(core)
      nextCore = {...nextCore, model:withPrintCoverageFaces(nextCore.model, nextCore.layers)}
      // Flat-sheet canvas resync — business card only. Dimension edits
      // arrive through applyCoreState (right-sidebar inputs), and a
      // two-face sheet's canvas must track the edited face or artwork
      // stops mapping 1:1 onto it. This is deliberately scoped to
      // products whose face list is exactly {front, back}: box products
      // (mailer included) keep the baseline behavior exactly, so session
      // restore / reopen flows that replace dimensions cannot gain a new
      // canvas update from this code. The canvas-equality guard makes
      // repeat calls no-ops — no new canvas object is created when the
      // extent already matches.
      const prevDims = core.model.dimensions
      const nextDims = nextCore.model.dimensions
      if (
        isTwoFaceSheet(nextCore.model.faces) &&
        (prevDims.length !== nextDims.length ||
          prevDims.width !== nextDims.width ||
          prevDims.height !== nextDims.height)
      ) {
        const panel = facePanel(nextDims, nextCore.ui.selectedFace)
        const width = mmToPx(panel.w)
        const height = mmToPx(panel.h)
        if (nextCore.canvas.width !== width || nextCore.canvas.height !== height) {
          nextCore = { ...nextCore, canvas: { ...nextCore.canvas, width, height } }
        }
      }
      // M7-C: the view mode is a live client preference — never let a state
      // replacement (session restore, template load, editor re-init) revert it.
      nextCore = { ...nextCore, ui: { ...nextCore.ui, viewMode: get().ui.viewMode } }
      // M7-C: migrate legacy designs — scenes persist one flat layer list, so any
      // layer without a faceId belongs to the default (front) face.
      if (nextCore.layers.some((l) => !l.faceId)) {
        nextCore = {
          ...nextCore,
          layers: nextCore.layers.map((l) =>
            l.faceId ? l : { ...l, faceId: "front" as const }
          ),
        }
      }
      pushToHistory(nextCore)
    },

    initFromEditorConfig: (config, options) => {
      finishLayerGesture()
      const current = get().history.present
      const dims = config.variant.dimensions
      const length = Number(dims.length) || 200
      const width = Number(dims.width) || 150
      const height = Number(dims.height) || 100

      // Faces depend on print coverage — outside faces always, inside when 2-sided.
      const outsideIds: FaceId[] = ["front", "back", "left", "right", "top", "bottom"]
      const insideIds: FaceId[] = ["inside_front", "inside_back", "inside_left", "inside_right", "inside_top", "inside_bottom"]
      const DEFAULT_OUTSIDE: Record<string, string> = {
        front: "Front", back: "Back", left: "Left", right: "Right", top: "Top", bottom: "Bottom",
      }
      const DEFAULT_INSIDE: Record<string, string> = {
        inside_front: "Inside Front", inside_back: "Inside Back", inside_left: "Inside Left",
        inside_right: "Inside Right", inside_top: "Inside Top", inside_bottom: "Inside Bottom",
      }
      const structureFaces = config.product.structure?.faces

      // M7: when the backend supplies real ProductStructure faces, use them as
      // the source of truth (labels + geometry); fall back to canonical defaults.
      const resolveFace = (id: FaceId): Face => {
        const s = structureFaces?.[id]
        return s
          ? { id, name: s.label, width: s.width, height: s.height, depth: s.depth }
          : { id, name: DEFAULT_OUTSIDE[id] ?? DEFAULT_INSIDE[id] ?? id }
      }

      const outsideFaces = outsideIds
        .filter((id) => !structureFaces || structureFaces[id])
        .map((id) => resolveFace(id))
      const insideFaces = insideIds
        .filter((id) => !structureFaces || structureFaces[id])
        .map((id) => resolveFace(id))
      const faces = (config.variant.printSides >= 2 ? [...outsideFaces, ...insideFaces] : outsideFaces)

      // Canvas sized for the front face (length × height) via the canonical factor
      const rawType = canonicalEditorType(config.product.editorType || config.product.boxType || config.product.type || "mailer_box")
      const modelType = rawType as ModelState["type"]
      const canvas: CanvasState = {
        width: mmToPx(length),
        height: mmToPx(height),
        backgroundColor: config.material.hex || "#d2b48c",
      }

      const catalogue=getCatalogueProduct(modelType)
      const policy=productConfiguration(modelType,config.product.candidateMaterials??CATALOGUE_CANDIDATE_MATERIALS[modelType]??[])
      const candidate=policy.materials.includes(config.material.code)?config.material.code:policy.materials[0]
      const model: ModelState = {
        ...current.model,
        type: modelType,
        category: (catalogue?.category??"boxes") as ModelState["category"],
        dimensions: { length, width, height },
        // Batch T30: a new product/preset starts from
        // the mapping's stated thickness assumption; an
        // entered thickness never carries across
        // products.
        thickness: undefined,
        material: policy.boardStock?(config.material.code || "cardboard-kraft"):(candidate??config.material.code),
        boardSpecification:policy.boardStock?current.model.boardSpecification:undefined,
        printCoverage:config.variant.printSides>=2?"both":"outside",
        // New preset initialization reflects its actual print mode. Session
        // restoration uses applyCoreState and retains explicit saved requests.
        ...(presetColourVariant(config.variant.printMode) ? {colorVariant:presetColourVariant(config.variant.printMode)!} : {}),
        carrierHandle:modelType==='paper_bag'?(['none','twisted_paper','cotton_ropes','ribbon'].includes(config.product.defaultHandle??'')?config.product.defaultHandle:'none') as ModelState['carrierHandle']:undefined,
        carrierHandleCandidates:modelType==='paper_bag'?config.product.candidateHandles:undefined,
        materialSpecification:!policy.boardStock&&candidate?{version:1,productType:modelType,code:candidate,status:"requested",supplierConfirmed:false}:undefined,
        faces,
        quantity: config.quantity,
      }

      let nextCore: DesignCoreState = {
        ...current,
        storedDielineSnapshot: undefined,
        canvas,
        model,
        ui: { ...current.ui, selectedFace: "front", viewMode: get().ui.viewMode },
        product: {
          id: config.product.id,
          slug: config.product.slug,
          name: config.product.name,
          type: config.product.type,
          boxType: config.product.boxType,
          ...(config.product.dieline ? { dieline: config.product.dieline } : {}),
          ...(config.product.prepress ? { prepress: config.product.prepress } : {}),
          ...(config.product.support ? { support: config.product.support } : {}),
          ...(config.product.supportReason ? { supportReason: config.product.supportReason } : {}),
        },
        structureType: config.product.structure?.type,
        zones: config.product.structure?.zones,
        productConfig: {
          selectedSize: config.variant.sizeCode ?? undefined,
          selectedMaterial: model.material,
          selectedFinish: config.variant.finish !== "none" ? config.variant.finish : undefined,
          quantity: config.quantity,
          variantId: config.variant.id,
          sku: config.variant.sku,
        },
        ...(config.sessionId && { sessionId: config.sessionId }),
        lifecycleStatus: "DRAFT" as const,
        manifestMetadata: undefined,
      }

      if(options?.transform)nextCore=options.transform(nextCore)
      // A picker change is undoable; first entry still starts a clean history.
      if(options?.preserveHistory){get().applyCoreState(()=>nextCore);return}
      // Reset history so the EditorConfig init becomes the clean baseline
      set({
        ...nextCore,
        storedDielineSnapshot: nextCore.storedDielineSnapshot,
        history: { past: [], present: nextCore, future: [] },
      })
    },

    undo: () => {
      finishLayerGesture()
      set((state) => {
        const { past, present, future } = state.history
        if (past.length === 0) return state
        const previous = past[past.length - 1]
        const newPast = past.slice(0, past.length - 1)
        return {
          ...state,
          ...previous,
          storedDielineSnapshot: previous.storedDielineSnapshot,
          ui: withPreservedLiveUi(previous,state.ui),
          history: {
            past: newPast,
            present: previous,
            future: [present, ...future],
          },
        }
      })
    },

    redo: () => {
      finishLayerGesture()
      set((state) => {
        const { past, present, future } = state.history
        if (future.length === 0) return state
        const next = future[0]
        const newFuture = future.slice(1)
        return {
          ...state,
          ...next,
          storedDielineSnapshot: next.storedDielineSnapshot,
          ui: withPreservedLiveUi(next,state.ui),
          history: {
            past: [...past, present],
            present: next,
            future: newFuture,
          },
        }
      })
    },

    resetHistory: () => {
      const core = createInitialCoreState()
      return {
        ...core,
        history: wrapWithHistory(core),
      }
    },

    setLifecycleStatus: (status) => {
      set((state) => ({
        lifecycleStatus: status,
      }))
    },

    setDesignId: (id) => {
      set((state) => ({
        designId: id,
      }))
    },

    isReadOnly: () => {
      const state = get()
      // Design is read-only if it's not in DRAFT status
      return state.lifecycleStatus !== "DRAFT"
    },

    submitDesign: async (designId: string) => {
      try {
        // Real backend via the shared client (auth + refresh + /api base);
        // the previous relative fetch hit the Next.js origin, where no
        // /api/designs routes exist, and read the wrong localStorage key.
        const { designsApi } = await import("@/lib/api/designs")
        const res = await designsApi.submit(designId)
        const data = (res as any).data
        set({
          lifecycleStatus: data.lifecycleStatus,
        })

        return data
      } catch (error) {
        console.error("Submit design error:", error)
        throw error
      }
    },

    recallDesign: async (designId: string) => {
      try {
        const { designsApi } = await import("@/lib/api/designs")
        const res = await designsApi.recall(designId)
        const data = (res as any).data
        set({
          lifecycleStatus: data.lifecycleStatus,
        })

        return data
      } catch (error) {
        console.error("Recall design error:", error)
        throw error
      }
    },
  }
})


