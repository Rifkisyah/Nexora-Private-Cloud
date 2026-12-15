# Background jobs Nextcloud

## Baseline dan rancangan

Background jobs menjalankan pekerjaan pemeliharaan dan tugas terjadwal aplikasi Nextcloud. Saat audit, `core/backgroundjobs_mode` tidak memiliki nilai tersimpan yang terdeteksi. Mode default Nextcloud 35 adalah AJAX. `lastcron` tersedia, tetapi tidak membuktikan adanya dedicated Cron. Tidak ada proses Cron di container Apache saat diperiksa. [Background jobs Nextcloud 35](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/background_jobs_configuration.html)

| Mode | Pemicu |
| --- | --- |
| AJAX | Kunjungan pengguna memicu pekerjaan latar belakang. |
| Webcron | Penjadwal memanggil `cron.php` melalui HTTP. |
| Cron | Penjadwal lokal menjalankan `cron.php` melalui PHP CLI secara berkala. |

Task 03 menjalankan satu service `cron` dengan image ID yang sama dengan `app`, entrypoint `/cron.sh`, dan `restart: unless-stopped`. Image menyediakan jadwal setiap lima menit untuk `www-data` dan APCu aktif pada PHP CLI. Cron berbagi `private-cloud_nextcloud_data` di `/var/www/html`, fragment cache, dan Compose secret Redis. Healthcheck aplikasi memverifikasi instalasi siap sebelum Compose menjalankan Cron. [Hasil pengujian](TESTING.md#hasil-deployment-task-03)

Cron hanya bergabung ke `cloud_backend`. Cron dapat menjangkau `db:3306` dan `redis:6379`, tanpa port host atau Docker socket. Pekerjaan yang memakai SMTP eksternal, federasi, atau layanan luar lain dapat memerlukan jalur keluar. Sebelum menyediakan jalur itu, identifikasi pekerjaan dan tujuan yang benar-benar dibutuhkan. [Nextcloud Docker image](https://github.com/nextcloud/docker) · [Jaringan Compose](https://docs.docker.com/compose/how-tos/networking/)

## Verifikasi setelah deployment

1. Periksa penjadwal pada host, WSL, dan deployment untuk `cron.php` agar hanya satu penjadwal menjalankan pekerjaan. Jalankan service `cron` setelah endpoint aplikasi siap, lalu aktifkan mode terjadwal melalui `docker compose exec -u www-data app php occ background:cron`.
2. Verifikasi mode, image ID, mount, anggota backend, dan apakah proses memakai jadwal `www-data` yang disediakan image. Periksa bahwa PHP CLI dari container Cron memuat APCu dan Redis.
3. Catat nilai awal melalui `docker compose exec -u www-data app php occ config:app:get core lastcron`. Tunggu dua interval lima menit tanpa menjalankan `cron.php` manual. Catat dua pembaruan timestamp dan periksa status pekerjaan serta log yang telah disaring. Status container `running` saja belum membuktikan scheduler bekerja. [Perintah OCC untuk background jobs](https://docs.nextcloud.com/server/stable/admin_manual/occ_apps.html)

Jika timestamp tidak maju, periksa jadwal, waktu kontainer, akses volume, konektivitas DB dan Redis, mode pemeliharaan, dan error PHP. Jika menemukan penjadwal ganda, hentikan penjadwal tambahan sebelum mengulangi verifikasi. Untuk kembali ke baseline, ikuti [rollback Redis dan Cron](CACHING.md#rollback-task-03).
