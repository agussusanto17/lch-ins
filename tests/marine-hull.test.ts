import assert from "node:assert/strict"
import test from "node:test"

import {
  emptyVessel,
  hullSectionPremium,
  hullTotals,
  premiumChangePct,
  vesselPremium,
  vesselSummaryText,
  type Vessel,
} from "../lib/marine-hull"

/** Jadwal PT PATRIA MARITIME_BULK CARRIER - FINALISED (Harry, 26 November 2026). */
function patria(): Vessel[] {
  const rows: [string, string, number, number, number][] = [
    ["PATRIA NAWASENA 1", "2008", 158_339_797_559.2, 39_584_949_389.8, 197_924_746_949],
    ["PATRIA NAWASENA 2", "2011", 222_303_452_560, 55_575_863_140, 277_879_315_700],
    ["PATRIA NAWASENA 3", "2010", 233_047_841_181.6, 58_261_960_295.4, 291_309_801_477],
    ["PATRIA NAWASENA 4", "2010", 205_063_760_072, 51_265_940_018, 256_329_700_090],
  ]
  return rows.map(([name, built, hm, iv, war], i) => ({
    ...emptyVessel(`v${i + 1}`),
    name,
    type: "BULK CARRIER",
    built,
    hmValue: hm,
    hmRate: 0.585,
    ivValue: iv,
    ivRate: 0.1,
    warValue: war,
    warRate: 0.01,
  }))
}

test("premi per kapal per section sama dengan sheet Patria", () => {
  const [first] = patria()
  assert.equal(hullSectionPremium(first, "hm"), 926_287_815.72)
  assert.equal(hullSectionPremium(first, "iv"), 39_584_949.39)
  assert.equal(hullSectionPremium(first, "war"), 19_792_474.69)
  assert.equal(vesselPremium(first), 985_665_239.8)
})

test("total jadwal Patria: nilai dan premi per section", () => {
  const t = hullTotals(patria())
  assert.equal(t.hmValue, 818_754_851_372.8)
  assert.equal(t.hmPremium, 4_789_715_880.53)
  assert.equal(t.ivValue, 204_688_712_843.2)
  assert.equal(t.ivPremium, 204_688_712.85)
  assert.equal(t.warValue, 1_023_443_564_216)
  assert.equal(t.warPremium, 102_344_356.42)
  assert.equal(t.premium, 5_096_748_949.8)
})

test("format MHL: IV + AOI satu rate, nilai tahun lalu untuk perbandingan", () => {
  // PRATIWI SATU, jadwal Salam Pacific 2022.
  const vessel: Vessel = {
    ...emptyVessel("v1"),
    name: "PRATIWI SATU",
    type: "CONTAINER VESSEL",
    hmValue: 1_600_000,
    hmRate: 0.676,
    ivValue: 400_000,
    aoiValue: null,
    ivRate: 0.084,
    warValue: 2_000_000,
    warRate: 0.005,
    previous: {
      hmValue: 1_600_000,
      hmRate: 0.67,
      ivValue: 400_000,
      aoiValue: null,
      ivRate: 0.084,
      warValue: 2_000_000,
      warRate: 0.005,
      amd: 25_000,
    },
  }
  assert.equal(hullSectionPremium(vessel, "hm"), 10_816)
  assert.equal(hullSectionPremium(vessel, "iv"), 336)
  assert.equal(hullSectionPremium(vessel, "war"), 100)
  assert.equal(hullSectionPremium({ ...vessel, aoiValue: 100_000 }, "iv"), 420)
  const current = hullTotals([vessel])
  const previous = hullTotals([vessel], true)
  assert.equal(previous.hmPremium, 10_720)
  assert.equal(current.premium, 11_252)
  assert.ok(Math.abs(premiumChangePct(current.hmPremium, previous.hmPremium)! - 0.008955) < 1e-6)
  assert.equal(premiumChangePct(100, 0), null)
})

test("teks VESSEL: satu kapal langsung, lebih dari satu '& N OTHERS'", () => {
  const vessels = patria()
  assert.equal(
    vesselSummaryText(vessels),
    "BULK CARRIER “PATRIA NAWASENA 1” & 3 OTHERS (AS PER SCHEDULE ATTACHED)"
  )
  assert.equal(vesselSummaryText(vessels.slice(0, 1)), "BULK CARRIER “PATRIA NAWASENA 1”")
  assert.equal(
    vesselSummaryText(vessels.slice(0, 2)),
    "BULK CARRIER “PATRIA NAWASENA 1” & 1 OTHER (AS PER SCHEDULE ATTACHED)"
  )
  assert.equal(vesselSummaryText([emptyVessel("x")]), "")
})

