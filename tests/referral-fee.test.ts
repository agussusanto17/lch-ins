import assert from "node:assert/strict"
import test from "node:test"

import { emptySlip, switchCob } from "../components/underwriting/slip-model"
import { recalcSlip, referralFeeFor, roundCents } from "../lib/calc"
import { closingSummary } from "../lib/closing-summary"
import type { PlacingSlip, Policy, SecurityPanelRow } from "../lib/data/types"
import { emptyVessel, type Vessel } from "../lib/marine-hull"
import { declarationPreset } from "../lib/open-cover"
import {
  changedSlipFields,
  changeSlipReferralFee,
  policyFieldsFromSlip,
} from "../lib/policy-from-slip"
import { policyPartPremium, policyPartReferralFee, policyParts } from "../lib/policy-parts"
import { recapPolicyRows, recapRows, type RecapPolicy } from "../lib/production-recap"
import { reserveBasis } from "../lib/reserve-basis"

// Referral fee di placing slip, diambil dari brokerage, persen atau nominal (Agus, 4 Desember 2026).

const row = (insurer: string, share: number): SecurityPanelRow => ({
  id: insurer,
  insurer,
  share,
  role: share >= 50 ? "As Leader" : "As Member",
})

/** Slip dengan satu baris premi; ringkasan tidak menghitung ulang rate. */
function slipWith(premium: number, extra: Partial<PlacingSlip> = {}): PlacingSlip {
  return {
    ...switchCob(emptySlip(), "Motor Vehicle"),
    rateLines: [{ id: "r1", label: "Rate", rate: null, premium }],
    tplLines: [],
    paLines: [],
    securityPanel: [row("PT Asuransi Multi Artha Guna Tbk", 100)],
    brokeragePct: 15,
    includeVat: false,
    ...extra,
  }
}

function closedSlip(extra: Partial<PlacingSlip> = {}): PlacingSlip {
  return {
    ...switchCob(emptySlip(), "Liability"),
    id: "slip-1",
    slipNo: "015/LCH-PLCMT/PS-PL/XI/2026",
    clientId: "client-1",
    insuredName: "PT Contoh",
    currency: "IDR",
    inceptionDate: "2026-12-01",
    expiryDate: "2027-12-01",
    brokeragePct: 15,
    securityPanel: [row("PT Asuransi Satu", 100)],
    ...extra,
  }
}

function recapPolicy(over: Partial<RecapPolicy> = {}): RecapPolicy {
  return {
    policyNo: "021/LCH-PLCMT/CI-MV/XII/2026",
    parentPolicyNo: null,
    slipNo: "021/LCH-PLCMT/PS-MV/XII/2026",
    type: "Baru",
    endorsementSeq: null,
    insuredName: "PT NUSANTARA FLEET SERVICES",
    clientName: "PT Nusantara Fleet Services",
    clientType: "Korporasi",
    clientCodes: {},
    sourceCode: "LCH-ID",
    sourceName: "PT. LCH Insurance Brokers",
    cobCode: "02",
    cobName: "MOTOR VEHICLE",
    coverCode: "0201",
    coverName: "PSKBI",
    periodStart: "2026-12-01",
    periodEnd: "2027-12-01",
    productionDate: "2026-12-01",
    recordedDate: "2026-12-04",
    paidDate: null,
    currency: "IDR",
    premium: 1_000_000,
    brokeragePct: 15,
    remarks: null,
    groupingInsured: null,
    cobOjkClass: null,
    placementLocation: null,
    insurers: [
      { insurer: "PT Asuransi Satu", share: 60, additionalFeePct: 0 },
      { insurer: "PT Asuransi Dua", share: 40, additionalFeePct: 0 },
    ],
    ...over,
  }
}

const referralRows = (policies: RecapPolicy[]) =>
  recapRows(policies)
    .filter((r) => r["sub akun pnl"] === "MARKETING-REFERRAL FEE")
    .map((r) => [r["akun pnl"], r.asuransi, r["(Income)/Beban"]])

test("referralFeeFor: persen dari brokerage, nominal diutamakan, ikut tanda brokerage", () => {
  assert.equal(referralFeeFor(1_500_000, { referralFeePct: 10 }), 150_000)
  assert.equal(referralFeeFor(1_500_000, { referralFeePct: 10, referralFeeAmount: 250_000 }), 250_000)
  assert.equal(referralFeeFor(1_500_000, {}), 0)
  // Brokerage 15% incl. VAT dari premi 89.694.716,26: 13.454.207,44 sebelum PPN × 12,5%.
  assert.equal(referralFeeFor(13_454_207.44, { referralFeePct: 12.5 }), 1_681_775.93)
  // Pengembalian premi membalik referral fee persen.
  assert.equal(referralFeeFor(-1_500_000, { referralFeePct: 10 }), -150_000)
})

