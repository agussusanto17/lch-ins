import { clauseMasterId } from "@/lib/clause-groups"
import type { Clause, ClauseOverride } from "./types"

/**
 * Master Clauses sudah pindah ke database (`lib/server/clauses.ts`); data ini tinggal untuk
 * pemilih klausula placing slip dan dokumen cetaknya. Jangan menambah klausul di sini.
 */
export const CLAUSES: Clause[] = [
  {
    id: "cl-01",
    title: "ACCOUNT RECEIVABLE CLAUSE",
    cob: "Property",
    typeOfCover: "Property All Risks (PAR)",
    wording:
      "Subject to the limit of any one occurrence and any one location, this Policy insures in respect of any location of the Insured within the Territorial Limits of this Policy against loss of or damage to the Insured's records of accounts receivable, and the resulting inability of the Insured to collect sums owing, provided such loss or damage is caused by a peril insured against under this Policy.",
  },
  {
    id: "cl-02",
    title: "ACCUMULATED STOCK CLAUSE",
    cob: "Property",
    typeOfCover: "Business Interruption",
    wording:
      "It is hereby noted and agreed that in adjusting any claim, account shall be taken and an equitable allowance made if, during the Indemnity Period, turnover is temporarily maintained from accumulated stocks of finished goods held in reserve by the Insured elsewhere than at the premises affected.",
  },
  {
    id: "cl-03",
    title: "ADJUSTMENT PREMIUM CLAUSE (30%)",
    cob: "Property",
    typeOfCover: "Business Interruption",
    wording:
      "In the event that the Gross Profit earned during the accounting period of twelve months most nearly concurrent with any Period of Insurance is less than the Sum Insured thereon, a pro-rata return of premium not exceeding thirty percent (30%) of the premium paid shall be made in respect of the difference, subject to the Insured's declaration being certified by the Insured's auditors.",
  },
  {
    id: "cl-04",
    title: "ALTERATIONS & REPAIRS CLAUSE",
    cob: "Property",
    typeOfCover: null,
    wording:
      "Workmen are allowed on the premises for the purpose of carrying out alterations, repairs, maintenance and decorations without prejudice to this insurance, provided that such works do not involve structural alteration to the buildings and the total contract value does not exceed 10% of the Total Sum Insured.",
  },
  {
    id: "cl-05",
    title: "AUTOMATIC ADDITIONS CLAUSE (10%)",
    cob: "Property",
    typeOfCover: null,
    wording:
      "This Policy extends to cover additional property acquired by the Insured during the Period of Insurance, provided that the liability of the Insurer shall not exceed ten percent (10%) of the Total Sum Insured and that the Insured shall declare such additions within ninety (90) days and pay the appropriate additional premium pro-rata.",
  },
  {
    id: "cl-06",
    title: "BRANDS & TRADEMARKS CLAUSE",
    cob: "Property",
    typeOfCover: null,
    wording:
      "In the event of loss of or damage to property bearing the Insured's brands or trademarks, the salvage value of such property shall be determined after removal of all brands and trademarks, and the Insured shall have the right to control the disposal of such salvage.",
  },
  {
    id: "cl-07",
    title: "CAPITAL ADDITIONS CLAUSE",
    cob: "Property",
    typeOfCover: "Industrial All Risks (IAR)",
    wording:
      "This Policy extends to include newly acquired buildings, machinery, plant and equipment at any location within the Territorial Limits, and alterations, additions and improvements to existing property, up to a limit of IDR 10,000,000,000 or 10% of the Total Sum Insured, whichever is the lesser.",
  },
  {
    id: "cl-08",
    title: "CIVIL AUTHORITIES CLAUSE",
    cob: "Property",
    typeOfCover: "Business Interruption",
    wording:
      "This insurance is extended to include loss sustained during the period of time, not exceeding four (4) consecutive weeks, when access to the premises is specifically prohibited by order of a civil authority as a direct result of damage to adjacent premises by a peril insured against.",
  },
  {
    id: "cl-09",
    title: "CoronaVirus Exclusion (LMA 5391)",
    cob: "All",
    typeOfCover: null,
    wording:
      "This Insurance does not cover any claim in any way caused by or resulting from: a) Coronavirus disease (COVID-19); b) Severe acute respiratory syndrome coronavirus 2 (SARS-CoV-2); c) any mutation or variation of SARS-CoV-2; d) any fear or threat of a), b) or c) above.",
  },
  {
    id: "cl-10",
    title: "DEBRIS REMOVAL CLAUSE (10%)",
    cob: "Property",
    typeOfCover: null,
    wording:
      "This Policy extends to cover costs and expenses necessarily incurred by the Insured in the removal of debris, dismantling, demolishing, shoring up or propping of the portion of the property insured which has been destroyed or damaged, limited to ten percent (10%) of the loss amount.",
  },
  {
    id: "cl-11",
    title: "ELECTRICAL INSTALLATION CLAUSE",
    cob: "Property",
    typeOfCover: null,
    wording:
      "Loss or damage by fire to any electrical machine, apparatus, fixture or fitting arising from or occasioned by over-running, excessive pressure, short-circuiting, arcing, self-heating or leakage of electricity is covered, but this insurance shall not cover the machine, apparatus or fitting in which the fire originated.",
  },
  {
    id: "cl-12",
    title: "ERROR & OMISSION CLAUSE",
    cob: "All",
    typeOfCover: null,
    wording:
      "Any unintentional error or omission by the Insured in the description of the property insured, its location, or the values declared shall not prejudice the Insured's rights under this Policy, provided that such error or omission is rectified as soon as it is discovered and the appropriate premium adjustment is made.",
  },
  {
    id: "cl-13",
    title: "FIRE BRIGADE CHARGES CLAUSE",
    cob: "Property",
    typeOfCover: null,
    wording:
      "This Policy extends to indemnify the Insured for fire brigade charges, water damage charges and other extinguishing costs incurred in connection with a loss recoverable under this Policy, subject to a maximum of IDR 500,000,000 any one occurrence.",
  },
  {
    id: "cl-14",
    title: "50/50 CLAUSE (Marine / Storage)",
    cob: "Marine Cargo",
    typeOfCover: null,
    wording:
      "Where it cannot be determined whether loss or damage occurred during the marine transit or during the period of storage, it is agreed that such loss or damage shall be borne equally (50/50) by the marine cargo insurer and the property insurer, without prejudice to either policy.",
  },
  {
    id: "cl-15",
    title: "INSTITUTE CARGO CLAUSES (A) 1/1/09",
    cob: "Marine Cargo",
    typeOfCover: "Marine Cargo — Institute Cargo Clauses (A)",
    wording:
      "This insurance covers all risks of loss of or damage to the subject-matter insured except as excluded by the provisions of Clauses 4, 5, 6 and 7 of the Institute Cargo Clauses (A) 1/1/09, including General Average and Salvage Charges and the Both to Blame Collision Clause.",
  },
  {
    id: "cl-16",
    title: "INSTITUTE WAR CLAUSES (CARGO) 1/1/09",
    cob: "Marine Cargo",
    typeOfCover: null,
    wording:
      "This insurance covers loss of or damage to the subject-matter insured caused by war, civil war, revolution, rebellion, insurrection, or civil strife arising therefrom, and by capture, seizure, arrest, restraint or detainment, and derelict mines, torpedoes, bombs or other derelict weapons of war.",
  },
  {
    id: "cl-17",
    title:
      "Klausul Angin Topan, Badai, Hujan Es, Banjir Dan Atau Tanah Longsor",
    cob: "Motor Vehicle",
    typeOfCover: "Comprehensive Casco + Perluasan",
    wording:
      "KL. KBM - 12. Dengan ini dicatat dan disetujui, bahwa dengan pembayaran tambahan premi, pertanggungan ini diperluas dengan jaminan terhadap kerugian dan atau kerusakan pada Kendaraan Bermotor yang dipertanggungkan yang secara langsung disebabkan oleh angin topan, badai, hujan es, banjir, genangan air, atau tanah longsor.",
  },
  {
    id: "cl-18",
    title: "Klausul Gempa Bumi, Tsunami Dan Atau Letusan Gunung Berapi",
    cob: "Motor Vehicle",
    typeOfCover: "Comprehensive Casco + Perluasan",
    wording:
      "KL. KBM - 13. Dengan ini dicatat dan disetujui, bahwa dengan pembayaran tambahan premi, pertanggungan ini diperluas dengan jaminan terhadap kerugian dan atau kerusakan pada Kendaraan Bermotor yang dipertanggungkan yang secara langsung disebabkan oleh gempa bumi, letusan gunung berapi, dan atau tsunami.",
  },
  {
    id: "cl-19",
    title: "Klausul Huru-Hara, Terorisme dan Sabotase",
    cob: "Motor Vehicle",
    typeOfCover: "Comprehensive Casco + Perluasan",
    wording:
      "KL. KBM - 14. Dengan ini dicatat dan disetujui, bahwa dengan pembayaran tambahan premi, pertanggungan ini diperluas dengan jaminan terhadap kerugian dan atau kerusakan yang disebabkan oleh kerusuhan, pemogokan, penghalangan bekerja, perbuatan jahat, huru-hara, terorisme dan sabotase sebagaimana didefinisikan dalam polis.",
  },
  {
    id: "cl-20",
    title: "Klausul Kecelakaan Diri",
    cob: "Motor Vehicle",
    typeOfCover: null,
    wording:
      "KL. KBM - 05. Dengan ini dicatat dan disetujui, bahwa dengan pembayaran tambahan premi, pertanggungan ini diperluas dengan jaminan terhadap cidera badan atau kematian Pengemudi dan atau Penumpang yang berada di dalam Kendaraan Bermotor yang dipertanggungkan sebagai akibat langsung dari kecelakaan.",
  },
  {
    id: "cl-21",
    title:
      "Klausul Ketentuan Khusus Mengenai Kewajiban Tertanggung Menyampaikan Keterangan, Informasi dan Data (Fakta Material)",
    cob: "All",
    typeOfCover: null,
    wording:
      "Dengan ini dicatat dan disetujui bahwa Tertanggung wajib menyampaikan keterangan, informasi dan data yang benar, lengkap dan tidak menyesatkan mengenai objek pertanggungan. Kelalaian atau kesengajaan dalam menyampaikan fakta material dapat mengakibatkan batalnya pertanggungan.",
  },
  {
    id: "cl-22",
    title: "Klausul Pembayaran Premi (45 hari) from inception date",
    cob: "All",
    typeOfCover: null,
    wording:
      "Dengan ini dicatat dan disetujui bahwa premi harus dibayar lunas dalam tenggang waktu 45 (empat puluh lima) hari kalender terhitung sejak tanggal mulai berlakunya pertanggungan. Apabila premi tidak dibayar dalam tenggang waktu tersebut, maka pertanggungan batal dengan sendirinya tanpa perlu penerbitan endorsemen pembatalan.",
  },
  {
    id: "cl-23",
    title: "Klausul Penyesuaian (Adjustment Clause)",
    cob: "All",
    typeOfCover: null,
    wording:
      "Dengan ini dicatat dan disetujui bahwa premi yang tercantum dalam polis ini merupakan premi sementara (deposit premium) yang akan disesuaikan pada akhir periode pertanggungan berdasarkan deklarasi nilai sesungguhnya dari Tertanggung.",
  },
  {
    id: "cl-24",
    title: "MACHINERY BREAKDOWN CLAUSE",
    cob: "Engineering",
    typeOfCover: "Machinery Breakdown (MB)",
    wording:
      "This Policy extends to cover unforeseen and sudden physical loss of or damage to the insured machinery from any cause not specifically excluded, necessitating repair or replacement, including damage caused by defects in casting and material, faulty design, faults at workshop or in erection, and short-circuit.",
  },
  {
    id: "cl-25",
    title: "MAINTENANCE VISIT COVER (12 months)",
    cob: "Engineering",
    typeOfCover: "Contractor's All Risks (CAR)",
    wording:
      "This Policy is extended to cover loss of or damage to the contract works occurring during the Maintenance Period of twelve (12) months, caused by the Contractor in the course of operations carried out for the purpose of complying with the obligations under the maintenance provisions of the contract.",
  },
  {
    id: "cl-26",
    title: "PROFESSIONAL FEES CLAUSE (5%)",
    cob: "Property",
    typeOfCover: null,
    wording:
      "This Policy extends to cover architects', surveyors', consulting engineers' and other professional fees necessarily incurred in the reinstatement of the property insured following loss or damage, limited to five percent (5%) of the claim amount but excluding fees incurred in preparing any claim.",
  },
  {
    id: "cl-27",
    title: "PUBLIC LIABILITY — CROSS LIABILITY CLAUSE",
    cob: "Liability",
    typeOfCover: "Public Liability",
    wording:
      "Where more than one party is named as the Insured, this insurance shall apply as though a separate policy had been issued to each, provided that the total liability of the Insurer shall not exceed the Limit of Indemnity stated in the Schedule in respect of any one occurrence.",
  },
  {
    id: "cl-28",
    title: "REINSTATEMENT VALUE CLAUSE",
    cob: "Property",
    typeOfCover: null,
    wording:
      "In the event of loss or damage, the basis of settlement shall be the cost of reinstatement of the property destroyed or damaged to a condition equal to but not better or more extensive than its condition when new, provided the reinstatement is carried out with reasonable dispatch.",
  },
  {
    id: "cl-29",
    title: "SUE & LABOUR CLAUSE",
    cob: "All",
    typeOfCover: null,
    wording:
      "In case of any loss or misfortune, it shall be lawful and necessary for the Insured, their factors, servants and assigns, to sue, labour and travel for, in and about the defence, safeguard and recovery of the property insured, and the charges thereof shall be borne by the Insurer.",
  },
  {
    id: "cl-30",
    title: "TEMPORARY REMOVAL CLAUSE (10%)",
    cob: "Property",
    typeOfCover: null,
    wording:
      "The property insured is covered whilst temporarily removed for cleaning, renovation, repair or other similar purposes to any premises within the Territorial Limits and in transit thereto and therefrom, limited to ten percent (10%) of the Sum Insured on the property so removed.",
  },
]

