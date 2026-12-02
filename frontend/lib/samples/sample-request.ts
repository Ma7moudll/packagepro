// Sample requests — the honest state of the feature.
//
// Sample requests are NOT OPEN: the samples page
// rendered an invented catalogue with invented
// prices and never submitted anything (T135/T135b);
// that fabricated grid has since been removed and
// the page shows the unpublished notice instead.
// The flag stays as the single source of the closed
// state for the day a real sample flow (real
// products, real prices, wired submission) exists.

export const SAMPLE_REQUESTS_OPEN = false

export function sampleRequestNotice(language: string): { title: string; description: string } {
  return language === "ar"
    ? { title: "طلب العينات غير متاح بعد", description: "لم يتم إرسال أي طلب." }
    : { title: "Sample requests are not open yet", description: "Nothing has been submitted." }
}
