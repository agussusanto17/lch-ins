import assert from "node:assert/strict"
import test from "node:test"

import ExcelJS from "exceljs"

import { FX, policyIdr, policyRate } from "../lib/calc"
import {
  brokerageIdr,
  feeIdr,
  monthlyProduction,
  premiumIdr,
  productionBy,
  productionTotal,
  type ProductionSum,
} from "../lib/data/analytics"
import type { Policy } from "../lib/data/types"
import type { CobOption } from "../lib/form-options"
import { lossRatio } from "../lib/loss-ratio"
import {
  insurerCobLossRatio,
  magAttachment,
  type LossRatioReportData,
  type LrPolicy,
} from "../lib/loss-ratio-report"
import { momReport } from "../lib/mom-report"
import { fillOjkProduction, ojkProduction } from "../lib/ojk-production"
import {
  draftForSave,
  fillPolicyImportTemplate,
  parseRate,
  policiesFromRows,
  POLICY_TEMPLATE_EXTRA,
  type PolicyImportContext,
} from "../lib/policy-import"
import {
  RECAP_POLICY_HEADERS,
  recapPolicyRows,
  recapRows,
  type RecapPolicy,
} from "../lib/production-recap"
import { reserveBasis } from "../lib/reserve-basis"

/** Kurs per polis dari kolom rate upload (tim finance LCH, 23 Desember 2026). */

const MAG = "PT Asuransi Multi Artha Guna Tbk"

const recap = (over: Partial<RecapPolicy>): RecapPolicy => ({
  policyNo: "P-1",
  parentPolicyNo: null,
  slipNo: null,
  type: "Baru",
  endorsementSeq: null,
  insuredName: "PT Contoh Satu",
  clientName: null,
  clientType: null,
  clientCodes: {},
  sourceCode: "LCH-ID",
  sourceName: "PT. LCH Insurance Brokers",
  cobCode: "01",
  cobName: "PROPERTY",
  coverCode: null,
  coverName: null,
  periodStart: "2026-02-01",
  periodEnd: "2027-02-01",
  productionDate: "2026-02-01",
  recordedDate: "2026-02-03",
  paidDate: null,
  currency: "USD",
  premium: 1_000,
  brokeragePct: 15,
  remarks: null,
  groupingInsured: "CONTOH GROUP",
  cobOjkClass: "Harta Benda",
  placementLocation: "Dalam Negeri",
  insurers: [{ insurer: MAG, share: 100, additionalFeePct: 10 }],
  ...over,
})

/** Dua polis USD di bulan yang sama dengan kurs berbeda, satu polis tanpa kurs, dan satu polis IDR. */
const POLICIES = [
  recap({ exchangeRate: 16_786 }),
  recap({ policyNo: "P-2", exchangeRate: 16_644 }),
  recap({ policyNo: "P-3" }),
  recap({ policyNo: "P-4", currency: "IDR", premium: 5_000_000, exchangeRate: null }),
]
const GROSS_IDR = 16_786_000 + 16_644_000 + 1_000 * FX.USD + 5_000_000

test("kurs polis: kurs upload, selain itu kurs tetap report; IDR selalu 1", () => {
  assert.equal(policyRate({ currency: "USD", exchangeRate: 16_786 }), 16_786)
  assert.equal(policyRate({ currency: "USD", exchangeRate: null }), FX.USD)
  assert.equal(policyRate({ currency: "USD" }), FX.USD)
  // Mata uang tanpa kurs tetap memakai kurs filenya.
  assert.equal(policyRate({ currency: "JPY", exchangeRate: 107.5 }), 107.5)
  assert.equal(policyRate({ currency: "IDR", exchangeRate: 16_786 }), 1)
  assert.equal(policyIdr(100, { currency: "USD", exchangeRate: 16_786 }), 1_678_600)
})

