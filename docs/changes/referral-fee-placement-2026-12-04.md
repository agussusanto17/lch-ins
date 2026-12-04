# Referral fee di placing slip, diambil dari brokerage

- **Tanggal:** 2026-12-04
- **Branch:** `feat/referral-fee-placement`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Agus, 4 Desember 2026: "Tambah menu referral fee di placement diambil dari brokerage, Bisa amount bisa persen".

Sampai sekarang referral fee hanya masuk lewat upload Per Polis, di kolom `MARKETING-REFERRAL FEE_OC` (PR #348). Polis dari placing slip dan dari form polis selalu berisi 0.

## Yang berubah

- **Field Referral Fee di bagian Brokerage placing slip**, di bawah Sharing Komisi LCH Singapore:
  - pilih `%` atau mata uang slip (misalnya IDR), lalu isi angkanya; berpindah pilihan mengosongkan isian;
  - persen berarti persen dari brokerage sebelum PPN, dasar yang sama dengan sharing LCH Singapore;
  - di sampingnya tampil nominal referral fee dan sisa brokerage LCH;
  - nominal yang melebihi brokerage diberi peringatan merah, tapi slip tetap bisa disimpan;
  - slip open cover hanya bisa persen (pilihan nominal nonaktif), karena brokerage-nya dihitung per deklarasi;
  - tidak dicetak di dokumen mana pun.
- **Ringkasan Penutupan** mendapat baris "Referral fee" (dikurangkan), lalu baris akhir "Pendapatan LCH Indonesia" = Pendapatan LCH − sharing LCH Singapore − referral fee. Nett Premium ke asuransi tidak berubah.
- **Polis dari slip** (otomatis saat CI terbit, form polis dari slip, dan revisi slip setelah CI):
  - persen disimpan di kolom baru `policies.referral_fee_pct`;
  - nominal disimpan di `policies.referral_fee_amount`, kolom yang sama dengan upload Per Polis;
  - slip yang terbit sebagai beberapa polis (PAR + EQVET, periode Marine Hull) membagi nominal menurut porsi premi; polis terakhir menampung selisih pembulatan;
  - revisi referral fee di slip ikut ke polis yang masih bernomor sementara.
- **Endorsement dan cancellation slip (ES/CS):**
  - persen ikut dari slip asal dan dihitung dari brokerage selisih premi, jadi pengembalian premi membalik referral fee;
  - nominal slip asal tidak ikut, karena sudah tercatat di polis asalnya. Nominal yang diisi di ES/CS dicatat di polis endorsement dengan tanda yang sama dengan selisih premi;
  - polis endorsement dari ES/CS mengambil referral fee dari ES/CS-nya, bukan dari salinan polis induk. Tanpa ini, nominal referral fee polis induk ikut tersalin dan terhitung dua kali di report;
  - sponsorship, cashback, beban komisi, dan premi beban LCH polis induk juga tidak lagi ikut tersalin ke polis endorsement.
- **Deklarasi MOP** memakai persen polis MOP-nya, baik lewat Tambah deklarasi maupun upload deklarasi.
- **Form polis** mendapat field Referral Fee yang sama:
  - terkunci untuk polis dari slip, karena mengikuti slip;
  - polis tanpa slip bisa diisi; nominal boleh negatif untuk pengembalian, sama dengan upload Per Polis;
  - keterangan Sharing Komisi LCH Singapore di form polis sekarang dihitung dari brokerage sebelum PPN, sama dengan slip dan report. Sebelumnya, polis dengan brokerage incl. VAT menampilkan angka dari brokerage yang masih termasuk PPN. Angka di report tidak berubah.
- **Report:** referral fee dari slip dan form polis sekarang ikut masuk ke:
  - baris EXPENSE MARKETING-REFERRAL FEE di Rekap Produksi (versi 1 dan 2);
  - kolom MARKETING-REFERRAL FEE di Per Polis;
  - Reserve Basis kolom L;
  - Laporan MOM g (REFERRAL FEE).

  Nominal dibagi sesuai share asuransi; persen dikalikan brokerage sebelum PPN bagian asuransi itu. Keterangan di tiap file sudah diperbarui.
- **Export Policy Database** mendapat kolom Referral Fee (%) dan Referral Fee.
- **Riwayat perubahan** slip dan polis mencatat perubahan referral fee.

## Asumsi

- **Dasar persen adalah brokerage sebelum PPN**, bukan premi, sesuai "diambil dari brokerage". Ini dasar yang sama dengan sharing LCH Singapore. Sharing dan referral fee sama-sama dihitung dari brokerage penuh, bukan dari sisa setelah yang lain.
- **Referral fee mengurangi pendapatan LCH** setelah PPN dan PPh 23 di Ringkasan Penutupan, sama dengan sharing LCH Singapore.
- **Nominal yang melebihi brokerage hanya diperingatkan**, karena additional fee juga masuk pendapatan LCH.
- **Satu slip satu referral fee.** Nama penerima referral belum dicatat.

## File utama

- `prisma/migrations/20261204140000_referral_fee_placement/`, `prisma/schema.prisma`
- Perhitungan dan ringkasan:
  - `lib/calc.ts` (`referralFeeFor`);
  - `lib/closing-summary.ts`;
  - `components/underwriting/closing-summary.tsx`.
- Slip:
  - `components/underwriting/placing-slip-form.tsx`;
  - `app/(app)/placement/actions.ts`;
  - `lib/server/placing-slips.ts`.
- Slip ke polis:
  - `lib/policy-from-slip.ts` (`changeSlipReferralFee`);
  - `lib/policy-parts.ts` (`policyPartReferralFee`);
  - `lib/server/auto-policies.ts`;
  - `lib/open-cover.ts`.
- Polis:
  - `components/policies/policy-form.tsx`;
  - `app/(app)/policies/actions.ts`;
  - `lib/server/policies.ts`;
  - `lib/server/policy-import.ts`.
- Report: `lib/production-recap.ts`, `lib/server/production-recap.ts`, `lib/mom-report.ts`, `lib/reserve-basis.ts`.
- Export dan audit: `components/policies/policy-database.tsx`, `components/audit/audit-fields.ts`, `lib/slip-audit.ts`.
- Tes: `tests/referral-fee.test.ts`.

## Dampak

- **Database:** migrasi `20261204140000_referral_fee_placement` menambah tiga kolom dengan default 0:
  - `placing_slips.referral_fee_pct`;
  - `placing_slips.referral_fee_amount`;
  - `policies.referral_fee_pct`.

  Data lama tidak berubah dan tetap tanpa referral fee. Migrasi jalan otomatis saat build Vercel dan deploy VPS.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 553 lolos. Tujuh tes baru mencakup:
  - persen dari brokerage, nominal diutamakan, dan pembalikan saat premi negatif;
  - Ringkasan Penutupan excl. dan incl. VAT, juga bersama sharing LCH Singapore; net ke asuransi tidak berubah;
  - slip ke polis: persen, nominal, open cover, dan revisi slip;
  - pembagian nominal untuk Marine Hull 12 + 6 bulan, dengan jumlah tetap sama dengan slip;
  - ES/CS: persen ikut, nominal bertanda sama dengan selisih premi;
  - deklarasi MOP hanya memakai persen polis MOP;
  - Rekap Produksi, Per Polis, dan Reserve Basis untuk co-insurance 60/40, incl. VAT, nominal, dan pembatalan.
- **Uji di localhost** (dev server port 3004, user Admin LCH) dengan slip 021/LCH-PLCMT/PS-MV/XI/2026. Slip ini MV, brokerage 15% incl. VAT, premi 14.387.500, co-insurance Astra Buana 60% dan Sinar Mas 40%.
  - Persen 10%:
    - keterangan field: "Referral fee IDR 211.166,83 · brokerage LCH setelah referral fee IDR 1.900.501,47";
    - Ringkasan Penutupan: Pendapatan LCH 3.770.454,13 − referral fee 211.166,83 = Pendapatan LCH Indonesia 3.559.287,30.
  - Setelah Simpan Revisi:
    - slip dan polis 021/LCH-PLCMT/CI-MV/XI/2026 tersimpan 10%;
    - Rekap Produksi dari database menulis MARKETING-REFERRAL FEE 126.700,10 (Astra Buana) dan 84.466,73 (Sinar Mas). Totalnya sama dengan Ringkasan Penutupan;
    - Reserve Basis berisi 211.166,83.
  - Nominal 2.500.000: muncul peringatan melebihi brokerage 2.111.668,30. Slip dan polis tersimpan sebagai nominal dengan persen 0.
  - Form polis:
    - polis dari slip menampilkan nominal dan terkunci;
    - polis tanpa slip EEI/2026/JKT/0128 diisi 5%, lalu nominal 750.000, lalu dikosongkan. Ketiganya tersimpan benar lewat validasi server.
  - Data uji dikembalikan: referral fee 0, dan sumber slip yang terisi otomatis saat simpan dikosongkan lagi. Sembilan audit uji dan sesi uji sudah dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Penerima referral fee (agen atau perantara) belum dicatat. Kalau Team LCH butuh rekap per penerima, tambahkan master data penerima dan pilihannya di slip.
- Upload Per Polis tetap mengisi nominal (`MARKETING-REFERRAL FEE_OC`); belum ada kolom persen di upload.
- Catatan terkait:
  - `upload-polis-per-polis-2026-12-02.md` (PR #348, kolom referral fee dari upload);
  - `sharing-komisi-lch-singapore-2026-11-22.md` (dasar persen dari brokerage sebelum PPN).