test("Ringkasan Penutupan: referral fee dari brokerage sebelum PPN, net ke asuransi tetap", () => {
  const base = slipWith(10_000_000)
  const pct = closingSummary({ ...base, referralFeePct: 10 })
  // Brokerage 15% excl. VAT = 1.500.000; referral fee 10% = 150.000.
  assert.equal(pct.referralFee, 150_000)
  assert.equal(pct.net, closingSummary(base).net)
  assert.equal(pct.income, closingSummary(base).income)
  assert.equal(closingSummary(base).referralFee, 0)

  assert.equal(closingSummary({ ...base, referralFeeAmount: 200_000 }).referralFee, 200_000)

  // Incl. VAT: 1.500.000 ÷ 1,022 = 1.467.710,37 sebelum PPN; 10% = 146.771,04.
  const incl = closingSummary({ ...base, includeVat: true, referralFeePct: 10 })
  assert.equal(incl.brokerage, 1_467_710.37)
  assert.equal(incl.referralFee, 146_771.04)

  // Bersama sharing LCH Singapore: keduanya persen dari brokerage yang sama.
  const both = closingSummary({ ...base, commissionShareSgPct: 50, referralFeePct: 10 })
  assert.equal(both.sgShare, 750_000)
  assert.equal(both.referralFee, 150_000)
  // Pendapatan LCH 1.503.000 (brokerage + PPN 33.000 − PPh 23 30.000); Indonesia 603.000.
  assert.equal(roundCents(both.income - both.sgShare - both.referralFee), 603_000)
})

test("slip → polis: persen ke referral_fee_pct, nominal ke referral_fee_amount, open cover hanya persen", () => {
  const pct = policyFieldsFromSlip(closedSlip({ referralFeePct: 10 }), null)
  assert.deepEqual([pct.referralFeePct, pct.referralFeeAmount], [10, 0])

  const amount = policyFieldsFromSlip(closedSlip({ referralFeeAmount: 5_000_000 }), null)
  assert.deepEqual([amount.referralFeePct, amount.referralFeeAmount], [0, 5_000_000])

  // Nominal diutamakan bila keduanya terisi.
  const both = policyFieldsFromSlip(closedSlip({ referralFeePct: 10, referralFeeAmount: 5_000_000 }), null)
  assert.deepEqual([both.referralFeePct, both.referralFeeAmount], [0, 5_000_000])

  const none = policyFieldsFromSlip(closedSlip(), null)
  assert.deepEqual([none.referralFeePct, none.referralFeeAmount], [0, 0])

  // Polis induk MOP tanpa premi: persen untuk deklarasinya, nominal tidak dicatat.
  const mop = (extra: Partial<PlacingSlip>) =>
    policyFieldsFromSlip(closedSlip({ cob: "Marine Cargo", openCover: true, ...extra }), null)
  assert.deepEqual([mop({ referralFeePct: 10 }).referralFeePct, mop({ referralFeePct: 10 }).referralFeeAmount], [10, 0])
  assert.equal(mop({ referralFeeAmount: 5_000_000 }).referralFeeAmount, 0)

  // Revisi slip setelah CI terbit ikut ke polis bernomor sementara.
  const changes = changedSlipFields(
    policyFieldsFromSlip(closedSlip({ referralFeePct: 10 }), null),
    policyFieldsFromSlip(closedSlip({ referralFeePct: 12.5 }), null)
  )
  assert.deepEqual(changes, { referralFeePct: 12.5 })
})

/** Marine Hull 12 + 6 bulan: dua polis periode dengan premi berbeda. */
function hullSlip(extra: Partial<PlacingSlip> = {}): PlacingSlip {
  const vessels: Vessel[] = [
    {
      ...emptyVessel("v1"),
      name: "PATRIA NAWASENA 1",
      type: "BULK CARRIER",
      hmValue: 158_339_797_559.2,
      hmRate: 0.585,
      ivValue: 39_584_949_389.8,
      ivRate: 0.1,
      warValue: 197_924_746_949,
      warRate: 0.01,
    },
  ]
  return recalcSlip({
    ...emptySlip(),
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels, ivWarInAdvance: true },
    inceptionDate: "2026-12-22",
    expiryDate: "2028-06-21",
    brokeragePct: 15,
    ...extra,
  })
}

