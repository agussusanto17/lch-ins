"use client"

import Link from "next/link"
import {
  ArrowRight,
  CalendarClock,
  FilePlus2,
  ShieldCheck,
  TrendingUp,
  TriangleAlert,
  Users,
} from "lucide-react"

import { usePermission } from "@/components/auth/permission-provider"
import { CobChart } from "@/components/dashboard/cob-chart"
import { ProductionChart } from "@/components/dashboard/production-chart"
import { PageHeader, PageShell } from "@/components/layout/page-header"
import { SectionCard } from "@/components/shared/section-card"
import { StatCard } from "@/components/shared/stat-card"
import { ToneBadge } from "@/components/shared/status-badge"
import { useToday } from "@/components/layout/today-provider"
import { Button } from "@/components/ui/button"
import { monthlyProduction } from "@/lib/data"
import { daysBetween, yearMonth } from "@/lib/date"
import { compactMoney, dateShort, monthLabel, num, rupiah } from "@/lib/format"
import { DASHBOARD_RENEWAL_PERIOD, renewalBackHref } from "@/lib/renewal"
import type { DashboardSummary } from "@/lib/server/dashboard"

const QUICK_LINKS = [
  {
    title: "Database Klien",
    desc: "Kelola data klien & renewal notice",
    href: "/marketing",
    icon: Users,
  },
  {
    title: "Buat Placing Slip",
    desc: "Mulai placing slip baru",
    href: "/placement/new",
    icon: FilePlus2,
  },
  {
    title: "Policy Database",
    desc: "Kelola polis asuransi",
    href: "/policies",
    icon: ShieldCheck,
  },
  {
    title: "Input Klaim",
    desc: "Catat klaim baru",
    href: "/claims",
    icon: TriangleAlert,
  },
  {
    title: "Report Operational",
    desc: "Laporan produksi & klaim",
    href: "/reports",
    icon: TrendingUp,
  },
]

const EMPTY_SUMMARY: DashboardSummary = {
  clients: 0,
  activeClients: 0,
  newClients: 0,
  draftSlips: 0,
  openClaims: 0,
  claimOutstanding: 0,
  activePolicies: 0,
  newPoliciesYtd: 0,
  premium: 0,
  brokerage: 0,
  monthly: monthlyProduction([], 0),
  cob: [],
  renewals: [],
  renewalCount: 0,
}

export function DashboardView({ summary }: { summary: DashboardSummary | null }) {
  const today = useToday()
  const { canAccess } = usePermission()
  // Akses Cepat hanya menampilkan menu yang boleh dibuka role pengguna.
  const quickLinks = QUICK_LINKS.filter((q) => canAccess(q.href))
  const s = summary ?? EMPTY_SUMMARY
  const { year, month } = yearMonth(today)

  return (
    <PageShell>
      <PageHeader
        title="Dashboard"
        description={`Ringkasan operasional PT. LCH Insurance Brokers — periode ${monthLabel(month - 1, year)}`}
        actions={
          <Button
            render={<Link href="/placement/new" />}
            nativeButton={false}
          >
            <FilePlus2 data-icon="inline-start" />
            Buat Placing Slip
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Klien"
          value={num(s.clients)}
          sub={`${num(s.activeClients)} aktif`}
          icon={Users}
          trend={
            s.newClients
              ? { value: `+${num(s.newClients)} bulan ini`, direction: "up" }
              : undefined
          }
        />
        <StatCard
          label="Polis Aktif"
          value={num(s.activePolicies)}
          sub={`${num(s.draftSlips)} slip masih draft`}
          icon={ShieldCheck}
          trend={
            s.newPoliciesYtd
              ? { value: `+${num(s.newPoliciesYtd)} polis baru YTD`, direction: "up" }
              : undefined
          }
        />
        <StatCard
          label="Klaim Terbuka"
          value={num(s.openClaims)}
          sub={`Outstanding Rp ${compactMoney(s.claimOutstanding)}`}
          icon={TriangleAlert}
        />
        {/* Brokerage jadi angka utama, premium keterangannya (MoM review Phase 1, 17 November 2026). */}
        <StatCard
          label="Total Brokerage"
          value={`Rp ${compactMoney(s.brokerage)}`}
          sub={`Gross Premium Rp ${compactMoney(s.premium)}`}
          icon={TrendingUp}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <SectionCard
          title={`Produksi Bulanan ${year}`}
          description="Premium & brokerage dalam juta IDR, menurut bulan mulai polis"
          contentClassName="px-2"
        >
          <ProductionChart data={s.monthly} />
          <div className="mt-2 flex justify-center gap-6 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--chart-1)]" />{" "}
              Premium
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--chart-2)]" />{" "}
              Brokerage
            </span>
          </div>
        </SectionCard>

        <SectionCard
          title="Class of Business"
          description="Porsi premium portofolio aktif"
        >
          <CobChart data={s.cob} />
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <CalendarClock className="size-4 text-primary" />
              Renewal Mendatang ({DASHBOARD_RENEWAL_PERIOD} Hari)
            </span>
          }
          action={
            canAccess("/marketing") ? (
              <Button
                variant="ghost"
                size="sm"
                render={<Link href={renewalBackHref(DASHBOARD_RENEWAL_PERIOD, "all")} />}
                nativeButton={false}
              >
                Lihat semua
                <ArrowRight data-icon="inline-end" />
              </Button>
            ) : null
          }
          contentClassName="flex flex-col gap-1"
        >
          {s.renewals.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Tidak ada renewal mendatang
            </p>
          ) : (
            s.renewals.map((p) => {
              const days = daysBetween(today, p.expiryDate)
              return (
                <div
                  key={p.id}
                  className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/60"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {p.insuredName}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {p.cob} · {p.policyNo}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-sm font-medium">
                      {rupiah(p.premium)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {dateShort(p.expiryDate)}
                    </p>
                  </div>
                  <ToneBadge
                    tone={days <= 30 ? "warning" : "info"}
                    className="w-[62px] justify-center"
                  >
                    {days} hari
                  </ToneBadge>
                </div>
              )
            })
          )}
          {s.renewalCount > s.renewals.length ? (
            <p className="pt-2 text-xs text-muted-foreground">
              {`${s.renewals.length} terdekat dari ${num(s.renewalCount)} polis.`}
            </p>
          ) : null}
        </SectionCard>

        <SectionCard title="Akses Cepat" contentClassName="flex flex-col gap-1">
          {quickLinks.map((q) => (
            <Link
              key={q.href}
              href={q.href}
              className="group -mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/60"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/8 text-primary">
                <q.icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {q.title}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {q.desc}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </SectionCard>
      </div>
    </PageShell>
  )
}
