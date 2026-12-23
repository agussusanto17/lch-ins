import assert from "node:assert/strict"
import test from "node:test"

import { recapAccountRows, recapRows, type RecapPolicy, type RecapRow } from "../lib/production-recap"
import {
  cssContent,
  hasRecapPdfValue,
  isoFromRecapDate,
  RECAP_PDF_MEASURES,
  recapPdfReport,
} from "../lib/production-recap-pdf"

const MAG = "PT Asuransi Multi Artha Guna Tbk"
const SINAR_MAS = "PT Asuransi Sinar Mas"

function policy(over: Partial<RecapPolicy> = {}): RecapPolicy {
  return {
    policyNo: "018/LCH-PLCMT/CI-MV/XI/2026",
    parentPolicyNo: null,
    slipNo: "018/LCH-PLCMT/PS-MV/XI/2026",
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
    periodStart: "2026-11-01",
    periodEnd: "2027-11-01",
    productionDate: "2026-11-01",
    recordedDate: "2026-11-12",
    paidDate: null,
    currency: "IDR",
    premium: 1_000_000,
    brokeragePct: 15,
    remarks: null,
    groupingInsured: null,
    cobOjkClass: null,
    placementLocation: null,
    insurers: [{ insurer: MAG, share: 100, additionalFeePct: 0 }],
    ...over,
  }
}

/** Baris Rekap Produksi versi 2, sumber halaman PDF. */
const v2 = (policies: RecapPolicy[], fx?: Record<string, number>) => recapRows(policies, fx, 2)

/** Jumlah IDR satu kolom PDF di baris Excel. */
const excelTotal = (rows: RecapRow[]) =>
  RECAP_PDF_MEASURES.map(({ key }) => rows.reduce((s, r) => s + (r[key] as number), 0))

test("PDF memuat baris bernilai: EF MAG ikut di polis nota, sponsorship tidak, total sama dengan Excel", () => {
  const nota = policy({
    policyNo: "NOTA/PAR/001",
    slipNo: null,
    insuredName: "PT NOTA LAIN",
    clientName: "PT Nota Lain",
    cobCode: "01",
    cobName: "PROPERTY",
  })
  const rows = v2([
    policy({
      sumInsured: 100_000_000,
      efNote: nota,
      insurers: [
        { insurer: MAG, share: 60, additionalFeePct: 10, feeSubAccount: "EF (MAG)", feeSubAccountCode: "ef_mag" },
        { insurer: SINAR_MAS, share: 40, additionalFeePct: 5 },
      ],
    }),
  ])
  // EF Sinar Mas jadi O/I-SPONSORSHIP: nilainya hanya di kolom akuntansi, jadi tidak ditulis.
  assert.deepEqual(
    rows.filter((r) => !hasRecapPdfValue(r)).map((r) => [r.asuransi, r["sub akun pnl"]]),
    [[SINAR_MAS, "O/I-SPONSORSHIP"]]
  )
  const report = recapPdfReport(rows)
  assert.deepEqual(report.total.idr, excelTotal(rows))
  // Komisi EF MAG ditulis atas nama polis nota, seperti di Excel.
  const [source, note] = report.months[0].policies
  assert.deepEqual(
    [source.policyNo, source.lines.map((l) => l.insurer), note.policyNo, note.slipNo, note.insured],
    ["018/LCH-PLCMT/CI-MV/XI/2026", [MAG, SINAR_MAS], "NOTA/PAR/001", null, "PT Nota Lain"]
  )
  const efMag = rows.find((r) => r.policyno === "NOTA/PAR/001")
  assert.equal(note.total.idr[3], efMag?.Premium_Commission)
  assert.equal(report.policyCount, 2)
})