test("Rekap Produksi, Per Polis, Reserve Basis, dan MOM memakai kurs tiap polis", () => {
  const rows = recapRows(POLICIES)
  assert.deepEqual(
    rows.filter((r) => r["sub akun pnl"] === "COMM").map((r) => [r.policyno, r.rate, r.Premium_Gross]),
    [
      ["P-1", 16_786, 16_786_000],
      ["P-2", 16_644, 16_644_000],
      ["P-3", FX.USD, 1_000 * FX.USD],
      ["P-4", 1, 5_000_000],
    ]
  )
  const [perPolis] = recapPolicyRows(POLICIES)
  assert.deepEqual(
    [perPolis.rate, perPolis.Premium_Gross_OC, perPolis.Premium_Gross_IDR, perPolis.Commission_IDR, perPolis.EF_IDR],
    [16_786, 1_000, 16_786_000, -2_517_900, -1_678_600]
  )
  const [month] = reserveBasis(POLICIES)
  const commission = Math.round(GROSS_IDR * 15) / 100
  assert.equal(month.rows[0].commission, -commission)
  const mom = momReport(POLICIES, [], { start: "2026-02-01", end: "2026-02-28" })
  assert.equal(mom.current.indonesia[0].brokerage, Math.round(GROSS_IDR * 25) / 100)
})

test("Produksi OJK: LR 01, LR 02, dan Rincian memakai kurs tiap polis", () => {
  const data = ojkProduction(POLICIES)
  assert.deepEqual(
    data.lr01.map((r) => [r.policyCount, r.premium, r.income]),
    [[4, GROSS_IDR, Math.round(GROSS_IDR * 25) / 100]]
  )
  assert.equal(data.lr02[0].premium, GROSS_IDR)
  const wb = new ExcelJS.Workbook()
  fillOjkProduction(wb, POLICIES, { start: "2026-01-01", end: "2026-03-31" }, "2026-12-23")
  assert.equal(
    wb.getWorksheet("LR 01")!.getCell("A4").value,
    "Produksi per lini usaha dan lokasi penempatan. Periode bulan produksi 01 Jan 2026 s/d 31 Mar 2026; nilai dalam IDR, kurs dari upload polis bila ada, selain itu kurs tetap report."
  )
  const detail = wb.getWorksheet("Rincian")!
  assert.deepEqual([detail.getCell("K2").value, detail.getCell("L2").value], [1_000, 16_786_000])
})

test("loss ratio: premi memakai kurs polis, kolom OC tetap mata uang polis", () => {
  const policy: LrPolicy = {
    id: "p1",
    rootId: "p1",
    yearStart: "2026-02-01",
    policyNo: "P-1",
    type: "Baru",
    cobCode: "01",
    cob: "PROPERTY",
    account: "CONTOH GROUP",
    currency: "USD",
    exchangeRate: 16_786,
    premium: 1_000,
    discount: 50,
    brokeragePct: 15,
    insurers: [{ insurer: MAG, share: 100, additionalFeePct: 0 }],
  }
  const data = {
    policies: [policy],
    claims: [],
    attachment: { start: "2026-01-01", policies: { p1: recap({ exchangeRate: 16_786 }) }, claims: [], statusLabels: {} },
  } as unknown as LossRatioReportData
  assert.equal(insurerCobLossRatio(data)[0].all.total.gross, 16_786_000)
  const { values } = magAttachment(data)!.production[0]
  assert.deepEqual(
    [values.rate, values.Premium_Gross_OC, values.Premium_Gross, values.Premium_Discount_OC, values.Premium_Discount],
    [16_786, 1_000, 16_786_000, -50, -839_300]
  )

  // Loss ratio di form klaim: satu mata uang tidak dikonversi; campuran memakai kurs tiap polis.
  const usd = { premium: 1_000, discountAmount: 0, brokeragePct: 0, additionalFee: 0, currency: "USD", exchangeRate: 16_786 }
  assert.deepEqual([lossRatio([usd], []).currency, lossRatio([usd], []).premium], ["USD", 1_000])
  const mixed = lossRatio([usd, { ...usd, currency: "IDR", premium: 1_000_000, exchangeRate: null }], [])
  assert.deepEqual([mixed.currency, mixed.premium], ["IDR", 17_786_000])
})

