import assert from "node:assert/strict"
import test from "node:test"

import ExcelJS from "exceljs"

import type { CobOption } from "../lib/form-options"
import { momReport } from "../lib/mom-report"
import {
  changePolicyNo,
  clientFinder,
  draftForSave,
  existingDeclarations,
  fillPolicyImportTemplate,
  hiddenSheetRows,
  markPolicyImportErrors,
  matchCob,
  matchInsurer,
  matchPaymentModel,
  parseRecapDate,
  policiesFromRows,
  POLICY_IMPORT_ERROR_HEADER,
  policyImportSheet,
  POLICY_TEMPLATE_EXTRA,
  rowRanges,
  sheetRows,
  stripCode,
  type ExistingPolicy,
  type PolicyImportContext,
  type PolicyImportDraft,
} from "../lib/policy-import"
import {
  RECAP_POLICY_HEADERS,
  RECAP_POLICY_SYSTEM_VALUES,
  recapPolicyRows,
  recapRows,
  type RecapPolicy,
} from "../lib/production-recap"
import { reserveBasis } from "../lib/reserve-basis"

/** Upload polis format Per Polis (Agus dan Harry, 2 Desember 2026). */

const MAG = "PT Asuransi Multi Artha Guna Tbk"
const ASTRA = "PT Asuransi Astra Buana"

const COBS = [
  {
    id: "cob-01",
    code: "01",
    label: "Property",
    covers: [{ id: "cv-0101", code: "0101", name: "Property All Risk" }],
    deductibles: [],
  },
  {
    id: "cob-03",
    code: "03",
    label: "Marine Cargo",
    covers: [{ id: "cv-0301", code: "0301", name: "Marine Cargo" }],
    deductibles: [],
  },
] as unknown as CobOption[]

const existing = (over: Partial<ExistingPolicy>): ExistingPolicy => ({
  id: "p-old",
  policyNo: "OLD/001",
  type: "Baru",
  insuredName: "PT LAMA",
  cob: "Property",
  insurer: MAG,
  inceptionDate: "2026-01-01",
  expiryDate: "2026-12-31",
  currency: "IDR",
  premium: 1_000_000,
  slipPart: null,
  parentPolicyId: null,
  placingSlipId: null,
  ...over,
})

const context = (policies: ExistingPolicy[] = []): PolicyImportContext => ({
  cobs: COBS,
  insurers: [MAG, ASTRA, "PT Asuransi Central Asia"],
  currencies: ["IDR", "USD"],
  clients: [{ id: "4f1c1c1e-1b8a-4f8f-9e7a-2f4f6d6b2a10", name: "PT Bali Permai Crafindo" }],
  policies,
})

const HEADERS = [...RECAP_POLICY_HEADERS, ...POLICY_TEMPLATE_EXTRA] as string[]
/** Template upload: tanpa kolom sum insured bagian asuransi, TSI polis di kolom TSI. */
const TEMPLATE_HEADERS = HEADERS.filter((h) => !RECAP_POLICY_SYSTEM_VALUES.includes(h))

/** Kolom nilai wajib (Harry, 4 Desember 2026) yang di file diisi 0 bila tidak ada. */
const ZERO_REQUIRED: Record<string, number> = { Premium_Discount_OC: 0, Commission_OC: 0, EF_OC: 0 }

/** Satu baris file dari kolom yang diisi; kolom nilai wajib 0, kolom lain kosong. */
function row(values: Record<string, unknown>): unknown[] {
  return HEADERS.map((h) => (h in values ? values[h] : (ZERO_REQUIRED[h] ?? null)))
}

const base = {
  policyno: "PAR/2026/0001",
  tipe: "NEW",
  sdate: "01/15/2026",
  edate: "01/15/2027",
  insured: "D45BP00001 - PT Bali Permai Crafindo",
  cob: "01 - PROPERTY",
  toc: "0101 - Property All Risk",
  asuransi: "MAG",
  currency: "IDR",
}

test("tanggal Rekap MM/DD/YYYY, nama asuransi singkatan, kode di depan nama", () => {
  assert.equal(parseRecapDate("05/01/2026"), "2026-05-01")
  // Angka pertama lebih dari 12: hari/bulan.
  assert.equal(parseRecapDate("31/12/2026"), "2026-12-31")
  assert.equal(parseRecapDate("2026-02-30"), null)
  assert.equal(parseRecapDate(new Date(Date.UTC(2026, 6, 4))), "2026-07-04")
  assert.equal(parseRecapDate(46023), "2026-01-01")
  assert.equal(matchInsurer("MAG", [MAG, ASTRA]), MAG)
  assert.equal(matchInsurer("pt asuransi multi artha guna tbk.", [MAG]), MAG)
  assert.equal(matchInsurer("Astra Buana", [MAG, ASTRA]), ASTRA)
  assert.equal(matchInsurer("LIPPO", [MAG, ASTRA]), null)
  // Singkatan yang cocok dengan dua asuransi tidak dipakai.
  assert.equal(matchInsurer("AB", [ASTRA, "PT Asuransi Artha Bersama"]), null)
  assert.equal(matchInsurer("AB", [ASTRA, "PT Asuransi Bintang"]), ASTRA)
  assert.equal(matchCob("03 - MARINE CARGO", COBS)?.label, "Marine Cargo")
  assert.equal(matchCob("Marine Cargo", COBS)?.label, "Marine Cargo")
  assert.equal(matchCob("PAR", COBS), null)
  assert.equal(stripCode("D45BL00001 - BUANA LINTAS LAUTAN TBK"), "BUANA LINTAS LAUTAN TBK")
  assert.equal(stripCode("PT. ABC - XYZ"), "PT. ABC - XYZ")
})

test("klien ditautkan walau PT, CV, atau Tbk tidak ditulis di rekap finance (23 Desember 2026)", () => {
  const find = clientFinder([
    { name: "PT Maju Jaya" },
    { name: "PT. Laut Biru Tbk" },
    { name: "CV Sinar Abadi" },
    { name: "PT Karya Utama" },
    { name: "CV Karya Utama" },
    { name: "Budi Santoso" },
    { name: "PT Kembar" },
    { name: "PT. KEMBAR" },
  ])
  const name = (text: string) => find(text)?.name ?? null
  assert.equal(name("MAJU JAYA"), "PT Maju Jaya")
  assert.equal(name("Maju Jaya, PT"), "PT Maju Jaya")
  assert.equal(name("pt. maju  jaya"), "PT Maju Jaya")
  assert.equal(name("LAUT BIRU"), "PT. Laut Biru Tbk")
  assert.equal(name("PT Laut Biru (Persero)"), "PT. Laut Biru Tbk")
  assert.equal(name("SINAR ABADI"), "CV Sinar Abadi")
  assert.equal(name("BUDI SANTOSO"), "Budi Santoso")
  // PT dan CV bernama sama adalah dua badan usaha: tanpa PT atau CV tidak jelas yang mana.
  assert.equal(name("PT Karya Utama"), "PT Karya Utama")
  assert.equal(name("CV Karya Utama"), "CV Karya Utama")
  assert.equal(name("KARYA UTAMA"), null)
  assert.equal(name("PT Sinar Abadi"), null)
  // Klien kembar dan nama yang hanya mirip tidak ditautkan.
  assert.equal(name("KEMBAR"), null)
  assert.equal(name("PT Kembar"), null)
  assert.equal(name("MAJU JAYA SENTOSA"), null)
  assert.equal(name("PT"), null)
})

test("polis dan deklarasi upload mendapat klien dari nama tanpa PT", () => {
  const result = policiesFromRows(
    [
      HEADERS,
      row({ ...base, insured: "D45BP00001 - BALI PERMAI CRAFINDO", Premium_Gross_OC: 1_000_000 }),
      row({
        ...base,
        policyno: "MOP/2026/0001",
        CERTIFICATENO: "000001",
        cob: "03 - MARINE CARGO",
        toc: null,
        insured: "BALI PERMAI CRAFINDO",
        "Tanggal Berlaku": "02/01/2026",
        Premium_Gross_OC: 500_000,
      }),
      row({ ...base, policyno: "PAR/2026/0002", insured: "BALI PERMAI", Premium_Gross_OC: 1_000_000 }),
    ],
    { ...context(), acceptMissingParents: true }
  )
  assert.deepEqual(result.errors, [])
  assert.deepEqual(Object.fromEntries(result.drafts.map((d) => [`${d.type} ${d.policyNo}`, d.clientId])), {
    "Baru PAR/2026/0001": "4f1c1c1e-1b8a-4f8f-9e7a-2f4f6d6b2a10",
    "Deklarasi 000001": "4f1c1c1e-1b8a-4f8f-9e7a-2f4f6d6b2a10",
    "Baru PAR/2026/0002": null,
  })
})

