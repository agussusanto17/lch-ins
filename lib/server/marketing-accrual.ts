import "server-only"

import { FX } from "@/lib/calc"
import { Prisma } from "@/lib/generated/prisma/client"
import {
  ACCRUAL_ACCOUNT,
  accrualFormDrafts,
  recipientIdentity,
  type AccrualForm,
  type AccrualFormDraft,
} from "@/lib/marketing-accrual"
import { additionalDiscountLines } from "@/lib/production-recap"
import { prisma } from "@/lib/prisma"
import { listProductionRecap } from "@/lib/server/production-recap"
import { nextDocumentNumber } from "@/server/services/number-generator"

const formKey = (form: { month: string; recipientKey: string }) =>
  `${form.month}|${form.recipientKey}`

/**
 * Form accrual additional discount untuk polis yang bulan produksinya di periode (Harry dan Agus,
 * 22 Desember 2026). Form yang belum bernomor diberi nomor ACC-CBRF bulan accrualnya saat pertama
 * dibuka; nomor yang sudah ada tetap, walaupun isi form berubah karena data polisnya berubah.
 */
export async function listMarketingAccrualForms(
  start: string,
  end: string,
  userId: string
): Promise<AccrualForm[]> {
  const drafts = accrualFormDrafts(additionalDiscountLines(await listProductionRecap(start, end), FX))
  if (!drafts.length) return []

  const stored = await prisma.marketingAccrualForm.findMany({
    where: { account: ACCRUAL_ACCOUNT, month: { in: [...new Set(drafts.map((d) => d.month))] } },
    select: { month: true, recipientKey: true, formNo: true },
  })
  const numbers = new Map(stored.map((f) => [formKey(f), f.formNo]))

  const clientIds = [...new Set(drafts.flatMap((d) => (d.clientId ? [d.clientId] : [])))]
  const clients = clientIds.length
    ? await prisma.client.findMany({
        where: { id: { in: clientIds } },
        select: {
          id: true,
          npwp: true,
          idNumber: true,
          idType: { select: { code: true, name: true } },
        },
      })
    : []
  const identities = new Map(clients.map((c) => [c.id, recipientIdentity(c)]))

  // Berurutan, supaya nomor baru mengikuti urutan form di halaman.
  const forms: AccrualForm[] = []
  for (const draft of drafts) {
    const formNo = numbers.get(formKey(draft)) ?? (await createForm(draft, userId))
    forms.push({
      ...draft,
      formNo,
      recipientIdentity: draft.clientId ? (identities.get(draft.clientId) ?? null) : null,
    })
  }
  return forms
}

/** Nomor diambil di transaksi yang sama dengan penyimpanan form, jadi nomor tidak bolong. */
async function createForm(draft: AccrualFormDraft, userId: string): Promise<string> {
  try {
    return await prisma.$transaction(async (tx) => {
      // Nomor per bulan accrual, bukan bulan form dibuka: ACC-CBRF/2026/11/001 untuk November.
      const formNo = await nextDocumentNumber(tx, {
        code: "ACC",
        date: new Date(`${draft.month}-15T00:00:00Z`),
      })
      await tx.marketingAccrualForm.create({
        data: {
          formNo,
          month: draft.month,
          account: ACCRUAL_ACCOUNT,
          recipientKey: draft.recipientKey,
          createdById: userId,
        },
      })
      return formNo
    })
  } catch (err) {
    // Dibuka bersamaan oleh user lain: transaksi ini batal, pakai nomor yang sudah tersimpan.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.marketingAccrualForm.findUnique({
        where: {
          month_account_recipientKey: {
            month: draft.month,
            account: ACCRUAL_ACCOUNT,
            recipientKey: draft.recipientKey,
          },
        },
        select: { formNo: true },
      })
      if (existing) return existing.formNo
    }
    throw err
  }
}
