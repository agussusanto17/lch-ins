# Marine Hull 12 + 12 months: polis dan produksi per tahun

- **Tanggal:** 2026-12-02
- **Branch:** `feat/polis-per-tahun`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 2 Desember 2026, dengan tangkapan layar cicilan slip Marine Hull 24 bulan dan Jadwal Kapal "PREMIUM PER 12 MONTHS POLICY PERIOD":

- "bro kalo yang periode lebih dari 1 tahun tetap tercatat polisnya nanti per 1 tahun bro dan produksi juga tercatat per 1 tahun";
- "disini juga premi per 1 tahun bro";
- "soalnya nanti polis ada yang dibuat pertahun untuk marine hull kalo untuk COB lain bisa polis langsung multi years tapi hitungan dipolis ada hitungan pertahun".

Sejak #339, slip Marine Hull lebih dari 12 bulan dicetak per periode (I), II)) dan preminya dihitung per periode lalu dijumlah. Polis dari CI-nya masih satu polis 24 bulan dengan premi dua periode, sehingga produksi tercatat sekaligus.

## Yang berubah

- **Slip Marine Hull berjadwal kapal yang lebih dari 12 bulan terbit sebagai satu polis per periode polis**, misalnya 22 Des 2026 s/d 21 Des 2028 menjadi polis Tahun 1 dan Tahun 2.
  - **Bagian polis:** disimpan di `policies.slip_part` sebagai `Y1`, `Y2`, dst., memakai mekanisme yang sama dengan PAR + EQVET.
  - **Periode:** tanggal periode polis itu, misalnya Tahun 1 22 Des 2026 – 21 Des 2027.
  - **Premium:** premi jadwal setahun periode itu, sama dengan PREMIUM per periode di QS. Jumlah semua polis = premi slip.
  - **Diskon slip:** dibagi menurut porsi premi; periode terakhir menampung selisih pembulatan.
  - **Admin cost dan stamp duty:** hanya di polis Tahun 1, sama seperti cicilan slip yang memasukkannya sekali di cicilan pertama.
  - **Cicilan:** cicilan slip yang jatuh di periode polis itu, memakai pembagian yang sama dengan IV & War per periode (#339). Contoh 8 kuartal: Tahun 1 cicilan 1–4, Tahun 2 cicilan 5–8. Persennya dihitung ulang dari nominal cicilan itu, jadi jumlahnya 100% premi polis. Cicilan terakhir menampung selisih pembulatan (paling banyak 1 sen).
  - **Data lain** (TSI, asuransi, brokerage, fee, tipe polis Baru/Renewal) sama dengan slip.
- **Pencatatan polis dari CI** (otomatis maupun tombol "Catat polis dari CI ini") membuat polis Tahun 1 dan Tahun 2 sekaligus. Nomor sementaranya "… (Tahun 1)" dan "… (Tahun 2)".
- **Produksi:** tercatat per polis, jadi otomatis per tahun. Policy Database, Rekap Produksi, dan report membaca polis masing-masing.
- **Form polis dari slip (manual):** pilihan Bagian Slip menawarkan Tahun 1, Tahun 2, … untuk slip Marine Hull 12 + 12 months, dengan periode, premium, dan cicilan terisi sesuai periodenya.
- **Endorsement dan cancellation slip dari slip 12 + 12 months:**
  - **Polis induk:** polis periode yang sedang berjalan, atau periode terakhir yang sudah mulai. Sebelumnya selalu polis pertama.
  - **Salinan slip:** dibatasi ke periode polis itu dan preminya dihitung ulang, jadi prorata dan premi sebelum perubahan memakai premi setahun polis itu, bukan dua periode.
- **Tidak berubah:**
  - Slip dan dokumennya: PERIOD I)/II), PREMIUM per periode, Total Premium dua periode, cicilan.
  - COB lain, termasuk Motor Vehicle multi tahun (#294), tetap satu polis multi tahun dengan hitungan premi per tahun.
  - PAR + EQVET tetap dua polis per bagian.

## File utama

- `lib/policy-parts.ts` (baru):
  - bagian polis (`policyParts`, `parseSlipPart`, `slipPartLabel`, `isYearPart`);
  - premi, diskon, periode, admin/meterai, dan cicilan per bagian.
- `lib/data/types.ts`: `SlipPart` mencakup `Y${number}`.
- `lib/calc.ts`: fungsi bagian PAR + EQVET dibatasi tipe `ParEqvetPart`.
- `lib/policy-from-slip.ts`: data polis per bagian dan nomor sementara "(Tahun n)".
- `lib/server/auto-policies.ts` dan `lib/server/policies.ts`: pencatatan dan validasi bagian.
- `lib/server/placing-slips.ts`: polis induk dan salinan slip untuk endorsement/cancellation.
- `components/policies/policy-form.tsx`: pilihan Bagian Slip.
- `tests/polis-per-tahun.test.ts`.

## Dampak

- **Database:** tidak ada perubahan skema. `policies.slip_part` (TEXT) sudah ada sejak migrasi `20261104120000_polis_bagian_slip` (PAR + EQVET).
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah khusus. Setelah merge, sinkronkan fork.
- **Slip 12 + 12 yang sudah punya polis satu (tanpa bagian):** tidak dipecah otomatis. Polis lama tanpa bagian dianggap memakai seluruh slip.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 500 lolos. Tes baru di `tests/polis-per-tahun.test.ts`:
  - bagian Y1/Y2 hanya untuk slip lebih dari 12 bulan, dengan label dan nomor sementara;
  - periode, premi setahun, diskon terbagi, admin dan meterai hanya Tahun 1;
  - 8 kuartal slip menjadi 4 cicilan per polis dengan nominal sama;
  - slip 12 bulan tetap satu polis.
- **Lokal, Playwright,** slip Marine Hull 4 kapal Patria 22 Des 2026 s/d 21 Des 2028, 8x cicilan kuartal. Slip dibuat Closed lewat database lokal.
  - **"Catat polis dari CI ini":** dua polis tercatat.
    - "901/…/CI-HNM/XII/2026 (Tahun 1)": 22 Des 2026 – 21 Des 2027, premi 5.096.748.949,80, cicilan Des 2026 – Sep 2027;
    - "(Tahun 2)": 22 Des 2027 – 21 Des 2028, premi sama, cicilan Des 2027 – Sep 2028.
  - **Policy Database:** dua baris dengan periode, premi, dan "4x cicilan" masing-masing.
  - **"Buat endorsement slip" dari slip itu:**
    - polis induk "(Tahun 1)";
    - periode 22 Des 2026 – 21 Des 2027;
    - premi sebelum perubahan dan premi slip 5.096.748.949,80.
  - Slip, polis, endorsement slip, audit, dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Polis Tahun 2 bertipe sama dengan slip** (Baru, atau Renewal bila ada Existing Policy No.), tidak otomatis Renewal dari Tahun 1.
- **Continuity bonus** QS Patria 2026 belum dihitung sistem (#338).
