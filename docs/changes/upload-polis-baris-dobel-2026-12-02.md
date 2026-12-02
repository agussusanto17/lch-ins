# Upload polis: baris dobel ditandai, tidak dijumlah

- **Tanggal:** 2026-12-02
- **Branch:** `fix/upload-polis-baris-dobel`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry mencoba upload polis (#348) dengan data yang sengaja dibuat dobel: "gw udah coba buat data gw buat dobel tapi pas upload terupload keterangan 4 tapi di produksi cuma 2 ya ?". File ujinya `template-upload-polis-per-polis-test.xlsx`, 4 baris untuk satu polis (45020126001908, RENEWAL, MAG):

- baris 2: premi 6.250.000, komisi 625.000, EF 937.500;
- baris 3: premi 0, `Commission_OC` −937.500. Ini EF yang di rekap asuransi ditulis sebagai baris sendiri;
- baris 4 dan 5: salinan baris 2 dan 3.

**Penyebabnya kesalahan desain #348.** Baris kedua untuk polis dan asuransi yang sama dijumlah, dengan anggapan itu cicilan. Akibatnya:

- Polis itu terbaca dengan premi **12.500.000** (seharusnya 6.250.000) dan brokerage **25%** (seharusnya 10%).
- Tidak ada tanda dobel.
- Dialog menampilkan 4 karena menghitung baris Excel, sedangkan Rekap Produksi menulis 2 baris (COMM dan EF) dari satu polis.

**Menjumlah ataupun membuang baris kembar sama-sama salah bila tanpa nomor cicilan.** Di contoh rekap Januari–Juni 2026, ada 54 baris COMM yang nilainya sama persis dengan baris lain polis dan asuransi yang sama. Sebanyak 52 di antaranya beda nomor cicilan, jadi cicilan sah.

## Yang berubah

- **Baris kedua untuk polis dan asuransi yang sama menahan polisnya,** kecuali barisnya bernomor cicilan. Baris bermasalah dilaporkan per nomor baris:
  - **sama persis** dengan baris lain: ditandai dobel. Hapus salah satu, atau isi Instl bila cicilan;
  - **premi 0 tapi `Commission_OC` terisi**, dan nilainya sama dengan `EF_OC` baris utama: EF-nya sudah tercatat, hapus baris itu;
  - **premi 0 tapi `Commission_OC` terisi**, dan EF-nya belum ada di baris utama: pindahkan ke `EF_OC`;
  - **nilainya beda:** gabungkan jadi satu baris, atau isi Instl.
- **Kolom baru `Instl`** di template (boleh kosong), isinya nomor cicilan 1, 2, dan seterusnya.
  - Baris dengan nomor berbeda dijumlah.
  - Nomor yang sama dua kali, atau sebagian bernomor dan sebagian kosong, ditahan.
  - Template lama tanpa kolom ini tetap bisa dipakai.
- **Satu baris gagal menahan seluruh polisnya.** Sebelumnya, polis co-insurance yang asuransi keduanya tidak dikenal tetap tersimpan dengan premi sebagian dan share 100% di asuransi pertama.
- **Dialog:**
  - peringatan "N baris dobel di file ini" berisi pasangan nomor barisnya;
  - jumlah polis ditulis bersama jumlah baris, misalnya "2 polis siap disimpan dari 5 baris Excel";
  - angka ringkasan diberi keterangan dihitung per baris.
- **Tidak berubah:** nomor yang sudah ada dilewati, dan polis yang isinya sama tapi nomornya beda tetap disimpan dengan tanda Dobel?.

## File utama

- `lib/policy-import.ts`: `repeatIssues`, kolom `Instl`, dan penahanan polis yang barisnya gagal.
- `components/policies/policy-upload.tsx`: peringatan baris dobel dan jumlah polis serta baris.
- `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tanpa migrasi. Setelah merge, sinkronkan fork.
- **Data yang sudah diupload dengan versi #348** (live 2 Desember 17.34 WIB) perlu dicek bila filenya punya baris kembar, baris cicilan, atau baris EF terpisah. Polisnya bisa tersimpan dengan premi atau komisi yang terlalu besar. Perbaikannya: hapus polis itu di Policy Database, lalu upload ulang setelah file dirapikan.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 517 lolos. Tiga tes baru: kasus file Harry, cicilan bernomor dan tidak jelas, dan satu baris gagal menahan polisnya.
- **File uji Harry diputar ulang di browser lokal:**
  - 0 polis tersimpan;
  - baris 4 dan 5 ditandai dobel;
  - baris 3 dijelaskan sebagai EF yang sudah tercatat.
- **Versi rapinya di browser lokal:**
  - 5 baris jadi 2 polis: satu baris tunggal dan satu polis 4 cicilan bernomor.
  - Premi masing-masing 6.250.000 dan brokerage 10%. Polis pertama ber-EF 15% dan diskon 937.500, sama dengan rekap asuransi.
  - Upload ulang file yang sama dilewati.
- Data uji dan sesi dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Dua data dengan no. polis yang sama persis tidak bisa dicatat berdua,** karena no. polis unik di database. Karena itu dobel seperti ini ditandai saat upload, bukan dicatat dua kali lalu ditandai di report.
- **Jadwal cicilan tidak dibuat dari kolom Instl.** Nilainya dijumlah jadi premi setahun; tanggal jatuh tempo tidak ada di file.
