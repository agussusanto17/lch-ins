import assert from "node:assert/strict"
import test from "node:test"
import ExcelJS from "exceljs"

import {
  accountLossRatio,
  fillAccountLossRatio,
  fillInsurerCobLossRatio,
  insurerCobLossRatio,
  lossRatioAccounts,
  magAsOf,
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
  const mag = read.getWorksheet("MAG")!
  assert.equal(mag.getCell("A1").value, "MAG")
  assert.equal(mag.getCell("A2").value, "AS OF OKTOBER 2026")
  assert.equal(mag.getCell("A3").value, "PROPERTY")
  assert.deepEqual(
    ["A4", "B4", "C4", "D4", "E4", "F4"].map((c) => mag.getCell(c).value),
    ["TAHUN", "SUM OF GROSS\nPREMIUM", "SUM OF NET\nPREMIUM", "SUM OF CLAIM", "RATIO BASE ON\nGROSS PREMIUM", "RATIO BASE ON\nNET PREMIUM"]
  )
  assert.deepEqual([mag.getCell("A5").value, mag.getCell("B5").value, mag.getCell("D5").value], [2024, 66_000_000, 18_600_000])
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
  assert.deepEqual(read.worksheets.map((w) => w.name), ["MAG", "Keterangan"])
  const ws = read.getWorksheet("MAG")!
  const value = (ref: string) => ws.getCell(ref).value

  // Judul di tengah A–F, lalu tabel urut COB.pdf: Marine Hull sesudah Miscellaneous.
  assert.deepEqual([value("A1"), value("A2")], ["MAG", "AS OF OKTOBER 2026"])
  assert.ok(ws.model.merges.includes("A1:F1"))
  assert.deepEqual(
    ["A3", "A9", "A14", "A20"].map(value),
    ["PROPERTY", "MISCELLANEOUS", "MARINE HULL", "ALL BISNIS"]
  )

  // Tahun angka, tahun berjalan "as at 31 Oktober", baris total tanpa label.
  assert.deepEqual(["A5", "A6", "A7"].map(value), [2025, "as at 31 Oktober", null])
  assert.deepEqual(value("E5"), { formula: 'IF(B5=0,"-",D5/B5)', result: 1.5 })
  assert.deepEqual(value("B7"), { formula: "SUM(B5:B6)", result: 150_000_000 })
  // Accounting seperti Excel MAG; dicek di workbook tulisan karena exceljs membuang "\" saat membaca.
  const written = wb.getWorksheet("MAG")!
  assert.equal(written.getCell("B5").numFmt, '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-')
  assert.equal(written.getCell("E5").numFmt, "0.00%")
  // Catatan akun klaim terbesar tanpa judul kolom, hanya di baris berklaim.
  assert.deepEqual([value("G4"), value("G5"), value("G6")], [null, "D BEST GROUP", null])

  // Klaim 150 jt melebihi net premium: total merah. Marine Hull tanpa klaim: hijau.
  assert.equal(ws.getCell("B7").font.color?.argb, "FFFF0000")
  assert.equal(ws.getCell("B7").font.bold, true)
  assert.equal(ws.getCell("F18").font.color?.argb, "FF00B050")
  // Premi 0: rasio "-", bukan #DIV/0!.
  assert.deepEqual(value("E17"), { formula: 'IF(B17=0,"-",D17/B17)', result: "-" })

  // ALL BISNIS tanpa catatan akun, seperti COB.pdf.
  assert.deepEqual([value("A22"), value("B22"), value("G22")], [2025, 130_000_000, null])

  assert.equal(read.getWorksheet("Keterangan")!.getCell("A1").value, "LOSS RATIO PER ASURANSI")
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
