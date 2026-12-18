import assert from "node:assert/strict"
import test from "node:test"
import ExcelJS from "exceljs"

import type { ClaimStatRow } from "../lib/claim-statistics"
import { FX } from "../lib/calc"
import { CLAIM_STATUSES } from "../lib/data/reference"
import type { ClaimStatus } from "../lib/data/types"
import {
  accountLossRatio,
  attachmentStart,
  fillAccountLossRatio,
  fillInsurerCobLossRatio,
  insurerCobLossRatio,
  lossRatioAccounts,
  magAsOf,
  magAttachment,
  magClaimPivot,
  magProductionPivot,
  magSheetMonth,
  magTotalLoss,
  magYearLabel,
  netPremium,
  policyShare,
  type LossRatioReportData,
  type LrPolicy,
} from "../lib/loss-ratio-report"
import { fillOjkProduction, ojkProduction, OJK_MISSING, quarterLabel } from "../lib/ojk-production"
import type { RecapPolicy } from "../lib/production-recap"
import { defaultReportPeriod } from "../lib/report-catalog"

/** Template report Team LCH (20 November 2026): Form LR 01/02 OJK, COB.pdf MAG, LOSS RATIO DBEST. */

const recap = (over: Partial<RecapPolicy>): RecapPolicy => ({
  policyNo: "P-1",
  parentPolicyNo: null,
  slipNo: null,
  type: "Baru",
  endorsementSeq: null,
  insuredName: "PT A",
  clientName: null,
  clientType: null,
  clientCodes: {},
  sourceCode: null,
  sourceName: null,
  cobCode: "01",
  cobName: "PROPERTY",
  coverCode: null,
  coverName: null,
  periodStart: "2026-07-01",
  periodEnd: "2027-07-01",
  productionDate: "2026-07-01",
  recordedDate: "2026-07-01",
  paidDate: null,
  currency: "IDR",
  premium: 10_000_000,
  brokeragePct: 15,
  remarks: null,
  groupingInsured: null,
  cobOjkClass: "Aneka",
  placementLocation: "Dalam Negeri",
  insurers: [
    { insurer: "MAG", share: 60, additionalFeePct: 10 },
    { insurer: "LIPPO", share: 40, additionalFeePct: 0 },
  ],
  ...over,
})

const OJK_POLICIES: RecapPolicy[] = [
  recap({}),
  // Endorsement polis yang sama: menambah premi, bukan jumlah polis.
  recap({ policyNo: "P-1/E1", type: "Endorsement", premium: 1_000_000 }),
  recap({
    policyNo: "P-2",
    cobOjkClass: "Rangka Kapal",
    placementLocation: "Luar Negeri",
    currency: "USD",
    premium: 1_000,
    brokeragePct: 20,
    insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }],
  }),
  recap({ policyNo: "P-3", cobOjkClass: null, premium: 0, insurers: [] }),
]

test("LR 01: per lini usaha dan lokasi; pendapatan = brokerage + EF", () => {
  const data = ojkProduction(OJK_POLICIES, { IDR: 1, USD: 16_200 })
  assert.deepEqual(
    data.lr01.map((r) => [r.line, r.location, r.policyCount, r.premium, r.income]),
    [
      // 15% × 11 jt + EF MAG 10% × (60% × 11 jt).
      ["Aneka", "Dalam Negeri", 1, 11_000_000, 2_310_000],
      ["Rangka Kapal", "Luar Negeri", 1, 16_200_000, 3_240_000],
      [OJK_MISSING, "Dalam Negeri", 1, 0, 0],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]), "id"))
  )
  assert.deepEqual(data.missing, ["P-3"])
})

test("LR 02: per penanggung sesuai share", () => {
  const data = ojkProduction(OJK_POLICIES, { IDR: 1, USD: 16_200 })
  const row = (insurer: string, line: string) =>
    data.lr02.find((r) => r.insurer === insurer && r.line === line)
  assert.deepEqual(
    [row("MAG", "Aneka")?.policyCount, row("MAG", "Aneka")?.premium, row("MAG", "Aneka")?.income],
    [1, 6_600_000, 1_650_000]
  )
  assert.deepEqual([row("LIPPO", "Aneka")?.premium, row("LIPPO", "Aneka")?.income], [4_400_000, 660_000])
  assert.deepEqual([row("MAG", "Rangka Kapal")?.premium, row("MAG", "Rangka Kapal")?.income], [16_200_000, 3_240_000])
})

test("periode triwulan: label LKTW dan periode awal dialog", () => {
  assert.equal(quarterLabel("2026-07-01", "2026-09-30"), "LKTW III 2026")
  assert.equal(quarterLabel("2026-01-01", "2026-03-31"), "LKTW I 2026")
  assert.equal(quarterLabel("2026-07-01", "2026-09-29"), null)
  assert.deepEqual(defaultReportPeriod("2026-11-21", "quarter"), { start: "2026-10-01", end: "2026-12-31" })
  assert.deepEqual(defaultReportPeriod("2026-11-21"), { start: "2026-11-01", end: "2026-11-30" })
  assert.deepEqual(defaultReportPeriod("2026-11-21", "years"), { start: "2021-01-01", end: "2026-11-21" })
})

