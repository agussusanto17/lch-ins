import assert from "node:assert/strict"
import test from "node:test"

import ExcelJS from "exceljs"

import { policyAdditionalDiscount } from "../lib/calc"
import { additionalDiscountIdr, productionBy, type ProductionSum } from "../lib/data/analytics"
import { fillMomReport, momReport } from "../lib/mom-report"
import {
  MARKETING_DISCOUNT,
  RECAP_POLICY_HEADERS,
  recapIncome,
  recapPolicyRows,
  recapRows,
  type RecapPolicy,
} from "../lib/production-recap"
import { fillReserveBasis, reserveBasis, reserveFigures } from "../lib/reserve-basis"

/**
 * Additional discount Quotation di polis (Agus, 25 November 2026): persen dari gross premium,
 * ditanggung LCH. Premi ke asuransi tidak berubah; report mencatatnya sebagai beban
 * MARKETING-DISCOUNT BEBAN LCH / MARKETING EXP-DISCOUNT.
 */
function policy(over: Partial<RecapPolicy> = {}): RecapPolicy {
  return {
    policyNo: "PAR/2026/0001",
    parentPolicyNo: null,
    slipNo: "001/LCH-PLCMT/PS-PAR/VIII/2026",
    type: "Baru",
    endorsementSeq: null,
    insuredName: "PT MARGAMAS INDAH DEVELOPMENT",
    clientName: "PT Margamas Indah Development",
    clientType: "Korporasi",
    clientCodes: {},
    sourceCode: "LCH-ID",
    sourceName: "PT. LCH Insurance Brokers",
    cobCode: "01",
    cobName: "PROPERTY",
    coverCode: null,
    coverName: null,
    periodStart: "2026-08-05",
    periodEnd: "2027-08-05",
    productionDate: "2026-08-05",
    recordedDate: "2026-08-05",
    paidDate: null,
    currency: "IDR",
    premium: 100_000_000,
    brokeragePct: 15,
    additionalDiscountPct: 5,
    remarks: null,
    groupingInsured: "D'BEST GROUP",
    cobOjkClass: null,
    placementLocation: null,
    insurers: [
      { insurer: "PT Asuransi Multi Artha Guna Tbk", share: 60, additionalFeePct: 0 },
      { insurer: "PT Asuransi Astra Buana", share: 40, additionalFeePct: 0 },
    ],
    ...over,
  }
}

test("Rekap Produksi: baris EXPENSE MARKETING-DISCOUNT BEBAN LCH per asuransi", () => {
  const rows = recapRows([policy()])
  const pick = (r: (typeof rows)[number]) => [
    r.asuransi,
    r["akun pnl"],
    r["sub akun pnl"],
    r.Premium_Gross,
    r["(Income)/Beban"],
    r.Percentage,
  ]
  assert.deepEqual(rows.map(pick), [
    // Premi dan komisi tidak berubah; diskon tambahan bukan potongan premi ke asuransi.
    ["PT Asuransi Multi Artha Guna Tbk", "INCOME", "COMM", 60_000_000, -9_000_000, -0.15],
    ["PT Asuransi Multi Artha Guna Tbk", "EXPENSE", MARKETING_DISCOUNT, 0, 3_000_000, 0.05],
    ["PT Asuransi Astra Buana", "INCOME", "COMM", 40_000_000, -6_000_000, -0.15],
    ["PT Asuransi Astra Buana", "EXPENSE", MARKETING_DISCOUNT, 0, 2_000_000, 0.05],
  ])
  // Tanpa additional discount tidak ada baris beban.
  assert.equal(recapRows([policy({ additionalDiscountPct: 0 })]).length, 2)
})

