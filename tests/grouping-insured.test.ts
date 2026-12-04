import assert from "node:assert/strict"
import test from "node:test"

import {
  EMPTY_FORM_OPTIONS,
  groupingInsuredCode,
  groupingInsuredItems,
  type CobOption,
} from "../lib/form-options"
import { policiesFromRows, POLICY_TEMPLATE_EXTRA, type PolicyImportContext } from "../lib/policy-import"
import { RECAP_POLICY_HEADERS } from "../lib/production-recap"

/** Grouping Insured dari Master Data dan Database Klien (Team LCH, 4 Desember 2026). */

test("kode grup baru mengikuti aturan migrasi daftar awal, berakhiran bila sudah dipakai", () => {
  assert.equal(groupingInsuredCode("D BEST GROUP", new Set()), "D_BEST_GROUP")
  // Nama berbeda dengan kode sama di file Harry: keduanya tetap masuk daftar.
  assert.equal(groupingInsuredCode("D'BEST GROUP", new Set(["D_BEST_GROUP"])), "D_BEST_GROUP_2")
  assert.equal(
    groupingInsuredCode("D'BEST GROUP", new Set(["D_BEST_GROUP", "D_BEST_GROUP_2"])),
    "D_BEST_GROUP_3"
  )
  assert.equal(groupingInsuredCode("BALI PERMAI CRAFINDO.,", new Set()), "BALI_PERMAI_CRAFINDO")
  assert.equal(groupingInsuredCode("KUNAL  VASANDANI", new Set()), "KUNAL_VASANDANI")
  assert.equal(groupingInsuredCode("--", new Set()), "GRUP")
  assert.equal(groupingInsuredCode("x".repeat(80), new Set()).length, 56)
})

test("pilihan grup: nama Master Data tanpa kembar, grup tersimpan yang tidak ada di daftar tetap tampil", () => {
  const options = {
    ...EMPTY_FORM_OPTIONS,
    lookups: {
      ...EMPTY_FORM_OPTIONS.lookups,
      grouping_insured: ["D BEST GROUP", "SPIL Warehouse", "D BEST GROUP"],
    },
  }
  assert.deepEqual(
    groupingInsuredItems(options, null).map((i) => i.value),
    ["D BEST GROUP", "SPIL Warehouse"]
  )
  // Grup yang sudah dinonaktifkan di Master Data tidak hilang saat polis lama dibuka.
  assert.deepEqual(
    groupingInsuredItems(options, "GRUP LAMA").map((i) => i.value),
    ["GRUP LAMA", "D BEST GROUP", "SPIL Warehouse"]
  )
})

const MAG = "PT Asuransi Multi Artha Guna Tbk"
const HEADERS = [...RECAP_POLICY_HEADERS, ...POLICY_TEMPLATE_EXTRA] as string[]
const row = (values: Record<string, unknown>) => HEADERS.map((h) => values[h] ?? null)

const context: PolicyImportContext = {
  cobs: [
    {
      id: "cob-01",
      code: "01",
      label: "Property",
      covers: [{ id: "cv-0101", code: "0101", name: "Property All Risk" }],
      deductibles: [],
    },
  ] as unknown as CobOption[],
  insurers: [MAG],
  currencies: ["IDR"],
  clients: [
    {
      id: "4f1c1c1e-1b8a-4f8f-9e7a-2f4f6d6b2a10",
      name: "PT Bali Permai Crafindo",
      groupingInsured: "BALI PERMAI GROUP",
    },
  ],
  policies: [],
}

// Diskon, komisi, dan EF ditulis 0 supaya baris tetap sah setelah kolom itu wajib diisi.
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
  Premium_Gross_OC: 100_000_000,
  Premium_Discount_OC: 0,
  Commission_OC: -15_000_000,
  EF_OC: 0,
}

test("upload: Grouping Insured kosong di NEW memakai grup klien; isian file dan perubahan polis tidak", () => {
  const rows = [
    HEADERS,
    row(base),
    row({ ...base, policyno: "PAR/2026/0002", "Grouping Insured": "D BEST GROUP" }),
    row({ ...base, policyno: "PAR/2026/0003", insured: "PT Tanpa Klien" }),
    row({
      ...base,
      tipe: "ENDORSE",
      CERTIFICATENO: "PAR/2026/0001-END1",
      "Tanggal Berlaku": "03/01/2026",
      Premium_Gross_OC: -10_000_000,
      Commission_OC: 1_500_000,
    }),
  ]
  const result = policiesFromRows(rows, context)
  assert.deepEqual(result.errors, [])
  const byNo = new Map(result.drafts.map((d) => [d.policyNo, d]))
  assert.equal(byNo.get("PAR/2026/0001")?.groupingInsured, "BALI PERMAI GROUP")
  // Grup yang ditulis di file tidak diganti grup klien.
  assert.equal(byNo.get("PAR/2026/0002")?.groupingInsured, "D BEST GROUP")
  // Tertanggung yang bukan klien: tetap kosong, report memakai nama tertanggung.
  assert.equal(byNo.get("PAR/2026/0003")?.clientId, null)
  assert.equal(byNo.get("PAR/2026/0003")?.groupingInsured, "")
  // Endorsement tetap kosong supaya report memakai grup polis induknya.
  assert.equal(byNo.get("PAR/2026/0001-END1")?.groupingInsured, "")
})