test("workbook OJK: sheet LR 01, LR 02, dan Rincian", async () => {
  const wb = new ExcelJS.Workbook()
  fillOjkProduction(wb, OJK_POLICIES, { start: "2026-07-01", end: "2026-09-30" }, "2026-11-21", { IDR: 1, USD: 16_200 })
  const read = new ExcelJS.Workbook()
  await read.xlsx.load(await wb.xlsx.writeBuffer())
  assert.deepEqual(read.worksheets.map((w) => w.name), ["LR 01", "LR 02", "Rincian"])
  const lr01 = read.getWorksheet("LR 01")!
  assert.equal(lr01.getCell("A1").value, "LKTW III 2026")
  assert.deepEqual(
    ["A6", "B6", "C6", "D6", "E6"].map((c) => lr01.getCell(c).value),
    ["Lini Usaha", "Jumlah Polis", "Lokasi Penempatan", "Premi", "Pendapatan Jasa Keperantaraan"]
  )
  const lr02 = read.getWorksheet("LR 02")!
  assert.equal(lr02.getCell("A6").value, "Penanggung")
  // Bulan produksi (cut off tanggal 5) di sebelah tanggal mulai, untuk mencocokkan polis yang dicatat terlambat.
  const detail = read.getWorksheet("Rincian")!
  assert.deepEqual(
    ["C1", "D1", "E1"].map((c) => detail.getCell(c).value),
    ["Tanggal Mulai", "Bulan Produksi", "Tertanggung"]
  )
  assert.equal(detail.getCell("D2").value, String(detail.getCell("C2").value).slice(0, 7))
})

// Loss ratio

const policy = (over: Partial<LrPolicy>): LrPolicy => ({
  id: "p1",
  rootId: "p1",
  yearStart: "2024-07-01",
  policyNo: "P1",
  type: "Baru",
  cobCode: "01",
  cob: "PROPERTY",
  account: "D BEST GROUP",
  currency: "IDR",
  premium: 100_000_000,
  discount: 0,
  brokeragePct: 15,
  insurers: [
    { insurer: "MAG", share: 60, additionalFeePct: 20 },
    { insurer: "LIPPO", share: 40, additionalFeePct: 30 },
  ],
  ...over,
})

const DATA: LossRatioReportData = {
  policies: [
    policy({}),
    policy({ id: "p2", rootId: "p1", policyNo: "P1/E1", type: "Endorsement", premium: 10_000_000 }),
    policy({
      id: "p3",
      rootId: "p3",
      yearStart: "2025-07-01",
      policyNo: "P3",
      type: "Renewal",
      premium: 120_000_000,
      insurers: [
        { insurer: "MAG", share: 50, additionalFeePct: 20 },
        { insurer: "LIPPO", share: 50, additionalFeePct: 30 },
      ],
    }),
    policy({
      id: "p4",
      rootId: "p4",
      yearStart: "2025-03-01",
      policyNo: "P4",
      cobCode: "02",
      cob: "MOTOR VEHICLE",
      account: "SPIL",
      premium: 50_000_000,
      brokeragePct: 25,
      insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }],
    }),
  ],
  claims: [
    // 30 jt + adjuster fee 1 jt = 31 jt.
    { id: "c1", claimNo: "C1", rootId: "p1", status: "Settled", paidAmount: 30_000_000, adjusterFeeAmount: 1_000_000, salvageAmount: 0, currency: "IDR" },
    { id: "c2", claimNo: "C2", rootId: "p3", status: "Rejected", paidAmount: 10_000_000, adjusterFeeAmount: 0, salvageAmount: 0, currency: "IDR" },
    { id: "c3", claimNo: "C3", rootId: "p4", status: "Outstanding", paidAmount: 20_000_000, adjusterFeeAmount: 0, salvageAmount: 0, currency: "IDR" },
  ],
}