test("Deklarasi MOP: beban MARKETING-DISCOUNT dari premi deklarasi, polis MOP tanpa premi tidak ditulis", () => {
  // Additional discount slip open cover (Agus, 4 Desember 2026): polis MOP menyimpan persennya,
  // tiap deklarasi menghitungnya dari premi ke asuransi menurut rate MOP.
  const cargo = {
    cobCode: "03",
    cobName: "MARINE CARGO",
    additionalDiscountPct: 10,
    insurers: [{ insurer: "PT Asuransi Multi Artha Guna Tbk", share: 100, additionalFeePct: 0 }],
  }
  const mop = policy({ ...cargo, policyNo: "MOP/2026/0001", openCoverMaster: true, premium: 0 })
  const declaration = policy({
    ...cargo,
    policyNo: "MOP/2026/0001-0001",
    parentPolicyNo: "MOP/2026/0001",
    type: "Deklarasi",
    premium: 500_000,
    clientPremium: 550_000,
  })
  const rows = recapRows([mop, declaration])
  assert.deepEqual(
    rows.map((r) => [r["sub akun pnl"], r["(Income)/Beban"], r.Percentage]),
    [
      ["COMM", -75_000, -0.15],
      ["O/I-MARGIN", -50_000, -0.1],
      [MARKETING_DISCOUNT, 50_000, 0.1],
    ]
  )
  assert.equal(policyAdditionalDiscount(declaration), 50_000)
})

test("Per Polis: kolom MARKETING-DISCOUNT BEBAN LCH ikut total (Income)/Beban", () => {
  const [mag] = recapPolicyRows([policy()])
  assert.equal(mag["MARKETING-DISCOUNT BEBAN LCH_OC"], 3_000_000)
  assert.equal(mag["MARKETING-DISCOUNT BEBAN LCH_IDR"], 3_000_000)
  assert.equal(mag["(Income)/Beban"], -9_000_000 + 3_000_000)
  assert.deepEqual(
    recapIncome([policy()]).map((r) => r.marketingDiscount),
    [3_000_000, 2_000_000]
  )
})

test("Reserve Basis: MARKETING EXP-DISCOUNT terisi, reserve 40% pendapatan dikurangi beban", () => {
  const months = reserveBasis([policy()])
  const row = months[0].rows[0]
  assert.equal(row.marketingDiscount, 5_000_000)
  // Pendapatan −15.000.000; reserve = −15.000.000 × 40% + 5.000.000 = −1.000.000.
  assert.deepEqual(reserveFigures(row), {
    revenue: -15_000_000,
    expenses: 5_000_000,
    reserve: -1_000_000,
    rounding: -1_000_000,
    total: -6_000_000,
  })
  const wb = new ExcelJS.Workbook()
  fillReserveBasis(wb, months, "2026-11-25")
  const ws = wb.getWorksheet("08")!
  assert.equal(ws.getCell("K7").value, "MARKETING EXP-DISCOUNT")
  assert.equal(ws.getCell("K9").value, 5_000_000)
  assert.deepEqual(ws.getCell("N9").value, { formula: "SUM(I9:M9)", result: 5_000_000 })
  assert.deepEqual(ws.getCell("R9").value, { formula: "Q9-N9", result: -6_000_000 })
  assert.deepEqual(ws.getCell("S9").value, { formula: "IF(H9=0,0,R9/H9)", result: 0.4 })
  assert.deepEqual(ws.getCell("K10").value, { formula: "SUM(K9:K9)", result: 5_000_000 })
})

test("Laporan MOM: kolom h MARKETING EXP-DISCOUNT dan NET setelah beban", () => {
  const period = { start: "2026-01-01", end: "2026-11-30" }
  const report = momReport([policy()], [], period)
  assert.deepEqual(report.current.indonesia[7], {
    brokerage: 15_000_000,
    margin: 0,
    sponsorship: 0,
    commissionExpense: 0,
    cashback: 0,
    referralFee: 0,
    marketingDiscount: 5_000_000,
    lchPremiumExpense: 0,
  })
  const wb = new ExcelJS.Workbook()
  fillMomReport(wb, report, period, "2026-11-25")
  const ws = wb.getWorksheet("Laporan MOM")!
  // Agustus di baris 18; kolom h tahun laporan = I.
  assert.equal(ws.getCell("A18").value, "August")
  assert.equal(ws.getCell("I9").value, "MARKETING EXP-DISCOUNT")
  assert.equal(ws.getCell("I18").value, 5_000_000)
  assert.deepEqual(ws.getCell("K18").value, { formula: "SUM(F18:J18)", result: 5_000_000 })
  assert.deepEqual(ws.getCell("L18").value, { formula: "E18-K18", result: 10_000_000 })
})

