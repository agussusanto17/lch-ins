import { PageShell } from "@/components/layout/page-header"
import { FormOptionsBoundary } from "@/components/shared/form-options-boundary"
import { PolicyDatabase } from "@/components/policies/policy-database"
import { todayIso } from "@/lib/date"
import { EMPTY_POLICY_FILTER, parsePolicyFilter } from "@/lib/policy-filter"
import { listClientOptions } from "@/lib/server/clients"
import { listPlacingSlips } from "@/lib/server/placing-slips"
import { listPolicyFormOptions, seedInitialPoliciesIfEmpty } from "@/lib/server/policies"
import { getPolicyListRow, listPolicyPage } from "@/lib/server/policy-list"
import { listSlipUses } from "@/lib/server/policy-lookup"
import { requireAccess } from "@/lib/server/session"

export const metadata = { title: "Policy Database — LCH Insurance Brokers" }

export default async function PoliciesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAccess("/policies")
  const sp = await searchParams
  // Lebih dulu dari yang lain: ini dan listClientOptions sama-sama mengisi klien di database kosong.
  await seedInitialPoliciesIfEmpty()

  const linked = typeof sp.policy === "string" ? await getPolicyListRow(sp.policy) : null
  const filter = linked
    ? { ...EMPTY_POLICY_FILTER, search: linked.policyNo }
    : parsePolicyFilter(sp)
  const [list, clientOptions, formOptions, slips, slipUses] = await Promise.all([
    listPolicyPage(filter, todayIso()),
    listClientOptions(),
    listPolicyFormOptions(),
    listPlacingSlips(),
    listSlipUses(),
  ])

  return (
    <PageShell>
      <FormOptionsBoundary>
        <PolicyDatabase
          list={list}
          filter={filter}
          linked={linked}
          clientOptions={clientOptions}
          formOptions={formOptions}
          // Polis baru hanya dari placing slip; endorsement dan cancellation slip
          // tercatat sendiri saat Closed.
          slips={slips.filter(
            (s) =>
              (s.status === "Quoted" || s.status === "Closed") &&
              (!s.kind || s.kind === "Placing")
          )}
          slipUses={slipUses}
        />
      </FormOptionsBoundary>
    </PageShell>
  )
}