test("loss ratio per asuransi: per COB per tahun, seperti laporan MAG", () => {
  const [mag] = insurerCobLossRatio(DATA, "MAG")
  assert.equal(mag.insurer, "MAG")
  const property = mag.cobs.find((c) => c.cob === "PROPERTY")!
  assert.deepEqual(
    property.years.map((y) => [y.year, y.gross, netPremium(y), y.claim, y.topClaimAccount]),
    [
      // 110 jt × 60% = 66 jt; net = 66 − BF 9,9 − EF 13,2 − PPN 2,2% × 23,1 (excl. VAT) =
      // 42.391.800, sama dengan Net ke asuransi placing (22 November 2026); klaim 31 jt × 60%.
      ["2024", 66_000_000, 42_391_800, 18_600_000, "D BEST GROUP"],
      // Klaim Rejected tidak dihitung.
      ["2025", 60_000_000, 38_538_000, 0, null],
    ]
  )
  const motor = mag.cobs.find((c) => c.cob === "MOTOR VEHICLE")!
  assert.deepEqual(motor.years.map((y) => [y.year, y.gross, netPremium(y), y.claim]), [["2025", 50_000_000, 37_225_000, 20_000_000]])
  assert.deepEqual(
    mag.all.years.map((y) => [y.year, y.gross, netPremium(y), y.claim]),
    [
      ["2024", 66_000_000, 42_391_800, 18_600_000],
      ["2025", 110_000_000, 75_763_000, 20_000_000],
    ]
  )
  assert.deepEqual(insurerCobLossRatio(DATA).map((r) => r.insurer), ["LIPPO", "MAG"])
})

test("loss ratio akun per asuransi: per tahun polis, terbaru dulu, dengan share efektif", () => {
  const r = accountLossRatio(DATA, "D BEST GROUP")
  assert.deepEqual(r.years.map((y) => y.label), ["2025-2026", "2024-2025"])
  const y2024 = r.years[1]
  assert.deepEqual(
    y2024.insurers.map((i) => [i.insurer, i.share, i.gross, i.brokerage, i.fee, netPremium(i), i.claim]),
    [
      ["MAG", 0.6, 66_000_000, 9_900_000, 13_200_000, 42_391_800, 18_600_000],
      ["LIPPO", 0.4, 44_000_000, 6_600_000, 13_200_000, 23_764_400, 12_400_000],
    ]
  )
  assert.equal(r.total.gross, 230_000_000)
  assert.equal(r.total.claim, 31_000_000)
  assert.deepEqual(r.insurers.map((i) => i.insurer), ["MAG", "LIPPO"])
  assert.deepEqual(lossRatioAccounts(DATA), ["D BEST GROUP", "SPIL"])
})

test("workbook loss ratio: sheet per asuransi dan sheet akun", async () => {
  const wb = new ExcelJS.Workbook()
  fillInsurerCobLossRatio(wb, insurerCobLossRatio(DATA), { start: "2021-01-01", end: "2026-10-31" }, "2026-11-21")
  fillAccountLossRatio(wb, accountLossRatio(DATA, "D BEST GROUP"), { start: "2021-01-01", end: "2026-10-31" }, "2026-11-21")
  const read = new ExcelJS.Workbook()
  await read.xlsx.load(await wb.xlsx.writeBuffer())
  // Sheet MAG dan LIPPO kedua (akun) diberi akhiran supaya unik.
  assert.deepEqual(read.worksheets.map((w) => w.name), [
    "LIPPO",
    "MAG",
    "Keterangan",
    "Per Tahun",
    "Gabungan",
    "MAG (2)",
    "LIPPO (2)",
  ])
  // Semua asuransi: satu sheet COMPAR per asuransi, mulai kolom B seperti Excel MAG.
  const mag = read.getWorksheet("MAG")!
  assert.equal(mag.getCell("B1").value, "MAG")
  assert.equal(mag.getCell("B2").value, "AS OF OKTOBER 2026")
  assert.equal(mag.getCell("B3").value, "PROPERTY")
  assert.deepEqual(
    ["B4", "C4", "D4", "E4", "F4", "G4"].map((c) => mag.getCell(c).value),
    ["TAHUN", "SUM OF GROSS PREMIUM", "SUM OF NET PREMIUM", "SUM OF CLAIM", "RATIO BASE ON GROSS PREMIUM", "RATIO BASE ON NET PREMIUM"]
  )
  assert.deepEqual([mag.getCell("B5").value, mag.getCell("C5").value, mag.getCell("E5").value], [2024, 66_000_000, 18_600_000])
  const perYear = read.getWorksheet("Per Tahun")!
  assert.equal(perYear.getCell("A6").value, "TOTAL 2025-2026")
})