test("slip yang terbit sebagai beberapa polis: referral fee nominal dibagi menurut premi", () => {
  const slip = hullSlip({ referralFeeAmount: 10_000_000 })
  const parts = policyParts(slip)
  assert.deepEqual(parts, ["Y1", "Y2"])
  const [p1, p2] = parts.map((p) => policyPartPremium(slip, p))
  assert.ok(p2 < p1, "periode kedua 6 bulan, preminya lebih kecil")
  const [a1, a2] = parts.map((p) => policyFieldsFromSlip(slip, p).referralFeeAmount ?? 0)
  assert.equal(a1, roundCents((10_000_000 * p1) / (p1 + p2)))
  // Polis terakhir menampung selisih pembulatan, jadi jumlahnya sama dengan slip.
  assert.equal(roundCents(a1 + a2), 10_000_000)
  // Persen tidak dibagi: tiap polis memakai persennya sendiri.
  const pct = hullSlip({ referralFeePct: 10 })
  assert.deepEqual(
    parts.map((p) => [policyFieldsFromSlip(pct, p).referralFeePct, policyFieldsFromSlip(pct, p).referralFeeAmount]),
    [
      [10, 0],
      [10, 0],
    ]
  )
  // Slip satu polis: nominal utuh.
  assert.equal(policyPartReferralFee(closedSlip({ referralFeeAmount: 7_500_000 }), null), 7_500_000)
})

test("endorsement dan pembatalan dari ES/CS: persen ikut, nominal bertanda sama dengan selisih premi", () => {
  assert.deepEqual(changeSlipReferralFee({ referralFeePct: 10 }, 1_000_000), {
    referralFeePct: 10,
    referralFeeAmount: 0,
    referralFeeRecipient: null,
  })
  assert.deepEqual(changeSlipReferralFee({ referralFeePct: 10 }, -1_000_000), {
    referralFeePct: 10,
    referralFeeAmount: 0,
    referralFeeRecipient: null,
  })
  assert.deepEqual(changeSlipReferralFee({ referralFeeAmount: 500_000 }, 2_000_000), {
    referralFeePct: 0,
    referralFeeAmount: 500_000,
    referralFeeRecipient: null,
  })
  assert.deepEqual(changeSlipReferralFee({ referralFeeAmount: 500_000 }, -2_000_000), {
    referralFeePct: 0,
    referralFeeAmount: -500_000,
    referralFeeRecipient: null,
  })
  assert.ok(Object.is(changeSlipReferralFee({}, -1_000_000).referralFeeAmount, 0))
})

test("deklarasi MOP memakai referral fee persen polis MOP, tanpa nominalnya", () => {
  const master = {
    id: "mop-1",
    placingSlipId: "slip-1",
    insurers: [],
    referralFeePct: 7.5,
    referralFeeAmount: 1_000_000,
  } as unknown as Policy
  const preset = declarationPreset(master)
  assert.equal(preset.referralFeePct, 7.5)
  assert.equal("referralFeeAmount" in preset, false)
})

test("Rekap Produksi: referral fee persen dari brokerage sebelum PPN tiap asuransi", () => {
  // Brokerage 15% dari 600.000 dan 400.000 = 90.000 dan 60.000; referral fee 10%.
  assert.deepEqual(referralRows([recapPolicy({ referralFeePct: 10 })]), [
    ["EXPENSE", "PT Asuransi Satu", 9_000],
    ["EXPENSE", "PT Asuransi Dua", 6_000],
  ])
  // Incl. VAT: dari brokerage ÷ 1,022, sama dengan Ringkasan Penutupan.
  assert.deepEqual(referralRows([recapPolicy({ referralFeePct: 10, includeVat: true })]), [
    ["EXPENSE", "PT Asuransi Satu", 8_806.26],
    ["EXPENSE", "PT Asuransi Dua", 5_870.84],
  ])
  // Nominal dari slip atau upload dibagi sesuai share.
  const other = { sponsorship: 0, cashback: 0, commissionExpense: 0, referralFee: 500_000, lchPremiumExpense: 0 }
  assert.deepEqual(referralRows([recapPolicy({ other })]), [
    ["EXPENSE", "PT Asuransi Satu", 300_000],
    ["EXPENSE", "PT Asuransi Dua", 200_000],
  ])
  // Pembatalan membalik referral fee persen.
  const cancel = recapPolicy({
    type: "Cancellation",
    parentPolicyNo: "021/LCH-PLCMT/CI-MV/XII/2026",
    premium: -1_000_000,
    referralFeePct: 10,
    insurers: [{ insurer: "PT Asuransi Satu", share: 100, additionalFeePct: 0 }],
  })
  assert.deepEqual(referralRows([cancel]), [["EXPENSE", "PT Asuransi Satu", -15_000]])
  // Tanpa referral fee: tidak ada barisnya.
  assert.deepEqual(referralRows([recapPolicy()]), [])

  // Per Polis, Reserve Basis, dan Laporan MOM memakai angka yang sama.
  // Per Polis satu baris per asuransi polis.
  const perPolis = recapPolicyRows([recapPolicy({ referralFeePct: 10 })])
  assert.deepEqual(
    perPolis.map((r) => r["MARKETING-REFERRAL FEE_OC"]),
    [9_000, 6_000]
  )
  const [month] = reserveBasis([recapPolicy({ referralFeePct: 10 })])
  assert.equal(
    month.rows.reduce((sum, r) => sum + r.referralFee, 0),
    15_000
  )
})

