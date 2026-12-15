# Akses LAN pribadi

Untuk kandidat akses LAN lewat `nexora.local`, gunakan [panduan DNS lokal](LOCAL_DNS.md) dan [rollout gateway Windows](NETWORK_AUTOMATION.md). Bagian Task 05B di bawah mencatat deployment IP langsung sebelumnya.

Gunakan [panduan akses saat berpindah Wi-Fi](ROAMING_ACCESS.md) jika laptop server sering berganti jaringan atau HP perlu mengakses layanan dari jaringan berbeda.

## Baseline Windows dan topologi

Saat pengujian Task 05B, adapter `WiFi` memakai IPv4 `192.168.0.160/24`, subnet `192.168.0.0/24`, alamat dari DHCP, dan profil **Private**. Rule `PrivateCloud-HTTPS-LAN` efektif pada scope tersebut. HTTPS tervalidasi dengan CA mkcert melalui `localhost:8443` dan `192.168.0.160:8443` dari Windows dan WSL. Uji dari perangkat lain masih menunggu pengguna. Jika IP berubah, periksa kembali SAN sertifikat, binding Compose, dan rule firewall. [Hasil pengujian Task 05B](TESTING.md#verifikasi-task-05b)

### Nama tetap bagi perangkat pada Wi-Fi yang sama

Gunakan nama LAN seperti `nexora.local` melalui mDNS jika laptop dapat mengumumkan nama itu dan perangkat klien dapat melakukan resolusi pada jaringan tersebut. Pengumuman harus mengikuti alamat DHCP adapter Wi-Fi aktif. Jika jaringan memiliki DNS internal yang dikelola, gunakan nama yang ditetapkan pengelola dan pastikan rekamannya mengikuti IP laptop. Wi-Fi harus mengizinkan koneksi antarperangkat. Uji resolusi nama dari HP dan laptop lain sebelum memakai nama tersebut sebagai URL. [Standar mDNS](https://www.rfc-editor.org/rfc/rfc6762.html)

Alamat yang dituju adalah `https://nexora.local:8443` untuk Nextcloud dan `https://nexora.local:8443/nexora-cloud/` untuk Nexora. Rancangan ini memerlukan dukungan hostname LAN di map Nginx, `trusted_domains` Nextcloud, `NEXORA_ORIGINS`, dan SAN sertifikat. Klien perlu mempercayai CA publik mkcert. Akun dan izin Nextcloud tetap mengendalikan akses ke data.

Binding `127.0.0.1:8443` yang dilaporkan pengguna hanya melayani laptop server. Untuk memberi akses dari HP, siapkan listener TCP `8443` pada antarmuka atau IP Wi-Fi yang disetujui. Batasi rule firewall ke subnet Wi-Fi yang disetujui. Otomatisasi pergantian alamat perlu memperbarui listener dan cakupan rule saat DHCP mengganti IP atau subnet. Jika menggunakan relay TCP Windows ke loopback, Nexora tetap dapat memakai DNS internal Docker sebagai upstream. [Port Docker](https://docs.docker.com/engine/network/port-publishing/) · [Windows Firewall](https://learn.microsoft.com/windows/security/operating-system-security/network-security/windows-firewall/rules)

Pada pemeriksaan pengguna, adapter `WiFi` memakai `110.241.1.46/24`. Overlay LAN yang ada hanya menerima IPv4 privat RFC 1918. Untuk jaringan terkelola yang memberikan alamat di luar rentang tersebut, konfirmasikan kebijakan akses antarperangkat dan keterjangkauan dari internet kepada pengelola jaringan sebelum menyiapkan listener. Jika client isolation aktif, perubahan nama lokal tidak membuka koneksi antarperangkat. Dukungan hostname LAN dan pembaruan listener otomatis belum diterapkan. [Rentang IPv4 privat](https://www.rfc-editor.org/info/rfc1918/)

Docker Desktop menerbitkan port pada alamat Windows. Klien memakai IPv4 WiFi Windows, sementara WSL dan bridge Docker memiliki alamat sendiri. Subnet WSL teramati `172.23.240.0/20` bertumpang tindih dengan bridge backend `172.23.0.0/16`. Isolasi antarkontainer sudah lulus pada Task 02/03. Periksa rute VPN dan Windows jika muncul gangguan, dan pertahankan alamat WSL serta IP bridge di luar URL klien. [Networking Docker Desktop](https://docs.docker.com/desktop/features/networking/)

| Endpoint | Phase A | Phase B setelah persetujuan |
| --- | --- | --- |
| HTTP `8080` | Loopback | Tetap loopback |
| HTTPS `8443` | Loopback | Loopback serta IPv4 WiFi Windows yang diverifikasi |
| Apache, MariaDB, Redis, Cron | Tanpa published port setelah cutover | Tanpa published port |

Utamakan binding spesifik. Jika Docker Desktop gagal mengikat IP WiFi, periksa listener, konflik alamat dan VPN dahulu. Rancangan ini tidak menyediakan wildcard binding, `netsh portproxy`, UPnP, port forwarding router, atau public tunnel. Jika wildcard benar-benar diperlukan, tinjau aturan efektif Windows Firewall dan dapatkan persetujuan sebelum mengubah binding. Keterjangkauan dari internet tidak dinyatakan aman tanpa pemeriksaan router dan jalur jaringan.

## Windows Defender Firewall

Jalankan pemeriksaan berikut di PowerShell. Gunakan sesi Administrator untuk perubahan yang telah disetujui.

```powershell
Get-NetConnectionProfile
Get-NetIPAddress -AddressFamily IPv4 | Select-Object InterfaceAlias,IPAddress,PrefixLength,PrefixOrigin
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 8080,8443 }
Get-NetFirewallProfile | Select-Object Name,Enabled,DefaultInboundAction
Get-NetFirewallPortFilter -PolicyStore ActiveStore | Where-Object { $_.LocalPort -contains '8443' } | Get-NetFirewallRule
Get-NetFirewallApplicationFilter -PolicyStore ActiveStore | Where-Object { $_.Program -like '*com.docker.backend.exe' } | Get-NetFirewallRule
```

Periksa juga rule inbound luas yang mencakup `Any` atau rentang port, serta rule aplikasi Docker Desktop. Rule proyek yang sempit tidak membatalkan rule allow yang lebih luas. Jika jaringan memang milik pengguna dan dipercaya, lakukan perubahan profil Private hanya setelah persetujuan, misalnya `Set-NetConnectionProfile -InterfaceAlias 'WiFi' -NetworkCategory Private`. Jangan mengubah profil jaringan publik yang digunakan bersama.

Verifikasi ulang nilai berdasarkan adapter dan subnet aktual sebelum membuat rule. Contoh berikut memakai nilai yang **teramati saat audit**, yang dapat berubah karena DHCP.

```powershell
$adapter = 'WiFi'
$lanIp = '192.168.0.160'
$lanSubnet = '192.168.0.0/24'
$ruleName = 'PrivateCloud-HTTPS-LAN'
if ((Get-NetConnectionProfile -InterfaceAlias $adapter).NetworkCategory -ne 'Private') { throw 'Private profile required' }
if (-not (Get-NetIPAddress -InterfaceAlias $adapter -AddressFamily IPv4 | Where-Object { $_.IPAddress -eq $lanIp -and $_.PrefixLength -eq 24 })) { throw 'The audited adapter address has changed' }
if (Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue) { throw 'Review the existing project rule first' }
New-NetFirewallRule -Name $ruleName -DisplayName $ruleName -Direction Inbound -Action Allow `
  -Enabled True -Profile Private -Protocol TCP -LocalPort 8443 -LocalAddress $lanIp `
  -RemoteAddress $lanSubnet -InterfaceAlias $adapter
Get-NetFirewallRule -Name $ruleName | Select-Object Name,Enabled,Profile,Direction,Action
Get-NetFirewallRule -Name $ruleName | Get-NetFirewallPortFilter
Get-NetFirewallRule -Name $ruleName | Get-NetFirewallAddressFilter
Get-NetFirewallRule -Name $ruleName | Get-NetFirewallInterfaceFilter
```

Pada Task 05B, sesi PowerShell dari WSL tidak memiliki hak Administrator Windows. Jalankan blok pembuatan rule secara manual di **PowerShell → Run as administrator**. Pertahankan tindakan inbound default profil Private pada `Block`. Verifikasi rule aktif, profil `Private`, arah `Inbound`, serta scope alamat di atas sebelum menerapkan binding LAN.

Bila pembatasan program juga dibutuhkan, cocokkan PID listener menggunakan `Get-Process` dan evaluasi path `com.docker.backend.exe` sebelum menambah syarat `-Program` pada rule khusus proyek. Jangan membuat izin umum untuk proses Docker Desktop.

```powershell
Disable-NetFirewallRule -Name 'PrivateCloud-HTTPS-LAN'
Remove-NetFirewallRule -Name 'PrivateCloud-HTTPS-LAN'
```

Jalankan `Remove-NetFirewallRule` hanya jika penghapusan rule proyek sudah disetujui. Jangan membuka HTTP `8080` ke LAN, port MariaDB `3306`, port Redis `6379`, atau Docker API. [New-NetFirewallRule](https://learn.microsoft.com/powershell/module/netsecurity/new-netfirewallrule)

## Binding dan pengujian Phase B

Selama Task 04, uji browser aplikasi dilakukan dari Windows pada `http://localhost:8080`. Dari ponsel, `localhost` merujuk ke ponsel sendiri dan HTTP ke IPv4 LAN Windows pada port `8080` seharusnya tidak terjangkau. Jika melakukan uji batas ini, jangan masukkan kredensial. Uji aplikasi dari ponsel menggunakan HTTPS setelah Phase B.

Jika Android sudah mempercayai CA tetapi koneksi tetap gagal, periksa listener Windows terlebih dahulu. Selama Nginx hanya menerbitkan `127.0.0.1:8443`, ponsel belum dapat memulai handshake TLS ke `192.168.0.160:8443`. Pemasangan CA tidak mengubah binding Docker atau Windows Firewall.

1. Setelah Phase A lulus, cocokkan SAN dengan IPv4 aktual dan verifikasi rule firewall efektif. Tetapkan `PRIVATE_CLOUD_LAN_IP` dengan alamat Windows yang disetujui. Deployment aktif menyimpan `PRIVATE_CLOUD_LAN_IP=192.168.0.160` pada `.env` lokal yang diabaikan Git.
2. Tambahkan `-f compose/lan.yml` setelah `-f compose/https.yml` pada perintah [Phase A](HTTPS.md#penerapan-phase-a). Validasi Compose dan `nginx -t`, lalu lakukan recreation `app`, `cron`, dan `nginx` setelah persetujuan. Compose mempertahankan binding loopback dan menambah binding hanya untuk HTTPS di IPv4 LAN.
3. Dari host Windows dan perangkat lain pada WiFi yang sama, akses `https://<IPv4-Windows>:8443`. Uji endpoint status, browser, login dan file lama setelah trust. Dari klien yang diizinkan, gunakan `Test-NetConnection` untuk membuktikan `8443` terbuka dan `8080`, `3306`, `6379` tertutup pada IP LAN proyek. Verifikasi penolakan dari sumber di luar subnet yang diizinkan hanya jika perangkat uji tersebut tersedia dan diotorisasi.
4. Jika gagal, periksa IP DHCP, konflik `8443`, profil Windows, rule efektif, AP/client isolation, VPN, dan SAN. Untuk rollback, lepas overlay LAN serta nonaktifkan rule khusus proyek. Verifikasi HTTPS loopback tetap berjalan. Lanjutkan rollback HTTP di [panduan HTTPS](HTTPS.md#renewal-perubahan-alamat-dan-rollback) bila diperlukan.

Rollback terkontrol memakai overlay Phase A dan image lokal yang sama. Jalankan setelah persetujuan recreation, lalu nonaktifkan rule LAN menggunakan blok PowerShell di atas.

```bash
phase_a=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml -f compose/https.yml)
"${phase_a[@]}" config --quiet
"${phase_a[@]}" up -d --no-deps --no-build --pull never --wait app
"${phase_a[@]}" up -d --no-deps --no-build --pull never --wait cron nginx
curl --noproxy '*' --cacert "$(mkcert -CAROOT)/rootCA.pem" --fail --silent --show-error https://localhost:8443/status.php
```

## Trust pada perangkat klien

Distribusikan hanya `rootCA.pem` dari `mkcert -CAROOT` melalui transfer terautentikasi. Cocokkan SHA-256 fingerprint dari `openssl x509 -in rootCA.pem -noout -fingerprint -sha256` dengan fingerprint yang disampaikan melalui jalur terpisah yang tepercaya. Fingerprint file PEM dengan `Get-FileHash` dapat dipakai sebagai pemeriksaan transfer tersendiri. Bandingkan hasil dengan hash **file PEM** dari sumber, karena nilainya dapat berbeda dari fingerprint sertifikat.

- **Windows server dan laptop Windows.** Setelah persetujuan, impor root publik untuk pengguna yang memerlukan akses melalui `Import-Certificate -FilePath .\rootCA.pem -CertStoreLocation Cert:\CurrentUser\Root`. Verifikasi fingerprint melalui `certmgr.msc` sebelum menyelesaikan impor. Untuk menghapus, gunakan `certmgr.msc` pada Trusted Root Certification Authorities pengguna dan cocokkan sertifikat berdasarkan fingerprint. Jangan hapus root yang masih dipakai proyek lain.
- **Android.** Gunakan root publik DER `secrets/tls/private-cloud-rootCA.cer`. File lokal ini diabaikan Git. Salin melalui USB atau transfer lokal yang terautentikasi. SHA-256 file DER yang diverifikasi adalah `4E36916CB58CB950BC90FFC934DB9AC4065A55C122685BB5FC78A23ADDB0BE3F`. Buka **Settings → Security & privacy → More security settings → Encryption & credentials → Install a certificate → CA certificate** dan pilih file tersebut. Nama menu dapat berbeda menurut vendor. Hapus root lewat daftar user credentials jika tidak diperlukan lagi. [Pemasangan CA Android](https://support.google.com/device-usage-study-help/answer/15713321?co=GENIE.Platform%3DAndroid) · [Android Network Security Configuration](https://developer.android.com/privacy-and-security/security-config)
- **iOS/iPadOS.** Pasang profil yang memuat root publik. Setelah fingerprint diverifikasi, aktifkan full trust untuk root tersebut di **Settings → General → About → Certificate Trust Settings**. Untuk mencabut, nonaktifkan trust dan hapus profil yang cocok dari pengelolaan perangkat. Uji Safari dan klien Nextcloud secara terpisah. [Apple Certificate Trust Settings](https://support.apple.com/en-ie/102390)

Klien yang menolak CA tetap harus ditinjau kompatibilitasnya. Pertahankan validasi sertifikat dan hindari login jika hostname, chain, atau masa berlaku gagal.

### Uji browser dan Nextcloud Android

1. Setelah LAN aktif, sambungkan Android ke Wi-Fi Private yang sama dan buka `https://192.168.0.160:8443/status.php`. Hasil yang diharapkan adalah JSON dengan `installed: true` tanpa peringatan sertifikat.
2. Buka `https://192.168.0.160:8443`, masuk, buka satu file lama, lalu unggah dan unduh satu file uji. Ulangi uji browser ini di laptop lain setelah memasang CA publik pada trust store laptop.
3. Di aplikasi Nextcloud Android resmi, tambahkan akun dengan URL penuh `https://192.168.0.160:8443`. Selesaikan login dan pemberian akses pada layar browser yang dibuka aplikasi, lalu verifikasi daftar file, unggah, dan unduh. Jika browser berhasil tetapi aplikasi menolak CA, berhenti sebelum login dan catat versi Android, versi aplikasi, dan pesan error. Dukungan CA yang dipasang pengguna bergantung pada aplikasi dan perangkat. [Nextcloud Android resmi](https://github.com/nextcloud/android)
