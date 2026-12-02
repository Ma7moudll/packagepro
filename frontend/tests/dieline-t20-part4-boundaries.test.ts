// Batch T20 Part 4 — boundary tests for the T19 Part 3
// recorded fields, at the exact limits, plus the
// checks.ts restatement exercised directly.
//
// (a) footprint bodyHeight: the option range is
// [0, 200] — exactly 200 is accepted, just above is
// rejected.
// (b) strip rollLength: the option range is
// [0, 100000] — exactly 100000 is accepted, just above
// is rejected.
// (c) the checks.ts restatement that a recorded
// rollLength must hold at least one segment: the
// generator guard can never produce such a dieline, so
// this test builds one by hand and passes it directly
// to checkDieline — only the checker can catch it.

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateDieline, checkDieline } from "../lib/dieline-gen/index.ts"
import type { Dieline } from "../lib/dieline-gen/index.ts"

test("footprint: bodyHeight exactly 200 is accepted", () => {
  const d = generateDieline("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 200 })
  assert.equal(d.options.bodyHeight, 200)
  assert.deepEqual(checkDieline(d).failures, [])
})

test("footprint: bodyHeight just above 200 is rejected", () => {
  assert.throws(
    () => generateDieline("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 200.5 }),
    /bodyHeight must be between 0 and 200 mm \(got 200.5\)/,
  )
})

test("strip: rollLength exactly 100000 is accepted", () => {
  const d = generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 100000 })
  assert.equal(d.options.rollLength, 100000)
  assert.deepEqual(checkDieline(d).failures, [])
})

test("strip: rollLength just above 100000 is rejected", () => {
  assert.throws(
    () => generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 100000.5 }),
    /rollLength must be between 0 and 100000 mm \(got 100000.5\)/,
  )
})

test("checks: a hand-built dieline with a recorded rollLength shorter than its segment fails the restatement", () => {
  const good = generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 50000 })
  assert.deepEqual(checkDieline(good).failures, [])
  // hand-built: the same dieline, with the recorded
  // roll length edited below the segment length — the
  // generator guard would have thrown, so this state
  // can only arrive by hand
  const doctored: Dieline = { ...good, options: { ...good.options, rollLength: 500 } }
  const failures = checkDieline(doctored).failures
  assert.ok(
    failures.some((f) => f === "strip: recorded rollLength 500 mm is shorter than the segment length 1000 mm"),
    `expected the rollLength restatement failure, got: ${JSON.stringify(failures)}`,
  )
  // control: a hand-built dieline whose recorded roll
  // holds exactly one segment stays clean
  const oneSegment: Dieline = { ...good, options: { ...good.options, rollLength: 1000 } }
  assert.deepEqual(checkDieline(oneSegment).failures, [])
})
