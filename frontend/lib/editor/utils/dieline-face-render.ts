// Batch T29 — rendering helpers for the M7 fallback
// component's faces, split out of M7DielineFallback
// so they can be unit-tested (the component file is
// .tsx and cannot be imported by the node test
// runner).
//
// Everything here is driven by the batch T28 polygon
// flag (dielineGenPolygonFacesEnabled in
// dieline-gen-bridge.ts), passed in as `polygonOn`.
// With polygonOn false — or for a face that carries
// no points — every function reproduces the pre-T29
// behaviour exactly: faces are rectangles filled with
// the model's background colour (flaps with their own
// colour), and the SVG export emits the same <rect>
// markup it always has. The flag-off export output is
// pinned byte-for-byte by a golden hash in the T29
// tests, computed from the pre-T29 component code.
//
// With polygonOn true and a face carrying points
// (which only happens when the T28 conversion ran
// with its flag on), the face is drawn as its polygon:
// the canvas element gets a CSS clip-path in
// bounding-box percentages and the face's own colour,
// and the export emits a <polygon> with the face's
// colour.

import type { DielineConfig, DielineFace } from "./dieline-generator.ts"

// The fill a face is painted with. Pre-T29 rule:
// flaps use their own colour, other faces use the
// model's background colour. A polygon face (flag on,
// points present) always uses its own per-kind
// colour.
export function faceFillColor(face: DielineFace, backgroundColor: string, polygonOn: boolean): string {
  if (polygonOn && face.points) return face.color
  return face.isFlap ? face.color : backgroundColor
}

// The CSS clip-path that cuts the face's positioned
// box down to its polygon, as percentages of the
// bounding box (the component positions faces by the
// box, so the polygon has to be expressed relative to
// it). Undefined when the face is drawn as a plain
// rectangle.
export function faceClipPath(face: DielineFace, polygonOn: boolean): string | undefined {
  if (!polygonOn || !face.points || face.width <= 0 || face.height <= 0) return undefined
  const pts = face.points.map(
    (p) => `${((p.x - face.x) / face.width) * 100}% ${((p.y - face.y) / face.height) * 100}%`,
  )
  return `polygon(${pts.join(", ")})`
}

// Escaping (batch T32 addendum): the SVG string
// built below is inserted into pages via
// dangerouslySetInnerHTML (the simple flow and the
// template manager) and downloaded as a file from
// the M7 fallback. The values it interpolates are
// numbers (geometry) plus three strings: face.color
// and the background colour (from fixed tables and
// the canvas background setting) and face.label
// (fixed strings from the generators). All three
// pass through escapeXml regardless of source, so
// no interpolated value can close an attribute or
// an element. Ordinary values contain none of the
// escaped characters, so output for them is
// unchanged (the T29 golden hash still pins it).
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

// The SVG export for a dieline config. Moved verbatim
// from M7DielineFallback (batch T29) and parameterised
// by polygonOn; with polygonOn false the output is
// byte-identical to the pre-T29 export.
export function generateDielineSVG(dieline: DielineConfig, backgroundColor: string, polygonOn: boolean): string {
  const faces = dieline.faces.map((face) => `
    ${polygonOn && face.points ? `<polygon
      points="${face.points.map((p) => `${p.x},${p.y}`).join(" ")}"
      fill="${escapeXml(face.color)}"
      stroke="#cbd5e1"
      stroke-width="1"
    />` : `<rect
      x="${face.x}"
      y="${face.y}"
      width="${face.width}"
      height="${face.height}"
      fill="${escapeXml(face.isFlap ? face.color : backgroundColor)}"
      stroke="#cbd5e1"
      stroke-width="1"
    />`}
    <text
      x="${face.x + face.width / 2}"
      y="${face.y + face.height / 2}"
      text-anchor="middle"
      dominant-baseline="middle"
      font-size="8"
      fill="${face.isFlap ? "#94a3b8" : "#475569"}"
    >
      ${escapeXml(face.label)}
    </text>
  `).join("")

  const foldLines = dieline.foldLines.map((line) => `
    <line
      x1="${line.x1}" y1="${line.y1}"
      x2="${line.x2}" y2="${line.y2}"
      stroke="#94a3b8"
      stroke-width="1"
      stroke-dasharray="4 2"
    />
  `).join("")

  const cutLines = dieline.cutLines.map((line) => `
    <line
      x1="${line.x1}" y1="${line.y1}"
      x2="${line.x2}" y2="${line.y2}"
      stroke="#1e293b"
      stroke-width="1"
    />
  `).join("")

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg
  xmlns="http://www.w3.org/2000/svg"
  width="${dieline.width}mm"
  height="${dieline.height}mm"
  viewBox="0 0 ${dieline.width} ${dieline.height}"
>
  <rect width="100%" height="100%" fill="white"/>
  ${faces}
  ${foldLines}
  ${cutLines}
</svg>`
}