test("satu baris per asuransi: cicilan dijumlah, Sum Insured sekali, rentang jatuh tempo", () => {
  const report = recapPdfReport(
    v2([
      policy({
        sumInsured: 100_000_000,
        premiumInstallments: [
          { no: 1, dueDate: "2026-11-01", pct: 33.33 },
          { no: 2, dueDate: "2027-03-01", pct: 33.33 },
          { no: 3, dueDate: "2027-07-01", pct: 33.34 },
        ],
        insurers: [
          { insurer: MAG, share: 60, additionalFeePct: 0 },
          { insurer: SINAR_MAS, share: 40, additionalFeePct: 0 },
        ],
      }),
    ])
  )
  const [p] = report.months[0].policies
  assert.deepEqual(p.installments, { count: 3, firstDue: "2026-11-01", lastDue: "2027-07-01" })
  assert.deepEqual(
    p.lines.map((l) => [l.insurer, l.certificate, l.amount.oc]),
    [
      [MAG, "", [60_000_000, 600_000, 0, -90_000]],
      [SINAR_MAS, "", [40_000_000, 400_000, 0, -60_000]],
    ]
  )
  assert.deepEqual(p.total, {
    currency: "IDR",
    oc: [100_000_000, 1_000_000, 0, -150_000],
    idr: [100_000_000, 1_000_000, 0, -150_000],
  })
  assert.deepEqual(
    [p.no, p.slipNo, p.type, p.source, p.spil, p.periodStart, p.periodEnd],
    [1, "018/LCH-PLCMT/PS-MV/XI/2026", "NEW", "LCH-ID", "Non SPIL", "2026-11-01", "2027-11-01"]
  )
  // Polis tanpa cicilan.
  assert.deepEqual(recapPdfReport(v2([policy()])).months[0].policies[0].installments, {
    count: 0,
    firstDue: null,
    lastDue: null,
  })
})

test("mata uang asing: nilai asli dan IDR; jumlah beberapa mata uang hanya IDR", () => {
  const report = recapPdfReport(
    v2(
      [policy({ policyNo: "USD/001", currency: "USD", premium: 1_000, brokeragePct: 10 }), policy()],
      { IDR: 1, USD: 16_000 }
    )
  )
  const [usd, idr] = report.months[0].policies
  assert.deepEqual([usd.currency, usd.rate, idr.currency, idr.rate], ["USD", 16_000, "IDR", 1])
  assert.deepEqual(usd.total, {
    currency: "USD",
    oc: [0, 1_000, 0, -100],
    idr: [0, 16_000_000, 0, -1_600_000],
  })
  assert.equal(report.months[0].total.currency, null)
  assert.equal(report.total.currency, null)
  assert.deepEqual(report.total.idr, [0, 17_000_000, 0, -1_750_000])
})

test("endorsement dan deklarasi di bawah nomor polis induk; polis dihitung per nomor polis", () => {
  const report = recapPdfReport(
    v2([
      policy({
        type: "Endorsement",
        policyNo: "P/001-E1",
        parentPolicyNo: "P/001",
        slipNo: "ES/001",
        endorsementSeq: 1,
        premium: 100_000,
        productionDate: "2026-12-02",
      }),
      policy({
        type: "Deklarasi",
        policyNo: "CERT/1",
        parentPolicyNo: "MOP/001",
        slipNo: "PS/MOP/001",
        premium: 500_000,
        productionDate: "2026-12-05",
      }),
      policy({ policyNo: "P/001", slipNo: "PS/001" }),
      policy({
        type: "Deklarasi",
        policyNo: "CERT/2",
        parentPolicyNo: "MOP/001",
        slipNo: "PS/MOP/001",
        premium: 250_000,
        productionDate: "2026-12-06",
      }),
      // Polis MOP tanpa premi deposit tidak punya produksi.
      policy({ policyNo: "MOP/001", slipNo: "PS/MOP/001", openCoverMaster: true, premium: 0 }),
    ])
  )
  assert.deepEqual(
    report.months.map((m) => [
      m.month,
      m.policyCount,
      m.policies.map((p) => [p.no, p.policyNo, p.type, p.slipNo, p.lines.map((l) => l.certificate)]),
    ]),
    [
      ["2026-11", 1, [[1, "P/001", "NEW", "PS/001", [""]]]],
      [
        "2026-12",
        2,
        [
          [2, "P/001", "ENDORSE", "ES/001", ["P/001-E1"]],
          [3, "MOP/001", "NEW", "PS/MOP/001", ["CERT/1", "CERT/2"]],
        ],
      ],
    ]
  )
  // P/001 muncul di dua bulan, dihitung sekali.
  assert.equal(report.policyCount, 2)
})

