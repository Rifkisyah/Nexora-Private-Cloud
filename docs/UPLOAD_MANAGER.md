# Pengelola unggahan

Buka **File Saya → Pengelola unggahan**. Bar **Simpan ke** menampilkan lokasi yang sedang aktif. Pilih **Ubah tujuan** untuk berpindah ke folder lain. Gunakan **Unggah file** untuk memilih satu atau beberapa file, termasuk foto dan video. Gunakan **Unggah folder** untuk memilih satu folder beserta susunan subfoldernya. Transfer dimulai setelah pilihan dikonfirmasi di pemilih milik browser. Picker folder bergantung pada dukungan browser dan hanya melaporkan file. Untuk folder kosong, gunakan drag and drop pada daftar folder yang dapat ditulisi jika browser menyediakan entri direktori.

Browser mengirim body mentah melalui XHR ke Nginx. FastAPI membaca stream ASGI dan HTTPX mengalirkan PUT ke Nextcloud melalui HTTPS dengan validasi sertifikat. File di bawah threshold memakai PUT biasa dengan `If-None-Match: *`. Untuk file yang mencapai threshold, gateway mengirim MKCOL, PUT beberapa part berurutan kemudian MOVE `.file` ke tujuan. Gateway mengirim `Destination` tetap dan `OC-Total-Length` sesuai protokol. MOVE memakai `Overwrite: F`. Gateway mengonfirmasi berhasil setelah PUT biasa atau MOVE final memperoleh status sukses dari Nextcloud. [Protokol Chunked Upload v2](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/chunking.html)

| Batas | Default |
| --- | --- |
| Nginx khusus `/nexora-cloud/api/v1/uploads/file` | Maksimum body 1 GiB. Proxy buffering dan request buffering nonaktif. Batas idle body, baca dan kirim 300 detik. |
| Gateway `NEXORA_UPLOAD_MAX_BYTES` | 1 GiB. Nilai dapat diturunkan dalam rentang 10 MiB hingga 1 GiB. |
| Gateway `NEXORA_UPLOAD_THRESHOLD_BYTES` | 100 MiB. Rentang 10 sampai 100 MiB. |
| Gateway `NEXORA_UPLOAD_CHUNK_BYTES` | 10 MiB. Rentang 5 sampai 16 MiB. Part terakhir dapat lebih kecil. |
| Gateway `NEXORA_UPLOAD_CHUNKING` | `true`. Atur `false` bila server tidak mendukung protokol. PUT biasa tetap terbatas di bawah threshold. |
| Gateway waktu dan concurrency | Deadline transfer 60 menit, timeout I/O HTTPX saat mengirim 120 detik, assembly sampai 240 detik. Dua upload aktif per worker BFF. Antrean browser mengirim satu job per sesi tab. |

Tetapkan `chunk ≤ threshold ≤ maksimum`. Gateway menggunakan buffer sebesar satu part serta salinan sementara untuk mengirim part. PUT biasa langsung mengalirkan blok. File lengkap tidak ditampung ke RAM atau disk gateway. Ukur konsumsi gateway, Nextcloud dan ruang volume selama uji representatif sebelum menyesuaikan batas resource. Apache mungkin menerapkan batas request sendiri. Audit historis mencatat 1 GiB, sedangkan batas PHP CLI 512 MiB berlaku sebagai acuan formulir multipart. Uji jalur aktual dengan kedua metode pada host. [Audit Nginx dan Apache](REVERSE_PROXY.md)

Progres, kecepatan, dan ETA mengukur transfer browser ke gateway. Setelah body terkirim, antrean menunggu konfirmasi Nextcloud dan indikator tertahan di bawah 100%. Pembatalan tersedia untuk item antre dan selama pengiriman. Permintaan yang putus setelah penyimpanan dimulai bisa memiliki hasil yang belum diketahui klien. Periksa daftar tujuan sebelum mengulang. Gateway mencoba membersihkan collection sementara milik sesi itu, memakai path berbasis ID pengguna kanonis dan ID acak dari server. Nextcloud memiliki kedaluwarsa collection setelah 24 jam tidak aktif jika cleanup tidak berhasil. Folder induk yang sudah dibuat dipertahankan. Coba lagi mengirim ulang file dari awal. Antrean dan file pilihan hilang saat tab ditutup atau sesi diganti.

Saat nama bentrok, pengguna bisa melewati atau menyimpan dengan sufiks baru. Untuk PUT biasa dengan ETag kuat dan hak `W`, **Ganti file** mengirim `If-Match`. Jika isi berubah dari client lain, pengguna harus meninjau bentrok kembali. Penggantian untuk file chunked tidak tersedia pada C1. Gateway belum memiliki validasi overwrite bersyarat lintas client untuk assembly. Gunakan **Simpan keduanya** atau unggah dari Nextcloud asli. Gateway memetakan 413, 423, 507, sesi berakhir, koneksi dan timeout ke status antrean. [Skenario pengujian](FRONTEND_TESTING.md#phase-c1)

Dalam satu pilihan unggah folder, antrean memakai kembali subfolder yang sudah berhasil disiapkan. Memilih **Coba lagi** memeriksa kembali folder tujuan jika daftar folder berubah selama transfer.
