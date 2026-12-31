# Changelog

Perubahan backend GoodEnglish (`goodenglish-be`) yang terasa oleh pengguna atau developer.

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/). Repo ini belum punya tag versi, jadi perubahan dikelompokkan per tanggal commit. Push ke `main` menjalankan deploy otomatis ke VPS, termasuk migrasi database.

Tanda yang dipakai: **BREAKING** (FE harus ikut berubah), `[endpoint]`, `[database]`, `[env]`. Semua endpoint berawalan `/api/v1`.

## [Unreleased]

### Ditambahkan

- `[endpoint]` Kirim pesan: `GET /admin/kabar` (daftar penerima dan riwayat), `POST /admin/kabar` (kirim), `DELETE /admin/kabar/:id` (hapus balonnya), semuanya khusus admin. Untuk pelajar: `GET /me/kabar` dan `PUT /me/kabar/:id` (dilihat atau ditutup).
- `[database]` Tabel `kabar` dan `kabar_penerima`.
- `[endpoint]` `POST /stt/compare` (admin saja): kata mana dari dua kata yang terdengar di satu rekaman (`heard`, kosong kalau belum jelas). Rekamannya tidak disimpan. Mesin `stt` punya `POST /api/compare`, jadi image-nya harus ikut dirilis.
- `[endpoint]` `POST /landing/events` (tanpa masuk) menambah satu ke hitungan harian landing page, dan `GET /admin/landing` memberi jumlah 7 hari terakhir dan 7 hari sebelumnya, bersama jumlah coba gratis yang dimulai.
- `[database]` Tabel `landing_counts`: jumlah per hari dan jenis peristiwa, tanpa data pribadi.
- Dokumentasi `CHANGELOG.md` dan `STATUS.md`, beserta aturan pembaruannya di `CLAUDE.md`. Keduanya dikecualikan dari aturan `*.md` di `.gitignore`.
- `[endpoint]` `POST /simulasi/ielts/writing` dan `POST /simulasi/ielts/speaking`: penilaian AI per kriteria untuk Simulasi IELTS. Satu panggilan memakai satu jatah Tanya AI.
- `[endpoint]` `POST /simulasi/ibt/writing` dan `POST /simulasi/ibt/speaking`: penilaian AI 0–5 per tugas untuk Simulasi TOEFL iBT, dengan jatah yang sama.
- `[database]` Menu `SIMULASI` dan progress key `simulasi` untuk Simulasi tes. Migrasinya membuka menu ini untuk semua token yang sudah ada.
- Coba gratis 3 hari dengan akun Google: 5 pertanyaan AI dan 1 sesi Main peran sehari, satu kali per akun Google, paling banyak 30 peserta baru sehari. `[endpoint]` `GET /auth/google/start?coba=1` membuat tokennya, dan `GET /auth/trial` memberi ringkasan belajarnya. Setelah masanya habis hanya `GET /auth/me`, `GET /auth/trial`, dan `POST /auth/logout` yang menjawab. Data sesi kini memuat `trial` dan `googleOnly`.
- `[database]` Kolom `trialGoogleSub` di tabel token akses.
- Daftar token admin menandai token coba gratis (`trial`).
- Mesin suara kedua, Supertonic 3 (`tts-supertonic/`). `[env]` `TTS_ENGINE` (`kokoro` atau `supertonic`, bawaan `kokoro`) dan `TTS_SUPERTONIC_URL`. Audio kedua mesin disimpan terpisah.
- Service `tts-supertonic` di `docker-compose.yml`. File itu di VPS harus disalin ulang sebelum mesin suaranya diganti.
- Perintah `pnpm tts:prepare` untuk membuat audio Bacaan dan Menyimak minggu ini lebih dulu, supaya pelajar tidak menunggu di hari pertama ganti suara. Bisa dihentikan dan dilanjutkan.
- `[endpoint]` Data sesi kini memuat `ttsVersion`. `GET /tts` menerima `v` dan menjawab dengan header `X-TTS-Version`. Audio hanya boleh disimpan browser bila `v` sama dengan versi yang sedang dipakai. FE lama tetap jalan tanpa perubahan.
- Cookie `akses` (role, menu, akhir masa coba) dipasang saat masuk dan diperbarui tiap `GET /auth/me`, supaya FE bisa mengalihkan halaman sebelum tampil. Hanya petunjuk untuk FE: izin tetap diperiksa ke database di tiap permintaan.
- `[endpoint]` Ngobrol Live, ngobrol suara langsung dengan AI: `GET /ngobrol/usage`, `POST /ngobrol/sessions`, dan `POST /ngobrol/sessions/:id/pause`, `/resume`, `/end`, `/transcribe` (ucapan pelajar jadi teks, tidak disimpan), dan `/help` (arti kalimat AI dan awalan jawaban, paling banyak 20 kali per menit). Satu obrolan paling lama 5 menit. Obrolan yang belum 30 detik tidak memotong jatah minggu itu. `/resume` menerima `lostSec` (detik sejak sambungan putus) dan mengembalikannya, paling banyak 60 detik per obrolan. `/pause` mengembalikan `resumesLeft` (sisa kali boleh lanjut). `/pause` dan `/end` menerima `transcript`, teks obrolannya sampai saat itu.
- `[endpoint]` Catatan dan riwayat Ngobrol Live: `GET /ngobrol/sessions` (50 obrolan terakhir), `POST /ngobrol/sessions/:id/notes` (catatan dan transkrip), `PUT /ngobrol/sessions/:id/removed` (koreksi yang tidak diucapkan pelajar), dan `POST /ngobrol/sessions/:id/mistakes` (koreksi untuk Buku kesalahanku, hanya diberikan satu kali).
- `[database]` Kolom `transcript`, `turns`, `notes`, `removed`, dan `mistakesTaken` di `ngobrol_sessions`. Teks obrolan sekarang disimpan; suaranya tidak.
- `[env]` `STT_FAST_URL` (opsional): mesin `stt` kedua dengan `STT_MODEL=base` untuk teks cepat di Ngobrol Live. Service-nya `stt-fast` di `docker-compose.yml`, menyala secara bawaan; isi kosong untuk mematikannya. File itu di VPS harus disalin ulang sebelum rilis. Mesin `stt` juga menerima `language=auto` (Inggris atau Indonesia), jadi image-nya harus ikut dirilis bersama BE.
- `[database]` Menu `NGOBROL`, tabel `ngobrol_sessions`, dan kolom `ngobrolWeeklyLimit` di token akses (bawaan 3 obrolan per minggu, kosong = tanpa batas, bisa diatur admin). Menu ini belum diberikan ke token yang sudah ada maupun token coba gratis.
- `[endpoint]` Ngobrol Live: ucapan pelajar ditulis Gemini selagi ia bicara. `POST /ngobrol/sessions` dan `/resume` memberi `words`, izin sekali pakai untuk sambungan kedua ke `gemini-transcribe-live-1` (`null` kalau gagal). `/transcribe` memakai `gemini-transcribe-1`; Whisper hanya cadangan, dan teks yang tidak diyakininya dikosongkan, bukan lagi kalimat karangan.
- `[database]` Progress key `simulasi_ujian`: ujian Simulasi yang sedang berjalan, supaya bisa dilanjutkan di perangkat lain.
- `[database]` Progress key `pengaturan`: pengaturan yang mengikuti pelajar (kecepatan suara, bahasa mikrofon, pengaturan Ngobrol Live). Mengubahnya tidak dihitung sebagai belajar.
- `[endpoint]` `DELETE /ngobrol/sessions/:id`: pelajar menghapus teks dan catatan satu obrolan Ngobrol Live. Jatahnya tidak kembali.

