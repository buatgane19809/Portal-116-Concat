# Portal Operasional Kopi 116 Condongcatur (GitHub + Vercel)

Paket ini berisi frontend (`public/index.html`) dan Vercel Serverless API (`api/sheets.js`) yang langsung tersambung ke 3 Google Sheets asli milik Kopi 116:
- **Inventory / Stock Opname**: `1ZF6EvksqQrW70tYjELziup4ljiyISrSq1QHpcByYACQ`
- **Absen 116 Brew Condongcatur**: `1bWz0yzrkhMUC3w5t7zR7gCUYByrtavYT0fqdJ5VNpFA`
- **Jadwal Shift Kopi 116 Condongcatur**: `1QO5SvKgEL6bPlU9Z1hipdtyzy0U1Q1FGy9SQjGuZDWk`

## Langkah Upload ke GitHub & Deploy ke Vercel
1. Buat repository baru di **GitHub** (misalnya `kopi116-portal`).
2. Upload seluruh isi folder ini ke branch `main`.
3. Buka **Vercel** → **Add New Project** → Import repository `kopi116-portal`.
4. Di menu **Environment Variables**, masukkan nilai dari `.env.example`:
   - `SHEET_INVENTORY_ID`
   - `SHEET_ABSEN_ID`
   - `SHEET_JADWAL_ID`
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `GOOGLE_PRIVATE_KEY`
5. Pastikan email Service Account sudah di-share sebagai **Editor** pada ketiga Google Sheets di atas.
6. Klik **Deploy**. Selesai!
