import "server-only"

import type { ClassOfBusiness } from "@/lib/data/types"
import { groupingInsuredCode } from "@/lib/form-options"
import type { PolicyImportSave } from "@/lib/policy-import"
import { prisma } from "@/lib/prisma"
import { createPolicies, type PolicyInput, type PolicyRecord } from "@/lib/server/policies"
import { recordAudit } from "@/server/services/audit"

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/** Cari polis per nomor tanpa membedakan huruf besar dan kecil. */
async function policiesByNo(numbers: readonly string[]) {
  const unique = [...new Set(numbers.map((n) => n.trim()).filter(Boolean))]
  if (!unique.length) return new Map<string, { id: string; policyNo: string; inceptionDate: Date; expiryDate: Date }>()
  const rows = await prisma.policy.findMany({
    where: { OR: unique.map((policyNo) => ({ policyNo: { equals: policyNo, mode: "insensitive" as const } })) },
    select: { id: true, policyNo: true, inceptionDate: true, expiryDate: true },
  })
  return new Map(rows.map((r) => [r.policyNo.toLowerCase(), r]))
}

/**
 * Simpan satu kelompok polis upload (Agus dan Harry, 2 Desember 2026). Nomor yang sudah ada
 * dilewati; polis lain tersimpan dalam satu transaksi lewat `createPolicies`, jadi validasi form
 * polis ikut berlaku. Asuransi dan mata uang harus sudah ada di Master Data: simpan polis biasa
 * membuat asuransi baru dari nama yang belum dikenal, dan itu tidak boleh terjadi dari file.
 * Polis induk dicari per nomor; induk di file yang sama sudah tersimpan di kelompok sebelumnya. Induk
 * yang memang belum ada di sistem (`parentAsText`, dipilih user) dicatat nomornya saja.
 * Grouping Insured ditulis dengan ejaan Master Data; nama grup yang belum ada ditambahkan ke
 * Master Data setelah polisnya tersimpan (Team LCH, 4 Desember 2026).
 */
