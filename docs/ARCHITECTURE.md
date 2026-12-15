# Arsitektur dan audit infrastruktur

## Baseline Task 01

```mermaid
flowchart LR
    client[Browser lokal] -->|HTTP 127.0.0.1:8080| app
    subgraph docker[Docker Desktop dan WSL 2]
        subgraph bridge[private-cloud_default]
            app[app<br/>cloud-nextcloud] -->|db:3306| db[db<br/>cloud-database]
        end
        app --- appdata[(private-cloud_nextcloud_data)]
        db --- dbdata[(private-cloud_db_data)]
    end
```

| Layanan | Image pada Compose | Akses dan dependensi | Mount persisten |
| --- | --- | --- | --- |
| `app` / `cloud-nextcloud` | `nextcloud:apache` | `127.0.0.1:8080` ke `80/tcp`. Mengakses MariaDB melalui `db:3306`. Compose menunggu healthcheck `db` saat memulai stack. | `private-cloud_nextcloud_data` → `/var/www/html` |
| `db` / `cloud-database` | `mariadb:11.4` | `3306/tcp` di jaringan Docker tanpa publikasi port host. Healthcheck menguji koneksi dan inisialisasi InnoDB. | `private-cloud_db_data` → `/var/lib/mysql` |

Apache melayani Nextcloud, yang menangani akun, berbagi file, dan kontrol akses. MariaDB menyimpan metadata Nextcloud. Nama proyek Compose `private-cloud` menjadi prefiks jaringan dan kedua volume. Kedua layanan memakai `restart: unless-stopped`. [Jaringan Compose](https://docs.docker.com/compose/how-tos/networking/)

## Topologi Task 02

Konfigurasi Compose menempatkan `app` di `cloud_frontend` dan `cloud_backend`, serta `db` hanya di `cloud_backend` dengan `internal: true`. Nextcloud memakai `cloud_frontend` untuk gateway default dan mengakses MariaDB dengan Docker DNS melalui `db:3306`. Binding `127.0.0.1:8080` dan kedua volume pada tabel baseline digunakan kembali. [Diagram, baseline Task 02, dan rollback](NETWORKING.md) · [Status deployment dan pengujian](TESTING.md)

## Topologi Task 03 yang aktif

```mermaid
flowchart LR
    browser[Browser lokal] -->|127.0.0.1:8080| frontend
    frontend[cloud_frontend] --- app[Nextcloud Apache dan APCu]
    subgraph backend[cloud_backend internal]
        app -->|db:3306| db[MariaDB]
        app -->|redis:6379| redis[Redis cache dan lock]
        cron[Cron setiap lima menit] -->|db:3306| db
        cron -->|redis:6379| redis
    end
    app --- files[(Volume Nextcloud)]
    cron --- files
    db --- metadata[(Volume MariaDB)]
```

Redis dan Cron hanya menjadi anggota `cloud_backend` tanpa port host. Sebelum Task 04, Nextcloud Apache menggunakan published port loopback. Kini binding itu dimiliki Nginx. Kedua volume produksi tetap dipakai. [Cache dan file locking](CACHING.md) · [Background jobs](BACKGROUND_JOBS.md)

## Gateway Task 04

```mermaid
flowchart LR
    browser[Browser lokal] -->|HTTP localhost:8080| nginx
    subgraph frontend[cloud_frontend]
        nginx[Nginx] -->|app:80| app[Nextcloud Apache]
    end
    subgraph backend[cloud_backend internal]
        cron[Cron] --> db[MariaDB]
        cron --> redis[Redis]
    end
    app --> db
    app --> redis
    app --- nextcloud[(Volume Nextcloud)]
    cron --- nextcloud
    db --- database[(Volume MariaDB)]
```

Nginx adalah pemilik tunggal published port `127.0.0.1:8080`. Nginx meneruskan request ke Apache melalui Docker DNS tanpa mount volume pengguna. Nextcloud mempercayai alamat gateway yang ditemukan melalui alias frontend khusus. [Konfigurasi dan cutover](REVERSE_PROXY.md)

## Target Task 05

```mermaid
flowchart LR
    local[Klien Windows lokal] -->|HTTPS 127.0.0.1:8443| nginx
    mobile[Klien LAN pribadi] -->|HTTPS ke IPv4 Windows:8443| firewall[Windows Firewall profil Private]
    firewall -->|Phase B setelah persetujuan| nginx
    subgraph frontend[cloud_frontend]
        nginx[Nginx TLS gateway] -->|HTTP app:80| app[Nextcloud Apache]
    end
    subgraph backend[cloud_backend internal]
        db[MariaDB]
        redis[Redis]
        cron[Cron]
        cron --> db
        cron --> redis
    end
    app --> db
    app --> redis
```

Phase A hanya menerbitkan HTTPS pada loopback serta HTTP loopback untuk redirect. Phase B menambah binding HTTPS ke IPv4 LAN Windows yang disetujui. Nginx tetap satu-satunya gateway dan hanya berada di frontend. [Konfigurasi HTTPS](HTTPS.md) · [Windows Firewall dan akses LAN](LAN_ACCESS.md)

## Backup dan recovery Task 06

```mermaid
flowchart LR
    db[MariaDB] -->|Logical SQL dump| stage[Staging privat WSL]
    vol[Volume Nextcloud] -->|Tar read-only| stage
    infra[Compose, konfigurasi, dan kredensial] --> stage
    stage --> backup[Restic host]
    backup --> repo[(Repository terenkripsi)]
    repo --> recovery[Restore privat]
    recovery --> test[Compose recovery internal]
```

Restic dijalankan dari WSL. Skrip memakai overlay Compose yang tercermin pada runtime, lalu menghentikan penulisan sementara untuk menyegel dump dan arsip. Nginx, Redis, dan MariaDB tetap berjalan. Restore test memakai project, jaringan, dan volume baru tanpa port host. [Backup](BACKUP.md) · [Disaster recovery](DISASTER_RECOVERY.md)

## Hasil pemeriksaan baca saja Task 01

Audit 12 Desember 2026 menggunakan validasi Compose, metadata terpilih dari Docker daemon, dan permintaan lokal ke endpoint status Nextcloud.

| Pemeriksaan | Hasil |
| --- | --- |
| Repositori | Baseline Git bersih sebelum audit. File konfigurasi yang dilacak adalah `docker-compose.yml` dan `.gitignore`. `.env` lokal berizin `600`, diabaikan Git, dan tidak ditemukan pada histori Git yang tersedia. |
| Konfigurasi | `docker compose config --quiet` lulus. Compose mengenali dua layanan, satu jaringan default, dan dua named volume. |
| Container | Keduanya `running` dengan hitung restart `0`. MariaDB `healthy`. Container Nextcloud belum memiliki healthcheck Docker. |
| Jaringan | `private-cloud_default` memakai driver `bridge`, scope `local`, dan `internal=false`. Kedua container merupakan anggota jaringan tersebut. Pemetaan host terverifikasi hanya untuk Nextcloud pada `127.0.0.1:8080`. |
| Penyimpanan | Kedua volume memakai driver `local`, scope `local`, dan terpasang dengan akses baca/tulis ke direktori pada tabel topologi. |
| Aplikasi | `/status.php` merespons dari Ubuntu WSL. Versi terpasang `35.0.4`, `installed=true`, `maintenance=false`, dan `needsDbUpgrade=false`. |
| Resource dan log | Sampel `docker stats` mencatat Nextcloud `323,1 MiB` / CPU `34,78%` dan MariaDB `159,9 MiB` / CPU `0,02%`. Kedua container melihat batas memori lingkungan `6,628 GiB`, tanpa batas CPU atau RAM per container yang terdeteksi. Driver log aktual `local`. Sampel ini diambil sekali dan belum mewakili beban puncak. |

Pengujian login, unggah, unduh, berbagi, dan kontrol akses berasal dari pengujian sebelumnya yang dilaporkan pengguna. Audit ini belum mengulang pengujian tersebut, menguji akses dari Windows atau LAN, memeriksa isi konfigurasi Nextcloud, atau menguji restore.

## Risiko dan rekomendasi dari Task 01

| Prioritas | Temuan dan dampak | Rekomendasi |
| --- | --- | --- |
| Tinggi | Kedua volume berada pada Docker host yang sama. Backup dan restore belum terverifikasi. Kehilangan disk atau data Docker dapat berdampak pada aplikasi serta database sekaligus. | Buat backup konsisten untuk database, data, konfigurasi Nextcloud, dan komponen khusus yang digunakan. Simpan salinan di media terpisah dan uji restore pada lingkungan terisolasi. [Backup Nextcloud](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/backup.html) · [Restore Nextcloud](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/restore.html) |
| Sedang | Password diteruskan ke environment container dan dapat dibaca oleh pihak yang memiliki akses memadai ke Docker API. Izin `.env` dan aturan Git sudah mengurangi paparan dari file lokal dan repositori. | Evaluasi Compose secrets dan dukungan variabel `_FILE` pada kedua image. Rencanakan migrasi dan rotasi terkoordinasi untuk database yang sudah terisi. [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/) · [Image Nextcloud](https://hub.docker.com/_/nextcloud) · [Image MariaDB](https://mariadb.com/docs/server/server-management/automated-mariadb-deployment-and-administration/docker-and-mariadb/mariadb-server-docker-official-image-environment-variables) |
| Sedang | `nextcloud:apache` dan `mariadb:11.4` adalah tag yang dapat menunjuk ke image berbeda ketika ditarik ulang. Deployment sulit direproduksi hanya dari nama tag. | Inventarisasi image yang sedang berjalan dan usulkan pin ke versi atau digest yang sesuai, dengan persetujuan sebelum perubahan image. [Image Nextcloud](https://hub.docker.com/_/nextcloud) · [Image pada Compose](https://docs.docker.com/reference/compose-file/services/#image) |
| Sedang | Kedua layanan berbagi satu bridge dengan `internal=false`. Publikasi loopback membatasi akses host ke aplikasi, sementara port database dapat digunakan oleh anggota bridge yang sama. | Tambahkan jaringan `backend` dengan `internal: true` untuk MariaDB, Nextcloud, dan Redis saat tersedia. Gunakan jaringan `frontend` terpisah untuk proxy dan Nextcloud. Uji jalur aplikasi ke database dan koneksi keluar yang dibutuhkan Nextcloud. [Jaringan Compose](https://docs.docker.com/compose/how-tos/networking/) |
| Sedang | Akses aplikasi melalui HTTP tanpa TLS. Loopback membatasi jangkauan pada deployment saat ini. | Tambahkan reverse proxy lokal dan sertifikat dari CA lokal yang dipercaya klien. Konfigurasikan `trusted_proxies` secara sempit serta uji URL dan redirect HTTPS. [Reverse proxy Nextcloud](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/reverse_proxy_configuration.html) · [Publikasi port Docker](https://docs.docker.com/engine/network/port-publishing/) |
| Sedang | Compose belum menyediakan healthcheck aplikasi atau batas CPU/RAM per layanan. Status `running` hanya menunjukkan proses container berjalan. Beban berat dapat berebut resource WSL. | Ukur beban idle dan transfer file bersamaan, lalu uji batas resource yang sesuai. Tambahkan healthcheck aplikasi serta pemantauan status, kapasitas disk, dan umur backup. [Konfigurasi layanan Compose](https://docs.docker.com/reference/compose-file/services/) |
| Rendah | `container_name` eksplisit berpotensi bentrok saat stack uji dijalankan pada daemon yang sama. | Siapkan konfigurasi restore terpisah dengan nama container, proyek, port, dan volume unik. [Penamaan proyek Compose](https://docs.docker.com/reference/cli/docker/compose/) |

## Struktur modular yang diusulkan

```text
private-cloud/
├── docker-compose.yml        # Stack dasar dan jaringan bersama
├── compose/                  # File Compose tambahan yang dipilih secara eksplisit
│   ├── proxy.yml              # Reverse proxy dan HTTPS
│   ├── redis.yml              # Cache dan transactional file locking
│   └── monitoring.yml         # Komponen monitoring
├── config/
│   ├── proxy/                # Konfigurasi yang aman disimpan di Git
│   └── monitoring/
├── scripts/
│   ├── backup.sh
│   └── restore.sh
└── docs/                     # Arsitektur, setup, dan roadmap
```

Tambahkan file modul saat tahap terkait dimulai. Aktifkan modul melalui urutan `-f` yang terdokumentasi, dimulai dengan `-f docker-compose.yml`. Jalur relatif pada file tambahan mengikuti lokasi file Compose pertama. Simpan backup, kredensial, dan material kunci di lokasi lokal yang dikecualikan dari Git. [Penggabungan file Compose](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/)
