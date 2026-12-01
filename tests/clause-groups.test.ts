import assert from "node:assert/strict"
import test from "node:test"

import {
  addClauseToGroup,
  cleanClauseGroups,
  clauseCopyKey,
  clauseGroupBlocks,
  clauseGroupsOfMaster,
  clauseKeyInGroup,
  clauseMasterId,
  slipClauseKeys,
  installPackage,
  packageToInstall,
  groupedClauseOrder,
  hasClauseGroups,
  moveClause,
  moveClauseGroup,
  moveClauseToGroup,
  renameClauseGroup,
} from "../lib/clause-groups"

// CI Cendanawati: EXTENSIONS lalu GENERAL CONDITIONS.
const ids = ["icc", "war", "akad", "nma"]
const groups = { icc: "Extensions", war: "Extensions", akad: "General Conditions", nma: "General Conditions" }

test("kelompok klausul menurut kemunculan pertama, klausul sekelompok berdampingan", () => {
  assert.deepEqual(clauseGroupBlocks(ids, groups), [
    { title: "Extensions", ids: ["icc", "war"] },
    { title: "General Conditions", ids: ["akad", "nma"] },
  ])
  assert.deepEqual(groupedClauseOrder(["icc", "akad", "war"], groups), ["icc", "war", "akad"])
  assert.deepEqual(clauseGroupBlocks(["a", "b"], undefined), [{ title: "", ids: ["a", "b"] }])
  assert.equal(hasClauseGroups(ids, groups), true)
  assert.equal(hasClauseGroups(ids, { icc: "  " }), false)
})

test("pindah kelompok: ke akhir kelompok tujuan, atau ke akhir daftar untuk kelompok baru", () => {
  assert.deepEqual(moveClauseToGroup(ids, groups, "nma", "Extensions"), {
    ids: ["icc", "war", "nma", "akad"],
    groups: { ...groups, nma: "Extensions" },
  })
  const fresh = moveClauseToGroup(ids, groups, "icc", "Compulsory Clauses")
  assert.deepEqual(fresh.ids, ["war", "akad", "nma", "icc"])
  const none = moveClauseToGroup(ids, groups, "war", "")
  assert.equal("war" in none.groups, false)
  assert.deepEqual(none.ids, ["icc", "akad", "nma", "war"])
})

test("geser klausul di dalam kelompok dan geser kelompok", () => {
  assert.deepEqual(moveClause(ids, groups, "war", -1), ["war", "icc", "akad", "nma"])
  assert.deepEqual(moveClause(ids, groups, "akad", -1), ids)
  assert.deepEqual(moveClauseGroup(ids, groups, "General Conditions", -1), ["akad", "nma", "icc", "war"])
  assert.deepEqual(moveClauseGroup(ids, groups, "Extensions", -1), ids)
})

test("ganti judul kelompok, dan judul sama menggabungkan kelompok", () => {
  assert.deepEqual(renameClauseGroup(ids, groups, "Extensions", "EXTENSIONS"), {
    ...groups,
    icc: "EXTENSIONS",
    war: "EXTENSIONS",
  })
  const merged = renameClauseGroup(ids, groups, "Extensions", "General Conditions")
  assert.deepEqual(clauseGroupBlocks(ids, merged), [{ title: "General Conditions", ids }])
})

test("peta kelompok yang disimpan: hanya klausul terpilih dengan judul", () => {
  assert.deepEqual(cleanClauseGroups(["icc", "akad"], { ...groups, gone: "Extensions", akad: " " }), {
    icc: "Extensions",
  })
  assert.equal(cleanClauseGroups(["x"], {}), undefined)
  assert.equal(cleanClauseGroups(["x"], { x: "a".repeat(250) })?.x.length, 200)
})

