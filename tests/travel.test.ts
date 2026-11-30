import assert from "node:assert/strict"
import test from "node:test"

import {
  benefitScheduleFromRows,
  cleanBenefitSchedule,
  isBenefitHeading,
  usesBenefitSchedule,
} from "../lib/benefit-schedule"
import {
  participantIssues,
  participantMode,
  participantsFromRows,
  travelInsuredText,
} from "../lib/slip-participants"

const travel = { cob: "Miscellaneous", typeOfCover: "Travel Insurance" }

test("slip Travel Insurance memakai daftar tertanggung dan tabel manfaat", () => {
  assert.equal(participantMode(travel), "travel")
  assert.equal(participantMode({ cob: "General Accident", typeOfCover: "Polis Standar Asuransi Kecelakaan Diri Indonesia" }), "pa")
  assert.equal(participantMode({ cob: "Miscellaneous", typeOfCover: "Money Insurance (CIS)" }), null)
  assert.equal(usesBenefitSchedule(travel), true)
  assert.equal(usesBenefitSchedule({ cob: "Property", typeOfCover: "Property All Risk" }), false)
})

test("impor tertanggung Travel: cukup kolom Nama, tanpa Sum Insured", () => {
  // Daftar calon pemegang polis Zurich Travel Insurance, Soegianto & Family (renewal 2025).
  const rows: unknown[][] = [
    ["DAFTAR CALON PEMEGANG POLIS"],
    ["No", "Nama", "No. Identitas / Paspor", "Tanggal Lahir", "Usia"],
    [1, "SOEGIANTO", "C7463053", "01/10/1976", 48],
    [2, "YULI RAHARJA", "E2923033", "07/07/1980", 44],
    [3, "EVANGELINE HUANG", "C8193570", "24/01/2009", 16],
    [4, "DAVID EVAN HUANG", "C7996272", "28/12/2012", 12],
    [5, "SOFIA ELIANNA HUANG", "E0496130", "08/05/2018", 7],
  ]
  const result = participantsFromRows(rows, (i) => `t${i + 1}`, "travel")
  assert.deepEqual(result.errors, [])
  assert.equal(result.participants.length, 5)
  assert.deepEqual(
    result.participants.map((p) => [p.name, p.idNumber, p.birthDate, p.sumInsured]),
    [
      ["SOEGIANTO", "C7463053", "1976-10-01", 0],
      ["YULI RAHARJA", "E2923033", "1980-07-07", 0],
      ["EVANGELINE HUANG", "C8193570", "2009-01-24", 0],
      ["DAVID EVAN HUANG", "C7996272", "2012-12-28", 0],
      ["SOFIA ELIANNA HUANG", "E0496130", "2018-05-08", 0],
    ]
  )
  // Mode PA tetap mewajibkan kolom Sum Insured.
  assert.equal(participantsFromRows(rows, (i) => `p${i}`).participants.length, 0)

  // Release: tertanggung Travel cukup bernama; PA tetap butuh sum insured.
  const list = result.participants
  assert.deepEqual(participantIssues({ ...travel, participants: list }), [])
  assert.deepEqual(participantIssues({ ...travel, participants: [{ ...list[0], name: " " }] }), [
    "Isi nama tertanggung nomor 1.",
  ])
  assert.deepEqual(participantIssues({ cob: "General Accident", participants: list.slice(0, 1) }), [
    "Isi nama dan sum insured peserta nomor 1.",
  ])

  assert.equal(travelInsuredText(list), "5 persons, as per list attached")
  assert.equal(
    travelInsuredText(list.slice(0, 1)),
    "Name : SOEGIANTO\nID / Passport No. : C7463053\nDate of Birth : 01/10/1976"
  )
})

