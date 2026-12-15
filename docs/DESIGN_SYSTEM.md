# Design system Nexora Cloud

Dasbor menggunakan Neo-brutalism dengan bidang warna solid, outline tebal, bayangan offset tanpa blur, tipografi rapat untuk judul, dan ikon Lucide lokal. Logo geometris lokal berada di `frontend/public/brand.svg`. Ilustrasi kartu utama dibentuk dengan CSS dan ikon Cloud.

## Token

| Token | Terang | Gelap |
| --- | --- | --- |
| Primary | `#A78BFA` | `#A78BFA` |
| Secondary | `#FDE047` | `#FDE047` |
| Accent | `#86EFAC` | `#86EFAC` |
| Information | `#93C5FD` | `#93C5FD` |
| Danger | `#FB7185` | `#FB7185` |
| Background | `#FFFDF5` | `#18181B` |
| Surface | `#FFFFFF` | `#27272A` |
| Border | `#181818` | `#FAFAFA` |
| Text | `#181818` | `#FAFAFA` |

`frontend/src/design.ts` mendefinisikan token TypeScript dan mengeksposnya ke komponen sebagai CSS variables. Teks di atas bidang aksen menggunakan `ink` `#181818` pada kedua tema. Border standar 2 px, ilustrasi 3 px, radius standar 6 px, dan bayangan kartu 5 px (4 px pada mobile). Aksi utama memakai target minimum 44 px, fokus keyboard yang terlihat, serta pergeseran singkat saat ditekan. Ikon dekoratif memakai penanda semantik yang sesuai dan kontrol ikon memiliki nama aksesibel.

Space Grotesk Variable untuk judul dan Inter Variable untuk isi, keduanya dengan fallback sistem. Build memaketkan WOFF2 Latin melalui Fontsource dari paket terkunci serta membawa teks lisensi SIL OFL 1.1. Lihat `frontend/public/licenses/`. [Space Grotesk](https://fontsource.org/fonts/space-grotesk/about) · [Inter](https://fontsource.org/fonts/inter/about)

## Rancangan layout

Tangkapan layar build Phase A dengan data simulasi tersedia untuk [desktop](previews/nexora-desktop.png) dan [mobile](previews/nexora-mobile.png).

| Area | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Navigasi | Sidebar dengan label, tombol ringkas, dan topbar | Sidebar lebih sempit dan dapat diringkas | Header merek, pencarian ikon, dan bottom navigation |
| Bento | Kartu violet dan meter kuota berdampingan, diikuti tiga pintasan | Dua kolom jika ruang cukup dan satu kolom pada viewport sempit | Kartu utama dan kuota bertumpuk, pintasan tetap sejajar |
| File | Nama, tanggal, ukuran, favorit, serta toggle grid/daftar di halaman file | Grid mengalir sesuai ruang | Nama dan ukuran diprioritaskan. Unggah mudah dijangkau dari navigasi bawah. |
| Overlay | Dialog di tengah untuk pencarian, unggah dan pratinjau | Dialog dengan batas lebar | Dialog tampil sebagai bottom sheet |

Komponen prototipe meliputi shell, kartu ringkasan, meter kuota, pintasan, daftar/grid file, tombol ikon, tombol aksi, pilihan tema, dan dialog native. Label simulasi berada sebelum konten di setiap rute.

## Komponen Phase C1

Bar aksi, tombol tiga titik, dialog tindakan file, picker tujuan dan antrean unggah memakai token warna, border, radius dan bayangan Nexora. Dialog menggunakan top layer browser agar tidak terpotong kartu. Pada ponsel dialog menempel di bagian bawah dan mengikuti safe area. Label aksi tersedia pada tombol ikon. Pilihan hapus serta ganti file memakai token `danger`, dan progres unggah dibedakan antara pengiriman browser dan konfirmasi Nextcloud.
