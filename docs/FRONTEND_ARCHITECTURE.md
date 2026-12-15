# Arsitektur frontend Nexora Cloud

## Audit baca saja Phase A · 13 Desember 2026

| Area | Temuan |
| --- | --- |
| Compose | Engine 29.10.1. Proyek `private-cloud` menggunakan `docker-compose.yml` kemudian `redis.yml`, `nginx.yml`, `https.yml`, dan `lan.yml` dari direktori `compose/`. Validasi `config --quiet` lulus. Nextcloud, MariaDB, Redis, dan Nginx healthy. Cron berjalan. |
| Nextcloud | `status.php` melalui TLS mencatat 35.0.4, terpasang, di luar maintenance, dan tanpa kebutuhan upgrade DB. Halaman `/login` mengembalikan 200 dan memuat shell guest serta aset login inti. Baseline visual yang teramati terbatas pada markup guest. Tampilan setelah login dan personalisasi akun belum diperiksa. |
| Nginx | HTTP loopback `8080` mengarah ke HTTPS. TLS memakai konfigurasi `config/nginx/tls.d/nextcloud.conf`, validasi authority, dan upstream `app:80`. Rute root, DAV, dan OCS diteruskan ke Nextcloud. CalDAV dan CardDAV memakai redirect gateway. |
| LAN dan remote | Docker menunjukkan binding HTTPS `127.0.0.1:8443` dan `192.168.0.160:8443`. Permintaan WSL ke keduanya lulus dengan CA mkcert. Dokumentasi LAN mencatat aturan Windows Firewall profil Private. Perangkat fisik dan aturan firewall Windows belum diperiksa ulang. Remote access tidak ditemukan dalam overlay aktif dan dokumentasi proyek. Jalur eksternal di luar proyek belum diverifikasi. |
| Penyimpanan | `private-cloud_nextcloud_data` terpasang di `/var/www/html` pada app dan Cron. `private-cloud_db_data` terpasang di `/var/lib/mysql` pada DB. App memakai bridge frontend dan backend. Nginx memakai frontend. MariaDB, Redis dan Cron hanya memakai backend internal. |
| Restic dan restore | Restic 0.18.1 tersedia dan direktori state default ada. File password pada jalur default tidak ditemukan dan daftar recovery point tidak bisa dikonfirmasi dengan konfigurasi default sesi ini. Dokumen historis mencatat uji restore manual Task 04. Integritas repository, snapshot terkini, jadwal Windows, dan restore Restic aktual belum dikonfirmasi. |
| Monitoring | Healthcheck Docker tersedia untuk empat layanan. Inventaris Docker tidak menunjukkan Prometheus atau Grafana. Monitoring eksternal belum diverifikasi. |
| Kapasitas | WSL melihat 12 CPU logis, RAM 6,6 GiB, swap 2 GiB, dan sekitar 950 GiB kosong pada filesystem virtual. Ruang fisik Windows belum diukur ulang. |
| Sampel idle | DB 164,9 MiB / 0,02% CPU, Nextcloud 324,6 MiB / 0,01%, Cron 2,516 MiB / 0,00%, Nginx 5,391 MiB / 0,00%, Redis 11,43 MiB / 0,21%. Sampel sesaat. Profil beban transfer tetap diperlukan. |
| Kredensial | Izin `.env` terverifikasi `600`. Audit memakai output terpilih untuk metadata Docker dan endpoint publik. |

Pemeriksaan kemampuan WebDAV dan OCS dijabarkan pada [rancangan integrasi](API_INTEGRATION.md).

## Audit ulang Phase B · 13 Desember 2026

Compose aktif masih memuat overlay dasar, Redis, Nginx, HTTPS dan LAN. Validasi konfigurasi lulus. Nextcloud 35.0.4 merespons lewat HTTPS loopback dan LAN dengan validasi CA. App, MariaDB, Redis dan Nginx healthy. Cron aktif. Mount Nextcloud dan MariaDB cocok dengan baseline Phase A. WSL melaporkan sekitar 4,1 GiB RAM tersedia dari 6,6 GiB dan sekitar 949 GiB kosong pada filesystem virtual. Sampel RAM app/DB/Cron/Nginx/Redis adalah 333,7 / 166,4 / 16,4 / 5,4 / 11,1 MiB. Free space fisik Windows belum diukur ulang.