test("tabel manfaat dari Excel: judul BENEFIT, kolom International dan Domestic, angka berpemisah", () => {
  // Tabel manfaat Zurich Travel Insurance, plan Premiere.
  const rows: unknown[][] = [
    ["TABEL MANFAAT (dalam Rupiah)"],
    [],
    ["NO", "BENEFIT", "INTERNATIONAL", "DOMESTIC"],
    ["A.", "Trip Cancellation & Alteration / Pembatalan & Perubahan Perjalanan", 65_000_000, 5_000_000],
    ["B.", "Medical and Other Emergency Expenses / Biaya Medis dan Darurat Lainnya", null, null],
    ["1.", "Medical Expenses / Biaya Medis\nAged 65 and below", 2_500_000_000, "150,000,000 (due to accident) || 10,000,000 (due to illness)"],
    ["2.", "Emergency Medical Evacuation and Repatriation", "Actual Cost", 150_000_000],
    ["", "Sublimit: Personal Belongings in Unattended Vehicle", 5_000_000, ""],
    [null, null, null, null],
  ]
  const { schedule, errors } = benefitScheduleFromRows(rows, (i) => `b${i + 1}`)
  assert.deepEqual(errors, [])
  assert.deepEqual(schedule?.columns, ["INTERNATIONAL", "DOMESTIC"])
  assert.deepEqual(
    schedule?.rows.map((r) => [r.no, r.values]),
    [
      ["A.", ["65,000,000", "5,000,000"]],
      ["B.", ["", ""]],
      ["1.", ["2,500,000,000", "150,000,000 (due to accident) || 10,000,000 (due to illness)"]],
      ["2.", ["Actual Cost", "150,000,000"]],
      ["", ["5,000,000", ""]],
    ]
  )
  assert.equal(schedule?.rows[2].benefit, "Medical Expenses / Biaya Medis\nAged 65 and below")
  assert.deepEqual(
    schedule?.rows.map((r) => isBenefitHeading(r)),
    [true, true, false, false, false]
  )

  assert.deepEqual(benefitScheduleFromRows([["NO", "NAMA"]], () => "x").errors, [
    "Kolom BENEFIT atau MANFAAT tidak ditemukan. Pakai template tabel manfaat.",
  ])
})

test("tabel manfaat tersimpan dibersihkan: baris kosong dibuang, limit mengikuti kolom", () => {
  const clean = cleanBenefitSchedule({
    columns: ["International", "Domestic"],
    rows: [
      { id: "a", no: "A.", benefit: "Trip Cancellation", values: ["65,000,000"] },
      { id: "b", no: "", benefit: " ", values: ["", ""] },
      { id: "c", no: "1.", benefit: "Medical Expenses", values: ["2,500,000,000", "150,000,000", "lebih"] },
    ],
  })
  assert.deepEqual(clean, {
    columns: ["International", "Domestic"],
    rows: [
      { id: "a", no: "A.", benefit: "Trip Cancellation", values: ["65,000,000", ""] },
      { id: "c", no: "1.", benefit: "Medical Expenses", values: ["2,500,000,000", "150,000,000"] },
    ],
  })
  assert.equal(cleanBenefitSchedule({ columns: ["International"], rows: [] }), null)
  assert.equal(cleanBenefitSchedule(null), null)
})

test("slip Travel boleh release tanpa sum insured; COB lain tetap wajib", async () => {
  const { emptySlip, releaseIssues, switchCob } = await import("../components/underwriting/slip-model")
  const base = switchCob(emptySlip(), "Miscellaneous")
  const slip = {
    ...base,
    typeOfCover: "Travel Insurance",
    interestItems: [{ id: "i1", description: "ZURICH TRAVEL INSURANCE - PREMIERE PLAN, FAMILY", amount: 0 }],
    rateLines: [
      { id: "r1", label: "Travel Insurance", rate: null, premium: 9_204_000, flatPremium: true, vehicleId: "i1" },
    ],
  }
  assert.ok(!releaseIssues(slip).includes("Isi sum insured."))
  assert.ok(releaseIssues({ ...slip, typeOfCover: "Money Insurance (CIS)" }).includes("Isi sum insured."))
})