test("loss ratio per asuransi: sheet persis COB.pdf MAG", async () => {
  // Agus, 2 Desember 2026: "buatin PR biar sama persis kayak gambar MAG".
  const only = (over: Partial<LrPolicy>) =>
    policy({ brokeragePct: 10, insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }], ...over })
  const data: LossRatioReportData = {
    policies: [
      only({ id: "a", rootId: "a", yearStart: "2025-02-01", premium: 100_000_000 }),
      only({ id: "b", rootId: "b", yearStart: "2026-03-01", premium: 50_000_000 }),
      only({ id: "c", rootId: "c", yearStart: "2025-04-01", cobCode: "04", cob: "MARINE HULL", premium: 20_000_000 }),
      only({ id: "d", rootId: "d", yearStart: "2026-02-01", cobCode: "04", cob: "MARINE HULL", premium: 0 }),
      only({ id: "e", rootId: "e", yearStart: "2025-05-01", cobCode: "12", cob: "MISCELLANEOUS", premium: 10_000_000 }),
    ],
    claims: [
      { id: "k", claimNo: "K", rootId: "a", status: "Settled", paidAmount: 150_000_000, adjusterFeeAmount: 0, salvageAmount: 0, currency: "IDR" },
    ],
  }
  const wb = new ExcelJS.Workbook()
  fillInsurerCobLossRatio(wb, insurerCobLossRatio(data), { start: "2021-01-01", end: "2026-10-31" }, "2026-12-02")
  const read = new ExcelJS.Workbook()
  await read.xlsx.load(await wb.xlsx.writeBuffer())
  // Satu asuransi tanpa data lampiran: nama sheet seperti Excel MAG.
  assert.deepEqual(read.worksheets.map((w) => w.name), ["COMPAR PREMI VS CLAIM (Okt)", "Keterangan"])
  const ws = read.getWorksheet("COMPAR PREMI VS CLAIM (Okt)")!
  const value = (ref: string) => ws.getCell(ref).value

  // Kolom A kosong seperti Excel MAG; judul di tengah B–G, lalu tabel urut COB.pdf: Marine Hull
  // sesudah Miscellaneous.
  assert.deepEqual([value("B1"), value("B2")], ["MAG", "AS OF OKTOBER 2026"])
  assert.ok(ws.model.merges.includes("B1:G1"))
  assert.deepEqual(
    ["B3", "B9", "B14", "B20"].map(value),
    ["PROPERTY", "MISCELLANEOUS", "MARINE HULL", "ALL BISNIS"]
  )
  assert.equal(value("A3"), null)

  // Tahun angka, tahun berjalan "as at 31 Oktober", baris total tanpa label.
  assert.deepEqual(["B5", "B6", "B7"].map(value), [2025, "as at 31 Oktober", null])
  assert.deepEqual(value("F5"), { formula: 'IF(C5=0,"-",E5/C5)', result: 1.5 })
  assert.deepEqual(value("C7"), { formula: "SUM(C5:C6)", result: 150_000_000 })
  // Accounting seperti Excel MAG; dicek di workbook tulisan karena exceljs membuang "\" saat membaca.
  const written = wb.getWorksheet("COMPAR PREMI VS CLAIM (Okt)")!
  assert.equal(written.getCell("C5").numFmt, '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-')
  assert.equal(written.getCell("F5").numFmt, "0.00%")
  // Catatan akun klaim terbesar di kolom H tanpa judul kolom, hanya di baris berklaim.
  assert.deepEqual([value("H4"), value("H5"), value("H6")], [null, "D BEST GROUP", null])

  // Klaim 150 jt melebihi net premium: total merah. Marine Hull tanpa klaim: hijau.
  assert.equal(ws.getCell("C7").font.color?.argb, "FFFF0000")
  assert.equal(ws.getCell("C7").font.bold, true)
  assert.equal(ws.getCell("G18").font.color?.argb, "FF00B050")
  // Premi 0: rasio "-", bukan #DIV/0!.
  assert.deepEqual(value("F17"), { formula: 'IF(C17=0,"-",E17/C17)', result: "-" })

  // ALL BISNIS tanpa catatan akun, seperti COB.pdf.
  assert.deepEqual([value("B22"), value("C22"), value("H22")], [2025, 130_000_000, null])

  assert.equal(read.getWorksheet("Keterangan")!.getCell("A1").value, "LOSS RATIO PER ASURANSI")
})

// Lampiran seperti Excel produksi MAG "Produksi Lestari Cipta Hokindo all COB" (Agus, 18 Desember 2026).

const claimRow = (over: Partial<ClaimStatRow>): ClaimStatRow => ({
  claimNo: "K",
  insuredName: "PT SATU",
  insurer: "MAG",
  insurers: [],
  policyNo: "P-A",
  cob: "Property",
  currency: "IDR",
  sumInsured: 0,
  estimatedLoss: 0,
  claimedAmount: 0,
  paidAmount: 0,
  adjusterFeeAmount: 0,
  salvageAmount: 0,
  lossDate: "2026-04-01",
  reportedDate: null,
  documentCompleteDate: null,
  spkDate: null,
  lodDate: null,
  status: "Outstanding",
  stage: "Tunggu Dokumen",
  adjuster: "",
  lossDescription: "",
  notes: "",
  lastFollowup: null,
  ...over,
})

const COINSURED = [
  { insurer: "MAG", share: 60, additionalFeePct: 10, leader: true },
  { insurer: "LIPPO", share: 40, additionalFeePct: 0 },
]

