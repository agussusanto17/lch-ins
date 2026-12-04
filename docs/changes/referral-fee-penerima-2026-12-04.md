# Nama penerima referral fee

- **Tanggal:** 2026-12-04
- **Branch:** `feat/referral-fee-penerima`
- **PR:** belum dibuat
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Agus, 4 Desember 2026, setelah referral fee masuk ke placing slip (PR #363): "boleh tambahkan input freetext aja untuk input nama".

Catatan PR #363 menyebut nama penerima referral fee belum dicatat. Di Rekap Produksi, baris MARKETING-REFERRAL FEE juga belum punya penerima, sedangkan baris sharing komisi LCH Singapore sudah menulis penerimanya di kolom sub akun comm exp.

## Yang berubah

- **Placing slip:** field Penerima Referral Fee di bawah Referral Fee.
  - Isian bebas, maksimal 200 karakter, tidak dicetak di dokumen mana pun.
  - Spasi di awal dan akhir dibuang saat disimpan; isian kosong disimpan sebagai kosong.
  - Ringkasan Penutupan menambahkan "· ke [nama]" di keterangan baris Referral fee.
- **Polis dari slip:**
  - nama ikut ke polis otomatis saat CI terbit, form polis dari slip, dan revisi slip ke polis yang masih bernomor sementara;
  - ES/CS baru menyalin nama dari slip asal, seperti persen referral fee. Polis endorsement dan pembatalan memakai nama di ES/CS-nya;
  - deklarasi MOP memakai nama polis MOP, baik lewat Tambah deklarasi maupun upload deklarasi.
- **Form polis:** field Penerima Referral Fee di bagian administrasi, bersama Grouping Insured dan Model Pembayaran Premi.
  - Tampil bila polis punya referral fee atau sudah punya nama.
  - Bisa diubah untuk semua polis, termasuk polis dari slip. Revisi slip hanya diteruskan ke polis bernomor sementara, jadi tanpa ini salah ketik nama di polis bernomor final tidak bisa dibetulkan.
  - Masuk daftar isian yang masih bisa diubah setelah bulan produksi ditutup, karena tidak mengubah nilai produksi.
- **Rekap Produksi versi 1 dan 2:** nama ditulis di kolom sub akun comm exp baris MARKETING-REFERRAL FEE, seperti LCH Insurance Brokers Pte Ltd di baris sharing komisi. Keterangan di file sudah diperbarui.
- **Export Policy Database:** kolom Penerima Referral Fee setelah kolom Referral Fee.
- **Riwayat perubahan** slip dan polis mencatat perubahan nama sebagai "Penerima referral fee".

## Asumsi

- **Kolom sub akun comm exp dipakai untuk nama penerima.** Kolom ini sudah berisi penerima beban komisi di baris sharing LCH Singapore, dan komentar kodenya menyebut penerima referral belum dicatat.
- **Per Polis, Reserve Basis, dan Laporan MOM tidak berubah.** Ketiganya berisi nilai per kolom tanpa kolom penerima. Upload Per Polis juga tidak membaca nama; polis hasil upload diberi nama lewat form polis.
- **Isian bebas, bukan pilihan master data**, sesuai permintaan. Rekap per penerima bergantung pada penulisan nama yang konsisten.

## File utama

- `prisma/migrations/20261204150000_referral_fee_recipient/`, `prisma/schema.prisma`, `lib/data/types.ts`
- Slip:
  - `components/underwriting/placing-slip-form.tsx`;
  - `components/underwriting/closing-summary.tsx`;
  - `app/(app)/placement/actions.ts`;
  - `lib/server/placing-slips.ts`;
  - `lib/slip-audit.ts`.
- Slip ke polis: `lib/policy-from-slip.ts` (`policyFieldsFromSlip`, `changeSlipReferralFee`), `lib/open-cover.ts` (`declarationPreset`).
- Polis:
  - `components/policies/policy-form.tsx`;
  - `app/(app)/policies/actions.ts`;
  - `lib/server/policies.ts` (`recipientData`, juga dipakai simpan setelah cut off);
  - `lib/production-cutoff.ts` (`AFTER_CUTOFF_FIELDS`).
- Report dan export: `lib/production-recap.ts`, `lib/server/production-recap.ts`, `components/policies/policy-database.tsx`, `components/audit/audit-fields.ts`.
- Tes: `tests/referral-fee.test.ts`.

## Dampak

- **Database:** migrasi `20261204150000_referral_fee_recipient` menambah kolom `referral_fee_recipient` (TEXT, boleh kosong) di `placing_slips` dan `policies`. Data lama tetap kosong. Migrasi jalan otomatis saat build Vercel dan deploy VPS.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos. Build menjalankan migrasi ini di database lokal.
- `node --import tsx --test tests/*.test.ts`: 554 lolos. Tes baru mencakup:
  - slip ke polis, termasuk spasi di ujung dan isian kosong;
  - revisi nama di slip yang diteruskan ke polis bernomor sementara;
  - ES/CS dengan pengembalian premi, dan deklarasi MOP;
  - Rekap Produksi versi 1 dan 2: nama hanya di baris MARKETING-REFERRAL FEE, LCH Singapore tetap di baris sharing komisi, dan nominal hasil upload tanpa nama.
- **Uji di localhost** (dev server port 3004):
  - slip 021/LCH-PLCMT/PS-MV/XI/2026 sebagai Admin LCH, referral fee 10% dan nama "  PT Mitra Referral Uji  ":
    - tersimpan "PT Mitra Referral Uji";
    - Ringkasan Penutupan menulis "Dari brokerage sebelum PPN; beban marketing LCH · ke PT Mitra Referral Uji";
    - polis 021/LCH-PLCMT/CI-MV/XI/2026 ikut diperbarui.
  - Form polis yang sama sebagai Teknik LCH (role placement, bukan Admin). Bulan produksinya Januari 2026, yang sudah ditutup:
    - banner menyebut penerima referral fee di daftar isian yang masih bisa diubah;
    - field Referral Fee terkunci;
    - nama bisa diubah dan tersimpan lewat jalur simpan setelah cut off.
  - Rekap Produksi versi 1 dan 2 dari database: baris MARKETING-REFERRAL FEE 126.700,10 (Astra Buana) dan 84.466,73 (Sinar Mas), dengan nama di sub akun comm exp.
  - Riwayat perubahan slip dan polis mencatat "Penerima referral fee".
  - Data uji dikembalikan: referral fee 0, nama kosong, dan sumber slip yang terisi otomatis saat simpan dikosongkan lagi. Tiga audit uji dan sesi uji sudah dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Kalau Team LCH butuh rekap per penerima, ganti isian bebas dengan master data penerima supaya penulisan namanya seragam.
- Upload Per Polis belum punya kolom nama penerima.
- Catatan terkait: `referral-fee-placement-2026-12-04.md` (PR #363, referral fee persen atau nominal).
