# Setup lokal

## Prasyarat

- Windows 11 dengan Ubuntu di WSL 2.
- Docker Desktop aktif, integrasi WSL untuk Ubuntu diaktifkan, dan Docker Compose tersedia dari terminal Ubuntu.
- Akses ke Docker daemon. Audit mencatat Docker Engine `29.10.1`, Docker Compose `v5.8.1`, dan RAM Ubuntu sekitar `6,6 GiB`.

## Deployment yang sudah berjalan

Jalankan dari direktori proyek yang berisi `docker-compose.yml` dan `.env` yang sudah digunakan. Nama proyek Compose yang terverifikasi adalah `private-cloud`. Pertahankan nama itu jika direktori kerja dipindahkan agar Compose tetap merujuk ke resource yang sama.

```bash
docker context show
docker compose version
docker compose -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml config --quiet
docker compose -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml ps --all
curl --noproxy '*' --resolve localhost:8080:127.0.0.1 --fail --silent --show-error --max-time 5 http://localhost:8080/status.php
```

`cloud-database`, `cloud-nextcloud`, Redis, dan Nginx seharusnya `running` dan `healthy`. Cron seharusnya `running` dan memperbarui `lastcron`. Hanya Nginx memiliki published port `127.0.0.1:8080->80/tcp`. Pada instalasi siap pakai, endpoint status mengembalikan `installed: true`, `maintenance: false`, dan `needsDbUpgrade: false`. Buka `http://localhost:8080` dari Windows dan masuk dengan akun Nextcloud yang sudah ada.

Koneksi DB menggunakan host `db`, nama database `nextcloud`, dan akun database `nextcloud`. Compose membaca `MYSQL_ROOT_PASSWORD` dan `MYSQL_PASSWORD` dari `.env`. Mengedit `.env` saja tidak merotasi password MariaDB pada volume yang telah diinisialisasi. Perubahan kredensial memerlukan koordinasi antara akun MariaDB dan konfigurasi Nextcloud. [Variabel image resmi MariaDB](https://mariadb.com/docs/server/server-management/automated-mariadb-deployment-and-administration/docker-and-mariadb/mariadb-server-docker-official-image-environment-variables)

Task 02 sudah menerapkan `cloud_frontend` dan `cloud_backend`. Untuk deployment lain yang masih memakai `private-cloud_default`, ikuti [baseline dan rollback](NETWORKING.md) serta [prosedur pengujian](TESTING.md). Perubahan ke dua bridge dapat membuat ulang kedua container dan memutus layanan sementara. Pastikan backup dan restore sudah diuji, verifikasi kedua tag image lokal serta kedua mount, dan dapatkan persetujuan sebelum menerapkan ulang jaringan pada deployment aktif.

Overlay Task 03 bergantung pada `secrets/redis_password`. File ini dikecualikan dari Git dan dipasang hanya pada `app`, `cron`, dan `redis`. Untuk prosedur penyiapan pada deployment lain, lihat [konfigurasi cache](CACHING.md). Proses PHP Cron menambah penggunaan RAM sewaktu pekerjaan aktif. [Verifikasi Cron](BACKGROUND_JOBS.md)

Gateway HTTP Task 04 sudah aktif. Untuk menerapkan pada deployment lain, gunakan [prosedur cutover Nginx](REVERSE_PROXY.md#cutover-dan-pengujian). Validasi Compose dengan ketiga file yang ditunjukkan di atas. Cutover memerlukan persetujuan dan jeda karena port `8080` berpindah dari Apache ke Nginx.

Setelah gateway HTTP teruji, tambahkan `compose/https.yml` pada urutan overlay Task 04 sesuai [Phase A](HTTPS.md#penerapan-phase-a). Overlay memerlukan pasangan sertifikat mkcert. Tambahkan `compose/lan.yml` hanya setelah [pemeriksaan dan persetujuan LAN](LAN_ACCESS.md#binding-dan-pengujian-phase-b).

Jika laptop akan berpindah jaringan, gunakan [konfigurasi akses saat berpindah Wi-Fi](ROAMING_ACCESS.md). Nexora dapat memakai DNS internal Docker, dan HP dengan jalur VPN privat dapat memakai satu hostname tetap.

## Backup dan recovery

Setelah Restic tersedia, gunakan [panduan backup](BACKUP.md) untuk memulai repository di luar proyek dan menguji pemulihan data. Firewall, CA, sertifikat, dan konfigurasi produksi tidak diubah oleh bootstrap Restic. Lihat [status Task 06](TESTING.md#baseline-dan-pengujian-task-06) untuk pemeriksaan aktual.

## Instalasi baru di lingkungan terpisah

Gunakan Docker daemon terpisah dengan port `8080` tersedia dan tanpa container atau volume proyek lama. Compose saat ini menetapkan nama container secara eksplisit. Untuk menjalankan dua stack di daemon yang sama, siapkan konfigurasi uji dengan nama container, port, proyek, dan volume berbeda. [Penamaan proyek Compose](https://docs.docker.com/reference/cli/docker/compose/)

1. Siapkan repositori di Ubuntu. Jika `.env` belum ada, salin `.env.example` lalu setel izin baca dan tulis untuk pemilik.

   ```bash
   test ! -e .env && install -m 600 .env.example .env
   ```

2. Gunakan editor lokal untuk mengganti kedua placeholder dengan password unik yang berbeda. Password aplikasi di `.env` digunakan untuk akun database Nextcloud. Buat password admin Nextcloud secara terpisah melalui wizard.
3. Siapkan image versi yang disepakati pada daemon uji. Compose saat ini merujuk ke `nextcloud:apache` dan `mariadb:11.4`. Referensi tag tersebut dapat berubah di registry. Cocokkan image lokal dengan versi atau digest yang disetujui sebelum deployment. [Image Nextcloud](https://hub.docker.com/_/nextcloud) dan [pull policy Compose](https://docs.docker.com/reference/compose-file/services/#pull_policy)
4. Validasi konfigurasi, jalankan stack baru dengan image lokal, lalu periksa statusnya.

   ```bash
   docker compose config --quiet
   docker compose up -d --pull never
   docker compose ps --all
   ```

5. Buka `http://127.0.0.1:8080`, buat akun admin, dan selesaikan wizard. Jika wizard meminta detail database, pilih MySQL/MariaDB, gunakan database dan pengguna `nextcloud`, host `db`, dan nilai `MYSQL_PASSWORD` dari `.env` lokal.
6. Pastikan endpoint status menunjukkan aplikasi terpasang. Buat akun uji dan verifikasi unggah, unduh, berbagi ke akun yang diizinkan, serta penolakan akses dari akun di luar share.

## Pemeriksaan jika ada kendala

- Jika Docker tidak dapat diakses, pastikan Docker Desktop aktif, cek integrasi Ubuntu dan konteks Docker, lalu periksa izin akses daemon.
- Jika MariaDB belum `healthy`, periksa status container dan telaah log secara lokal dengan `docker compose logs --tail 50 db`. Sensor informasi sensitif sebelum membagikan kutipan log.
- Jika deployment lama tiba-tiba menampilkan wizard, periksa nama proyek serta volume yang terpasang sebelum mengisi wizard. Deployment ini menggunakan `private-cloud_nextcloud_data` dan `private-cloud_db_data`.