/** Tahun polis 2025 (sudah lewat) dan 2026 (as at 30 November) untuk lampiran. */
const ATTACHED: LossRatioReportData = {
  policies: [
    policy({ id: "a", rootId: "a", yearStart: "2026-03-01", policyNo: "P-A", account: "SATU", discount: 5_000_000, insurers: COINSURED }),
    policy({ id: "a1", rootId: "a", yearStart: "2026-03-01", policyNo: "P-A/E1", type: "Endorsement", account: "SATU", premium: 10_000_000, insurers: COINSURED }),
    policy({
      id: "b",
      rootId: "b",
      yearStart: "2026-05-01",
      policyNo: "P-B",
      cobCode: "03",
      cob: "MARINE CARGO",
      account: "PT A",
      currency: "USD",
      premium: 1_000,
      brokeragePct: 20,
      insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }],
    }),
    // Polis induk MOP tanpa premi deposit: tidak punya baris produksi.
    policy({ id: "m", rootId: "m", yearStart: "2026-02-01", policyNo: "MOP-1", cobCode: "03", cob: "MARINE CARGO", premium: 0, insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }] }),
    // Tahun polis 2025 hanya di COMPAR, tidak di lampiran.
    policy({ id: "o", rootId: "o", yearStart: "2025-06-01", policyNo: "P-O", premium: 50_000_000, insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }] }),
  ],
  claims: [
    { id: "k1", claimNo: "CLM-1", rootId: "a", status: "Settled", paidAmount: 20_000_000, adjusterFeeAmount: 1_000_000, salvageAmount: 0, currency: "IDR" },
    { id: "k2", claimNo: "CLM-2", rootId: "b", status: "Rejected", paidAmount: 5_000, adjusterFeeAmount: 0, salvageAmount: 0, currency: "USD" },
    { id: "k3", claimNo: "CLM-3", rootId: "o", status: "Settled", paidAmount: 10_000_000, adjusterFeeAmount: 0, salvageAmount: 0, currency: "IDR" },
  ],
  attachment: {
    start: "2026-01-01",
    policies: {
      a: recap({
        policyNo: "P-A",
        insuredName: "PT SATU",
        clientName: "PT SATU",
        clientCodes: { MAG: "D01SA00001" },
        sourceCode: "SRC",
        sourceName: "LCH JAKARTA",
        cobName: "Property",
        coverCode: "PAR",
        coverName: "Property All Risk",
        periodStart: "2026-03-01",
        periodEnd: "2027-03-01",
        productionDate: "2026-03-01",
        productionMonth: "2026-03",
        recordedDate: "2026-02-25",
        insurers: COINSURED,
      }),
      a1: recap({
        policyNo: "P-A/E1",
        parentPolicyNo: "P-A",
        type: "Endorsement",
        insuredName: "PT SATU",
        clientName: "PT SATU",
        clientCodes: { MAG: "D01SA00001" },
        periodStart: "2026-03-01",
        periodEnd: "2027-03-01",
        productionDate: "2026-06-10",
        productionMonth: "2026-06",
        recordedDate: "2026-06-10",
        insurers: COINSURED,
      }),
      b: recap({
        policyNo: "P-B",
        cobCode: "03",
        cobName: "Marine Cargo",
        currency: "USD",
        productionDate: "2026-05-01",
        productionMonth: "2026-05",
        insurers: [{ insurer: "MAG", share: 100, additionalFeePct: 0 }],
      }),
      m: recap({ policyNo: "MOP-1", openCoverMaster: true, premium: 0, cobCode: "03", cobName: "Marine Cargo" }),
    },
    claims: [
      claimRow({ claimNo: "CLM-1", sumInsured: 1_000_000_000, estimatedLoss: 25_000_000, reportedDate: "2026-04-10", status: "Settled", notes: "Kebakaran gudang", lastFollowup: { date: "2026-05-02", note: "Dokumen lengkap" } }),
      claimRow({ claimNo: "CLM-2", insuredName: "PT A", policyNo: "P-B", currency: "USD", sumInsured: 2_000, estimatedLoss: 1_000, reportedDate: "2026-07-01", status: "Rejected" }),
    ],
    statusLabels: Object.fromEntries(CLAIM_STATUSES.map((st) => [st, st.toUpperCase()])) as Record<ClaimStatus, string>,
  },
}

test("lampiran loss ratio: mulai 1 Januari tahun akhir periode dan nama sheet seperti MAG", () => {
  assert.equal(attachmentStart("2021-01-01", "2026-11-30"), "2026-01-01")
  // Periode yang mulai di tengah tahun akhir: lampiran mulai dari awal periode.
  assert.equal(attachmentStart("2026-04-01", "2026-11-30"), "2026-04-01")
  assert.equal(magSheetMonth("2026-11-30"), "Nov 26")
  assert.equal(magSheetMonth("2026-12-18"), "Des 26")
})