test("upload format Patria: kolom dari judul, angka bertanda mata uang, baris total dilewati", async () => {
  const { vesselsFromRows } = await import("../lib/marine-hull-import")
  const rows: unknown[][] = [
    ["PT PATRIA MARITIME"],
    [],
    ["NO", "VESSEL", "TYPE", "BUILT", "GRT", "CLASS", "FLAG", "H&M INSURED VALUE (IDR)", "H&M RATE", "H&M PREMIUM (IDR)", "IV INSURED VALUE (IDR)", "IV RATE", "IV PREMIUM (IDR)", "WAR INSURED VALUE (IDR)", "WAR RATE", "WAR PREMIUM (IDR)"],
    [1, "PATRIA NAWASENA 1", "BULK CARRIER", 2008, 31236, "BKI", "INDONESIA", "IDR 158,339,797,559.20", "0.5850%", "IDR 926,287,815.72", 39_584_949_389.8, "0.100%", null, 197_924_746_949, 0.01, null],
    [2, "PATRIA NAWASENA 2", "BULK CARRIER", 2011, 31763, "NK", "INDONESIA", 222_303_452_560, 0.585, null, 55_575_863_140, 0.1, null, 277_879_315_700, 0.01, null],
    [null, null, null, null, null, null, null, "IDR 380,643,250,119.20", null, null, null, null, null, null, null, null],
  ]
  const { format, vessels, errors } = vesselsFromRows(rows, (i) => `v${i + 1}`)
  assert.deepEqual(errors, [])
  assert.equal(format, "patria")
  assert.deepEqual(
    vessels.map((v) => [v.id, v.name, v.built, v.classSociety, v.hmValue, v.hmRate, v.ivRate, v.warRate]),
    [
      ["v1", "PATRIA NAWASENA 1", "2008", "BKI", 158_339_797_559.2, 0.585, 0.1, 0.01],
      ["v2", "PATRIA NAWASENA 2", "2011", "NK", 222_303_452_560, 0.585, 0.1, 0.01],
    ]
  )
  assert.equal(hullSectionPremium(vessels[0], "hm"), 926_287_815.72)
})

test("upload format MHL: judul dua baris dengan tahun, tahun lalu terpisah", async () => {
  const { vesselsFromRows } = await import("../lib/marine-hull-import")
  const rows: unknown[][] = [
    ["NO", "VESSEL", "TYPE", "IMO NUMBER", "BUILT", "GRT", "CLASS", "FLAG", "H&M INSURED VALUE", "H&M", "H&M", "H&M INSURED VALUE", "H&M", "H&M", "DEDUCTIBLE", "AMD", "AMD", "GENERAL", "IV INSURED VALUE", "AOI INSURED VALUE", "IV/AOI", "IV/AOI", "WR INSURED VALUE", "WR", "WR", "OWNER"],
    ["@", null, null, null, null, null, null, null, "2021", "RATE 2021", "PREMIUM 2021", "2022", "RATE 2022", "PREMIUM 2022", "CLAUSE 12", "2021", "2022", "AVERAGE", "2022", "2022", "RATE 2022", "PREMIUM 2022", "2022", "RATE 2022", "PREMIUM 2022", null],
    [1, "PRATIWI SATU", "CONTAINER VESSEL", "9399650", 2005, "2,983", "BKI", "INDONESIA", "USD 1,600,000.00", "0.670%", "USD 10,720.00", "USD 1,600,000.00", "0.676%", "USD 10,816.00", "USD 50,000.00", "USD 25,000.00", "USD 25,000.00", "USD 300,000.00", "USD 400,000.00", null, "0.084%", "USD 336.00", "USD 2,000,000.00", "0.005%", "USD 100.00", "PT SALAM PACIFIC INDONESIA LINES"],
  ]
  const { format, vessels, errors, years } = vesselsFromRows(rows, (i) => `v${i + 1}`)
  assert.deepEqual(errors, [])
  assert.equal(format, "mhl")
  assert.deepEqual(years, { previous: 2021, current: 2022 })
  const [v] = vessels
  assert.equal(v.imo, "9399650")
  assert.equal(v.hmValue, 1_600_000)
  assert.equal(v.hmRate, 0.676)
  assert.equal(v.previous?.hmRate, 0.67)
  assert.equal(v.previous?.amd, 25_000)
  assert.equal(v.deductible, 50_000)
  assert.equal(v.generalAverage, 300_000)
  assert.equal(v.ivRate, 0.084)
  assert.equal(v.owner, "PT SALAM PACIFIC INDONESIA LINES")
  assert.equal(hullSectionPremium(v, "hm"), 10_816)
  assert.equal(hullSectionPremium(v.previous!, "hm"), 10_720)
})

test("upload: tanpa kolom VESSEL, nilai tanpa rate, dan nomor tanpa nama kapal ditandai", async () => {
  const { vesselsFromRows } = await import("../lib/marine-hull-import")
  assert.match(vesselsFromRows([["NO", "NAMA"]], String).errors[0], /VESSEL tidak ditemukan/)
  const { errors, vessels } = vesselsFromRows(
    [
      ["NO", "VESSEL", "H&M INSURED VALUE", "H&M RATE"],
      [1, "KAPAL A", 1_000_000, null],
      [2, null, 2_000_000, 0.5],
      [3, "KAPAL C", null, null],
    ],
    String
  )
  assert.deepEqual(errors, [
    "Baris 2: KAPAL A: rate H&M belum diisi.",
    "Baris 3: VESSEL kosong.",
    "Baris 4: KAPAL C: nilai H&M, IV, atau War belum diisi.",
  ])
  assert.equal(vessels.length, 2)
})

