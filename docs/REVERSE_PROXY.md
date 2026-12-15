# Nginx sebagai gateway Nextcloud

Reverse proxy menerima request klien dan meneruskannya ke layanan internal. Pada Task 04, Nginx menjadi satu-satunya pintu masuk HTTP pada `http://localhost:8080`. Apache tetap menjalankan Nextcloud dan menangani autentikasi, WebDAV, file sharing, serta respons aplikasi.

## Topologi sebelum dan sesudah

Sebelum cutover, host meneruskan `127.0.0.1:8080` langsung ke Apache Nextcloud. Overlay Task 04 kini menempatkan published port di Nginx. `app` terhubung ke frontend dan backend; `db`, Redis, dan Cron tetap berada di backend. [Hasil pengujian](TESTING.md#hasil-deployment-task-04)

```mermaid
flowchart LR
    client[Browser atau klien WebDAV] -->|HTTP localhost:8080| nginx[Nginx]
    subgraph frontend[cloud_frontend]
        nginx -->|app:80 via Docker DNS| app[Nextcloud Apache]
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
    app --- files[(Volume Nextcloud)]
    cron --- files
```

Nginx hanya anggota `cloud_frontend` dan tidak memasang volume pengguna atau Docker socket. `app` tetap berada di kedua jaringan. MariaDB, Redis dan Cron mengikuti keanggotaan dari baseline yang terverifikasi sebelum cutover. Published port pada target hanya `127.0.0.1:8080:80` milik Nginx.

## Konfigurasi dan alur request

Overlay [nginx.yml](../compose/nginx.yml) menggunakan image resmi `nginx:1.30.9-alpine` dari seri stable dengan tag patch tetap. Digest image yang ditarik adalah `sha256:f4d899d80aace5e118306956588eb256be0a1bcac97058d98e4788cd1c9082d5`. Kedua konfigurasi Nginx dipasang read-only. Limit awal adalah `128m` RAM dan `0,50` CPU, dengan `restart: unless-stopped`. Pemeriksaan `wget` ke `127.0.0.1:8081/healthz` menilai proses Nginx. Uji `/status.php` menilai upstream secara terpisah. [Image resmi Nginx](https://hub.docker.com/_/nginx/)

1. Gateway menerima `Host: localhost:8080` dan mengembalikan `400` untuk nilai lain. Gunakan nama `localhost` pada URL klien. `127.0.0.1` adalah alamat binding host, sedangkan hostname kanonis Nextcloud tetap `localhost`.
2. Nginx menangani redirect CalDAV dan CardDAV ke `/remote.php/dav/` dan mempertahankan port `8080`. WebFinger dan NodeInfo diarahkan melalui `index.php`. Request aplikasi dan metode WebDAV diteruskan melalui HTTP/1.1 tanpa perubahan URI.
3. `Host` dan `X-Forwarded-Host` memakai host kanonis. `X-Real-IP` dan `X-Forwarded-For` dibuat ulang dari IP koneksi `$remote_addr`. Scheme berasal dari `$scheme`, port dari nilai gateway `8080`, dan header `Forwarded` serta varian forwarded yang tidak dipakai dibuang. Header keamanan dari Nextcloud tetap diteruskan.
4. Resolver Docker `127.0.0.11` memantau `app:80` melalui grup upstream dengan opsi `resolve` dan periode validasi `10s`. Ketika IP aplikasi berubah karena recreation, Nginx dapat memperbarui alamat upstream. Uji recreation hanya dalam lingkungan terisolasi atau saat downtime disetujui. [Nginx upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)

## Trusted proxy Nextcloud

Fragment [gateway.config.php](../config/nextcloud/gateway.config.php) mempercayai tepat satu alamat IPv4 hasil resolver untuk alias Docker `nextcloud-gateway.private-cloud.invalid`. Alias hanya ditetapkan untuk service `nginx` pada frontend. Bila alias tidak resolve atau memiliki lebih dari satu alamat IPv4, `trusted_proxies` menjadi kosong. Pastikan hanya gateway memegang alias tersebut dan hasil lookup cocok dengan IP frontend container Nginx. Mekanisme ini tidak menambah IP statis atau mempercayai CIDR frontend.

`APACHE_DISABLE_REWRITE_IP=1` membuat Nextcloud menerima identitas hop gateway tanpa penulisan ulang IP oleh Apache. `forwarded_for_headers` dibatasi ke `HTTP_X_FORWARDED_FOR`. Baseline `trusted_domains=[localhost:8080]` dan `overwrite.cli.url=http://localhost:8080` sudah sesuai. Overlay tidak menetapkan `overwritehost` atau `overwriteprotocol`. Fragment hanya dipasang pada Apache. Cron memakai URL CLI dari konfigurasi bersama dan tidak menerima HTTP. [Reverse proxy Nextcloud 35](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/reverse_proxy_configuration.html) · [Entrypoint Nextcloud Docker](https://github.com/nextcloud/docker/blob/master/35/apache/entrypoint.sh)

## Upload dan download

| Lapisan | Batas awal |
| --- | --- |
| Nginx | `client_max_body_size 2G`, connect `10s`, read dan send `300s` |
| Apache | `LimitRequestBody 1073741824`, yaitu `1 GiB` saat audit |
| PHP CLI pada image aktif | `upload_max_filesize=512M`, `post_max_size=512M`, `memory_limit=512M`. Verifikasi nilai web SAPI saat uji upload. |
| Akun dan disk | Kuota bergantung pada akun. Audit memeriksa ruang tersedia pada mount aplikasi, bukan kuota pengguna atau kapasitas fisik SSD Windows. |

Buffering request dan response dinonaktifkan agar transfer normal mengalir melalui gateway dan tidak sengaja menampung seluruh file pada disk Nginx. Upstream menangani range request dan chunked uploads, dan gateway tidak mengaktifkan proxy cache. Batas Nginx berlaku per request. Apache masih bisa menolak body di atas `1 GiB`, dan formulir multipart memiliki overhead yang ikut dihitung dalam batas PHP. Total file chunked bergantung pada kuota, disk, batas per chunk, dan kemampuan klien. [Proxy module Nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) · [Upload besar Nextcloud 35](https://docs.nextcloud.com/server/stable/admin_manual/configuration_files/big_file_upload_configuration.html)

## Cutover dan pengujian

1. Selesaikan dan verifikasi Task 02 serta Task 03. Simpan Compose aktif Task 03 dan salinan privat konfigurasi Nextcloud. Cocokkan image ID dan mount. Catat siapa yang memegang `8080` dan dapatkan persetujuan untuk downtime serta unduhan image baru.
2. Gabungkan overlay dan validasi. Tambahkan setiap file Compose Task 03 yang aktif sebelum `-f compose/nginx.yml`. Perintah `run` berikut memakai konfigurasi service tanpa published port.

   ```bash
   docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml config --quiet
   docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml run --rm --no-deps --pull never nginx nginx -t
   ```

3. Jalankan proxy uji tanpa published port pada frontend. Dari jaringan proyek, periksa resolusi `app`, respons `/status.php` melalui proxy dan penolakan Host yang tidak sah. Hapus instance uji sebelum mengaktifkan alias gateway utama.
4. Gunakan Compose dengan overlay untuk membuat ulang `app` terlebih dahulu, tanpa dependency dan dengan `--pull never --no-build`. Tahap ini memasang fragment proxy dan melepaskan port host. Setelah verifikasi port bebas dan aplikasi siap dari frontend, jalankan service `nginx` dengan opsi yang sama. Jangan jalankan kedua mapping port sekaligus.
5. Uji dari host dengan `curl --noproxy '*' --resolve localhost:8080:127.0.0.1 http://localhost:8080/status.php`. Ikuti redirect login lokal dengan batas jumlah hop, cek WebDAV tanpa kredensial (`401` pada endpoint yang meminta autentikasi), serta cek redirect CalDAV dan CardDAV. Uji Host tidak valid dan forwarded IP sintetis. Untuk verifikasi header, gunakan upstream terisolasi atau bukti dari log aplikasi yang disaring. Jangan gunakan kegagalan login berulang sebagai pengujian IP produksi.
6. Periksa membership dan port semua service. Uji Nginx tidak bisa mengakses MariaDB dan Redis melalui nama maupun IP backend proyek. Verifikasi image dan mount, mode Cron serta timestamp yang bergerak, dan cache Redis efektif. Ulangi sampel CPU, RAM, dan lima permintaan `/status.php`.
7. Dari browser Windows, uji login admin dan pengguna biasa, file lama, preview, rename, upload kecil dan besar, download dengan range request, dan internal sharing. Gunakan akun serta file uji untuk WebDAV dan sinkronisasi. Catat ukuran file, metode transfer, dan hasil tanpa memasukkan kredensial atau data pribadi.

## Log dan troubleshooting

`docker compose logs --tail 100 nginx` menampilkan access log ringkas dan error log. Access log hanya menyimpan waktu, metode, status, ukuran respons, serta waktu upstream. Tidak ada path, query, IP, Authorization, atau cookie di format tersebut. Error log bawaan bisa menyertakan URI saat terjadi error, jadi baca secara lokal dan sensor sebelum membagikan. Driver Docker `local` membatasi log Nginx menjadi tiga file dengan batas `10m` per file. Periksa log `app` dan log Nextcloud secara lokal bila perlu, dan ukur pemakaian direktori sementara Nginx setelah uji upload. [Docker local logging driver](https://docs.docker.com/engine/logging/drivers/local/)

| Gejala | Pemeriksaan |
| --- | --- |
| Port `8080` bentrok | Cek `docker compose ps` dan listener `ss -ltn`. Pastikan `app` telah melepaskan port sebelum mulai `nginx`. |
| `400` atau untrusted domain | Pakai `http://localhost:8080`. Periksa Host kanonis, `trusted_domains`, dan nilai `trusted_proxies` yang efektif. |
| `413` atau upload gagal | Bandingkan body per request dengan limit Nginx, Apache, PHP dan kuota. Periksa ruang sementara dan batas waktu. |
| `502` | Periksa health aplikasi, resolusi `app` dari frontend, serta IP upstream setelah recreation. |
| `504` | Periksa waktu baca upstream, log Apache/Nextcloud, dan resource di kedua container. |
| Redirect berulang | Periksa header forwarded, mode HTTP, pengaturan overwrite, dan IP gateway yang dipercaya. |
| WebDAV gagal | Periksa autentikasi, respons `/remote.php/dav/`, dan redirect `/.well-known/caldav` serta `/.well-known/carddav`. |

## Rollback dan persiapan Task 05

Setelah persetujuan, hentikan `nginx` agar `8080` bebas. Kembalikan file Compose atau daftar override Task 03 dan konfigurasi proxy yang dicadangkan. Jalankan kembali `app` dengan `--no-deps --pull never --no-build` untuk memulihkan binding `127.0.0.1:8080` serta melepas fragment gateway. Verifikasi status, mount dan image, login dan file lama, lalu periksa MariaDB, Redis, dan progres Cron. Gunakan snapshot Task 03 sebagai sumber rollback, bukan `HEAD` Task 01.

Untuk Task 05, [overlay HTTPS](HTTPS.md) mempertahankan Nginx sebagai satu-satunya endpoint, validasi Host, identitas trusted proxy, dan WebDAV. Arsitektur Task 04 memakai HTTP. Simpan baseline dan buktikan gateway HTTP berfungsi sebelum menambah TLS.