export async function importPolicyDrafts(
  drafts: readonly PolicyImportSave[],
  userId: string
): Promise<{ created: PolicyRecord[]; skipped: string[]; newGroupings: string[] }> {
  const insurerNames = [...new Set(drafts.flatMap((d) => d.insurers.map((i) => i.insurer.trim())))]
  const insurers = await prisma.insurer.findMany({
    where: { OR: insurerNames.map((name) => ({ name: { equals: name, mode: "insensitive" as const } })) },
    select: { name: true },
  })
  const insurerName = new Map(insurers.map((i) => [i.name.toLowerCase(), i.name]))
  const currencies = new Set(
    (
      await prisma.currency.findMany({
        where: { code: { in: [...new Set(drafts.map((d) => d.currency))] } },
        select: { code: true },
      })
    ).map((c) => c.code)
  )

  const groupings = await prisma.lookupValue.findMany({
    where: { lookupType: "grouping_insured" },
    select: { code: true, name: true, isActive: true },
    // Nama sama yang aktif menang atas yang nonaktif.
    orderBy: { isActive: "asc" },
  })
  const groupingName = new Map(groupings.map((g) => [g.name.trim().toLowerCase(), g.name]))
  // Model Pembayaran Premi dari kode lookup (Harry, 4 Desember 2026).
  const paymentModels = await prisma.lookupValue.findMany({
    where: { lookupType: "payment_model" },
    select: { id: true, code: true },
  })
  const paymentModelId = new Map(paymentModels.map((m) => [m.code, m.id]))
  const grouping = (name: string) => {
    const trimmed = name.trim()
    return trimmed ? (groupingName.get(trimmed.toLowerCase()) ?? trimmed) : ""
  }

  const existing = await policiesByNo(drafts.map((d) => d.policyNo))
  const parents = await policiesByNo(
    drafts.flatMap((d) => [d.parentPolicyNo ?? "", d.previousPolicyNo ?? ""])
  )

  const skipped: string[] = []
  const inputs: PolicyInput[] = []
  for (const d of drafts) {
    if (existing.has(d.policyNo.toLowerCase())) {
      skipped.push(d.policyNo)
      continue
    }
    if (!currencies.has(d.currency)) throw new Error(`${d.policyNo}: mata uang ${d.currency} tidak ada di Master Data.`)
    if (d.paymentModel && !paymentModelId.has(d.paymentModel)) {
      throw new Error(`${d.policyNo}: model pembayaran premi ${d.paymentModel} tidak ada di Master Data.`)
    }
    const panel = d.insurers.map((i) => {
      const name = insurerName.get(i.insurer.trim().toLowerCase())
      if (!name) throw new Error(`${d.policyNo}: asuransi ${i.insurer} tidak ada di Master Data.`)
      return {
        id: "",
        insurer: name,
        share: i.share,
        role: i.role,
        additionalFeePct: i.additionalFeePct,
        additionalFeeIncludeVat: false,
      }
    })

    let parentPolicyId: string | null = null
    let previousPolicyNo: string | null = null
    if (d.type === "Renewal") {
      // Renewal boleh tanpa polis sebelumnya di sistem, cukup nomornya, atau kosong dari rekap
      // asuransi yang tidak mencatatnya.
      const previous = d.previousPolicyNo ? parents.get(d.previousPolicyNo.toLowerCase()) : undefined
      parentPolicyId = previous?.id ?? null
      previousPolicyNo = previous ? null : d.previousPolicyNo
    } else if (d.parentPolicyNo) {
      const parent = parents.get(d.parentPolicyNo.toLowerCase())
      if (!parent && !d.parentAsText) {
        throw new Error(`${d.policyNo}: polis induk ${d.parentPolicyNo} belum ada di Policy Database.`)
      }
      if (
        parent &&
        d.type === "Deklarasi" &&
        (d.inceptionDate < isoDate(parent.inceptionDate) || d.inceptionDate > isoDate(parent.expiryDate))
      ) {
        throw new Error(`${d.policyNo}: tanggal deklarasi di luar periode polis MOP ${parent.policyNo}.`)
      }
      parentPolicyId = parent?.id ?? null
      previousPolicyNo = parent ? null : d.parentPolicyNo
    } else if (d.type !== "Baru") {
      throw new Error(`${d.policyNo}: polis induk wajib untuk ${d.type}.`)
    }

    inputs.push({
      policyNo: d.policyNo,
      clientId: d.clientId,
      placingSlipId: null,
      parentPolicyId,
      previousPolicyNo,
      insuredName: d.insuredName,
      insurer: panel.find((p) => p.role === "As Leader")?.insurer ?? panel[0].insurer,
      insurers: panel,
      cob: d.cob as ClassOfBusiness,
      typeOfCover: d.typeOfCover,
      inceptionDate: d.inceptionDate,
      expiryDate: d.expiryDate,
      currency: d.currency,
      exchangeRate: d.exchangeRate,
      sumInsured: d.sumInsured,
      premium: d.premium,
      discountAmount: d.discountAmount,
      additionalDiscountPct: d.additionalDiscountPct,
      brokeragePct: d.brokeragePct,
      // Komisi dan EF dari file sudah sebelum PPN, seperti kolom Rekap Produksi.
      includeVat: false,
      commissionShareSgPct: 0,
      referralFeePct: 0,
      clientPremium: d.type === "Deklarasi" ? d.clientPremium : null,
      rate: null,
      premiumBasis: null,
      adminCost: 0,
      stampDuty: 0,
      etdDate: null,
      slipPart: null,
      type: d.type,
      riskLocation: d.riskLocation,
      cobOjkClassId: d.cobOjkClassId,
      placementLocationId: d.placementLocationId,
      sourceId: d.sourceId,
      paymentModelId: d.paymentModel ? (paymentModelId.get(d.paymentModel) ?? null) : null,
      // Jadwal dari Instl dan Jatuh Tempo Cicilan; diperiksa ulang `policyInstallmentsData`.
      premiumInstallments: d.premiumInstallments,
      // Kosong: otomatis dari tanggal mulai; bulan yang sudah ditutup ditolak kecuali Admin.
      productionMonth: d.productionMonth ?? undefined,
      groupingInsured: grouping(d.groupingInsured),
      premiumPaidDate: null,
      remarks: null,
      sponsorshipAmount: d.sponsorshipAmount,
      cashbackAmount: d.cashbackAmount,
      commissionExpenseAmount: d.commissionExpenseAmount,
      referralFeeAmount: d.referralFeeAmount,
      lchPremiumExpenseAmount: d.lchPremiumExpenseAmount,
    })
  }
  const created = inputs.length ? await createPolicies(inputs, userId) : []

  const newGroupings = [
    ...new Map(
      inputs
        .map((i) => i.groupingInsured ?? "")
        .filter((name) => name && !groupingName.has(name.toLowerCase()))
        .map((name) => [name.toLowerCase(), name])
    ).values(),
  ]
  if (newGroupings.length) {
    const taken = new Set(groupings.map((g) => g.code))
    await prisma.$transaction(async (tx) => {
      for (const name of newGroupings) {
        const code = groupingInsuredCode(name, taken)
        taken.add(code)
        const row = await tx.lookupValue.create({
          data: { lookupType: "grouping_insured", code, name, sortOrder: 0, isSystem: false, isActive: true },
        })
        await recordAudit(tx, {
          userId,
          entity: "lookup_values",
          entityId: row.id,
          action: "Create",
          after: row,
        })
      }
    })
  }
  return { created, skipped, newGroupings }
}