test("Report Operational: Additional Discount (IDR) per polis dan per COB", () => {
  // USD 10.000 × 5% = USD 500 × kurs report 16.200.
  assert.equal(additionalDiscountIdr({ premium: 10_000, currency: "USD", additionalDiscountPct: 5 }), 8_100_000)
  assert.equal(additionalDiscountIdr({ premium: 10_000, currency: "USD" }), 0)
  const mag = { cob: "Property", insurer: "PT Asuransi Multi Artha Guna Tbk" }
  const sum: ProductionSum = {
    ...mag,
    month: "2026-08",
    type: "Baru",
    currency: "IDR",
    includeVat: false,
    policies: 2,
    premium: 150_000_000,
    brokerage: 22_500_000,
    sumInsured: 2_000_000_000,
  }
  const [property] = productionBy(
    "cob",
    [sum],
    [
      {
        ...mag,
        fee: 0,
        additionalDiscount: additionalDiscountIdr({
          premium: 100_000_000,
          additionalDiscountPct: 5,
          currency: "IDR",
        }),
      },
    ]
  )
  assert.equal(property.additionalDiscount, 5_000_000)
  assert.equal(property.premium, 150_000_000)
})

test("polis dibayar penuh LCH: beban termasuk admin cost dan stamp duty", () => {
  // Contoh Harry: additional discount 100%, admin cost 30.000, stamp duty 30.000.
  const paid = { premium: 100_000_000, additionalDiscountPct: 100, adminCost: 30_000, stampDuty: 30_000 }
  assert.equal(policyAdditionalDiscount(paid), 100_060_000)
  // Klien masih membayar sebagian: biaya polis tidak ikut.
  assert.equal(policyAdditionalDiscount({ ...paid, additionalDiscountPct: 50 }), 50_000_000)
  // Discount 15% + additional 85% juga dibayar penuh LCH.
  assert.equal(
    policyAdditionalDiscount({ ...paid, discountAmount: 15_000_000, additionalDiscountPct: 85 }),
    85_060_000
  )
  assert.equal(additionalDiscountIdr({ ...paid, currency: "IDR" }), 100_060_000)

  // Rekap: beban dibagi sesuai share 60/40.
  const rows = recapRows([policy({ additionalDiscountPct: 100, adminCost: 30_000, stampDuty: 30_000 })])
  assert.deepEqual(
    rows.filter((r) => r["sub akun pnl"] === MARKETING_DISCOUNT).map((r) => r["(Income)/Beban"]),
    [60_036_000, 40_024_000]
  )
})

test("Rekap Produksi: kolom Additional_Discount di baris MARKETING-DISCOUNT, seperti kolom margin", () => {
  // Agus, 4 Desember 2026: additional discount dapat kolom sendiri, seperti margin.
  const pick = (rows: ReturnType<typeof recapRows>) =>
    rows.map((r) => [r.asuransi, r["sub akun pnl"], r.Additional_Discount_OC, r.Additional_Discount, r["(Income)/Beban"]])
  assert.deepEqual(pick(recapRows([policy()])), [
    ["PT Asuransi Multi Artha Guna Tbk", "COMM", 0, 0, -9_000_000],
    ["PT Asuransi Multi Artha Guna Tbk", MARKETING_DISCOUNT, 3_000_000, 3_000_000, 3_000_000],
    ["PT Asuransi Astra Buana", "COMM", 0, 0, -6_000_000],
    ["PT Asuransi Astra Buana", MARKETING_DISCOUNT, 2_000_000, 2_000_000, 2_000_000],
  ])

  // Dibayar penuh LCH: beban baris termasuk admin cost dan stamp duty, kolom additional discount tidak.
  const paid = recapRows([policy({ additionalDiscountPct: 100, adminCost: 30_000, stampDuty: 30_000 })])
  assert.deepEqual(
    paid
      .filter((r) => r["sub akun pnl"] === MARKETING_DISCOUNT)
      .map((r) => [r.Additional_Discount_OC, r["(Income)/Beban"]]),
    [
      [60_000_000, 60_036_000],
      [40_000_000, 40_024_000],
    ]
  )

  // Installment: dibagi per cicilan seperti bebannya.
  const installments = recapRows([
    policy({
      insurers: [{ insurer: "PT Asuransi Multi Artha Guna Tbk", share: 100, additionalFeePct: 0 }],
      premiumInstallments: [
        { no: 1, dueDate: "2026-08-05", pct: 50 },
        { no: 2, dueDate: "2027-02-05", pct: 50 },
      ],
    }),
  ])
  assert.deepEqual(
    installments
      .filter((r) => r["sub akun pnl"] === MARKETING_DISCOUNT)
      .map((r) => [r.Instl, r.Additional_Discount_OC, r["(Income)/Beban"]]),
    [
      [1, 2_500_000, 2_500_000],
      [2, 2_500_000, 2_500_000],
    ]
  )
})

