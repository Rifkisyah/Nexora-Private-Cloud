# Roadmap dan checklist implementasi

## Tahap 1 — Audit dan inisialisasi

- [x] Audit repositori, Compose, container, jaringan, volume, dan endpoint Nextcloud dengan pemeriksaan baca saja.
- [x] Dokumentasikan baseline, risiko, setup, pedoman pengembangan, dan template variabel.
- [x] Catat containerization, orkestrasi Compose, dan dua mount persisten yang sudah berjalan.
- [x] Catat hasil uji multi-user dan kontrol akses yang dilaporkan pengguna sebagai baseline fungsional.

## Tahap 2 — Segmentasi jaringan dan isolasi layanan

- [x] Catat baseline proyek, image dan mount, lalu dokumentasikan rollback dari Git. [Baseline Task 02](NETWORKING.md)
- [x] Definisikan `cloud_frontend` dan `cloud_backend` internal. Validasi bahwa perubahan Compose hanya memengaruhi jaringan.
- [x] Siapkan backup awal dan uji restore di lingkungan terpisah sebelum perubahan pada deployment aktif.
- [x] Terapkan perubahan dengan image lokal yang sama dan verifikasi isolasi, health MariaDB, endpoint Nextcloud, serta volume baseline. [Pengujian Task 02](TESTING.md)
- [ ] Konfirmasi login, file lama, dan sharing dari browser Windows.

## Tahap 3 — Redis dan dedicated Cron

