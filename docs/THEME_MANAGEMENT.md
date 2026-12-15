# Pengelolaan tema dan branding

Phase A memuat nama Nexora Cloud, logo lokal, versi tema, dan palet awal dari `frontend/src/design.ts`. Zustand menyimpan tema terang, gelap, atau sistem serta pilihan grid/daftar dalam memori. Pilihan bertahan selama navigasi dalam prototipe dan kembali ke default setelah reload.

## Rancangan Phase E

- Simpan satu konfigurasi global bertipe pada volume khusus BFF. Evaluasi SQLite sebagai basis data pengaturan dengan transaksi dan versi skema. Field mencakup nama, logo, favicon, warna utama/sekunder/aksen, pilihan font lokal, tema default, versi tema, lebar border, radius, dan preset layout desktop/mobile.
- Izinkan perubahan global dari akun yang otorisasinya diverifikasi sebagai admin Nextcloud. Validasi batas ukuran, format gambar yang aman, pilihan font terpaket, kontras warna, rentang dimensi, dan preset layout. Catat versi serta pelaku perubahan tanpa kredensial.
- Simpan preferensi per ID akun kanonis jika sinkronisasi diaktifkan. Perangkat baru memuat konfigurasi global sebelum login dan menggabungkan preferensi akun setelah login. Gunakan konfigurasi global sebagai fallback dan hindari kilatan tema ketika identitas berubah.
- Pisahkan konfigurasi publik yang diperlukan untuk boot dan manifest dari preferensi privat. Selesaikan pilihan tema `system` melalui preferensi OS di perangkat. Perubahan identitas visual PWA yang sudah terpasang mengikuti waktu pembaruan manifest oleh browser.
- Ekspor pengaturan dengan snapshot yang konsisten untuk Restic. Uji restore dan migrasi skema pada volume terpisah. Dokumentasikan prosedur untuk memulihkan versi tema terdahulu bersama versi frontend yang kompatibel.