test("polis, endorsement, dan deklarasi dari upload tidak punya nomor slip", () => {
  const upload = { slipNo: null, premium: 100_000 }
  const [month] = recapPdfReport(
    v2([
      policy({ ...upload, policyNo: "P/009" }),
      policy({ ...upload, type: "Endorsement", policyNo: "P/008/END/2026-11", parentPolicyNo: "P/008" }),
      policy({ ...upload, type: "Deklarasi", policyNo: "000123", parentPolicyNo: "MOP/007" }),
    ])
  ).months
  assert.deepEqual(
    month.policies.map((p) => [p.policyNo, p.slipNo, p.lines[0].certificate]),
    [
      ["P/009", null, ""],
      ["P/008", null, "P/008/END/2026-11"],
      ["MOP/007", null, "000123"],
    ]
  )
})

test("nama tertanggung tanpa kode klien bila kodenya berbeda per asuransi", () => {
  const [p] = recapPdfReport(
    v2([
      policy({
        clientCodes: { [MAG]: "D45NF00001" },
        insurers: [
          { insurer: MAG, share: 50, additionalFeePct: 0 },
          { insurer: SINAR_MAS, share: 50, additionalFeePct: 0 },
        ],
      }),
    ])
  ).months[0].policies
  assert.equal(p.insured, "PT Nusantara Fleet Services")
  // Satu asuransi: ditulis seperti di Excel, dengan kodenya.
  const [single] = recapPdfReport(v2([policy({ clientCodes: { [MAG]: "D45NF00001" } })])).months[0]
    .policies
  assert.equal(single.insured, "D45NF00001 - PT Nusantara Fleet Services")
})

test("periode tanpa produksi dan tanggal rekap", () => {
  const empty = recapPdfReport([])
  assert.deepEqual([empty.months, empty.policyCount], [[], 0])
  assert.equal(isoFromRecapDate("11/01/2026"), "2026-11-01")
  assert.equal(isoFromRecapDate(""), "")
  assert.equal(isoFromRecapDate(0), "")
})

test("PDF satu akun: total dan jumlah polis hanya akun itu, semua akun = PDF lengkap", () => {
  const rows = v2([
    policy({ policyNo: "A/1", groupingInsured: "GRUP ALFA" }),
    policy({ policyNo: "A/2", groupingInsured: "GRUP ALFA", productionDate: "2026-12-02" }),
    policy({ policyNo: "B/1", groupingInsured: "GRUP BETA", premium: 3_000_000 }),
  ])
  const alfa = recapPdfReport(recapAccountRows(rows, "GRUP ALFA"))
  assert.deepEqual(
    alfa.months.map((m) => [m.month, m.policies.map((p) => [p.no, p.policyNo])]),
    [
      ["2026-11", [[1, "A/1"]]],
      ["2026-12", [[2, "A/2"]]],
    ]
  )
  assert.equal(alfa.policyCount, 2)
  assert.deepEqual(alfa.total.idr, [0, 2_000_000, 0, -300_000])
  const beta = recapPdfReport(recapAccountRows(rows, "GRUP BETA"))
  const all = recapPdfReport(recapAccountRows(rows, null))
  assert.deepEqual(
    all.total.idr,
    alfa.total.idr.map((v, i) => v + beta.total.idr[i])
  )
  assert.deepEqual(recapPdfReport(recapAccountRows(rows, "AKUN LAIN")).months, [])
})

test("nama akun di footer halaman tidak bisa memutus string CSS", () => {
  // Nama akun datang dari data dan alamat halaman, lalu ditulis di `content` dalam tag style.
  assert.equal(cssContent("GRUP D'ALFA & CO · 01 Nov 2026"), "GRUP D'ALFA & CO · 01 Nov 2026")
  const text = cssContent('A"; } body { display: none } </style>\\\n')
  assert.doesNotMatch(text, /["<\n]/)
  assert.equal(text, "A\\22 ; } body { display: none } \\3c /style>\\5c \\a ")
})
