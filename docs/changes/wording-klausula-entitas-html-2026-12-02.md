# Wording klausula: entitas HTML tidak tampil mentah lagi

- **Tanggal:** 2026-12-02
- **Branch:** `fix/wording-klausula-entitas-html`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Daftar master di pemilih klausula placing slip menampilkan `1ST &amp; 2ND POLICY PERIOD`, padahal seharusnya `1ST & 2ND POLICY PERIOD`.

Editor klausula menyimpan `&` sebagai `&amp;`, begitu juga `<`, `>`, dan spasi tak terputus (`&nbsp;`). `wordingText` di `lib/data/clauses.ts` hanya membuang tag, tanpa menerjemahkan entitas. Akibatnya:

- ringkasan wording di pemilih klausula dan di daftar Master Clauses menampilkan `&amp;`, `&nbsp;`, dan sejenisnya apa adanya;
- pencarian "1st & 2nd" di pemilih klausula tidak menemukan klausula itu.

Wording di dokumen cetak tidak terdampak, karena dirender dari HTML-nya lewat `sanitizeHtml`, bukan lewat `wordingText`.

## Yang berubah

- **`wordingText` menerjemahkan entitas** sesudah tag dibuang: `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#39;`, `&#x27;`, `&nbsp;`, serta entitas angka desimal dan heksadesimal (`&#8211;`, `&#x2014;`).
  - `&nbsp;` ikut dirapikan jadi spasi biasa, sama seperti spasi lain.
  - Diterjemahkan sekali jalan: `&amp;lt;` menjadi teks `&lt;`, bukan `<`.
  - Diterjemahkan setelah tag dibuang, jadi teks `&lt;b&gt;` tampil sebagai `<b>` dan tidak ikut terbuang sebagai tag.
  - Entitas bernama lain (misalnya `&rsquo;`) dan angka yang bukan karakter sah (`&#0;`, surrogate, di atas U+10FFFF) dibiarkan apa adanya.
- **Hitungan kata di form Master Clauses** ("N kata") memakai `wordingText`, jadi entitas dihitung sebagai teksnya. Sebelumnya `1.&nbsp;&nbsp;The` dihitung satu kata.

## Pemakai `wordingText` lain

Dicek satu per satu:

- **Cetak dokumen** (`doc-blocks.tsx`, `hull-documents.tsx`) dan **simpan klausula** (`lib/server/clauses.ts`) memakai `wordingText` hanya untuk cek "ada wording".
  - Wording yang punya teks tetap dianggap ada, wording kosong tetap kosong.
  - Satu-satunya beda: wording yang isinya hanya `&nbsp;` (paragraf kosong) sekarang dianggap kosong, sama seperti `<p></p>`. Klausula itu dicetak judulnya saja, dan saat disimpan wording-nya dikosongkan.
- **Daftar Master Clauses** (`master-clauses.tsx`) dan **pemilih klausula** (`clause-picker.tsx`) menampilkan hasilnya sebagai teks React. `<` hasil terjemahan tampil sebagai teks, tidak dirender sebagai tag.
- Tidak ada yang memasukkan hasil `wordingText` ke `dangerouslySetInnerHTML`.

## File utama

- `lib/data/clauses.ts`: `wordingText` dan penerjemah entitas.
- `components/underwriting/clause-form.tsx`: hitungan kata.
- `tests/wording-text.test.ts`: tes baru.

## Dampak

- **Database, env, deploy:** tidak ada. Setelah merge, sinkronkan fork.
- **Data lama:** tidak perlu diubah. Entitas tetap tersimpan di HTML, hanya teks polosnya yang diterjemahkan.

## Verifikasi

- Node 20: `node --import tsx --test tests/*.test.ts` lolos 506 tes, termasuk 6 tes baru. `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build` juga lolos.
- **Data lokal:** 1.046 master clauses dan 74 klausula slip di lch_dev, plus 30 klausula bawaan `CLAUSES`. Hasil `wordingText` sama persis dengan versi lama, karena data lokal tidak berisi entitas. Entitas muncul di wording yang dibuat lewat editor.
- **Lokal, browser pane,** build produksi dengan satu klausula uji sementara berwording `1ST &amp; 2ND POLICY PERIOD, &quot;Insured&#39;s&quot;&nbsp;vessel &lt;H&amp;M&gt;`:
  - daftar Master Clauses menampilkan `1ST & 2ND POLICY PERIOD, "Insured's" vessel <H&M>`;
  - di Buat Placing Slip, pencarian `1st & 2nd policy` di pemilih klausula menemukan klausula itu dengan ringkasan yang sama;
  - form edit klausula menampilkan "8 kata", sebelumnya 7;
  - klausula uji dan sesi lokalnya dihapus lagi, dan tidak ada audit log baru.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Hasil `wordingText` adalah teks, bukan HTML. Jangan dirender lewat `dangerouslySetInnerHTML`, karena `&lt;script&gt;` di wording akan jadi tag sungguhan. Untuk merender wording, pakai `sanitizeHtml(wording)` seperti dokumen cetak.
- Kalau entitas bernama lain muncul di data, misalnya `&rsquo;` dari teks tempelan, tambahkan ke `NAMED_ENTITIES` di `lib/data/clauses.ts` beserta tesnya.