### Diubah

- **BREAKING** `[endpoint]` `[database]` Jatah Ngobrol Live dihitung per hari, bawaan 2 (dulu 3 per minggu). `ngobrolWeeklyLimit` di token admin menjadi `ngobrolDailyLimit`. Migrasinya menurunkan token yang angkanya di atas 2 menjadi 2.
- Saat model Gemini dari Admin gagal atau jatah hariannya habis, model Gemini kedua (`gemini-3.1-flash-lite`, atau `gemini-3.5-flash-lite` kalau yang dipilih 3.1) menjawab lebih dulu; Ollama baru dipakai kalau keduanya gagal. Berlaku untuk Tanya AI, Main peran, cek kalimat, materi harian, dan penilaian Simulasi.
- Token coba gratis yang baru mendapat Ngobrol Live, 1 obrolan untuk seluruh masa coba. `GET /auth/trial` ikut menghitungnya di `talks`.
- `[endpoint]` Catatan Ngobrol Live memuat semua kalimat yang salah, dari yang paling penting (dulu paling banyak 5, dan kesalahan sejenis digabung). Tiap koreksi memberi `importance` (`meaning`, `wrong`, atau `small`). Kata yang terulang, gaya santai, dan yang mungkin salah dengar tidak dikoreksi.
- Catatan Ngobrol Live: koreksi berisi bagian kalimat yang salah (bukan seluruh kalimatnya), dan lebih jarang menyalahkan kalimat yang sudah benar. Menyusunnya bisa lebih lama (sampai sekitar 35 detik), dan jarang gagal lagi saat model Google sedang ramai.
- Ngobrol Live: setelah jeda atau putus, AI tidak lagi disuruh memulai dari topiknya, jadi obrolannya berlanjut.
- Ngobrol Live: AI tidak lagi menjawab dalam bahasa Spanyol atau bahasa lain saat salah dengar. `[endpoint]` Izin `words` bisa dipakai untuk satu sambungan per giliran, dan `/ngobrol/sessions/:id/transcribe` memberi `sure` (teksnya ditulis Gemini, bukan Whisper).
- Penilaian AI di Simulasi IELTS dan TOEFL iBT membutuhkan menu AI. Token tanpa menu itu ditolak, termasuk token lama.

