"use client"

/**
 * T202m (a) — the catalogue's single shared preview renderer.
 *
 * ONE offscreen react-three-fiber Canvas serves every catalogue
 * card on the page: cards never mount their own WebGL context
 * (browsers cap live contexts at ~8–16, and the catalogue lists
 * up to 55 products). Each card asks requestPreviewStill() for a
 * still of its product; jobs run one at a time through this
 * renderer, which mounts the EDITOR'S OWN box model
 * (getBoxModel from components/design-editor/models/BoxModels —
 * the same component DesignCanvas3D renders) at the product's
 * catalogue default dimensions in its kraft material, under the
 * editor's base light rig and camera formula, captures one frame
 * to a PNG data URL, and caches it by product/dimensions/material.
 *
 * The scene rig mirrors DesignCanvas3D's non-environment path
 * (the path the editor itself uses for a mailer with no board
 * specification): flat #f8f8f8 background, AgX tone mapping,
 * ambient 0.3, key 1.1, fill 0.4, rim 0.35, hemisphere 0.4,
 * ContactShadows, camera distance max(1.6, maxDim*2.4+0.9) at
 * fov 38, framed on the editor's productCameraTargetHeight.
 * BoardStudioEnvironment is not mounted (it is the editor's
 * board-specification path, not the base rig).
 *
 * If WebGL is unavailable or a job times out, the request
 * resolves null and the card keeps its honest placeholder —
 * a still is never faked.
 */
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useCallback, useEffect, useRef, useState } from "react"
import * as THREE from "three"
import { previewStillKey } from "@/lib/preview/product-preview"
import {
  PreviewLights,
  PreviewModel,
  previewCameraPosition,
  previewTargetY,
  type RenderDecision,
} from "./PreviewScene"

interface StillJob {
  key: string
  decision: RenderDecision
  startedAt: number
}

/** Measured by the renderer; also exposed on window for rigs. */
export const previewMetrics = {
  contextsCreated: 0,
  rendersCompleted: 0,
  cacheHits: 0,
  renderTimesMs: [] as number[],
}

const stillCache = new Map<string, string>()
const queuedKeys = new Set<string>()
const waiters = new Map<string, Array<(url: string | null) => void>>()
const jobQueue: StillJob[] = []
let pumpJobs: (() => void) | null = null

/**
 * A request's last-resort ceiling. It is deliberately NOT the
 * mechanism that moves the queue: jobs are processed strictly in
 * order, and an ACTIVE job that never produces a frame is failed
 * by the renderer's watchdog (ACTIVE_JOB_TIMEOUT_MS below), so
 * the queue always drains. The ceiling only guards a renderer
 * that never mounts. (First rig run, T202m: a 20s ceiling that
 * started at ENQUEUE time fired while jobs were still queued
 * behind earlier renders — cards fell back to placeholders even
 * though their stills completed seconds later. Queue wait is
 * not a failure.)
 */
const REQUEST_TIMEOUT_MS = 180_000

/** An active job that produces no captured frame in this window
 *  is failed (its card keeps the honest placeholder) and the
 *  queue moves on — one broken model can never stall the page. */
export const ACTIVE_JOB_TIMEOUT_MS = 30_000

export function requestPreviewStill(decision: RenderDecision): Promise<string | null> {
  const key = previewStillKey(decision)
  const hit = stillCache.get(key)
  if (hit) {
    previewMetrics.cacheHits += 1
    return Promise.resolve(hit)
  }
  return new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), REQUEST_TIMEOUT_MS)
    const list = waiters.get(key) ?? []
    list.push((url) => {
      clearTimeout(timer)
      resolve(url)
    })
    waiters.set(key, list)
    if (!queuedKeys.has(key)) {
      queuedKeys.add(key)
      jobQueue.push({ key, decision, startedAt: 0 })
    }
    pumpJobs?.()
  })
}

function CaptureBridge({
  job,
  onCapture,
}: {
  job: StillJob
  onCapture: (url: string) => void
}) {
  const { gl, invalidate } = useThree()
  const frames = useRef(0)
  const done = useRef(false)

  useEffect(() => {
    frames.current = 0
    done.current = false
    invalidate()
  }, [job.key, invalidate])

  useFrame(() => {
    if (done.current) return
    frames.current += 1
    if (frames.current >= 3) {
      done.current = true
      onCapture(gl.domElement.toDataURL("image/png"))
      return
    }
    invalidate()
  })
  return null
}

function CameraRig({ decision }: { decision: RenderDecision }) {
  const { camera } = useThree()
  useEffect(() => {
    const [x, y, z] = previewCameraPosition(decision)
    camera.position.set(x, y, z)
    camera.lookAt(0, previewTargetY(decision), 0)
    camera.updateProjectionMatrix()
  }, [camera, decision])
  return null
}

export function PreviewStillRenderer() {
  const [job, setJob] = useState<StillJob | null>(null)
  const activeRef = useRef<StillJob | null>(null)

  const pump = useCallback(() => {
    if (activeRef.current) return
    const next = jobQueue.shift()
    if (!next) return
    // Render time is measured from ACTIVATION, never from
    // enqueue: queue wait is not render time.
    next.startedAt = performance.now()
    activeRef.current = next
    setJob(next)
  }, [])

  useEffect(() => {
    pumpJobs = pump
    pump()
    return () => {
      if (pumpJobs === pump) pumpJobs = null
    }
  }, [pump])

  const finishJob = useCallback(
    (url: string | null) => {
      const finished = activeRef.current
      if (finished) {
        if (url) {
          previewMetrics.rendersCompleted += 1
          previewMetrics.renderTimesMs.push(
            Math.round(performance.now() - finished.startedAt),
          )
          stillCache.set(finished.key, url)
        }
        const list = waiters.get(finished.key) ?? []
        waiters.delete(finished.key)
        queuedKeys.delete(finished.key)
        list.forEach((resolve) => resolve(url))
      }
      activeRef.current = null
      setJob(null)
      // Next job on the following tick so the scene fully swaps.
      setTimeout(pump, 0)
    },
    [pump],
  )

  const handleCapture = useCallback(
    (url: string) => finishJob(url),
    [finishJob],
  )

  // Watchdog: an active job that never yields a captured frame
  // (a model that breaks the canvas, a dead GL context) is
  // failed after ACTIVE_JOB_TIMEOUT_MS and the queue moves on.
  useEffect(() => {
    if (!job) return
    const timer = setTimeout(() => {
      if (activeRef.current === job) finishJob(null)
    }, ACTIVE_JOB_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [job, finishJob])

  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        left: -10000,
        top: 0,
        width: 640,
        height: 400,
        pointerEvents: "none",
      }}
    >
      <Canvas
        shadows
        dpr={1}
        frameloop="demand"
        camera={{ fov: 38, near: 0.1, far: 100 }}
        gl={{
          antialias: true,
          preserveDrawingBuffer: true,
          alpha: false,
          toneMapping: THREE.AgXToneMapping,
          toneMappingExposure: 1.0,
        }}
        onCreated={() => {
          previewMetrics.contextsCreated += 1
          ;(window as any).__ppPreviewMetrics = previewMetrics
        }}
      >
        <color attach="background" args={["#f8f8f8"]} />
        <PreviewLights />
        {job && (
          <>
            <CameraRig decision={job.decision} />
            <PreviewModel decision={job.decision} />
            <CaptureBridge job={job} onCapture={handleCapture} />
          </>
        )}
      </Canvas>
    </div>
  )
}
