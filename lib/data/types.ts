import type { BenefitSchedule } from "../benefit-schedule"
import type { HealthPremium } from "../health-premium"
import type { HullSchedule } from "../marine-hull"

/** Nama COB yang dipakai data contoh dan logika khusus (Property, Motor Vehicle). */
export type KnownClassOfBusiness =
  | "Property"
  | "Motor Vehicle"
  | "Marine Cargo"
  | "Engineering"
  | "Liability"
  | "Personal Accident"
  | "Surety Bond"
  | "Terrorism"

/**
 * Class of business. Daftar pilihannya dari master data, jadi COB baru yang
 * ditambah LCH juga sah; tipe ini tetap menyarankan nama yang dikenal.
 */
export type ClassOfBusiness = KnownClassOfBusiness | (string & {})

/** Jenis slip di menu Placement (Harry, 11 November 2026). */
export type SlipKind = "Placing" | "Endorsement" | "Cancellation"

/** Satu baris perhitungan endorsement: nilai × rate = premi setahun. */
export interface EndorsementCalcLine {
  label: string
  /** Nilai yang dikalikan rate; kosong untuk premi flat. */
  basis: number | null
  rate: number | null
  /** Satuan rate: "%" atau "‰". */
  unit: string
  /** Premi setahun baris ini, sebelum prorata. */
  premium: number
}

/** Kondisi pertanggungan slip pada satu waktu, dasar perhitungan endorsement. */
export interface EndorsementCalc {
  lines: EndorsementCalcLine[]
  sumInsured: number
  premium: number
}

/** Cancelled dipakai untuk slip bernomor yang dibatalkan, supaya nomor tidak bolong. */
export type SlipStatus =
  "Draft" | "Released" | "Quoted" | "Closed" | "Cancelled"
/**
 * Dihitung, tidak disimpan: dari tanggal berakhir polis (PRD A-17), atau
 * Cancelled bila polis sudah punya record Cancellation.
 */
export type PolicyStatus = "Active" | "Expiring" | "Expired" | "Cancelled"
/**
 * Deklarasi: satu pengiriman di bawah polis open cover (MOP), dengan nomor sertifikat dan premi
 * sendiri; polis induknya polis MOP dari Closing Instruction (Agus, 16 November 2026).
 */
export type PolicyType = "Baru" | "Renewal" | "Endorsement" | "Cancellation" | "Deklarasi"
/**
 * Bagian placing slip yang masing-masing terbit sebagai polis: PAR + EQVET, atau periode polis
 * slip Marine Hull lebih dari 12 bulan ("Y1" periode pertama, "Y2" kedua, dst.).
 */
export type SlipPart = "PAR" | "EQVET" | `Y${number}`
/**
 * Status siklus hidup klaim sesuai ERD (lookup claim_status). Tahapan
 * dokumennya dicatat terpisah di ClaimStage.
 */
export type ClaimStatus =
  | "Outstanding"
  | "Partial Settle"
  | "Settled"
  | "Closed"
  | "Rejected"

/**
 * Tahapan dokumen dan proses klaim, berjalan sendiri di samping status. Nama
 * dari Master Data (lookup claim_stage), jadi LCH bisa menambah tahapan.
 */
export type ClaimStage = string
/** Status klien dari Master Data (lookup client_status), misalnya Active. */
export type ClientStatus = string
export type ClientType = "Korporasi" | "Perorangan"
/** Cabang LCH yang melayani klien (MoM review Phase 1, 17 November 2026). */
export type ClientBranch = "Jakarta" | "Singapore"

/** Satu klien bisa punya beberapa alamat, misalnya alamat perusahaan dan korespondensi. */
export interface ClientAddress {
  id: string
  /** Jenis alamat dari daftar pilihan address_type. */
  label: string
  value: string
  phone?: string
  isPrimary?: boolean
}

/** Berkas KYC yang diupload, misalnya copy KTP atau NPWP. */
export interface ClientDocument {
  id: string
  type: string
  fileName: string
  uploadedAt: string
  /**
   * Alamat untuk membuka isi berkas dari server. Kosong untuk data contoh dan
   * berkas dari masa prototipe yang isinya tidak pernah terunggah.
   */
  url?: string
  /** Id isi berkas yang baru diunggah dari form, belum tertaut ke klien. */
  fileId?: string
}

