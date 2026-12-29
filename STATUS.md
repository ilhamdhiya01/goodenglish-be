# Status goodenglish-be

**Terakhir diperbarui:** 2026-12-29 · branch `fix/ngobrol-koreksi-dan-giliran`

## Ringkasan

Backend NestJS + PostgreSQL untuk goodenglish.my.id, dengan service `stt` dan `tts` di VPS yang sama. Pekerjaan terakhir masuk `main` lewat PR #27 (Simulasi tes). Typecheck bersih dan 524 unit test lulus (2026-12-28, lokal, branch `feat/ngobrol-live`).

## Selesai (terbaru)

- Cookie `akses` untuk `proxy.ts` FE (27 Des, branch `fix/akses-lewat-proxy`). File: `src/modules/auth/auth.controller.ts`.
- Pengingat belajar lewat push, dari sisi kode (23 Des).
- Kata bersama dari Bacaan dan penjelasan kata oleh AI (20 Des).
- Level Advanced/C1 dan satu patokan CEFR untuk semua prompt (19 Des).
- Masuk dengan Google (18 Des) dan suara Kokoro dari server (17 Des).
- Bacaan dan Menyimak harian per level dan tujuan belajar (14–16 Des).
- Dasar Rencana untuk semua level: peta minggu, laporan aktivitas, cek kalimat (19–20 Nov).

## Sedang dikerjakan