export function clauseById(id: string) {
  return CLAUSES.find((c) => c.id === id)
}

export interface ResolvedClause {
  id: string
  title: string
  /** HTML siap render, sudah memperhitungkan override slip. */
  wording: string
  overridden: boolean
}

/**
 * Klausula satu slip: isi master (`pool` dari database, fallback CLAUSES), ditimpa override slip.
 * Dipakai form maupun dokumen cetak supaya hasilnya selalu sama. `id` tetap kunci klausula slip;
 * pemasangan kedua klausula master (`<id>#2`) mengambil isi masternya.
 */
export function resolveSlipClauses(
  slip: {
    clauseIds: string[]
    clauseOverrides?: Record<string, ClauseOverride>
  },
  pool?: { id: string; title: string; wording: string }[]
): ResolvedClause[] {
  return slip.clauseIds.flatMap((id) => {
    const masterId = clauseMasterId(id)
    const master =
      pool?.find((c) => c.id === id) ??
      pool?.find((c) => c.id === masterId) ??
      CLAUSES.find((c) => c.id === masterId)
    const override = slip.clauseOverrides?.[id]
    if (!master && !override) return []
    return [
      {
        id,
        title: override?.title ?? master?.title ?? id,
        wording: wordingHtml(override?.wording ?? master?.wording ?? ""),
        overridden: Boolean(override),
      },
    ]
  })
}

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