test("lampiran loss ratio: Data Produksi per polis per asuransi seperti data produksi MAG", () => {
  const att = magAttachment(ATTACHED, "MAG")!
  // Urut bulan produksi: P-A (Maret), P-B (Mei), endorsement P-A (Juni); MOP tanpa premi dan tahun
  // polis 2025 tidak ikut.
  assert.deepEqual(
    att.production.map((r) => [r.values.thn, r.values.mth, r.values.policyno, r.values.CERTIFICATENO, r.values.tipe]),
    [
      [2026, 3, "P-A", "", "NEW"],
      [2026, 5, "P-B", "", "NEW"],
      [2026, 6, "P-A", "P-A/E1", "ENDORSE"],
    ]
  )
  const [a, b] = att.production
  assert.deepEqual(
    [a.values.insured, a.values.aname, a.values.source, a.values.cob, a.values.toc, a.values.INS_TYPE],
    ["D01SA00001 - PT SATU", "PT SATU", "SRC - LCH JAKARTA", "01 - PROPERTY", "PAR - Property All Risk", "COINSURANCE LEADER"]
  )
  assert.deepEqual([a.values.pdate, a.values.sdate, a.values.edate, a.values.tgl_paid], ["02/25/2026", "03/01/2026", "03/01/2027", 0])
  // 100 jt × 60%: diskon 5 jt, brokerage 15%, EF 10% excl. VAT, PPN 2,2% × (BF + EF); keluar negatif.
  assert.deepEqual(
    ["Premium_Gross", "Premium_Discount", "Premium_Commission", "RM_Fee", "PPN"].map((k) => a.values[k as "PPN"]),
    [60_000_000, -3_000_000, -9_000_000, -6_000_000, -330_000]
  )
  // USD: nilai OC dan IDR dengan kurs report; tanpa diskon tetap 0, bukan -0.
  assert.equal(b.values.rate, FX.USD)
  assert.deepEqual(
    ["Premium_Gross_OC", "Premium_Gross", "Premium_Commission_OC", "Premium_Commission", "PPN_OC", "Premium_Discount"].map(
      (k) => b.values[k as "PPN"]
    ),
    [1_000, 1_000 * FX.USD, -200, -200 * FX.USD, -4.4, 0]
  )
  assert.ok(Object.is(b.values.Premium_Discount, 0))
  assert.equal(b.values.INS_TYPE, "DIRECT INSURANCE")
  // Anggota co-insurance.
  const lippo = magAttachment(ATTACHED, "LIPPO")!.production[0]
  assert.deepEqual([lippo.values.insured, lippo.values.INS_TYPE, lippo.values.Premium_Gross], ["PT SATU", "COINSURANCE MEMBER", 40_000_000])
})

test("lampiran loss ratio: Sum Produksi dan Sum Klaim sama dengan baris as at di COMPAR", () => {
  const [mag] = insurerCobLossRatio(ATTACHED, "MAG")
  const asAt = mag.all.years.find((y) => y.year === "2026")!
  const att = magAttachment(ATTACHED, "MAG")!

  const production = magProductionPivot(att.production, false)
  assert.deepEqual(production.map((n) => n.label), ["01 - PROPERTY", "03 - MARINE CARGO"])
  assert.deepEqual(production[0].children.map((n) => n.label), ["D01SA00001 - PT SATU"])
  const sum = (i: number) => production.reduce((t, n) => t + n.values[i], 0)
  // Gross, diskon, komisi, RM fee, PPN; Net Premi = jumlahnya = net premium COMPAR.
  assert.equal(sum(0), asAt.gross)
  assert.equal(Math.round(sum(0) + sum(1) + sum(2) + sum(3) + sum(4)), Math.round(netPremium(asAt)))
  assert.equal(Math.round(netPremium(asAt)), 59_025_720)

  // Klaim: CLM-1 (bagian MAG 60%) dan CLM-2 (Rejected, nilai 0); klaim tahun polis 2025 tidak ikut.
  assert.deepEqual(
    att.claims.map((c) => [c.claimNo, c.share, c.sumInsured, c.estimatedLoss, c.claim, c.status]),
    [
      ["CLM-1", 0.6, 600_000_000, 15_000_000, 12_600_000, "SETTLED"],
      ["CLM-2", 1, 2_000 * FX.USD, 1_000 * FX.USD, 0, "REJECTED"],
    ]
  )
  assert.deepEqual([att.claims[0].remark, att.claims[0].note], ["02 Mei 2026: Dokumen lengkap", "Kebakaran gudang"])
  const claims = magClaimPivot(att.claims, false)
  // Tanpa Rejected; Grand Total klaim loss ratio = klaim baris as at COMPAR.
  assert.deepEqual(claims.map((n) => [n.label, n.values]), [["01 - PROPERTY", [15_000_000, 12_600_000]]])
  assert.equal(claims[0].values[1], asAt.claim)
})