test("paket klausul: urut paket lalu judul, tanpa yang sudah terpasang", () => {
  const master = [
    { id: "b", title: "B clause", inPackage: true, packageOrder: 2, packageGroup: "General Conditions" },
    { id: "a", title: "A clause", inPackage: true, packageOrder: 2, packageGroup: "General Conditions" },
    { id: "x", title: "X clause", inPackage: true, packageOrder: 1, packageGroup: "Extensions" },
    { id: "n", title: "Not in package", inPackage: false },
    { id: "s", title: "Selected", inPackage: true, packageOrder: 0 },
  ]
  const picked = packageToInstall(master, ["s"])
  assert.deepEqual(picked.map((c) => c.id), ["x", "a", "b"])
  // Slip dengan kelompok: klausul paket masuk kelompoknya.
  const grouped = installPackage(["s"], undefined, picked, true)
  assert.deepEqual(grouped.ids, ["s", "x", "a", "b"])
  assert.deepEqual(grouped.groups, { x: "Extensions", a: "General Conditions", b: "General Conditions" })
  // Slip ber-section: tanpa kelompok, ditambah di akhir.
  assert.deepEqual(installPackage(["s"], undefined, picked, false), { ids: ["s", "x", "a", "b"], groups: undefined })
})

// Slip Marine Hull Patria (Harry, 1 Desember 2026): VIOLENT THEFT di Section (A) dan (B).
test("klausula master yang sama di beberapa kelompok: kunci <id>#n", () => {
  assert.equal(clauseMasterId("vt"), "vt")
  assert.equal(clauseMasterId("vt#2"), "vt")
  assert.equal(clauseCopyKey("vt", []), "vt")
  assert.equal(clauseCopyKey("vt", ["vt"]), "vt#2")
  assert.equal(clauseCopyKey("vt", ["vt", "vt#2"]), "vt#3")
  // Kunci pertama yang sudah dilepas dipakai lagi.
  assert.equal(clauseCopyKey("vt", ["vt#2"]), "vt")
  // Baris tersimpan satu section, urut sort order: pemasangan kedua dapat kunci baru.
  assert.deepEqual(slipClauseKeys(["itc", "vt", "pr", "itciv", "vt", "incl"]), [
    "itc",
    "vt",
    "pr",
    "itciv",
    "vt#2",
    "incl",
  ])
})

test("pasang klausula yang sama di section lain: di akhir section itu, wording editan ikut", () => {
  const ids = ["itc", "vt", "pr", "itciv"]
  const groups = { itc: "hull:hm", vt: "hull:hm", pr: "hull:hm", itciv: "hull:iv" }
  const overrides = { vt: { title: "VIOLENT THEFT", wording: "<p>diedit</p>" } }
  const next = addClauseToGroup(ids, groups, overrides, "vt", "hull:iv")
  assert.deepEqual(next.ids, ["itc", "vt", "pr", "itciv", "vt#2"])
  assert.equal(next.groups["vt#2"], "hull:iv")
  assert.equal(next.groups.vt, "hull:hm")
  assert.deepEqual(next.overrides["vt#2"], overrides.vt)
  assert.equal(clauseKeyInGroup(next.ids, next.groups, "vt", "hull:iv"), "vt#2")
  assert.equal(clauseKeyInGroup(next.ids, next.groups, "vt", "hull:war"), undefined)
  assert.deepEqual(clauseGroupsOfMaster(next.ids, next.groups, "vt"), ["hull:hm", "hull:iv"])

  // Sudah terpasang di section itu: tidak dobel.
  const again = addClauseToGroup(next.ids, next.groups, next.overrides, "vt", "hull:iv")
  assert.deepEqual(again.ids, next.ids)
  // Wording belum diedit: tidak ada override baru.
  assert.equal(addClauseToGroup(ids, groups, {}, "pr", "hull:iv").overrides["pr#2"], undefined)
})

test("klausula slip berkunci <id>#n diambil dari master yang sama, override per kunci", async () => {
  const { resolveSlipClauses } = await import("../lib/data/clauses")
  const pool = [{ id: "vt", title: "VIOLENT THEFT", wording: "<p>master</p>" }]
  const resolved = resolveSlipClauses(
    {
      clauseIds: ["vt", "vt#2"],
      clauseOverrides: { "vt#2": { title: "VIOLENT THEFT (IV)", wording: "<p>khusus IV</p>" } },
    },
    pool
  )
  assert.deepEqual(
    resolved.map((c) => [c.id, c.title, c.wording, c.overridden]),
    [
      ["vt", "VIOLENT THEFT", "<p>master</p>", false],
      ["vt#2", "VIOLENT THEFT (IV)", "<p>khusus IV</p>", true],
    ]
  )
})