test("baris per asuransi digabung jadi satu polis co-insurance, cicilan dijumlah", () => {
  const rows = [
    ["Template upload polis"],
    HEADERS,
    // MAG 60%: dua baris cicilan, masing-masing 30 jt.
    row({
      ...base,
      Premium_Gross_OC: 30_000_000,
      Premium_Discount_OC: -1_500_000,
      Commission_OC: -4_500_000,
      EF_OC: -3_000_000,
      "O/I-SPONSORSHIP_OC": -500_000,
      "MARKETING-CASHBACK_OC": 1_000_000,
      TSI: 10_000_000_000,
      Object: "Gudang Denpasar",
      Instl: 1,
    }),
    row({ ...base, Instl: 2, Premium_Gross_OC: 30_000_000, Premium_Discount_OC: -1_500_000, Commission_OC: -4_500_000, EF_OC: -3_000_000 }),
    // Astra 40%.
    row({ ...base, asuransi: ASTRA, Premium_Gross_OC: 40_000_000, Premium_Discount_OC: -2_000_000, Commission_OC: -6_000_000 }),
  ]
  const result = policiesFromRows(rows, context())
  assert.deepEqual(result.errors, [])
  assert.equal(result.read, 3)
  assert.equal(result.drafts.length, 1)
  const d = result.drafts[0]
  assert.deepEqual(d.rows, [3, 4, 5])
  assert.equal(d.type, "Baru")
  assert.equal(d.insuredName, "PT Bali Permai Crafindo")
  // Klien dengan nama sama di Database Klien ditautkan.
  assert.equal(d.clientId, "4f1c1c1e-1b8a-4f8f-9e7a-2f4f6d6b2a10")
  assert.equal(d.cob, "Property")
  assert.equal(d.typeOfCover, "Property All Risk")
  assert.equal(d.inceptionDate, "2026-01-15")
  assert.equal(d.expiryDate, "2027-01-15")
  assert.equal(d.premium, 100_000_000)
  assert.equal(d.discountAmount, 5_000_000)
  assert.equal(d.brokeragePct, 15)
  assert.equal(d.sumInsured, 10_000_000_000)
  assert.equal(d.riskLocation, "Gudang Denpasar")
  assert.equal(d.sponsorshipAmount, 500_000)
  assert.equal(d.cashbackAmount, 1_000_000)
  assert.deepEqual(d.insurers, [
    { insurer: MAG, share: 60, role: "As Leader", additionalFeePct: 10 },
    { insurer: ASTRA, share: 40, role: "As Member", additionalFeePct: 0 },
  ])
  assert.equal(d.duplicate, "")
  assert.equal("rows" in draftForSave(d), false)
})

test("Rekap Produksi menulis ulang nilai file dari polis hasil upload", () => {
  const rows = [
    HEADERS,
    row({
      ...base,
      Premium_Gross_OC: 60_000_000,
      Premium_Discount_OC: -3_000_000,
      Commission_OC: -9_000_000,
      EF_OC: -6_000_000,
      "O/I-SPONSORSHIP_OC": -500_000,
      "MARKETING-CASHBACK_OC": 1_000_000,
      "EXPENSE-COMMISIONS_OC": 750_000,
      "MARKETING-REFERRAL FEE_OC": 250_000,
      "MARKETING-PREMI BEBAN LCH_OC": 100_000,
      "MARKETING-DISCOUNT BEBAN LCH_OC": 600_000,
    }),
    row({ ...base, asuransi: ASTRA, Premium_Gross_OC: 40_000_000, Premium_Discount_OC: -2_000_000, Commission_OC: -6_000_000 }),
  ]
  const [d] = policiesFromRows(rows, context()).drafts
  const recap: RecapPolicy = {
    policyNo: d.policyNo,
    parentPolicyNo: null,
    slipNo: null,
    type: d.type,
    endorsementSeq: null,
    insuredName: d.insuredName,
    clientName: null,
    clientType: null,
    clientCodes: {},
    sourceCode: null,
    sourceName: null,
    cobCode: "01",
    cobName: "PROPERTY",
    coverCode: null,
    coverName: null,
    periodStart: d.inceptionDate,
    periodEnd: d.expiryDate,
    productionDate: d.inceptionDate,
    recordedDate: "2026-12-02",
    paidDate: null,
    currency: d.currency,
    premium: d.premium,
    discount: d.discountAmount,
    additionalDiscountPct: d.additionalDiscountPct,
    brokeragePct: d.brokeragePct,
    remarks: null,
    groupingInsured: null,
    cobOjkClass: null,
    placementLocation: null,
    insurers: d.insurers.map((i) => ({ insurer: i.insurer, share: i.share, additionalFeePct: i.additionalFeePct })),
    other: {
      sponsorship: d.sponsorshipAmount,
      cashback: d.cashbackAmount,
      commissionExpense: d.commissionExpenseAmount,
      referralFee: d.referralFeeAmount,
      lchPremiumExpense: d.lchPremiumExpenseAmount,
    },
  }
  // Satu polis 100 jt: beban dari file dibagi ulang sesuai share (MAG 60%, Astra 40%).
  const perPolicy = recapPolicyRows([recap])
  const mag = perPolicy.find((r) => r.asuransi === MAG)!
  assert.deepEqual(
    [
      mag.Premium_Gross_OC,
      mag.Premium_Discount_OC,
      mag.Commission_OC,
      mag.EF_OC,
      mag["O/I-SPONSORSHIP_OC"],
      mag["MARKETING-CASHBACK_OC"],
      mag["EXPENSE-COMMISIONS_OC"],
      mag["MARKETING-REFERRAL FEE_OC"],
      mag["MARKETING-PREMI BEBAN LCH_OC"],
      mag["MARKETING-DISCOUNT BEBAN LCH_OC"],
    ],
    [60_000_000, -3_000_000, -9_000_000, -6_000_000, -300_000, 600_000, 450_000, 150_000, 60_000, 360_000]
  )
  const total = (key: keyof (typeof perPolicy)[number]) =>
    perPolicy.reduce((s, r) => s + Number(r[key]), 0)
  assert.equal(total("O/I-SPONSORSHIP_OC"), -500_000)
  assert.equal(total("MARKETING-CASHBACK_OC"), 1_000_000)
  assert.equal(total("MARKETING-DISCOUNT BEBAN LCH_OC"), 600_000)

  // Sheet Rekap Produksi: satu baris per sub akun.
  const accounts = recapRows([recap])
    .filter((r) => r.asuransi === MAG)
    .map((r) => [r["akun pnl"], r["sub akun pnl"], r["(Income)/Beban"]])
  assert.deepEqual(accounts, [
    ["INCOME", "COMM", -9_000_000],
    ["INCOME", "EF", -6_000_000],
    ["EXPENSE", "MARKETING-DISCOUNT BEBAN LCH", 360_000],
    ["INCOME", "O/I-SPONSORSHIP", -300_000],
    ["EXPENSE", "COMM EXPENSE", 450_000],
    ["EXPENSE", "MARKETING-CASHBACK", 600_000],
    ["EXPENSE", "MARKETING-REFERRAL FEE", 150_000],
    ["EXPENSE", "MARKETING-PREMI BEBAN LCH", 60_000],
  ])

  // Reserve Basis dan Laporan MOM ikut terisi.
  const [month] = reserveBasis([recap])
  const r = month.rows[0]
  assert.deepEqual(
    [r.sponsorship, r.commissionExpense, r.cashback, r.referralFee, r.lchPremiumExpense, r.marketingDiscount],
    [-500_000, 750_000, 1_000_000, 250_000, 100_000, 600_000]
  )
  const mom = momReport([recap], [], { start: "2026-01-01", end: "2026-01-31" })
  assert.deepEqual(mom.current.indonesia[0], {
    // Komisi 15 jt + EF MAG 6 jt.
    brokerage: 21_000_000,
    margin: 0,
    sponsorship: 500_000,
    commissionExpense: 750_000,
    cashback: 1_000_000,
    referralFee: 250_000,
    marketingDiscount: 600_000,
    lchPremiumExpense: 100_000,
  })
})

test("endorsement di bawah polis di file yang sama disimpan sesudah polis induknya", () => {
  const rows = [
    HEADERS,
    row({
      ...base,
      policyno: "PAR/2026/0001",
      tipe: "ENDORSE",
      CERTIFICATENO: "PAR/2026/0001-END1",
      "Tanggal Berlaku": "03/01/2026",
      Premium_Gross_OC: -10_000_000,
      Commission_OC: 1_500_000,
    }),
    row({ ...base, Premium_Gross_OC: 100_000_000, Commission_OC: -15_000_000 }),
  ]
  const result = policiesFromRows(rows, context())
  assert.deepEqual(result.errors, [])
  assert.deepEqual(
    result.drafts.map((d) => [d.type, d.policyNo, d.parentPolicyNo, d.inceptionDate, d.premium, d.brokeragePct]),
    [
      ["Baru", "PAR/2026/0001", null, "2026-01-15", 100_000_000, 15],
      // Pengembalian premi: komisi positif, brokerage tetap 15%.
      ["Endorsement", "PAR/2026/0001-END1", "PAR/2026/0001", "2026-03-01", -10_000_000, 15],
    ]
  )
})

test("nomor yang sudah ada dilewati; isi sama dengan nomor lain ditandai dobel", () => {
  const ci = existing({
    id: "p-ci",
    policyNo: "001/LCH-PLCMT/CI-PAR/I/2026",
    insuredName: "PT Bali Permai Crafindo",
    inceptionDate: "2026-01-15",
    expiryDate: "2027-01-15",
    premium: 100_000_000,
  })
  const rows = [
    HEADERS,
    row({ ...base, Premium_Gross_OC: 100_000_000, Commission_OC: -15_000_000 }),
    row({ ...base, policyno: "OLD/001", Premium_Gross_OC: 5_000_000 }),
  ]
  const result = policiesFromRows(rows, context([ci, existing({})]))
  assert.deepEqual(result.skipped, [{ rows: [3], policyNo: "OLD/001" }])
  assert.equal(result.drafts.length, 1)
  assert.equal(result.drafts[0].duplicate, "DOBEL? isi sama dengan 001/LCH-PLCMT/CI-PAR/I/2026")
})

test("deklarasi hanya di bawah polis MOP dari slip yang sudah ada", () => {
  const mop = existing({
    id: "p-mop",
    policyNo: "45031124000792",
    cob: "Marine Cargo",
    placingSlipId: "slip-1",
    inceptionDate: "2026-01-01",
    expiryDate: "2026-12-31",
  })
  const cargo = { ...base, cob: "03 - MARINE CARGO", toc: "", policyno: "45031124000792" }
  const rows = [
    HEADERS,
    row({ ...cargo, CERTIFICATENO: "45031124000792-2582", "Tanggal Berlaku": "02/10/2026", Premium_Gross_OC: 500_000, Commission_OC: -75_000, "O/I-MARGIN_OC": -50_000 }),
    row({ ...cargo, policyno: "MOP/LAIN", CERTIFICATENO: "MOP/LAIN-1", "Tanggal Berlaku": "02/10/2026", Premium_Gross_OC: 500_000 }),
  ]
  const result = policiesFromRows(rows, context([mop]))
  assert.deepEqual(
    result.drafts.map((d) => [d.type, d.policyNo, d.parentPolicyNo, d.clientPremium]),
    [["Deklarasi", "45031124000792-2582", "45031124000792", 550_000]]
  )
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0], /^Baris 3: MOP\/LAIN-1: polis MOP MOP\/LAIN belum ada/)
})