Restic 0.18.1 tersedia dan prasyarat akses pada lokasi password default belum tersedia dalam sesi audit. Recovery point, restore Restic, tugas Windows dan monitoring eksternal masih berstatus NOT TESTED. Dokumen Phase A memuat status firewall yang terakhir tercatat. Pemeriksaan perangkat LAN fisik, aplikasi resmi dan remote access di luar proyek masih memerlukan pengujian.

## Arsitektur Phase B

```mermaid
flowchart LR
    browser[Browser Nexora] -->|HTTPS origin yang sama| gateway[Nginx]
    official[Nextcloud web dan klien resmi] -->|HTTPS| gateway
    gateway -->|/nexora-cloud/ dan /nexora-cloud/api/v1/| bff[Nexora FastAPI dan aset React]
    gateway -->|Nextcloud root, DAV dan OCS| nc[Nextcloud]
    bff -->|TLS tervalidasi, origin tetap| gateway
    bff --- sessions[(Sesi dalam RAM)]
    nc --- ncdata[(Volume Nextcloud dan database)]
```

Build multi-stage menggabungkan aset statis React dan FastAPI dalam satu image. Satu container Nexora bergabung ke bridge frontend. Port HTTP internal hanya dijangkau dari bridge Docker dan health check dinilai di dalam container. Koneksi keluar menuju Nextcloud dipakai untuk Login Flow, OCS dan DAV. CA publik dipasang read-only melalui Compose secret. Gateway tidak bergabung dengan jaringan database dan tidak me-mount storage Nextcloud.

Overlay frontend menyediakan konfigurasi TLS kandidat pada direktori terpisah. Candidate menambahkan rute `/nexora-cloud/` serta meneruskan prefix API dengan prioritas di FastAPI. Rute Nextcloud dan redirect well-known tetap memakai konfigurasi upstream yang sama. Baseline produksi tersimpan di konfigurasi TLS awal sehingga rollback dapat mengembalikan bind mount lama.

```text
frontend/
  src/{CloudApp,CloudFiles,LoginScreen,DemoApp,ui,account,api,design,store}
  tests/{phase-b,prototype}.spec.ts
gateway/
  app/{main,api,config,nextcloud,dav,sessions,schemas,errors}.py
  tests/test_gateway.py
  requirements*.in, requirements*.txt
  Dockerfile, Dockerfile.dockerignore
compose/frontend.yml
config/nginx/frontend-tls.d/nextcloud.conf
```

## Operasi dan pemulihan

Image menggunakan user non-root, root filesystem read-only, tmpfs terbatas, restart policy, dan batas awal CPU/RAM yang dievaluasi dengan sampel pada clone. Daftar folder memakai Depth 1 dengan respons terbatas. Dasbor meminta kuota root dan satu listing root. Halaman favorit meminta REPORT saat dibuka. Pemuatan folder besar dan kebutuhan pagination menjadi pengujian lanjutan.

Simpan sumber, dependensi terkunci, aset, dan konfigurasi frontend bersama arsip infrastruktur Restic. Arsip saat ini sudah mencakup Compose, konfigurasi, dokumen, dan skrip. Tambahkan sumber `frontend/` dan `gateway/` ke cakupan backup melalui perubahan berikutnya yang diuji secara terisolasi. Kecualikan dependensi terpasang, build yang dapat dibuat ulang, serta materi test. Sesi Nexora berada di RAM. Jika branding persisten ditambahkan nanti, snapshot pengaturan yang konsisten diperlukan.

[Deployment dan rollback](CUSTOM_FRONTEND.md) · [Autentikasi](AUTHENTICATION.md) · [Hasil pengujian](FRONTEND_TESTING.md)
