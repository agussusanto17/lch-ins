/**
 * Daftar report di menu Report (MoM review Phase 1, 17 November 2026, poin 16). Report dipilih,
 * parameternya diisi di dialog, lalu file Excel langsung terunduh. Report dengan `pdfPath` juga
 * bisa dibuka sebagai PDF. Report lain ditambahkan di sini setelah template dari Team LCH diterima.
 */

import { canDownloadFullRecap, canSeeReportClaims, canSeeReportFinance } from "./access"
import type { RecapScope } from "./production-recap"

export type ReportId =
  | "rekap-produksi"
  | "rekap-produksi-v2"
  | "statistik-klaim"
  | "produksi-ojk"
  | "loss-ratio-asuransi"
  | "loss-ratio-akun"
  | "reserve-basis"
  | "laporan-mom"
  | "form-accrual-marketing"

/**
 * Pilihan di dialog selain periode: asuransi (boleh semua), akun loss ratio (wajib), atau akun
 * rekap produksi (boleh semua).
 */
export type ReportParam = "insurer" | "account" | "recapAccount"

/**
 * Periode awal dialog: bulan berjalan, triwulan berjalan, lima tahun terakhir, atau awal tahun
 * sampai akhir bulan berjalan.
 */
export type ReportPeriodKind = "month" | "quarter" | "years" | "ytd"

export interface ReportDefinition {
  id: ReportId
  title: string
  description: string
  /** Kelompok di halaman Report. */
  division: string
  /**
   * Menu yang hak aksesnya menentukan siapa yang melihat report ini, sesuai matriks hak akses
   * LCH. Rekap Produksi mengikuti Report Operational, tempat tombolnya sebelumnya.
   */
  access: string
  /**
   * Report berisi data klaim: hanya role yang melihat bagian Klaim di Report Operational
   * (`canSeeReportClaims`), walaupun role lain punya akses menu.
   */
  claims?: boolean
  /**
   * Report keuangan: hanya role yang melihat kelompok Finance & Accounting
   * (`canSeeReportFinance`), walaupun role lain punya akses menu.
   */
  finance?: boolean
  /**
   * Excel rekap format lengkap: hanya role yang boleh mengunduhnya (`canDownloadFullRecap`). Role
   * lain mendapat `pdfView`, atau tidak melihat report ini bila `pdfView` kosong.
   */
  fullRecap?: boolean
  /** Nama dan keterangan report `fullRecap` untuk role yang hanya mendapat PDF-nya. */
  pdfView?: Pick<ReportDefinition, "title" | "description">
  /** Dasar tanggal parameter periode, ditulis di dialog. */
  dateBasis: string
  params?: readonly ReportParam[]
  /** Keterangan tambahan di bawah pilihan akun. */
  accountNote?: string
  /** Kosong berarti bulan berjalan. */
  defaultPeriod?: ReportPeriodKind
  /** Periode wajib dalam satu tahun kalender, karena dibandingkan dengan tahun sebelumnya. */
  sameYear?: boolean
  /**
   * Halaman cetak PDF report ini. Dialog menawarkan pilihan format Excel atau PDF, kecuali untuk
   * report `printOnly`. Periode dan akun dikirim sebagai query (lihat `reportPdfHref`).
   */
  pdfPath?: string
  /** Tanpa Excel: dialog langsung membuka halaman cetak `pdfPath`. */
  printOnly?: boolean
  /** Halaman cetaknya juga punya tombol Save Word (Form Accrual Marketing Expense). */
  word?: boolean
}

