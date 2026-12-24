import type { Metadata } from "next"

import { DashboardView } from "@/components/dashboard/dashboard-view"
import { canAccess } from "@/lib/access"
import { todayIso } from "@/lib/date"
import { seedInitialClaimsIfEmpty } from "@/lib/server/claims"
import { getDashboardSummary } from "@/lib/server/dashboard"
import { seedInitialSlipsIfEmpty } from "@/lib/server/placing-slips"
import { seedInitialPoliciesIfEmpty } from "@/lib/server/policies"
import { requireAccess } from "@/lib/server/session"

export const metadata: Metadata = { title: "Dashboard — LCH Insurance Brokers" }

export default async function DashboardPage() {
  const user = await requireAccess("/")
  // Dashboard halaman pertama yang dibuka, jadi data contoh lokal disiapkan di sini.
  await seedInitialPoliciesIfEmpty()
  await seedInitialSlipsIfEmpty()
  await seedInitialClaimsIfEmpty()

  // Tanpa menu Marketing, Renewal Notice tidak bisa dibuka, jadi daftar renewal-nya lengkap di sini.
  const allRenewals = !canAccess(user.roles, "/marketing")
  return <DashboardView summary={await getDashboardSummary(todayIso(), { allRenewals })} />
}