test("workbook loss ratio satu asuransi: lima sheet seperti Excel MAG", async () => {
  const end = "2026-11-30"
  const wb = new ExcelJS.Workbook()
  fillInsurerCobLossRatio(
    wb,
    insurerCobLossRatio(ATTACHED, "MAG"),
    { start: "2021-01-01", end },
    "2026-12-18",
    magAttachment(ATTACHED, "MAG")
  )
  const read = new ExcelJS.Workbook()
  await read.xlsx.load(await wb.xlsx.writeBuffer())
  assert.deepEqual(read.worksheets.map((w) => w.name), [
    "Data Produksi Nov 26",
    "Sum Produksi Nov 26",
    "Klaim Nov 26",
    "Sum Klaim Nov 26",
    "COMPAR PREMI VS CLAIM (Nov)",
    "Keterangan",
  ])

  const data = read.getWorksheet("Data Produksi Nov 26")!
  assert.deepEqual(
    (data.getRow(1).values as unknown[]).slice(1),
    ["thn", "mth", "insured", "aname", "source", "cob", "toc", "tipe", "INS_TYPE", "tgl_paid", "policyno", "CERTIFICATENO", "pdate", "sdate", "edate", "adate", "currency", "rate", "Premium_Gross_OC", "Premium_Gross", "Premium_Discount_OC", "Premium_Discount", "Premium_Commission_OC", "Premium_Commission", "RM_Fee_OC", "RM_Fee", "PPN_OC", "PPN"]
  )
  assert.deepEqual([data.getCell("C2").value, data.getCell("T2").value, data.getCell("AB2").value], ["D01SA00001 - PT SATU", 60_000_000, -330_000])
  assert.equal(data.views[0].state, "frozen")
  assert.equal(wb.getWorksheet("Data Produksi Nov 26")!.getCell("T2").numFmt, '_-* #,##0_-;\\-* #,##0_-;_-* "-"??_-;_-@_-')

  const sp = read.getWorksheet("Sum Produksi Nov 26")!
  assert.deepEqual([sp.getCell("A1").value, sp.getCell("A3").value, sp.getCell("B3").value], ["PRODUKSI MAG AS OF NOVEMBER 2026", "asuransi", "MAG"])
  assert.deepEqual((sp.getRow(5).values as unknown[]).slice(1), [
    "Row Labels",
    "Sum of Premium_Gross",
    "Sum of Premium_Discount",
    "Sum of Premium_Commission",
    "Sum of RM_Fee",
    "Sum of PPN",
    "Net Premi",
  ])
  // Baris COB kuning, tertanggung menjorok, Grand Total terakhir dengan Net Premi rumus.
  assert.deepEqual(["A6", "A7", "A8", "A9", "A10"].map((c) => sp.getCell(c).value), [
    "01 - PROPERTY",
    "D01SA00001 - PT SATU",
    "03 - MARINE CARGO",
    "PT A",
    "Grand Total",
  ])
  assert.equal((sp.getCell("A6").fill as ExcelJS.FillPattern).fgColor?.argb, "FFFFFF00")
  assert.equal(sp.getCell("A7").alignment.indent, 1)
  assert.deepEqual(sp.getCell("G10").value, { formula: "SUM(B10:F10)", result: 59_025_720 })
  assert.equal(sp.getCell("B10").value, 82_200_000)

  const klaim = read.getWorksheet("Klaim Nov 26")!
  assert.equal(klaim.getCell("A1").value, "LIST CLAIM 2026")
  assert.deepEqual(
    ["A6", "B6", "G6", "H6", "I6", "J6", "K6", "Q6"].map((c) => klaim.getCell(c).value),
    ["No.", "Register No", "Share", "Sum Insured", "Estimated Claim", "Claim Loss Ratio", "DOL", "Note"]
  )
  assert.equal(klaim.getCell("B7").value, "No. Registrasi")
  assert.deepEqual(["A8", "B8", "D8", "F8", "J8", "O8"].map((c) => klaim.getCell(c).value), [1, "CLM-1", "MAG", "01 - PROPERTY", 12_600_000, "SETTLED"])
  assert.deepEqual(klaim.getCell("L8").value, new Date("2026-04-10T00:00:00.000Z"))

  const sk = read.getWorksheet("Sum Klaim Nov 26")!
  assert.equal(sk.getCell("A1").value, "CLAIM MAG AS OF NOVEMBER 2026")
  assert.deepEqual(["A3", "B3", "A4", "B4"].map((c) => sk.getCell(c).value), ["Insurer", "MAG", "Status", "Tanpa Rejected"])
  assert.deepEqual((sk.getRow(6).values as unknown[]).slice(1), ["Row Labels", "Sum of Estimated Claim", "Sum of Claim Loss Ratio"])
  assert.deepEqual(["A7", "A8", "A9", "C9"].map((c) => sk.getCell(c).value), ["01 - PROPERTY", "PT SATU", "Grand Total", 12_600_000])

  // COMPAR: baris as at 30 November sama dengan Grand Total Sum Produksi dan Sum Klaim.
  const compar = read.getWorksheet("COMPAR PREMI VS CLAIM (Nov)")!
  const allBisnis = compar.getColumn(2).values.findIndex((v) => v === "ALL BISNIS")
  assert.deepEqual(
    [2, 3, 4, 5].map((c) => compar.getRow(allBisnis + 3).getCell(c).value),
    ["as at 30 November", 82_200_000, 59_025_720, 12_600_000]
  )
  const notes = read.getWorksheet("Keterangan")!
  assert.match(String(notes.getCell("A7").value), /^Lampiran \(Data Produksi, Sum Produksi, Klaim, Sum Klaim\)/)
})

