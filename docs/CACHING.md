# Cache dan transactional file locking

## Status Task 03

Nextcloud `35.0.4` memakai APCu untuk local cache serta Redis untuk distributed cache dan transactional file locking. Redis, Nextcloud, dan dedicated Cron berbagi `cloud_backend` yang diterapkan pada Task 02. Detail sebelum deployment dan hasil uji tersedia di [baseline](TESTING.md#baseline-task-03) serta [hasil deployment](TESTING.md#hasil-deployment-task-03).

## Rancangan

APCu menyimpan cache lokal di tiap runtime PHP. Redis menyimpan cache yang dapat diakses bersama oleh Nextcloud Apache dan Cron. Transactional file locking memakai Redis untuk koordinasi operasi berkas yang bersamaan. Database MariaDB dan volume Nextcloud tetap menyimpan metadata dan file pengguna masing-masing. [Cache Nextcloud](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/caching_configuration.html) · [Transactional file locking](https://docs.nextcloud.com/server/stable/admin_manual/configuration_files/files_locking_transactional.html)

| Pengaturan | Target |
| --- | --- |
| `memcache.local` | `\OC\Memcache\APCu` |
| `memcache.distributed` | `\OC\Memcache\Redis` |
| `memcache.locking` | `\OC\Memcache\Redis` |
| `filelocking.enabled` | Tetap aktif |
| Endpoint Redis internal | `redis:6379` pada `cloud_backend` |
| Image resmi yang dipilih | `redis:8.4.10-alpine` |
| Penggunaan memori | `maxmemory 128mb`, `maxmemory-policy noeviction`, limit container `256m` |
| Persistensi Redis | RDB dan AOF dinonaktifkan untuk beban cache dan lock sementara |

Tag Redis dipin sampai patch dan varian Alpine. Versi 8 menyediakan opsi lisensi AGPLv3. Image yang ditarik untuk deployment ini memiliki digest `sha256:0c0e8ac24792a847348f32f0f319315f450ce05b497cc5ca73aaaa60021e3b45`. Autentikasi dan locking lulus dengan ekstensi `phpredis` `6.3.0` dari image Nextcloud yang sudah terpasang. [Tag image resmi Redis](https://hub.docker.com/_/redis/) · [Lisensi Redis](https://redis.io/legal/licenses/)

### Autentikasi dan konfigurasi efektif

Gunakan satu password acak dari file `secrets/redis_password`, yang diabaikan Git dan disediakan sebagai Compose secret hanya kepada Redis, `app`, dan `cron`. Batasi direktori host `secrets/` ke pemilik dengan mode `700`. File bersifat read-only bagi proses container agar dapat dibaca oleh `www-data` melalui mount Compose lokal. Redis membentuk ACL dari hash password pada `tmpfs`. Healthcheck memakai `REDISCLI_AUTH` selama proses `redis-cli` berjalan. Nilai password tidak menjadi argumen proses atau bagian dari hasil pemeriksaan. [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)

Pada instalasi baru yang sudah menjalankan Task 02, buat file secret sekali dengan format 64 digit heksadesimal. Gunakan `docker-compose.yml` dan `compose/redis.yml` bersama-sama. Jangan menimpa secret aktif ketika mengulang setup.

```bash
install -d -m 700 secrets
if [ ! -e secrets/redis_password ]; then
  (set -C; umask 077; openssl rand -hex 32 > secrets/redis_password) && chmod 444 secrets/redis_password
fi
docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml config --quiet
```

Gunakan fragment `*.config.php` khusus cache yang dibaca bersama oleh `app` dan `cron`. Fragment membaca secret yang sama dan menetapkan cache serta endpoint Redis. Cara ini menjaga `config.php` dan menghindari efek samping konfigurasi sesi yang dipicu `REDIS_HOST` pada entrypoint image. Audit menemukan `apcu.config.php` dan `config.php` memuat pengaturan local cache, sementara `redis.config.php` bawaan ada dengan pengaturan Redis yang belum aktif. Validasi konfigurasi efektif lewat OCC per kunci yang aman dan tampilkan hanya indikator keberadaan autentikasi. [Multiple configuration files](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/config_sample_php_parameters.html#multiple-merged-configuration-files) · [Nextcloud Docker image](https://github.com/nextcloud/docker)

CLI pada `app` dan `cron` tetap memakai `session.save_handler=files`. Integrasi tidak mengatur penyimpanan sesi ke Redis. Uji kesinambungan sesi Apache dan login dari browser setelah deployment.

### Kapasitas dan pemulihan Redis

`noeviction` mencegah Redis menghapus key lock untuk memberi ruang. Saat mencapai batas, operasi yang perlu menambah memori dapat ditolak dan cache atau penguncian berkas dapat gagal. Batas container memberi ruang awal bagi proses dan overhead di luar `maxmemory`; hasil `used_memory`, RSS, dan `used_memory_peak` menentukan penyesuaian selanjutnya. Kehilangan Redis menghapus lock sementara. Untuk restart terencana, hentikan pekerjaan Cron dan hentikan lalu lintas tulis sebelum me-restart Redis agar operasi aktif tidak kehilangan lock. [Redis key eviction](https://redis.io/docs/latest/develop/reference/eviction/)

## Pengujian dan troubleshooting

1. Verifikasi Redis healthy, unauthenticated `PING` menghasilkan `NOAUTH`, dan authenticated `PING` menghasilkan `PONG`. Keluarkan status saja.
2. Verifikasi `app` dan `cron` resolve `redis` melalui Docker DNS serta dapat mengautentikasi. Dari frontend-only, uji penolakan akses ke Redis melalui hostname dan IP backend milik proyek.
3. Cocokkan cache efektif, port, dan status file locking dengan tabel. Periksa Administration Overview serta log yang sudah disaring untuk error Redis. Gunakan berkas uji terpisah untuk operasi yang bertumpang tindih bila tersedia akun uji.
4. Rekam `used_memory`, `used_memory_peak`, `connected_clients`, `evicted_keys`, dan `rejected_connections`. Bandingkan `docker stats --no-stream` dan lima permintaan lokal ke `/status.php` dengan baseline. Endpoint ini memberi pemeriksaan respons yang ringan dan tidak mengukur performa upload atau cache berkas.

Jika muncul `NOAUTH` dari aplikasi, periksa apakah ketiga layanan dapat membaca Compose secret dan apakah fragment aktif. Jika operasi ditolak karena `OOM`, ukur penggunaan memori dan temukan sumber pengisian sebelum mengubah batas. Pertahankan `noeviction` untuk lock.

## Rollback Task 03

1. Hentikan `cron` dan arahkan pengguna untuk menjeda operasi tulis. Simpan Redis tetap berjalan selama Nextcloud masih menggunakannya.
2. Pulihkan mode background jobs yang tercatat di snapshot privat. Pada baseline deployment ini, hapus override yang sebelumnya belum tersimpan melalui `docker exec --user www-data cloud-nextcloud php occ config:app:delete core backgroundjobs_mode` untuk mengembalikan default AJAX.
3. Dengan persetujuan, jalankan `docker compose -p private-cloud -f docker-compose.yml up -d --no-deps --no-build --pull never --wait app` menggunakan Compose Task 02 dari snapshot bila file dasar telah berubah. Overlay Redis sudah tidak digunakan sehingga mount fragment cache dilepas dan pengaturan sesi dasar dipakai kembali. Pastikan OCC serta endpoint HTTP siap dan konfigurasi efektif tidak lagi memakai Redis. Setelah itu, hentikan Redis melalui overlay `compose/redis.yml` tanpa `FLUSHALL` atau operasi flush lain.
4. Verifikasi MariaDB healthy, volume lama terpasang, mode background jobs pulih, dan login serta file lama dapat diakses. Simpan salinan konfigurasi privat di luar direktori konfigurasi aktif.
