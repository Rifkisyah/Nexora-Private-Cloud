# Segmentasi jaringan Docker

## Baseline sebelum Task 02

Audit baca saja memverifikasi proyek Compose `private-cloud` pada konteks Docker `default`, Engine `29.10.1` dan Compose `v5.8.1`. Konfigurasi awal sama dengan `docker-compose.yml` pada commit `d645723a001d83dcd435bea4441d3fa9d8fded0b`. Kedua container memakai `private-cloud_default`, bridge dengan `internal=false`, dan tidak berjalan dalam mode host atau privileged. Pemeriksaan nama dengan prefiks proyek menemukan hanya bridge default sebelum perubahan. Compose memilih subnet secara otomatis untuk menghindari alokasi statis yang dapat bertabrakan dengan jaringan Docker lain.

| Layanan | Versi dan tag lokal | Image ID | Status dan volume baseline |
| --- | --- | --- | --- |
| `app` (`cloud-nextcloud`) | Nextcloud `35.0.4` · `nextcloud:apache` | `sha256:5431512180199cf20f008e51f364399d277f532ccbf1c61dec6ea4f98959d378` | `running` · `private-cloud_nextcloud_data` → `/var/www/html` |
| `db` (`cloud-database`) | MariaDB `11.4.14` · `mariadb:11.4` | `sha256:221c31c85c2243416cd7067326bc803694243bcf1d1edd3e655bee3e3124a476` | `running`, `healthy` · `private-cloud_db_data` → `/var/lib/mysql` |

Kedua tag lokal menunjuk ke image container yang sedang berjalan. Kedua volume memakai driver `local`, label proyek `private-cloud`, dan terpasang baca/tulis. Nextcloud melaporkan `db` sebagai database host. Endpoint `/status.php` melaporkan instalasi aktif, mode pemeliharaan nonaktif dan tanpa kebutuhan upgrade DB. Pemetaan port host adalah `127.0.0.1:8080` ke port `80/tcp` Nextcloud. Port MariaDB `3306/tcp` tidak dipublikasikan.

```mermaid
flowchart LR
    browser[Browser lokal] -->|127.0.0.1:8080| app
    subgraph bridge[private-cloud_default]
        app[Nextcloud] -->|db:3306| db[MariaDB]
    end
```

## Topologi Task 02

Segmentasi membatasi akses langsung dari frontend ke MariaDB. Satu bridge melayani akses Nextcloud dan menjadi jalur koneksi keluar Nextcloud. Bridge internal menerima koneksi database dari Nextcloud. Nginx dapat bergabung ke frontend dan Redis dapat bergabung ke backend pada tahap masing-masing.

```mermaid
flowchart LR
    browser[Browser lokal] -->|127.0.0.1:8080 ke port 80| app
    upstream[Jalur koneksi keluar] --- frontend
    subgraph stack[Docker Desktop]
        frontend[cloud_frontend] --- app[Nextcloud]
        app -->|db:3306| backend[cloud_backend internal]
        backend --- db[MariaDB]
    end
```

| Jaringan Compose | Nama pada Docker | Driver | Internal | Anggota layanan |
| --- | --- | --- | --- | --- |
| `cloud_frontend` | `private-cloud_cloud_frontend` | `bridge` | `false` | `app` |
| `cloud_backend` | `private-cloud_cloud_backend` | `bridge` | `true` | `app`, `db` |