/** Data klien mengikuti form KYC LCH (ERD tabel clients). */
export interface Client {
  id: string
  clientType: ClientType
  /** Nama lengkap (perorangan) atau nama perusahaan (korporasi). */
  name: string
  npwp: string
  /** Perorangan: jenis dan nomor identitas tertanggung. */
  idType?: string
  idNumber?: string
  birthPlace?: string
  birthDate?: string
  /** Korporasi: PIC perusahaan beserta nomor KTP-nya. */
  contactPerson: string
  contactPersonIdNumber?: string
  email: string
  phone: string
  incomeSource?: string
  insurancePurpose?: string
  insurancePurposeNote?: string
  kycDate?: string
  /**
   * COB utama lama. Tidak lagi diisi di form sejak 18 November 2026; masih dipakai sebagai COB
   * awal SPPA dan slip dari klien, dengan default Property.
   */
  cob: ClassOfBusiness
  /** Occupation / bisnis utama (lookup business_line), menggantikan COB utama. */
  businessLine?: string
  /** Grup tertanggung (lookup grouping_insured), isian awal Grouping Insured di polis klien. */
  groupingInsured?: string
  /** Klien lama dan perorangan: Jakarta. */
  branch?: ClientBranch
  /** Klien program SPIL, untuk kolom spil/non spil di Rekap Produksi. Ditandai LCH sendiri. */
  spilProgram?: boolean
  status: ClientStatus
  addresses: ClientAddress[]
  documents: ClientDocument[]
  notes?: string
  createdAt: string
}

export type SppaStatus = "Draft" | "Submitted"

/** Surat Permintaan Penutupan Asuransi yang diisi Marketing per klien (PRD A-07). */
export interface Sppa {
  id: string
  clientId: string
  cob: ClassOfBusiness
  typeOfCover: string
  insuredName: string
  riskLocation: string
  occupation?: string
  currency: string
  sumInsured: number
  periodStart: string | null
  periodEnd: string | null
  /** Isian khusus per COB, disimpan sebagai jsonb sampai form SPPA LCH final. */
  answers: Record<string, string>
  /** Motor Vehicle: merek dan tipe dari master data. Nama hanya untuk tampilan. */
  vehicleBrandId?: string | null
  vehicleTypeId?: string | null
  vehicleBrandName?: string | null
  vehicleTypeName?: string | null
  status: SppaStatus
  createdAt: string
  updatedAt: string
}

export interface VehicleTypeOption {
  id: string
  name: string
  isActive: boolean
}

export interface VehicleBrandOption {
  id: string
  name: string
  isActive: boolean
  types: VehicleTypeOption[]
}

export interface LineItem {
  id: string
  description: string
  amount: number
  /**
   * Nilai yang hanya limit (misalnya limit any one carrying CIT atau limit TPL), tidak ikut
   * TSI dan premi. Hanya COB selain Property dan Motor Vehicle.
   */
  limitOnly?: boolean
  /**
   * Section objek Interest di slip ber-section (CAR, EAR): 2 = Third Party
   * Liability. Kosong berarti Section 1 Material Damage.
   */
  section?: 1 | 2
  /** Baris Interest slip Motor Vehicle: merek dan tipe dari master data. */
  vehicleBrandId?: string | null
  vehicleTypeId?: string | null
  vehicleBrandName?: string | null
  vehicleTypeName?: string | null
  /** Rincian terstruktur kendaraan bermotor (SE OJK KBM) */
  licensePlate?: string | null
  chassisNumber?: string | null
  engineNumber?: string | null
  year?: number | string | null
  color?: string | null
  vehicleModel?: string | null
  /** Lokasi slip Property untuk baris sum insured Section 1 dan 2. */
  locationId?: string | null
  /**
   * Polis Motor Vehicle multi tahun: nilai casco yang diisi manual per tahun polis (Harry, 22
   * November 2026). Indeks 0 = tahun pertama (selalu nilai kendaraan), indeks 1 = tahun kedua,
   * dst.; kosong berarti mengikuti penyusutan dari nilai tahun sebelumnya.
   */
  yearValues?: (number | null)[]
}

export interface RateLine {
  id: string
  label: string
  rate: number | null
  premium: number
  /**
   * Premi flat: premi diisi langsung dan rate kosong, misalnya Liability atau
   * MB (contoh slip LCH). Hanya COB selain Property dan Motor Vehicle.
   */
  flatPremium?: boolean
  basis?: string
  /** Batas bawah dan atas tarif OJK yang berlaku saat rate diisi. */
  min?: number | null
  max?: number | null
  boundSource?: string
  /**
   * Persentase loss limit baris rate Property: premi = sum insured × rate ×
   * persentase. Kosong berarti full value (100%).
   */
  lossLimitPct?: number | null
  /** Deductible untuk cover ini, teks bebas, paling banyak MAX_DEDUCTIBLES. */
  deductibles?: string[]
  /** Lokasi slip Property untuk baris rate. TPL, PA, dan COB lain kosong. */
  locationId?: string | null
  /**
   * Baris Interest pemilik baris rate, TPL, atau PA: kendaraan di Motor Vehicle, objek di COB
   * lain selain Property. Namanya `vehicleId` karena mula-mula dipakai untuk kendaraan.
   */
  vehicleId?: string | null
}

