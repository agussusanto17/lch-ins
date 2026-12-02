# Marine Hull: saklar "IV & War in advance" ikut tersimpan

- **Tanggal:** 2026-12-02
- **Branch:** `fix/hull-iv-war-advance-tersimpan`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Ketemu saat membuat panduan polis 12 + 12. Saklar "IV & War dibayar penuh di cicilan 1 / cicilan pertama tiap periode polis" (#325, #339) menyala di form, tapi setelah slip disimpan dan dibuka ulang saklarnya mati.

Penyebabnya validasi simpan slip (`hullSchedule` di `app/(app)/placement/actions.ts`): hanya `format` dan `vessels` yang diteruskan, jadi zod membuang `ivWarInAdvance` sebelum sampai ke server.

**Akibat setelah slip dibuka ulang:**
- persen cicilan di editor tampil sebagai persen premi total, bukan persen H&M;
- rincian cicilan per section membagi IV & War ke semua cicilan.

**Tidak terdampak:** persen cicilan yang tersimpan, nominal cicilan polis, dan pemecahan polis per tahun (#343). Semuanya tetap benar karena dihitung dari persen tersimpan.

## Yang berubah

- **Validasi simpan slip** menerima `hullSchedule.ivWarInAdvance` (boolean, opsional). Server sudah menyimpannya lewat `cleanHullSchedule`.

## File utama

- `app/(app)/placement/actions.ts`.

## Dampak

- **Database, env, deploy:** tidak ada. Setelah merge, sinkronkan fork.
- **Slip lama:** saklar tetap mati sampai dinyalakan lagi lalu slip disimpan. Persen cicilannya tidak berubah.

## Verifikasi

- `npx tsc --noEmit`, eslint, `npm run build`, dan tes: lolos.
- **Lokal, Playwright,** slip Marine Hull 12 + 12 months dengan 8x cicilan:
  - saklar dinyalakan lalu Simpan, kemudian halaman dimuat ulang: saklar tetap menyala;
  - di database `hull_schedule.ivWarInAdvance = true`, dan persen cicilan 1 dan 5 = 14,759%.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
