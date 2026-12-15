# Akses saat alamat Windows berubah

Task 05C+ mempertahankan Docker pada loopback. Pada LAN yang sudah disetujui, kandidat Windows menggunakan IP DHCP terbaru pada adapter yang sama dan mDNS menerbitkan record A baru. Browser atau klien Nextcloud menggunakan nama tetap pada jaringan yang mendukung mDNS. Perubahan subnet atau jaringan yang masih belum disetujui dapat membuat layanan kembali ke localhost-only. [DNS lokal](LOCAL_DNS.md) · [Kebijakan jaringan](DYNAMIC_NETWORK.md)

Setelah pindah Wi-Fi, periksa status manager, hostname, IPv4, profil serta nilai `gateway` dan `mdns`. Uji ulang dari perangkat lain bila transfer terputus. Untuk diagnosis IP yang memvalidasi TLS gunakan hostname pada URL dan `--resolve` dengan IP terbaru. [Diagnosis](LOCAL_DNS.md)
