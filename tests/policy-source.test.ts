import assert from "node:assert/strict"
import test from "node:test"

import ExcelJS from "exceljs"

import type { CobOption, SourceOption } from "../lib/form-options"
import { momReport } from "../lib/mom-report"
import {
  draftForSave,
  fillPolicyImportTemplate,
  matchSource,
  policiesFromRows,
  POLICY_TEMPLATE_EXTRA,
  type PolicyImportContext,
} from "../lib/policy-import"
import { RECAP_POLICY_HEADERS, recapPolicyRows, type RecapPolicy } from "../lib/production-recap"

/** Source (entitas LCH) per polis dari upload (tim finance LCH, 23 Desember 2026). */

const MAG = "PT Asuransi Multi Artha Guna Tbk"
const ASTRA = "PT Asuransi Astra Buana"

const SOURCES: SourceOption[] = [
  { id: "src-direct", code: "DIRECT", name: "Direct Client / Nasabah Langsung" },
  { id: "src-id", code: "LCH-ID", name: "PT. LCH Insurance Brokers" },
  { id: "src-sg", code: "LCH-SG", name: "LCH Insurance Brokers Pte Ltd" },
]

const CONTEXT: PolicyImportContext = {
  cobs: [
    { id: "cob-01", code: "01", label: "Property", covers: [], deductibles: [] },
    { id: "cob-03", code: "03", label: "Marine Cargo", covers: [], deductibles: [] },
  ] as unknown as CobOption[],
  insurers: [MAG, ASTRA],
  currencies: ["IDR"],
  sources: SOURCES,
  clients: [],
  policies: [],
}

const HEADERS = [...RECAP_POLICY_HEADERS, ...POLICY_TEMPLATE_EXTRA] as string[]
const line = (values: Record<string, unknown>) =>
  HEADERS.map((h) => values[h] ?? (["Premium_Discount_OC", "Commission_OC", "EF_OC"].includes(h) ? 0 : null))

const base = {
  tipe: "NEW",
  sdate: "02/01/2026",
  edate: "02/01/2027",
  insured: "PT Contoh Satu",
  cob: "01 - PROPERTY",
  asuransi: "MAG",
  currency: "IDR",
  Premium_Gross_OC: 1_000_000,
}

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
  currency: "IDR",
  premium: 1_000_000,
  brokeragePct: 10,
  remarks: null,
  groupingInsured: "CONTOH GROUP",
  cobOjkClass: null,
  placementLocation: null,
  insurers: [{ insurer: MAG, share: 100, additionalFeePct: 0 }],
  ...over,
})

test("source dikenali dari kode, kode dan nama, atau nama persis", () => {
  const code = (text: string) => matchSource(text, SOURCES)?.code ?? null
  assert.equal(code("LCH-SG"), "LCH-SG")
  assert.equal(code(" lch-id "), "LCH-ID")
  assert.equal(code("LCH-SG - LCH Insurance Brokers Pte Ltd"), "LCH-SG")
  // Nama di Master Data boleh sudah diganti sejak file dibuat; kodenya tetap.
  assert.equal(code("LCH-SG - nama lama"), "LCH-SG")
  assert.equal(code("PT LCH INSURANCE BROKERS"), "LCH-ID")
  // Kode dari asuransi dan nama yang hanya mirip tidak ditebak: nama kedua entitas hampir sama.
  assert.equal(code("X45LC00001 - LCH INSURANCE BROKERS"), null)
  assert.equal(code("LCH INSURANCE BROKERS"), null)
  assert.equal(matchSource("LCH-SG", undefined), null)
})

test("upload: source tersimpan per polis, kosong ikut induk atau klien, yang tidak dikenal ditolak", () => {
  const result = policiesFromRows(
    [
      HEADERS,
      line({ ...base, policyno: "P-1", "Group New Source Rev": "LCH-SG" }),
      // Asuransi kedua tanpa source ikut baris pertama polisnya.
      line({ ...base, policyno: "P-1", asuransi: "Astra Buana" }),
      line({ ...base, policyno: "P-2" }),
      line({ ...base, policyno: "P-3", "Group New Source Rev": 0 }),
      line({
        ...base,
        policyno: "MOP-1",
        CERTIFICATENO: "000001",
        cob: "03 - MARINE CARGO",
        "Tanggal Berlaku": "02/01/2026",
        "Group New Source Rev": "LCH-SG - LCH Insurance Brokers Pte Ltd",
      }),
      line({ ...base, policyno: "P-4", "Group New Source Rev": "LCH-SG" }),
      line({ ...base, policyno: "P-4", "Group New Source Rev": "LCH-ID", asuransi: "Astra Buana" }),
      line({ ...base, policyno: "P-5", "Group New Source Rev": "LCH INSURANCE BROKERS" }),
    ],
    { ...CONTEXT, acceptMissingParents: true }
  )
  assert.deepEqual(
    Object.fromEntries(result.drafts.map((d) => [d.policyNo, draftForSave(d).sourceId])),
    { "P-1": "src-sg", "P-2": null, "P-3": null, "000001": "src-sg" }
  )
  assert.deepEqual(
    result.rowErrors.map((e) => [e.row, e.message]),
    [
      [7, "P-4: Group New Source Rev berbeda antar baris polis ini; satu polis satu source"],
      [8, "P-4: Group New Source Rev berbeda antar baris polis ini; satu polis satu source"],
      [
        9,
        'Group New Source Rev "LCH INSURANCE BROKERS" tidak ada di Master Data (DIRECT, LCH-ID, LCH-SG); isi kodenya, atau kosongkan supaya ikut cabang klien',
      ],
    ]
  )
})

test("Rekap Produksi yang diupload lagi menghasilkan source yang sama, dan MOM memisahkannya", () => {
  const policies = [
    recap({}),
    recap({ policyNo: "P-2", sourceCode: "LCH-SG", sourceName: "LCH Insurance Brokers Pte Ltd", premium: 3_000_000 }),
  ]
  const rows = recapPolicyRows(policies)
  const again = policiesFromRows([HEADERS, ...rows.map((r) => line(r))], CONTEXT)
  assert.deepEqual(again.errors, [])
  assert.deepEqual(
    again.drafts.map((d) => [d.policyNo, d.sourceId]),
    [
      ["P-1", "src-id"],
      ["P-2", "src-sg"],
    ]
  )
  const { current } = momReport(policies, [], { start: "2026-02-01", end: "2026-02-28" })
  assert.equal(current.indonesia[0].brokerage, 100_000)
  assert.deepEqual(current.singapore[0], { magCommission: 0, magFee: 0, others: 300_000 })
})

test("template upload: Group New Source Rev bukan kolom abu-abu lagi", () => {
  const wb = new ExcelJS.Workbook()
  fillPolicyImportTemplate(wb)
  const header = wb.getWorksheet("Per Polis")!.getRow(1)
  const cells = (header.values as string[]).slice(1)
  assert.equal(header.getCell(cells.indexOf("Group New Source Rev") + 1).font?.color, undefined)
  const help = wb.getWorksheet("Petunjuk")!
  const texts = new Map(
    Array.from({ length: help.rowCount }, (_, i) => help.getRow(i + 1)).map((r) => [
      String(r.getCell(1).value),
      String(r.getCell(2).value),
    ])
  )
  assert.match(texts.get("Group New Source Rev") ?? "", /LCH-ID atau LCH-SG/)
  assert.doesNotMatch(texts.get("Kolom abu-abu") ?? "", /Group New Source Rev/)
})
