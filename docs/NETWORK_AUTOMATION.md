# Otomasi dan rollout kandidat

## Sebelum deployment

Gunakan audit host dan verifikasi listener, project, mount, image dan rule efektif. Backup Restic terkini dan restore data pada project terpisah wajib lulus. Arsip gateway yang sudah ada berguna untuk rollback konfigurasi. Koordinasikan jeda backup dengan pengguna aktif, lalu gunakan `scripts/backup/verify-recovery.sh`. Tambahkan `--bootstrap` bila sudah dipastikan belum ada repository lama. Skrip memeriksa baseline Docker, membuat recovery point dan menjalankan `check --read-data` serta clone terhadap ID snapshot yang baru dibuat. Penyimpanan default berada di WSL. Salinan di media fisik lain diperlukan untuk pemulihan dari kegagalan disk host. [Backup](BACKUP.md) · [Disaster recovery](DISASTER_RECOVERY.md)

Cadangkan konfigurasi Compose, Nginx, `.env`, pasangan TLS lama dan rule proyek Windows ke lokasi privat. Rekam binding, image ID, mount dan output OCC `trusted_domains`, `trusted_proxies`, `overwrite.cli.url`. Simpan inventaris di host. Ekspor rule firewall proyek sebelum perubahan dan catat rule lama yang mungkin bertabrakan. Tinjau izin inbound untuk Python/Docker yang lebih luas, termasuk rentang dan port `Any`. [Perintah audit](ZERO_CONFIG_ACCESS.md#pemeriksaan-baca-saja-di-laptop-server)

## TLS dan Compose

Uji kandidat pada clone terisolasi dengan nama project dan volume berbeda, IP bind loopback dan port HTTPS berbeda. Restore data otomatis memakai jaringan internal tanpa port host. Uji rute menggunakan clone jaringan dengan port khusus seperti `18443` setelah rencana disetujui. Uji default HTTPS dan fallback dengan authority eksternal yang sama dengan produksi melalui `curl --connect-to`, dan uji root, fasad Nexora, redirects, Login Flow, WebDAV serta OCS. Gunakan image lokal dengan ID yang sama.

Setelah persetujuan runtime, `bash scripts/generate-cert.sh --local-dns` menerbitkan kandidat TLS ke `secrets/tls/local-dns/` memakai CA mkcert yang ada. Gunakan `bash scripts/check-cert.sh --local-dns` untuk memeriksa chain, nama, kecocokan key dan expiry. Jika Windows harus memakai port cadangan, tetapkan `NEXORA_LAN_PORT=8443` di `.env` dengan editor lokal sebelum cutover dan pakai port yang sama untuk tugas Windows. Cert mendukung kedua port. [HTTPS](HTTPS.md)

Overlay meneruskan `NEXORA_LAN_PORT` ke Nginx, Apache dan Cron. Nginx menerima `nexora.local` pada authority kanonis untuk port yang dipilih. Nextcloud memakai authority tersebut untuk `trusted_domains` dan `overwrite.cli.url`. Pada clone, periksa redirect dan respons untuk port yang dipilih serta HTTP `400` untuk authority pada port lain. Uji juga jalur `https://localhost:8443/nexora-cloud/` dan upstream internal Nexora.

Gunakan `https://nexora.local/` dan `https://nexora.local/nexora-cloud/` dari LAN. Relay Windows membuka TCP `443` pada IPv4 adapter yang disetujui dan meneruskannya ke `127.0.0.1:8443`. Rule inbound TCP proyek hanya mencakup port HTTPS. Manager memverifikasi status Nextcloud dan Nexora lewat HTTPS sebelum mengumumkan mDNS. Jika listener atau probe gagal, manager kembali ke jalur localhost. Redirect HTTP `307` tetap tersedia lewat `http://localhost:8080/` pada loopback Docker.

Jalankan probe klien dengan curl Linux serta CA publik mkcert. Ganti `443` dengan `8443` pada URL dan `--connect-to` jika memakai port cadangan. Pakai Edge pada Windows yang sudah mempercayai CA tersebut. Catat hasil Schannel secara terpisah jika pemeriksaan pencabutan gagal lagi.

```bash
curl --noproxy '*' --fail --silent --show-error \
  --cacert "$(mkcert -CAROOT)/rootCA.pem" \
  --connect-to nexora.local:443:127.0.0.1:18443 \
  https://nexora.local/status.php
```

### Perintah cutover WSL

Jalankan setelah gateway Windows siap, adapter dan profil telah ditinjau, serta TCP `443` dan cakupan mDNS `5353/UDP` telah dikonfirmasi. Simpan konfigurasi baseline secara privat sesuai prosedur di atas. Gunakan port kanonis `443` di Compose dan Scheduled Task. Jika `NEXORA_LAN_PORT` ditetapkan di `.env`, nilainya harus `443`. Gunakan `.env` berizin `600`.

```bash
cd /home/office/private-cloud
c1=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml
  -f compose/nginx.yml -f compose/https.yml -f compose/frontend.yml
  -f compose/frontend-c1.yml)
candidate=("${c1[@]}" -f compose/local-dns.yml)
options=(up -d --no-deps --no-build --pull never)
services=(app cron nginx nexora)

"${candidate[@]}" config --quiet
"${candidate[@]}" --dry-run "${options[@]}" "${services[@]}"
```

Dry-run yang ditinjau untuk kandidat mencantumkan `app`, `cron`, `nginx`, dan `nexora`. Cocokkan kembali rencana, ID image lokal, jaringan, dan volume saat akan menerapkan. Sesudah persetujuan cutover, gunakan array dari blok di atas.

```bash
"${candidate[@]}" "${options[@]}" --wait --wait-timeout 120 "${services[@]}"
"${candidate[@]}" exec -T nginx nginx -t
"${candidate[@]}" ps
ca="$(mkcert -CAROOT)/rootCA.pem"
curl --noproxy '*' --fail --silent --show-error --cacert "$ca" https://localhost:8443/status.php
curl --noproxy '*' --fail --silent --show-error --cacert "$ca" \
  https://localhost:8443/nexora-cloud/api/v1/server/status
```

Verifikasi kedua listener Docker di loopback, status Cron, nilai OCC, dan mount. Pada Windows, konfirmasi rule proyek efektif hanya mengizinkan TCP `443` serta UDP `5353` pada lingkup yang disetujui, dan periksa bahwa IP adapter tidak memiliki listener TCP `80` milik Nexora. Dari HP pada Wi-Fi yang disetujui, buka langsung `https://nexora.local/` dan `https://nexora.local/nexora-cloud/`. [Perintah audit](ZERO_CONFIG_ACCESS.md#pemeriksaan-baca-saja-di-laptop-server)

## Windows dan penggunaan sehari-hari

Setelah persetujuan dependency, gunakan Python Windows yang dipasang secara sistem atau venv yang hanya dapat ditulis administrator di Program Files. Pasang wheel `zeroconf` dan dependensi yang disetujui dari media lokal melalui `python.exe -m pip install --no-index --find-links <WHEEL_DIR> -r requirements.txt`. Task Windows memuat interpreter ini dengan `-I`. Fungsi firewall memakai hak Administrator dan task menggunakan LocalSystem agar berjalan sebelum login. Simpan kode dan state pada direktori yang dilindungi ACL. Helper PowerShell memakai `RemoteSigned` dalam prosesnya dan tetap mengikuti Group Policy. Tinjau deployment task dan firewall terlebih dulu. [Scheduled Tasks](https://learn.microsoft.com/powershell/module/scheduledtasks/register-scheduledtask)

Deployment ini menyiapkan `C:\Program Files\NexoraPython315\python.exe` dari distribusi embeddable resmi Python `3.15.3` dengan wheel terverifikasi `zeroconf==0.154.1` dan `ifaddr==0.2.0`. Dependensi berada di direktori yang diwarisi dari ACL Program Files. Pemeriksaan startup memakai `-I` pada interpreter yang sama dengan Scheduled Task.

Dari PowerShell Administrator pada direktori skrip, setelah persetujuan mendaftarkan task, gunakan CA **publik** mkcert berformat PEM. Registry/task milik aplikasi lain tetap ditangani oleh konfigurasi asalnya.

```powershell
.\install-service.ps1 -Python $pythonExe -PublicCA $publicCaPem -Port 443 -ApproveMulticastSocket
$manager = Join-Path $env:ProgramFiles 'NexoraCloud-LocalDNS\network-manager.py'
& $pythonExe -I $manager detect
& $pythonExe -I $manager approve NETWORK_GUID ADAPTER_GUID --kind home --subnet
& $pythonExe -I $manager status
```

Pakai `-ApproveMulticastSocket` setelah evaluasi socket UDP `5353` dan firewall pada link uji. Untuk jaringan bersama, pakai `--kind shared --peer IP_KLIEN` sebagai ganti `--subnet`. Gunakan `--kind hotspot` untuk hotspot yang disetujui. Profil Public memerlukan `--allow-public` secara eksplisit. Periksa hasil `detect` dan profil sebelum approve. `& $pythonExe -I $manager revoke NETWORK_GUID ADAPTER_GUID` membatalkan persetujuan tertentu. Manager menunggu Docker melalui probe HTTPS loopback. Docker Desktop harus dimulai saat login. Akses localhost berjalan sendiri ketika manager LAN berhenti. Status dan log berotasi di Program Files. Status yang belum diperbarui selama 45 detik dianggap kedaluwarsa.

## Rollback

Jalankan `uninstall-service.ps1` dari PowerShell Administrator setelah persetujuan penghapusan task dan dua rule proyek. Task berhenti, sehingga relay TCP hilang. Cache mDNS yang tersisa kedaluwarsa mengikuti TTL. File persetujuan dan log tetap bisa dipakai untuk audit. Untuk menutup LAN tanpa cutover Docker, cukup lakukan langkah Windows tersebut.

Untuk rollback konfigurasi aplikasi, pulihkan `.env` yang dicatat bila port kanonis disetel, keluarkan `compose/local-dns.yml`, dan gunakan pasangan TLS lama yang tersedia pada `secrets/tls/`. Tinjau dry run dengan overlay C1 lama serta ID image yang sama sebelum menerapkan hanya layanan terdampak. Mount lama mengembalikan konfigurasi HTTPS dan trusted domains lama. Ulangi status localhost, volume dan jaringan. Restore database hanya relevan bila diagnosis terpisah menemukan masalah pada data. [Pemulihan loopback sebelumnya](ROAMING_ACCESS.md#pemulihan-loopback-14-desember-2026)

Gunakan array `c1`, `options`, dan `services` dari bagian cutover. Kembalikan nilai `NEXORA_LAN_PORT` ke keadaan baseline bila sempat diubah. Jika task Windows telah dipasang, hentikan relay dengan prosedur Windows di atas sebelum rollback WSL.

```bash
"${c1[@]}" config --quiet
"${c1[@]}" --dry-run "${options[@]}" "${services[@]}"
```

Periksa hasil terhadap stack yang sedang aktif. Setelah rencana rollback ditinjau dan disetujui, terapkan overlay C1 dan periksa HTTPS loopback dengan CA yang sama.

```bash
"${c1[@]}" "${options[@]}" --wait --wait-timeout 120 "${services[@]}"
"${c1[@]}" exec -T nginx nginx -t
"${c1[@]}" ps
ca="$(mkcert -CAROOT)/rootCA.pem"
curl --noproxy '*' --fail --silent --show-error --cacert "$ca" https://localhost:8443/status.php
curl --noproxy '*' --fail --silent --show-error --cacert "$ca" \
  https://localhost:8443/nexora-cloud/api/v1/server/status
```