/**
 * Lokasi risiko slip Property dengan okupasi, kelas konstruksi, sum insured, dan rate sendiri;
 * baris sum insured dan rate menunjuk lokasinya lewat `locationId` (Harry, 5 November 2026).
 */
export interface SlipLocation {
  id: string
  riskLocation: string
  /** Nama tertanggung lokasi ini; kosong berarti sama dengan tertanggung slip. */
  insuredName?: string
  /** Okupasi OJK "kode - nama", seperti `PlacingSlip.occupation`. */
  occupation?: string
  /** Nama okupasi di dokumen, tanpa kode. Kosong berarti nama OJK. */
  occupationLabel?: string
  /** Kode kelas konstruksi: K1, K2, atau K3. */
  constructionClass?: string
}

/** Batas isian deductible per cover (permintaan 4 November 2026). */
export const MAX_DEDUCTIBLES = 5

export const RATE_EXCEPTION_REASONS = [
  "Potongan sesuai nilai pertanggungan",
  "Perluasan jaminan",
] as const
export type RateExceptionReason = (typeof RATE_EXCEPTION_REASONS)[number]

/** Alasan rate di luar batas OJK, wajib dicatat sebelum release (PRD A-11). */
export interface RateException {
  reason: RateExceptionReason
  note: string
}

export interface SecurityPanelRow {
  id: string
  insurer: string
  share: number
  role: "As Leader" | "As Member"
  /**
   * Additional fee (%) dari premi bagian asuransi ini, diisi saat closing
   * (Harry, 12 November 2026). Kosong sama dengan 0.
   */
  additionalFeePct?: number
  /**
   * Additional fee asuransi ini sudah termasuk PPN 2,2%. Status PPN tiap
   * asuransi bisa berbeda (Harry, 12 November 2026).
   */
  additionalFeeIncludeVat?: boolean
  /**
   * Kode Sub akun EF asuransi dari Master Data, misalnya `ef_mag`; EF incl. VAT
   * asuransi EF (MAG) dihitung seperti produksi MAG (lihat `magCommissionVat`).
   */
  feeSubAccountCode?: string | null
}

/**
 * Rate open cover per kategori: persen dari nilai deklarasi (MOP dry 0,075%)
 * atau tarif per unit (container 20 ft IDR 150.000 per container).
 */
export interface OpenCoverRate {
  id: string
  /** Kategori yang dicetak, misalnya "DRY SHIPMENT" atau "40 FT - Iron/Scrap". */
  label: string
  basis: "percent" | "per_unit"
  /** Persen untuk basis percent, nominal mata uang slip untuk per_unit. */
  rate: number | null
  /** Satuan untuk per_unit, misalnya "container". */
  unit?: string
}

/** Lampiran placing slip, misalnya vessel schedule atau daftar unit. */
export interface SlipAttachment {
  id: string
  fileName: string
  /** Keterangan yang dicetak; kosong memakai nama file. */
  description?: string
  /** Alamat untuk membuka atau mengunduh isinya. */
  url?: string
  sizeBytes: number
  /** Isi lampiran ikut tercetak di halaman akhir dokumen slip. */
  printContent?: boolean
  uploadedAt: string
}

/**
 * Satu peserta PA grup: data per orang yang dicetak di lampiran slip dan
 * nantinya dipakai klaim dan endorsement tambah/kurang peserta.
 */
export interface SlipParticipant {
  id: string
  name: string
  /** NIK atau nomor paspor. */
  idNumber?: string
  /** Tanggal lahir, YYYY-MM-DD. */
  birthDate?: string | null
  gender?: string
  position?: string
  /** Level jabatan atau plan, misalnya Middle Manager. */
  level?: string
  workLocation?: string
  sumInsured: number
  beneficiary?: string
  /** Hubungan peserta Health dengan karyawan, misalnya Karyawan, Istri, Anak. */
  relationship?: string
}

/** Satu baris Detail tambahan slip, dicetak "label : value" di tabel detail. */
export interface SlipDetailRow {
  label: string
  value: string
}

