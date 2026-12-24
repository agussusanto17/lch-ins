import type { Policy } from "@/lib/data"
import { daysBetween } from "@/lib/date"

export const RENEWAL_PERIODS = ["30", "60", "90", "180"] as const
export const DEFAULT_RENEWAL_PERIOD = "90"
/** Jendela Renewal Mendatang di Dashboard; "Lihat semua" membuka Renewal Notice dengan periode ini. */
export const DASHBOARD_RENEWAL_PERIOD = "60"
export const MAX_RENEWAL_DAYS = Number(RENEWAL_PERIODS.at(-1))

/** Nilai periode dari URL bisa apa saja; yang di luar daftar jatuh ke default. */
export function parseRenewalPeriod(value: string | undefined) {
  return RENEWAL_PERIODS.find((p) => p === value) ?? DEFAULT_RENEWAL_PERIOD
}

/**
 * COB dari URL. Daftar COB ada di master data, jadi nilainya tidak dicocokkan
 * dengan daftar tetap; nilai yang tidak dikenal cukup menghasilkan tabel kosong.
 */
export function parseRenewalCob(value: string | undefined) {
  const cob = value?.trim()
  return cob ? cob.slice(0, 80) : "all"
}

/** Query filter yang dibawa bolak-balik antara layar Renewal Notice dan halaman cetak. */
export function renewalQuery(days: string, cob: string) {
  return new URLSearchParams({ days, cob }).toString()
}

/** Tab Renewal Notice dengan filternya, dari halaman cetak dan dari Dashboard. */
export function renewalBackHref(days: string, cob: string) {
  return `/marketing?tab=renewal&${renewalQuery(days, cob)}`
}

/**
 * Polis yang bisa diperpanjang: polis asal yang belum dibatalkan. Endorsement, pembatalan, dan
 * deklarasi MOP ikut polis induknya, tidak di-renew sendiri.
 */
export function isRenewable(p: Pick<Policy, "type" | "cancelled">) {
  return (
    p.type !== "Endorsement" &&
    p.type !== "Cancellation" &&
    p.type !== "Deklarasi" &&
    !p.cancelled
  )
}

/**
 * Polis yang berakhir dalam `days` hari ke depan, urut dari yang paling dekat, untuk Renewal Notice
 * dan halaman cetaknya. Dashboard dan topbar memakai syarat yang sama di database, lihat `renewalWhere`.
 */
export function renewalCandidates(
  policies: Policy[],
  today: string,
  days: number,
  cob: string
) {
  return policies
    .filter((p) => {
      if (!isRenewable(p)) return false
      if (cob !== "all" && p.cob !== cob) return false
      const d = daysBetween(today, p.expiryDate)
      return d >= 0 && d <= days
    })
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
}
