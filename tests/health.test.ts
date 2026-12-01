import assert from "node:assert/strict"
import test from "node:test"

import { newBenefitSchedule, usesBenefitSchedule } from "../lib/benefit-schedule"
import {
  cleanHealthPremium,
  healthParticipantCount,
  healthPremiumFromRows,
  healthPremiumIssues,
  healthProductTotals,
  healthSlipRows,
  healthTotalPremium,
  loadedUnitPremium,
  type HealthPremium,
  type HealthPremiumRow,
} from "../lib/health-premium"
import { requiresSumInsured } from "../lib/slip-participants"

/** [plan, kategori, premi per orang, loading %, jumlah] per produk, dari proposal MAG Salam Pacific (11 Maret 2025). */
type Line = [string, string, number, number | null, number]

const RAWAT_INAP: Line[] = [
  ["PLAN 1 (RI 1000)", "Pria", 4_248_000, null, 11],
  ["PLAN 1 (RI 1000)", "Wanita", 5_522_400, null, 10],
  ["PLAN 1 (RI 1000)", "Anak", 3_398_400, null, 19],
  ["PLAN 1 (RI 1000)", "Pria", 4_248_000, 25, 1],
  ["PLAN 2 (RI 600)", "Pria", 2_844_000, null, 93],
  ["PLAN 2 (RI 600)", "Wanita", 3_697_200, null, 97],
  ["PLAN 2 (RI 600)", "Anak", 2_275_200, null, 109],
  ["PLAN 2 (RI 600)", "Pria", 2_844_000, 25, 3],
  ["PLAN 2 (RI 600)", "Wanita", 3_697_200, 25, 1],
  ["PLAN 2 (RI 600)", "Pria", 2_844_000, 50, 3],
  ["PLAN 2 (RI 600)", "Wanita", 3_697_200, 50, 2],
  ["PLAN 2 (RI 600)", "Pria", 2_844_000, 125, 1],
  ["PLAN 3 (RI 500)", "Pria", 2_448_000, null, 138],
  ["PLAN 3 (RI 500)", "Wanita", 3_182_400, null, 123],
  ["PLAN 3 (RI 500)", "Anak", 1_958_400, null, 140],
  ["PLAN 3 (RI 500)", "Pria", 2_448_000, 25, 2],
  ["PLAN 4 (RI 300)", "Pria", 1_644_000, null, 2],
  ["PLAN 4 (RI 300)", "Wanita", 2_137_200, null, 3],
  ["PLAN 4 (RI 300)", "Anak", 1_315_200, null, 4],
]

const RAWAT_JALAN: Line[] = [
  ["PLAN 1 (RJ 1500)", "Pria", 8_736_000, null, 11],
  ["PLAN 1 (RJ 1500)", "Wanita", 11_793_600, null, 10],
  ["PLAN 1 (RJ 1500)", "Anak", 7_425_600, null, 19],
  ["PLAN 1 (RJ 1500)", "Pria", 8_736_000, 25, 1],
  ["PLAN 2 (RJ 789)", "Pria", 4_596_000, null, 93],
  ["PLAN 2 (RJ 789)", "Wanita", 6_204_600, null, 97],
  ["PLAN 2 (RJ 789)", "Anak", 3_906_600, null, 109],
  ["PLAN 2 (RJ 789)", "Pria", 4_596_000, 25, 3],
  ["PLAN 2 (RJ 789)", "Wanita", 6_204_600, 25, 1],
  ["PLAN 2 (RJ 789)", "Pria", 4_596_000, 50, 3],
  ["PLAN 2 (RJ 789)", "Wanita", 6_204_600, 50, 2],
  ["PLAN 2 (RJ 789)", "Pria", 4_596_000, 125, 1],
  ["PLAN 3 (RJ 569)", "Pria", 3_324_000, null, 138],
  ["PLAN 3 (RJ 569)", "Wanita", 4_487_400, null, 123],
  ["PLAN 3 (RJ 569)", "Anak", 2_825_400, null, 140],
  ["PLAN 3 (RJ 569)", "Pria", 3_324_000, 25, 2],
  ["PLAN 4 (RJ 289)", "Pria", 1_692_000, null, 2],
  ["PLAN 4 (RJ 289)", "Wanita", 2_284_200, null, 3],
  ["PLAN 4 (RJ 289)", "Anak", 1_438_200, null, 4],
]

