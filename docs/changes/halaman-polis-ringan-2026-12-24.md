# Halaman polis tetap cepat saat datanya belasan ribu

- **Tanggal:** 2026-12-24
- **Branch:** `fix/halaman-polis-ringan`
- **PR:** (menyusul)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Setelah rekap finance Januari–Maret 2026 diupload (lihat `upload-polis-rekap-finance-2026-12-23.md` dan `kurs-source-dari-rekap-finance-2026-12-23.md`), Policy Database berisi hampir 15 ribu polis. Policy Database, Dashboard, dan Report Operational jadi butuh 7–8 detik untuk dibuka di produksi.

Penyebabnya bukan database. Ketiga halaman itu mengirim semua polis ke browser (sekitar 27 MB per buka), lalu browser yang menyaring dan menjumlahkan. Halaman Klaim dan detail klien berpola sama. Finance akan mengupload bulan berikutnya, jadi tanpa perbaikan waktunya terus naik.

## Yang berubah

### Cara halaman mengambil data

- **Server yang menyaring, menghitung, dan membagi per halaman.** Browser hanya menerima baris yang tampil dan angka ringkasannya.
- **Policy Database dan Report Operational menyimpan filternya di URL.** Muat ulang dan tombol Back tidak menghilangkan filter, dan tautannya bisa dibagikan.
- **Pilihan polis di form dicari di server sambil mengetik:** polis induk, polis MOP, Polis Nota EF MAG, dan polis di form klaim. Daftarnya 30 teratas. Enter diabaikan selama pencarian berjalan, supaya tidak memilih hasil lama atau mengirim form.
- **No. polis dobel diperiksa server saat disimpan.** Pesannya tetap tampil di isian No. Polis.
- **Export Excel dan CSV mengambil 1.000 baris per permintaan.** Isi dan kolomnya tidak berubah.
- **Upload Excel dan upload deklarasi** memuat data pembanding saat file dipilih, dan halaman diperbarui sekali di akhir. Sebelumnya setiap 100 polis memuat ulang seluruh halaman.

### Yang terlihat berbeda oleh pengguna

- **Dashboard, Renewal Mendatang:** 10 polis terdekat dengan keterangan "10 terdekat dari N polis". "Lihat semua" langsung membuka Renewal Notice 60 hari. Role tanpa menu Marketing tetap melihat daftar lengkap, tanpa tautan "Lihat semua" yang memang tidak bisa mereka buka.
- **Dashboard, klien baru bulan ini:** batas bulannya WIB. Sebelumnya klien yang dicatat tanggal 1 sebelum pukul 07.00 terhitung bulan lalu.
- **Urutan polis dengan tanggal berakhir yang sama** sekarang tetap: yang dicatat terakhir dulu, lalu nomor polis.
- Jumlah data di bawah tabel memakai pemisah ribuan.

## File utama

- `lib/server/policy-list.ts`: daftar Policy Database per halaman, hitungan tab, total premi, dan baris export.
- `lib/server/policy-lookup.ts`: pencarian polis di form dan data pembanding upload.
- `lib/server/production-summary.ts`: jumlah premi dan brokerage per kelompok dari database, dipakai Dashboard dan Report Operational.
- `lib/server/dashboard.ts`, `lib/server/operational-report.ts`: angka kedua halaman itu.
- `lib/policy-filter.ts`, `lib/report-range.ts`, `lib/url-query.ts`: filter dan halaman di URL.
- `components/shared/form-fields.tsx`: `AsyncSearchSelect`, pilihan yang dicari di server.

## Dampak

- **Database:** tidak ada migrasi dan tidak ada data yang diubah.
- **Env:** tidak ada.
- **Deploy:** cukup sinkronkan fork setelah merge.

## Verifikasi

Database salinan lokal dengan hampir 15 ribu polis. Versi lama (main `9471e35`) dan versi baru dijalankan berdampingan.

| Halaman | Lama | Baru |
| --- | --- | --- |
| Policy Database | 1,40 detik, 26,5 MB | 0,05 detik, 0,3 MB |
| Dashboard | 1,39 detik, 26,8 MB | 0,05 detik, 0,1 MB |
| Report Operational | 1,38 detik, 26,4 MB | 0,07 detik, 0,1 MB |
| Klaim | 0,92 detik, 7,1 MB | 0,03 detik, 0,1 MB |
| Detail klien dengan hampir 10 ribu polis | 0,93 detik, 18,0 MB | 0,05 detik, 0,2 MB |

Itu waktu server lokal, median. Produksi lebih lambat karena berkasnya juga harus diunduh.

- **Angka dan isi sama dengan versi lama:**
  - Export Policy Database: seluruh baris di 35 kolom, juga dengan filter. Yang berbeda hanya urutan polis dengan tanggal berakhir yang sama.
  - Dashboard: semua angka dan grafik.
  - Report Operational: enam periode (tahun, kuartal, bulan, bulan kosong, dan dua rentang tanggal), termasuk export-nya. Di kolom Cek Dobel hanya urutan nomornya yang berbeda.
  - Notifikasi lonceng dan pilihan placing slip di form polis.
- **Dicoba di layar:** filter, tab, paging, tambah dan edit polis, endorsement, cancellation, deklarasi, Polis Nota EF MAG, berkas polis, hapus polis, klaim baru dan edit klaim, upload Excel (termasuk baris gagal dan polis yang sudah ada), upload deklarasi, dan layar 375 px.
- **Hak akses:** delapan halaman untuk role Admin, Klaim, Finance, dan Marketing sama dengan versi lama, kecuali tautan "Lihat semua" di atas.
- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos. `node --import tsx --test tests/*.test.ts`: 626 lolos.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Jangan kirim semua polis ke komponen browser lagi.** `listPolicies` sekarang mewajibkan `where`, dan koleksi polis di `lib/store.ts` dihapus.
- **Dua aturan ada di dua tempat, ubah keduanya bersamaan:** status polis (`policyStatus` dan `statusWhere`) dan polis yang bisa di-renew (`renewalCandidates` dan `renewalWhere`).
- **`policyListOrder` harus diakhiri kolom yang unik.** Satu kelompok upload punya waktu dibuat yang sama; tanpa nomor polis, satu baris bisa muncul di dua halaman.
- **Prisma tidak meng-escape `%` dan `_`** di pencarian. Pakai `escapeLike`.
- Halaman Report tidak disentuh karena sudah cepat: datanya baru dihitung saat diunduh.
- Belum dikerjakan: label sumbu Y grafik produksi di Dashboard terpotong untuk nilai besar. Ini sudah ada sebelum perubahan ini.
