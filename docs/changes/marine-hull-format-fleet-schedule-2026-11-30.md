# Marine Hull: format jadwal kapal Fleet Schedule untuk klien non-Patria

- **Tanggal:** 2026-11-30
- **Branch:** `feat/marine-hull-fleet-schedule` (ditumpuk di atas `fix/marine-hull-cetak-patria`, #328)
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 30 November 2026: "non patria ada juga format lampiran seperti ini bro", dengan gambar Fleet Schedule PT Trijaya Global Marindo.

- **Judul di tengah:** nama tertanggung, `PERIOD - 29/06/2026 TO 28/06/2028`, dan `FLEET SCHEDULE`.
- **Kolom:** NO, VESSEL, TYPE, IMO NO., BUILT, GRT, HP, CLASS, FLAG, EXPIRY H&M INSURED VALUE (IDR), EXPIRY H&M RATE, EXPIRY H&M PREMIUM (IDR), OWNERS, dan MORTGAGEES.
- **Total di bawah tabel:** di bawah kolom nilai dan premi, yaitu IDR 166.000.000.000 dan IDR 1.079.000.000 untuk 10 kapal.

Format yang sudah ada belum cocok. Patria tidak punya IMO, HP, owners, dan mortgagees. MHL punya puluhan kolom lain dan nilai tahun lalu.

## Yang berubah

- **Format jadwal ketiga, "Fleet Schedule",** di samping Patria (ringkas) dan MHL (lengkap). Bisa dipilih di Interest Insured.
- **Isian kapal Fleet Schedule:** IMO no., HP, Owners, dan Mortgagees, selain kolom Patria. Nilai dan rate per section sama dengan Patria: (A) H&M, (B) IV, dan (C) War.
- **Upload Excel:**
  - **Pengenalan format:**
    - file dengan kolom IMO, HP, OWNERS, atau MORTGAGEES, tanpa kolom khusus MHL, terbaca sebagai Fleet Schedule;
    - kolom khusus MHL adalah NRT, DWT, dimensi, cover, deductible, AMD, GA, AOI, managers, atau nilai tahun lalu.
  - Judul berawalan "EXPIRY" atau "EXPIRING" (misalnya EXPIRY H&M INSURED VALUE) dibaca sebagai nilai jadwal.
  - Judul HP dibaca sebagai HP.
  - **Isi sel:**
    - HP dua baris di satu sel menjadi "2 X 1100 / 2 X 1450";
    - owners dan mortgagees tetap per baris, di semua format.
  - Tombol **Template Fleet Schedule** ditambahkan di samping Template Patria dan MHL.
- **Dokumen Jadwal Kapal format Fleet Schedule,** A4 landscape, seperti contoh Trijaya:
  - judul di tengah (tertanggung, PERIOD - dd/mm/yyyy TO dd/mm/yyyy, FLEET SCHEDULE), tebal bergaris bawah;
  - kolom IV dan War hanya dicetak bila section-nya dipakai; jadwal H&M saja persis seperti contoh;
  - total nilai dan premi di bawah tabel, dengan garis atas dan bawah;
  - huruf 8px, jadi 10 kapal dengan mortgagees panjang muat satu halaman.
- **Kapal terakhir dan baris total selalu di halaman yang sama,** di semua format. Sebelumnya total bisa terpisah sendiri ke halaman berikutnya.
- **Slip format Fleet Schedule dicetak seperti CI** (#328): INTEREST SECTION (A)/(B)/(C), teks VESSEL "… & N OTHERS (AS PER SCHEDULE ATTACHED)", dan klausula per section.

## File utama

- `lib/marine-hull.ts`:
  - format `fleet`, `HULL_FORMATS`, `isCiFormat`;
  - kolom `HULL_COLUMNS.fleet` dan `hullScheduleColumns`;
  - section dan teks cetak bersama dengan Patria.
- `lib/marine-hull-import.ts`: pengenalan Fleet Schedule, awalan EXPIRY, HP, dan isi sel per baris.
- `components/documents/hull-documents.tsx`: layout Fleet Schedule, serta kapal terakhir dan total satu halaman.
- `components/underwriting/slip-hull-schedule.tsx` dan `components/underwriting/hull-upload.tsx`: pilihan format, isian kapal, dan template.
- `app/(app)/placement/actions.ts` dan `prisma/schema.prisma`: format `fleet` diterima. Yang diubah hanya komentar kolom; tidak ada migrasi.
- `tests/marine-hull.test.ts`.

## Dampak

- **Database:** tidak ada migrasi. `hull_schedule.format` boleh berisi `"fleet"`.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan. PR ini ditumpuk di atas #328, jadi merge #328 dulu.
- **Jadwal Patria dan MHL yang sudah ada tidak berubah,** kecuali kapal terakhir dan total kini selalu satu halaman.
- **Judul kolom di sistem tanpa kata "EXPIRY",** karena nilainya adalah nilai slip itu sendiri. File berjudul EXPIRY tetap bisa diupload.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 476 lolos. Tes baru:
  - upload Fleet Schedule Trijaya (judul 3 baris, EXPIRY H&M, IMO, HP, owners, mortgagees, baris total dilewati): 10 kapal, total 166.000.000.000, premi 1.079.000.000;
  - kolom dokumen hanya section yang dipakai; slip Fleet dicetak seperti CI; format tersimpan.
- **Lokal, Playwright:** slip uji dengan upload file seperti Fleet Schedule Trijaya.
  - Format otomatis menjadi Fleet Schedule, dengan 10 kapal di tabel.
  - Drawer kapal menampilkan IMO no. dan HP.
  - Cetak Jadwal Kapal satu halaman seperti contoh.
  - Placing Slip dicetak seperti CI, dengan SECTION (A) saja.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