Bridge Docker menghubungkan container anggota jaringan yang sama. `internal: true` mengisolasi jalur ke jaringan luar untuk layanan yang hanya menjadi anggota backend. Nextcloud menjadi anggota kedua bridge. `gw_priority: 1` pada frontend memilih gateway default Nextcloud melalui jaringan itu. Docker DNS menyediakan nama `db` untuk anggota backend. IP container dialokasikan otomatis dan dapat berubah saat container dibuat ulang. [Jaringan Compose](https://docs.docker.com/compose/how-tos/networking/) · [Gateway priority](https://docs.docker.com/reference/compose-file/services/#gw_priority)

| Jalur | Pemetaan |
| --- | --- |
| Host ke Nextcloud | `127.0.0.1:8080` → `app:80/tcp` |
| Nextcloud ke MariaDB | `db:3306/tcp` melalui Docker DNS di backend |
| Host ke MariaDB | Tanpa publikasi port |

Task 03 menggunakan backend internal untuk `redis:6379` dan dedicated Cron. Task 02 lulus pengujian DNS dan TCP dari Nextcloud serta penolakan akses ke MariaDB dari container frontend-only. Bridge `private-cloud_default` tetap tersedia dalam keadaan kosong. [Hasil pengujian segmentasi](TESTING.md)

Overlay Task 04 memindahkan port host `8080` dari `app` ke `nginx`. Keanggotaan Nginx terbatas pada frontend. Identitas proxy memakai alias Docker yang khusus untuk satu gateway, sedangkan upstream menggunakan nama service `app`. [Port, alias, dan pengujian gateway](REVERSE_PROXY.md)

Task 05 memisahkan binding loopback dari binding IPv4 LAN Windows. Port `8080` tidak dibuka ke LAN dan `8443` baru ditautkan ke IP LAN melalui overlay terpisah setelah verifikasi firewall. Audit menemukan profil WiFi Windows `Public` dan overlap subnet WSL dengan bridge backend. [Baseline dan konfigurasi LAN](LAN_ACCESS.md)

## Pengujian dan troubleshooting

Ikuti [prosedur pengujian](TESTING.md) untuk memeriksa keanggotaan, DNS, TCP, autentikasi database Nextcloud, dan penolakan akses dari container yang hanya bergabung di frontend. Uji alamat IP dibatasi pada IP MariaDB yang diperoleh dari inspeksi Docker proyek ini.

- Jika `docker compose -p private-cloud config --networks` menampilkan `cloud_frontend` dan `cloud_backend`, perintah itu telah membaca deklarasi Compose. Periksa jaringan aktual dengan `docker network ls --filter label=com.docker.compose.project=private-cloud`. Jika hasilnya hanya `private-cloud_default` dan kedua layanan masih terhubung ke sana, segmentasi belum aktif. Ikuti prosedur deployment yang disetujui di [panduan setup](SETUP.md#deployment-yang-sudah-berjalan).
- Jika `db` tidak ter-resolve dari Nextcloud, periksa apakah kedua layanan terhubung ke `private-cloud_cloud_backend`, lalu cocokkan host yang dibaca `php occ config:system:get dbhost`.
- Jika port `3306` dapat diakses dari frontend, periksa keanggotaan MariaDB, flag `internal`, publikasi port, dan apakah container diagnostik hanya tergabung di frontend. Hentikan pengembangan tahap berikutnya jika isolasi gagal.
- Jika endpoint loopback gagal, cek `docker compose ps --all`, pastikan MariaDB healthy, dan verifikasi binding `127.0.0.1:8080` milik `app`.
- Jika wizard instalasi muncul atau database tidak terbaca, hentikan perubahan. Cocokkan project name, kedua mount, dan image ID dengan baseline sebelum menjalankan pemulihan. Jangan isi wizard pada deployment yang sudah terpasang.

## Rollback

Jika overlay Redis dan Cron sudah aktif, lakukan [rollback Task 03](CACHING.md#rollback-task-03) sebelum mengembalikan jaringan Task 02. Langkah tersebut melepas dependency Nextcloud pada Redis sebelum segmentasi berubah.

Simpan perubahan Compose Task 02 dengan nama baru bila perlu sebelum menimpa file kerja. Cocokkan hasil `docker image inspect nextcloud:apache mariadb:11.4 --format '{{.Id}}'` dengan kedua ID baseline. Cocokkan nama dan mount volume dengan tabel baseline. Hentikan rollback bila image atau volume berbeda dan selesaikan penyebabnya terlebih dahulu. Rollback memerlukan persetujuan karena kedua container dapat dibuat ulang dan layanan bisa terputus sementara.

```bash
git restore --source=d645723a001d83dcd435bea4441d3fa9d8fded0b --worktree -- docker-compose.yml
docker compose -p private-cloud config --quiet && \
  docker compose -p private-cloud up -d --pull never --no-build --wait --wait-timeout 90
docker compose -p private-cloud ps --all
curl --noproxy '*' --fail --silent --show-error --max-time 5 http://127.0.0.1:8080/status.php
```

Setelah rollback, verifikasi kedua container kembali ke `private-cloud_default`, kedua volume lama terpasang, MariaDB healthy, dan instalasi Nextcloud lama merespons. Kedua bridge Task 02 dapat tetap ada dalam keadaan kosong. Prosedur memakai ulang database dan file pengguna serta image yang sama. [Perilaku `docker compose up`](https://docs.docker.com/reference/cli/docker/compose/up/)

## Batas isolasi pada satu host

Isolasi bridge berlaku untuk lalu lintas antarjaringan yang dikelola Docker. Akses administratif ke Docker daemon dapat mengubah keanggotaan jaringan atau memasang volume. Nextcloud sendiri dapat menjangkau MariaDB karena diperlukan untuk operasi aplikasi. Segmentasi tidak mengatasi kompromi host, daemon, atau Nextcloud, dan tidak mengenkripsi HTTP maupun koneksi database. [Driver bridge Docker](https://docs.docker.com/engine/network/drivers/bridge/)
