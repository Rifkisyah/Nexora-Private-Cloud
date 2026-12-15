# Keamanan operasi file

Gateway C1 mengambil kredensial dan ID kanonis dari sesi Phase B. Cookie sesi bersifat Secure, HttpOnly dan SameSite=Lax, dengan cakupan API Nexora. Setiap mutasi memerlukan Origin HTTPS yang terikat sesi dan token CSRF. HTTPX memvalidasi TLS, tidak mengikuti redirect dan membuang cookie upstream. Respons API menggunakan `Cache-Control: no-store`. [Keamanan infrastruktur](SECURITY.md) · [Manajemen sesi](SESSION_MANAGEMENT.md)

Path diproses per segmen sebelum dikodekan ke URL WebDAV. Gateway menolak root sebagai target item, traversal, karakter kontrol, tujuan absolut dan folder tujuan di bawah sumbernya sendiri. URL `Destination` dibentuk dari origin Nextcloud tetap dan root DAV akun. Parser XML melarang DTD. Gateway memeriksa izin aktual sebelum mutasi, kemudian menyerahkan keputusan akhir ke Nextcloud.

| Aksi | Pemeriksaan |
| --- | --- |
| Buat folder | Izin `K` pada induk. |
| Rename dan move | Izin sumber `N` untuk rename atau `V` untuk pindah. Tujuan baru beda folder memerlukan `K` untuk folder atau `C` untuk file. Mount root ditolak. |
| Copy | Izin sumber `G`, tanpa larangan download. Induk tujuan memerlukan `K` atau `C`. |
| Delete | Izin `D`. Mount root ditolak. Delete mengikuti kebijakan Trashbin Nextcloud yang aktif. |

MOVE dan COPY selalu memakai `Overwrite: F`. Jika frontend memperoleh ETag sumber kuat, gateway memeriksa tag itu dan mengirim `If-Match` untuk MOVE, COPY dan DELETE. Sumber dengan versi berbeda menghasilkan `source_changed`. Jika ETag kuat tidak tersedia, operasi memakai izin aktual tanpa syarat versi dari browser. Pengujian kontrak memeriksa penerusan header. Penegakan versi saat mutasi perlu dikonfirmasi di clone.

Mutasi metadata memakai anggaran 60 permintaan per 60 detik per sesi dan paling banyak empat mutasi paralel per proses. Transfer massal mengirim satu permintaan pada satu waktu dan berhenti pada sesi kedaluwarsa atau HTTP 429. Kode error yang dikembalikan browser tidak menyertakan isi respons upstream atau kredensial. [Referensi API](API_REFERENCE.md)
