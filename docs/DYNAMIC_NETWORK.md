# Kebijakan jaringan dinamis

Manager memakai adapter fisik Windows yang aktif, satu IPv4 berstatus preferred, prefix, subnet, gateway bila tersedia, profil Windows, GUID adapter, dan GUID jaringan Windows Network List Manager. Persetujuan melekat pada GUID jaringan, GUID adapter dan profil. Identitas Windows ini membantu mengenali jaringan kembali saat DHCP mengganti IP. Identitas jaringan bukan jaminan kriptografis terhadap jaringan tiruan. [Windows Network List Manager](https://learn.microsoft.com/windows/win32/nla/about-the-network-list-manager-api)

| Kebijakan | Persetujuan dan scope |
| --- | --- |
| LAN rumah | Setujui jaringan dan adapter. Pilih daftar peer atau subnet LAN yang sedang terdeteksi. |
| Hotspot disetujui | Setujui jaringan dan adapter, lalu tentukan peer atau pilih seluruh subnet secara eksplisit. |
| Jaringan bersama | Gunakan daftar peer IPv4 jika alamat perangkat dapat dikelola. Memilih subnet mengizinkan perangkat lain pada subnet ikut mencapai halaman login. |
| Profil Public | Memerlukan `--allow-public` pada jaringan tertentu. Windows tetap mempertahankan kategori aslinya. |
| Jaringan baru, ambigu, lebih dari satu kandidat disetujui atau putus | Localhost-only. |

`--peer` membatasi HTTPS pada daftar alamat persis di subnet saat ini. `--subnet` memperluas scope ke CIDR adapter yang berubah bersama DHCP. TCP juga memeriksa scope di proses relay. mDNS hanya berjalan di adapter fisik dan menggunakan scope inbound subnet untuk discovery serta deteksi konflik. Firewall kandidat menggunakan nama rule khusus, executable proses, IP lokal, interface, profil, protokol dan port. LocalSubnet multi-interface tidak dipakai. IPv6 dan adapter virtual berada di luar implementasi. [Windows Firewall](https://learn.microsoft.com/windows/security/operating-system-security/network-security/windows-firewall/rules)

Polling `5` detik ditambah durasi deteksi serta timeout pemeriksaan membawa perubahan ke manager. Saat identitas, IP, prefix, profil atau gateway berubah, manager menutup jalur lama, meninjau persetujuan, membuat rule proyek dan relay jika diizinkan, memeriksa status Nextcloud serta Nexora melalui TLS, lalu mengumumkan mDNS. Putus koneksi saat transfer dapat mengharuskan klien mengulangi transfer. Pergantian jaringan tidak membutuhkan akses Docker dari Windows manager, sehingga layanan inti tidak dibuat ulang.

Admin memilih identitas dari `detect`, lalu merekam persetujuan melalui `approve`. Urutan command dan cara melihat status ada pada [panduan otomasi](NETWORK_AUTOMATION.md).