test("slip jadwal kapal: satu objek senilai TSI, premi flat per section", async () => {
  const { recalcSlip, totalPremium, totalSumInsured } = await import("../lib/calc")
  const { emptySlip } = await import("../components/underwriting/slip-model")
  const slip = recalcSlip({
    ...emptySlip(),
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels: patria() },
  })
  assert.equal(slip.interestItems.length, 1)
  assert.equal(
    slip.interestItems[0].description,
    "BULK CARRIER “PATRIA NAWASENA 1” & 3 OTHERS (AS PER SCHEDULE ATTACHED)"
  )
  const itemId = slip.interestItems[0].id
  assert.deepEqual(
    slip.rateLines.map((l) => [l.label, l.rate, l.flatPremium, l.premium, l.vehicleId]),
    [
      ["Hull & Machinery", null, true, 4_789_715_880.53, itemId],
      ["Increased Value", null, true, 204_688_712.85, itemId],
      ["War Risks", null, true, 102_344_356.42, itemId],
    ]
  )
  assert.equal(totalPremium(slip), 5_096_748_949.8)
  // TSI per kapal = H&M + IV atau nilai War bila lebih besar; di Patria War = H&M + IV.
  assert.equal(totalSumInsured(slip), 1_023_443_564_216)
})

test("slip jadwal kapal: format MHL mengurutkan cover H&M, War, IV; id dan deductible baris tetap", async () => {
  const { recalcSlip } = await import("../lib/calc")
  const { emptySlip } = await import("../components/underwriting/slip-model")
  const first = recalcSlip({
    ...emptySlip(),
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels: patria() },
  })
  const withDeductible = {
    ...first,
    rateLines: first.rateLines.map((l) =>
      l.label === "War Risks" ? { ...l, deductibles: ["USD 50,000 each accident"] } : l
    ),
  }
  const mhl = recalcSlip({ ...withDeductible, hullSchedule: { format: "mhl", vessels: patria() } })
  assert.deepEqual(
    mhl.rateLines.map((l) => l.label),
    ["Hull & Machinery", "War Risks", "Increased Value"]
  )
  assert.equal(mhl.interestItems[0].id, first.interestItems[0].id)
  const war = mhl.rateLines.find((l) => l.label === "War Risks")!
  assert.deepEqual(war.deductibles, ["USD 50,000 each accident"])
  assert.equal(war.id, first.rateLines.find((l) => l.label === "War Risks")!.id)
  // Kapal tanpa nama: interest memakai teks lampiran.
  const unnamed = recalcSlip({ ...first, hullSchedule: { format: "patria", vessels: [emptyVessel("x")] } })
  assert.equal(unnamed.interestItems[0].description, "VESSELS AS PER SCHEDULE ATTACHED")
  assert.equal(unnamed.interestItems[0].amount, 0)
})

test("jadwal kapal tersimpan dibersihkan, release memeriksa nama, nilai, dan rate", async () => {
  const { cleanHullSchedule, hullScheduleIssues } = await import("../lib/marine-hull")
  assert.equal(cleanHullSchedule(null), null)
  assert.equal(cleanHullSchedule([]), null)
  const clean = cleanHullSchedule({
    format: "lain",
    vessels: [{ id: "a", name: "  KAPAL A ", hmValue: 1000, hmRate: "0.5", ivValue: -1, previous: { hmValue: 900 } }],
  })!
  assert.equal(clean.format, "patria")
  assert.equal(clean.vessels[0].name, "KAPAL A")
  assert.equal(clean.vessels[0].hmRate, null)
  assert.equal(clean.vessels[0].ivValue, null)
  assert.equal(clean.vessels[0].previous?.hmValue, 900)
  assert.deepEqual(hullScheduleIssues(clean), ["KAPAL A: rate H&M belum diisi."])
  assert.deepEqual(hullScheduleIssues({ format: "patria", vessels: [] }), ["Jadwal kapal: isi minimal satu kapal."])
  assert.deepEqual(hullScheduleIssues({ format: "patria", vessels: [emptyVessel("x")] }), [
    "Jadwal kapal baris 1: nama kapal kosong.",
    "Kapal baris 1: nilai dan rate H&M, IV, atau War belum diisi.",
  ])
  assert.deepEqual(hullScheduleIssues({ format: "patria", vessels: patria() }), [])
})

