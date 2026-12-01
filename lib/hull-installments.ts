/**
 * Rincian premi installment slip Marine Hull per section (Harry, 26 November 2026: "buat ada
 * rincian installment aja bro untuk premi"). Jadwal slip tetap disimpan sebagai persen dari premi
 * setelah diskon, supaya polis dan report memakai cara yang sama dengan slip lain. Dengan pola CI
 * Patria "H&M payable quarterly in advance, IV & War in advance", persen di editor berlaku untuk
 * H&M, sedangkan IV dan War masuk cicilan pertama. Periode 12 + 12 bulan: IV dan War tiap periode
 * polis masuk cicilan pertama periodenya (Agus, 1 Desember 2026).
 */
import { recalcSlip, roundCents, totalPremium } from "./calc"
import type { PlacingSlip, PremiumInstallment } from "./data/types"
import { daysBetween } from "./date"
import {
  hullPeriodPremiums,
  usesHullSchedule,
  type HullSchedule,
  type HullSection,
} from "./marine-hull"
import { installmentAmounts, slipInstallmentBase, slipInstallmentCharges } from "./premium-installments"

export interface HullInstallmentParts {
  /** Premi setelah diskon per section; diskon slip dibagi sesuai porsi premi. */
  net: Record<HullSection, number>
  /** Premi setelah diskon semua section, dasar persen yang disimpan. */
  total: number
  /** Admin cost dan stamp duty, masuk cicilan pertama. */
  charges: number
  /**
   * Periode polis: tanggal mulai dan porsi premi. Satu periode untuk polis 12 bulan atau kurang;
   * 12 + 12 bulan dua periode, masing-masing membayar IV & War di muka.
   */
  periods: { start: string | null; share: number }[]
}

export function hullInstallmentParts(slip: PlacingSlip): HullInstallmentParts | null {
  if (!usesHullSchedule(slip)) return null
  const gross = totalPremium(slip)
  const total = slipInstallmentBase(slip)
  const ratio = gross ? total / gross : 0
  const byPeriod = hullPeriodPremiums(slip, slip.hullSchedule)
  const sum = (section: HullSection) =>
    byPeriod.reduce((s, p) => s + p.premium[section], 0)
  const hm = roundCents(sum("hm") * ratio)
  const iv = roundCents(sum("iv") * ratio)
  // War menampung selisih pembulatan supaya jumlah ketiganya sama dengan premi setelah diskon.
  const war = roundCents(total - hm - iv)
  const grand = byPeriod.reduce((s, p) => s + p.total, 0)
  const periods = byPeriod.map((p) => ({
    start: p.period?.start ?? slip.inceptionDate ?? null,
    share: grand ? p.total / grand : 1 / byPeriod.length,
  }))
  return { net: { hm, iv, war }, total, charges: slipInstallmentCharges(slip), periods }
}

/**
 * Cicilan tempat IV & War tiap periode polis dibayar: periode pertama di cicilan 1, periode
 * berikutnya di cicilan dengan jatuh tempo terdekat ke tanggal mulai periodenya (jatuh tempo H−1
 * kuartal tetap kena). Tanpa jatuh tempo, menurut porsi periode dari jumlah cicilan.
 */
export function hullPeriodInstallmentRows(
  rows: readonly PremiumInstallment[],
  parts: HullInstallmentParts
): number[] {
  const n = rows.length
  let prev = 0
  let before = 0
  return parts.periods.map((p, k) => {
    if (k > 0) before += parts.periods[k - 1].share
    if (k === 0 || n === 0) return 0
    let best = -1
    let bestGap = Infinity
    for (let i = prev + 1; p.start && i < n; i++) {
      const due = rows[i].dueDate
      if (!due) continue
      const gap = Math.abs(daysBetween(p.start, due))
      if (gap < bestGap) {
        bestGap = gap
        best = i
      }
    }
    if (best < 0) best = Math.max(prev + 1, Math.round(n * before))
    prev = Math.min(best, n - 1)
    return prev
  })
}

/** Bagi satu nominal per periode menurut porsinya; periode terakhir menampung selisih pembulatan. */
function splitByPeriod(amount: number, parts: HullInstallmentParts) {
  let used = 0
  return parts.periods.map((p, k) => {
    if (k === parts.periods.length - 1) return roundCents(amount - used)
    const value = roundCents(amount * p.share)
    used = roundCents(used + value)
    return value
  })
}

