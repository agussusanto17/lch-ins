import assert from "node:assert/strict"
import test from "node:test"

import { emptySlip } from "../components/underwriting/slip-model"
import { recalcSlip, totalPremium } from "../lib/calc"
import type { PlacingSlip } from "../lib/data/types"
import {
  fromHmInstallments,
  hullInstallmentBreakdown,
  hullInstallmentParts,
  hullPeriodInstallmentRows,
  toHmInstallments,
} from "../lib/hull-installments"
import {
  emptyVessel,
  hullPeriodPremiums,
  hullPolicyPeriods,
  hullSectionTotals,
  type Vessel,
} from "../lib/marine-hull"
import { cleanInstallments, defaultInstallments, installmentAmounts } from "../lib/premium-installments"

const period = (inceptionDate: string, expiryDate: string, periodTba = false) =>
  hullPolicyPeriods({ inceptionDate, expiryDate, periodTba })

test("periode polis 12 + 12 bulan seperti QS Patria 2026", () => {
  // 22 Des 2026 s/d 21 Des 2028, both days inclusive.
  assert.deepEqual(period("2026-12-22", "2028-12-21"), [
    { no: 1, start: "2026-12-22", end: "2027-12-21", months: 12, days: 365, factor: 1 },
    { no: 2, start: "2027-12-22", end: "2028-12-21", months: 12, days: 366, factor: 1 },
  ])
  // Tahun kedua tanpa 29 Februari tetap periode penuh.
  assert.deepEqual(
    period("2025-12-22", "2027-12-21").map((p) => [p.start, p.end, p.factor]),
    [
      ["2025-12-22", "2026-12-21", 1],
      ["2026-12-22", "2027-12-21", 1],
    ]
  )
  // Tanggal akhir sama dengan tanggal mulai: tiap periode berakhir di tanggal ulang.
  assert.deepEqual(
    period("2026-12-22", "2028-12-22").map((p) => [p.start, p.end, p.months]),
    [
      ["2026-12-22", "2027-12-22", 12],
      ["2027-12-22", "2028-12-22", 12],
    ]
  )
  // 18 bulan: periode kedua 6 bulan, premi prorata hari.
  const [, second] = period("2026-12-22", "2028-06-21")
  assert.deepEqual([second.start, second.end, second.months, second.days], ["2027-12-22", "2028-06-21", 6, 183])
  assert.equal(second.factor, 183 / 365)
  // 12 bulan atau kurang, dan periode TBA: tidak dibagi.
  assert.deepEqual(period("2026-12-22", "2027-12-21"), [])
  assert.deepEqual(period("2026-12-22", "2027-12-22"), [])
  assert.deepEqual(period("2026-12-22", "2028-12-21", true), [])
})

/** Jadwal PT PATRIA MARITIME_BULK CARRIER - FINALISED. */
function patriaSlip(extra: Partial<PlacingSlip> = {}): PlacingSlip {
  const rows: [number, number, number][] = [
    [158_339_797_559.2, 39_584_949_389.8, 197_924_746_949],
    [222_303_452_560, 55_575_863_140, 277_879_315_700],
    [233_047_841_181.6, 58_261_960_295.4, 291_309_801_477],
    [205_063_760_072, 51_265_940_018, 256_329_700_090],
  ]
  const vessels: Vessel[] = rows.map(([hm, iv, war], i) => ({
    ...emptyVessel(`v${i + 1}`),
    name: `PATRIA NAWASENA ${i + 1}`,
    type: "BULK CARRIER",
    hmValue: hm,
    hmRate: 0.585,
    ivValue: iv,
    ivRate: 0.1,
    warValue: war,
    warRate: 0.01,
  }))
  return recalcSlip({
    ...emptySlip(),
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels, ivWarInAdvance: true },
    inceptionDate: "2026-12-22",
    expiryDate: "2028-12-21",
    ...extra,
  })
}