/** Wording lama tersimpan sebagai plain text; bungkus jadi HTML untuk editor. */
export function wordingHtml(wording: string) {
  if (/<\/?[a-z][\s\S]*>/i.test(wording)) return wording
  return wording
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("")
}

/** Entitas bernama yang diurai; yang lain, misalnya `&rsquo;`, dibiarkan apa adanya. */
const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", "\u00a0"],
])

/** Callback `replace` untuk `&amp;`, `&#39;`, `&#x27;`, dan sejenisnya. */
function decodeEntity(
  entity: string,
  dec?: string,
  hex?: string,
  name?: string
) {
  if (name) return NAMED_ENTITIES.get(name) ?? entity
  const code = dec ? Number(dec) : Number.parseInt(hex ?? "", 16)
  // 0, surrogate, dan angka di atas U+10FFFF bukan karakter (String.fromCodePoint melempar error).
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
  return valid ? String.fromCodePoint(code) : entity
}

/**
 * Teks polos wording untuk ringkasan, pencarian, dan cek "ada wording"; `&nbsp;` ikut jadi spasi
 * biasa. Hasilnya teks, bukan HTML: jangan dirender lewat `dangerouslySetInnerHTML`.
 */
export function wordingText(wording: string) {
  return (
    wording
      .replace(/<[^>]+>/g, " ")
      // Entitas diurai sesudah tag dibuang (`&lt;b&gt;` tetap teks) dan sekali jalan
      // (`&amp;lt;` jadi `&lt;`, bukan `<`).
      .replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g, decodeEntity)
      .replace(/\s+/g, " ")
      .trim()
  )
}