test("MARKETING-DISCOUNT BEBAN LCH boleh di deklarasi MOP, tidak di endorsement", () => {
  // Deklarasi ikut additional discount slip open cover (4 Desember 2026).
  const mop = existing({
    id: "p-mop",
    policyNo: "45031124000792",
    cob: "Marine Cargo",
    placingSlipId: "slip-1",
  })
  const cargo = { ...base, cob: "03 - MARINE CARGO", toc: "", policyno: "45031124000792" }
  const rows = [
    HEADERS,
    row({ ...cargo, CERTIFICATENO: "45031124000792-2583", "Tanggal Berlaku": "02/10/2026", Premium_Gross_OC: 500_000, Commission_OC: -75_000, "MARKETING-DISCOUNT BEBAN LCH_OC": 50_000 }),
    row({ ...base, tipe: "ENDORSE", policyno: "OLD/001", CERTIFICATENO: "OLD/001-E1", "Tanggal Berlaku": "03/01/2026", Premium_Gross_OC: 100_000, "MARKETING-DISCOUNT BEBAN LCH_OC": 5_000 }),
  ]
  const result = policiesFromRows(rows, context([mop, existing({})]))
  assert.deepEqual(
    result.drafts.map((d) => [d.type, d.policyNo, d.additionalDiscountPct]),
    [["Deklarasi", "45031124000792-2583", 10]]
  )
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0], /MARKETING-DISCOUNT BEBAN LCH hanya untuk polis NEW, RENEWAL, dan deklarasi MOP/)
})

test("baris salah dilaporkan per nomor baris dan tidak ikut disimpan", () => {
  const rows = [
    HEADERS,
    row({ ...base, asuransi: "LIPPO", Premium_Gross_OC: 1_000_000 }),
    row({ ...base, policyno: "P2", tipe: "ENDORSE", CERTIFICATENO: "P2-E1", Premium_Gross_OC: 1_000_000 }),
    // Komisi positif pada polis baru: tanda terbalik.
    row({ ...base, policyno: "P3", Premium_Gross_OC: 1_000_000, Commission_OC: 150_000 }),
    row({ ...base, policyno: "P4", Premium_Gross_OC: 1_000_000, Commission_OC: -150_000 }),
  ]
  const result = policiesFromRows(rows, context())
  assert.deepEqual(result.drafts.map((d) => d.policyNo), ["P4"])
  assert.equal(result.failed, 3)
  assert.match(result.errors[0], /^Baris 2: asuransi "LIPPO" tidak ada di Master Data/)
  assert.match(result.errors[1], /^Baris 3: .*Tanggal Berlaku wajib/)
  assert.match(result.errors[2], /^Baris 4: P3: komisi harus searah dengan premi/)
})