export const REPORTS: readonly ReportDefinition[] = [
  // Excel format lengkap hanya untuk role Report Lengkap. Role lain, termasuk Admin, melihat PDF
  // versi 2 dengan nama Rekap Produksi (Agus, 22 Desember 2026).
  {
    id: "rekap-produksi",
    title: "Rekap Produksi",
    description:
      "Format kolom LCH per polis, per asuransi, dan per unsur pendapatan (COMM, EF, margin), plus sheet Per Polis. Nilai dalam mata uang polis dan IDR. Bisa untuk satu akun.",
    division: "Produksi",
    access: "/reports",
    fullRecap: true,
    dateBasis: "bulan produksi (cut off tanggal 5 bulan berikutnya)",
    // Per akun seperti Loss Ratio Akun, untuk Excel dan PDF (Agus, 23 Desember 2026).
    params: ["recapAccount"],
  },
  // Versi 2 (Harry, 4 Desember 2026): EF MAG lewat nota manual atas nama polis lain.
  {
    id: "rekap-produksi-v2",
    title: "Rekap Produksi Versi 2",
    description:
      "Seperti Rekap Produksi, tetapi EF MAG ditulis sebagai komisi (COMM) atas nama Polis Nota EF MAG yang dipilih di Policy Database, dan EF asuransi lain sebagai O/I-SPONSORSHIP. Tanpa sheet Per Polis. Bisa untuk satu akun.",
    division: "Produksi",
    access: "/reports",
    fullRecap: true,
    dateBasis: "bulan produksi (cut off tanggal 5 bulan berikutnya)",
    params: ["recapAccount"],
    accountNote: "EF MAG ikut akun polis notanya.",
    // PDF per polis untuk dibaca dan dikirim (Harry dan Agus, 22 Desember 2026).
    pdfPath: "/reports/print/rekap-produksi-v2",
    pdfView: {
      title: "Rekap Produksi",
      description:
        "Per bulan produksi dan per polis: sum insured, premi gross, diskon, dan komisi dalam mata uang polis dan IDR. EF MAG ditulis sebagai komisi atas nama Polis Nota EF MAG yang dipilih di Policy Database. Bisa untuk satu akun.",
    },
  },
  {
    id: "statistik-klaim",
    title: "Statistik Klaim per Status",
    description:
      "Jumlah dan nilai klaim per status, per COB, per asuransi, dan per tahapan dokumen, beserta daftar klaim seperti register LCH.",
    division: "Klaim",
    access: "/reports",
    claims: true,
    dateBasis: "tanggal lapor klaim (tanggal kejadian bila tanggal lapor kosong)",
  },
  {
    id: "loss-ratio-asuransi",
    title: "Loss Ratio per Asuransi",
    description:
      "Per asuransi, per COB, per tahun polis: gross premium, net premium, klaim, dan rasio terhadap gross dan net, dengan lampiran data produksi dan klaim tahun terakhir, seperti Excel produksi dari asuransi.",
    division: "Klaim",
    access: "/reports",
    claims: true,
    dateBasis: "tanggal mulai tahun polis (polis Baru atau Renewal)",
    params: ["insurer"],
    defaultPeriod: "years",
  },
  {
    id: "loss-ratio-akun",
    title: "Loss Ratio Akun per Asuransi",
    description:
      "Satu akun (grouping insured) per tahun polis per asuransi: premi gross, BF, diskon, EF, net premium, klaim, dan loss ratio, beserta gabungan semua tahun.",
    division: "Klaim",
    access: "/reports",
    claims: true,
    dateBasis: "tanggal mulai tahun polis (polis Baru atau Renewal)",
    params: ["account"],
    defaultPeriod: "years",
  },
  {
    id: "reserve-basis",
    title: "Reserve Basis Bulanan",
    description:
      "Per insured per bulan: pendapatan (COMM, COMM via interco, EF, margin) dan kolom beban marketing untuk diisi, lalu reserve 40% pendapatan dikurangi beban.",
    division: "Finance & Accounting",
    access: "/reports",
    finance: true,
    dateBasis: "bulan produksi (cut off tanggal 5 bulan berikutnya)",
  },
  // Template Laporan MOM Team LCH (23 November 2026), untuk meeting bulanan dengan LCH Singapore.
  {
    id: "laporan-mom",
    title: "Laporan MOM",
    description:
      "Per bulan, tahun ini dibanding tahun lalu: pendapatan, beban, dan NET bisnis LCH Indonesia, serta brokerage MAG dan Others bisnis LCH Singapore.",
    division: "Finance & Accounting",
    access: "/reports",
    finance: true,
    dateBasis: "bulan produksi (cut off tanggal 5 bulan berikutnya), dibandingkan dengan bulan yang sama tahun sebelumnya",
    defaultPeriod: "ytd",
    sameYear: true,
  },
  // Template report Team LCH (20 November 2026).
  {
    id: "produksi-ojk",
    title: "Produksi OJK (LR 01 & LR 02)",
    description:
      "Laporan triwulanan OJK: jumlah polis, premi, dan pendapatan jasa keperantaraan per lini usaha, lokasi penempatan, dan penanggung.",
    division: "Finance & Accounting",
    access: "/reports",
    finance: true,
    dateBasis: "bulan produksi (cut off tanggal 5 bulan berikutnya)",
    defaultPeriod: "quarter",
  },
  // Memo internal per beban marketing, format form ACC-CBRF Team LCH (Harry, 22 Desember 2026).
  // Pengajunya Marketing, jadi tidak dibatasi ke role Finance & Accounting.
  {
    id: "form-accrual-marketing",
    title: "Form Accrual Marketing Expense",
    description:
      "Form Pengajuan Accrual Cashback / Referral Fee per bulan, per akun beban (additional discount beban LCH, cashback, premi beban LCH, referral fee, beban komisi), dan per penerima. Nilainya sama dengan kolom MARKETING EXP Laporan MOM dan Reserve Basis.",
    division: "Marketing",
    access: "/reports",
    dateBasis: "bulan produksi (cut off tanggal 5 bulan berikutnya)",
    pdfPath: "/reports/print/form-accrual-marketing",
    printOnly: true,
    word: true,
  },
]