test("teks VESSEL format MHL dan section yang dicetak hanya yang dipakai", async () => {
  const { activeHullSections } = await import("../lib/marine-hull")
  const { recalcSlip } = await import("../lib/calc")
  const { emptySlip } = await import("../components/underwriting/slip-model")
  const vessels = patria()
  assert.equal(
    vesselSummaryText(vessels, "mhl"),
    "BULK CARRIER “PATRIA NAWASENA 1” AND 3 OTHERS, DETAILS AS PER SCHEDULE ATTACHED."
  )
  assert.equal(vesselSummaryText(vessels.slice(0, 1), "mhl"), "BULK CARRIER “PATRIA NAWASENA 1”")
  assert.deepEqual(
    activeHullSections({ format: "mhl", vessels }).map((s) => s.code),
    ["1", "2", "3"]
  )
  // Polis War saja (Hull War Risks): hanya section War yang dicetak dan dihitung.
  const warOnly = vessels.map((v) => ({ ...v, hmValue: null, hmRate: null, ivValue: null, ivRate: null }))
  assert.deepEqual(
    activeHullSections({ format: "patria", vessels: warOnly }).map((s) => s.key),
    ["war"]
  )
  const slip = recalcSlip({
    ...emptySlip(),
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels: warOnly },
  })
  assert.deepEqual(
    slip.rateLines.map((l) => [l.label, l.premium]),
    [["War Risks", 102_344_356.42]]
  )
  // TSI polis War saja = nilai War.
  assert.equal(slip.interestItems[0].amount, 1_023_443_564_216)
  // Jadwal tanpa angka: ketiga section tetap tampil.
  assert.equal(activeHullSections({ format: "patria", vessels: [emptyVessel("x")] }).length, 3)
})

test("saklar jadwal kapal dimatikan lalu dinyalakan: interest jadwal tidak menjadi kapal", async () => {
  const { recalcSlip } = await import("../lib/calc")
  const { emptySlip, hullScheduleFromItems } = await import("../components/underwriting/slip-model")
  const withSchedule = recalcSlip({
    ...emptySlip(),
    cob: "Marine Hull",
    hullSchedule: { format: "patria", vessels: [emptyVessel("x")] },
  })
  // Interest bawaan jadwal tanpa kapal bernama: "VESSELS AS PER SCHEDULE ATTACHED".
  const off = recalcSlip({ ...withSchedule, hullSchedule: null })
  assert.deepEqual(hullScheduleFromItems(off).vessels, [])
  const named = recalcSlip({ ...withSchedule, hullSchedule: { format: "patria", vessels: patria() } })
  assert.deepEqual(hullScheduleFromItems(recalcSlip({ ...named, hullSchedule: null })).vessels, [])
})

test("kapal palsu dari teks interest jadwal dibuang saat jadwal dibaca", async () => {
  const { cleanHullSchedule } = await import("../lib/marine-hull")
  const clean = cleanHullSchedule({
    format: "patria",
    vessels: [
      { id: "a", name: "VESSELS AS PER SCHEDULE ATTACHED" },
      { id: "b", name: "““VESSELS AS PER SCHEDULE ATTACHED””" },
      { id: "c", name: "PATRIA NAWASENA 1", hmValue: 158_339_797_559.2, hmRate: 0.585 },
    ],
  })!
  assert.deepEqual(
    clean.vessels.map((v) => v.name),
    ["PATRIA NAWASENA 1"]
  )
})

test("baris Vessel(s) yang mengulang teks kapal tidak dicetak dua kali", async () => {
  const { vesselNoteText } = await import("../lib/marine-hull")
  const schedule = { format: "patria" as const, vessels: patria() }
  // Slip Harry 30 November 2026: teks kapal CI diketik ulang di Detail Tambahan "Vessel".
  assert.equal(
    vesselNoteText("BULK CARRIER “PATRIA NAWASENA 1” & 3 OTHERS\n(AS PER SCHEDULE ATTACHED)", schedule),
    ""
  )
  // Sebelum kapal lain diisi: jadwal satu kapal, catatan menyebut 3 kapal lain.
  const one = { format: "patria" as const, vessels: patria().slice(0, 1) }
  assert.equal(
    vesselNoteText('BULK CARRIER "PATRIA NAWASENA 1" & 3 OTHERS (AS PER SCHEDULE ATTACHED)', one),
    ""
  )
  // Kalimat tambahan tetap dicetak, teks kapal di atasnya dibuang.
  assert.equal(
    vesselNoteText(
      "BULK CARRIER “PATRIA NAWASENA 1” & 3 OTHERS\n(AS PER SCHEDULE ATTACHED)\n\nINCLUDING, IF REQUIRED, NEW AND/OR ACQUIRED VESSELS HELD COVERED WITH OR WITHOUT NOTICE.",
      schedule
    ),
    "INCLUDING, IF REQUIRED, NEW AND/OR ACQUIRED VESSELS HELD COVERED WITH OR WITHOUT NOTICE."
  )
  assert.equal(vesselNoteText("INCLUDING NEW AND/OR ACQUIRED VESSELS.", schedule), "INCLUDING NEW AND/OR ACQUIRED VESSELS.")
  assert.equal(vesselNoteText("  ", schedule), "")
})

