/**
 * Ringkasan isi placing slip untuk audit trail, tersusun seperti dokumen slip. recordAudit hanya
 * menyimpan isian yang teksnya berbeda, jadi ringkasan sebelum dan sesudah harus dibentuk sama.
 */

import type { BenefitSchedule } from "@/lib/benefit-schedule"
import { slipSectionTitles } from "@/components/underwriting/slip-model"
import { totalPremium, totalSumInsured } from "@/lib/calc"
import type { PlacingSlip } from "@/lib/data/types"
import { money, num } from "@/lib/format"
import {
  HULL_FORMAT_LABELS,
  HULL_SECTION_LABELS,
  HULL_SECTIONS,
  hullSectionRate,
  hullSectionValue,
  type HullSchedule,
  type HullYearValues,
} from "@/lib/marine-hull"
import { installmentAuditLines } from "@/lib/premium-installments"
import { deductibleGroups, deductiblesByUnit } from "@/lib/slip-deductibles"
import { printedDetailRows } from "@/lib/slip-details"
import { isFloatingSumInsured, slipLocations } from "@/lib/slip-locations"

/** Judul klausul yang tersimpan di slip_clauses. */
export interface SlipClauseTitle {
  /** 0 tanpa section dan 2 Section 2 di slip ber-section; selain itu 1. */
  section: number
  title: string
  /** Judul kelompok di slip tanpa section, misalnya "Extensions". */
  groupTitle?: string | null
}

const bullet = (text: string) => `- ${text}`

/** Judul (bila ada) lalu satu butir per baris. */
function block(heading: string | null | undefined, items: string[]) {
  return heading ? [heading, ...items.map(bullet)] : items.map(bullet)
}

/**
 * Deductible seperti blok DEDUCTIBLE & CONDITIONS: judul unit bila berbeda per unit, judul
 * section, lalu satu butir per teks. Unit dipisah baris kosong.
 */
export function deductiblesText(slip: PlacingSlip) {
  return deductiblesByUnit(deductibleGroups(slip))
    .map(({ unit, groups }) =>
      [
        ...(unit ? [unit] : []),
        ...groups.flatMap((g) => block(g.heading, g.texts)),
      ].join("\n")
    )
    .join("\n\n")
}

/**
 * Judul klausul per kelompok, urut seperti CLAUSES di dokumen. Kelompok dipisah baris kosong
 * supaya kelompok tanpa judul tidak terbaca sebagai bagian kelompok di atasnya.
 */
export function clausesText(
  slip: Pick<PlacingSlip, "cob" | "usesSections">,
  clauses: readonly SlipClauseTitle[]
) {
  const titles = slipSectionTitles(slip)
  const of = (section: number) => clauses.filter((c) => c.section === section)
  const groups: { heading: string | null; rows: SlipClauseTitle[] }[] = []
  if (titles) {
    groups.push(
      { heading: null, rows: of(0) },
      { heading: titles[0], rows: of(1) },
      { heading: titles[1], rows: of(2) }
    )
  } else {
    for (const row of of(1)) {
      const heading = row.groupTitle?.trim() || null
      const group = groups.find((g) => g.heading === heading)
      if (group) group.rows.push(row)
      else groups.push({ heading, rows: [row] })
    }
  }
  return groups
    .filter((g) => g.rows.length > 0)
    .map((g) =>
      block(
        g.heading,
        g.rows.map((c) => c.title.trim())
      ).join("\n")
    )
    .join("\n\n")
}

/** Detail Tambahan yang tercetak di dokumen, satu baris "Label: isi". */
export function detailRowsText(rows: PlacingSlip["detailRows"]) {
  return printedDetailRows(rows)
    .map((r) => `${r.label}: ${r.value}`)
    .join("\n")
}

const text = (value: string | null | undefined) => value?.trim() ?? ""

/**
 * Isi slip yang dicatat audit trail saat slip diubah, satu teks per isian.
 * Total memakai mata uang slip, misalnya "IDR 1.250.000.000". Isian teks
 * dokumen ikut dicatat supaya perubahan seperti Risk Location atau Detail
 * Tambahan tidak tercatat sebagai Ubah tanpa rincian.
 */
