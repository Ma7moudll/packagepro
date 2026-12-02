// Batch T18 — sewn drawstring bag: a FLAT CUT PATTERN,
// not a production dieline. Two identical fabric pieces
// are cut, sewn along the sides and bottom, and the top
// strip of each piece (the casing) folds to the inside
// to form the drawstring channel. This pattern serves
// the cotton, recycled mesh and muslin drawstring bags
// of the catalogue (T15 coverage: classed "not
// representable" there because the library had no sewn
// construction).
//
// Spec contract for this type (the flat-pattern
// contract, stated here): length is the FINISHED bag
// width and width is the FINISHED bag height; height is
// the nominal fabric thickness, which must equal
// thickness (validateSpec enforces it for this type).
// The catalogue writes these bags as width x middle x
// height; the middle field is not a pattern dimension
// and is not used — a catalogue row maps as length =
// catalogue width, width = catalogue height, height =
// thickness = a nominal fabric thickness.
//
// Geometry, restated in checks.ts: each piece is a
// casing panel (kind "flap") over a body panel, joined
// by one valley fold across the full piece width at the
// casing's lower edge. Piece width = finished width +
// 2 x seamAllowance (both side seams); body panel
// height = finished height + seamAllowance (the bottom
// seam); piece height = casingHeight + body height.
// The two pieces sit in a row with layoutGap between
// them; the gap must be positive — at 0 the pieces
// would share edges the fold-completeness check reads
// as missing folds, and separate cut pieces must not
// touch in the layout. Stated parameters: seamAllowance (default 10),
// casingHeight (default 25), layoutGap (default 10) —
// the catalogue states none of them. No manufacturing
// claims: seam strength, fabric behaviour and the
// drawstring itself are not modelled.

import type { BoxSpec, Dieline, DielineOptions } from "./types.ts"
import { finalize, fold, rectPanel } from "./build.ts"

export function generateSewnbag(spec: BoxSpec, options: DielineOptions): Dieline {
  const { length: L, width: B } = spec
  const a = options.seamAllowance
  const c = options.casingHeight
  const gap = options.layoutGap
  if (c >= B) {
    throw new RangeError(`casingHeight ${c} mm must be less than the finished bag height ${B} mm (the casing folds to the inside of the body and must fit within it)`)
  }
  if (gap <= 0) {
    throw new RangeError(`layoutGap must be greater than 0 mm for a sewn bag (the two cut pieces are separate pieces and must not touch; got ${gap})`)
  }
  const pieceW = L + 2 * a
  const bodyH = B + a
  const piece2X = pieceW + gap
  const panels = [
    rectPanel("casing-1", "CASING 1", "flap", 0, 0, pieceW, c),
    rectPanel("body-1", "BODY 1", "panel", 0, c, pieceW, bodyH),
    rectPanel("casing-2", "CASING 2", "flap", piece2X, 0, pieceW, c),
    rectPanel("body-2", "BODY 2", "panel", piece2X, c, pieceW, bodyH),
  ]
  const folds = [
    fold(0, c, pieceW, c, "valley", "casing-1", "body-1"),
    fold(piece2X, c, piece2X + pieceW, c, "valley", "casing-2", "body-2"),
  ]
  return finalize({
    type: "sewnbag",
    spec,
    options,
    panels,
    folds,
    features: [],
    styleNote:
      "Sewn drawstring bag prototype: a flat cut pattern of two identical pieces (casing strip over body, one fold per piece), not a production dieline. Length is the finished bag width and width the finished bag height; height is the nominal fabric thickness and equals thickness by this type's stated spec contract. Seam allowance, casing height and layout gap are stated parameters. No manufacturing claims.",
  })
}
