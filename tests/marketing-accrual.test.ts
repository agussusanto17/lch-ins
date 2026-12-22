import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

import { strFromU8, unzipSync } from "fflate"

import {
  ACCRUAL_POLICY_COLUMNS,
  ACCRUAL_POLICY_WIDTHS,
  ACCRUAL_RECIPIENT_WIDTHS,
  accrualDateLabel,
  accrualDigits,
  accrualFormDrafts,
  accrualMonthLabel,
  accrualReference,
  accrualSource,
  recipientIdentity,
  type AccrualForm,
  type AccrualFormMeta,
} from "../lib/marketing-accrual"
import { accrualDocxBuffer } from "../lib/marketing-accrual-docx"
import { additionalDiscountLines, recapIncome, recapRows, type RecapPolicy } from "../lib/production-recap"
import { formatDocumentNumber } from "../server/services/number-generator"

/**
 * Form accrual additional discount beban LCH (Harry dan Agus, 22 Desember 2026): satu form per bulan
 * produksi dan klien. Beban marketing lain tidak masuk form.
 */
function policy(over: Partial<RecapPolicy> = {}): RecapPolicy {
  return {
    policyNo: "PAR/2026/0001",
    parentPolicyNo: null,
    slipNo: "001/LCH-PLCMT/PS-PAR/XI/2026",
    type: "Baru",
    endorsementSeq: null,
    insuredName: "PT MARGAMAS INDAH DEVELOPMENT",
    clientName: "PT Margamas Indah Development",
    clientId: "client-margamas",
    clientType: "Korporasi",
    clientCodes: {},
    sourceCode: "LCH-ID",
    sourceName: "PT. LCH Insurance Brokers",
    cobCode: "01",
    cobName: "PROPERTY",
    coverCode: null,
    coverName: null,
    periodStart: "2026-11-05",
    periodEnd: "2027-11-05",
    productionDate: "2026-11-05",
    productionMonth: "2026-11",
    recordedDate: "2026-11-05",
    paidDate: null,
    currency: "IDR",
    premium: 100_000_000,
    brokeragePct: 15,
    additionalDiscountPct: 5,
    remarks: null,
    groupingInsured: "D'BEST GROUP",
    cobOjkClass: null,
    placementLocation: null,
    insurers: [
      { insurer: "PT Asuransi Multi Artha Guna Tbk", share: 60, additionalFeePct: 0 },
      { insurer: "PT Asuransi Astra Buana", share: 40, additionalFeePct: 0 },
    ],
    ...over,
  }
}

const drafts = (policies: RecapPolicy[]) => accrualFormDrafts(additionalDiscountLines(policies))

test("additional discount: satu form per klien per bulan, satu baris per polis per asuransi", () => {
  const [form, ...rest] = drafts([
    policy(),
    policy({ policyNo: "PAR/2026/0002", premium: 50_000_000, additionalDiscountPct: 10 }),
  ])
  assert.equal(rest.length, 0)
  assert.equal(form.month, "2026-11")
  assert.equal(form.recipientKey, "client:client-margamas")
  assert.equal(form.recipientName, "PT Margamas Indah Development")
  assert.equal(form.clientId, "client-margamas")
  assert.deepEqual(form.groupings, ["D'BEST GROUP"])
  assert.deepEqual(form.percents, [5, 10])
  assert.equal(form.lchCharges, 0)
  assert.deepEqual(
    form.rows.map((r) => [r.policyNo, r.insurer, r.gross, r.accrual]),
    [
      ["PAR/2026/0001", "PT Asuransi Multi Artha Guna Tbk", 60_000_000, 3_000_000],
      ["PAR/2026/0001", "PT Asuransi Astra Buana", 40_000_000, 2_000_000],
      ["PAR/2026/0002", "PT Asuransi Multi Artha Guna Tbk", 30_000_000, 3_000_000],
      ["PAR/2026/0002", "PT Asuransi Astra Buana", 20_000_000, 2_000_000],
    ]
  )
  assert.equal(form.total, 10_000_000)
  assert.deepEqual(form.rows[0], {
    policyNo: "PAR/2026/0001",
    insured: "PT MARGAMAS INDAH DEVELOPMENT",
    cob: "PROPERTY",
    insurer: "PT Asuransi Multi Artha Guna Tbk",
    gross: 60_000_000,
    accrual: 3_000_000,
  })
})