/** Premi IV atau War per cicilan dengan pola di muka: tiap periode di cicilan awal periodenya. */
function advanceRows(
  rows: readonly PremiumInstallment[],
  parts: HullInstallmentParts,
  section: Exclude<HullSection, "hm">
) {
  const index = hullPeriodInstallmentRows(rows, parts)
  const amounts = splitByPeriod(parts.net[section], parts)
  const out = rows.map(() => 0)
  index.forEach((i, k) => {
    if (i < out.length) out[i] = roundCents(out[i] + amounts[k])
  })
  return out
}

/** Premi IV & War yang dibayar di muka per cicilan. */
export function hullAdvanceByRow(rows: readonly PremiumInstallment[], parts: HullInstallmentParts) {
  const iv = advanceRows(rows, parts, "iv")
  const war = advanceRows(rows, parts, "war")
  return iv.map((v, i) => roundCents(v + war[i]))
}

/** Pola IV & War di cicilan 1 berlaku bila dinyalakan dan premi H&M ada. */
export function usesIvWarInAdvance(slip: PlacingSlip, parts = hullInstallmentParts(slip)) {
  return Boolean(parts && slip.hullSchedule?.ivWarInAdvance && parts.net.hm > 0)
}

/** Persen tersimpan (dari premi total) menjadi persen dari H&M untuk editor cicilan. */
export function toHmInstallments(
  rows: readonly PremiumInstallment[] | undefined,
  parts: HullInstallmentParts
): PremiumInstallment[] {
  const list = rows ?? []
  const advance = hullAdvanceByRow(list, parts)
  return list.map((r, i) => ({
    ...r,
    pct: (((parts.total * r.pct) / 100 - advance[i]) / parts.net.hm) * 100,
  }))
}

/** Persen dari H&M di editor menjadi persen dari premi total yang disimpan. */
export function fromHmInstallments(
  rows: readonly PremiumInstallment[],
  parts: HullInstallmentParts
): PremiumInstallment[] {
  if (!parts.total) return rows.map((r) => ({ ...r }))
  const advance = hullAdvanceByRow(rows, parts)
  return rows.map((r, i) => ({
    ...r,
    pct: (((parts.net.hm * r.pct) / 100 + advance[i]) / parts.total) * 100,
  }))
}

export interface HullInstallmentRow {
  no: number
  dueDate: string | null
  hm: number
  iv: number
  war: number
  charges: number
  total: number
}

/**
 * Rincian tiap cicilan per section. Pola IV & War di muka: H&M dibagi persen H&M, IV dan War di
 * cicilan 1 (12 + 12 bulan: cicilan awal tiap periode polis). Tanpa pola itu, tiap section dibagi
 * dengan persen yang sama.
 */
export function hullInstallmentBreakdown(slip: PlacingSlip): HullInstallmentRow[] {
  const parts = hullInstallmentParts(slip)
  const rows = slip.premiumInstallments ?? []
  if (!parts || !rows.length) return []
  const advance = usesIvWarInAdvance(slip, parts)
  const split = (section: HullSection) =>
    advance && section !== "hm"
      ? advanceRows(rows, parts, section)
      : installmentAmounts(advance ? toHmInstallments(rows, parts) : rows, parts.net[section])
  const hm = split("hm")
  const iv = split("iv")
  const war = split("war")
  return rows.map((r, i) => {
    const charges = i === 0 ? parts.charges : 0
    return {
      no: r.no,
      dueDate: r.dueDate,
      hm: hm[i],
      iv: iv[i],
      war: war[i],
      charges,
      total: roundCents(hm[i] + iv[i] + war[i] + charges),
    }
  })
}

/**
 * Patch form saat jadwal kapal berubah. Dengan pola IV & War di cicilan 1, persen H&M tiap cicilan
 * dipertahankan dan persen tersimpan dihitung ulang dari premi baru, supaya H&M tetap terbagi sama
 * (misalnya 25% per kuartal) walau nilai kapal diubah setelah cicilan diisi.
 */
export function hullSchedulePatch(slip: PlacingSlip, schedule: HullSchedule): Partial<PlacingSlip> {
  const rows = slip.premiumInstallments ?? []
  const before = hullInstallmentParts(slip)
  if (!rows.length || !before || !usesIvWarInAdvance(slip, before)) return { hullSchedule: schedule }
  const next = recalcSlip({ ...slip, hullSchedule: schedule })
  const after = hullInstallmentParts(next)
  if (!after || !usesIvWarInAdvance(next, after)) return { hullSchedule: schedule }
  return {
    hullSchedule: schedule,
    premiumInstallments: fromHmInstallments(toHmInstallments(rows, before), after),
  }
}