test("file tanpa kolom wajib ditolak; template berisi kolom Per Polis dan petunjuk", async () => {
  assert.match(
    policiesFromRows([["policyno", "tipe"]], context()).fileErrors[0],
    /^Kolom wajib belum ada: sdate, edate, insured, cob, asuransi, currency, Premium_Gross_OC, Premium_Discount_OC, Commission_OC, /
  )
  // Kolom komisi terhapus: ditolak, bukan polis dengan brokerage 0.
  const noCommission = HEADERS.filter((h) => h !== "Commission_OC")
  assert.deepEqual(policiesFromRows([noCommission], context()).fileErrors, [
    "Kolom wajib belum ada: Commission_OC. Pakai template Per Polis.",
  ])
  assert.equal(policiesFromRows([["Nama"]], context()).fileErrors.length, 1)

  const wb = new ExcelJS.Workbook()
  fillPolicyImportTemplate(wb)
  const read = new ExcelJS.Workbook()
  await read.xlsx.load(await wb.xlsx.writeBuffer())
  assert.deepEqual(read.worksheets.map((w) => w.name), ["Per Polis", "Petunjuk"])
  const headers = (read.getWorksheet("Per Polis")!.getRow(1).values as unknown[]).slice(1)
  assert.deepEqual(headers, TEMPLATE_HEADERS)
  // Kolom yang diisi sistem berwarna abu-abu, kolom wajib kuning.
  const fill = (h: string) => {
    const cell = read.getWorksheet("Per Polis")!.getRow(1).getCell(TEMPLATE_HEADERS.indexOf(h) + 1)
    return (cell.fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb
  }
  assert.equal(fill("Premium_Gross_IDR"), "FFE7E6E6")
  assert.equal(fill("Premium_Gross_OC"), "FFFFF2CC")
  for (const h of ["Premium_Discount_OC", "Commission_OC", "EF_OC"]) assert.equal(fill(h), "FFFFF2CC")
  assert.equal(fill("O/I-SPONSORSHIP_OC"), undefined)
})

test("premi, diskon, komisi, dan EF wajib diisi; 0 boleh, sel kosong ditolak", () => {
  const line = { ...base, Premium_Gross_OC: 10_000_000, Commission_OC: -1_000_000 }
  // Diskon dan EF kosong: ditolak, bukan dibaca 0 diam-diam.
  const blank = policiesFromRows(
    [HEADERS, row({ ...line, Premium_Discount_OC: null, EF_OC: "" })],
    context()
  )
  assert.equal(blank.drafts.length, 0)
  assert.deepEqual(blank.errors, ["Baris 2: Premium_Discount_OC, EF_OC kosong; isi 0 bila tidak ada"])
  const noPremium = policiesFromRows([HEADERS, row({ ...line, Premium_Gross_OC: null })], context())
  assert.deepEqual(noPremium.errors, ["Baris 2: Premium_Gross_OC kosong; isi 0 bila tidak ada"])
  // Kolom yang lupa diisi di seluruh file: satu pesan dengan rentang baris, bukan satu per baris.
  const many = policiesFromRows(
    [HEADERS, ...["A/1", "A/2", "A/3", "A/4"].map((no) => row({ ...line, policyno: no, EF_OC: null }))],
    context()
  )
  assert.deepEqual([many.errors, many.failed], [["Baris 2–5: EF_OC kosong; isi 0 bila tidak ada"], 4])
  // Diisi 0: tersimpan tanpa diskon dan EF.
  const zero = policiesFromRows([HEADERS, row({ ...line, Premium_Discount_OC: 0, EF_OC: 0 })], context())
  assert.deepEqual(zero.errors, [])
  assert.deepEqual(
    [zero.drafts[0].discountAmount, zero.drafts[0].brokeragePct, zero.drafts[0].insurers[0].additionalFeePct],
    [0, 10, 0]
  )
})

/** Polis uji Harry (2 Desember 2026): baris COMM, baris EF di kolom komisi, lalu keduanya disalin. */
const BHARAT = {
  policyno: "45020126001908",
  tipe: "RENEWAL",
  sdate: "01/06/2026",
  edate: "01/06/2027",
  insured: "D45BH00017 - BHARAT KIRPALANI",
  cob: "01 - PROPERTY",
  asuransi: "PT Asuransi Multi Artha Guna Tbk",
  currency: "IDR",
}
const BHARAT_COMM = { ...BHARAT, Premium_Gross_OC: 6_250_000, Premium_Discount_OC: -937_500, Commission_OC: -625_000, EF_OC: -937_500 }
const BHARAT_EF = { ...BHARAT, Premium_Gross_OC: 0, Premium_Discount_OC: 0, Commission_OC: -937_500 }

test("baris dobel di file ditandai dan polisnya ditahan, tidak dijumlah", () => {
  const result = policiesFromRows(
    [HEADERS, row(BHARAT_COMM), row(BHARAT_EF), row(BHARAT_COMM), row(BHARAT_EF)],
    context()
  )
  // Sebelumnya: satu polis dengan premi 12.500.000 dan brokerage 25%.
  assert.deepEqual(result.drafts, [])
  assert.deepEqual([result.read, result.failed], [4, 4])
  // Tanpa sertifikat dan cicilan: dobel tidak bisa dibedakan dari cicilan, jadi polisnya ditahan.
  assert.deepEqual(result.duplicateRows, [
    { row: 4, sameAs: 2, policyNo: "45020126001908", held: true },
    { row: 5, sameAs: 3, policyNo: "45020126001908", held: true },
  ])
  assert.deepEqual(result.errors, [
    "Baris 3: 45020126001908 premi 0 dan Commission_OC -937.500 sama dengan EF_OC baris 2: EF itu sudah tercatat di sana, hapus baris ini. Polisnya belum disimpan.",
    "Baris 4: 45020126001908 sama persis dengan baris 2 (dobel). Hapus salah satu; bila itu cicilan atau objek lain, isi kolom Instl atau CERTIFICATENO. Polisnya belum disimpan.",
    "Baris 5: 45020126001908 sama persis dengan baris 3 (dobel). Hapus salah satu; bila itu cicilan atau objek lain, isi kolom Instl atau CERTIFICATENO. Polisnya belum disimpan.",
  ])

  // Sesudah dirapikan: satu baris, nilainya sama dengan rekap asuransi.
  const [d] = policiesFromRows([HEADERS, row(BHARAT_COMM)], context()).drafts
  assert.deepEqual(
    [d.premium, d.discountAmount, d.brokeragePct, d.insurers[0].additionalFeePct],
    [6_250_000, 937_500, 10, 15]
  )
})

test("cicilan bernominal sama dijumlah bila bernomor Instl, ditahan bila tidak jelas", () => {
  const part = { ...BHARAT, Premium_Gross_OC: 1_562_500, Commission_OC: -156_250 }
  const run = (...list: Record<string, unknown>[]) => policiesFromRows([HEADERS, ...list.map(row)], context())
  const ok = run({ ...part, Instl: 1 }, { ...part, Instl: 2 }, { ...part, Instl: 3 }, { ...part, Instl: 4 })
  assert.deepEqual(ok.errors, [])
  assert.deepEqual([ok.drafts[0].premium, ok.drafts[0].brokeragePct], [6_250_000, 10])

  // Cicilan ke-2 tertulis dua kali persis sama: dobel, tidak dihitung; polisnya tetap tersimpan.
  const twice = run({ ...part, Instl: 1 }, { ...part, Instl: 2 }, { ...part, Instl: 2 })
  assert.deepEqual(twice.duplicateRows, [{ row: 4, sameAs: 3, policyNo: "45020126001908", held: false }])
  assert.deepEqual([twice.drafts[0].premium, twice.drafts[0].rows], [3_125_000, [2, 3]])
  // Cicilan ke-2 dua kali dengan nilai beda: ditahan.
  const conflict = run({ ...part, Instl: 1 }, { ...part, Instl: 2 }, { ...part, Instl: 2, Premium_Gross_OC: 1_000_000 })
  assert.equal(conflict.drafts.length, 0)
  assert.match(conflict.errors[0], /^Baris 4: .*sertifikat dan cicilan yang sama dengan baris 3, tapi nilainya beda/)
  // Sebagian bernomor: kemungkinan baris total ikut tertulis.
  const mixed = run({ ...part, Instl: 1 }, { ...part, Instl: 2 }, { ...part, Premium_Gross_OC: 3_125_000 })
  assert.equal(mixed.drafts.length, 0)
  assert.match(mixed.errors[0], /^Baris 4: 45020126001908 CERTIFICATENO dan Instl-nya kosong/)
  // Nilai beda tanpa nomor cicilan, dan EF yang belum ada di baris utamanya.
  const differ = run({ ...part, Premium_Gross_OC: 5_000_000 }, part)
  assert.match(differ.errors[0], /^Baris 3: .*nilainya beda\. Gabungkan jadi satu baris/)
  const lostEf = run({ ...BHARAT_COMM, EF_OC: 0 }, BHARAT_EF)
  assert.match(lostEf.errors[0], /^Baris 3: .*pindahkan nilainya ke EF_OC baris 2/)
  assert.match(run({ ...part, Instl: "INSTL 1" }).errors[0], /harus nomor cicilan/)
})

/** File uji Harry (4 Desember 2026): polis Marine Hull per kapal (CERTIFICATENO), lalu disalin dua kali. */
const HULL_COBS = [
  ...COBS,
  { id: "cob-04", code: "04", label: "Marine Hull", covers: [{ id: "cv-0401", code: "0401", name: "Marine Hull" }], deductibles: [] },
] as unknown as CobOption[]
const HULL = {
  policyno: "45040125014529",
  tipe: "RENEWAL",
  sdate: "07/31/2025",
  edate: "07/30/2026",
  "Tanggal Berlaku": "07/31/2025",
  insured: "D45PM00004 - PELAYARAN MITRA BAHARI SENTOSA",
  cob: "04 - MARINE HULL",
  toc: "0401 - Marine Hull",
  asuransi: "PT Asuransi Multi Artha Guna Tbk",
  currency: "USD",
}

test("sertifikat berbeda dengan premi sama dijumlah; sertifikat yang sama dua kali tidak dihitung", () => {
  const vessel = (cert: string, premium: number, tipe = "RENEWAL") =>
    row({ ...HULL, tipe, CERTIFICATENO: cert, Premium_Gross_OC: premium, Commission_OC: -premium * 0.04875 })
  const list = [
    vessel("000001", 1_781.25),
    vessel("000002", 1_781.25),
    vessel("000003", 3_016.25),
    vessel("000004", 3_016.25),
    vessel("000103", 5_557.5, "NEW"),
  ]
  const result = policiesFromRows([HEADERS, ...list, ...list], { ...context(), cobs: HULL_COBS })
  assert.deepEqual(result.errors, [])
  // Sebelumnya baris 3 (000002) ditandai dobel dengan baris 2 (000001) karena preminya sama.
  assert.deepEqual(
    result.duplicateRows.map((d) => [d.row, d.sameAs, d.held]),
    [[7, 2, false], [8, 3, false], [9, 4, false], [10, 5, false], [11, 6, false]]
  )
  const [d] = result.drafts
  assert.deepEqual(
    [d.type, d.policyNo, d.premium, d.brokeragePct, d.currency, d.rows],
    // Komisi 738,68 dari premi 15.152,50: tetap 4,875%, bukan 4,874971%.
    ["Renewal", "45040125014529", 15_152.5, 4.875, "USD", [2, 3, 4, 5, 6]]
  )
  // Kapal NEW di polis yang sama digabung ke polis Renewal, dan disebut.
  assert.deepEqual(result.mergedTypes, [{ policyNo: "45040125014529", baru: 1, renewal: 4 }])
  assert.equal(rowRanges(d.rows), "2–6")
  assert.equal(rowRanges([2, 3, 4, 9, 11, 12]), "2–4, 9, 11–12")
})

test("NEW bersertifikat jadi deklarasi hanya di polis MOP atau COB Marine Cargo", () => {
  const mop = existing({ id: "p-mop", policyNo: "MOP/001", cob: "Marine Cargo", placingSlipId: "slip-1" })
  const ctx = { ...context([mop]), cobs: HULL_COBS, mopPolicyNos: ["MOP/001"] }
  const line = { ...HULL, tipe: "NEW", currency: "IDR", Premium_Gross_OC: 1_000_000, Commission_OC: -100_000 }
  const viaMop = policiesFromRows([HEADERS, row({ ...line, policyno: "MOP/001", CERTIFICATENO: "C-1", sdate: "01/01/2026", edate: "12/31/2026", "Tanggal Berlaku": "02/01/2026", cob: "03 - MARINE CARGO" })], ctx)
  assert.deepEqual(viaMop.drafts.map((d) => [d.type, d.policyNo, d.parentPolicyNo]), [["Deklarasi", "C-1", "MOP/001"]])
  // Kargo bersertifikat tanpa polis MOP di sistem: tetap deklarasi, jadi ditolak.
  const noMop = policiesFromRows([HEADERS, row({ ...line, policyno: "MOP/LAIN", CERTIFICATENO: "C-2", cob: "03 - MARINE CARGO" })], ctx)
  assert.match(noMop.errors[0], /polis MOP MOP\/LAIN belum ada/)
  // Kapal baru di polis hull: bagian polis Baru.
  const hull = policiesFromRows([HEADERS, row({ ...line, policyno: "HULL/NEW", CERTIFICATENO: "000001" })], ctx)
  assert.deepEqual(hull.drafts.map((d) => [d.type, d.policyNo, d.premium]), [["Baru", "HULL/NEW", 1_000_000]])
  // Baris tanpa sertifikat di antara baris bersertifikat: kemungkinan baris total, ditahan.
  const total = policiesFromRows(
    [HEADERS, row({ ...line, policyno: "HULL/2", CERTIFICATENO: "000001" }), row({ ...line, policyno: "HULL/2" })],
    ctx
  )
  assert.match(total.errors[0], /^Baris 3: HULL\/2 CERTIFICATENO dan Instl-nya kosong/)
})

test("satu baris gagal menahan seluruh polis co-insurance", () => {
  const result = policiesFromRows(
    [
      HEADERS,
      row({ ...base, Premium_Gross_OC: 60_000_000 }),
      row({ ...base, asuransi: "LIPPO", Premium_Gross_OC: 40_000_000 }),
      row({ ...base, policyno: "PAR/2026/0002", Premium_Gross_OC: 1_000_000 }),
    ],
    context()
  )
  // Polis 100 jt tidak tersimpan sebagai polis 60 jt dengan share MAG 100%.
  assert.deepEqual(result.drafts.map((d) => d.policyNo), ["PAR/2026/0002"])
  assert.equal(result.failed, 2)
  assert.match(result.errors[1], /^Baris 2: PAR\/2026\/0001: baris 3 polis ini gagal/)
})

test("format panjang Rekap Produksi ditolak, bukan dibaca sebagai komisi", () => {
  // Contoh Harry: satu polis punya baris COMM dan O/I-SPONSORSHIP di kolom komisi yang sama.
  const headers = ["policyno", "tipe", "sdate", "edate", "insured", "cob", "asuransi", "currency", "Premium_Gross_OC", "Premium_Commission_OC", "sub akun pnl"]
  const line = ["P9", "NEW", "01/15/2026", "01/15/2027", "PT A", "01 - PROPERTY", "MAG", "IDR", 1_000_000]
  const result = policiesFromRows([headers, [...line, -150_000, "COMM"], [...line, -50_000, "O/I-SPONSORSHIP"]], context())
  assert.deepEqual(result.drafts, [])
  assert.match(result.fileErrors[0], /format panjang Rekap Produksi/)
  // Tanpa kolom sub akun pnl pun, kolom komisi bernama lain ditolak, tidak terbaca 0.
  const plain = policiesFromRows([headers.slice(0, 10), [...line, -150_000]], context())
  assert.deepEqual(plain.fileErrors, [
    "Kolom nilai tidak dikenal: Premium_Commission_OC. Pakai nama kolom dari template Per Polis.",
  ])
})

test("nomor yang sudah ada dilewati walau isian lainnya tidak lengkap", () => {
  const rows = [
    HEADERS,
    // Endorsement dari sheet Per Polis tanpa Tanggal Berlaku, sudah tercatat di bawah polis induknya.
    row({ ...base, policyno: "OLD/001", tipe: "ENDORSE", CERTIFICATENO: "OLD/001-E1", Premium_Gross_OC: 1 }),
    row({ ...base, policyno: "OLD/001", asuransi: "LIPPO", Premium_Gross_OC: 1 }),
    row({ ...base, policyno: "OLD/001", asuransi: "LIPPO", Premium_Gross_OC: 1 }),
  ]
  const result = policiesFromRows(rows, context([existing({}), existing({ id: "e1", policyNo: "old/001-e1" })]))
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.skipped, [
    { rows: [2], policyNo: "OLD/001-E1" },
    { rows: [3, 4], policyNo: "OLD/001" },
  ])
  assert.deepEqual([result.read, result.failed, result.drafts.length], [3, 0, 0])
})

