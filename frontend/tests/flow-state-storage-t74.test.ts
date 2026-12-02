import { test } from "node:test"
import assert from "node:assert/strict"
import {
  FLOW_STATE_KEY,
  FLOW_STATE_TTL_MS,
  saveFlowState,
  loadFlowState,
  clearFlowState,
  type FlowStateStorage,
} from "../lib/editor/flow-state-storage.ts"
import { createFlowState, validateFlowQuantity } from "../lib/editor/simple-flow.ts"

// T74 S4 — the sign-in wall's state preservation. Pins: only the
// configuration is saved (never a price, token or personal data);
// restore is one-shot and bounded by a TTL; a version mismatch or
// corrupted entry is dropped, never trusted; a restored quantity
// below the product MOQ survives as-is and is caught by the
// flow's own validation, not silently corrected.

const mailer = { id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } }
const state = {
  ...createFlowState(mailer),
  dimensions: { length: 300, width: 200, height: 100 },
  quantity: 500,
  materialCode: "egyptian-white",
  printSide: "both" as const,
  artworkNote: "logo on the lid",
}

function memoryStorage(): FlowStateStorage & { dump: () => string | null } {
  let value: string | null = null
  return {
    getItem: () => value,
    setItem: (_k, v) => { value = v },
    removeItem: () => { value = null },
    dump: () => value,
  }
}

test("save → load round-trips the configuration", () => {
  const storage = memoryStorage()
  saveFlowState(state, storage, 1_000)
  const restored = loadFlowState(storage, 2_000)
  assert.ok(restored)
  assert.equal(restored.productId, "mailer_box")
  assert.deepEqual(restored.dimensions, { length: 300, width: 200, height: 100 })
  assert.equal(restored.quantity, 500)
  assert.equal(restored.materialCode, "egyptian-white")
  assert.equal(restored.printSide, "both")
  assert.equal(restored.artworkNote, "logo on the lid")
})

test("the saved payload contains no price, token or personal data", () => {
  const storage = memoryStorage()
  saveFlowState(state, storage, 1_000)
  const raw = storage.dump() ?? ""
  for (const banned of ["price", "Price", "total", "token", "email", "EGP", "currency"]) {
    assert.ok(!raw.includes(banned), `saved state must not contain "${banned}"`)
  }
})

test("load is one-shot: a second load returns null and the entry is gone", () => {
  const storage = memoryStorage()
  saveFlowState(state, storage, 1_000)
  assert.ok(loadFlowState(storage, 2_000))
  assert.equal(loadFlowState(storage, 2_000), null)
  assert.equal(storage.dump(), null)
})

test("an entry older than the TTL is dropped, not restored", () => {
  const storage = memoryStorage()
  saveFlowState(state, storage, 1_000)
  assert.equal(loadFlowState(storage, 1_000 + FLOW_STATE_TTL_MS + 1), null)
  assert.equal(storage.dump(), null)
})

test("a version mismatch is dropped, not trusted", () => {
  const storage = memoryStorage()
  saveFlowState(state, storage, 1_000)
  const tampered = JSON.parse(storage.dump() ?? "{}")
  tampered.version = 999
  storage.setItem(FLOW_STATE_KEY, JSON.stringify(tampered))
  assert.equal(loadFlowState(storage, 2_000), null)
  assert.equal(storage.dump(), null)
})

test("corrupted or malformed entries are dropped without throwing", () => {
  const storage = memoryStorage()
  storage.setItem(FLOW_STATE_KEY, "{not json")
  assert.equal(loadFlowState(storage, 2_000), null)
  storage.setItem(FLOW_STATE_KEY, JSON.stringify({ version: 1, savedAt: 1, state: { productId: 42 } }))
  assert.equal(loadFlowState(storage, 2_000), null)
  assert.equal(loadFlowState(storage, 2_000), null) // nothing saved at all
})

test("a restored quantity below MOQ survives and is flagged by validation", () => {
  const storage = memoryStorage()
  saveFlowState({ ...state, quantity: 10 }, storage, 1_000)
  const restored = loadFlowState(storage, 2_000)
  assert.ok(restored)
  assert.equal(restored.quantity, 10) // not clamped, not corrected
  const warning = validateFlowQuantity({ ...createFlowState(mailer), ...restored })
  assert.ok(warning && /30/.test(warning.en))
})

test("clear removes the entry", () => {
  const storage = memoryStorage()
  saveFlowState(state, storage, 1_000)
  clearFlowState(storage)
  assert.equal(loadFlowState(storage, 2_000), null)
})