test("Dashboard dan Report Operational memakai kurs polis", () => {
  const p = {
    premium: 1_000,
    currency: "USD",
    exchangeRate: 16_786,
    brokeragePct: 15,
    additionalFee: 100,
    sumInsured: 10_000,
    cob: "Property",
    insurers: [],
  } as unknown as Policy
  assert.equal(premiumIdr(p), 16_786_000)
  assert.equal(brokerageIdr(p), 2_517_900)
  assert.equal(feeIdr(p), 1_678_600)

  // Totalnya dari jumlah per kurs yang dihitung database, memakai kurs yang sama.
  const sum = (over: Partial<ProductionSum>): ProductionSum => ({
    month: "2026-02",
    cob: "Property",
    insurer: "PT Asuransi A",
    type: "Baru",
    currency: "USD",
    exchangeRate: 16_786,
    includeVat: false,
    policies: 3,
    premium: 1_000,
    brokerage: 150,
    sumInsured: 10_000,
    ...over,
  })
  const sums = [
    sum({}),
    sum({ exchangeRate: null, premium: 100, brokerage: 10, sumInsured: 0, policies: 1 }),
    sum({ currency: "IDR", exchangeRate: null, month: "2026-03", cob: "Motor Vehicle", includeVat: true, premium: 50_000_000, brokerage: 5_110_000, sumInsured: 0 }),
    sum({ currency: "IDR", exchangeRate: null, month: "2025-12", type: "Endorsement", premium: -1_000_000, brokerage: 0, sumInsured: 0 }),
  ]
  const total = productionTotal(sums, [{ cob: "Property", insurer: "PT Asuransi A", fee: 25_000, additionalDiscount: 5_000 }])
  assert.deepEqual(
    { ...total, brokerage: Math.round(total.brokerage) },
    {
      policies: 10,
      sumInsured: 167_860_000,
      premium: 16_786_000 + 1_620_000 + 50_000_000 - 1_000_000,
      // Brokerage incl. VAT dikeluarkan PPN-nya: 5.110.000 ÷ 1,022.
      brokerage: 2_517_900 + 162_000 + 5_000_000,
      fee: 25_000,
      additionalDiscount: 5_000,
    }
  )
  // Premi terbesar dulu; fee ikut COB dan asuransi polisnya.
  assert.deepEqual(
    productionBy("cob", sums, [{ cob: "Property", insurer: "PT Asuransi A", fee: 25_000, additionalDiscount: 0 }]).map((c) => [c.name, c.policies, c.premium, c.fee]),
    [
      ["Motor Vehicle", 3, 50_000_000, 0],
      ["Property", 7, 17_406_000, 25_000],
    ]
  )
  // Grafik hanya tahun yang diminta, dalam juta Rupiah.
  const months = monthlyProduction(sums, 2026)
  assert.deepEqual(months[1], { month: "Feb", premium: 18.4, brokerage: 2.7, policies: 4 })
  assert.deepEqual(months[2], { month: "Mar", premium: 50, brokerage: 5, policies: 3 })
  assert.equal(months[11].policies, 0)
})

test("kolom rate: IDR 1 atau kosong, kurs salah ketik ditolak", () => {
  for (const blank of [null, "", 0, "0"]) assert.deepEqual(parseRate(blank, "USD"), { rate: null })
  assert.deepEqual(parseRate(16_786, "USD"), { rate: 16_786 })
  assert.deepEqual(parseRate("16.786,50", "USD"), { rate: 16_786.5 })
  assert.deepEqual(parseRate(107.5, "JPY"), { rate: 107.5 })
  assert.deepEqual(parseRate(1, "IDR"), { rate: null })
  assert.deepEqual(parseRate(null, "IDR"), { rate: null })
  const error = (value: unknown, currency: string) => {
    const r = parseRate(value, currency)
    return "error" in r ? r.error : ""
  }
  assert.equal(error(16_786, "IDR"), "rate 16.786 untuk IDR; isi 1 atau kosongkan")
  assert.equal(error("kurs BI", "USD"), "rate bukan angka")
  // "16.786" di Excel berbahasa Inggris terbaca 16,786.
  assert.equal(
    error(16.786, "USD"),
    "rate 16,786 untuk USD tidak wajar (kurs tetap report 16.200); isi nilai Rupiah untuk 1 USD tanpa pemisah ribuan"
  )
  assert.match(error(1, "JPY"), /^rate 1 untuk JPY tidak wajar; isi nilai Rupiah untuk 1 JPY/)
  assert.match(error(-107, "JPY"), /tidak wajar/)
  // Tanpa kurs tetap, polis JPY tanpa rate akan terhitung 1:1.
  assert.equal(error(null, "JPY"), "rate kosong; JPY tidak punya kurs tetap report, isi nilai Rupiah untuk 1 JPY")
})