export interface PlacingSlip {
  id: string
  slipNo: string | null
  seq: number
  cob: ClassOfBusiness
  typeOfCover: string
  /**
   * Type of cover kedua slip Property (Earthquake), di bawah yang pertama.
   * Dicetak sebagai baris kedua Type of Cover dan dipakai polis EQVET.
   */
  typeOfCover2?: string
  /**
   * Nama type of cover yang dicetak bila berbeda dari master, misalnya "PROPERTY ALL RISKS +
   * RIOTS, STRIKES, ... INSURANCE." seperti CI LCH. Kosong berarti nama master.
   */
  typeOfCoverLabel?: string
  typeOfCover2Label?: string
  coverCode: string | null
  /** Klien asal tertanggung. Null bila nama diketik manual (data lama). */
  clientId: string | null
  /**
   * Source: entitas LCH yang menempatkan bisnis. Kosong berarti mengikuti cabang klien
   * (MoM review Phase 1, 17 November 2026).
   */
  sourceId?: string | null
  /** SPPA sumber data slip, bila slip dibuat dari SPPA. */
  sppaId?: string | null
  /** Disalin dari klien saat dipilih, jadi perubahan data klien tidak mengubah slip. */
  insuredName: string
  correspondenceAddress: string
  currency: string
  status: SlipStatus
  periodTba: boolean
  inceptionDate: string | null
  expiryDate: string | null
  /**
   * Uraian tertanggung yang dicetak di bawah Insured Name dengan huruf asli,
   * misalnya daftar pihak a), b), c) di CI CGL LCH.
   */
  insuredDescription?: string
  /** Keterangan di bawah periode asuransi di dokumen, seperti CI LCH. */
  periodNote?: string
  /**
   * Label periode di dokumen, misalnya "Date of Tournament"; kosong berarti "Period of
   * Insurance". Nilai awalnya dari type of cover di Master Data.
   */
  periodLabel?: string
  /**
   * Teks periode di dokumen pengganti tanggal dan keterangannya, misalnya ETD single shipment
   * atau periode proyek T.B.A. Tanggal tetap disimpan untuk polis.
   */
  periodText?: string
  /**
   * Teks pengganti tanggal akhir di dokumen, misalnya "until final destination". Tanggal akhir
   * tetap disimpan untuk polis; nilai awalnya dari type of cover di Master Data.
   */
  periodEndText?: string
  /**
   * Detail tambahan di tabel detail dokumen setelah baris bawaan, misalnya Retroactive Date
   * atau Voyage. Label bawaannya dari type of cover di Master Data.
   */
  detailRows?: SlipDetailRow[]
  /**
   * Slip COB selain Property dan Motor Vehicle yang dibagi Section 1 (MD) dan Section 2 (TPL),
   * seperti CAR dan EAR. Nilai awalnya dari type of cover di Master Data.
   */
  usesSections?: boolean
  occupation?: string
  /** Nama okupasi di dokumen slip ini, tanpa kode. Kosong berarti nama OJK. */
  occupationLabel?: string
  riskLocation?: string
  /**
   * Lokasi risiko slip Property, minimal satu. Okupasi dan kelas konstruksi slip dari lokasi
   * pertama; risk location memuat semua alamat bernomor bila lokasinya lebih dari satu.
   */
  locations?: SlipLocation[]
  /**
   * Floating sum insured Property: sum insured, rate, dan deductible diisi sekali untuk semua
   * lokasi (MoM review Phase 1, poin 5). Baris sum insured dan rate menempel di lokasi pertama.
   */
  floatingSumInsured?: boolean
  /** Keterangan sebelum nilai Total Sum Insured di dokumen, misalnya "On Floating Stock". */
  floatingSumInsuredText?: string
  wordingForms: string[]
  coverage?: string
  constructionClass?: string
  indemnityPeriod?: string
  interestSection1?: string
  interestSection2?: string
  interestItems: LineItem[]
  sumInsuredSection1: LineItem[]
  sumInsuredSection2: LineItem[]
  specialConditions?: string
  /** Kalimat di atas daftar deductible, dicetak apa adanya kalau diisi. */
  deductibleIntro?: string
  /**
   * Exclusion slip, satu per baris dengan nomor a) atau 1) yang diketik
   * sendiri. Dicetak sebagai blok EXCLUSIONS setelah CLAUSES.
   */
  exclusions?: string
  clauseIds: string[]
  /**
   * Judul dan wording klausula yang diedit khusus slip ini, dikunci per id
   * klausula. Master clause tidak ikut berubah.
   */
  clauseOverrides?: Record<string, ClauseOverride>
  /**
   * Salinan judul dan wording clause saat dipilih (tabel slip_clauses), dipakai dokumen cetak
   * supaya perubahan master clause sesudahnya tidak mengubah slip yang sudah ada.
   */
  clauseCopies?: Record<string, ClauseOverride>
  /**
   * Daftar peserta PA grup. Hanya dimuat oleh detail slip, bukan daftar
   * slip; undefined berarti belum dimuat dan tidak diubah saat disimpan.
   */
  participants?: SlipParticipant[]
  /** Limit manfaat PA dalam persen UP per kode lookup pa_benefit; null memakai bawaan. */
  paBenefitLimits?: Record<string, number> | null
  /** Lampiran slip. Daftar slip tidak memuatnya; detail slip memuat. */
  attachments?: SlipAttachment[]
  /** Open cover: rate tanpa TSI dan premi; premi dicatat per deklarasi di polis. */
  openCover?: boolean
  openCoverRates?: OpenCoverRate[]
  /**
   * false bila type of cover tidak memakai tarif OJK (tanpa batas rate dan brokerage), misalnya
   * Heavy Equipment (Harry, 9 November 2026). Dibaca dari Master Data; kosong berarti tarif OJK.
   */
  ojkTariff?: boolean
  /** Judul kelompok per klausul di `clauseIds` untuk slip tanpa section, misalnya "Extensions". */
  clauseGroups?: Record<string, string>
  /**
   * Klausula Section 2 (Business Interruption) slip Property. Field `clause*`
   * di atas menjadi Section 1. Satu klausula hanya dipilih di satu kelompok.
   */
  clauseIdsSection2?: string[]
  clauseOverridesSection2?: Record<string, ClauseOverride>
  clauseCopiesSection2?: Record<string, ClauseOverride>
  /**
   * Klausula slip Property untuk seluruh polis, dicetak paling atas tanpa judul seperti CI LCH.
   * Disimpan di slip_clauses sebagai section 0.
   */
  clauseIdsGeneral?: string[]
  clauseOverridesGeneral?: Record<string, ClauseOverride>
  clauseCopiesGeneral?: Record<string, ClauseOverride>
  rateLines: RateLine[]
  tplLines: RateLine[]
  paLines: RateLine[]
  /** Alasan per id baris rate yang berada di luar batas OJK. */
  rateExceptions?: Record<string, RateException>
  discountPct: number
  /**
   * Additional discount Quotation dalam persen (MoM review Phase 1, poin 7), dari gross premium
   * sebelum discount (Agus, 25 November 2026). Hanya untuk Quotation Slip Internal LCH; CI, polis,
   * dan report memakai discount saja.
   */
  additionalDiscountPct?: number
  /**
   * Polis multi tahun Motor Vehicle: penyusutan nilai kendaraan per tahun polis dalam persen, dari
   * nilai tahun sebelumnya (contoh polis MAG PT Diraja Traillindo: 10%). Kosong berarti 0.
   */
  multiYearDepreciationPct?: number
  /**
   * Premi installment 2 sampai 10 kali (Agus, 20 November 2026): persen dari premi setelah diskon
   * dan jatuh tempo per cicilan. Kosong berarti premi dibayar sekaligus.
   */
  premiumInstallments?: PremiumInstallment[]
  /**
   * Jadwal kapal Marine Hull format Patria atau MHL (Harry, 26 November 2026). Terisi berarti
   * interest dan rate slip diturunkan dari jadwal: satu objek dan premi flat per section.
   */
  hullSchedule?: HullSchedule | null
  /**
   * Tabel manfaat (Schedule of Benefits) slip Travel Insurance: limit per manfaat per kolom,
   * misalnya International dan Domestic (Agus, 30 November 2026). Dicetak sebagai lampiran.
   */
  benefitSchedule?: BenefitSchedule | null
  /**
   * Perhitungan premi Health per peserta: produk × plan × kategori, premi per orang, loading, dan
   * jumlah peserta (Agus, 30 November 2026). Terisi berarti interest dan premi flat per produk
   * diturunkan dari tabel ini.
   */
  healthPremium?: HealthPremium | null
  adminCost: number
  stampDuty: number
  brokeragePct: number
  includeVat: boolean
  /**
   * Bagian brokerage yang di-sharing ke LCH Insurance Brokers Pte Ltd (Singapore), dalam persen
   * brokerage (Agus, 22 November 2026). Kosong atau 0 berarti tidak ada sharing.
   */
  commissionShareSgPct?: number
  /**
   * Referral fee, diambil dari brokerage (Agus, 4 Desember 2026): persen dari brokerage sebelum PPN
   * atau nominal dalam mata uang slip, salah satu saja. Kosong atau 0 berarti tidak ada. Slip open
   * cover hanya persen, dihitung dari brokerage tiap deklarasi.
   */
  referralFeePct?: number
  referralFeeAmount?: number
  /** Nama penerima referral fee, isian bebas (Agus, 4 Desember 2026). */
  referralFeeRecipient?: string | null
  createdAt: string
  updatedAt: string
  /**
   * Tanggal dokumen "YYYY-MM-DD": Placing Slip (release), Quotation Slip dan Draft Cover Note
   * (quoted), Closing Instruction (closing). Otomatis, bisa diubah manual (`lib/document-dates.ts`).
   */
  releaseDate?: string | null
  quotedDate?: string | null
  closingDate?: string | null
  /** Jenis slip; kosong berarti placing slip biasa. */
  kind?: SlipKind
  /** Polis yang di-endorse atau dibatalkan, dan nomornya untuk tampilan. */
  parentPolicyId?: string | null
  parentPolicyNo?: string | null
  /** Slip asal endorsement: kondisi sebelum perubahan. */
  baseSlipId?: string | null
  baseSlipNo?: string | null
  /** Tanggal efektif endorsement atau pembatalan "YYYY-MM-DD". */
  effectiveDate?: string | null
  /** Uraian perubahan yang dicetak di endorsement slip. */
  changeDescription?: string | null
  /** Baris premi slip asal saat endorsement dibuat. */
  beforeCalc?: EndorsementCalc | null
  /**
   * Endorsement atau cancellation slip yang dibuat dari slip ini dan belum
   * dibatalkan, dari server. Selama ada, slip ini tidak bisa direvisi lagi.
   */
  changeSlipLock?: ChangeSlipLock | null
  /** Nama pengguna yang membuat slip, dari server; untuk kolom dan filter di daftar Placement. */
  createdByName?: string
  /* pasca-release */
  subjectivity?: string
  securityPanel?: SecurityPanelRow[]
  closingInstruction?: string
  coverNoteRemarks?: string
}