test("workbook loss ratio semua asuransi: lampiran digabung, COMPAR per asuransi", async () => {
  const wb = new ExcelJS.Workbook()
  fillInsurerCobLossRatio(
    wb,
    insurerCobLossRatio(ATTACHED),
    { start: "2021-01-01", end: "2026-11-30" },
    "2026-12-18",
    magAttachment(ATTACHED)
  )
  const read = new ExcelJS.Workbook()
  await read.xlsx.load(await wb.xlsx.writeBuffer())
  assert.deepEqual(read.worksheets.map((w) => w.name), [
    "Data Produksi Nov 26",
    "Sum Produksi Nov 26",
    "Klaim Nov 26",
    "Sum Klaim Nov 26",
    "LIPPO",
    "MAG",
    "Keterangan",
  ])
  const data = read.getWorksheet("Data Produksi Nov 26")!
  assert.equal(data.getCell("AC1").value, "asuransi")
  assert.deepEqual(["K2", "AC2", "K3", "AC3"].map((c) => data.getCell(c).value), ["P-A", "LIPPO", "P-A", "MAG"])
  const sp = read.getWorksheet("Sum Produksi Nov 26")!
  assert.deepEqual([sp.getCell("A1").value, sp.getCell("B3").value], ["PRODUKSI SEMUA ASURANSI AS OF NOVEMBER 2026", "(All)"])
  // Asuransi, lalu COB, lalu tertanggung.
  assert.deepEqual(["A6", "A7", "A8", "A9", "A10", "A11"].map((c) => sp.getCell(c).value), [
    "LIPPO",
    "01 - PROPERTY",
    "PT SATU",
    "MAG",
    "01 - PROPERTY",
    "D01SA00001 - PT SATU",
  ])
  assert.deepEqual([sp.getCell("A7").alignment.indent, sp.getCell("A8").alignment.indent], [1, 2])
  // Grand Total semua asuransi: 110 jt × 100% + USD 1.000.
  assert.deepEqual([sp.getCell("A14").value, sp.getCell("B14").value], ["Grand Total", 110_000_000 + 1_000 * FX.USD])
})

test("loss ratio per asuransi: label tahun dan judul periode", () => {
  assert.equal(magYearLabel("2026", "2026-10-31"), "as at 31 Oktober")
  assert.equal(magYearLabel("2025", "2026-10-31"), 2025)
  // Periode sampai 31 Desember: tahun penuh, tetap angka tahun.
  assert.equal(magYearLabel("2026", "2026-12-31"), 2026)
  assert.equal(magYearLabel("2026", "2026-06-05"), "as at 5 Juni")
  assert.equal(magAsOf("2026-10-31"), "AS OF OKTOBER 2026")
  assert.equal(magAsOf("2026-12-31"), "AS OF DESEMBER 2026")
  assert.equal(magTotalLoss(100, 99.99), true)
  assert.equal(magTotalLoss(0, 0), false)
})

test("loss ratio: brokerage dan EF incl. VAT ditulis sebelum PPN, net sama dengan placing", () => {
  // 100 jt, brokerage 15% incl. VAT dan EF 10% incl. VAT (Agus dan Harry, 22 November 2026).
  const share = policyShare(
    {
      id: "x",
      rootId: "x",
      yearStart: "2026-01-01",
      policyNo: "X",
      type: "Baru",
      cobCode: "01",
      cob: "PROPERTY",
      account: "X",
      currency: "IDR",
      premium: 100_000_000,
      discount: 0,
      brokeragePct: 15,
      includeVat: true,
      insurers: [],
    },
    { insurer: "MAG", share: 100, additionalFeePct: 10, additionalFeeIncludeVat: true }
  )
  assert.equal(Math.round(share.brokerage * 100) / 100, 14_677_103.72)
  // EF incl. VAT × 97,8% (sheet TARIF EF Team LCH, 23 November 2026).
  assert.equal(Math.round(share.fee * 100) / 100, 9_780_000)
  // Yang dipotong dari premi tetap 15% + 10% karena PPN sudah di dalam persennya.
  assert.equal(netPremium({ ...share, claim: 0 }), 75_000_000)
})
