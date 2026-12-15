# Rancangan instalasi PWA

Phase A adalah preview browser. Phase D menambahkan Vite PWA Plugin, manifest dengan nama dan ikon terpaket (termasuk maskable), `display: standalone`, serta `start_url` dan scope `/nexora-cloud/`. HTTPS dengan sertifikat yang dipercaya perangkat adalah prasyarat deployment LAN.

## Instalasi setelah Phase D tersedia

- Windows dengan Edge atau Chrome. Buka `https://localhost:8443/nexora-cloud/`, lalu gunakan ikon instalasi pada bilah alamat atau opsi instalasi dari menu browser jika ditawarkan.
- Android dengan Chrome. Pasang CA publik proyek sesuai [panduan LAN](LAN_ACCESS.md). Buka URL HTTPS LAN dengan SAN yang cocok dan pilih opsi instalasi atau tambah ke layar utama di menu browser.
- iOS atau iPadOS. Buka URL HTTPS dari Safari, gunakan tombol Bagikan, lalu pilih Tambah ke Layar Utama sesuai dukungan versi perangkat.

Uji login ulang, navigasi internal, dan link login Nextcloud dari mode standalone pada perangkat sebenarnya. Perubahan Wi-Fi dapat mengubah origin bila menggunakan IP LAN. Instalasi, sesi browser dan cache mengikuti origin tersebut. Uji dengan authority stabil yang sudah disetujui atau perbarui binding serta sertifikat sesuai runbook LAN. [Panduan instalasi PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing)

## Cache dan update

Precache aset build ber-hash dan fallback offline yang hanya menampilkan informasi konektivitas. Scope service worker dibatasi ke aplikasi. Keluarkan API, file privat, URL share, serta respons login dari semua aturan cache. Perlakukan API di bawah `/nexora-cloud/api/` sebagai jaringan saja dan kecualikan dari fallback navigasi. Tampilkan pemberitahuan ketika worker baru menunggu. Terapkan pembaruan atas aksi pengguna setelah transfer dan perubahan aktif selesai, lalu muat ulang sekali saat worker berganti. Hapus cache versi lama setelah aktivasi dengan nama berprefiks aplikasi. [Siklus update Vite PWA](https://vite-pwa-org.netlify.app/guide/prompt-for-update.html)

Aplikasi resmi Nextcloud untuk Android dan desktop tetap menjadi pilihan background synchronization. CSS web berlaku pada antarmuka browser/PWA. Sinkronisasi filesystem dan transfer native di latar belakang berada di luar kemampuan prototipe.