export interface ReportGroup {
  division: string
  reports: ReportDefinition[]
}

/**
 * Report seperti yang dilihat role ini; null bila tidak boleh dilihat. Akses menunya (`access`)
 * diperiksa terpisah.
 */
export function reportForRoles(
  report: ReportDefinition,
  roles: readonly string[]
): ReportDefinition | null {
  if (report.claims && !canSeeReportClaims([...roles])) return null
  if (report.finance && !canSeeReportFinance([...roles])) return null
  if (report.fullRecap && !canDownloadFullRecap([...roles])) {
    return report.pdfView ? { ...report, ...report.pdfView, printOnly: true } : null
  }
  return report
}

/**
 * Alasan data rekap produksi ditolak untuk report dan role ini; null bila boleh diambil. Data itu
 * memuat semua kolom Excel lengkap, jadi hanya untuk report yang menyusun Excel darinya.
 */
export function recapDataDenied(
  report: ReportDefinition | undefined,
  roles: readonly string[]
): string | null {
  if (report?.fullRecap) {
    return canDownloadFullRecap([...roles])
      ? null
      : "Role Anda tidak bisa mengunduh Excel Rekap Produksi."
  }
  if (report?.finance) {
    return canSeeReportFinance([...roles])
      ? null
      : "Role Anda tidak bisa melihat report Finance & Accounting."
  }
  return "Jenis report tidak dikenal."
}

/** Report yang boleh dilihat role, dikelompokkan per divisi dengan urutan daftar. */
export function visibleReports(
  canAccess: (path: string) => boolean,
  roles: readonly string[]
): ReportGroup[] {
  const groups = new Map<string, ReportDefinition[]>()
  for (const definition of REPORTS) {
    const report = canAccess(definition.access) ? reportForRoles(definition, roles) : null
    if (!report) continue
    groups.set(report.division, [...(groups.get(report.division) ?? []), report])
  }
  return [...groups].map(([division, reports]) => ({ division, reports }))
}

/**
 * Periode awal dialog. Bulan berjalan: tanggal 1 sampai akhir bulan. Triwulan berjalan untuk
 * laporan OJK. Lima tahun terakhir untuk loss ratio: 1 Januari lima tahun lalu sampai hari ini.
 * Awal tahun untuk Laporan MOM: 1 Januari sampai akhir bulan berjalan.
 */
export function defaultReportPeriod(
  today: string,
  kind: ReportPeriodKind = "month"
): { start: string; end: string } {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  if (kind === "years") return { start: `${year - 5}-01-01`, end: today }
  const first =
    kind === "quarter" ? Math.floor((month - 1) / 3) * 3 + 1 : kind === "ytd" ? 1 : month
  const last = kind === "quarter" ? first + 2 : month
  const lastDay = new Date(Date.UTC(year, last, 0)).getUTCDate()
  const mm = (m: number) => String(m).padStart(2, "0")
  return { start: `${year}-${mm(first)}-01`, end: `${year}-${mm(last)}-${String(lastDay).padStart(2, "0")}` }
}

/**
 * Alamat halaman cetak PDF report untuk periode dan akun yang dipilih (akun kosong = semua akun);
 * null bila report tanpa PDF.
 */
export function reportPdfHref(
  report: Pick<ReportDefinition, "pdfPath">,
  start: string,
  end: string,
  account?: string | null
): string | null {
  if (!report.pdfPath) return null
  return `${report.pdfPath}?${new URLSearchParams({ start, end, ...(account ? { account } : {}) })}`
}

/** Nama file dari teks bebas, misalnya nama akun. */
export const fileSlug = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "akun"

/** Nama file Rekap Produksi tanpa ekstensi, sama untuk Excel dan PDF. */
export const recapFileName = (name: string, { start, end, account }: RecapScope) =>
  `${name}${account ? `-${fileSlug(account)}` : ""}-${start}-sd-${end}`

/** Pesan kesalahan periode; null bila periodenya bisa dipakai. */
export function reportPeriodError(
  start: string,
  end: string,
  options: { sameYear?: boolean } = {}
): string | null {
  const iso = /^\d{4}-\d{2}-\d{2}$/
  if (!iso.test(start) || !iso.test(end)) return "Isi tanggal mulai dan tanggal akhir."
  if (start > end) return "Tanggal mulai tidak boleh setelah tanggal akhir."
  if (options.sameYear && start.slice(0, 4) !== end.slice(0, 4)) {
    return "Tanggal mulai dan tanggal akhir harus di tahun yang sama, karena laporan dibandingkan dengan tahun sebelumnya."
  }
  return null
}