test("polis dibayar penuh LCH: accrual hanya additional discount, admin cost dan stamp duty jadi selisih", () => {
  const paid = policy({ additionalDiscountPct: 100, adminCost: 30_000, stampDuty: 30_000 })
  const [form] = drafts([paid])
  assert.deepEqual(
    form.rows.map((r) => [r.gross, r.accrual]),
    [
      [60_000_000, 60_000_000],
      [40_000_000, 40_000_000],
    ]
  )
  assert.equal(form.total, 100_000_000)
  assert.equal(form.lchCharges, 60_000)
  // Kolom MARKETING EXP-DISCOUNT di report tetap memuat admin cost dan stamp duty.
  const report = recapIncome([paid]).reduce((s, l) => s + l.marketingDiscount, 0)
  assert.equal(form.total + form.lchCharges, report)
})

test("slip dengan additional discount 100%: accrual sebesar premi bruto kedua polisnya", () => {
  // Bentuk slip PAR + EQVET dengan sembilan asuransi: dua polis, delapan belas baris.
  const panel = [20, 15, 15, 12.5, 12.5, 10, 5, 5, 5].map((share, i) => ({
    insurer: `PT Asuransi ${i + 1}`,
    share,
    additionalFeePct: 30,
  }))
  const slip = { additionalDiscountPct: 100, adminCost: 30_000, stampDuty: 30_000, insurers: panel }
  const [form, ...rest] = drafts([
    policy({ ...slip, policyNo: "001/CI (PAR)", premium: 1_200_000_000 }),
    policy({ ...slip, policyNo: "001/CI (EQVET)", premium: 800_000_000 }),
  ])
  assert.equal(rest.length, 0)
  assert.equal(form.rows.length, 18)
  assert.equal(form.total, 2_000_000_000)
  assert.equal(form.lchCharges, 120_000)
  assert.ok(form.rows.every((r) => r.accrual === r.gross))
  assert.deepEqual(form.percents, [100])
})

test("form dipisah per bulan dan per klien, diurutkan bulan lalu nama penerima", () => {
  const forms = drafts([
    policy({ clientId: "client-b", clientName: "PT Bintang", productionMonth: "2026-11" }),
    policy({ policyNo: "PAR/2026/0003", productionMonth: "2026-10" }),
    policy({ policyNo: "PAR/2026/0004", clientId: null, clientName: null, insuredName: " cv  abadi " }),
    policy({ policyNo: "PAR/2026/0005", clientId: null, clientName: null, insuredName: "CV ABADI" }),
    policy({ policyNo: "PAR/2026/0006" }),
  ])
  assert.deepEqual(
    forms.map((f) => [f.month, f.recipientKey, f.recipientName, f.rows.length]),
    [
      ["2026-10", "client:client-margamas", "PT Margamas Indah Development", 2],
      // Polis tanpa klien: penerima dari nama tertanggung, spasi dan huruf besar kecil disamakan.
      ["2026-11", "insured:CV ABADI", "cv  abadi", 4],
      ["2026-11", "client:client-b", "PT Bintang", 2],
      ["2026-11", "client:client-margamas", "PT Margamas Indah Development", 2],
    ]
  )
  assert.equal(forms[1].clientId, null)
})

test("beban marketing lain tidak masuk form: cashback, referral fee, premi beban LCH, beban komisi", () => {
  const other = {
    sponsorship: 1_000_000,
    cashback: 2_000_000,
    commissionExpense: 3_000_000,
    referralFee: 500_000,
    lchPremiumExpense: 4_000_000,
  }
  const referral = { referralFeePct: 10, referralFeeRecipient: "Budi Santoso" }
  assert.deepEqual(drafts([policy({ additionalDiscountPct: 0, other, ...referral })]), [])
  const [form, ...rest] = drafts([policy({ other, ...referral })])
  assert.equal(rest.length, 0)
  assert.equal(form.recipientName, "PT Margamas Indah Development")
  assert.equal(form.total, 5_000_000)
})

test("baris 0 tidak ditulis; pembatalan negatif tetap ditulis dan mengurangi total", () => {
  const forms = drafts([
    policy({ additionalDiscountPct: 0 }),
    policy({ policyNo: "PAR/2026/0002" }),
    policy({ policyNo: "PAR/2026/0002-C", type: "Cancellation", premium: -50_000_000 }),
  ])
  assert.equal(forms.length, 1)
  assert.deepEqual(
    forms[0].rows.map((r) => [r.policyNo, r.accrual]),
    [
      ["PAR/2026/0002", 3_000_000],
      ["PAR/2026/0002", 2_000_000],
      ["PAR/2026/0002-C", -1_500_000],
      ["PAR/2026/0002-C", -1_000_000],
    ]
  )
  assert.equal(forms[0].total, 2_500_000)
})

