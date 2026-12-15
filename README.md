# Private Cloud Storage

Proyek akademik Cloud Computing yang menggunakan Nextcloud dan MariaDB untuk mendemonstrasikan containerization, orkestrasi layanan, penyimpanan persisten, serta pengelolaan akses. Stack berjalan di Docker Desktop melalui Ubuntu di WSL 2 pada Windows 11 tanpa biaya hosting atau API berbayar.

## Akses lokal

Buka `https://localhost:8443` untuk Nextcloud dan `https://localhost:8443/nexora-cloud/` untuk Nexora dari host Windows. Pada Wi-Fi Private yang disetujui, gunakan `https://nexora.local/` dan `https://nexora.local/nexora-cloud/` melalui relay HTTPS 443 Windows. Docker tetap menerbitkan gateway di loopback. [Otomasi dan rollback](docs/NETWORK_AUTOMATION.md) · [Trust CA mkcert](docs/LAN_ACCESS.md#trust-pada-perangkat-klien)

Dari root proyek Ubuntu, cocokkan overlay aktif dengan label Nginx. Deployment Task 05C+ memakai overlay `local-dns` setelah Nexora C1.

```bash
docker inspect --type container --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' private-cloud-nginx-1
stack=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml -f compose/https.yml -f compose/frontend.yml -f compose/frontend-c1.yml -f compose/local-dns.yml)
"${stack[@]}" config --quiet
"${stack[@]}" ps --all
```

## Status proyek

Nextcloud menerima koneksi dari loopback dan mengakses MariaDB melalui nama `db`. Task 02 menerapkan `cloud_frontend` dan `cloud_backend` internal. Nextcloud terhubung ke keduanya, sedangkan MariaDB ada di backend. Lihat [hasil pengujian Task 02](docs/TESTING.md) untuk bukti isolasi dan verifikasi browser yang masih diperlukan.

Overlay `compose/redis.yml` menambahkan Redis dan Cron pada backend. Gunakan file Compose dasar dan overlay ini bersama-sama untuk pengelolaan stack Task 03. [Cache dan file locking](docs/CACHING.md) · [Background jobs](docs/BACKGROUND_JOBS.md)

Gateway HTTP Task 04 aktif melalui `compose/nginx.yml`. Nginx saja yang menerbitkan `127.0.0.1:8080` dan meneruskan trafik ke Nextcloud melalui frontend Docker. Gunakan browser Windows pada host untuk verifikasi gateway. [Panduan gateway](docs/REVERSE_PROXY.md) · [Hasil pengujian](docs/TESTING.md#hasil-deployment-task-04)

Task 05B pernah menerbitkan HTTPS pada loopback dan IPv4 Wi-Fi Windows dengan rule inbound khusus subnet rumah. Pada 14 Desember, jalur HTTPS dipulihkan dengan binding loopback. Status listener dan rule Windows saat ini perlu diperiksa dari host. [Pemulihan loopback](docs/ROAMING_ACCESS.md#pemulihan-loopback-14-desember-2026) · [Audit Task 05C+](docs/ZERO_CONFIG_ACCESS.md)

## Panduan

- [Setup lokal](docs/SETUP.md) mencakup deployment yang sudah berjalan dan instalasi baru.
- [Arsitektur dan hasil audit](docs/ARCHITECTURE.md) mencatat topologi, risiko, serta struktur modular yang diusulkan.
- [Segmentasi jaringan](docs/NETWORKING.md) mencatat baseline, topologi, troubleshooting, dan rollback.
- [Akses LAN lewat hostname lokal](docs/LOCAL_DNS.md) memuat URL kandidat Task 05C+, trust CA dan diagnosis dari klien.
- [Otomasi jaringan](docs/NETWORK_AUTOMATION.md) dan [lifecycle](docs/SERVICE_LIFECYCLE.md) memuat persiapan, startup, operasi harian dan rollback Windows.
- [Keamanan](docs/SECURITY.md) dan [pengujian](docs/TESTING.md) mencatat kontrol akses jaringan dan cara memverifikasinya.
- [Cache dan file locking](docs/CACHING.md) serta [background jobs](docs/BACKGROUND_JOBS.md) mencatat rancangan, verifikasi, dan rollback Task 03.
- [Reverse proxy Nginx](docs/REVERSE_PROXY.md) mencatat konfigurasi, batas upload, cutover dan rollback.
- [Backup Restic](docs/BACKUP.md) dan [disaster recovery](docs/DISASTER_RECOVERY.md) mencatat snapshot terenkripsi, jadwal, dan uji restore terisolasi.
- [Roadmap dan checklist](docs/TASKS.md) mencatat pekerjaan selesai dan kriteria pengujian setiap tahap.
- [Pedoman pengembangan](AGENTS.md) menjelaskan batas perubahan infrastruktur, data, dan kredensial.
- [Template variabel](.env.example) menyediakan placeholder untuk instalasi baru. Pertahankan `.env` yang sudah digunakan pada deployment aktif.

## Nexora Cloud

Nexora Cloud memakai login Nextcloud dan gateway FastAPI untuk operasi file. Mode demo Phase A tersedia secara eksplisit untuk peninjauan desain. Lihat [panduan frontend serta rancangan rollout](docs/CUSTOM_FRONTEND.md), [arsitektur dan audit](docs/FRONTEND_ARCHITECTURE.md), serta [hasil pengujian](docs/FRONTEND_TESTING.md).

### Fitur Nexora di /nexora-cloud/

Nexora menyediakan unggah file dan folder dengan antrean, pembuatan folder, ubah nama, pindah, salin, hapus, unduh file atau ZIP, favorit, serta aksi beberapa item. Pencarian nama dan halaman Terbaru mencakup subfolder. Panel file memuat pratinjau teks atau gambar, detail, riwayat versi, dan berbagi. Halaman Tempat sampah menyediakan pemulihan file dan folder sesuai kebijakan Nextcloud.

Alamat layanan lokal adalah `https://localhost:8443/nexora-cloud/`. Pada LAN yang sudah dikonfigurasi, gunakan alamat HTTPS Nextcloud dengan akhiran `/nexora-cloud/`. [Pengelolaan file](docs/FILE_MANAGEMENT.md) · [Berbagi](docs/FILE_SHARING.md) · [Migrasi prefix dan rollback](docs/FRONTEND_TESTING.md#migrasi-prefix-nexora-14-desember-2026)

Menu **Kolaborasi** menyediakan tim, percakapan, tugas, agenda, kontak chat, aktivitas, dan pemberitahuan melalui aplikasi pada instalasi Nextcloud. [Panduan kolaborasi](docs/COLLABORATION.md)

Nexora menyediakan tombol **Daftar akun** saat pendaftaran diaktifkan dan panel **Kelola akun Nextcloud** untuk administrator. [Pendaftaran dan pengelolaan akun](docs/ACCOUNT_MANAGEMENT.md)
