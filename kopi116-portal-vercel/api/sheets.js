import { google } from 'googleapis';

const INVENTORY_ID = process.env.SHEET_INVENTORY_ID || '1ZF6EvksqQrW70tYjELziup4ljiyISrSq1QHpcByYACQ';
const ABSEN_ID = process.env.SHEET_ABSEN_ID || '1bWz0yzrkhMUC3w5t7zR7gCUYByrtavYT0fqdJ5VNpFA';
const JADWAL_ID = process.env.SHEET_JADWAL_ID || '1QO5SvKgEL6bPlU9Z1hipdtyzy0U1Q1FGy9SQjGuZDWk';

function normalizePrivateKey(raw) {
  let key = String(raw || '').trim();
  // Hapus tanda kutip luar jika ter-copy ikut JSON
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  // Ubah \\n atau \n literal menjadi baris baru asli
  key = key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
  return key;
}

function getSheetsClient() {
  const email = String(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim().replace(/^["']|["']$/g, '');
  const key = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  if (!email || !key) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_EMAIL atau GOOGLE_PRIVATE_KEY belum diisi di Vercel.');
  }
  if (!key.includes('BEGIN PRIVATE KEY')) {
    throw new Error('Format GOOGLE_PRIVATE_KEY tidak valid (pastikan mulai dari -----BEGIN PRIVATE KEY-----).');
  }
  const auth = new google.auth.JWT(email, null, key, ['https://www.googleapis.com/auth/spreadsheets']);
  return google.sheets({ version: 'v4', auth });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const sheets = getSheetsClient();
    const action = req.query.action || req.body?.action;

    if (req.method === 'GET' && action === 'inventory') {
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: INVENTORY_ID,
        range: 'Stock_Opname!A5:K60'
      });
      return res.status(200).json({ ok: true, rows: resp.data.values || [] });
    }

    if (req.method === 'GET' && action === 'jadwal') {
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: JADWAL_ID,
        range: 'Jadwal_Mingguan!A2:L200'
      });
      return res.status(200).json({ ok: true, rows: resp.data.values || [] });
    }

    if (req.method === 'POST' && action === 'mutasi') {
      const { tipe, tanggal, nama, satuan, qty, pic, keterangan } = req.body || {};
      const tab = tipe === 'masuk' ? 'Barang_Masuk' : 'Barang_Keluar';
      const values = tipe === 'masuk'
        ? [['', tanggal, nama, satuan, qty, String(pic).toUpperCase(), keterangan || '']]
        : [['', tanggal, nama, satuan, qty, String(pic).toUpperCase()]];
      await sheets.spreadsheets.values.append({
        spreadsheetId: INVENTORY_ID,
        range: `${tab}!A:G`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values }
      });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'order') {
      const { tanggal, nama, satuan, qty, pic, keterangan } = req.body || {};
      await sheets.spreadsheets.values.append({
        spreadsheetId: INVENTORY_ID,
        range: 'Order_Gudang!A:I',
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [['', tanggal, nama, satuan, qty, String(pic).toUpperCase(), 0, 'Menunggu Kiriman', keterangan || '']]
        }
      });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST' && action === 'absen') {
      const { petugas, jenis, waktu, tanggal } = req.body || {};
      const colMap = {
        'Jam Masuk 1': 'C',
        'Jam Keluar 1': 'D',
        'Jam Masuk 2': 'E',
        'Jam Keluar 2': 'F'
      };
      const col = colMap[jenis];
      const dayNum = parseInt(String(tanggal || '').split('-')[2], 10);
      if (!col || isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
        return res.status(400).json({ ok: false, error: 'Parameter absen tidak valid' });
      }
      const tab = ['Nico', 'Rere', 'Akbar'].find(t => t.toLowerCase() === String(petugas).toLowerCase());
      if (!tab) return res.status(400).json({ ok: false, error: 'Tab petugas tidak ditemukan' });

      await sheets.spreadsheets.values.update({
        spreadsheetId: ABSEN_ID,
        range: `${tab}!${col}${5 + dayNum}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [[waktu]] }
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ ok: false, error: 'Action tidak dikenali' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
