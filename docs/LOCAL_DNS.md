# DNS lokal Nexora

Kandidat Task 05C+ memakai `nexora.local` sebagai hostname tunggal berdasarkan persyaratan mDNS, SAN dan kriteria penerimaan. URL target pada port utama adalah `https://nexora.local/` untuk Nextcloud dan `https://nexora.local/nexora-cloud/` untuk Nexora. Bila port 443 bentrok dan operator menetapkan 8443 sebagai port LAN, gunakan `https://nexora.local:8443/` dan `https://nexora.local:8443/nexora-cloud/`. Spesifikasi pembuka juga mencantumkan `nexora-cloud.local`. Alias itu memerlukan persetujuan, SAN, pengumuman dan kebijakan origin tersendiri. [Status implementasi](ZERO_CONFIG_ACCESS.md)

Nama `.local` ditemukan melalui multicast IPv4 pada link yang sama. Access point dengan isolasi klien atau filter multicast dapat menghalangi discovery atau koneksi. Jaringan tanpa internet dapat digunakan bila link lokal, multicast dan kebijakan host tetap mengizinkan komunikasi. [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html)

Setelah rollout terverifikasi, pasang CA publik mkcert satu kali pada setiap perangkat baru. Gunakan URL akar di Nextcloud Desktop dan Nextcloud Android resmi. Gunakan URL `/nexora-cloud/` di Edge, browser desktop, Android atau tablet. Uji resolusi dan kepercayaan CA di setiap aplikasi Android. Periksa unggahan tertunda serta berkas offline sebelum mengganti akun Android lama. Instalasi PWA masih menunggu implementasi dan uji manifest. [Resolver Android](https://source.android.com/docs/core/ota/modular-system/dns-resolver) · [Trust CA Android](https://developer.android.com/privacy-and-security/security-config) · [Panduan CA](LAN_ACCESS.md#trust-pada-perangkat-klien)

Untuk memisahkan diagnosis DNS dari TLS, ganti `IP-LAN-AKTUAL` dengan IPv4 Windows yang tercantum pada status manager. Pakai CA PEM publik dan port aktual. URL tetap memuat hostname yang diverifikasi.

```bash
curl --noproxy '*' --cacert /path/to/rootCA.pem \
  --resolve nexora.local:443:IP-LAN-AKTUAL https://nexora.local/status.php
```

Pada laptop server, buka `https://localhost:8443/nexora-cloud/` saat LAN atau discovery tidak tersedia.
