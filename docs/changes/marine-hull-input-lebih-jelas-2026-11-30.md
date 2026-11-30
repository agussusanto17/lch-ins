# Marine Hull: jadwal kapal diisi di Interest Insured, TSI = nilai War, dan jatuh tempo kuartal yang tepat

- **Tanggal:** 2026-11-30
- **Branch:** `feat/marine-hull-input-lebih-jelas`
- **PR:** #327
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 30 November 2026, tentang template Marine Hull (#323–#326): "masih bingung inputnya bro yang hull kemarin".

Ada dua penyebab yang terlihat saat alur input dicoba ulang:

- **Tabel kapal jauh dari tempat orang mengisi objek.** Kartu Interest Insured, tempat objek pertanggungan biasa diisi, hanya berisi ringkasan dengan tulisan "Interest diisi dari jadwal kapal di Rate & Premium". Tabelnya ada jauh di bawah, setelah Deductible & Clauses dan Lampiran.
- **Slip Marine Hull baru langsung punya satu baris kapal kosong** ("Nama kapal belum diisi"). Baris itu harus diklik untuk diisi, tapi tidak terlihat bisa diklik. Kalau user menekan "Tambah kapal", baris kosong tetap tertinggal dan release tertahan.

Harry lalu mengirim screenshot slip yang ia isi. Dari situ terlihat dua masalah lagi:

- **Total Interest Insured 395.849.493.898** untuk satu kapal dengan H&M 158.339.797.559,20, IV 39.584.949.389,80, dan War 197.924.746.949. Sejak #326, TSI menjumlahkan ketiganya. Harry: "beda itu total TSI 300an … iya untuk nilai WARnya". Jadi TSI = 197.924.746.949, yaitu nilai War (= H&M + IV).
- **Kapal palsu "VESSELS AS PER SCHEDULE ATTACHED".** Teks interest menjadi “VESSELS AS PER SCHEDULE ATTACHED” & 1 OTHER, lalu “““VESSELS AS PER SCHEDULE ATTACHED”””. Saat saklar "Pakai jadwal kapal" dimatikan lalu dinyalakan, interest bawaan jadwal dibaca sebagai kapal baru, dan tanda kutipnya bertambah setiap kali saklar diulang.

Saat mengambil screenshot panduan, ditemukan juga dua kesalahan di installment:

- **Jatuh tempo bawaan untuk periode "22 Des 2025 s/d 21 Des 2026"** (both days inclusive, seperti CI Patria) dihitung 11 bulan. Akibatnya 4x cicilan jatuh tiap 2 bulan (Des, Feb, Apr, Jun), bukan per kuartal. Ini berlaku untuk semua slip, bukan hanya Marine Hull.
- **Keterangan di editor salah dengan pola "IV & War di cicilan 1"**:
  - tertulis "Cicilan ke-1 termasuk admin cost dan stamp duty IDR 307.033.069,27", padahal angka itu premi IV + War;
  - dasar persennya disebut "premi setelah diskon", padahal yang dimaksud premi H&M.

## Yang berubah

- **Jadwal kapal pindah ke kartu Interest Insured,** tepat di bawah saklar "Pakai jadwal kapal". Kartu Rate & Premium kini menampilkan premi per section dari jadwal, dengan keterangan bahwa premi dihitung dari jadwal kapal di Interest Insured.
- **Slip Marine Hull baru mulai tanpa kapal.** Tabel kosong menampilkan keterangan dan dua tombol jelas, **Tambah kapal** dan **Upload Excel**. Tombol yang sama, ditambah **Cetak jadwal kapal**, muncul di bawah tabel setelah ada kapal.
- **Nama kapal tampil sebagai link** (biru, bergaris bawah), dengan keterangan "Klik nama kapal untuk mengubah atau menghapusnya".
- **Jatuh tempo bawaan cicilan menghitung tanggal akhir polis ikut dijamin.** 22 Des 2025 s/d 21 Des 2026 dengan 4x cicilan jatuh tempo 22 Des, 22 Mar, 22 Jun, dan 22 Sep. Periode sampai tanggal yang sama tahun berikutnya hasilnya tetap sama seperti sebelumnya.
- **Keterangan editor cicilan dengan pola IV & War di cicilan 1:**
  - "Installment … dari premi H&M setelah diskon (…)";
  - "Cicilan ke-1 termasuk premi IV & War …", ditambah admin cost dan stamp duty bila ada.
- **Tabel rincian cicilan per section** tanpa "IDR" di tiap sel. Mata uangnya sudah ada di judul tabel.
- **TSI jadwal kapal, per kapal: H&M + IV (+AOI), atau nilai War bila lebih besar.**
  - Nilai War tidak dijumlahkan lagi karena menjamin nilai kapal yang sama. Ini membatalkan aturan jumlah dari #326.
  - Contoh: kapal Harry 197.924.746.949. Jadwal Patria 4 kapal 1.023.443.564.216.
  - Polis War saja tetap ber-TSI nilai War.
- **Kapal palsu tidak terbentuk lagi:**
  - Menyalakan saklar jadwal kapal tidak lagi membaca interest dan baris premi hasil jadwal sebagai kapal.
  - Mematikan lalu menyalakan saklar dalam sesi yang sama mengembalikan jadwal sebelumnya utuh.
  - Kapal bernama "… AS PER SCHEDULE ATTACHED" yang terlanjur tersimpan dibuang saat jadwal dibaca, lalu ikut bersih saat slip disimpan.

## File utama

- `components/underwriting/placing-slip-form.tsx`: jadwal kapal di Interest Insured, ringkasan premi di Rate & Premium.
- `components/underwriting/slip-hull-schedule.tsx`: tabel kosong dengan tombol, nama kapal sebagai link, dan tombol di bawah tabel.
- `lib/marine-hull.ts`:
  - `newHullSchedule()` tanpa kapal;
  - `hullSumInsured` per kapal, nilai terbesar antara H&M + IV dan War;
  - `isScheduleArtifact`, dan `cleanHullSchedule` membuang kapal palsu.
- `components/underwriting/slip-model.ts`: `hullScheduleFromItems` melewati interest hasil jadwal.
- `lib/premium-installments.ts`: periode dihitung sampai sehari setelah tanggal akhir.
- `components/shared/installment-editor.tsx`: label `baseLabel` dan `chargesLabel`.
- `components/underwriting/hull-installments.tsx`.
- `tests/premi-installment.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.
- **Slip yang sudah punya jadwal cicilan tidak berubah.** Perbaikan jatuh tempo hanya berlaku saat jumlah cicilan dipilih atau diganti.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 471 lolos. Tes baru:
  - jatuh tempo 4x untuk 22 Des 2025 s/d 21 Des 2026, dan untuk periode tanggal sama tahun berikutnya;
  - TSI Patria 1.023.443.564.216;
  - saklar dimatikan lalu dinyalakan tidak membuat kapal;
  - kapal "VESSELS AS PER SCHEDULE ATTACHED" dibuang saat dibaca.
- **Lokal, Playwright,** slip baru Marine Hull dengan contoh 4 kapal Patria:
  - Interest Insured menampilkan tabel kosong dengan tombol Tambah kapal / Upload Excel.
  - Upload 4 kapal: tabel dan total per section sama dengan sheet Patria.
  - Rate & Premium 4x cicilan: jatuh tempo per kuartal, cicilan 1 = 1.504.462.039,40.
  - Simpan Draft, lalu cetak Placing Slip dan Jadwal Kapal. Total Interest Insured dan Total Sum Insured di cetakan sama-sama 1.023.443.564.216.
  - Screenshot yang sama dipakai untuk panduan input ke Harry.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