test("klausula jadwal kapal per section: urutan dan judul seperti CI Patria", async () => {
  const { hullClauseBlocks, hullClauseOptions, hullClauseGroupsForForm, hullClauseOrder } =
    await import("../lib/marine-hull")
  const schedule = { format: "patria" as const, vessels: patria() }
  const groups = {
    war1: "hull:war",
    gen1: "hull:general",
    iv1: "hull:iv",
    hm2: "hull:hm",
  }
  // Klausula tanpa kelompok (slip lama) = Section (A), dicetak tanpa judul seperti CI.
  const blocks = hullClauseBlocks(["war1", "gen1", "hm1", "iv1", "hm2"], groups, schedule)
  assert.deepEqual(blocks, [
    { heading: null, group: "hm", ids: ["hm1", "hm2"] },
    {
      heading: "SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES",
      group: "iv",
      ids: ["iv1"],
    },
    { heading: "SECTION (C) – WAR", group: "war", ids: ["war1"] },
    {
      heading: "GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS (A), (B) & (C)",
      group: "general",
      ids: ["gen1"],
    },
  ])
  assert.deepEqual(hullClauseOrder(["war1", "gen1", "hm1", "iv1", "hm2"], groups, schedule), [
    "hm1",
    "hm2",
    "iv1",
    "war1",
    "gen1",
  ])
  assert.deepEqual(
    hullClauseOptions(schedule).map((o) => [o.value, o.label]),
    [
      ["hull:hm", "Section (A) H&M"],
      ["hull:iv", "Section (B) IV"],
      ["hull:war", "Section (C) War"],
      ["hull:general", "General Conditions"],
      ["hull:attached", "Lampiran setelah TTD"],
    ]
  )
  // Form: klausula tanpa kelompok tampil sebagai Section (A).
  assert.deepEqual(hullClauseGroupsForForm(["hm1", "iv1"], { iv1: "hull:iv" }, schedule), {
    hm1: "hull:hm",
    iv1: "hull:iv",
  })

  // Tanpa section IV: General hanya menyebut (A) & (C); judul bebas lama dicetak di akhir.
  const noIv = {
    format: "patria" as const,
    vessels: patria().map((v) => ({ ...v, ivValue: null, ivRate: null })),
  }
  assert.deepEqual(hullClauseBlocks(["x", "g"], { x: "Extensions", g: "hull:general" }, noIv), [
    {
      heading: "GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS (A) & (C)",
      group: "general",
      ids: ["g"],
    },
    { heading: "Extensions", group: null, ids: ["x"] },
  ])
})

test("klausula jadwal kapal format MHL: General, Main 1-2-3, Additional 1-2-3, Warranties", async () => {
  const { hullClauseBlocks, hullClauseGroupsForForm, hullClauseOptions, hullMhlPart } = await import(
    "../lib/marine-hull"
  )
  const schedule = { format: "mhl" as const, vessels: patria() }
  const groups = {
    a: "hull:iv",
    b: "hull:hm",
    c: "hull:general",
    d: "hull:war",
    f: "hull:warranty",
    g: "hull:add-war",
    h: "hull:add-hm",
  }
  assert.deepEqual(hullClauseBlocks(["f", "g", "a", "b", "h", "c", "d", "e"], groups, schedule), [
    { heading: null, group: "", ids: ["e"] },
    { heading: "GENERAL CONDITIONS", group: "general", ids: ["c"] },
    { heading: "MAIN CONDITIONS – SECTION 1", group: "hm", ids: ["b"] },
    { heading: "MAIN CONDITIONS – SECTION 2", group: "war", ids: ["d"] },
    { heading: "MAIN CONDITIONS – SECTION 3", group: "iv", ids: ["a"] },
    { heading: "ADDITIONAL CONDITIONS – SECTION 1", group: "add-hm", ids: ["h"] },
    { heading: "ADDITIONAL CONDITIONS – SECTION 2", group: "add-war", ids: ["g"] },
    { heading: "WARRANTIES", group: "warranty", ids: ["f"] },
  ])
  // Signed slip MHL: klausula tanpa kelompok dicetak di GENERAL CONDITIONS, form ikut.
  assert.deepEqual(hullClauseGroupsForForm(["e"], {}, schedule), { e: "hull:general" })
  assert.deepEqual(
    [null, "", "general", "hm", "add-iv", "warranty"].map((g) =>
      hullMhlPart(g as Parameters<typeof hullMhlPart>[0])
    ),
    ["other", "general", "general", "main", "additional", "warranty"]
  )
  assert.deepEqual(
    hullClauseOptions(schedule).map((o) => [o.value, o.label]),
    [
      ["hull:general", "General Conditions"],
      ["hull:hm", "Main Section 1 H&M"],
      ["hull:war", "Main Section 2 War"],
      ["hull:iv", "Main Section 3 IV"],
      ["hull:add-hm", "Additional Section 1 H&M"],
      ["hull:add-war", "Additional Section 2 War"],
      ["hull:add-iv", "Additional Section 3 IV"],
      ["hull:warranty", "Warranties"],
    ]
  )
})