- **Koreksi Ngobrol Live yang tepat** (branch `fix/ngobrol-koreksi-dan-giliran`, FE juga, belum digabung, 29 Des): koreksi lama menyalahkan kalimat yang benar dan pernah menyarankan "is more better". Sekarang AI menulis tiap kesalahan sendiri (`sentences[].mistakes` di `ngobrol.notes.ts`), dengan `ThinkingLevel.MEDIUM`; dengan LOW obrolan yang sama memberi 0 sampai 11 koreksi. Bagian yang pendek diberi kata di sekitarnya (`around`). Diukur dengan 6 obrolan: tidak ada koreksi rusak atau kalimat benar yang disalahkan di versi akhirnya, dan sekitar dua pertiga kesalahan yang diharapkan ditemukan. Catatan jadi dalam 6 sampai 27 detik (dulu 7 sampai 16). Kelemahan: sebagian kesalahan masih terlewat, dan penjelasannya kadang memakai istilah tata bahasa. Bentuk jawaban API tidak berubah. Lulus: 533 unit test.
- **Koreksi Ngobrol Live yang lengkap** (branch `feat/koreksi-lengkap`, FE juga, digabung ke `main` 29 Des): AI sekarang menilai tiap kalimat pelajar (`sentences` di `ngobrol.notes.ts`), bukan mencari beberapa kesalahan; dengan cara lama ia melewatkan kalimat yang panjang. Server menyaring dan mengurutkannya. Diuji dengan obrolan sungguhan dan satu obrolan buatan berisi 13 kalimat salah: ketemu 13 dari 13 di dua kali percobaan, dan kalimat yang benar tidak ikut dikoreksi. Kelemahan: kata yang salah dengar kadang masih ikut dikoreksi. Model dan jumlah permintaannya tidak berubah.
- **Teks Ngobrol Live di HP** (digabung ke `main` dan tayang 29 Des, FE juga): izin `words` sekarang boleh dipakai 60 kali sampai obrolannya habis, karena tiap giliran memakai sambungan sendiri (di sambungan yang sama ucapan lama tertulis lagi). `/transcribe` memberi `sure` (`true` = ditulis Gemini). AI tidak lagi menjawab dalam bahasa selain Inggris dan Indonesia (`ngobrol.prompt.ts`): dicoba dengan rekaman bahasa Spanyol dan Prancis, aturan lama kadang menjawab dalam bahasa itu, aturan baru selalu Inggris. `/resume` memberi instruksi yang tidak memulai topiknya lagi (`resumed`). Kurang: dicoba di HP asli.
- **Ujian Simulasi yang berjalan dan pengaturan ikut token** (sudah di `main` dan tayang, 29 Des): progress key `simulasi_ujian` dan `pengaturan` dengan migrasi `20261229110000_simulasi_ujian` dan `20261229120000_pengaturan`. File: `prisma/schema.prisma`, `src/modules/progress/progress-keys.ts`.
- **Teks Ngobrol Live ngawur dan lambat** (digabung ke `main` 29 Des, FE juga): Whisper mengarang kalimat dari suara yang kurang jelas. Sekarang `/ngobrol/sessions` dan `/resume` memberi izin kedua (`words`) untuk `gemini-transcribe-live-1`, yang menulis ucapan selagi pelajar bicara. Bahasanya dikunci ke Inggris dan Indonesia; tanpa itu bagian yang tidak jelas ditulis sebagai bahasa Vietnam atau Korea. `/transcribe` sekarang memakai `gemini-transcribe-1` untuk giliran yang terpotong jeda atau yang tidak keluar teksnya; pengaturan bahasanya hanya diterima API `v1alpha`. Whisper cadangan terakhir, dan teks yang tidak diyakininya dibuang (`SURE_MIN` di `stt/core.py`). Dicoba di aplikasi lokal dengan dua rekaman suara pemilik dan 5 kalimat suara komputer: teks akhirnya sesuai semua. Kurang: dicoba langsung oleh pemilik. Batas gratisnya untuk semua orang: `gemini-transcribe-1` 30 permintaan per menit dan 300 per hari. Kalau sudah pasti dipakai, `stt-fast` di VPS bisa dimatikan.
- **Ngobrol Live** (sudah di `main` dan tayang untuk admin sejak 29 Des, PR #31; sisa F7 ada di `STATUS.md` goodenglish-fe): ngobrol suara langsung dengan AI lewat Gemini 4 Live. Browser tersambung sendiri ke Google memakai izin sekali pakai dari server, jadi API key tidak pernah keluar. Jadi: menu `NGOBROL`, mulai/jeda/lanjut/selesai, batas 5 menit per obrolan, dan jatah per minggu per token (`ngobrolWeeklyLimit`, bawaan 3). Waktu dan jatah dihitung server. Sudah dicoba lewat HTTP ke database lokal dan ke Google sungguhan. Lanjut setelah jeda atau putus memakai sesi baru; browser mengirim isi obrolannya ke AI. Waktu saat sambungan putus dikembalikan, paling banyak 1 menit per obrolan (`lostSec`). **Menu ini sengaja belum diberikan ke siapa pun kecuali admin**: token lama tidak mendapatkannya dan token coba gratis dikecualikan (`auth.service.ts`). Di FE sudah bisa ngobrol di laptop (28 Des). Ucapan pelajar ditulis Whisper lewat `/transcribe`: cepat dengan mesin kedua (`STT_FAST_URL`, model `base`), lalu teliti dengan `stt`; kalimat Indonesia ditulis Indonesia. Diukur di Mac dengan 2 CPU: 0,8 dan 2,2 detik per ucapan. **Mesin kedua sekarang ada di `docker-compose.yml` produksi (`stt-fast`, 29 Des), dan file itu sudah disalin ke VPS (29 Des); mesinnya menyala saat deploy berikutnya.** Diukur di VPS: 1,4 dan 3,3 detik per ucapan. Tanpa mesin kedua semua teks lewat `stt` dan lebih lambat. Kalau pelajar bicara bahasa Indonesia, AI membantu dalam bahasa Indonesia lalu kembali bertanya dalam bahasa Inggris, di semua level (`ngobrol.prompt.ts`; dicoba dengan suara komputer, belum dengan suara orang). Arti kalimat AI dan awalan jawaban dibuat model kecil sendiri (`HELP_MODEL`, `gemini-3.5-flash-lite`), terpisah dari model Tanya AI yang jatah gratisnya cepat habis. Lanjut setelah jeda dibatasi 5 kali ditambah 1 tiap 15 detik obrolan, karena Bantu aku juga menjeda. Setelah selesai, teks obrolannya disimpan (tanpa suara) dan server menyusun catatannya sendiri dengan model yang sama (`ngobrol.notes.ts`), jadi catatannya tetap jadi walaupun halamannya ditutup. Koreksinya diberikan ke Buku kesalahanku satu kali saja (`mistakesTaken`). Migrasi `20261228200000_ngobrol_notes` baru di database lokal. Kurang: uji di HP asli. Sebelum dibuka ke pelajar, halaman privasi di FE harus menyebut teks obrolan ini. Batas yang diketahui: izin yang sudah keluar tidak bisa ditarik (`shortcut:` di `ngobrol.service.ts`). File: `src/modules/ngobrol/`.
- **Suara Supertonic 3 sebagai pengganti Kokoro.** Sudah di `main` (PR #29, FE PR #48) dan sudah dipakai di produksi sejak 27 Des 2026 (`TTS_ENGINE=supertonic` di `.env` VPS). Kokoro masih menyala di VPS sebagai jalan kembali. Berikutnya: setelah beberapa hari lancar, hapus Kokoro dari VPS (keputusan pemilik); caranya di `tts-supertonic/README.md`, dan di lokal Kokoro tetap ada untuk alat MP3 Simulasi. Diukur di VPS: satu kalimat baru 1–4 detik, dua kalimat 3–5 detik, dan sekitar 3 detik lebih lama selagi materi hari itu disiapkan. Kurang: didengar pemilik di HP asli, "use", "refuse", dan "close" yang belum pasti, beberapa kata "Bunyi mirip" yang terdengar tertukar menurut Whisper (rice/race, lock/luck), penyimpanan permanen audio yang disetujui (hasil Supertonic berbeda tiap kali dibuat), penyiapan audio teks tetap (misalnya Kosakata), dan salinan model di luar Mac pemilik (`~/Documents/GoodEnglish-Model/`).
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
- **VPS kecil.** `stt` dan `tts` masing-masing boleh memakai 2 CPU dan 1,5 GB, dan `tts-supertonic` 1 CPU dan 1 GB, sedangkan VPS-nya 2 vCPU / 7,7 GB dan dipakai bersama proyek lain (dicek 27 Des 2026). Semuanya bisa berebut CPU.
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