test("admin cost dan stamp duty penuh di baris COMM leader dan cicilan pertama, tidak masuk (Income)/Beban", () => {
  // Agus, 4 Desember 2026: report produksi menampilkan admin cost dan stamp duty.
  const coins = policy({
    additionalDiscountPct: 0,
    adminCost: 50_000,
    stampDuty: 10_000,
    insurers: [
      { insurer: "PT Asuransi Multi Artha Guna Tbk", share: 60, additionalFeePct: 0 },
      { insurer: "PT Asuransi Astra Buana", share: 40, additionalFeePct: 0, leader: true },
    ],
  })
  assert.deepEqual(
    recapRows([coins]).map((r) => [r.asuransi, r.Admin_Cost_OC, r.Admin_Cost, r.Stamp_Duty_OC, r.Stamp_Duty, r["(Income)/Beban"]]),
    [
      ["PT Asuransi Multi Artha Guna Tbk", 0, 0, 0, 0, -9_000_000],
      ["PT Asuransi Astra Buana", 50_000, 50_000, 10_000, 10_000, -6_000_000],
    ]
  )
  // Tanpa tanda leader: asuransi pertama (share terbesar).
  assert.deepEqual(
    recapRows([policy({ additionalDiscountPct: 0, adminCost: 50_000, stampDuty: 10_000 })]).map((r) => r.Admin_Cost_OC),
    [50_000, 0]
  )
  // Installment: penuh di cicilan pertama, tidak dibagi.
  const installments = recapRows([
    policy({
      additionalDiscountPct: 0,
      adminCost: 50_000,
      stampDuty: 10_000,
      insurers: [{ insurer: "PT Asuransi Astra Buana", share: 100, additionalFeePct: 0, leader: true }],
      premiumInstallments: [
        { no: 1, dueDate: "2026-08-05", pct: 50 },
        { no: 2, dueDate: "2027-02-05", pct: 50 },
      ],
    }),
  ])
  assert.deepEqual(
    installments.map((r) => [r.Instl, r.Premium_Gross_OC, r.Admin_Cost_OC, r.Stamp_Duty_OC]),
    [
      [1, 50_000_000, 50_000, 10_000],
      [2, 50_000_000, 0, 0],
    ]
  )
  // Per Polis: setelah Premium_Discount_IDR, di baris leader; (Income)/Beban tidak berubah.
  assert.deepEqual(
    RECAP_POLICY_HEADERS.slice(RECAP_POLICY_HEADERS.indexOf("Premium_Discount_IDR") + 1, RECAP_POLICY_HEADERS.indexOf("Commission_OC")),
    ["Admin_Cost_OC", "Admin_Cost_IDR", "Stamp_Duty_OC", "Stamp_Duty_IDR"]
  )
  assert.deepEqual(
    recapPolicyRows([coins]).map((r) => [r.asuransi, r.Admin_Cost_OC, r.Stamp_Duty_IDR, r["(Income)/Beban"]]),
    [
      ["PT Asuransi Multi Artha Guna Tbk", 0, 0, -9_000_000],
      ["PT Asuransi Astra Buana", 50_000, 10_000, -6_000_000],
    ]
  )
})
