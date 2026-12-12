import { prisma } from "../../lib/prisma";

/**
 * Mission Stage 5D (D9) — rework metrics: computation only.
 *
 * Every figure below names its numerator and denominator (the
 * DEFINITIONS map is returned with the numbers so an admin
 * surface can never present a rate without its definition).
 * The discipline the definitions encode:
 *
 * - CYCLES and UNITS are different measures. A cycle is a
 *   ReworkRecord row; a unit is a quantity on a row. Rates over
 *   runs use cycles; rates over production volume use units.
 *   They are never mixed in one figure.
 * - Quantities are BULK aggregates recorded by people (this
 *   system has no unit-level tracking), so a unit rate is exact
 *   only to the accuracy of those recordings — and a record
 *   whose quantity was never recorded is EXCLUDED from that
 *   quantity's sum and counted separately as incomplete data.
 *   An unknown quantity is never a silent zero.
 * - Chain-aware: each cycle is its own row linked by
 *   previousReworkId, so summing rows never double-counts a
 *   cycle; a unit reworked in two cycles is, honestly, counted
 *   in both cycles' reworked totals (it WAS reworked twice) —
 *   the per-run affected rate therefore uses the FIRST cycle's
 *   defective quantity per run where a per-run unit figure is
 *   needed, and the raw sums are labelled as cycle sums.
 * - A metric whose denominator is zero is reported as null with
 *   its definition, never as 0 or 100%.
 *
 * This module reads rework/production rows only. It writes
 * nothing and touches no money: fault attribution
 * (proposedResponsibleParty) is not even read here beyond a
 * grouping the report defines — money consequences of rework
 * belong to a future settlements stage that does not exist.
 */

export const REWORK_METRIC_DEFINITIONS = {
  totalRuns:
    "Denominator for run-level rates: every production run in scope.",
  runsNeedingRework:
    "Distinct production runs with at least one rework record.",
  runReworkRate:
    "runsNeedingRework / totalRuns — the share of RUNS that needed rework at least once (a cycle measure, not a unit measure).",
  reworkRecordCount:
    "Total rework cycles (rows). A run reworked twice contributes two cycles.",
  totalAffectedQuantity:
    "Sum over cycles of the defective quantity (the 5C affectedQuantity where the defective quantity was not separately recorded). Cycles with neither recorded are excluded and counted in incompleteQuantityRecords.",
  totalReworkedQuantity:
    "Sum over cycles of the quantity actually reworked, where recorded.",
  totalAcceptedAfterReworkQuantity:
    "Sum over cycles of the quantity accepted at the re-inspection decision, where recorded.",
  reinspectionCount:
    "Cycles whose re-inspection was created (reinspectionId set).",
  firstReinspectionSuccessRate:
    "Cycles closed CLOSED_ACCEPTED / cycles that reached a re-inspection decision (CLOSED_ACCEPTED + CLOSED_REJECTED + REOPENED) — each record has at most one re-inspection, so a closure is always a FIRST-re-inspection outcome for its cycle.",
  perVendor:
    "Grouped by the production run's vendor: runsNeedingRework and runReworkRate computed within that vendor's runs only.",
  perDefectType:
    "Grouped by the defect type recorded on the originating decision ('unspecified' where none was recorded): cycle counts and affected-quantity sums.",
} as const;

const rate = (numerator: number, denominator: number): number | null =>
  denominator > 0 ? numerator / denominator : null;

export async function computeReworkMetrics(
  db: any = prisma,
  filter: { vendorId?: string } = {},
): Promise<any> {
  const productions = await db.production.findMany({
    where: filter.vendorId ? { vendorId: filter.vendorId } : {},
    select: { id: true, vendorId: true },
  });
  const productionIds = new Set(productions.map((p: any) => p.id));
  const vendorByProduction = new Map(
    productions.map((p: any) => [p.id, p.vendorId]),
  );
  const allRecords = await db.reworkRecord.findMany({
    orderBy: { createdAt: "asc" },
  });
  const records = allRecords.filter((r: any) =>
    productionIds.has(r.productionId),
  );

  const affectedOf = (r: any) => r.defectiveQuantity ?? r.affectedQuantity;
  const sumKnown = (
    rows: any[],
    pick: (r: any) => number | null | undefined,
  ) => {
    let sum = 0;
    let known = 0;
    for (const row of rows) {
      const value = pick(row);
      if (value !== null && value !== undefined) {
        sum += value;
        known++;
      }
    }
    return { sum, known, unknown: rows.length - known };
  };

  const runsNeedingRework = new Set(records.map((r: any) => r.productionId));
  const decided = records.filter((r: any) =>
    ["CLOSED_ACCEPTED", "CLOSED_REJECTED", "REOPENED"].includes(r.status),
  );
  const accepted = records.filter(
    (r: any) => r.status === "CLOSED_ACCEPTED",
  );

  const affected = sumKnown(records, affectedOf);
  const reworked = sumKnown(records, (r: any) => r.reworkedQuantity);
  const acceptedQty = sumKnown(records, (r: any) => r.acceptedQuantity);

  const group = (
    rows: any[],
    keyOf: (r: any) => string,
  ): Map<string, any[]> => {
    const out = new Map<string, any[]>();
    for (const row of rows) {
      const key = keyOf(row);
      if (!out.has(key)) out.set(key, []);
      out.get(key)!.push(row);
    }
    return out;
  };

  const perVendor: Record<string, any> = {};
  const runsByVendor = group(productions, (p: any) => p.vendorId);
  const recordsByVendor = group(
    records,
    (r: any): string => String(vendorByProduction.get(r.productionId) ?? "unknown"),
  );
  for (const [vendorId, vendorRuns] of runsByVendor) {
    const vendorRecords = recordsByVendor.get(vendorId) ?? [];
    const vendorRunsNeeding = new Set(
      vendorRecords.map((r: any) => r.productionId),
    );
    perVendor[vendorId] = {
      totalRuns: vendorRuns.length,
      runsNeedingRework: vendorRunsNeeding.size,
      runReworkRate: rate(vendorRunsNeeding.size, vendorRuns.length),
      reworkRecordCount: vendorRecords.length,
    };
  }

  const perDefectType: Record<string, any> = {};
  for (const [defectType, rows] of group(
    records,
    (r: any) => r.defectType ?? "unspecified",
  )) {
    const sums = sumKnown(rows, affectedOf);
    perDefectType[defectType] = {
      reworkRecordCount: rows.length,
      totalAffectedQuantity: sums.sum,
      incompleteQuantityRecords: sums.unknown,
    };
  }

  return {
    scope: filter.vendorId ? { vendorId: filter.vendorId } : { vendorId: null },
    totalRuns: productions.length,
    runsNeedingRework: runsNeedingRework.size,
    runReworkRate: rate(runsNeedingRework.size, productions.length),
    reworkRecordCount: records.length,
    totalAffectedQuantity: affected.sum,
    totalReworkedQuantity: reworked.sum,
    totalAcceptedAfterReworkQuantity: acceptedQty.sum,
    reinspectionCount: records.filter((r: any) => r.reinspectionId !== null)
      .length,
    firstReinspectionSuccessRate: rate(accepted.length, decided.length),
    incompleteQuantityRecords: {
      affected: affected.unknown,
      reworked: reworked.unknown,
      accepted: acceptedQty.unknown,
    },
    perVendor,
    perDefectType,
    definitions: REWORK_METRIC_DEFINITIONS,
  };
}