const RAWAT_GIGI: Line[] = [
  ["PLAN 1 (RG 600)", "Per Peserta", 336_000, null, 40],
  ["PLAN 1 (RG 600)", "Per Peserta", 336_000, 25, 1],
  ["PLAN 2 (RG 600)", "Per Peserta", 336_000, null, 299],
  ["PLAN 2 (RG 600)", "Per Peserta", 336_000, 25, 4],
  ["PLAN 2 (RG 600)", "Per Peserta", 336_000, 50, 5],
  ["PLAN 2 (RG 600)", "Per Peserta", 336_000, 125, 1],
  ["PLAN 3 (RG 500)", "Per Peserta", 288_000, null, 401],
  ["PLAN 3 (RG 500)", "Per Peserta", 288_000, 25, 2],
  ["PLAN 4 (RG 500)", "Per Peserta", 288_000, null, 9],
]

function mag(): HealthPremium {
  const rows: HealthPremiumRow[] = []
  for (const [product, lines] of [
    ["Rawat Inap", RAWAT_INAP],
    ["Rawat Jalan", RAWAT_JALAN],
    ["Rawat Gigi", RAWAT_GIGI],
  ] as const) {
    for (const [plan, category, unitPremium, loadingPct, count] of lines) {
      rows.push({ id: `h${rows.length + 1}`, product, plan, category, unitPremium, loadingPct, count })
    }
  }
  return { rows }
}

test("premi Health per peserta sama dengan proposal MAG Salam Pacific", () => {
  const table = mag()
  assert.deepEqual(healthProductTotals(table), [
    { product: "Rawat Inap", count: 762, premium: 2_113_039_500 },
    { product: "Rawat Jalan", count: 762, premium: 3_326_277_150 },
    { product: "Rawat Gigi", count: 762, premium: 238_080_000 },
  ])
  assert.equal(healthTotalPremium(table), 5_677_396_650)
  assert.equal(healthParticipantCount(table), 762)
  // Premi per orang setelah loading, seperti tabel proposal.
  assert.equal(loadedUnitPremium({ unitPremium: 4_248_000, loadingPct: 25 }), 5_310_000)
  assert.equal(loadedUnitPremium({ unitPremium: 3_697_200, loadingPct: 50 }), 5_545_800)
  assert.equal(loadedUnitPremium({ unitPremium: 6_204_600, loadingPct: 25 }), 7_755_750)
  assert.equal(loadedUnitPremium({ unitPremium: 336_000, loadingPct: 125 }), 756_000)
})

test("slip Health dari tabel premi: satu interest tanpa nilai, premi flat per produk", () => {
  const rows = healthSlipRows(
    {
      interestItems: [],
      rateLines: [{ id: "lama", label: "Rawat Jalan", rate: null, premium: 1, flatPremium: true, deductibles: ["Tanpa deductible"] }],
    },
    mag()
  )
  assert.deepEqual(rows.interestItems, [
    { id: "health-group", description: "762 participants, as per premium calculation attached", amount: 0 },
  ])
  assert.deepEqual(
    rows.rateLines.map((l) => [l.id, l.label, l.premium, l.flatPremium, l.deductibles]),
    [
      ["health-group-1", "Rawat Inap", 2_113_039_500, true, undefined],
      ["lama", "Rawat Jalan", 3_326_277_150, true, ["Tanpa deductible"]],
      ["health-group-3", "Rawat Gigi", 238_080_000, true, undefined],
    ]
  )
  // Health tanpa sum insured; tabel manfaat dengan kolom Plan 1 sampai 4.
  assert.equal(requiresSumInsured({ cob: "Health", typeOfCover: "Health Insurance" }), false)
  assert.equal(usesBenefitSchedule({ cob: "Health", typeOfCover: "Health Insurance" }), true)
  assert.deepEqual(newBenefitSchedule({ cob: "Health" }).columns, ["Plan 1", "Plan 2", "Plan 3", "Plan 4"])
})

