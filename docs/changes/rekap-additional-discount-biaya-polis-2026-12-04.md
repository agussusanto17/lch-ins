# Kolom additional discount, admin cost, dan stamp duty di Rekap Produksi

- **Tanggal:** 2026-12-04
- **Branch:** `feat/rekap-biaya-polis-additional-discount`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Agus, 4 Desember 2026:

- "Report produksi munculin admin cost dan stamp duty"
- "Additional discount tmbh kolom sendiri bro di report produksi, seperti margin ada kolom sendiri"

Sampai sekarang additional discount hanya muncul sebagai baris EXPENSE MARKETING-DISCOUNT BEBAN LCH, dengan nilai di kolom (Income)/Beban. Admin cost dan stamp duty tidak ditulis di Rekap Produksi sama sekali.

## Yang berubah

- **Sheet Rekap Produksi (versi 1 dan 2) mendapat enam kolom baru** sebelum Cek Dobel, jadi sekarang 64 kolom. 49 kolom contoh LCH tidak bergeser.
- **`Additional_Discount_OC` dan `Additional_Discount` (IDR)** diisi di baris MARKETING-DISCOUNT BEBAN LCH. Polanya sama dengan kolom Margin_Rate di baris O/I-MARGIN.
  - Isinya persen additional discount × gross premium bagian asuransi itu.
  - Polis installment: nilainya dibagi per cicilan seperti bebannya.
  - Kalau polis dibayar penuh LCH, (Income)/Beban baris itu tetap ikut menghitung admin cost dan stamp duty seperti sebelumnya. Kolom additional discount hanya berisi diskonnya, karena biaya polisnya punya kolom sendiri.
- **`Admin_Cost_OC`/`Admin_Cost` dan `Stamp_Duty_OC`/`Stamp_Duty`** diisi di baris COMM asuransi leader (As Leader). Asuransi lain berisi 0.
  - Nilainya penuh, tidak dibagi per share.
  - Polis installment: hanya di cicilan pertama, karena biaya polis dibayar bersama cicilan itu.
  - Polis tanpa tanda leader memakai asuransi pertama, yaitu share terbesar.
  - Kolom ini tidak masuk (Income)/Beban, karena biaya polis ditagihkan untuk asuransi, bukan pendapatan LCH.
- **Sheet Per Polis** mendapat kolom `Admin_Cost_OC`, `Admin_Cost_IDR`, `Stamp_Duty_OC`, dan `Stamp_Duty_IDR` setelah Premium_Discount_IDR, sehingga sekarang 52 kolom.
  - Additional discount sudah punya kolom sendiri di sheet ini: MARKETING-DISCOUNT BEBAN LCH.
- **Upload Per Polis** mengabaikan kolom admin cost dan stamp duty, sama seperti sum insured dan PPh 23. Kolom itu juga tidak ada di template.
- **Sheet Keterangan** mendapat paragraf baru untuk kolom-kolom ini. Kalimat lama "admin cost dan stamp duty tidak ditulis di rekap" sudah diganti.

## Asumsi

- **Admin cost dan stamp duty dibebankan asuransi leader,** sebagai penerbit polis. Karena itu nilainya ditulis penuh di baris leader, tidak dibagi per share. Kalau Team LCH ingin dibagi per share, cukup ubah `adminCost`/`stampDuty` di `insurerLines`.
- **Tanda additional discount mengikuti bebannya:** positif sebagai beban LCH, negatif di pembatalan, sama dengan kolom (Income)/Beban baris itu.
- **Upload Per Polis belum membaca admin cost dan stamp duty.** Polis hasil upload berisi 0, seperti sebelumnya.
- **Report lain tidak berubah:** Reserve Basis, Laporan MOM, Loss Ratio, dan OJK.

## File utama

- `lib/production-recap.ts`:
  - `insurerLines` mendapat `additionalDiscount`, `adminCost`, dan `stampDuty`;
  - kolom Rekap Produksi dan Per Polis;
  - `FIRST_INSTALLMENT_ONLY`;
  - `RECAP_POLICY_SYSTEM_VALUES`;
  - Keterangan.
- `lib/server/production-recap.ts`: posisi asuransi (leader) ikut diambil.
- Tes: `tests/additional-discount-polis.test.ts`, `tests/production-recap.test.ts`, dan `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 543 lolos. Tes baru:
  - additional discount 5% co-insurance 60/40: kolom 3.000.000 dan 2.000.000 di baris MARKETING-DISCOUNT, 0 di baris COMM;
  - dibayar penuh LCH (100%, admin 30.000, stamp 30.000): kolom 60.000.000 dan 40.000.000, sedangkan (Income)/Beban tetap 60.036.000 dan 40.024.000;
  - installment 50/50: additional discount dibagi dua;
  - admin cost 50.000 dan stamp duty 10.000 hanya di baris leader (Astra 40%), (Income)/Beban tidak berubah, dan tanpa tanda leader masuk ke asuransi pertama;
  - installment: biaya polis hanya di cicilan 1;
  - Per Polis: urutan kolom dan nilainya;
  - upload tidak menolak kolom `Admin_Cost_OC` dan `Stamp_Duty_OC`.
- **Workbook dari data lokal** (2025–2026): sheet Rekap Produksi 64 kolom, format `#,##0.00`.
  - Polis 018/LCH-PLCMT/CI-MV/XI/2026: admin 50.000 dan stamp 10.000 di baris COMM Astra Buana (leader 60%), 0 di Sinar Mas.
  - Endorsement dan pembatalan menulis biaya polisnya sendiri.
  - Data lokal belum punya polis dengan additional discount, jadi kolom itu dicek lewat tes.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Kalau upload Per Polis perlu membawa admin cost dan stamp duty, keluarkan kolomnya dari `RECAP_POLICY_SYSTEM_VALUES`, lalu tambahkan ke `COLUMNS` di `lib/policy-import.ts`. Nilai per polisnya jangan dijumlah dari baris tiap asuransi.
- Catatan terkait: `rekap-pph23-2026-12-04.md` (PR #359) dan `rekap-sum-insured-pembayaran-premi-2026-12-04.md` (PR #356).
