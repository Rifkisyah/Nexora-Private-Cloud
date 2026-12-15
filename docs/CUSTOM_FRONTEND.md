# Nexora Cloud

Phase B menyediakan antarmuka Neo-brutalism dengan Login Flow v2 dan data Nextcloud baca saja. Build default memuat akun, kuota, dan metadata dari API gateway. Gunakan HTTPS dari origin yang sama dengan Nextcloud. Nextcloud web serta klien resmi untuk sinkronisasi tetap di root.

## Prototipe Phase A

Prototipe berlabel simulasi masih tersedia sebagai mode yang dipilih secara eksplisit. Dari root proyek dengan Node.js 22 LTS (minimum 22.12):

```bash
cd frontend
npm ci
npm run dev:demo
```

Buka `http://127.0.0.1:5173/nexora-cloud/` pada mesin yang menjalankan preview. Untuk build demo, jalankan `npm run build:demo` lalu `npm run preview -- --outDir dist-demo --port 4173 --strictPort`. Mode ini melayani data simulasi tanpa login atau akses server.

## Menyiapkan deployment Phase B

1. Verifikasi recovery point Restic dan pemulihan dalam proyek terpisah. Catat mount dan konfigurasi runtime. Uji HTTPS, login, trusted domain, dan akses upstream dari jaringan Docker.
2. Isi `NEXORA_UPSTREAM`, `NEXORA_ORIGINS`, dan `NEXORA_CA_PEM` pada konfigurasi lokal sesuai [.env.example](../.env.example). Upstream perlu origin HTTPS yang bisa dijangkau dari container, dengan nama atau IP yang tercakup SAN. Loopback di dalam container menunjuk ke container itu sendiri. Daftar origin mencakup authority browser yang benar-benar tersedia lewat gateway. CA berupa sertifikat publik mkcert dalam format PEM.
3. Susun overlay lengkap agar jaringan, port, serta mount lama tetap sesuai dengan deployment aktif:

   ```bash
   stack=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml \
     -f compose/nginx.yml -f compose/https.yml -f compose/lan.yml -f compose/frontend.yml)
   "${stack[@]}" config --quiet
   "${stack[@]}" build nexora
   "${stack[@]}" --dry-run up -d --no-deps --no-build --pull never nginx nexora
   ```

4. Tinjau dry-run. Tambahan gateway menggunakan satu container baru. Overlay mengganti bind mount direktori konfigurasi TLS Nginx sehingga Nginx diperkirakan perlu recreation. Ajukan persetujuan sebelum menjalankan perintah deployment. Setelah disetujui, jalankan target yang sama tanpa `--dry-run`.
5. Validasi status dan mount, cek `nginx -t`, lalu buka `https://localhost:8443/nexora-cloud/` atau URL LAN HTTPS yang disetujui. Uji WebDAV, OCS, Nextcloud web, klien Android, Cron, backup dan monitoring yang tersedia setelah cutover.

Compose lokal tanpa LAN memakai urutan overlay runtime aktual dan hanya memasukkan `compose/lan.yml` bila LAN telah disetujui. Akses Phase B membutuhkan jalur dari BFF ke origin HTTPS upstream yang sah. Rancang dan uji authority internal dengan SAN serta trusted domain yang sesuai bila deployment hanya menerbitkan loopback.

## Rollback

Simpan rilis yang teruji dengan commit dan tag/digest image sebelum update. Untuk rollback versi Nexora, pakai image yang tercatat lalu ulangi dry-run hanya untuk gateway Nexora. Pergantian container mengakhiri sesi lokal.

Untuk menarik integrasi rute, gunakan overlay dasar, Redis, Nginx, HTTPS, dan LAN sesuai baseline produksi tanpa overlay frontend. Lakukan dry-run lalu minta persetujuan untuk recreation Nginx saja. Setelah rute Nextcloud lulus regresi, hentikan layanan Nexora melalui konfigurasi yang masih menyertakan overlay frontend. Pertahankan container dan volume Nextcloud untuk pemulihan. [Runbook pemulihan](DISASTER_RECOVERY.md)

## Routing dan startup setelah cutover

- `https://localhost:8443/` tetap menjadi Nextcloud. Nexora tersedia di `https://localhost:8443/nexora-cloud/` setelah overlay frontend aktif. Pada Wi-Fi privat yang terverifikasi memakai `192.168.0.160/24`, gunakan `https://192.168.0.160:8443/nexora-cloud/` dari perangkat yang mempercayai CA proyek.
- API kanonis tersedia melalui `/nexora-cloud/api/v1/`. Cookie sesi tetap memakai path API kanonis.
- Gunakan `scripts/start-cloud.sh` setelah Docker Desktop siap jika container produksi pernah dihentikan. Skrip memakai keenam overlay dan menjalankan `docker compose start --wait` untuk container yang sudah dibuat pada cutover. Untuk restart daemon atau Docker Desktop, Nginx dan Nexora memakai `restart: unless-stopped`. [Kebijakan restart Docker](https://docs.docker.com/engine/containers/start-containers-automatically/)
- Nginx meneruskan URI `/nexora-cloud/` apa adanya. FastAPI melayani aset statis dan fallback SPA, sementara folder, login, dan rute lain ditentukan React Router. Ketiadaan aset menghasilkan 404 dari FastAPI.

## Kandidat C1

Halaman **File Saya** memakai komponen dan token Neo-brutalism yang sama untuk kotak pilihan, bar tindakan, dialog tujuan dan hasil per item. Operasi berjalan melalui gateway FastAPI dan WebDAV Nextcloud. Pilihan hanya hidup di memori halaman selama akun dan folder itu aktif. Sebelum rollout, uji kandidat serta rollback image Phase B pada clone. Source frontend, gateway dan konfigurasi Compose berada dalam cakupan backup proyek yang sudah didokumentasikan. [Alur pengelolaan file](FILE_MANAGEMENT.md) · [Uji dan rollback C1](FRONTEND_TESTING.md#phase-c1)

## Panduan

- [Design system dan screenshot](DESIGN_SYSTEM.md)
- [Arsitektur dan audit deployment](FRONTEND_ARCHITECTURE.md)
- [Peta endpoint](API_REFERENCE.md)
- [Autentikasi](AUTHENTICATION.md) dan [manajemen sesi](SESSION_MANAGEMENT.md)
- [Integrasi Nextcloud](API_INTEGRATION.md) dan [hasil pengujian](FRONTEND_TESTING.md)
- [Rancangan tema dan branding](THEME_MANAGEMENT.md) serta [instalasi PWA](PWA_INSTALLATION.md)
