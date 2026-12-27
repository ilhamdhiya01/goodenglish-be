# Status goodenglish-be

**Terakhir diperbarui:** 2026-12-27 · branch `feat/tts-supertonic` (lokal, belum di-push, dari `main` `55afb1f`)

## Ringkasan

Backend NestJS + PostgreSQL untuk goodenglish.my.id, dengan service `stt` dan `tts` di VPS yang sama. Pekerjaan terakhir masuk `main` lewat PR #27 (Simulasi tes). Typecheck bersih dan 465 unit test lulus (2026-12-26, lokal, branch `feat/coba-gratis`).

## Selesai (terbaru)

- Cookie `akses` untuk `proxy.ts` FE (27 Des, branch `fix/akses-lewat-proxy`). File: `src/modules/auth/auth.controller.ts`.
- Pengingat belajar lewat push, dari sisi kode (23 Des).
- Kata bersama dari Bacaan dan penjelasan kata oleh AI (20 Des).
- Level Advanced/C1 dan satu patokan CEFR untuk semua prompt (19 Des).
- Masuk dengan Google (18 Des) dan suara Kokoro dari server (17 Des).
- Bacaan dan Menyimak harian per level dan tujuan belajar (14–16 Des).
- Dasar Rencana untuk semua level: peta minggu, laporan aktivitas, cek kalimat (19–20 Nov).

## Sedang dikerjakan

- **Suara Supertonic 3 sebagai pengganti Kokoro** (branch lokal `feat/tts-supertonic`, belum di-push). Pemilik setuju mencobanya (27 Des). Tahap 0 dan 1 selesai: container `tts-supertonic/` (port lokal 8201), lulus tes kontrak yang sama dengan Kokoro, dengan CI dan lisensi model di dalam image. Backend selesai (`TTS_ENGINE`, bawaan tetap `kokoro`, nama file audio dan `ttsVersion` per mesin). Service `tts-supertonic` sudah ada di `docker-compose.yml`, dan deploy menunggu image-nya selesai dibuat. Perintah `pnpm tts:prepare` membuat audio Bacaan dan Menyimak minggu ini sebelum mesin diganti; sudah dicoba di database lokal (74 baris, bisa dihentikan lalu dilanjutkan), belum di VPS. Pemilik setuju Kokoro diganti penuh, termasuk Kokoro di perangkat; FE-nya selesai di branch `feat/tts-supertonic` repo FE (lokal). BE dirilis lebih dulu, lalu FE. Setelah Supertonic berjalan baik, Kokoro dihapus dari VPS (keputusan pemilik, 27 Des): service `tts` dikeluarkan dari `docker-compose.yml`, karena kalau hanya di-stop, deploy berikutnya menyalakannya lagi. Di lokal tetap ada untuk alat MP3 Simulasi. Container punya suara pria kedua (`am_fenrir`) untuk landing page, dan "latte" ditulis "latté" sebelum dibaca karena aslinya terdengar "lat". Titik dan koma sering dilewati modelnya dan kalimat pendek dibaca 15–35% lebih cepat dari Kokoro (keluhan pemilik, 27 Des), jadi container membacakan tiap kalimat sendiri lalu memberi jeda, dan memperlambat yang pendek; versinya naik ke `supertonic3-r2`. Kata dua bunyi yang dibaca sendirian (read, live, tear, record) juga ditulis ulang; "use", "refuse", dan "close" belum pasti dan menunggu telinga pemilik. Belum dibuat: penyimpanan permanen audio yang disetujui, dan penyiapan audio teks tetap (misalnya Kosakata). Kurang: beberapa kata "Bunyi mirip" terdengar tertukar menurut Whisper (rice/race, lock/luck), salinan model baru ada di Mac pemilik (`~/Documents/GoodEnglish-Model/`), dan belum diukur di VPS. Halaman uji: `~/Movies/GoodEnglish-Uji-Suara-Final/index.html`. File audio yang disetujui harus disimpan, karena hasil Supertonic berbeda tiap kali dibuat.
- **Coba gratis lewat Google** (branch lokal `feat/coba-gratis`, belum di-push atau di-merge). Jadi: token coba 3 hari yang dibuat saat masuk dengan Google, `GET /auth/trial`, sesi terbatas setelah masanya habis, penilaian AI Simulasi yang membutuhkan menu AI, dan tanda coba di daftar token admin. Sudah dicoba lewat HTTP ke database sungguhan (27 pemeriksaan). Kurang: masuk dengan akun Google asli, dan migrasi `20261226120000_coba_gratis` (satu kolom baru) di database lokal pemilik lewat `prisma migrate deploy`. BE harus dirilis sebelum FE, dan status aplikasi di Google Cloud Console harus "In production". File: `src/common/coba.config.ts`, `src/modules/auth/`. Rencananya di FE, `docs/coba-gratis/RENCANA.md`.
- **Pengingat belajar.** Jadi: simpan langganan, kirim tiap 5 menit, FE sudah di `main`. Kurang: `VAPID_*` di `.env` VPS dan uji di HP Android/iPhone asli (perlu dikonfirmasi). File: `src/modules/pengingat/`.
- **Overhaul per menu.** Rencana selesai di sisi BE. Berikutnya **Ulang**, sebagian besar di FE. File: `src/modules/rencana/`, `src/modules/laporan/`, `src/common/rencana.config.ts`.