/**
 * Slip perubahan yang mengunci slip asalnya (Agus, 12 November 2026): kondisi sebelum perubahan
 * disimpan saat endorsement dibuat, jadi perubahan polis berikutnya harus lewat endorsement slip.
 */
export interface ChangeSlipLock {
  id: string
  slipNo: string | null
  kind: "Endorsement" | "Cancellation"
  status: SlipStatus
}

/** Jenis berkas polis: softcopy polis, Premium Note, atau Commission Note. */
export type PolicyFileKind = "Policy" | "PremiumNote" | "CommissionNote" | "Slip"

/** Berkas polis. Versi naik setiap upload per jenis, file lama tetap tersimpan. */
export interface PolicyFile {
  id: string
  kind: PolicyFileKind
  version: number
  fileName: string
  uploadedAt: string
  /** Kosong untuk file data contoh yang isinya tidak tersimpan. */
  url?: string
}

/**
 * Satu cicilan premi installment (Agus, 20 November 2026): persen dari premi setelah diskon dan
 * jatuh temponya. Nominalnya dihitung dari premi slip atau polis (`installmentAmounts`).
 */
export interface PremiumInstallment {
  /** Cicilan ke-, mulai 1. */
  no: number
  /** "YYYY-MM-DD"; kosong selama belum diisi. */
  dueDate: string | null
  /** Persen dari premi setelah diskon, misalnya 25. */
  pct: number
}

