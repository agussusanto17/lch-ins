# Loss Ratio per Asuransi: tampilan sama dengan laporan MAG (COB.pdf)

- **Tanggal:** 2026-12-02
- **Branch:** `feat/loss-ratio-format-mag`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 2 Desember 2026, mengirim gambar laporan MAG "PT ASURANSI MULTI ARTHA GUNA TBK. AS OF OKTOBER 2026", isinya sama dengan `documents/report template/COB.pdf`. Pesannya: "kita udah pernah buat report yang per cob kan ?", lalu "buatin PR biar sama persis kayak gambar MAG".

Report Loss Ratio per Asuransi ([report-ojk-loss-ratio-2026-11-21.md](report-ojk-loss-ratio-2026-11-21.md), #299) sudah berisi angka yang sama: per COB per tahun, gross, net, klaim, dan dua rasio. Tampilannya masih gaya report sistem:

- catatan cara hitung di baris 2–4;
- header berwarna dengan judul kolom huruf kecil;
- baris "Total";
- angka tanpa desimal;
- tahun berjalan ditulis "2026 s/d 31 Okt 2026".

## Yang berubah

Sheet per asuransi sekarang mengikuti COB.pdf.

- **Judul:**
  - Nama asuransi huruf besar, Calibri 16 tebal.
  - "AS OF OKTOBER 2026", Calibri 14 tebal. Bulan dan tahunnya dari tanggal akhir periode.
  - Keduanya di tengah kolom A–F.
- **Tabel per COB:**
  - Label COB tebal di atas tabel.
  - Header huruf besar tebal tanpa warna isi, dengan pemenggalan baris seperti template: "SUM OF GROSS / PREMIUM", "RATIO BASE ON / NET PREMIUM".
  - Semua sel berbingkai hitam tipis.
  - Lebar kolom dan tinggi header diukur dari COB.pdf.
- **Kolom TAHUN:**
  - Ditulis sebagai angka tahun.
  - Tahun terakhir yang belum penuh ditulis "as at 31 Oktober".
  - Periode yang berakhir 31 Desember tetap memakai angka tahun.
- **Angka:**
  - Format Accounting dua desimal seperti Excel MAG: nol tampil "-", minus di kiri sel.
  - Rasio 0,00%.
- **Rumus Excel, seperti template:**
  - Rasio: `=IF(B5=0,"-",D5/B5)`.
  - Baris total: `=SUM(...)`.
  - Angka yang dikoreksi manual ikut mengubah total.
  - Dasar 0 ditulis "-"; COB.pdf menampilkan #DIV/0! di situ.
- **Baris total:**
  - Tanpa label, huruf tebal.
  - Hijau (#00B050) bila klaim tidak melebihi net premium, merah (#FF0000) bila melebihi.
- **Catatan akun:**
  - Akun (grouping insured) dengan klaim terbesar, ditulis di kolom G kanan tabel.
  - Tanpa judul kolom dan tanpa bingkai, hanya di baris yang berklaim.
  - Tabel ALL BISNIS tanpa catatan.
- **Urutan tabel:**
  - Property, Motor Vehicle, Marine Cargo, Engineering, Liability, General Accident, Miscellaneous, Marine Hull, Health.
  - Lalu COB lain urut kode, dan terakhir ALL BISNIS.
  - Sebelumnya urut kode, sehingga Marine Hull (04) ada di urutan keempat.
- **Cetak:** A4 portrait, selebar satu halaman.
- **Sheet Keterangan (baru, paling akhir):** periode, cara hitung net premium dan klaim, arti catatan akun dan warna total, serta tanggal dibuat. Isinya pindahan baris 2–4 setiap sheet asuransi.

**Tidak berubah:**

- Angka gross, net, klaim, dan pembagian tahun polis.
- Pilihan asuransi di dialog: kosong berarti satu sheet per asuransi.
- Report Loss Ratio Akun per Asuransi.

## File utama

- `lib/loss-ratio-report.ts`:
  - urutan COB (`MAG_COB_ORDER`);
  - penulis sheet MAG (`writeMagTable`, `magAsOf`, `magYearLabel`, `magTotalLoss`);
  - sheet Keterangan.
- `tests/report-ojk-loss-ratio.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah khusus. Setelah merge, sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 502 lolos. Tes baru:
  - judul, merge A1:F1, urutan tabel, dan "as at 31 Oktober";
  - rumus rasio dan SUM, format Accounting dan 0,00%;
  - total merah bila klaim melebihi net premium, hijau bila tidak;
  - rasio "-" untuk premi 0, catatan akun tanpa judul kolom, ALL BISNIS tanpa catatan;
  - label tahun untuk periode yang berakhir 31 Desember dan 5 Juni.
- **Sampel dari angka COB.pdf:** semua tabel template dibaca dari PDF lalu dijadikan polis dan klaim uji, kemudian workbook dibuat dengan `fillInsurerCobLossRatio`.
  - Total per COB sama dengan template, dengan selisih paling banyak 2 sen. Template menjumlah nilai yang desimalnya lebih dari dua.
  - Hanya total Liability yang merah (120,38% / 136,26%), sama dengan template.
- **Lokal, panel browser:** dialog Loss Ratio per Asuransi, semua asuransi, 1 Jan 2021 – 31 Okt 2026.
  - File yang terunduh berisi 9 sheet asuransi dan Keterangan.
  - A1:F1 dan A2:F2 di-merge, header dua baris setinggi 32,25.
  - Baris "as at 31 Oktober", rumus SUM, dan rumus rasio ada.
  - Sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Batas warna total:** "klaim melebihi net premium" adalah tafsiran dari COB.pdf.
  - Template hanya memerahkan Liability (120,38% / 136,26%). Health (78,94% / 92,87%) tetap hijau, jadi batasnya 100%.
  - Template tidak menunjukkan apakah dasarnya gross atau net. Kalau MAG memakai gross, ganti `magTotalLoss`.
- **Judul dan nama COB ikut Master Data**, jadi bisa beda sedikit dari COB.pdf:
  - "PT ASURANSI MULTI ARTHA GUNA TBK" tanpa titik, COB.pdf "TBK.";
  - "MARINE HULL", COB.pdf "HULL".
- **Catatan akun di COB.pdf ditulis manual oleh MAG,** misalnya "CASH IN SAFE" di baris tanpa klaim. Sistem mengisi akun dengan klaim terbesar.
- **ALL BISNIS di COB.pdf tidak memasukkan Health 2024** (gross 17.943.750, net 15.252.187,50). Sistem menjumlah semua COB, jadi total ALL BISNIS sistem lebih besar sebesar baris itu.
- **Nama sheet maksimal 31 karakter,** jadi "PT Asuransi Multi Artha Guna Tbk" menjadi "PT Asuransi Multi Artha Guna Tb". Judul di dalam sheet tetap lengkap.
- **Jebakan exceljs:**
  - `cell.value` tidak mengembalikan hasil rumus yang bernilai 0.
  - Tanda `\` di format angka hilang saat file dibaca ulang.
  - File yang ditulis tetap benar (`<v>0</v>`, `\-* #,##0.00_-`). Karena itu tes format angka memeriksa workbook sebelum dibaca ulang.