test("CLAUSE WORDINGS MHL: klausula yang sama di Section 1 dan 3 dicetak sekali", async () => {
  const { mergeSectionWordings, mhlSectionsHeading } = await import("../lib/marine-hull")
  // Contoh signed slip Salam Pacific 2022: VIOLENT THEFT … JH2005/046 di Main Conditions 1 dan 3.
  const items = [
    { section: "hm" as const, clause: "vt" },
    { section: "hm" as const, clause: "towage" },
    { section: "war" as const, clause: "lpo444" },
    { section: "iv" as const, clause: "vt" },
  ]
  assert.deepEqual(mergeSectionWordings(items, (c) => c, ["hm", "war", "iv"]), [
    { sections: ["hm"], clauses: ["towage"] },
    { sections: ["hm", "iv"], clauses: ["vt"] },
    { sections: ["war"], clauses: ["lpo444"] },
  ])
  assert.equal(mhlSectionsHeading(["2"]), "SECTION 2")
  assert.equal(mhlSectionsHeading(["1", "3"]), "SECTIONS 1 AND 3")
  assert.equal(mhlSectionsHeading(["1", "2", "3"]), "SECTIONS 1, 2 AND 3")
})

/** Fleet Schedule PT TRIJAYA GLOBAL MARINDO 29/06/2026–28/06/2028 (gambar Harry, 30 November 2026). */
const TRIJAYA: [string, string, string, number, number, number, string, string, string][] = [
  ["ELOK JAYA", "SUPPLY VESSEL", "9543483", 2008, 506, 19_500_000_000, "2 X 1200", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
  ["SIGAP JAYA", "CREW BOAT", "8984692", 2000, 218, 20_000_000_000, "2 X 1100\n2 X 1450", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
  ["TEGAS JAYA", "CREW BOAT", "9640229", 2012, 298, 25_000_000_000, "3 X 1450", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
  ["CAMAR SAMUDRA", "TUGBOAT", "9638745", 2010, 336, 12_000_000_000, "2 X 1414", "PT. MITRA ENERGI PELAYARAN", "-"],
  ["TEGAP JAYA", "ANCHOR HANDLING TUG", "9543495", 2008, 498, 18_000_000_000, "2 X 1700", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK NEGARA INDONESIA (PERSERO) TBK."],
  ["TEKUN JAYA", "ANCHOR HANDLING TUG", "9535319", 2007, 1159, 20_000_000_000, "2 X 2000", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
  ["GIAT JAYA", "SUPPLY VESSEL", "9541162", 2008, 1302, 25_000_000_000, "2 X 1600", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
  ["BESTLINK 88", "CREW BOAT", "8917625", 2010, 242, 11_000_000_000, "2 X 1100", "PT. INDOLIZIZ MARINE AND PT TRIJAYA GLOBAL MARINDO", "-"],
  ["HEYDAR 8017", "LANDING CRAFT TANK", "-", 2012, 371, 9_500_000_000, "-", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
  ["TOTAL FINA ELF - 1", "LANDING CRAFT TANK", "9027570", 2002, 108, 6_000_000_000, "-", "PT TRIJAYA GLOBAL MARINDO", "PT. BANK MANDIRI (PERSERO) TBK."],
]

test("upload Fleet Schedule: judul EXPIRY H&M, IMO, HP, owners, mortgagees", async () => {
  const { vesselsFromRows } = await import("../lib/marine-hull-import")
  const { hullTotals } = await import("../lib/marine-hull")
  const rows: unknown[][] = [
    ["PT TRIJAYA GLOBAL MARINDO"],
    ["PERIOD - 29/06/2026 TO 28/06/2028"],
    ["FLEET SCHEDULE"],
    ["NO", "VESSEL", "TYPE", "IMO NO.", "BUILT", "GRT", "HP", "CLASS", "FLAG", "EXPIRY H&M INSURED VALUE (IDR)", "EXPIRY H&M RATE", "EXPIRY H&M PREMIUM (IDR)", "OWNERS", "MORTGAGEES"],
    ...TRIJAYA.map(([name, type, imo, built, grt, value, hp, owner, mortgagees], i) => [
      i + 1, name, type, imo, built, grt, hp, "BKI", "IND", value, "0.6500%", (value * 0.65) / 100, owner, mortgagees,
    ]),
    [null, null, null, null, null, null, null, null, null, "IDR 166,000,000,000.00", null, "IDR 1,079,000,000.00", null, null],
  ]
  const { format, vessels, errors } = vesselsFromRows(rows, (i) => `v${i + 1}`)
  assert.deepEqual(errors, [])
  assert.equal(format, "fleet")
  assert.equal(vessels.length, 10)
  assert.deepEqual(
    [vessels[1].name, vessels[1].imo, vessels[1].bhp, vessels[1].owner, vessels[1].hmValue, vessels[1].hmRate],
    ["SIGAP JAYA", "8984692", "2 X 1100 / 2 X 1450", "PT TRIJAYA GLOBAL MARINDO", 20_000_000_000, 0.65]
  )
  const t = hullTotals(vessels)
  assert.equal(t.hmValue, 166_000_000_000)
  assert.equal(t.hmPremium, 1_079_000_000)
  assert.equal(t.ivValue + t.warValue, 0)
})

test("Fleet Schedule: kolom section yang dipakai saja, dicetak seperti CI, format tersimpan", async () => {
  const { cleanHullSchedule, hullScheduleColumns, usesHullCiLayout, vesselSummaryText } = await import(
    "../lib/marine-hull"
  )
  const hmOnly = TRIJAYA.slice(0, 2).map(([name, type, , , , value], i) => ({
    ...emptyVessel(`v${i + 1}`),
    name,
    type,
    hmValue: value,
    hmRate: 0.65,
  }))
  const schedule = { format: "fleet" as const, vessels: hmOnly }
  assert.deepEqual(
    hullScheduleColumns(schedule).map((c) => c.title),
    ["NO", "VESSEL", "TYPE", "IMO NO.", "BUILT", "GRT", "HP", "CLASS", "FLAG", "H&M INSURED VALUE", "H&M RATE", "H&M PREMIUM", "OWNERS", "MORTGAGEES"]
  )
  const withWar = { ...schedule, vessels: [{ ...hmOnly[0], warValue: 19_500_000_000, warRate: 0.01 }, hmOnly[1]] }
  assert.ok(hullScheduleColumns(withWar).some((c) => c.key === "warPremium"))
  assert.ok(!hullScheduleColumns(withWar).some((c) => c.key === "ivValue"))
  assert.equal(usesHullCiLayout({ cob: "Marine Hull", hullSchedule: schedule }), true)
  assert.equal(usesHullCiLayout({ cob: "Marine Hull", hullSchedule: { ...schedule, format: "mhl" } }), false)
  assert.equal(
    vesselSummaryText(hmOnly, "fleet"),
    "SUPPLY VESSEL “ELOK JAYA” & 1 OTHER (AS PER SCHEDULE ATTACHED)"
  )
  assert.equal(cleanHullSchedule({ format: "fleet", vessels: hmOnly })?.format, "fleet")
  assert.equal(cleanHullSchedule({ format: "lain", vessels: hmOnly })?.format, "patria")
})

test("CONDITIONS CI: deductible ditempatkan di bawah Institute Time Clauses Section (A)", async () => {
  const { splitHullConditionsGroups } = await import("../lib/marine-hull")
  const itcHm = {
    id: "itc-hm",
    title: "INSTITUTE TIME CLAUSES - HULLS (1.10.83) WITH COLLISION LIABILITY UNDER CLAUSE 8 AND CLAUSE 1.2 DELETED",
  }
  const violentTheft = { id: "vt", title: "VIOLENT THEFT, PIRACY AND BARRATRY EXCLUSION CLAUSE JH2005/046" }
  const partsRemoved = { id: "pr", title: "PARTS REMOVED CLAUSE" }
  const itcIv = {
    id: "itc-iv",
    title: "INSTITUTE TIME CLAUSES – HULLS – DISBURSEMENTS AND INCREASED VALUE (TOTAL LOSS ONLY, INCLUDING EXCESS LIABILITIES) (1.10.83)",
  }

  const normal = splitHullConditionsGroups([
    { heading: null, clauses: [itcHm, violentTheft, partsRemoved] },
    { heading: "SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES", clauses: [itcIv] },
  ])
  assert.deepEqual(
    normal.beforeDeductible.map((c) => c.id),
    ["itc-hm"]
  )
  assert.deepEqual(
    normal.afterDeductible.map((c) => c.id),
    ["vt", "pr"]
  )
  assert.deepEqual(
    normal.remainingGroups.map((g) => g.heading),
    ["SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES"]
  )

  // Jika hanya SECTION (B) (atau Section A tidak punya ITC), deductible tetap di atas tanpa membelah SECTION (B).
  const onlySectionB = splitHullConditionsGroups([
    { heading: "SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES", clauses: [itcIv] },
  ])
  assert.deepEqual(onlySectionB.beforeDeductible, [])
  assert.deepEqual(onlySectionB.afterDeductible, [])
  assert.equal(onlySectionB.remainingGroups.length, 1)

  const withoutItc = splitHullConditionsGroups([
    { heading: null, clauses: [violentTheft, partsRemoved] },
  ])
  assert.deepEqual(withoutItc.beforeDeductible, [])
  assert.deepEqual(withoutItc.afterDeductible, [])
  assert.equal(withoutItc.remainingGroups.length, 1)
})

test("klausula yang sama di Section (A) dan (B) Patria: dicetak di keduanya, urut per section", async () => {
  const { hullClauseBlocks, splitHullConditionsGroups } = await import("../lib/marine-hull")
  const { clauseGroups } = await import("../components/documents/doc-blocks")
  const { emptySlip, switchCob } = await import("../components/underwriting/slip-model")
  const schedule = { format: "patria" as const, vessels: patria() }
  // Urutan CI Patria (Harry, 1 Desember 2026): VIOLENT THEFT setelah ITC di (A) maupun (B).
  const ids = ["itc", "vt", "pr", "itciv", "vt#2", "incl"]
  const groups = {
    itc: "hull:hm",
    vt: "hull:hm",
    pr: "hull:hm",
    itciv: "hull:iv",
    "vt#2": "hull:iv",
    incl: "hull:iv",
  }
  assert.deepEqual(
    hullClauseBlocks(ids, groups, schedule).map((b) => b.ids),
    [
      ["itc", "vt", "pr"],
      ["itciv", "vt#2", "incl"],
    ]
  )

  const copy = (title: string) => ({ title, wording: `<p>${title}</p>` })
  const VT = "VIOLENT THEFT, PIRACY AND BARRATRY EXCLUSION CLAUSE JH2005/046"
  const slip = {
    ...switchCob(emptySlip(), "Marine Hull"),
    hullSchedule: schedule,
    clauseIds: ids,
    clauseGroups: groups,
    clauseCopies: {
      itc: copy("INSTITUTE TIME CLAUSES – HULLS (1.10.83)"),
      vt: copy(VT),
      pr: copy("PARTS REMOVED CLAUSE"),
      itciv: copy("INSTITUTE TIME CLAUSES – HULLS – DISBURSEMENTS AND INCREASED VALUE (1.10.83)"),
      "vt#2": copy(VT),
      incl: copy("INCLUDING ALL OTHER CLAUSES AS PER HULL & MACHINERY POLICY"),
    },
  }
  const printed = clauseGroups(slip)
  assert.deepEqual(
    printed.map((g) => [g.heading, g.clauses.map((c) => c.title)]),
    [
      [null, ["INSTITUTE TIME CLAUSES – HULLS (1.10.83)", VT, "PARTS REMOVED CLAUSE"]],
      [
        "SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES",
        [
          "INSTITUTE TIME CLAUSES – HULLS – DISBURSEMENTS AND INCREASED VALUE (1.10.83)",
          VT,
          "INCLUDING ALL OTHER CLAUSES AS PER HULL & MACHINERY POLICY",
        ],
      ],
    ]
  )
  // Deductible tetap tepat di bawah ITC Section (A); Section (B) utuh.
  const split = splitHullConditionsGroups(printed)
  assert.deepEqual(
    split.afterDeductible.map((c) => c.title),
    [VT, "PARTS REMOVED CLAUSE"]
  )
  assert.equal(split.remainingGroups[0]?.clauses[1]?.title, VT)
})

test("klausula lampiran Patria: tidak di CONDITIONS, dicetak setelah tanda tangan", async () => {
  const { hullClauseBlocks, hullClauseOptions, splitHullConditionsGroups } = await import(
    "../lib/marine-hull"
  )
  const { clauseGroups } = await import("../components/documents/doc-blocks")
  const { emptySlip, switchCob } = await import("../components/underwriting/slip-model")
  const schedule = { format: "patria" as const, vessels: patria() }
  // QS Patria 2026 (Harry, 1 Desember 2026): Break and Review dan Continuity Bonus AS ATTACHED.
  const ids = ["br", "itc", "ref", "cb"]
  const groups = { br: "hull:attached", itc: "hull:hm", ref: "hull:general", cb: "hull:attached" }
  assert.deepEqual(
    hullClauseBlocks(ids, groups, schedule).map((b) => [b.group, b.ids]),
    [
      ["hm", ["itc"]],
      ["general", ["ref"]],
      ["attached", ["br", "cb"]],
    ]
  )
  // MHL sudah mencetak semua wording setelah tanda tangan: tanpa pilihan lampiran.
  assert.ok(!hullClauseOptions({ format: "mhl", vessels: patria() }).some((o) => o.value === "hull:attached"))

  const copy = (title: string) => ({ title, wording: `<p>${title} WORDING</p>` })
  const slip = {
    ...switchCob(emptySlip(), "Marine Hull"),
    hullSchedule: schedule,
    clauseIds: ids,
    clauseGroups: groups,
    clauseCopies: {
      br: copy("BREAK AND REVIEW CLAUSE (12 + 12 MONTHS POLICY PERIOD)"),
      itc: copy("INSTITUTE TIME CLAUSES - HULLS (1.10.83)"),
      ref: copy("12 + 12 MONTHS BREAK AND REVIEW CLAUSE AND CONTINUITY BONUS CLAUSE AS ATTACHED."),
      cb: copy("CONTINUITY BONUS CLAUSE APPLICABLE TO ALL INTERESTS"),
    },
  }
  const printed = clauseGroups(slip)
  assert.deepEqual(
    printed.map((g) => [g.heading, g.attached ?? false, g.clauses.map((c) => c.title)]),
    [
      [null, false, ["INSTITUTE TIME CLAUSES - HULLS (1.10.83)"]],
      [
        "GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS (A), (B) & (C)",
        false,
        ["12 + 12 MONTHS BREAK AND REVIEW CLAUSE AND CONTINUITY BONUS CLAUSE AS ATTACHED."],
      ],
      [
        "ATTACHED CLAUSES",
        true,
        [
          "BREAK AND REVIEW CLAUSE (12 + 12 MONTHS POLICY PERIOD)",
          "CONTINUITY BONUS CLAUSE APPLICABLE TO ALL INTERESTS",
        ],
      ],
    ]
  )
  // CONDITIONS tanpa kelompok lampiran: deductible tetap di bawah ITC Section (A).
  const split = splitHullConditionsGroups(printed.filter((g) => !g.attached))
  assert.deepEqual(split.beforeDeductible.map((c) => c.title), ["INSTITUTE TIME CLAUSES - HULLS (1.10.83)"])
  assert.deepEqual(split.remainingGroups.map((g) => g.heading), [
    "GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS (A), (B) & (C)",
  ])
})