export interface Policy {
  id: string
  policyNo: string
  clientId: string | null
  placingSlipId: string | null
  placingSlipNo?: string | null
  /** Polis induk untuk renewal, endorsement, dan pembatalan. */
  parentPolicyId: string | null
  /**
   * No. polis sebelumnya untuk renewal yang polis lamanya belum ada di sistem.
   * Kosong bila polis sebelumnya dipilih lewat parentPolicyId.
   */
  previousPolicyNo?: string | null
  insuredName: string
  /** Asuransi leader. Pembagian share lengkap ada di `insurers`. */
  insurer: string
  insurers: SecurityPanelRow[]
  cob: ClassOfBusiness
  typeOfCover?: string
  inceptionDate: string
  expiryDate: string
  /**
   * Bulan produksi "YYYY-MM" untuk cut off tanggal 5 (lib/production-cutoff.ts). Diisi server;
   * di input upload berarti bulan dari kolom year's dan bulan prod LCH.
   */
  productionMonth?: string
  currency: string
  /**
   * Kurs ke Rupiah dari kolom rate upload Per Polis (tim finance LCH, 23 Desember 2026); kosong =
   * kurs tetap report, lihat `policyRate`.
   */
  exchangeRate?: number | null
  sumInsured: number
  /** Tambahan premi positif, pengembalian premi negatif (endorsement dan pembatalan). */
  premium: number
  /**
   * Diskon dalam mata uang polis, bertanda sama dengan premi (MoM review Phase 1, poin 19).
   * Gross Premium = premi − diskon; brokerage dan additional fee tetap dari premi.
   */
  discountAmount?: number
  /**
   * Additional discount Quotation (%) dari gross premium, dari slip (Agus, 25 November 2026).
   * Ditanggung LCH: tidak mengurangi premi ke asuransi, masuk report sebagai beban
   * MARKETING-DISCOUNT BEBAN LCH. Hanya polis Baru dan Renewal.
   */
  additionalDiscountPct?: number
  brokeragePct: number
  /** Brokerage sudah termasuk PPN 2,2%, mengikuti slip. */
  includeVat?: boolean
  /** Sharing brokerage ke LCH Singapore (% dari brokerage), mengikuti slip. */
  commissionShareSgPct?: number
  /**
   * Referral fee (% dari brokerage sebelum PPN), mengikuti slip (Agus, 4 Desember 2026). Referral fee
   * nominal ada di `referralFeeAmount`; polis memakai salah satu.
   */
  referralFeePct?: number
  /** Nama penerima referral fee, isian bebas, mengikuti slip (Agus, 4 Desember 2026). */
  referralFeeRecipient?: string | null
  /**
   * Nominal fee di luar brokerage dalam mata uang polis, ikut report produksi: premi × fee (%)
   * per asuransi, dihitung server. Negatif pada pembatalan atau pengurangan premi.
   */
  additionalFee?: number
  /**
   * Additional fee (%) untuk polis satu asuransi, diisi di form polis. Polis
   * co-insurance memakai persen per asuransi di `insurers`.
   */
  additionalFeePct?: number
  /**
   * Additional fee polis satu asuransi sudah termasuk PPN 2,2%, diisi di form
   * polis. Polis co-insurance memakai status PPN per asuransi di `insurers`.
   */
  additionalFeeIncludeVat?: boolean
  /** Rate (%) endorsement; premi = sum insured × rate × hari prorata / 365. */
  rate?: number | null
  /** Sum insured dasar premi prorata; kosong berarti memakai sum insured endorsement. */
  premiumBasis?: number | null
  /** Biaya administrasi dan bea meterai endorsement; masuk total premi. */
  adminCost?: number
  stampDuty?: number
  /**
   * Deklarasi MOP: premi tagihan ke klien menurut rate yang diupload (Agus, 22 November 2026).
   * Premi deklarasi adalah premi ke asuransi menurut rate MOP; selisihnya margin LCH. Kosong bila
   * belum diisi atau bukan deklarasi.
   */
  clientPremium?: number | null
  /**
   * Deklarasi MOP: ETD (Estimated Time of Departure) "YYYY-MM-DD" dari kolom ETD General Marine
   * Report (Agus, 23 November 2026). Kosong untuk polis lain.
   */
  etdDate?: string | null
  /**
   * Pendapatan dan beban lain dari upload Per Polis (Agus dan Harry, 2 Desember 2026), mata uang
   * polis, ditulis positif: sponsorship (O/I-SPONSORSHIP) pendapatan; cashback, beban komisi,
   * referral fee, dan premi beban LCH beban marketing. Undefined berarti tidak diubah saat disimpan.
   * Referral fee nominal juga diisi dari slip dan form polis (Agus, 4 Desember 2026).
   */
  sponsorshipAmount?: number
  cashbackAmount?: number
  commissionExpenseAmount?: number
  referralFeeAmount?: number
  lchPremiumExpenseAmount?: number
  /**
   * Bagian slip PAR + EQVET yang menjadi polis ini. Kosong untuk slip yang
   * terbit sebagai satu polis dan polis tanpa slip.
   */
  slipPart?: SlipPart | null
  type: PolicyType
  riskLocation: string
  /** Nomor urut endorsement pada polis induk, ditentukan server. */
  endorsementSeq?: number | null
  cobOjkClassId?: string | null
  placementLocationId?: string | null
  /**
   * Source (entitas LCH) polis tanpa placing slip, dari upload Per Polis atau form polis (tim finance
   * LCH, 23 Desember 2026); kosong = ikut polis induk, lalu cabang klien.
   */
  sourceId?: string | null
  /**
   * Pembayaran premi: lookup payment_model (via rekening LCH atau langsung ke asuransi). Diisi di
   * polis Baru dan Renewal; perubahan dan deklarasi mengikuti polis induk (Harry, 4 Desember 2026).
   */
  paymentModelId?: string | null
  /**
   * Polis nota EF MAG: EF MAG polis ini dibayar sebagai komisi lewat nota manual atas nama
   * tertanggung polis lain (Rekap Produksi versi 2). Kosong di endorsement, pembatalan, dan
   * deklarasi berarti ikut polis induk (Harry dan Agus, 4 Desember 2026).
   */
  efNotePolicyId?: string | null
  groupingInsured?: string
  /**
   * Tanggal premi dibayar "YYYY-MM-DD"; kosong berarti belum dibayar. Tampil
   * saat klaim dicatat (meeting LCH, 10 November 2026).
   */
  premiumPaidDate?: string | null
  /**
   * Jadwal premi installment, disalin dari slip saat polis dibuat dari CI. Kosong berarti premi
   * dibayar sekaligus. Hanya polis Baru dan Renewal.
   */
  premiumInstallments?: PremiumInstallment[]
  /** Uraian perubahan endorsement atau alasan pembatalan, teks bebas. */
  remarks?: string | null
  files: PolicyFile[]
  /** Peserta PA grup yang masih aktif di daftar polis ini. */
  participantCount?: number
  /**
   * Polis ini, atau polis asal endorsement dan pembatalan ini, sudah punya record Cancellation.
   * Dihitung server dari seluruh tabel polis, tidak disimpan (lihat `cancelledPolicies`).
   */
  cancelled?: boolean
  /** Tanggal record dicatat di sistem, WIB "YYYY-MM-DD"; dipakai filter bulan dan tahun dibuat. */
  createdDate?: string
}