// Singkatan yang muncul di judul library klausula LCH; tetap kapital saat judul dirapikan.
const CLAUSE_ACRONYMS = new Set([
  "AAUI", "ALOP", "BI", "CC", "CIMB", "CL", "EDRC", "EQ", "FLEXAS", "IAR",
  "IDR", "IT", "IUA", "JC", "JX", "KM", "KUHPER", "LMA", "MR", "NMA", "PAR",
  "PSAKBI", "PSAKI", "PT", "RSMD", "RSMDCC", "SI", "SRCC", "TBK", "TPL", "TSI",
  "USA", "USD", "XL",
])

// Bisa juga kata biasa ("it", "par"), jadi hanya dianggap singkatan kalau sudah kapital semua.
const AMBIGUOUS_ACRONYMS = new Set(["IT", "PAR"])

/** Judul klausula jadi Capital Each Word; huruf setelah angka (1ST) jadi kecil. */
export function clauseTitleCase(title: string) {
  return title
    .replace(
      /(^|[^A-Za-z])([A-Za-z]+(?:['’][A-Za-z]+)*)/g,
      (_, before: string, word: string) => {
        if (/\d$/.test(before)) return before + word.toLowerCase()
        const upper = word.toUpperCase()
        const allCaps = word === upper
        if (
          CLAUSE_ACRONYMS.has(upper) &&
          (allCaps || (word[0] === upper[0] && !AMBIGUOUS_ACRONYMS.has(upper)))
        )
          return before + upper
        const rest = allCaps ? word.slice(1).toLowerCase() : word.slice(1)
        return before + word[0].toUpperCase() + rest
      }
    )
    .replace(/([A-Za-z])\(S\)/g, "$1(s)")
}