### Diperbaiki

- Masuk dengan Google atau "Coba gratis" di HP Android tidak lagi menampilkan "Gagal masuk dengan Google" padahal berhasil. HP kadang membuka alamat balik dari Google dua kali; panggilan kedua sekarang berakhir di tempat yang sama dengan yang pertama.

## 2026-12-23

### Ditambahkan

- Pengingat belajar lewat notifikasi push. Tiap perangkat memilih jamnya sendiri dan menerima paling banyak satu pengingat per hari, hanya jika hari itu belum aman untuk streak. Setelah absen 1–3 hari pengingat tetap dikirim, hari ke-7 pamit, lalu diam sampai pelajar belajar lagi.
- `[endpoint]` `PUT /me/pengingat` dan `DELETE /me/pengingat`. Data sesi kini memuat `pushKey` (kosong = fitur mati).
- `[database]` Tabel `push_subscriptions`.
- `[env]` `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY`. Fitur mati jika salah satunya kosong.

### Keamanan

- Alamat push hanya diterima dari layanan push resmi browser, supaya server tidak bisa disuruh mengirim ke alamat lain.

## 2026-12-20

### Ditambahkan

- Admin bisa membagikan kata dari Bacaan ke semua pelajar satu level. `[endpoint]` `GET /vocab/shared-words` dan `/admin/shared-words` (GET, POST, PATCH, DELETE). `[database]` Tabel `shared_words` yang baru.
- Penjelasan AI untuk kata yang disimpan dari Bacaan, dibuat sekali lalu dipakai bersama. `[endpoint]` `POST /reading/word-note` dan `/admin/word-notes` (GET, PATCH, DELETE). `[database]` Tabel `word_notes`.
- Arti kata di Bacaan kini menyertakan bentuk kedua dan ketiga jika kata itu kata kerja. `[database]` Kolom `v2` dan `v3` di `word_meanings`.
- Tanya AI menerima contoh kalimat dan jenis kata dari kartu, sehingga kata yang punya beberapa arti dijelaskan sesuai contohnya. Kolomnya opsional.

### Diperbaiki