/** Satu asuransi pada polis klaim, dari panel security polis. */
export interface ClaimInsurerShare {
  /** Id asuransi di Master Data; kunci tanggal bayar per asuransi di form klaim. */
  insurerId?: string
  insurer: string
  /** Persen, misalnya 60 untuk 60%. */
  sharePct: number
  leader: boolean
  /**
   * Tanggal asuransi ini membayar bagian klaimnya, "YYYY-MM-DD"; kosong berarti belum dibayar
   * (Agus, 20 November 2026).
   */
  paidDate?: string | null
}

export interface Claim {
  id: string
  claimNo: string
  policyId: string | null
  policyNo: string
  insuredName: string
  /** Asuransi leader, atau asuransi pertama bila tidak ada leader. */
  insurer: string
  /** Semua asuransi polis beserta share-nya, untuk co-insurance di detail klaim. */
  insurers?: ClaimInsurerShare[]
  cob: ClassOfBusiness
  currency: string
  lossDate: string
  reportedDate: string | null
  documentCompleteDate: string | null
  spkDate: string | null
  /**
   * Tanggal LOD (Letter of Discharge, persetujuan tertanggung atas nilai pembayaran klaim) dikirim
   * ke asuransi. Batas bayar asuransi dihitung dari tanggal ini (`lodPaymentDueDate`).
   */
  lodDate?: string | null
  location: string
  lossDescription: string
  assetDescription: string
  estimatedLoss: number
  claimedAmount: number
  /** Nilai disetujui/dibayar asuransi. */
  paidAmount: number
  /** Deductible yang diterapkan pada klaim, nominal dalam mata uang klaim. */
  deductibleAmount?: number
  /** Pengurangan nilai klaim oleh asuransi karena tidak dijamin polis. */
  adjustmentAmount?: number
  /** Nilai jual kembali barang yang rusak. */
  salvageAmount?: number
  /** Biaya jasa adjuster yang dicatat asuransi dalam nilai klaim. */
  adjusterFeeAmount?: number
  adjuster: string
  status: ClaimStatus
  stage: ClaimStage
  notes?: string
  /** Peserta PA grup yang mengalami kejadian. */
  participantId?: string | null
  participantName?: string
  /** Jenis manfaat klaim PA (lookup pa_benefit). */
  paBenefitId?: string | null
  paBenefitName?: string
  /** UP peserta dan limit manfaatnya (persen UP), untuk peringatan nilai klaim. */
  participantSumInsured?: number | null
  benefitLimitPct?: number | null
}

export interface Clause {
  id: string
  title: string
  cob: ClassOfBusiness | "All"
  typeOfCover: string | null
  wording: string
}

/** Isi klausula yang dipakai satu slip saja, menimpa master untuk slip itu. */
export interface ClauseOverride {
  title: string
  /** HTML hasil rich text editor, disanitasi sebelum dirender. */
  wording: string
}