test("total form per bulan sama dengan MARKETING EXP-DISCOUNT Laporan MOM dan Additional_Discount Rekap", () => {
  const policies = [
    policy(),
    policy({ policyNo: "PAR/2026/0009", additionalDiscountPct: 100, adminCost: 30_000, stampDuty: 30_000 }),
    // Polis USD: nilai IDR dengan sen, pembulatan sama dengan report.
    policy({
      policyNo: "MC/2026/0007",
      currency: "USD",
      premium: 1_234.57,
      additionalDiscountPct: 7.5,
      clientId: "client-usd",
      clientName: "PT Valas",
    }),
    policy({ policyNo: "PAR/2026/0008", productionMonth: "2026-12", other: { sponsorship: 0, cashback: 777_777, commissionExpense: 55_555, referralFee: 33_333, lchPremiumExpense: 11_111 } }),
  ]
  const forms = drafts(policies)
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
  for (const month of ["2026-11", "2026-12"]) {
    const ofMonth = forms.filter((f) => f.month === month)
    const total = sum(ofMonth.map((f) => f.total))
    const income = recapIncome(policies).filter((l) => l.month === month)
    const mom = sum(income.map((l) => l.marketingDiscount))
    assert.ok(Math.abs(mom - total - sum(ofMonth.map((f) => f.lchCharges))) < 0.001, `${month} MOM`)
    const inMonth = policies.filter((p) => p.productionMonth === month)
    const recap = sum(recapRows(inMonth).map((r) => Number(r.Additional_Discount)))
    assert.ok(Math.abs(recap - total) < 0.001, `${month} Rekap: ${recap} vs ${total}`)
  }
  const usd = forms.find((f) => f.recipientName === "PT Valas")!
  assert.equal(accrualDigits(usd), 2)
  assert.equal(accrualDigits(forms[0]), 0)
})

test("NIK/NPWP penerima: NPWP dulu, lalu nomor identitas dengan jenisnya", () => {
  const ktp = { code: "ktp", name: "KTP" }
  assert.equal(
    recipientIdentity({ npwp: " 01.234.567.8-901.000 ", idNumber: "3171", idType: ktp }),
    "NPWP 01.234.567.8-901.000"
  )
  assert.equal(recipientIdentity({ npwp: "", idNumber: "3171010101010001", idType: ktp }), "NIK 3171010101010001")
  assert.equal(
    recipientIdentity({ npwp: null, idNumber: "A1234567", idType: { code: "passport", name: "Paspor" } }),
    "Paspor A1234567"
  )
  assert.equal(recipientIdentity({ npwp: null, idNumber: "3171", idType: null }), "NIK 3171")
  assert.equal(recipientIdentity({ npwp: null, idNumber: " ", idType: ktp }), null)
})

test("teks form: periode, tanggal pengajuan, sumber angka, dan korespondensi report", () => {
  assert.equal(accrualMonthLabel("2026-11"), "November 2026")
  assert.equal(accrualDateLabel("2026-12-22"), "22/12/2026")
  assert.equal(
    accrualSource({ percents: [100] }),
    "Additional Discount polis di Policy Database, 100% dari premi bruto."
  )
  assert.equal(
    accrualSource({ percents: [5, 7.5] }),
    "Additional Discount polis di Policy Database, 5% dan 7,5% dari premi bruto."
  )
  const form = { month: "2026-11", groupings: ["D'BEST GROUP"], lchCharges: 0 }
  const reference =
    "Laporan MOM dan Reserve Basis kolom MARKETING EXP-DISCOUNT · Rekap Produksi sub akun MARKETING-DISCOUNT BEBAN LCH · bulan produksi November 2026 · Grouping Insured D'BEST GROUP"
  assert.equal(accrualReference(form), reference)
  // Polis yang dibayar penuh LCH: selisih dengan report ditulis supaya bisa dicocokkan.
  assert.equal(
    accrualReference({ ...form, lchCharges: 120_000 }),
    `${reference}. Nilai di report lebih besar Rp 120.000: admin cost dan stamp duty polis yang dibayar penuh LCH.`
  )
})