test("polis tanpa premi: share dibagi rata, sponsorship tetap tercatat", () => {
  const rows = [
    HEADERS,
    // Premi wajib diisi: polis tanpa premi menulis 0.
    row({ ...base, policyno: "SP/1", Premium_Gross_OC: 0, "O/I-SPONSORSHIP_OC": -793_500 }),
  ]
  const [d]: PolicyImportDraft[] = policiesFromRows(rows, context()).drafts
  assert.equal(d.premium, 0)
  assert.equal(d.sponsorshipAmount, 793_500)
  assert.deepEqual(d.insurers.map((i) => [i.insurer, i.share]), [[MAG, 100]])
})

test("Model Pembayaran Premi dari file: nama, kode, atau singkatan Master Data; hanya NEW dan RENEWAL", () => {
  // Harry, 4 Desember 2026: keterangan premi dibayar langsung ke asuransi atau via LCH.
  const models = [
    { code: "via_lch", name: "Via rekening LCH" },
    { code: "direct", name: "Langsung ke asuransi" },
  ]
  assert.equal(matchPaymentModel("Via rekening LCH", models), "via_lch")
  assert.equal(matchPaymentModel("VIA LCH", models), "via_lch")
  assert.equal(matchPaymentModel("via_lch", models), "via_lch")
  assert.equal(matchPaymentModel("Langsung ke asuransi", models), "direct")
  assert.equal(matchPaymentModel("Direct", models), "direct")
  assert.equal(matchPaymentModel("Transfer", models), null)
  assert.equal(matchPaymentModel("", models), null)
  // Singkatan hanya dipakai bila kodenya ada di Master Data.
  assert.equal(matchPaymentModel("Direct", [models[0]]), null)

  const rows = [
    HEADERS,
    // Kolom sum insured Per Polis (bagian asuransi) dan PPh 23 diabaikan, bukan kolom nilai tak dikenal.
    row({
      ...base,
      Premium_Gross_OC: 10_000_000,
      Sum_Insured_OC: 5_000_000,
      PPh23_OC: 30_000,
      Admin_Cost_OC: 50_000,
      Stamp_Duty_OC: 10_000,
      "Model Pembayaran Premi": "Direct",
    }),
    row({
      ...base,
      tipe: "ENDORSE",
      CERTIFICATENO: "PAR/2026/0001-END1",
      "Tanggal Berlaku": "03/01/2026",
      Premium_Gross_OC: 1_000_000,
      "Model Pembayaran Premi": "Via LCH",
    }),
    row({ ...base, policyno: "PAR/2026/0002", Premium_Gross_OC: 1_000_000, "Model Pembayaran Premi": "Kartu kredit" }),
  ]
  const result = policiesFromRows(rows, { ...context(), paymentModels: models })
  assert.deepEqual(result.fileErrors, [])
  assert.deepEqual(result.errors, [
    'Baris 4: Model Pembayaran Premi "Kartu kredit" tidak ada di Master Data (Via rekening LCH atau Langsung ke asuransi)',
  ])
  // Endorsement mengikuti polis induknya di report, jadi tidak menyimpan isian sendiri.
  assert.deepEqual(
    result.drafts.map((d) => [d.policyNo, d.paymentModel]),
    [
      ["PAR/2026/0001", "direct"],
      ["PAR/2026/0001-END1", null],
    ]
  )
  // Sum insured polis tetap dari kolom TSI, bukan kolom bagian asuransi.
  assert.equal(result.drafts[0].sumInsured, 0)
})

test("year's dan bulan prod LCH: bulan produksi dari file, bulan yang sudah ditutup hanya untuk Admin", () => {
  // Cut off produksi tanggal 5 bulan berikutnya (Harry dan Agus, 4 Desember 2026).
  const rows = [
    HEADERS,
    // Kosong: bulan produksi otomatis di server.
    row({ ...base, Premium_Gross_OC: 1_000_000 }),
    // November masih terbuka sampai 5 Desember.
    row({ ...base, policyno: "PAR/2026/0002", Premium_Gross_OC: 1_000_000, "year's": 2026, "bulan prod LCH": 11 }),
    // Januari sudah ditutup.
    row({ ...base, policyno: "PAR/2026/0003", Premium_Gross_OC: 1_000_000, "year's": "2026", "bulan prod LCH": "1" }),
    // Hanya satu kolom terisi.
    row({ ...base, policyno: "PAR/2026/0004", Premium_Gross_OC: 1_000_000, "year's": 2026 }),
    // Co-insurance dengan bulan berbeda antar baris.
    row({ ...base, policyno: "PAR/2026/0005", Premium_Gross_OC: 600_000, "year's": 2026, "bulan prod LCH": 11 }),
    row({
      ...base,
      policyno: "PAR/2026/0005",
      asuransi: ASTRA,
      Premium_Gross_OC: 400_000,
      "year's": 2026,
      "bulan prod LCH": 12,
    }),
  ]
  const result = policiesFromRows(rows, { ...context(), today: "2026-12-04", admin: false })
  assert.deepEqual(
    result.drafts.map((d) => [d.policyNo, d.productionMonth]),
    [
      ["PAR/2026/0001", null],
      ["PAR/2026/0002", "2026-11"],
    ]
  )
  assert.deepEqual(result.errors, [
    "Baris 4: bulan produksi Januari 2026 sudah ditutup (cut off 5 Februari 2026); kosongkan year's dan bulan prod LCH supaya masuk bulan produksi berjalan, atau minta Admin yang mengunggah",
    "Baris 5: isi year's dan bulan prod LCH bersamaan, atau kosongkan keduanya",
    "Baris 6 (dan 1 baris lain polis ini): PAR/2026/0005: year's dan bulan prod LCH berbeda antar baris polis ini; satu polis satu bulan produksi",
  ])
  // Admin boleh mengunggah ke bulan yang sudah ditutup, misalnya data produksi lama.
  const admin = policiesFromRows(rows.slice(0, 4), { ...context(), today: "2026-12-04", admin: true })
  assert.deepEqual(admin.errors, [])
  assert.equal(admin.drafts.find((d) => d.policyNo === "PAR/2026/0003")?.productionMonth, "2026-01")
})

test("Jatuh Tempo Cicilan: polis NEW dan RENEWAL bercicilan tersimpan sebagai premi installment", async () => {
  // Agus, 4 Desember 2026: kolom jatuh tempo di sebelah Instl pada template upload.
  const wb = new ExcelJS.Workbook()
  fillPolicyImportTemplate(wb)
  const template = (wb.getWorksheet("Per Polis")!.getRow(1).values as unknown[]).slice(1)
  assert.equal(template[template.indexOf("Instl") + 1], "Jatuh Tempo Cicilan")
  const help = wb.getWorksheet("Petunjuk")!.getColumn(1).values.map(String)
  assert.ok(help.includes("Jatuh Tempo Cicilan"))

  // Co-insurance MAG 60% dan Astra 40%, tiga cicilan 50/30/20, diskon 5%.
  const part = (insurer: string, instl: number, gross: number, due: unknown) => ({
    ...base,
    asuransi: insurer,
    Instl: instl,
    "Jatuh Tempo Cicilan": due,
    Premium_Gross_OC: gross,
    Premium_Discount_OC: -gross * 0.05,
    Commission_OC: -gross * 0.15,
  })
  const schedule = [
    part(MAG, 1, 30_000_000, "01/15/2026"),
    part(MAG, 2, 18_000_000, "04/15/2026"),
    part(MAG, 3, 12_000_000, "07/15/2026"),
    // Sel tanggal Excel dibaca sama dengan teks MM/DD/YYYY.
    part(ASTRA, 1, 20_000_000, new Date(Date.UTC(2026, 0, 15))),
    part(ASTRA, 2, 12_000_000, "04/15/2026"),
    part(ASTRA, 3, 8_000_000, "07/15/2026"),
  ]
  const run = (...list: Record<string, unknown>[]) => policiesFromRows([HEADERS, ...list.map(row)], context())
  const ok = run(...schedule)
  assert.deepEqual(ok.errors, [])
  const [d] = ok.drafts
  assert.deepEqual([d.premium, d.discountAmount, d.brokeragePct], [100_000_000, 5_000_000, 15])
  assert.deepEqual(d.premiumInstallments, [
    { no: 1, dueDate: "2026-01-15", pct: 50 },
    { no: 2, dueDate: "2026-04-15", pct: 30 },
    { no: 3, dueDate: "2026-07-15", pct: 20 },
  ])
  assert.deepEqual(draftForSave(d).premiumInstallments, d.premiumInstallments)

  // Rekap Produksi menulis cicilan dan jatuh temponya seperti file.
  const recap: RecapPolicy = {
    policyNo: d.policyNo,
    parentPolicyNo: null,
    slipNo: null,
    type: d.type,
    endorsementSeq: null,
    insuredName: d.insuredName,
    clientName: null,
    clientType: null,
    clientCodes: {},
    sourceCode: null,
    sourceName: null,
    cobCode: "01",
    cobName: "PROPERTY",
    coverCode: null,
    coverName: null,
    periodStart: d.inceptionDate,
    periodEnd: d.expiryDate,
    productionDate: d.inceptionDate,
    recordedDate: "2026-12-04",
    paidDate: null,
    currency: d.currency,
    premium: d.premium,
    discount: d.discountAmount,
    additionalDiscountPct: d.additionalDiscountPct,
    brokeragePct: d.brokeragePct,
    remarks: null,
    groupingInsured: null,
    cobOjkClass: null,
    placementLocation: null,
    insurers: d.insurers.map((i) => ({ insurer: i.insurer, share: i.share, additionalFeePct: i.additionalFeePct })),
    premiumInstallments: d.premiumInstallments,
  }
  const comm = recapRows([recap])
    .filter((r) => r.asuransi === MAG && r["sub akun pnl"] === "COMM")
    .map((r) => [r.Instl, r["Jatuh Tempo Cicilan"], r.Premium_Gross_OC, r.Premium_Discount_OC, r.Premium_Commission_OC])
  assert.deepEqual(comm, [
    [1, "01/15/2026", 30_000_000, -1_500_000, -4_500_000],
    [2, "04/15/2026", 18_000_000, -900_000, -2_700_000],
    [3, "07/15/2026", 12_000_000, -600_000, -1_800_000],
  ])

  // Tanpa jatuh tempo: dibayar sekaligus seperti sebelumnya. Satu cicilan saja juga sekaligus.
  const noDue = run(...schedule.map((r) => ({ ...r, "Jatuh Tempo Cicilan": null })))
  assert.deepEqual([noDue.errors, noDue.drafts[0].premiumInstallments], [[], []])
  assert.deepEqual(run(schedule[0]).drafts[0].premiumInstallments, [])
  // Endorsement tidak punya jadwal sendiri: jatuh temponya diabaikan.
  const endorse = { ...base, tipe: "ENDORSE", CERTIFICATENO: "PAR/2026/0001-END1", "Tanggal Berlaku": "03/01/2026" }
  const changes = run(
    ...schedule,
    { ...endorse, Instl: 1, "Jatuh Tempo Cicilan": "03/01/2026", Premium_Gross_OC: 500_000 },
    { ...endorse, Instl: 2, "Jatuh Tempo Cicilan": "06/01/2026", Premium_Gross_OC: 500_000 }
  )
  assert.deepEqual(changes.errors, [])
  assert.deepEqual(changes.drafts.map((x) => [x.type, x.premium, x.premiumInstallments.length]), [
    ["Baru", 100_000_000, 3],
    ["Endorsement", 1_000_000, 0],
  ])

  // Jadwal yang tidak bisa dicatat menahan polisnya.
  const error = (...list: Record<string, unknown>[]) => {
    const result = run(...list)
    assert.equal(result.drafts.length, 0)
    return result.errors.join("\n")
  }
  const [m1, m2, m3, a1, a2, a3] = schedule
  assert.match(error(m1, { ...m2, "Jatuh Tempo Cicilan": null }, m3, a1, { ...a2, "Jatuh Tempo Cicilan": null }, a3), /Jatuh Tempo Cicilan Instl 2 kosong/)
  assert.match(
    error(m1, m2, m3, a1, { ...a2, "Jatuh Tempo Cicilan": "04/30/2026" }, a3),
    /Jatuh Tempo Cicilan Instl 2 beda antar baris \(15 April 2026, 30 April 2026\)/
  )
  assert.match(
    error({ ...m1, "Jatuh Tempo Cicilan": "05/15/2026" }, m2, m3, { ...a1, "Jatuh Tempo Cicilan": "05/15/2026" }, a2, a3),
    /Jatuh tempo cicilan ke-2 tidak boleh sebelum cicilan ke-1/
  )
  assert.match(error({ ...m1, "Jatuh Tempo Cicilan": "akhir Januari" }), /Jatuh Tempo Cicilan bukan tanggal/)
  const monthly = Array.from({ length: 11 }, (_, i) =>
    part(MAG, i + 1, 1_000_000, `${String(i + 1).padStart(2, "0")}/15/2026`)
  )
  assert.match(error(...monthly), /cicilan maksimal 10 kali, polis ini 11 cicilan/)
  // Asuransi lain tanpa Instl: bagiannya tidak bisa dibagi ke cicilan.
  assert.match(
    error(m1, m2, m3, { ...a1, Instl: null, "Jatuh Tempo Cicilan": null, Premium_Gross_OC: 40_000_000 }),
    /baris 5 tanpa Instl, padahal polis ini dicicil/
  )
})

