# Pengujian Nexora Cloud

Untuk kandidat Task 05C+, ulangi smoke test `/nexora-cloud/` pada `https://nexora.local` dan `https://localhost:8443`. Periksa origin Login Flow v2, path cookie, status BFF, URL berbagi, upload, dan WebDAV resmi. Perubahan hostname membuat sesi cookie baru di browser pada origin tersebut. Matriks ini menunggu clone dan uji perangkat. [Matriks penerimaan](TESTING.md#matriks-penerimaan-task-05c)

## Cara menjalankan

Dari root proyek, gunakan lingkungan Python 3.12 terpisah untuk gateway:

```bash
python3.12 -m venv gateway/.venv
gateway/.venv/bin/python -m pip install --require-hashes -r gateway/requirements-test.txt
gateway/.venv/bin/python -m pytest -q gateway/tests
```

Untuk UI, gunakan Node.js 22 dan Chromium Playwright:

```bash
cd frontend
npm ci
npx playwright install chromium
npm run build
npm test
npm run build:demo
npm run test:demo
```

Suite Phase B menggunakan fixture HTTP pada boundary API browser. Suite demo memverifikasi data simulasi tetap berlabel. Ketiga viewport diuji melalui Chromium dengan profil desktop, tablet, dan emulasi mobile. Runner Ubuntu 26.04 memakai chromium-headless-shell dari build kompatibilitas Ubuntu 24.04 dan pustaka audio dari direktori sementara.

## Hasil Phase B · 13 Desember 2026

| Area | Status | Bukti |
| --- | --- | --- |
| Build dan lockfile | PASS | npm build aktual, npm build demo, dan image Docker multi-stage berhasil. Image Docker uji sekitar 212 MB. JS produksi sekitar 96 kB gzip secara total pada build yang diperiksa. |
| Audit dependensi frontend | PASS | Dua advisori tingkat tinggi dari React Router awal ditangani dengan pin 7.18.7. Audit npm untuk dependensi produksi kemudian mengembalikan nol temuan. |
| Pytest | PASS | 12 uji dengan fixture HTTPX. Mencakup login pending/authorized, expiry, logout, revoke, CSRF, cookie binding, URL allowlist, pembatasan polling, OCS status, parser DAV, path akun, folder kosong, kuota, downtime, dan timeout. |
| Playwright Phase B | PASS | 9 pemeriksaan pada desktop, tablet, dan mobile. Login dan progress, loading/error, pemulihan sesi, grid/list, tema gelap, breadcrumb dan pergantian akun pada kontrak API. |
| Regresi prototipe Phase A | PASS | 9 pemeriksaan tambahan pada mode demo, termasuk label simulasi, layout, dialog, tema, dan pemilihan file lokal. |
| Nextcloud dan TLS pada clone | PASS | Clone menggunakan image lokal yang sama dengan produksi (Nextcloud 35.0.4), project dan volume terpisah, port loopback 18443, CA terpisah. `nginx -t`, Nextcloud root, status BFF, dan penolakan listing tanpa sesi berhasil. |
| Login dan data Nextcloud aktual | PASS | Dua akun sintetis melakukan login dan grant Nextcloud melalui HTTPS. Verifikasi OCS profil, restorasi sesi, metadata, nama Unicode/spasi, folder kosong, favorit, kuota terbatas/tak terbatas, ringkasan dasbor, serta revoke app password saat logout. |
| End-to-end browser pada clone | PASS | Chromium 146 memakai CA clone dari database NSS sementara. Login, persetujuan di tab Nextcloud, dasbor, folder kosong, visibilitas file sesuai izin, dan logout lulus pada viewport desktop dan mobile emulasi. |
| Otorisasi dua akun pada clone | PASS | File privat Alice tidak muncul pada Bob dan metadata melalui sesi Bob ditolak. File yang dibagikan melalui Nextcloud terlihat pada Bob. Path traversal relatif ditolak dan cache scope kedua akun berbeda. |
| Resource pada clone | PASS | 24 permintaan dasbor aktual pada paralelisme empat, p50 73 ms dan p95 822 ms. Sampel setelah beban menunjukkan Nexora 45,14 MiB / 0,21% CPU, Nextcloud clone 422,6 MiB, Nginx clone 4,68 MiB. Sampel ini diambil setelah uji singkat. Pengukuran resource puncak dan SLA produksi masih menunggu uji representatif. |
| Compose kandidat dan regresi infrastruktur | PASS | Compose aktif dan overlay kandidat lulus `config --quiet`. Dry-run menambah Nexora dan merencanakan recreation Nginx saja pada target yang dipilih. HTTPS produksi loopback/LAN dan HTTPS produksi dari bridge Docker uji terverifikasi. App, MariaDB, Redis dan Nginx healthy. Cron berjalan. |
| Cutover produksi, perangkat fisik, 2FA/SSO, avatar akun khusus | NOT TESTED | Memerlukan pengujian akun dan perangkat yang sesuai. Android resmi, browser Windows, firewall LAN dari perangkat, serta remote access jika tersedia masih perlu diuji. |
| Backup dan monitoring | NOT TESTED | Snapshot dan restore Restic tidak dapat dikonfirmasi dengan konfigurasi default pada audit. Stack monitoring eksternal dan alarm belum diverifikasi. |

Smoke test protokol clone mengikuti form login dan grant resmi menggunakan HTTPX dengan CA tervalidasi. Suite kontrak UI memakai respons sintetis, sedangkan smoke test Chromium menggunakan API Nextcloud aktual pada clone yang sama. Semua data pengujian berasal dari clone melalui installer, WebDAV, dan OCS. Paket test, image, dan resource clone terpisah dari layanan aktif.

## Pemeriksaan manual sebelum dan sesudah cutover

1. Uji user biasa yang sudah pernah menggunakan Nextcloud serta akun baru melalui browser Windows, Android, dan LAN. Pastikan URL grant memakai authority perangkat. Periksa akses profile, file, folder, favorit dan kuota.
2. Konfirmasi logout, expiry dan revocation melalui Nextcloud **Pengaturan pribadi → Keamanan**. Uji sesi yang kedaluwarsa ketika folder sedang dibuka. Setelah rollback atau restart gateway, verifikasi prompt login ulang.
3. Uji Nextcloud web dan aplikasi resmi Android/desktop, WebDAV, OCS, akses LAN, Redis, MariaDB, Cron serta monitoring. Verifikasi backup terkini dan pemulihan terisolasi. Untuk remote access, uji hanya jalur yang memang telah disetujui dan aktif.
4. Rekam CPU, RAM, dan waktu respons pada beban representatif serta folder besar. Gunakan ukuran puncak sebelum menyesuaikan limit WSL. [Rancangan dan rollback](CUSTOM_FRONTEND.md)

## Tahap berikutnya

Phase C perlu menguji file mutation, operasi berbagi/izin, transfer besar, konflik, dan recovery. PWA dan instalasi perangkat dilanjutkan pada Phase D. Restart Windows/Docker Desktop, jaringan berpindah, sumber persisten, serta restore pengaturan lintas perangkat menjadi bagian dari pengujian deployment dan backup tahap berikutnya.

## Hotfix routing deployment

Audit menemukan lima overlay produksi aktif. Output `nginx -T` memperlihatkan mount TLS baseline dan routing root ke Nextcloud saja. HTML 404 pada rute Nexora saat itu berasal dari Nextcloud. Image produksi Nexora sudah tersedia, dan overlay frontend belum diterapkan.

Arsip rollback routing disimpan di `backups/nexora-routing.*/routing.tar` dengan checksum. Restore konfigurasi diuji pada clone yang memakai port 18443 dan penyimpanan terpisah. Kandidat pada clone lulus `nginx -t`, mengembalikan 200 untuk shell dan rute bertingkat, serta 308 dari alias API. Chromium memuat JavaScript, CSS, font, dan logo, menjalankan refresh rute serta login dua akun uji. Pemeriksaan shell diulang setelah restart dan recreation gateway clone. Public CA produksi yang sudah ada dipakai kembali untuk validasi HTTPS.

Smoke test browser yang dapat diulang setelah cutover menggunakan browser dengan CA proyek yang dipercaya:

```bash
cd frontend
NEXORA_TEST_ORIGINS=https://localhost:8443,https://192.168.0.160:8443 node tests/deployment-smoke.mjs
```

Uji reboot Windows, restart Docker Desktop, dan Android resmi memerlukan host serta perangkat pengguna.

### Cutover produksi

Nexora dan Nginx healthy setelah cutover. Chromium lulus pada rute Nexora melalui `https://localhost:8443` dan `https://192.168.0.160:8443`. Shell, JavaScript, CSS, font, logo, navigasi bertingkat, dan refresh terverifikasi tanpa error kritis. API status Nexora mengembalikan HTTP 200 dengan Nextcloud 35.0.4 pada kedua origin.

Nextcloud root mengembalikan redirect 302, `/status.php` mengembalikan 200, WebDAV tanpa sesi mengembalikan 401, dan OCS capabilities mengembalikan 200 pada kedua origin. ID container app, MariaDB, Redis, dan Cron serta mount volume persisten cocok dengan baseline sebelum cutover. Backup lifecycle sudah mendeteksi overlay frontend yang aktif.

Login Flow produksi lulus pemeriksaan inisiasi, halaman grant melalui HTTPS, status pending, dan pembatalan pada kedua origin. Login penuh dengan dua akun sintetis telah diuji pada clone. Nginx dan Nexora memakai kebijakan restart `unless-stopped`.

## Phase C1

### Audit ulang sebelum melengkapi C1

| Area | Status | Bukti |
| --- | --- | --- |
| Autentikasi dan isolasi dua akun Phase B | PASS | Hasil aktual sebelumnya pada clone Nextcloud 35.0.4 mencakup Login Flow HTTPS, logout/revocation, akses privat akun A ditolak pada akun B, visibilitas share, traversal dan cakupan cache terpisah. Audit source C1 mengonfirmasi ulang pengikatan sesi, Origin/CSRF, ID kanonis OCS, validasi OCS metadata, parser XML, TLS dan root DAV akun. |
| Compose tersimpan | PASS | Validasi `config --quiet` untuk stack Phase B dan kandidat C1. Rangkaian Phase B terakhir tercatat mulai dari dasar, lalu Redis, Nginx, HTTPS, LAN dan frontend. Kandidat menambahkan `compose/frontend-c1.yml`. |
| Versi dan konfigurasi runtime | NOT TESTED | Docker API menolak akses dan sandbox menolak socket loopback. Versi terakhir yang terdokumentasi adalah 35.0.4. Daftar overlay aktif, mount, `nginx -T`, aplikasi dan capabilities OCS efektif, kuota akun, dan batas web SAPI PHP belum dikonfirmasi ulang. |
| Review batas file dan routing | PASS | Source Nginx memiliki limit 2 GiB pada server HTTPS, 1 GiB pada endpoint upload kandidat, request/response buffering dimatikan, dan timeout proxy tulis/baca 300 detik pada server. Audit terdahulu mencatat Apache 1 GiB dan PHP CLI 512 MiB untuk `upload_max_filesize` dan `post_max_size`. Nilai `max_execution_time` dan limit web SAPI efektif masih perlu dibaca di deployment. |
| Backup/restore dan monitoring | NOT TESTED | Restic 0.18.1 tersedia. Repository/password pada lokasi default tidak dapat dikonfirmasi. Restore konfigurasi routing historis lulus pada clone, sedangkan recovery point Restic terkini, restore penuh dan monitoring aktif masih perlu diverifikasi. |
| Izin konfigurasi dan kapasitas host | PASS | `.env` mode 600, RAM WSL 6,6 GiB dengan 5,2 GiB tersedia, serta volume Windows sekitar 95 GiB kosong. [Baseline dan matriks pengukuran](PERFORMANCE_TESTING.md) |

Status Phase B tersebut dipakai sebagai gerbang untuk mengubah source C1. Sesi ini tidak menjalankan mutasi pada akun atau deployment Nextcloud.

### Validasi kandidat dengan multi-seleksi

| Pemeriksaan | Status | Hasil |
| --- | --- | --- |
| Compose Phase B dan C1 serta sintaks Python | PASS | `config --quiet` lulus pada kedua konfigurasi. `compileall` lulus untuk gateway, suite, dan skrip clone. |
| Pemeriksaan logika FileActions | PASS | Harness lokal dengan adapter sintetis memeriksa penolakan ETag lama dan tujuan absolut sebelum mutasi, pengodean path Unicode dan root akun, `Overwrite: F`, `If-Match`, bentrok tujuan serta precondition DELETE. |
| Build frontend | FAIL | Runner lokal memilih npm Windows yang gagal mengakses Node dari WSL. Eksekusi Node Windows langsung juga ditolak oleh socket WSL. |
| Pytest dan Playwright | NOT TESTED | Instalasi test dependencies Python tidak menemukan versi lockfile dalam sumber paket yang tersedia. Playwright membutuhkan Node dan listener Vite. Uji baru mencakup 412 sumber dan tujuan, batas mutasi, serta alur salin dengan hasil parsial dan Simpan keduanya. |
| C1 aktual, backup, regresi, perangkat resmi | NOT TESTED | Memerlukan Docker, HTTPS clone dan dua akun uji pada host yang dapat mengaksesnya. Uji end-to-end menjadi gerbang C2. |

### Kontrol penelusuran File Saya

Bundle JavaScript, CSS, dan font dari esbuild lokal serta transpile fixture Playwright lulus. Pemeriksaan unit sintetis lulus untuk urutan nama natural, ukuran, tanggal, nilai kosong, folder lebih dulu dan filter MIME. Build Vite lengkap dan uji interaksi Playwright masih terblokir oleh runner Node. Skenario Playwright yang ditambahkan mencakup pencarian lokal, pengurutan, filter jenis/favorit, dan **Pilih hasil**.

### Hasil kandidat sebelumnya

| Pemeriksaan sesi 13 Desember 2026 | Status | Hasil |
| --- | --- | --- |
| Frontend produksi dan demo | PASS | TypeScript dan Vite menghasilkan artefak produksi. |
| Compose | PASS | Overlay aktif dan kandidat tervalidasi dengan `config --quiet`. |
| Kontrak BFF | PASS | 19 pemeriksaan. Transport sintetis mencakup operasi inti, PUT Unicode dan kosong, part dan assembly, cleanup saat disconnect/gagal, 413/423/507, dua akun, CSRF, traversal, read-only dan range download. Runner memakai `os.read` dan `os.write` untuk wakeup event loop karena sandbox menolak socket send. Source aplikasi dan suite tetap memakai mekanisme standar. |
| Playwright | NOT TESTED | 15 skenario terdeteksi. Sandbox memblokir listener Vite dan startup Chromium, termasuk skenario antrean dan dialog tindakan. |
| Build image gabungan | FAIL | Docker API menolak akses dari sesi. Build Vite lokal berhasil secara terpisah. |
| Uji Nextcloud dan browser fisik | NOT TESTED | Socket Docker dan koneksi localhost diblokir. Upload, download, ZIP, izin akun, context menu, file operasi, backup, restore dan regresi layanan perlu diuji pada deployment. |
| Performa dan lintas perangkat | NOT TESTED | Belum ada sampel CPU, RAM, kuota, volume atau transfer C1 pada Nextcloud. Ruang bebas filesystem virtual lingkungan kerja sekitar 949 GiB dan RAM tersedia sekitar 3,6 GiB pada saat audit. |

### Audit dan uji di clone

1. Gunakan host Docker yang dapat mengakses daemon. Tetapkan project clone, volume baru dan port HTTPS loopback berbeda seperti 18443. Gunakan CA yang dipercaya. Verifikasi recovery point Restic dan uji restore sesuai panduan. Catat image ID runtime, daftar aplikasi dengan `occ app:list`, dan capabilities OCS menggunakan akun uji. Review hanya field relevan dari metadata Docker dan output capabilities. [Disaster recovery](DISASTER_RECOVERY.md)
2. Validasi Compose kandidat dan `nginx -t`. Gunakan dua akun Nextcloud uji. Di bawah folder sementara akun A, uji MKCOL, rename, move, copy, unduh byte-for-byte, ZIP, favorit dan delete biasa. Uji pilihan satu/banyak item pada daftar dan grid, izin campuran, hasil parsial, lewati, nama lain dan Simpan keduanya. Ubah sumber dari klien kedua setelah dipilih dan periksa konflik ETag. Coba tujuan anak folder sendiri, tombol tiga titik, klik kanan, Tab/Enter/Escape, dan lembar aksi sentuh.
3. Unggah file kosong, Unicode, satu file, beberapa file, serta folder berisi subfolder dari picker dan drag and drop. Uji duplikat dengan lewati, simpan keduanya, dan replace kecil. Batalkan unggahan saat masih mengirim, ulangi file gagal, dan putuskan jaringan pada file uji. Tunggu konfirmasi Nextcloud dan cocokkan ukuran dan checksum unduhan. Coba konfigurasi kuota terbatas pada akun uji untuk memeriksa HTTP 507.
4. Ukur file kecil, 100 MiB dan hingga 1 GiB sesuai kuota dan ruang host. Verifikasi batas per request Nginx/Apache, PHP web SAPI bila relevan dan ruang volume Nextcloud serta lokasi sementara. Ukur CPU dan RAM sebelum, selama dan setelah unggahan serentak terbatas. Uji range dan unduh streaming. Bersihkan hanya file uji.
5. Verifikasi melalui Nextcloud web asli, Android dan desktop. Unggah dari kedua arah dan periksa refresh, rename, pindah dan favorit lintas client. Uji akses pribadi akun A dari akun B dan tolak operasi tulis pada file share read-only. Coba sesi kosong, CSRF salah, traversal dan tujuan absolut. Verifikasi log tersaring, HTTPS lokal dan LAN, WebDAV, OCS, database, Redis, Cron, Restic dan monitoring bila aktif.
6. Uji restart Nexora dan Nginx pada clone. Ulangi smoke test setelah tiap proses sehat. Verifikasi restore konfigurasi dan image Phase B sebelum meminta izin rollout.

### Uji otomatis terhadap clone aktual

Setelah clone C1 aktif, jalankan dari terminal interaktif di host yang memiliki akses ke port loopback clone. Gunakan CA PEM publik clone, browser default yang memercayai CA tersebut, dua akun uji terpisah, dan app password WebDAV khusus akun A. Skrip membuka halaman Login Flow resmi untuk kedua akun dan meminta app password WebDAV tanpa echo. Skrip memverifikasi identitas akun sebelum menjalankan mutasi.

```bash
gateway/.venv/bin/python scripts/test-c1.py --ca /path/to/clone-rootCA.pem
```

Default origin adalah `https://localhost:18443`. Gunakan `--origin` bila clone memakai port loopback HTTPS lain. Uji besar memakai threshold yang dilaporkan gateway dan menghasilkan data sintetis secara streaming. Gunakan `--large-mib 1024` hanya setelah memeriksa kapasitas disk dan kuota clone. Gunakan `--large-mib 0` untuk mencatat transfer chunked sebagai **NOT TESTED**. Jika server menetapkan folder share masuk khusus, berikan `--incoming-folder`. Opsi `--skip-read-only` mencatat pemeriksaan ini sebagai **NOT TESTED** dan berguna jika app sharing dimatikan.

Skrip memeriksa upload kosong dan Unicode, bentrok dan ETag, ZIP dan range, operasi file, favorit, dua arah WebDAV, CSRF, pemisahan akun serta hak read-only. File besar dibaca kembali melalui WebDAV langsung dan diverifikasi SHA-256. Skrip membuat satu direktori acak, mencabut share uji yang dibuatnya lalu menghapus direktori tersebut melalui delete biasa. Untuk pengujian interaksi UI seperti cancel browser, picker folder, dan drag and drop, serta Android dan desktop resmi, ikuti checklist clone di atas.

Percobaan dari sandbox berhenti pada pemeriksaan status HTTPS sebelum Login Flow. Argumen CLI dan penolakan origin produksi tervalidasi secara lokal. Uji end-to-end tetap **NOT TESTED**.

### Rollout setelah persetujuan

Stack di bawah memakai overlay HTTPS loopback. Cocokkan argumen project dan overlay dengan runtime dahulu. Pastikan backup dapat dipulihkan. Simpan tag atau ID image yang telah diverifikasi pada deployment dan pastikan image rollback tersedia lokal. Rute Phase B dan C1 berada di direktori terpisah.

Jika `/nexora-cloud/` masih hanya menampilkan fitur baca, cocokkan image Nexora yang berjalan dengan artefak kandidat. Jalankan `"${base[@]}" ps --format '{{.Service}} {{.Image}}' nexora nginx` setelah mendefinisikan array di bawah. Cocokkan tag yang tercantum pada overlay dengan ID image hasil build untuk memastikan revisi yang berjalan sudah terbaru.

```bash
base=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml
    -f compose/nginx.yml -f compose/https.yml -f compose/frontend.yml)
candidate=("${base[@]}" -f compose/frontend-c1.yml)
"${candidate[@]}" config --quiet
"${candidate[@]}" build nexora
"${candidate[@]}" --dry-run up -d --no-deps --no-build --pull never nexora nginx
```

Periksa agar dry-run hanya menargetkan Nexora dan Nginx. Setujui recreation sebelum menjalankan perintah yang sama tanpa `--dry-run`. Periksa kesehatan layanan, mount, TLS, Nextcloud web, Nexora, OCS, WebDAV dan uji upload kecil setelah rollout. Skrip startup dan inventaris backup memilih overlay C1 berdasarkan mount aktual.

### Rollback Phase C1

Gunakan array `base` di atas dan verifikasi bahwa image lokal Phase B dan konfigurasi Nginx Phase B memakai prefix yang sama. Gunakan konfigurasi Nginx dari arsip pasangan image bila prefix build sebelumnya berbeda. Jalankan `"${base[@]}" --dry-run up -d --no-deps --no-build --pull never nexora nginx`. Setelah memeriksa rencana dan mendapat persetujuan recreation, jalankan tanpa `--dry-run`. Ulangi smoke test HTTPS, Nextcloud web dan Nexora. Sesi Nexora berakhir saat gateway dibuat ulang. Data yang sempat tersimpan tetap dikelola Nextcloud.

## Migrasi prefix Nexora 14 Desember 2026

Nexora tersedia melalui `https://localhost:8443/nexora-cloud/`. Rute login, halaman bertingkat, aset, API, dan path cookie mengikuti prefix baru. URL Nexora lama dan alias API lama mengembalikan HTTP 404. Nextcloud tetap tersedia di akar origin dan Nexora tetap mengaksesnya melalui DNS Docker.

Build TypeScript dan Vite serta 26 pengujian gateway lulus. Kandidat diuji dari Windows lewat proyek terisolasi di port `18444`. Proyek rollback di port `18445` lulus dengan konfigurasi hasil ekstraksi arsip dan image Nexora lama. Kedua proyek uji memakai backend status tiruan tanpa volume data produksi.

Dry run produksi hanya menargetkan Nginx dan Nexora. Keduanya healthy setelah cutover, `nginx -t` lulus, dan HTTPS tetap terikat ke `127.0.0.1:8443`. Hanya Nexora memakai image baru, `private-cloud-nexora:phase-c1-nexora-cloud`. ID container Nextcloud, MariaDB, Redis, serta Cron, jaringan, dan named volume cocok dengan pemeriksaan sebelum cutover.

Uji Windows memverifikasi status Nextcloud dan Nexora, redirect ke garis miring akhir, aset, halaman bertingkat, proteksi API file dan upload, serta penolakan URL lama. Login Flow v2 memakai cookie dengan path baru dan mencapai halaman login Nextcloud pada localhost. Uji Edge lulus untuk pemuatan aset, navigasi langsung ke halaman terlindungi, reload, dan pemeriksaan konsol. Playwright memakai trust store Windows melalui opsi Node `--use-system-ca`. Uji tidak memakai akun atau mengubah file pengguna.

Untuk rollback, verifikasi checksum arsip di `backups/nexora-prefix.TLvsAXEL/`, lalu ekstrak salinan secara privat. Pulihkan konfigurasi routing kedua overlay frontend dan `compose/frontend-c1.yml` dari arsip. Tag lokal `private-cloud-nexora:phase-c1` menyediakan image sebelum migrasi. Cocokkan ID image dan pastikan dry run hanya menargetkan Nginx serta Nexora sebelum menerapkan rollback.

## Kandidat perluasan fitur Files

Validasi build Docker dengan TypeScript dan Vite serta konfigurasi Compose lulus. Suite gateway lulus 22 pengujian dan regresi Playwright lulus 14 pengujian pada Edge desktop dan emulasi seluler. Clone Nextcloud 35.0.4 pada port 19443 memakai akun sintetis, jaringan, sertifikat, dan volume tersendiri. Dua akun memverifikasi Login Flow, pemisahan akses file privat, unggah, unduh, pembuatan folder, salin dan ubah nama, favorit, pencarian termasuk subfolder, Terbaru, pratinjau teks, unduh versi, pemulihan versi dan tempat sampah, CSRF, serta berbagi masuk dan keluar. Pengujian berbagi mencakup izin baca dan edit, pencabutan akses, serta pembuatan tautan. Unggahan bertahap sekitar 100 MiB lolos verifikasi SHA-256 setelah diunduh kembali. Unduhan ZIP dan permintaan byte range juga lulus. Pengujian Edge pada lebar 1440 dan 390 piksel mencakup pencarian, pratinjau, versi, berbagi, serta tempat sampah.

Dry-run Compose menargetkan pembuatan ulang `nexora` dan `nginx` saja. Image Phase B sebelumnya tersedia lokal untuk rollback. Cadangan konfigurasi routing tersimpan dalam `backups/nexora-parity-routing/routing.tar` dan lolos pemeriksaan SHA-256. Arsip ini mencakup konfigurasi yang diperlukan untuk menguji kembali rute Phase B bersama image aktif sebelumnya. Pemulihan routing dan image Phase B pada clone kedua di port 19444 lulus pemeriksaan Nginx, shell HTTPS, status Nextcloud dan penolakan WebDAV tanpa sesi. Cadangan Restic penuh terkini belum diverifikasi dalam tahap ini.

Rollout memakai overlay `compose/frontend-c1.yml` di atas overlay produksi yang sudah aktif. Setelah persetujuan pergantian image, ikuti urutan [rollout](#rollout-setelah-persetujuan) dan [rollback](#rollback-phase-c1). Cocokkan ID dan mount layanan yang tidak ditargetkan berdasarkan hasil pemeriksaan sebelum rollout, lalu uji status Nextcloud, login Nexora, aset, WebDAV dan OCS melalui HTTPS.


### Rollout produksi 13 Desember 2026

Image `private-cloud-nexora:phase-c1` dengan ID `sha256:2d6e40cc35ade3e7865e14142e5505f2d87c59de32f38627aa9bba5bb27c4337` diterapkan setelah persetujuan. Compose membuat ulang Nexora dan Nginx saja. Kedua layanan healthy dan `nginx -t` lulus. Nextcloud tetap pada versi 35.0.4. ID container Nextcloud, MariaDB, Redis, dan Cron cocok dengan pemeriksaan sebelum rollout. Mount `private-cloud_nextcloud_data` serta `private-cloud_db_data` dan jaringan layanan juga cocok.

HTTPS dengan CA proyek lulus pada localhost dan alamat LAN yang sudah aktif. Shell, bundle fitur baru, refresh rute bertingkat, endpoint status, WebDAV, OCS capabilities dan Login Flow hingga status pending serta pembatalan terverifikasi. Permintaan unggah tanpa sesi dengan body 32 KiB diteruskan ke pemeriksaan sesi dan ditolak dengan 401. Layar login produksi juga termuat pada Edge dengan lebar 1440 dan 390 piksel. Pengujian baca dan tulis terautentikasi dilakukan pada clone dengan dua akun sintetis.


### Perbaikan File Saya dan clipboard

Rute Nginx dengan akhiran `/files/` sebelumnya mengarahkan GET daftar folder dengan parameter `path=` ke URL dengan garis miring tambahan melalui HTTP 301. Frontend menolak pengalihan pada fetch API. Rute pencocokan persis meneruskan daftar folder langsung ke gateway, sehingga metadata izin tersedia untuk unggah, buat folder, pindah, dan salin.

Clone dengan konfigurasi Nginx yang diperbaiki lulus pemeriksaan daftar folder root dan subfolder, MKCOL, PUT, MOVE, dan COPY. Edge membuka File Saya, membuat folder dari toolbar, mengunggah file dan folder bertingkat, lalu menjalankan salin-tempel dan potong-tempel. Uji browser mengonfirmasi setiap subfolder pada satu pilihan unggah dibuat sekali untuk beberapa file yang berbagi lokasi. Smoke test deployment sekarang memeriksa endpoint daftar folder tanpa mengikuti pengalihan.

Dry-run hanya menargetkan Nexora. Image sebelumnya dicadangkan pada `private-cloud-nexora:phase-c1-before-files-fix`, sedangkan salinan konfigurasi sebelumnya dan checksum disimpan di `backups/nexora-files-route/`. Image sebelumnya juga lulus operasi file pada clone ketika dipakai bersama perbaikan rute Nginx. Untuk pemulihan image frontend, gunakan image cadangan dengan rute Nginx yang sudah diperbaiki.

Perbaikan aktif di produksi pada 13 Desember 2026 dengan image `private-cloud-nexora:phase-c1` ID `sha256:acfcf1397d401fe297d936507566c07b984a8eba6c4735bfc76926990ac36450`. Nginx memuat ulang konfigurasi dan hanya container Nexora dibuat ulang. Smoke test HTTPS lokal dan LAN lulus, termasuk respons 401 langsung dari endpoint daftar folder untuk permintaan tanpa sesi, bundle clipboard, WebDAV, OCS, dan Login Flow. ID container lain, volume persisten, dan jaringan cocok dengan baseline. Regresi Playwright lulus 14 pengujian desktop dan seluler. Operasi file terautentikasi diuji di clone.

### Dialog unggah dan pohon folder

Dialog unggah memisahkan **Unggah file** dan **Unggah folder**. Lokasi ditampilkan sebelum pengguna membuka picker, dengan daftar pemilih tujuan yang dibuka melalui **Ubah tujuan**. Pemilihan memulai unggahan ke lokasi yang ditampilkan. Tata letak menempatkan dua pilihan dalam kolom seimbang pada desktop dan menumpuknya pada layar sempit. Toolbar File Saya, tombol header, dan bar tujuan menyesuaikan ruang tanpa mengubah jalur unggah API.

**Pohon folder** tersedia di sidebar desktop dan melalui tombol di header seluler. Setiap cabang memakai endpoint daftar folder yang sama dengan File Saya dan dimuat saat dibuka. Tautan folder membuka lokasi tersebut serta menandai lokasinya jika aktif. Daftar tetap dibatasi izin akun Nextcloud.

Perubahan hanya mencakup frontend. Kandidat dibangun sebagai `private-cloud-nexora:phase-c1-ux-test`. Dry-run Compose hanya menargetkan Nexora. Image produksi sebelumnya tetap menjadi rujukan pemulihan, dan rute Nginx yang telah diverifikasi tetap digunakan.

Build TypeScript dan Vite lulus. Di clone Nextcloud, Edge menguji lebar 320, 390, 900, dan 1440 piksel. Pemeriksaan mencakup pembukaan dan penutupan subfolder, navigasi ke folder aktif, pergantian tujuan unggah, ukuran kedua tombol unggah, dan batas horizontal dialog. Uji picker asli mengunggah file dan folder bertingkat melalui Nginx ke Nextcloud. Suite Playwright lulus 16 pengujian desktop dan seluler.
