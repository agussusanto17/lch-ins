# Grouping Insured jadi daftar Master Data dan melekat di klien

- **Tanggal:** 2026-12-04
- **Branch:** `feat/grouping-insured-master`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Team LCH lewat Agus (4 Desember 2026): "Buat Grouping insured".

Sebelumnya Grouping Insured hanya teks bebas di form polis ("Contoh: Grup Sinar Mas"):

- tidak ada daftar grup, jadi ejaan bisa berbeda per polis. Di file simulasi Rekap Produksi Januari–Juni 2026 ada 168 nama grup untuk 274 tertanggung, termasuk "D BEST GROUP" dan "D'BEST GROUP";
- polis yang dicatat otomatis dari CI selalu tanpa grup;
- Rekap Produksi dan Loss Ratio memakai grup polis (atau polis induknya), lalu nama klien.

Di data yang sama, satu tertanggung bisa masuk grup berbeda di polis berbeda. Jadi grup dibuat sebagai daftar di Master Data dan melekat di klien sebagai isian awal, dan polis tetap boleh memilih grup lain.

## Yang berubah

- **Master Data > Nilai Pilihan Dropdown:** kategori baru **Grouping Insured** (lookup `grouping_insured`).
  - Kategori ini tetap tampil walau belum ada isinya, begitu juga kategori pilihan form klien lainnya.
  - Nama grup yang diganti di sini ikut diganti di polis yang memakai nama lama, supaya report tetap membaca satu grup.
- **Database Klien:**
  - isian Grouping Insured di form klien, dipilih dari daftar Master Data;
  - grup tampil di detail klien, ikut di export, dan bisa dicari dari kotak cari.
- **Form polis:**
  - Grouping Insured jadi pilihan dari Master Data, bisa dicari;
  - terisi otomatis dari grup klien saat klien atau slip dipilih, selama petugas belum memilih grup lain;
  - grup tersimpan yang tidak ada di daftar (misalnya sudah dinonaktifkan) tetap tampil.
- **Polis otomatis dari CI:** grup diambil dari klien slip.
- **Upload polis:**
  - Grouping Insured kosong di NEW dan RENEWAL memakai grup klien yang cocok;
  - ENDORSE, CANCEL, dan deklarasi tetap kosong, supaya report memakai grup polis induknya;
  - nama grup ditulis dengan ejaan Master Data ("grup sit" jadi "GRUP SIT");
  - nama grup yang belum ada ditambahkan ke Master Data setelah polisnya tersimpan. Penambahan ini tercatat di audit dan disebut di notifikasi hasil upload ("1 Grouping Insured baru masuk Master Data.");
  - sheet Petunjuk template diperbarui.
- **Report:** urutan akun Grouping Insured jadi grup polis → grup polis induk → **grup klien** → nama klien → nama tertanggung. Berlaku untuk Rekap Produksi (kolom Grouping Insured), Reserve Basis Bulanan (akun per baris), serta Loss Ratio Akun dan daftar akunnya.
- **Audit:** label `groupingInsuredId` dan `groupingInsured` jadi "Grouping Insured".

## File utama

- `prisma/schema.prisma`, `prisma/migrations/20261204100000_grouping_insured_master/`: kolom `clients.grouping_insured_id`, daftar awal, isian awal klien.
- `lib/form-options.ts`: `grouping_insured` di `FORM_LOOKUP_TYPES`, `groupingInsuredItems`, `groupingInsuredCode`.
- `lib/server/master-data.ts`: kategori form selalu tampil; ganti nama grup ikut ke polis.
- `lib/server/clients.ts`, `components/marketing/client-form.tsx`, `client-detail.tsx`, `client-table.tsx`, `app/(app)/marketing/actions.ts`.
- `components/policies/policy-form.tsx`, `lib/server/auto-policies.ts`.
- `lib/policy-import.ts`, `lib/server/policy-import.ts`, `components/policies/policy-upload.tsx`.
- `lib/server/production-recap.ts`, `lib/server/loss-ratio-report.ts`.
- `tests/grouping-insured.test.ts`.