- [x] Catat baseline cache, PHP, sesi, background jobs, dan resource. [Baseline Task 03](TESTING.md#baseline-task-03)
- [x] Selesaikan deployment dan pengujian kritis Task 02 agar `cloud_backend` tersedia.
- [x] Siapkan backup konfigurasi privat, jalankan Redis dengan Compose secret, dan verifikasi autentikasi serta isolasi frontend. [Cache dan file locking](CACHING.md)
- [x] Aktifkan cache terdistribusi dan locking Redis, lalu verifikasi dua pembaruan timestamp dari dedicated Cron. [Background jobs](BACKGROUND_JOBS.md)
- [x] Bandingkan sampel resource dan respons `/status.php` sebelum dan sesudah. [Hasil deployment](TESTING.md#hasil-deployment-task-03)
- [ ] Verifikasi sesi browser, file lama, operasi file uji, dan sharing.

## Task 04 — Nginx reverse proxy

- [x] Catat baseline gateway, port, trusted proxy, upload, dan resource. [Baseline Task 04](TESTING.md#baseline-task-04)
- [x] Siapkan overlay Nginx, fragment Nextcloud dan prosedur rollback. Validasi konfigurasi gabungan Compose. [Panduan gateway](REVERSE_PROXY.md)
- [x] Verifikasi Task 02 dan Task 03. Setelah persetujuan, validasi `nginx -t` dan konektivitas upstream menggunakan instance tanpa published port.
- [x] Terapkan cutover terkontrol. Verifikasi isolasi, URL kanonis, respons autentikasi WebDAV, forwarded headers, dan volume baseline. [Hasil deployment](TESTING.md#hasil-deployment-task-04)
- [ ] Konfirmasi login, file lama, upload/download, dan sharing dari browser Windows.

## Task 05 — HTTPS dan akses LAN pribadi

- [x] Audit prasyarat, headers HTTP, port, jaringan Windows, dan secret. Siapkan overlay HTTPS loopback dan LAN. [Baseline Task 05](TESTING.md#baseline-task-05)
- [ ] Setelah persetujuan, gunakan CA mkcert yang sama dan buat sertifikat dengan SAN aktual. Gateway HTTP Task 04 tersedia sebagai baseline.
- [ ] Phase A. Validasi `nginx -t`, chain, SAN, TLS 1.2/1.3, penolakan versi lawas, redirect, serta akses localhost. [HTTPS lokal](HTTPS.md)
- [x] Phase B. Terapkan overlay LAN dan verifikasi scope firewall Private, binding, serta HTTPS LAN dan localhost dari host. [Akses LAN](LAN_ACCESS.md)
- [ ] Phase B. Konfirmasi login, upload dan download dari browser serta aplikasi Nextcloud Android, dan verifikasi akses laptop lain.
- [ ] Phase C. Verifikasi headers, cookie, identitas proxy, upload/download, WebDAV, data lama, Redis dan Cron setelah cutover.

## Task 05C+ — Akses LAN melalui hostname lokal

- [x] Phase A. Audit source, validasi Compose, verifikasi pasangan TLS dan checksum arsip konfigurasi. [Audit dan perintah host](ZERO_CONFIG_ACCESS.md)
- [x] Phase A. Verifikasi HTTPS localhost, status Nextcloud dan BFF Nexora dari Ubuntu WSL dengan CA mkcert, serta buka status Nextcloud dan halaman Nexora dari browser Windows.
- [x] Phase A. Verifikasi Docker Engine, overlay aktual, status container dan published port proyek.
- [ ] Phase A. Verifikasi mount, jaringan dan konfigurasi efektif, serta Windows Firewall, portproxy, adapter dan recovery point Restic dari laptop server.
- [x] Phase B. Siapkan overlay Docker loopback dan kandidat relay TCP Windows.
- [x] Phase C. Siapkan kandidat mDNS dan uji sertifikat `nexora.local` dengan CA mkcert yang ada di staging.
- [x] Phase D. Siapkan persetujuan jaringan, pengikatan adapter, dan rekonsiliasi rule proyek. Uji kebijakan dengan data sintetis.
- [x] Phase E. Siapkan installer task Windows, status, log rotasi dan pemilihan overlay saat startup serta backup.
- [x] Phase F. Dokumentasikan operasi, rollout, rollback serta matriks pengujian. [Panduan otomasi](NETWORK_AUTOMATION.md)
- [x] Phase B–F. Verifikasi recovery point dan restore, uji `local-dns` pada clone untuk port kanonis `443` dan `8443`, serta tinjau dry-run Compose. [Hasil clone](TESTING.md#uji-clone-local-dns--15-desember-2026)
- [x] Phase B–F. Konfirmasi gateway Windows dan Wi-Fi Private, terapkan cutover HTTPS 443, lalu verifikasi localhost, rule firewall, relay, dan record A dari Windows. [Perintah cutover dan rollback](NETWORK_AUTOMATION.md#perintah-cutover-wsl)
- [ ] Phase B–F. Verifikasi dari HP dan klien lain pada Wi-Fi yang disetujui, termasuk trust CA, akses di luar jaringan yang disetujui, serta recovery setelah restart atau pergantian jaringan.

## Pekerjaan lanjutan — Resource management

- [ ] Ukur idle dan transfer file bersamaan. Tambahkan healthcheck aplikasi, lalu uji batas CPU dan RAM terhadap anggaran WSL sekitar `6,6 GiB`.

## Tahap 6 — Pengelolaan kredensial MariaDB

- [ ] Uji dukungan `_FILE` dan migrasi kredensial ke Compose secrets. Jika kredensial dirotasi, verifikasi autentikasi database setelah rotasi dan dokumentasikan jalur pemulihan.

## Task 06 — Backup Restic dan disaster recovery

- [x] Siapkan skrip backup konsisten, repository terenkripsi, isolation restore, dan dry-run retensi. [Panduan backup](BACKUP.md)
- [x] Inisialisasi repository, jalankan backup awal, serta verifikasi struktur dan seluruh pack dengan `check --read-data`. [Hasil pengujian](TESTING.md#backup-produksi-restore-dan-dry-run--15-desember-2026-1051-wib)
- [x] Uji pemulihan dump, akun, file sampel dan checksum pada project serta volume terpisah. Catat durasi restore aktual. [Disaster recovery](DISASTER_RECOVERY.md)
- [ ] Uji backup incremental dan ukur RPO serta RTO untuk pemulihan akses dari klien.
- [ ] Setelah persetujuan, aktifkan jadwal serta dokumentasikan recovery password dan salinan di media fisik lain. Tinjau dry-run retensi sebelum penghapusan snapshot.

## Tahap 8 — Monitoring dan dokumentasi akhir

- [ ] Pantau availability, kondisi healthcheck, CPU, RAM, kapasitas disk, dan umur backup dengan stack lokal yang ringan.
- [ ] Simulasikan gangguan dan verifikasi indikator atau alert pada lingkungan uji.
- [ ] Perbarui diagram, panduan setup, runbook pemulihan, hasil uji, dan skenario demo akademik.

## Task 11 — Nexora Cloud

- [x] Phase A. Audit baca saja, rancangan autentikasi dan deployment, serta prototipe responsif dengan data simulasi. [Panduan prototipe](CUSTOM_FRONTEND.md)
- [x] Phase B. Implementasikan sesi FastAPI dengan Login Flow v2, integrasi Nextcloud baca saja, dan antarmuka aktual. [API dan autentikasi](API_INTEGRATION.md)
- [x] Phase B. Uji restore konfigurasi routing secara terisolasi, terapkan overlay frontend dengan persetujuan, dan verifikasi localhost serta LAN setelah recreation Nginx.
- [ ] Phase B. Verifikasi recovery point dan restore penuh Restic serta regresi Android resmi pada perangkat pengguna.
- [ ] Phase C. Operasi file, share, permission, dan Upload Manager.
- [ ] Phase D. PWA dan verifikasi instalasi pada perangkat.
- [ ] Phase E. Tema persisten, branding admin, Compose, backup pengaturan, dan rollback.
- [ ] Phase F. Pengujian regresi, keamanan, recovery, dan resource.

### Task 11 · Phase C1

- [x] Audit source Phase A/B, temuan penyebab upload dan matriks fitur. [Audit Phase C](FEATURE_PARITY.md)
- [x] Kandidat source upload dan operasi file inti. [Pengelolaan file](FILE_MANAGEMENT.md) · [Pengelola unggahan](UPLOAD_MANAGER.md)
- [x] Lengkapi kandidat C1 dengan multi-seleksi, hasil per item, resolusi bentrok tanpa overwrite, dan precondition ETag sumber. [Keamanan operasi file](FILE_SECURITY.md)
- [ ] Build image, validasi Nginx efektif, uji Nextcloud dengan dua akun pada clone, serta uji Android, performa dan konsistensi lintas client.
- [x] Uji pemulihan konfigurasi routing di clone dan terapkan image Nexora dengan perubahan terbatas pada Nexora serta Nginx setelah persetujuan. [Rollout produksi](FRONTEND_TESTING.md#rollout-produksi-13-desember-2026)
- [ ] Verifikasi pemulihan penuh Restic terkini serta operasi file melalui perangkat dan akun produksi yang sesuai.