test("nomor form ACC-CBRF per bulan accrual, pola sama di migrasi dan seed", () => {
  const pattern = "ACC-CBRF/{YYYY}/{MM}/{seq:3}"
  assert.equal(formatDocumentNumber(pattern, { seq: 1, year: 2026, month: 11 }), "ACC-CBRF/2026/11/001")
  const root = join(import.meta.dirname, "..")
  const migration = readFileSync(
    join(root, "prisma/migrations/20261222090000_marketing_accrual_forms/migration.sql"),
    "utf8"
  )
  const seed = readFileSync(join(root, "prisma/seed.ts"), "utf8")
  assert.ok(migration.includes(`'ACC', 'Form Accrual Marketing Expense', '${pattern}'`))
  assert.ok(seed.includes(`["ACC", "Form Accrual Marketing Expense", "${pattern}"]`))
})

test("file Word: satu section A4 per form, isi sama dengan halaman cetak", async () => {
  const meta: AccrualFormMeta = {
    company: "PT. LCH Insurance Brokers",
    submittedOn: "2026-12-22",
    submitter: { name: "Rina Marketing", jobTitle: "Account Executive", email: "rina@example.test" },
  }
  const forms: AccrualForm[] = drafts([
    policy(),
    policy({ policyNo: "PAR/2026/0002", clientId: null, clientName: null, insuredName: "PT Budi & Rekan" }),
  ]).map((draft, i) => ({
    ...draft,
    formNo: `ACC-CBRF/2026/11/00${i + 1}`,
    recipientIdentity: draft.clientId ? "NPWP 01.234.567.8-901.000" : null,
  }))
  assert.equal(forms.length, 2)
  const files = unzipSync(new Uint8Array(await accrualDocxBuffer(forms, meta)))
  const xml = strFromU8(files["word/document.xml"])
  for (const text of [
    "FORM PENGAJUAN ACCRUAL CASHBACK / REFERRAL FEE",
    "ACC-CBRF/2026/11/001",
    "ACC-CBRF/2026/11/002",
    "November 2026",
    "22/12/2026",
    "Rina Marketing",
    "Account Executive",
    "PT Margamas Indah Development",
    "NPWP 01.234.567.8-901.000",
    // Teks bebas di-escape untuk XML.
    "Budi &amp; Rekan",
    // Nilai baris tanpa "Rp" (ada di judul kolom), total dengan "Rp".
    ">3.000.000<",
    "Premi Bruto (Rp)",
    "Rp 5.000.000",
    "Tidak dibayarkan terpisah ke klien",
    "Sumber angka: Additional Discount polis di Policy Database, 5% dari premi bruto.",
    "Korespondensi report: Laporan MOM dan Reserve Basis kolom MARKETING EXP-DISCOUNT",
    "BAGIAN E: PERSETUJUAN &amp; PENCATATAN ACCOUNTING (INTERNAL)",
  ]) {
    assert.ok(xml.includes(text), text)
  }
  // Huruf bawaan dokumen Arial, dipakai isian yang diketik di sel kosong.
  const styles = strFromU8(files["word/styles.xml"])
  assert.match(styles, /<w:docDefaults>[\s\S]*w:ascii="Arial"[\s\S]*<\/w:docDefaults>/)
  // Satu section per form, kertas A4 tegak.
  assert.equal(xml.match(/<w:sectPr/g)?.length, 2)
  assert.equal(xml.match(/<w:pgSz w:w="11906" w:h="16838"/g)?.length, 2)
  // Penerima additional discount selalu klien, jadi pilihan pihak ketiga kosong.
  assert.equal(xml.split("[X]\u00A0Nasabah / Tertanggung (Cashback)").length - 1, 2)
  assert.ok(!xml.includes("[X]\u00A0Pihak Ketiga / Referrer (Referral Fee)"))
  assert.ok(xml.includes("[\u00A0\u00A0]\u00A0Commercial"))
})

test("lebar kolom tabel pas selebar halaman di PDF dan Word", () => {
  const sum = (widths: readonly number[]) => widths.reduce((a, b) => a + b, 0)
  assert.equal(ACCRUAL_POLICY_WIDTHS.length, ACCRUAL_POLICY_COLUMNS.length)
  assert.equal(sum(ACCRUAL_POLICY_WIDTHS), 10080)
  assert.equal(sum(ACCRUAL_RECIPIENT_WIDTHS), 10080)
})
