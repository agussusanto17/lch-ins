"use server"

import { unstable_rethrow } from "next/navigation"

import { canSeeReportClaims } from "@/lib/access"
import type { ClaimStatisticsData } from "@/lib/claim-statistics"
import { lossRatioAccounts, type LossRatioReportData } from "@/lib/loss-ratio-report"
import type { RecapPolicy } from "@/lib/production-recap"
import { recapDataDenied, REPORTS, type ReportId } from "@/lib/report-catalog"
import { listClaimStatistics } from "@/lib/server/claim-statistics"
import { listLossRatioReport } from "@/lib/server/loss-ratio-report"
import { listProductionRecap, listRecapAccounts } from "@/lib/server/production-recap"
import { requireAccess } from "@/lib/server/session"

export interface ActionResponse<T = unknown> {
  ok: boolean
  data?: T
  error?: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Data rekap produksi format LCH, sumber Excel Rekap Produksi dan report Finance & Accounting.
 * `reportId` menentukan role yang boleh mengambilnya (`recapDataDenied`). PDF Rekap Produksi
 * disusun di server, jadi tidak lewat sini.
 */
export async function productionRecapAction(
  start: string,
  end: string,
  reportId: ReportId
): Promise<ActionResponse<RecapPolicy[]>> {
  try {
    const report = REPORTS.find((r) => r.id === reportId)
    const user = await requireAccess(report?.access ?? "/reports")
    const denied = recapDataDenied(report, user.roles)
    if (denied) return { ok: false, error: denied }
    if (!ISO_DATE.test(start) || !ISO_DATE.test(end) || start > end) {
      return { ok: false, error: "Periode rekap tidak valid." }
    }
    return { ok: true, data: await listProductionRecap(start, end) }
  } catch (err: unknown) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengambil rekap produksi."
    return { ok: false, error: message }
  }
}

/**
 * Daftar akun untuk pilihan Akun di dialog Rekap Produksi (Agus, 23 Desember 2026). Terbuka untuk
 * semua role yang melihat menu Report, karena PDF Rekap Produksi memuat semua akun.
 */
export async function recapAccountsAction(): Promise<ActionResponse<string[]>> {
  try {
    await requireAccess("/reports")
    return { ok: true, data: await listRecapAccounts() }
  } catch (err: unknown) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengambil daftar akun."
    return { ok: false, error: message }
  }
}

/**
 * Data Statistik Klaim per Status (MoM review Phase 1, poin 17). Role yang boleh sama dengan
 * bagian Klaim di Report Operational.
 */
export async function claimStatisticsAction(
  start: string,
  end: string
): Promise<ActionResponse<ClaimStatisticsData>> {
  try {
    const user = await requireAccess("/reports")
    if (!canSeeReportClaims(user.roles)) {
      return { ok: false, error: "Role Anda tidak bisa melihat data klaim di report." }
    }
    if (!ISO_DATE.test(start) || !ISO_DATE.test(end) || start > end) {
      return { ok: false, error: "Periode report tidak valid." }
    }
    return { ok: true, data: await listClaimStatistics(start, end) }
  } catch (err: unknown) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengambil data klaim."
    return { ok: false, error: message }
  }
}

/**
 * Data report loss ratio (template Team LCH, 20 November 2026): polis yang tahun polisnya mulai
 * di periode beserta klaimnya. Role yang boleh sama dengan bagian Klaim di Report Operational.
 * `attachment` menambah data lampiran Loss Ratio per Asuransi (Data Produksi dan Klaim).
 */
export async function lossRatioReportAction(
  start: string,
  end: string,
  attachment = false
): Promise<ActionResponse<LossRatioReportData>> {
  try {
    const user = await requireAccess("/reports")
    if (!canSeeReportClaims(user.roles)) {
      return { ok: false, error: "Role Anda tidak bisa melihat data klaim di report." }
    }
    if (!ISO_DATE.test(start) || !ISO_DATE.test(end) || start > end) {
      return { ok: false, error: "Periode report tidak valid." }
    }
    return { ok: true, data: await listLossRatioReport(start, end, { attachment }) }
  } catch (err: unknown) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengambil data loss ratio."
    return { ok: false, error: message }
  }
}

/** Daftar akun (grouping insured) untuk pilihan di dialog Loss Ratio Akun per Asuransi. */
export async function lossRatioAccountsAction(): Promise<ActionResponse<string[]>> {
  try {
    const user = await requireAccess("/reports")
    if (!canSeeReportClaims(user.roles)) {
      return { ok: false, error: "Role Anda tidak bisa melihat data klaim di report." }
    }
    return { ok: true, data: lossRatioAccounts(await listLossRatioReport("0001-01-01", "9999-12-31")) }
  } catch (err: unknown) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengambil daftar akun."
    return { ok: false, error: message }
  }
}