- **Simulasi tes** (branch `feat/simulasi-tes`). Jadi: menu `SIMULASI` dan progress key `simulasi`, dengan dua migrasi (`20261223100000_simulasi`, `20261223100100_simulasi_menu`) yang juga membuka menunya untuk semua token lama. Baru dijalankan di database lokal. Endpoint penilaian Writing dan Speaking untuk IELTS dan TOEFL iBT (`src/modules/simulasi/`) sudah jadi dan lulus unit test. Penilaiannya sudah dicoba ke Gemini sungguhan (`gemini-3.5-flash-lite`, 40 panggilan, semuanya berhasil), tetapi uji konsistensinya belum lulus: Speaking di kedua tes dan IELTS Task 1 General bisa berselisih 1 poin untuk jawaban yang sama. Sampai lulus, FE hanya menampilkan komentar tanpa angka band. Kuota gratis `gemini-3.6-flash`, model yang tersimpan di Admin lokal, hanya 20 panggilan per hari. Nginx VPS sudah menerima 13 MB di `/api/v1/simulasi/ielts/speaking` dan `/api/v1/simulasi/ibt/speaking` (dipasang 2026-12-24, cadangan `goodenglish.bak-20261224` di `sites-available`); alamat lain tetap 6 MB. BE harus dirilis sebelum FE. Rencana lengkap ada di FE, `docs/simulasi-tes/RENCANA.md`.

## Berikutnya

1. Pastikan pengingat benar-benar terkirim di produksi.
2. Jalankan `pnpm test` di CI.
3. Tentukan apakah kata bersama perlu menyimpan konteks (benda/kerja/sifat) untuk Ulang.
4. Baca data `web_vitals` untuk memilih perbaikan kecepatan.

## Masalah dan hambatan

- **Materi AI terbit tanpa ditinjau.** Bacaan dan Menyimak harian dibuat langsung `PUBLISHED`; admin hanya bisa mengubah, menyembunyikan, atau menghapus sesudahnya. Materi yang salah bisa sempat terbaca pelajar.
- **CI tidak menjalankan unit test BE**, hanya lint, typecheck, dan build. Push ke `main` langsung deploy.
- **VPS kecil.** `stt` dan `tts` masing-masing boleh memakai 2 CPU dan 1,5 GB, sedangkan VPS tercatat 2 vCPU / 4 GB. Keduanya bisa berebut CPU.
- **Konteks kata di Ulang ada di FE, hanya untuk kartu bawaan.** Kata bersama dari admin belum punya: `shared_words.type` hanya membedakan kata, collocation, phrasal verb, dan sejenisnya.
- Repo belum punya README atau PRD. `src/common/pilot.config.ts` merujuk `GOODENGLISH_PILOT_SPEC.md` yang tidak ada di repo.

## Ketergantungan FE-BE

- Tidak ada endpoint yang ditunggu FE. Semua endpoint BE dipakai FE, kecuali `GET /health` (untuk healthcheck Docker).
- `grammarTopic` di `/rencana/minggu` masih diterima BE, tetapi tidak lagi dipakai FE.
- Harus sama di kedua repo: `src/common/tujuan.ts`, `src/common/mistake-categories.ts`, `src/common/rencana.config.ts`, id level, dan angka coba gratis (`src/common/coba.config.ts` = `COBA` di FE `const/kontak.constant.ts`).

## Keputusan penting

- **Branch lokal `pilot-pre-intermediate` tidak di-merge.** Uji coba Rencana 19 November ini sudah digantikan `rombak-rencana`; disimpan sebagai arsip.
- **Token adalah identitas pelajar**, tanpa akun terpisah. Google hanya cara masuk ke token yang sudah ada, atau pembuka token coba gratis.
- **Progres hanya rekomendasi, tidak dikunci.** Pengecualian: token dengan "Wajib lulus ujian" (`requireExam`, bawaan mati) tetap mengunci level.
- **Speech-to-text harus ringan** karena berjalan di CPU: maksimal 60 detik dan 5 MB, satu proses sekaligus, 12 rekaman per menit per token.
- **Gemini utama, Ollama cadangan.** Materi harian hanya dibuat Gemini karena teksnya terlalu panjang untuk Ollama.
- **Bacaan dan Menyimak hanya materi minggu berjalan**, supaya materi lama tidak menumpuk.
- **Materi harian tetap terbit otomatis**, tanpa draft. Materi dibuat tiap hari untuk 5 level × 3 tujuan; jika menunggu tinjauan, pelajar bisa tidak mendapat materi hari itu.
- **Suara dibuat di server** agar HP lemah tidak terbebani, dengan suara di perangkat sebagai cadangan.