test("premi slip 12 + 12 bulan: premi jadwal setahun untuk tiap periode", () => {
  const slip = patriaSlip()
  const annual = hullSectionTotals(slip.hullSchedule!.vessels).premium
  const byPeriod = hullPeriodPremiums(slip, slip.hullSchedule!)
  assert.equal(byPeriod.length, 2)
  for (const p of byPeriod) assert.deepEqual(p.premium, annual)
  assert.deepEqual(
    slip.rateLines.map((l) => [l.label, l.premium]),
    [
      ["Hull & Machinery", annual.hm * 2],
      ["Increased Value", annual.iv * 2],
      ["War Risks", annual.war * 2],
    ]
  )
  assert.equal(totalPremium(slip), Math.round((annual.hm + annual.iv + annual.war) * 2 * 100) / 100)
  // Periode 12 bulan tetap premi setahun.
  const single = patriaSlip({ expiryDate: "2027-12-21" })
  assert.equal(hullPeriodPremiums(single, single.hullSchedule!).length, 1)
  assert.deepEqual(
    single.rateLines.map((l) => l.premium),
    [annual.hm, annual.iv, annual.war]
  )
})

test("cicilan 8 kuartal 12 + 12 bulan: IV & War tiap periode di cicilan 1 dan 5", () => {
  const base = patriaSlip()
  const parts = hullInstallmentParts(base)!
  assert.deepEqual(
    parts.periods.map((p) => [p.start, p.share]),
    [
      ["2026-12-22", 0.5],
      ["2027-12-22", 0.5],
    ]
  )
  // Editor: 8 kuartal, H&M 12,5% per kuartal.
  const quarters = defaultInstallments(8, base.inceptionDate, base.expiryDate).map((r) => ({ ...r, pct: 12.5 }))
  assert.deepEqual(
    quarters.map((r) => r.dueDate),
    ["2026-12-22", "2027-03-22", "2027-06-22", "2027-09-22", "2027-12-22", "2028-03-22", "2028-06-22", "2028-09-22"]
  )
  const stored = cleanInstallments(fromHmInstallments(quarters, parts))
  assert.deepEqual(hullPeriodInstallmentRows(stored, parts), [0, 4])
  const slip = { ...base, premiumInstallments: stored }
  const rows = hullInstallmentBreakdown(slip)
  const half = (v: number) => Math.round((v / 2) * 100) / 100
  assert.deepEqual(
    rows.map((r) => [r.iv, r.war]),
    [
      [half(parts.net.iv), half(parts.net.war)],
      [0, 0],
      [0, 0],
      [0, 0],
      [Math.round((parts.net.iv - half(parts.net.iv)) * 100) / 100, Math.round((parts.net.war - half(parts.net.war)) * 100) / 100],
      [0, 0],
      [0, 0],
      [0, 0],
    ]
  )
  // H&M rata 8 kuartal; jumlah semua cicilan = premi setelah diskon; polis memakai nominal yang sama.
  assert.ok(rows.every((r) => Math.abs(r.hm - parts.net.hm / 8) < 0.02))
  assert.equal(
    Math.round(rows.reduce((s, r) => s + r.total, 0) * 100) / 100,
    Math.round((parts.total + parts.charges) * 100) / 100
  )
  assert.deepEqual(
    installmentAmounts(stored, parts.total),
    rows.map((r) => r.total)
  )
  for (const r of toHmInstallments(stored, parts)) assert.ok(Math.abs(r.pct - 12.5) < 1e-6)

  // Jatuh tempo H−1 kuartal (21 Des 2027) tetap masuk periode kedua.
  const early = quarters.map((r, i) => (i === 4 ? { ...r, dueDate: "2027-12-21" } : r))
  assert.deepEqual(hullPeriodInstallmentRows(early, parts), [0, 4])
  // Tanpa jatuh tempo: menurut porsi periode dari jumlah cicilan.
  const undated = quarters.map((r) => ({ ...r, dueDate: null }))
  assert.deepEqual(hullPeriodInstallmentRows(undated, parts), [0, 4])
})