## Dampak

- **Database:** migrasi `20261204100000_grouping_insured_master`.
  - Menambah kolom `clients.grouping_insured_id` (FK ke `lookup_values`, `ON DELETE SET NULL`).
  - Daftar awal Grouping Insured diisi dari semua nama grup yang sudah tertulis di polis, persis seperti tersimpan (hanya spasi di ujung dibuang). Kodenya dibentuk dari nama. Nama berbeda dengan kode sama mendapat akhiran `_2`, `_3`, supaya tidak ada yang hilang: "D BEST GROUP" jadi `D_BEST_GROUP` dan "D'BEST GROUP" jadi `D_BEST_GROUP_2`. Aturan ini sudah dicoba ke 168 nama di file simulasi: semua mendapat kode unik.
  - Klien yang semua polisnya memakai satu grup langsung mendapat grup itu. Klien dengan grup berbeda per polis dibiarkan kosong.
  - Teks grup di polis tidak diubah.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan saat build (Vercel dan VPS). Setelah merge, sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build` (migrasi jalan di DB lokal): lolos.
- `node --import tsx --test tests/*.test.ts`: 526 lolos. Tiga tes baru:
  - kode grup dan akhiran;
  - pilihan dropdown tanpa nama kembar, ditambah grup tersimpan;
  - upload: grup kosong ikut klien, isian file dan perubahan polis tidak ditimpa.

  Baris tes upload menulis diskon, komisi, dan EF 0, jadi tetap sah setelah #352 (kolom itu wajib) di-merge.
- **Cek di browser lokal dengan sesi uji:**
  - Master Data: kategori Grouping Insured berisi GRUP SIT dari migrasi; grup baru bisa ditambah.
  - Form klien: grup dipilih, tersimpan, tampil di detail, dan tercatat di audit klien.
  - Form polis: memilih klien bergrup mengisi grupnya; klien tanpa grup mengosongkannya; grup yang dipilih manual tidak ditimpa saat klien diganti.
  - Upload 3 polis uji:
    - grup kosong untuk klien bergrup terisi grup klien;
    - "GRUP UPLOAD UJI" masuk Master Data dengan kode `GRUP_UPLOAD_UJI`, tercatat di audit, dan disebut di notifikasi;
    - "grup sit" tersimpan sebagai "GRUP SIT".
  - Ganti nama "GRUP UPLOAD UJI" di Master Data ikut mengganti teks grup polisnya.
  - Data Rekap Produksi: polis lama PAR/2025/JKT/0871 dan endorsement-nya (tanpa grup) terbaca dengan grup kliennya.
  - Polis, grup, audit, dan sesi uji dihapus lagi, dan klien uji dikembalikan.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Polis menyimpan nama grup sebagai teks, bukan id.** Ini supaya report lama tidak berubah dan polis boleh beda grup dari kliennya. Akibatnya:
  - **ganti nama** di Master Data ikut ke polis, tapi hanya untuk nama yang sama persis (spasi di ujung diabaikan);
  - **menonaktifkan** grup tidak mengubah polis;
  - **menghapus** grup mengosongkan grup klien (FK `SET NULL`), tapi teks di polis tetap.
- **Polis lama tanpa grup tidak diisi otomatis.** Report memakai grup kliennya. Membuka polis itu di form tetap menampilkan Grouping Insured kosong.
- **Menambah grup lewat Master Data tetap wajib mengisi kode,** seperti kategori lain. Grup dari upload mendapat kode otomatis.
- **Grup kembar dari data lama** (misalnya "D BEST GROUP" dan "D'BEST GROUP") tetap dua entri. Cara merapikannya: ganti nama salah satu jadi nama yang lain (polisnya ikut), lalu nonaktifkan entri yang tidak dipakai.