- Tanya AI tidak lagi menjawab tentang kata dari pesan lama saat pelajar bertanya tentang kartu yang sedang terbuka.

## 2026-12-19

### Ditambahkan

- Level baru Advanced (CEFR C1) dengan id `adv`, termasuk Bacaan dan Menyimak hariannya. `[database]` Nilai `ADVANCED` di enum `Level`.
- Foto profil Google di data sesi. `[database]` Kolom `googlePicture` di `access_tokens`.
- Topik grammar `rep`, `rel`, `emph`, dan `tag` diterima di peta minggu Rencana.

### Diubah

- Semua prompt AI memakai satu patokan CEFR per level: Beginner A1, Pre A2, Inter B1, Upper B2. Materi baru untuk Pre dan Upper jadi sedikit lebih mudah; materi lama tidak berubah.
- Lawan bicara di Main peran dan panjang teks Menyimak kini menyesuaikan level.

## 2026-12-18

### Ditambahkan

- Masuk dengan akun Google yang ditautkan ke token. `[endpoint]` `GET /auth/providers`, `/auth/google/start`, `/auth/google/link`, `/auth/google/callback`, `DELETE /auth/google`, dan `DELETE /admin/tokens/:id/google`. `[database]` Kolom `googleSub`, `googleEmail`, dan `googleLinkedAt` di `access_tokens`. `[env]` `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.

### Diubah

- Judul Menyimak yang baru dibuat memakai bahasa Inggris.

## 2026-12-17

### Ditambahkan

- Suara Kokoro dibuat di server, lalu disimpan dan dipakai bersama semua pelajar, sehingga HP lemah tidak perlu membuat suara sendiri. Jika gagal, server menjawab 503 dan aplikasi memakai suara di perangkat. `[endpoint]` `GET /tts`. `[env]` `TTS_URL`, `TTS_DIR`, `TTS_RATE_PER_MIN`, `TTS_TIMEOUT_MS`, `TTS_QUEUE_MAX`, `TTS_DTYPE`. Ada service `tts` baru di `docker-compose.yml`.
- Audio Bacaan dan Menyimak hari ini dibuat lebih dulu setiap jam, termasuk kecepatan pelan.

## 2026-12-16

### Ditambahkan

- Pencatatan kecepatan halaman dari browser pelajar (Core Web Vitals) tanpa identitas, dihapus setelah 30 hari. `[endpoint]` `POST /vitals`. `[database]` Tabel `web_vitals`.

### Diubah

- Bacaan dan Menyimak menjadi materi harian saja. Pelajar melihat materi minggu berjalan (Senin–Minggu WIB), dan materi minggu lalu dihapus otomatis.

### Dihapus

- **BREAKING** `[endpoint]` `POST /admin/listening/generate` dan `POST /admin/reading/generate`. Admin tetap bisa mengubah, menyembunyikan, dan menghapus materi.
- `[database]` Materi mingguan lama dihapus permanen oleh migrasi `20261216090000_daily_only`, dan kolom `day` menjadi wajib.

## 2026-12-15

### Ditambahkan

- Materi Menyimak punya nama dan gender pembicara, serta catatan frasa di bawah kalimat. `[database]` Kolom `speakers` di `listening_items`.

## 2026-12-14

### Ditambahkan

- Tujuan belajar (Sehari-hari, Untuk kerja, Kerja di luar negeri). Tanya AI menyesuaikan contohnya, dan Bacaan serta Menyimak harian dibuat per tujuan. `[endpoint]` Parameter opsional `goal` di `GET /reading/texts` dan `GET /listening/items`. `[database]` Kolom `goal` di `reading_texts` dan `listening_items`.

## 2026-12-08

### Diperbaiki

- Blok data pemeriksaan kalimat tidak lagi bocor ke jawaban Tanya AI, termasuk di riwayat yang sudah tersimpan.

## 2026-12-07

### Ditambahkan

- Aturan Cheat sheet baru untuk grammar dan susunan kalimat, dipakai saat AI menjelaskan kesalahan.

## 2026-12-03

### Diubah

- Gemini menjadi model AI utama, dan Ollama hanya cadangan saat Gemini gagal. Materi Bacaan dan Menyimak selalu dibuat Gemini.

## 2026-12-02

### Ditambahkan

- Perpindahan otomatis antara Gemini dan Ollama saat salah satunya gagal. `[env]` `OLLAMA_FIRST_TEXT_MS` dan `OLLAMA_TIME_SHARE`.

### Dihapus

- **BREAKING** `[endpoint]` Fitur kata bersama versi lama: `GET /words` dan `/admin/words`. `[database]` Tabel `shared_words` lama dihapus.

## 2026-12-01

### Ditambahkan

- Dukungan model Ollama lokal. `[env]` `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_THINK`.

## 2026-11-30

### Ditambahkan

- Status tur panduan tersimpan di progres pelajar. `[database]` Nilai `GUIDE` di enum `ProgressKey`.

### Diubah

- **BREAKING** `[endpoint]` `GET /ai/conversations/:id` hanya mengirim 50 pesan terakhir dan `hasMore`. Pesan lama diambil dengan `?before=<id pesan>`.

## 2026-11-24

### Ditambahkan

- Tanya AI memahami kartu kesalahan yang sedang terbuka di Ulang. `[database]` Kolom `card` di `ai_chat_messages`.

## 2026-11-23

### Ditambahkan

- Bacaan dan Menyimak harian dibuat otomatis oleh server dan langsung terbit. `[database]` Kolom `day` di `reading_texts` dan `listening_items`.

### Diperbaiki

- Sekadar membuka aplikasi tidak lagi dihitung sebagai aktivitas di ringkasan pelajar admin.

### Keamanan

- Batas jumlah perangkat tidak bisa lagi dilewati dengan masuk bersamaan.
- Jumlah giliran, bantuan, rekaman, dan ringkasan Main peran dihitung di server, sehingga kuota tidak bisa diakali dari aplikasi. `[database]` Kolom `finishCount` di `roleplay_sessions`.

## 2026-11-22

### Ditambahkan

- Koreksi AI di Tanya AI dan Main peran menunjuk aturan Cheat sheet yang dilanggar.

## 2026-11-21

### Ditambahkan

- Speech-to-text menerima petunjuk kalimat (`hint`) dan menolak ucapan yang bukan bahasa Inggris (`stt_not_english`).

## 2026-11-20

### Diperbaiki

- Satu laporan aktivitas yang tidak valid tidak lagi menggagalkan seluruh kiriman; hanya laporan itu yang dibuang.

## 2026-11-19

### Ditambahkan

- Dasar Rencana baru untuk semua level:
  - Peta minggu yang diatur admin. `[endpoint]` `GET /rencana/minggu` serta `GET` dan `PUT /admin/rencana/minggu`. `[database]` Tabel `rencana_minggu`.
  - Laporan aktivitas yang hanya bisa ditambah, sebagai dasar centang dan streak. `[endpoint]` `GET` dan `POST /me/laporan`. `[database]` Tabel `laporan_aktivitas`.
  - Latihan Main peran singkat 6 giliran. `[database]` Kolom `maxTurns` di `roleplay_sessions`.
  - Pemeriksaan sampai 3 kalimat dalam satu panggilan AI. `[endpoint]` `POST /ai/check-sentences`.
- Progres punya versi, sehingga dua perangkat tidak saling menimpa (409 `progress_conflict`). `[endpoint]` `GET /me/progress?withVersions=1`, `GET /me/progress/:key`, dan `baseVersion` di `PUT /me/progress/:key`. Klien lama tetap jalan.
- Admin bisa memperbaiki arti kata hasil AI. `[endpoint]` `/admin/word-meanings` (GET, PATCH, DELETE).
- Zona waktu per token. `[database]` Kolom `timeZone` di `access_tokens`.

### Diubah

- **BREAKING** `[endpoint]` `POST /admin/reading/:id/publish` menolak teks yang punya peringatan (422 `reading_has_warnings`) kecuali dikirim `{ "force": true }`.
- Kuota Main peran baru terpakai setelah pelajar berbicara 3 kali.

### Diperbaiki

- Arti kata di Bacaan mengikuti kalimat tempat kata itu diketuk. `[database]` Kolom `ctx` dan `sentence` di `word_meanings`.
- Aturan "Wajib lulus ujian" kini juga diperiksa server untuk Bacaan dan Menyimak.

## 2026-11-18

### Ditambahkan

- Menu Progres, catatan aktivitas, dan ringkasan pelajar untuk admin. `[endpoint]` `GET /admin/learners/overview` dan `GET /admin/tokens/:id/progress`. `[database]` Menu `PROGRESS` (aktif untuk semua token lama) dan kunci progres `ACTIVITY`.
- Tes penempatan dan ujian akhir level, dengan opsi "Wajib lulus ujian" per token (bawaan mati). `[database]` Kolom `requireExam` di `access_tokens` dan kunci progres `EXAM`.
- Buku kesalahanku: Tanya AI mencatat hasil pemeriksaan kalimat, dan kartu kesalahan di Ulang bisa dijawab dengan suara. `[endpoint]` `POST /stt/transcribe`.

## 2026-11-17

### Ditambahkan

- Bacaan: teks per level dengan ketuk kata dan soal. `[endpoint]` `GET /reading/texts`, `POST /reading/lookup`, dan `/admin/reading`. `[database]` Tabel `reading_texts` dan `word_meanings`.
- Menyimak: dialog atau monolog dengan soal pilihan ganda. `[endpoint]` `GET /listening/items` dan `/admin/listening`. `[database]` Tabel `listening_items`.
- Main peran: percakapan suara dengan AI di Skenario, dengan batas sesi harian per token. `[endpoint]` `/roleplay/usage` dan `/roleplay/sessions`. `[database]` Tabel `roleplay_sessions` dan kolom `roleplayDailyLimit`.
- Speech-to-text yang berjalan di server sendiri. Audio tidak disimpan. `[env]` `STT_URL`, `STT_RATE_PER_MIN`, `STT_TIMEOUT_MS`, `STT_MODEL`, `STT_DEVICE`, `STT_COMPUTE_TYPE`, `STT_CPU_THREADS`, `STT_BEAM_SIZE`, `STT_CONCURRENCY`, `STT_QUEUE_MAX`. Ada service `stt` baru di `docker-compose.yml`.

## 2026-11-14

### Ditambahkan

- Riwayat percakapan Tanya AI tersimpan per token dan terlihat di semua perangkat. `[endpoint]` `GET /ai/conversations`, `GET` dan `DELETE /ai/conversations/:id`. `[database]` Tabel `ai_conversations` dan `ai_chat_messages`.

## 2026-11-11

### Ditambahkan

- Tanya AI dengan kuota harian per token. Key dan model Gemini diatur dari dashboard admin. `[endpoint]` `POST /ai/chat`, `GET /ai/usage`, dan `/admin/ai-settings`. `[database]` Tabel `ai_usage` dan `ai_settings`, kolom `aiDailyLimit`. `[env]` `ENCRYPTION_KEY`, `AI_DAILY_LIMIT`.

### Keamanan

- API key Gemini disimpan terenkripsi di database.

## 2026-11-05

### Ditambahkan

- Izin menu Cheat sheet per token. `[database]` Nilai `CHEATSHEET` di enum `Menu`.

## 2026-10-26

### Ditambahkan

- Kata bersama versi pertama (dihapus 2026-12-02) dan pembuatan ulang token oleh admin. `[endpoint]` `/words`, `/admin/words`, dan `POST /admin/tokens/:id/regenerate`.

## 2026-10-25

### Ditambahkan

- Versi awal backend: masuk dengan token, batas perangkat, progres belajar per token, dan pengelolaan token oleh admin. `[endpoint]` `/auth`, `/me/progress`, `/admin/tokens`, `/health`. `[database]` Tabel `access_tokens`, `token_sessions`, `progress_docs`.
