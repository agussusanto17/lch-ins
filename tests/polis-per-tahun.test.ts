import assert from "node:assert/strict"
import test from "node:test"

import { emptySlip } from "../components/underwriting/slip-model"
import { recalcSlip, slipDiscountAmount, totalPremium } from "../lib/calc"
import type { PlacingSlip } from "../lib/data/types"
import { fromHmInstallments, hullInstallmentParts } from "../lib/hull-installments"
import { emptyVessel, type Vessel } from "../lib/marine-hull"
import { policyFieldsFromSlip, provisionalPolicyNo } from "../lib/policy-from-slip"
import { parseSlipPart, policyParts, slipPartLabel } from "../lib/policy-parts"
import { cleanInstallments, defaultInstallments, installmentAmounts } from "../lib/premium-installments"

/** Jadwal PT PATRIA MARITIME_BULK CARRIER - FINALISED, 12 + 12 months seperti QS Patria 2026. */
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
    hmValue: hm,
    hmRate: 0.585,
    ivValue: iv,
    ivRate: 0.1,
    warValue: war,
    warRate: 0.01,
  }))
  return recalcSlip({
    ...emptySlip(),
    id: "slip-patria",
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels, ivWarInAdvance: true },
    inceptionDate: "2026-12-22",
    expiryDate: "2028-12-21",
    ...extra,
  })
}

const cents = (v: number) => Math.round(v * 100) / 100

test("bagian polis: Marine Hull 12 + 12 months satu polis per periode", () => {
  assert.deepEqual(policyParts(patriaSlip()), ["Y1", "Y2"])
  assert.deepEqual(policyParts(patriaSlip({ expiryDate: "2027-12-21" })), [])
  assert.equal(slipPartLabel("Y2"), "Tahun 2")
  assert.equal(slipPartLabel("PAR"), "PAR")
  assert.equal(parseSlipPart("Y1"), "Y1")
  assert.equal(parseSlipPart("EQVET"), "EQVET")
  assert.equal(parseSlipPart("Y0"), null)
  assert.equal(parseSlipPart("lainnya"), null)
  assert.equal(provisionalPolicyNo("001/LCH-PLCMT/CI-HNM/XII/2026", "Y1"), "001/LCH-PLCMT/CI-HNM/XII/2026 (Tahun 1)")
})

test("polis per periode: periode, premi setahun, diskon, admin dan meterai di tahun pertama", () => {
  const slip = patriaSlip({ discountPct: 10, adminCost: 50_000, stampDuty: 10_000 })
  const y1 = policyFieldsFromSlip(slip, "Y1")
  const y2 = policyFieldsFromSlip(slip, "Y2")
  assert.deepEqual([y1.inceptionDate, y1.expiryDate], ["2026-12-22", "2027-12-21"])
  assert.deepEqual([y2.inceptionDate, y2.expiryDate], ["2027-12-22", "2028-12-21"])
  // Premi setahun jadwal Patria tiap periode; jumlahnya sama dengan premi slip 2 periode.
  assert.equal(y1.premium, 5_096_748_949.8)
  assert.equal(y2.premium, 5_096_748_949.8)
  assert.equal(cents(y1.premium + y2.premium), totalPremium(slip))
  assert.equal(cents((y1.discountAmount ?? 0) + (y2.discountAmount ?? 0)), slipDiscountAmount(slip))
  assert.equal(y1.discountAmount, 509_674_894.98)
  assert.deepEqual([y1.adminCost, y1.stampDuty, y2.adminCost, y2.stampDuty], [50_000, 10_000, 0, 0])
  // TSI dan data lain sama dengan slip.
  assert.equal(y1.sumInsured, y2.sumInsured)
  assert.equal(y1.slipPart, "Y1")
})

test("cicilan polis per periode: 8 kuartal slip jadi 4 cicilan tiap polis, nominal sama dengan slip", () => {
  const base = patriaSlip({ adminCost: 50_000, stampDuty: 10_000 })
  const parts = hullInstallmentParts(base)!
  const quarters = defaultInstallments(8, base.inceptionDate, base.expiryDate).map((r) => ({ ...r, pct: 12.5 }))
  const slip = { ...base, premiumInstallments: cleanInstallments(fromHmInstallments(quarters, parts)) }
  const slipAmounts = installmentAmounts(slip.premiumInstallments!, parts.total, parts.charges)

  for (const [part, from] of [
    ["Y1", 0],
    ["Y2", 4],
  ] as const) {
    const policy = policyFieldsFromSlip(slip, part)
    const rows = policy.premiumInstallments ?? []
    assert.equal(rows.length, 4)
    assert.deepEqual(
      rows.map((r) => r.dueDate),
      slip.premiumInstallments!.slice(from, from + 4).map((r) => r.dueDate)
    )
    const pctSum = rows.reduce((s, r) => s + r.pct, 0)
    assert.ok(Math.abs(pctSum - 100) < 1e-6)
    // Polis membagi premi setelah diskon periodenya; admin dan meterai ikut cicilan 1 tahun pertama.
    // Nominal sama dengan cicilan slip; cicilan terakhir menampung selisih pembulatan (paling 1 sen)
    // supaya jumlahnya tepat premi polis.
    const net = cents(policy.premium - (policy.discountAmount ?? 0))
    const charges = (policy.adminCost ?? 0) + (policy.stampDuty ?? 0)
    const amounts = installmentAmounts(rows, net, charges)
    const expected = slipAmounts.slice(from, from + 4)
    assert.deepEqual(amounts.slice(0, 3), expected.slice(0, 3))
    assert.ok(Math.abs(amounts[3] - expected[3]) <= 0.01)
    assert.equal(cents(amounts.reduce((a, b) => a + b, 0)), cents(net + charges))
  }
})

test("tanpa cicilan dan slip 12 bulan: polis tetap satu, cicilan dan periode slip", () => {
  const y1 = policyFieldsFromSlip(patriaSlip(), "Y1")
  assert.deepEqual(y1.premiumInstallments, [])
  const single = patriaSlip({ expiryDate: "2027-12-21" })
  const whole = policyFieldsFromSlip(single, null)
  assert.deepEqual([whole.inceptionDate, whole.expiryDate], ["2026-12-22", "2027-12-21"])
  assert.equal(whole.premium, totalPremium(single))
})