test("perhitungan premi dari Excel: judul kolom, angka berpemisah, baris total dilewati", () => {
  const rows: unknown[][] = [
    ["PERHITUNGAN PREMI PER TAHUN"],
    ["PRODUK", "PLAN", "KATEGORI", "PREMI PER ORANG", "LOADING (%)", "JUMLAH PESERTA", "PREMI"],
    ["Rawat Inap", "PLAN 1 (RI 1000)", "Pria", 4_248_000, null, 11, 46_728_000],
    ["Rawat Inap", "PLAN 1 (RI 1000)", "Pria", "4.248.000", "25%", "1", { formula: "x", result: 5_310_000 }],
    ["Rawat Gigi", "PLAN 1 (RG 600)", "Per Peserta", "336,000", "", 40, null],
    [null, null, "TOTAL", null, null, 52, 64_478_000],
  ]
  const { table, errors } = healthPremiumFromRows(rows, (i) => `x${i + 1}`)
  assert.deepEqual(errors, [])
  assert.deepEqual(
    table?.rows.map((r) => [r.product, r.plan, r.category, r.unitPremium, r.loadingPct, r.count]),
    [
      ["Rawat Inap", "PLAN 1 (RI 1000)", "Pria", 4_248_000, null, 11],
      ["Rawat Inap", "PLAN 1 (RI 1000)", "Pria", 4_248_000, 25, 1],
      ["Rawat Gigi", "PLAN 1 (RG 600)", "Per Peserta", 336_000, null, 40],
    ]
  )
  assert.equal(healthTotalPremium(table!), 46_728_000 + 5_310_000 + 13_440_000)

  const bad = healthPremiumFromRows(
    [["PRODUK", "PREMI PER ORANG", "JUMLAH"], ["Rawat Inap", 0, 5], ["", 100, 1]],
    (i) => `y${i}`
  )
  assert.deepEqual(bad.errors, ["Baris 2: PREMI PER ORANG harus angka lebih dari 0.", "Baris 3: PRODUK kosong."])
  assert.equal(bad.table, null)
})

test("release dan simpan: baris premi wajib lengkap, tabel kosong disimpan null", () => {
  assert.deepEqual(
    healthPremiumIssues({
      rows: [
        { id: "a", product: "Rawat Inap", plan: "", category: "Pria", unitPremium: 4_248_000, loadingPct: null, count: 11 },
        { id: "b", product: "", plan: "", category: "", unitPremium: null, loadingPct: null, count: 3 },
      ],
    }),
    ["Perhitungan premi baris 2: isi produk, premi per orang."]
  )
  assert.equal(cleanHealthPremium({ rows: [{ id: "x", product: " ", plan: "", category: "" }] }), null)
  assert.deepEqual(
    cleanHealthPremium({ rows: [{ id: "a", product: "Rawat Gigi", plan: "P1", category: "Per Peserta", unitPremium: 336000, loadingPct: -5, count: 2.4 }] }),
    { rows: [{ id: "a", product: "Rawat Gigi", plan: "P1", category: "Per Peserta", unitPremium: 336_000, loadingPct: null, count: 2 }] }
  )
})

test("daftar peserta Health: nama dan plan wajib, hubungan dibaca, jumlah per plan", async () => {
  const { participantIssues, participantMode, participantsFromRows, participantsPerPlan, healthParticipantsText } =
    await import("../lib/slip-participants")
  const health = { cob: "Health", typeOfCover: "Health Insurance" }
  assert.equal(participantMode(health), "health")
  const rows: unknown[][] = [
    ["Nama*", "No. Identitas", "Tanggal Lahir", "Jenis Kelamin", "Hubungan", "Plan*"],
    ["BUDI SANTOSO", "3578010101800001", "01/01/1980", "L", "Karyawan", "PLAN 2"],
    ["SITI AMINAH", "3578014101820002", "01/01/1982", "P", "Istri", "PLAN 2"],
    ["ANDI SANTOSO", "", "15/08/2012", "L", "Anak", "PLAN 2"],
    ["RINA WATI", "", "02/02/1990", "P", "Karyawan", "plan 3"],
    ["TANPA PLAN", "", "", "", "Karyawan", ""],
  ]
  const result = participantsFromRows(rows, (i) => `p${i + 1}`, "health")
  assert.deepEqual(result.errors, ["Baris 6: Plan kosong."])
  assert.equal(result.failed, 1)
  assert.deepEqual(
    result.participants.map((p) => [p.name, p.gender, p.relationship, p.level, p.sumInsured]),
    [
      ["BUDI SANTOSO", "Pria", "Karyawan", "PLAN 2", 0],
      ["SITI AMINAH", "Wanita", "Istri", "PLAN 2", 0],
      ["ANDI SANTOSO", "Pria", "Anak", "PLAN 2", 0],
      ["RINA WATI", "Wanita", "Karyawan", "plan 3", 0],
    ]
  )
  assert.deepEqual(participantsPerPlan(result.participants), [
    { plan: "PLAN 2", count: 3 },
    { plan: "plan 3", count: 1 },
  ])
  assert.equal(healthParticipantsText(result.participants), "4 participants, as per list attached")
  assert.deepEqual(
    participantIssues({ ...health, participants: [{ ...result.participants[0], level: " " }] }),
    ["Isi nama dan plan peserta nomor 1."]
  )
  assert.deepEqual(participantIssues({ ...health, participants: result.participants }), [])
})