test("nama penerima referral fee: slip → polis, revisi slip, ES/CS, deklarasi, sub akun comm exp", () => {
  // Slip → polis: spasi di ujung dibuang, isian kosong jadi null.
  const named = closedSlip({ referralFeePct: 10, referralFeeRecipient: "  PT Mitra Referral  " })
  assert.equal(policyFieldsFromSlip(named, null).referralFeeRecipient, "PT Mitra Referral")
  assert.equal(policyFieldsFromSlip(closedSlip({ referralFeeRecipient: "   " }), null).referralFeeRecipient, null)
  assert.equal(policyFieldsFromSlip(closedSlip(), null).referralFeeRecipient, null)

  // Revisi nama di slip setelah CI terbit ikut ke polis bernomor sementara.
  assert.deepEqual(
    changedSlipFields(
      policyFieldsFromSlip(closedSlip({ referralFeePct: 10, referralFeeRecipient: "Budi" }), null),
      policyFieldsFromSlip(closedSlip({ referralFeePct: 10, referralFeeRecipient: "Budi Santoso" }), null)
    ),
    { referralFeeRecipient: "Budi Santoso" }
  )

  // ES/CS: nama dari endorsement slip-nya, juga saat pengembalian premi.
  assert.equal(
    changeSlipReferralFee({ referralFeePct: 10, referralFeeRecipient: "Budi" }, -1_000_000).referralFeeRecipient,
    "Budi"
  )

  // Deklarasi MOP: nama dari polis MOP-nya.
  const master = {
    id: "mop-1",
    insurers: [],
    referralFeePct: 7.5,
    referralFeeRecipient: "Budi",
  } as unknown as Policy
  assert.equal(declarationPreset(master).referralFeeRecipient, "Budi")

  // Rekap Produksi versi 1 dan 2: nama di sub akun comm exp baris MARKETING-REFERRAL FEE, LCH
  // Singapore tetap di baris sharing komisi, baris lain kosong.
  const policy = recapPolicy({ referralFeePct: 10, commissionShareSgPct: 50, referralFeeRecipient: "Budi" })
  for (const version of [1, 2] as const) {
    const rows = recapRows([policy], undefined, version)
    const recipients = (sub: string) =>
      rows.filter((r) => r["sub akun pnl"] === sub).map((r) => r["sub akun comm exp"])
    assert.deepEqual(recipients("MARKETING-REFERRAL FEE"), ["Budi", "Budi"])
    assert.deepEqual(recipients("COMM EXPENSE"), [
      "LCH Insurance Brokers Pte Ltd",
      "LCH Insurance Brokers Pte Ltd",
    ])
    assert.deepEqual(
      rows
        .filter((r) => r["sub akun pnl"] !== "MARKETING-REFERRAL FEE" && r["sub akun pnl"] !== "COMM EXPENSE")
        .map((r) => r["sub akun comm exp"])
        .filter(Boolean),
      []
    )
  }
  // Nominal dari upload tanpa nama: kolomnya kosong.
  const other = { sponsorship: 0, cashback: 0, commissionExpense: 0, referralFee: 500_000, lchPremiumExpense: 0 }
  assert.deepEqual(
    recapRows([recapPolicy({ other })])
      .filter((r) => r["sub akun pnl"] === "MARKETING-REFERRAL FEE")
      .map((r) => r["sub akun comm exp"]),
    ["", ""]
  )
})
