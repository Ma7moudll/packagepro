/**
 * T217m — Comments panel honesty pins (reviewer decision on the
 * T215m study's Q3, under the standing no-fabricated-data rule).
 *
 * The editor Comments tab used to open on built-in SAMPLE
 * conversations: a hard-coded SAMPLE_COMMENTS array in
 * CommentsPanel.tsx seeded the panel's state, so every fresh design
 * appeared to carry a threaded discussion by three named people
 * (Ahmed, Sara, Mohamed) that no user ever wrote. Those samples and
 * their authors are removed. The panel keeps its real local
 * functionality (composer, reply, resolve, delete — all session-local
 * state) and, with no comments, renders the empty state that already
 * existed in the component ("No comments yet" / "لا توجد تعليقات").
 * No replacement copy was invented: every string the panel can show
 * after this change already existed in the product.
 *
 * Legs 1–4 fail on the base (the samples are present and wired as the
 * initial state). Legs 5–6 are guards that pass on the base too: they
 * pin that the fix removed only the fabricated seed — the existing
 * empty state and the real local comment functionality survive.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")

const panel = read("components/editor/collaboration/CommentsPanel.tsx")

// The fabricated identifiers exactly as they stood on the base
// (CommentsPanel.tsx lines 41–71 at 48120a69).
const SAMPLE_AUTHORS = ["Ahmed", "Sara", "Mohamed"]
const SAMPLE_CONTENTS = [
  "يجب تكبير الشعار قليلاً",
  "تم تكبيره، هل هذا مناسب؟",
  "اللون الأخضر يحتاج تعديل",
]

test("1: no SAMPLE_COMMENTS seed exists in the panel module", () => {
  assert.ok(
    !panel.includes("SAMPLE_COMMENTS"),
    "the SAMPLE_COMMENTS identifier appears nowhere in CommentsPanel.tsx",
  )
  assert.ok(
    !panel.includes("Sample comments"),
    "the demo-seed comment is gone with the data it described",
  )
})

test("2: none of the sample authors appear in the panel module", () => {
  for (const name of SAMPLE_AUTHORS) {
    assert.ok(
      !panel.includes(`"${name}"`),
      `sample author "${name}" is absent from CommentsPanel.tsx`,
    )
  }
})

test("3: none of the sample conversation contents appear in the panel module", () => {
  for (const content of SAMPLE_CONTENTS) {
    assert.ok(
      !panel.includes(content),
      `sample content "${content}" is absent from CommentsPanel.tsx`,
    )
  }
})

test("4: the comments state initialises empty (no seed is wired in)", () => {
  assert.ok(
    panel.includes("useState<Comment[]>([])"),
    "useState<Comment[]>([]) is the initial state",
  )
})

test("5 (guard): the pre-existing empty state is still the rendered fallback", () => {
  assert.ok(
    panel.includes("filteredComments.length === 0"),
    "the list still branches on the empty condition",
  )
  assert.ok(panel.includes("No comments yet"), "the existing EN empty-state string renders")
  assert.ok(panel.includes("لا توجد تعليقات"), "the existing AR empty-state string renders")
})

test("6 (guard): the real local comment functionality is untouched", () => {
  for (const fn of ["handleAddComment", "handleAddReply", "toggleResolved", "deleteComment"]) {
    assert.ok(panel.includes(fn), `${fn} is still defined and wired`)
  }
  assert.ok(panel.includes("Add a comment..."), "the composer still renders")
  assert.ok(
    panel.includes('authorName: language === "ar" ? "أنت" : "You"'),
    "new comments are still attributed to the current user, not a sample author",
  )
})