const HEADERS = [...RECAP_POLICY_HEADERS, ...POLICY_TEMPLATE_EXTRA] as string[]
const line = (values: Record<string, unknown>) =>
  HEADERS.map((h) => values[h] ?? (["Premium_Discount_OC", "Commission_OC", "EF_OC"].includes(h) ? 0 : null))

const CONTEXT: PolicyImportContext = {
  cobs: [{ id: "cob-01", code: "01", label: "Property", covers: [], deductibles: [] }] as unknown as CobOption[],
  insurers: [MAG, "PT Asuransi Astra Buana"],
  currencies: ["IDR", "USD"],
  sources: [{ id: "src-id", code: "LCH-ID", name: "PT. LCH Insurance Brokers" }],
  clients: [],
  policies: [],
}

test("upload: rate tersimpan per polis, dan Rekap Produksi yang diupload lagi menghasilkan kurs yang sama", () => {
  const base = {
    tipe: "NEW",
    sdate: "02/01/2026",
    edate: "02/01/2027",
    insured: "PT Contoh Satu",
    cob: "01 - PROPERTY",
    asuransi: "MAG",
    currency: "USD",
    Premium_Gross_OC: 1_000,
  }
  const result = policiesFromRows(
    [
      HEADERS,
      line({ ...base, policyno: "P-1", rate: 16_786 }),
      // Asuransi kedua tanpa rate ikut baris pertama polisnya.
      line({ ...base, policyno: "P-1", asuransi: "Astra Buana" }),
      line({ ...base, policyno: "P-2" }),
      line({ ...base, policyno: "P-3", currency: "IDR", rate: 1 }),
      line({ ...base, policyno: "P-4", rate: 16_786 }),
      line({ ...base, policyno: "P-4", rate: 16_644, asuransi: "Astra Buana" }),
      line({ ...base, policyno: "P-5", rate: 16.786 }),
    ],
    CONTEXT
  )
  assert.deepEqual(
    result.drafts.map((d) => [d.policyNo, draftForSave(d).exchangeRate]),
    [
      ["P-1", 16_786],
      ["P-2", null],
      ["P-3", null],
    ]
  )
  assert.deepEqual(
    result.rowErrors.map((e) => [e.row, e.message.split(";")[0]]),
    [
      [6, "P-4: rate berbeda antar baris polis ini"],
      [7, "P-4: rate berbeda antar baris polis ini"],
      [8, "rate 16,786 untuk USD tidak wajar (kurs tetap report 16.200)"],
    ]
  )

  const exported = recapPolicyRows([recap({ exchangeRate: 16_786 }), recap({ policyNo: "P-2" })])
  const again = policiesFromRows([HEADERS, ...exported.map((r) => line(r))], CONTEXT)
  assert.deepEqual(again.errors, [])
  assert.deepEqual(
    again.drafts.map((d) => [d.policyNo, d.exchangeRate]),
    [
      ["P-1", 16_786],
      ["P-2", FX.USD],
    ]
  )
})

test("template upload: rate bukan kolom abu-abu lagi dan dijelaskan di Petunjuk", () => {
  const wb = new ExcelJS.Workbook()
  fillPolicyImportTemplate(wb)
  const header = wb.getWorksheet("Per Polis")!.getRow(1)
  const cells = (header.values as string[]).slice(1)
  assert.equal(header.getCell(cells.indexOf("rate") + 1).font?.color, undefined)
  assert.equal(header.getCell(cells.indexOf("pdate") + 1).font?.color?.argb, "FF7F7F7F")
  const help = wb.getWorksheet("Petunjuk")!
  const texts = new Map(
    Array.from({ length: help.rowCount }, (_, i) => help.getRow(i + 1)).map((r) => [
      String(r.getCell(1).value),
      String(r.getCell(2).value),
    ])
  )
  assert.match(texts.get("rate") ?? "", /kurs tetap report \(USD 16\.200, SGD 12\.050, EUR 17\.600\)/)
  assert.doesNotMatch(texts.get("Kolom abu-abu") ?? "", /rate/)
})