export function slipAuditSummary(
  slip: PlacingSlip,
  clauses: readonly SlipClauseTitle[]
) {
  return {
    totalSumInsured: money(totalSumInsured(slip), slip.currency),
    totalPremium: money(totalPremium(slip), slip.currency),
    deductibles: deductiblesText(slip),
    specialConditions: text(slip.specialConditions),
    clauses: clausesText(slip, clauses),
    typeOfCover: text(slip.typeOfCover),
    typeOfCoverLabel: text(slip.typeOfCoverLabel),
    sourceId: slip.sourceId ?? null,
    insuredDescription: text(slip.insuredDescription),
    correspondenceAddress: text(slip.correspondenceAddress),
    periodLabel: text(slip.periodLabel),
    periodText: text(slip.periodText),
    periodEndText: text(slip.periodEndText),
    periodNote: text(slip.periodNote),
    detailRows: detailRowsText(slip.detailRows),
    occupation: text(slip.occupation),
    occupationLabel: text(slip.occupationLabel),
    riskLocation: text(slip.riskLocation),
    // Tertanggung per lokasi yang diisi, bernomor sesuai urutan lokasi (MoM poin 6).
    locationInsuredNames:
      slip.cob === "Property"
        ? slipLocations(slip)
            .map((l, i) => (l.insuredName?.trim() ? `${i + 1}. ${l.insuredName.trim()}` : ""))
            .filter(Boolean)
            .join("\n")
        : "",
    // Kosong berarti sum insured per lokasi; isinya keterangan yang dicetak, atau "Ya".
    floatingSumInsured: isFloatingSumInsured(slip)
      ? text(slip.floatingSumInsuredText) || "Ya"
      : "",
    constructionClass: text(slip.constructionClass),
    coverage: text(slip.coverage),
    interestSection1: text(slip.interestSection1),
    interestSection2: text(slip.interestSection2),
    deductibleIntro: text(slip.deductibleIntro),
    exclusions: text(slip.exclusions),
    // Urutan relasi wording form tidak dijamin database, jadi diurutkan.
    wordingForms: slip.wordingForms
      .map(text)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
      .join("\n"),
    discountPct: slip.discountPct,
    additionalDiscountPct: slip.additionalDiscountPct ?? 0,
    multiYearDepreciationPct: slip.multiYearDepreciationPct ?? 0,
    // Nilai casco manual per tahun polis MV multi tahun (Harry, 22 November 2026).
    multiYearValues: slip.interestItems
      .flatMap((it, i) =>
        (it.yearValues ?? []).map((v, y) =>
          v != null ? `Kendaraan ${i + 1} tahun ${y + 1}: ${money(v, slip.currency)}` : ""
        )
      )
      .filter(Boolean)
      .join("\n"),
    commissionShareSgPct: slip.commissionShareSgPct ?? 0,
    referralFeePct: slip.referralFeePct ?? 0,
    referralFeeAmount: slip.referralFeeAmount ?? 0,
    referralFeeRecipient: text(slip.referralFeeRecipient),
    premiumInstallments: installmentAuditLines(slip.premiumInstallments).join("\n"),
    hullSchedule: slip.hullSchedule ? hullAuditLines(slip.hullSchedule, slip.currency) : "",
    benefitSchedule: slip.benefitSchedule ? benefitAuditLines(slip.benefitSchedule) : "",
    healthPremium: slip.healthPremium
      ? slip.healthPremium.rows
          .map(
            (r) =>
              `${[r.product, r.plan, r.category].filter(Boolean).join(" · ")}: ${money(r.unitPremium || 0, slip.currency)}${
                r.loadingPct ? ` + loading ${num(r.loadingPct, 0, 2)}%` : ""
              } × ${r.count ?? 0}`
          )
          .join("\n")
      : "",
    adminCost: slip.adminCost,
    stampDuty: slip.stampDuty,
    subjectivity: text(slip.subjectivity),
    closingInstruction: text(slip.closingInstruction),
    coverNoteRemarks: text(slip.coverNoteRemarks),
  }
}

/** Tabel manfaat di audit: satu baris per manfaat dengan limit per kolom. */
function benefitAuditLines(schedule: BenefitSchedule) {
  return schedule.rows
    .map((r) =>
      [
        [r.no, r.benefit].filter(Boolean).join(" "),
        ...r.values.map((v, i) => (v ? `${schedule.columns[i] ?? ""}: ${v}` : "")),
      ]
        .filter(Boolean)
        .join(" · ")
    )
    .join("\n")
}

/** Jadwal kapal di audit: format, lalu nilai × rate per section per kapal. */
function hullAuditLines(schedule: HullSchedule, currency: string) {
  const sections = (v: HullYearValues) =>
    HULL_SECTIONS.filter((s) => hullSectionValue(v, s) > 0 || hullSectionRate(v, s) > 0)
      .map(
        (s) =>
          `${HULL_SECTION_LABELS[s]} ${money(hullSectionValue(v, s), currency)} × ${num(hullSectionRate(v, s), 0, 6)}%`
      )
      .join(", ")
  return [
    `Format ${HULL_FORMAT_LABELS[schedule.format]}${schedule.ivWarInAdvance ? ", IV & War dibayar di cicilan 1" : ""}`,
    ...schedule.vessels.map((v, i) => `${v.name.trim() || `Kapal ${i + 1}`}: ${sections(v) || "-"}`),
  ].join("\n")
}