test("Model Pembayaran Premi: premi non direct dibayar via rekening LCH", () => {
  // Agus, 4 Desember 2026: "premi direct dan non direct" di template upload.
  const models = [
    { code: "via_lch", name: "Via rekening LCH" },
    { code: "direct", name: "Langsung ke asuransi" },
  ]
  for (const text of ["Non Direct", "NON DIRECT", "non-direct", "Nondirect", "Tidak langsung", "Bukan direct"]) {
    assert.equal(matchPaymentModel(text, models), "via_lch", text)
  }
  for (const text of ["Direct", "DIRECT", "Langsung ke asuransi", "direct ke asuransi"]) {
    assert.equal(matchPaymentModel(text, models), "direct", text)
  }
})

test("file error: baris gagal diwarnai merah dengan Keterangan Error dan bisa diupload ulang", async () => {
  // Agus, 4 Desember 2026: error upload ditarik ke Excel, diwarnai merah, user tinggal merevisi.
  const template = new ExcelJS.Workbook()
  fillPolicyImportTemplate(template)
  const sheet = template.getWorksheet("Per Polis")!
  const col = (h: string) => TEMPLATE_HEADERS.indexOf(h) + 1
  const values = {
    ...base,
    Premium_Gross_OC: 10_000_000,
    Premium_Discount_OC: 0,
    Commission_OC: -1_000_000,
    EF_OC: 0,
  } as Record<string, unknown>
  const lines: Record<string, unknown>[] = [
    values,
    // Baris 3: EF_OC kosong.
    { ...values, policyno: "PAR/2026/0002", EF_OC: null },
    // Baris 4–5: co-insurance, asuransi baris 5 tidak dikenal, jadi baris 4 ikut tertahan.
    { ...values, policyno: "PAR/2026/0003" },
    { ...values, policyno: "PAR/2026/0003", asuransi: "PT Asuransi Tidak Ada" },
    // Baris 6–7: kembar tanpa CERTIFICATENO dan Instl.
    { ...values, policyno: "PAR/2026/0004" },
    { ...values, policyno: "PAR/2026/0004" },
  ]
  lines.forEach((line, i) => {
    for (const [h, v] of Object.entries(line)) sheet.getRow(i + 2).getCell(col(h)).value = v as ExcelJS.CellValue
  })
  // Format angka satu kolom: setelah disimpan dan dibuka lagi, sel-selnya memakai style yang sama.
  for (let r = 2; r <= 7; r++) sheet.getRow(r).getCell(col("Premium_Gross_OC")).numFmt = "#,##0"
  const load = async (wb: ExcelJS.Workbook) => {
    const copy = new ExcelJS.Workbook()
    await copy.xlsx.load(await wb.xlsx.writeBuffer())
    return copy
  }
  const parse = (wb: ExcelJS.Workbook) => policiesFromRows(sheetRows(policyImportSheet(wb)), context())

  const upload = await load(template)
  const first = parse(upload)
  assert.deepEqual(first.drafts.map((d) => d.policyNo), ["PAR/2026/0001"])
  assert.equal(first.failed, 5)
  assert.deepEqual(
    first.rowErrors.map((e) => e.row),
    [3, 4, 5, 6, 7]
  )
  const message = (row: number) => first.rowErrors.find((e) => e.row === row)!.message
  assert.equal(message(3), "EF_OC kosong; isi 0 bila tidak ada")
  assert.equal(message(4), "PAR/2026/0003: baris 5 polis ini gagal, jadi polisnya tidak disimpan")
  assert.match(message(5), /^asuransi "PT Asuransi Tidak Ada" tidak ada di Master Data/)
  assert.equal(message(6), "PAR/2026/0004 belum disimpan karena baris 7")
  assert.match(message(7), /^PAR\/2026\/0004 sama persis dengan baris 6 \(dobel\)/)

  assert.equal(markPolicyImportErrors(upload, first.rowErrors), true)
  const marked = await load(upload)
  const ws = marked.getWorksheet("Per Polis")!
  const errorCol = TEMPLATE_HEADERS.length + 1
  assert.equal(ws.getRow(1).getCell(errorCol).value, POLICY_IMPORT_ERROR_HEADER)
  const fill = (row: number, column: number) =>
    (ws.getRow(row).getCell(column).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb
  assert.equal(fill(3, 1), "FFFFC7CE")
  assert.equal(fill(3, errorCol), "FFFFC7CE")
  assert.equal(ws.getRow(3).getCell(errorCol).value, "EF_OC kosong; isi 0 bila tidak ada")
  // Baris yang benar tidak ikut merah, termasuk sel yang stylenya dipakai bersama baris merah.
  assert.equal(fill(2, col("Premium_Gross_OC")), undefined)
  assert.equal(fill(2, 1), undefined)
  assert.equal(ws.getRow(2).getCell(errorCol).value, null)

  // Upload ulang file error: kolom Keterangan Error diabaikan, hasilnya sama.
  const again = parse(marked)
  assert.deepEqual(again.fileErrors, [])
  assert.deepEqual(again.rowErrors, first.rowErrors)

  // Baris 3 diperbaiki: tanda merah dan keterangannya hilang di file error berikutnya.
  ws.getRow(3).getCell(col("EF_OC")).value = 0
  const fixed = parse(marked)
  assert.deepEqual(fixed.rowErrors.map((e) => e.row), [4, 5, 6, 7])
  assert.equal(markPolicyImportErrors(marked, fixed.rowErrors), true)
  const next = (await load(marked)).getWorksheet("Per Polis")!
  assert.equal(next.getRow(1).getCell(errorCol).value, POLICY_IMPORT_ERROR_HEADER)
  assert.equal(next.getRow(1).getCell(errorCol + 1).value, null)
  const nextFill = (row: number) =>
    (next.getRow(row).getCell(1).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb
  assert.equal(nextFill(3), undefined)
  assert.equal(next.getRow(3).getCell(errorCol).value, null)
  assert.equal(nextFill(4), "FFFFC7CE")
})

test("baris tersembunyi tetap dibaca dan dihitung; file error menampilkan lagi baris gagal", async () => {
  // Agus, 6 Desember 2026: file dengan baris hidden hanya memperlihatkan 6 baris di Excel, padahal
  // 279 baris dibaca dan 205 gagal; file error-nya ikut menyembunyikan 199 baris merah.
  const template = new ExcelJS.Workbook()
  fillPolicyImportTemplate(template)
  const sheet = template.getWorksheet("Per Polis")!
  const col = (h: string) => TEMPLATE_HEADERS.indexOf(h) + 1
  const values = {
    ...base,
    Premium_Gross_OC: 10_000_000,
    Premium_Discount_OC: 0,
    Commission_OC: -1_000_000,
    EF_OC: 0,
  } as Record<string, unknown>
  const lines: Record<string, unknown>[] = [
    // Baris 2: benar dan terlihat.
    values,
    // Baris 3: benar tapi tersembunyi.
    { ...values, policyno: "PAR/2026/0002" },
    // Baris 4: gagal dan tersembunyi.
    { ...values, policyno: "PAR/2026/0003", EF_OC: null },
    // Baris 5: gagal dan terlihat.
    { ...values, policyno: "PAR/2026/0004", cob: "PERSONAL ACCIDENT" },
  ]
  lines.forEach((line, i) => {
    for (const [h, v] of Object.entries(line)) sheet.getRow(i + 2).getCell(col(h)).value = v as ExcelJS.CellValue
  })
  sheet.getRow(3).hidden = true
  sheet.getRow(4).hidden = true
  const load = async (wb: ExcelJS.Workbook) => {
    const copy = new ExcelJS.Workbook()
    await copy.xlsx.load(await wb.xlsx.writeBuffer())
    return copy
  }

  const upload = await load(template)
  const ws = policyImportSheet(upload)
  const hidden = hiddenSheetRows(ws)
  assert.deepEqual([...hidden].sort(), [3, 4])
  const result = policiesFromRows(sheetRows(ws), context(), hidden)
  assert.equal(result.read, 4)
  assert.equal(result.hidden, 2)
  // Baris tersembunyi diproses seperti baris lain: yang benar siap disimpan, yang salah gagal.
  assert.deepEqual(
    result.drafts.map((d) => d.policyNo),
    ["PAR/2026/0001", "PAR/2026/0002"]
  )
  assert.deepEqual(result.rowErrors.map((e) => e.row), [4, 5])
  assert.equal(result.failed, 2)
  // Tanpa daftar baris tersembunyi (pemanggil lama) jumlahnya 0.
  assert.equal(policiesFromRows(sheetRows(ws), context()).hidden, 0)

  // File error: baris gagal yang tersembunyi tampil lagi, baris benar yang tersembunyi tetap.
  assert.equal(markPolicyImportErrors(upload, result.rowErrors), true)
  const marked = policyImportSheet(await load(upload))!
  assert.equal(marked.getRow(3).hidden, true)
  assert.equal(marked.getRow(4).hidden, false)
  assert.equal(marked.getRow(5).hidden, false)
  // Baris merah yang terlihat sama dengan angka Gagal di dialog.
  const errorCol = TEMPLATE_HEADERS.length + 1
  const visibleErrors = [2, 3, 4, 5].filter(
    (r) => !marked.getRow(r).hidden && marked.getRow(r).getCell(errorCol).value
  )
  assert.deepEqual(visibleErrors, [4, 5])
  assert.equal(visibleErrors.length, result.failed)
})

test("endorsement dan pembatalan dinomori per polis induk, sertifikat, dan bulan produksi", () => {
  // File Agus, 6 Desember 2026: 72 ENDORSE ber-CERTIFICATENO 0 dari 72 polis dibaca satu endorsement
  // "0", dan sertifikat 000001 dipakai dua polis. Rekap LCH tidak punya no. endorsement.
  const parents = ["01040125000017", "45040124004981", "45013025028257", "45013125003011"].map((no, i) =>
    existing({ id: `p-${i}`, policyNo: no, inceptionDate: "2025-05-01", expiryDate: "2026-04-30" })
  )
  const endorse = {
    ...base,
    tipe: "ENDORSE",
    sdate: "05/01/2025",
    edate: "04/30/2026",
    "Tanggal Berlaku": "05/01/2025",
    "year's": 2026,
    "bulan prod LCH": 1,
    CERTIFICATENO: "0",
    Premium_Gross_OC: -186.6,
    Commission_OC: 0.7,
  }
  const lines = [
    { ...endorse, policyno: "01040125000017" },
    { ...endorse, policyno: "45040124004981" },
    // Asuransi kedua endorsement yang sama.
    { ...endorse, policyno: "45040124004981", asuransi: ASTRA, Premium_Gross_OC: -93.3, Commission_OC: 0.35 },
    { ...endorse, policyno: "45013025028257", CERTIFICATENO: "000001" },
    { ...endorse, policyno: "45013125003011", CERTIFICATENO: "000001" },
    // Endorsement polis yang sama di bulan produksi lain.
    { ...endorse, policyno: "01040125000017", "bulan prod LCH": 2 },
    // Bulan produksi kosong: bulan Tanggal Berlaku.
    { ...endorse, tipe: "CANCEL", policyno: "45040124004981", CERTIFICATENO: null, "year's": null, "bulan prod LCH": null, "Tanggal Berlaku": "03/01/2026" },
  ]
  const result = policiesFromRows([HEADERS, ...lines.map(row)], context(parents))
  assert.deepEqual(result.errors, [])
  assert.deepEqual(
    result.drafts.map((d) => [d.type, d.policyNo, d.parentPolicyNo, d.rows]),
    [
      ["Endorsement", "01040125000017/END/2026-01", "01040125000017", [2]],
      ["Endorsement", "45040124004981/END/2026-01", "45040124004981", [3, 4]],
      ["Endorsement", "45013025028257/000001/END/2026-01", "45013025028257", [5]],
      ["Endorsement", "45013125003011/000001/END/2026-01", "45013125003011", [6]],
      ["Endorsement", "01040125000017/END/2026-02", "01040125000017", [7]],
      ["Cancellation", "45040124004981/CANCEL/2026-03", "45040124004981", [8]],
    ]
  )
  assert.equal(changePolicyNo("P/1", "", "Endorsement", "2026-01"), "P/1/END/2026-01")

  // Upload ulang: nomor yang sama sudah tercatat, dilewati. Nomor lama dari upload sebelumnya
  // (CERTIFICATENO apa adanya) hanya dianggap sama bila di bawah polis induk yang sama.
  const saved = [
    ...parents,
    existing({ id: "e-1", policyNo: "01040125000017/END/2026-01", type: "Endorsement", parentPolicyId: "p-0" }),
    existing({ id: "e-2", policyNo: "000001", type: "Endorsement", parentPolicyId: "p-2" }),
  ]
  const again = policiesFromRows([HEADERS, ...lines.map(row)], context(saved))
  assert.deepEqual(again.skipped, [
    { rows: [2], policyNo: "01040125000017/END/2026-01" },
    { rows: [5], policyNo: "000001" },
  ])
  assert.deepEqual(
    again.drafts.map((d) => d.policyNo),
    [
      "45040124004981/END/2026-01",
      "45013125003011/000001/END/2026-01",
      "01040125000017/END/2026-02",
      "45040124004981/CANCEL/2026-03",
    ]
  )

  // Bulan satu baris tidak terbaca: nomornya tidak bisa dibuat, baris lain endorsement itu ditahan.
  const broken = policiesFromRows(
    [HEADERS, row(lines[1]), row({ ...lines[2], "bulan prod LCH": 13 })],
    context(parents)
  )
  assert.equal(broken.drafts.length, 0)
  assert.deepEqual(broken.rowErrors.map((e) => e.row), [2, 3])
  assert.match(broken.rowErrors[0].message, /baris 3 polis ini gagal/)
})

test("sertifikat deklarasi yang dipakai polis MOP lain memakai no. polis MOP", () => {
  const mop = (id: string, policyNo: string) =>
    existing({ id, policyNo, cob: "Marine Cargo", placingSlipId: `slip-${id}`, inceptionDate: "2026-01-01", expiryDate: "2026-12-31" })
  const policies = [
    mop("a", "45031125000896"),
    mop("b", "45031118000037"),
    existing({ id: "d-1", policyNo: "005562", type: "Deklarasi", parentPolicyId: "b" }),
    existing({ id: "d-2", policyNo: "005563", type: "Deklarasi", parentPolicyId: "a" }),
    existing({ id: "d-3", policyNo: "45031125000896/005564", type: "Deklarasi", parentPolicyId: "a" }),
  ]
  const cargo = { ...base, cob: "03 - MARINE CARGO", toc: "", policyno: "45031125000896", "Tanggal Berlaku": "02/10/2026", Premium_Gross_OC: 500_000 }
  const lines = [
    HEADERS,
    row({ ...cargo, CERTIFICATENO: "005560" }),
    row({ ...cargo, policyno: "45031118000037", CERTIFICATENO: "005560" }),
    row({ ...cargo, CERTIFICATENO: "005561" }),
    // Nomor sudah dipakai deklarasi polis MOP lain.
    row({ ...cargo, CERTIFICATENO: "005562" }),
    // Sudah tercatat di polis MOP ini, dengan atau tanpa no. polis MOP: dilewati.
    row({ ...cargo, CERTIFICATENO: "005563" }),
    row({ ...cargo, CERTIFICATENO: "005564" }),
    // CERTIFICATENO 0 = tanpa sertifikat: polis kargo biasa, bukan deklarasi bernomor "0".
    row({ ...cargo, policyno: "CARGO/2026/001", CERTIFICATENO: "0", "Tanggal Berlaku": null }),
  ]
  const result = policiesFromRows(lines, context(policies))
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.skipped, [
    { rows: [6], policyNo: "005563" },
    { rows: [7], policyNo: "45031125000896/005564" },
  ])
  assert.deepEqual(
    result.drafts.map((d) => [d.type, d.policyNo, d.parentPolicyNo]),
    [
      ["Baru", "CARGO/2026/001", null],
      ["Deklarasi", "45031125000896/005560", "45031125000896"],
      ["Deklarasi", "45031118000037/005560", "45031118000037"],
      ["Deklarasi", "005561", "45031125000896"],
      ["Deklarasi", "45031125000896/005562", "45031125000896"],
    ]
  )

  // Di dialog upload, deklarasi yang sudah ada hanya dikirim nomornya per polis MOP: hasilnya sama.
  const compact = [
    ...policies.slice(0, 2),
    ...existingDeclarations([
      { parentPolicyId: "b", previousPolicyNo: null, policyNos: ["005562"] },
      { parentPolicyId: "a", previousPolicyNo: null, policyNos: ["005563", "45031125000896/005564"] },
    ]),
  ]
  assert.deepEqual(policiesFromRows(lines, context(compact)), result)
})

test("tanggal 0 dari Rekap LCH dibaca kosong, bukan 30 Desember 1899", () => {
  assert.equal(parseRecapDate(0), null)
  assert.equal(parseRecapDate("0"), null)
  const result = policiesFromRows(
    [
      HEADERS,
      // Baris 2–3: polis yang sama, baris kedua tanpa tanggal. Dulu "periode … beda dengan baris 2".
      row({ ...base, policyno: "LIAB/1", Premium_Gross_OC: 20_000, Commission_OC: -3_000 }),
      row({ ...base, policyno: "LIAB/1", asuransi: ASTRA, sdate: 0, edate: 0, "Tanggal Berlaku": 0, Premium_Gross_OC: 10_000 }),
      // edate 0: dulu "edate sebelum tanggal mulai".
      row({ ...base, policyno: "LIAB/2", edate: 0, Premium_Gross_OC: 1_000_000 }),
      // Tanggal Berlaku 0 di polis NEW: memakai sdate.
      row({ ...base, policyno: "LIAB/3", "Tanggal Berlaku": 0, Premium_Gross_OC: 1_000_000 }),
      // Endorsement wajib Tanggal Berlaku.
      row({ ...base, policyno: "LIAB/3", tipe: "ENDORSE", "Tanggal Berlaku": 0, Premium_Gross_OC: 1_000 }),
    ],
    context()
  )
  assert.deepEqual(result.rowErrors, [
    { row: 2, message: "LIAB/1: baris 3 polis ini gagal, jadi polisnya tidak disimpan" },
    { row: 3, message: "sdate kosong (0); edate kosong (0)" },
    { row: 4, message: "edate kosong (0)" },
    { row: 6, message: "Tanggal Berlaku wajib untuk endorsement, pembatalan, dan deklarasi" },
  ])
  assert.deepEqual(
    result.drafts.map((d) => [d.policyNo, d.inceptionDate, d.expiryDate]),
    [["LIAB/3", "2026-01-15", "2027-01-15"]]
  )
})

test("polis induk yang belum ada di sistem: ditolak, atau dicatat nomornya bila user memilihnya", () => {
  // Rekap finance (23 Desember 2026): sebagian besar baris adalah endorsement dan sertifikat atas
  // polis yang terbit sebelum sistem dipakai.
  const change = { ...base, Premium_Gross_OC: 1_000_000, Commission_OC: -150_000 }
  const cargo = { ...change, cob: "03 - MARINE CARGO", toc: "", "Tanggal Berlaku": "02/10/2026" }
  const lines = [
    row({ ...change, tipe: "ENDORSE", policyno: "LAMA/1", "Tanggal Berlaku": "02/01/2026", "year's": 2026, "bulan prod LCH": 2 }),
    row({ ...cargo, policyno: "MOP/LAMA", CERTIFICATENO: "000101" }),
    row({ ...cargo, policyno: "MOP/LAMA", CERTIFICATENO: "000102" }),
    // Polis induknya di file ini tapi gagal (asuransi tidak dikenal): ditahan, bukan dicatat sebagai teks.
    row({ ...change, policyno: "BARU/1", asuransi: "TIDAK ADA" }),
    row({ ...change, tipe: "ENDORSE", policyno: "BARU/1", CERTIFICATENO: "BARU/1-E1", "Tanggal Berlaku": "02/01/2026" }),
  ]
  const missing = [
    { policyNo: "LAMA/1", changes: 1 },
    { policyNo: "MOP/LAMA", changes: 2 },
  ]
  const ctx = context()

  const strict = policiesFromRows([HEADERS, ...lines], ctx)
  assert.equal(strict.drafts.length, 0)
  assert.deepEqual(strict.missingParents, missing)
  const strictMessage = Object.fromEntries(strict.rowErrors.map((e) => [e.row, e.message]))
  assert.match(strictMessage[2], /^LAMA\/1\/END\/2026-02: polis induk LAMA\/1 belum ada di Policy Database/)
  assert.match(strictMessage[3], /^000101: polis MOP MOP\/LAMA belum ada di Policy Database/)
  assert.equal(strictMessage[6], "BARU/1-E1: polis induk BARU/1 di baris 5 gagal; perbaiki polis induknya dulu")

  const accepted = policiesFromRows([HEADERS, ...lines], { ...ctx, acceptMissingParents: true })
  assert.deepEqual(accepted.missingParents, missing)
  assert.deepEqual(
    accepted.drafts.map((d) => [d.type, d.policyNo, d.parentPolicyNo, d.parentAsText]),
    [
      ["Endorsement", "LAMA/1/END/2026-02", "LAMA/1", true],
      ["Deklarasi", "000101", "MOP/LAMA", true],
      ["Deklarasi", "000102", "MOP/LAMA", true],
    ]
  )
  assert.deepEqual(accepted.rowErrors.map((e) => e.row), [5, 6])

  // Upload ulang: record dengan no. polis induk sebagai teks dikenali, jadi tidak tersimpan dua kali.
  const saved = accepted.drafts.map((d, i) =>
    existing({
      id: `s-${i}`,
      policyNo: d.policyNo,
      type: d.type,
      cob: d.cob,
      insuredName: d.insuredName,
      previousPolicyNo: d.parentPolicyNo,
    })
  )
  const again = policiesFromRows([HEADERS, ...lines.slice(0, 3)], {
    ...context(saved),
    acceptMissingParents: true,
  })
  assert.equal(again.drafts.length, 0)
  assert.deepEqual(again.skipped.map((s) => s.policyNo), ["LAMA/1/END/2026-02", "000101", "000102"])

  // Sertifikat yang sama di bawah polis MOP lain bukan data yang sama.
  const other = policiesFromRows([HEADERS, row({ ...cargo, policyno: "MOP/LAIN", CERTIFICATENO: "000101" })], {
    ...context(saved),
    acceptMissingParents: true,
  })
  assert.deepEqual(other.drafts.map((d) => [d.policyNo, d.parentPolicyNo]), [["MOP/LAIN/000101", "MOP/LAIN"]])
})

test("deklarasi di bawah polis biasa tetap ditolak walau polis induk lama boleh dicatat", () => {
  const cargo = {
    ...base,
    cob: "03 - MARINE CARGO",
    toc: "",
    "Tanggal Berlaku": "02/10/2026",
    Premium_Gross_OC: 1_000_000,
  }
  const lines = [
    // Ada di sistem, tapi bukan polis MOP dari slip open cover.
    row({ ...cargo, policyno: "OLD/001", CERTIFICATENO: "000201" }),
    // Polis kargo NEW di file yang sama: akan tercatat sebagai polis biasa.
    row({ ...cargo, policyno: "KARGO/1", "Tanggal Berlaku": null }),
    row({ ...cargo, policyno: "KARGO/1", CERTIFICATENO: "000202" }),
  ]
  const result = policiesFromRows([HEADERS, ...lines], {
    ...context([existing({})]),
    acceptMissingParents: true,
  })
  assert.deepEqual(result.missingParents, [])
  assert.deepEqual(result.drafts.map((d) => d.policyNo), ["KARGO/1"])
  assert.deepEqual(result.rowErrors.map((e) => e.row), [2, 4])
  for (const e of result.rowErrors) assert.match(e.message, /polis MOP dari slip open cover/)
})

test("COB OJK dan Lokasi Penempatan dari file memakai pilihan Master Data", () => {
  const ctx: PolicyImportContext = {
    ...context(),
    cobOjkClasses: [
      { id: "ojk-1", name: "Harta Benda" },
      { id: "ojk-2", name: "Pengangkutan" },
    ],
    placementLocations: [
      { id: "lok-1", name: "Dalam Negeri" },
      { id: "lok-2", name: "Luar Negeri" },
    ],
  }
  const line = { ...base, Premium_Gross_OC: 1_000_000, Commission_OC: -150_000 }
  // Judul kolom rekap LCH ditulis "cob OJK".
  const headers = HEADERS.map((h) => (h === "COB OJK" ? "cob OJK" : h))
  const result = policiesFromRows(
    [
      headers,
      row({ ...line, policyno: "P/1", "COB OJK": "harta benda", "Lokasi Penempatan": "Dalam Negeri" }),
      // Asuransi kedua tanpa isian: ikut baris pertama polisnya.
      row({ ...line, policyno: "P/1", asuransi: ASTRA }),
      row({ ...line, policyno: "P/2", "COB OJK": 0 }),
      row({ ...line, policyno: "P/3", "COB OJK": "Ternak", "Lokasi Penempatan": "Bulan" }),
      row({ ...line, policyno: "P/4", "COB OJK": "Harta Benda" }),
      row({ ...line, policyno: "P/4", asuransi: ASTRA, "COB OJK": "Pengangkutan" }),
    ],
    ctx
  )
  assert.deepEqual(
    result.drafts.map((d) => [d.policyNo, d.cobOjkClassId, d.placementLocationId]),
    [
      ["P/1", "ojk-1", "lok-1"],
      ["P/2", null, null],
    ]
  )
  assert.deepEqual(
    result.rowErrors.map((e) => [e.row, e.message]),
    [
      [
        5,
        'COB OJK "Ternak" tidak ada di Master Data > Klasifikasi OJK; tulis namanya persis; Lokasi Penempatan "Bulan" tidak ada di Master Data (Dalam Negeri atau Luar Negeri)',
      ],
      [6, "P/4: COB OJK atau Lokasi Penempatan berbeda antar baris polis ini; satu polis satu isian"],
      [7, "P/4: COB OJK atau Lokasi Penempatan berbeda antar baris polis ini; satu polis satu isian"],
    ]
  )
  assert.equal(draftForSave(result.drafts[0]).cobOjkClassId, "ojk-1")
})
