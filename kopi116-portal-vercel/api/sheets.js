import { verifySessionToken } from './auth.js';
import { google } from 'googleapis';

const INVENTORY_ID = process.env.SHEET_INVENTORY_ID || '1ZF6EvksqQrW70tYjELziup4ljiyISrSq1QHpcByYACQ';
const ABSEN_ID = process.env.SHEET_ABSEN_ID || '1bWz0yzrkhMUC3w5t7zR7gCUYByrtavYT0fqdJ5VNpFA';
const JADWAL_ID = process.env.SHEET_JADWAL_ID || '1QO5SvKgEL6bPlU9Z1hipdtyzy0U1Q1FGy9SQjGuZDWk';
const KASIR_ID = process.env.SHEET_KASIR_ID || '11ZWkOAV7gERqCOUB0CuR0GABo6hXumQ3RCcVMwx7Ab4';
const ABSEN_TABS = ['Nico', 'Rere', 'Akbar'];

const IZIN_TAB = 'Pengajuan_Izin';

async function ensureIzinSheet(sheets) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId: ABSEN_ID,
    fields: 'sheets.properties.title'
  });
  const exists = (meta.data.sheets || []).some(
    s => s?.properties?.title === IZIN_TAB
  );
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: ABSEN_ID,
      requestBody: {
        requests: [{ addSheet: { properties: { title: IZIN_TAB } } }]
      }
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: ABSEN_ID,
      range: `${IZIN_TAB}!A1:G1`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [['id', 'timestamp', 'petugas', 'tipe', 'tanggal', 'alasan', 'status']]
      }
    });
  }
}

function normalizePrivateKey(raw) {
  let key = String(raw || '').trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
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

async function getNextRowNumber(sheets, spreadsheetId, tab) {
  try {
    const resp = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${tab}!A2:B2000`
    });
    const rows = resp.data.values || [];
    let maxNo = 0;
    let filledCount = 0;
    for (const r of rows) {
      const a = String(r?.[0] ?? '').trim();
      const b = String(r?.[1] ?? '').trim();
      if (a || b) filledCount++;
      const n = Number(a);
      if (Number.isFinite(n) && n > maxNo) maxNo = n;
    }
    return Math.max(maxNo, filledCount) + 1;
  } catch (_) {
    return 1;
  }
}

function todayWIB() {
  const now = new Date();
  const wib = new Date(now.getTime() + (7 * 60 + now.getTimezoneOffset()) * 60000);
  const pad = n => String(n).padStart(2, '0');
  return `${wib.getFullYear()}-${pad(wib.getMonth() + 1)}-${pad(wib.getDate())}`;
}

function normalizeDateCell(raw, defaultYear, defaultMonth) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // YYYY-MM-DD
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  // DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  // "19 Dec 2026" / "19 Des 2026" / "19 Desember 2026"
  const monthMap = {
    jan: '01', januari: '01', january: '01',
    feb: '02', februari: '02', february: '02',
    mar: '03', maret: '03', march: '03',
    apr: '04', april: '04',
    mei: '05', may: '05',
    jun: '06', juni: '06', june: '06',
    jul: '07', juli: '07', july: '07',
    agu: '08', agustus: '08', aug: '08', august: '08',
    sep: '09', september: '09',
    okt: '10', oktober: '10', oct: '10', october: '10',
    nov: '11', november: '11',
    des: '12', desember: '12', dec: '12', december: '12'
  };
  m = s.toLowerCase().match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/);
  if (m && monthMap[m[2]]) {
    return `${m[3]}-${monthMap[m[2]]}-${m[1].padStart(2, '0')}`;
  }
  // "19 Dec" / "19 Des" (tanpa tahun)
  m = s.toLowerCase().match(/(\d{1,2})\s+([a-z]+)/);
  if (m && monthMap[m[2]] && defaultYear) {
    return `${defaultYear}-${monthMap[m[2]]}-${m[1].padStart(2, '0')}`;
  }
  // "DD/MM" atau "DD-MM" (tanpa tahun)
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (m && defaultYear) {
    const dNum = parseInt(m[1], 10);
    const moNum = parseInt(m[2], 10);
    if (dNum >= 1 && dNum <= 31 && moNum >= 1 && moNum <= 12) {
      return `${defaultYear}-${String(moNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
    }
  }
  // Pure day number (1..31)
  if (/^\d{1,2}$/.test(s) && defaultYear && defaultMonth) {
    const d = parseInt(s, 10);
    if (d >= 1 && d <= 31) {
      return `${defaultYear}-${String(defaultMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return '';
}

function parseMonthHeader(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return null;
  const monthMap = {
    jan: 1, januari: 1, january: 1,
    feb: 2, februari: 2, february: 2,
    mar: 3, maret: 3, march: 3,
    apr: 4, april: 4,
    mei: 5, may: 5,
    jun: 6, juni: 6, june: 6,
    jul: 7, juli: 7, july: 7,
    agu: 8, aug: 8, agustus: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    okt: 10, oct: 10, oktober: 10, october: 10,
    nov: 11, november: 11,
    des: 12, dec: 12, desember: 12, december: 12
  };
  const m = s.match(/\b(januari|january|jan|februari|february|feb|maret|march|mar|april|apr|mei|may|juni|june|jun|juli|july|jul|agustus|august|agu|aug|september|sept|sep|oktober|october|okt|oct|november|nov|desember|december|des|dec)\s+(20\d{2})\b/);
  if (m && monthMap[m[1]]) return { month: monthMap[m[1]], year: parseInt(m[2], 10) };
  const mNum = s.match(/\b(20\d{2})[\-\/](0?[1-9]|1[0-2])\b/);
  if (mNum) return { month: parseInt(mNum[2], 10), year: parseInt(mNum[1], 10) };
  return null;
}

// Month-safe row lookup so January 2027 never overwrites December 2026 rows
async function resolveAbsenRow(sheets, tab, tanggal) {
  const parts = String(tanggal || '').split('-');
  const targetYear = parseInt(parts[0], 10);
  const targetMonth = parseInt(parts[1], 10);
  const dayNum = parseInt(parts[2], 10);
  if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) return null;

  try {
    const resp = await sheets.spreadsheets.values.get({
      spreadsheetId: ABSEN_ID,
      range: `${tab}!A1:H500`
    });
    const rows = resp.data.values || [];
    let ctxYear = targetYear;
    let ctxMonth = targetMonth;
    let sawMonthHeader = false;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || [];
      const a = String(row[0] || '').trim();
      const b = String(row[1] || '').trim();
      const fullLine = row.slice(0, 8).map(c => String(c || '').trim()).join(' ');
      // Hanya deteksi baris header bulan (hindari baris tanggal seperti "1 Januari 2027")
      const isDateRow = Boolean(normalizeDateCell(a, null, null) || normalizeDateCell(b, null, null));
      if (!isDateRow) {
        const mh = parseMonthHeader(fullLine);
        if (mh) {
          ctxYear = mh.year;
          ctxMonth = mh.month;
          sawMonthHeader = true;
          continue;
        }
      }
      const normA = normalizeDateCell(a, sawMonthHeader ? ctxYear : null, sawMonthHeader ? ctxMonth : null);
      const normB = normalizeDateCell(b, sawMonthHeader ? ctxYear : null, sawMonthHeader ? ctxMonth : null);
      if (normA === tanggal || normB === tanggal) {
        return i + 1;
      }
    }

    // Fallback: only use legacy 5 + dayNum for December 2026 or when sheet has no month headers
    if (!sawMonthHeader || (targetYear === 2026 && targetMonth === 12)) {
      return 5 + dayNum;
    }
    return null;
  } catch (_) {
    return 5 + dayNum;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const session = verifySessionToken(req.headers?.authorization);
  if (!session) {
    return res.status(401).json({ ok: false, error: 'Sesi tidak valid atau sudah berakhir. Silakan login ulang.' });
  }

  try {
    const sheets = getSheetsClient();
    const action = req.query.action || req.body?.action;

    // ---------------------------------------------------------
    // GET: INVENTORY (Stock Sistem & Status Aktif)
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'inventory') {
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: INVENTORY_ID,
        range: 'Stock_Opname!A5:K60'
      });
      const rows = (resp.data.values || []).filter(r => {
        const nama = String(r?.[1] || '').trim().toLowerCase();
        return nama && !/^(total|jumlah|subtotal)$/.test(nama);
      });
      return res.status(200).json({ ok: true, rows });
    }

    // ---------------------------------------------------------
    // GET: JADWAL MINGGUAN
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'jadwal') {
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: JADWAL_ID,
        range: 'Jadwal_Mingguan!A2:I2000'
      });
      const rows = (resp.data.values || []).map(r => {
        const copy = Array.isArray(r) ? r.slice() : [];
        const normWk = normalizeDateCell(copy[0], 2026, 12);
        if (normWk) copy[0] = normWk;
        return copy;
      });
      return res.status(200).json({ ok: true, rows });
    }

    // ---------------------------------------------------------
    // GET: ABSEN & LIVE TIMERS (Lintas HP + Month-safe)
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'absen') {
      const tanggal = String(req.query.tanggal || todayWIB()).trim();
      const [tYearStr, tMonthStr] = tanggal.split('-');
      const tYear = parseInt(tYearStr, 10);
      const tMonth = parseInt(tMonthStr, 10);
      const tabs = {};
      const todayTimers = {};

      await Promise.all(ABSEN_TABS.map(async (tab) => {
        try {
          const resp = await sheets.spreadsheets.values.get({
            spreadsheetId: ABSEN_ID,
            range: `${tab}!A1:H500`
          });
          const rows = resp.data.values || [];
          const parsedRows = [];
          let ctxYear = tYear;
          let ctxMonth = tMonth;
          let sawHeader = false;

          for (let i = 0; i < rows.length; i++) {
            const r = rows[i] || [];
            const a = String(r[0] || '').trim();
            const b = String(r[1] || '').trim();
            const fullLine = r.slice(0, 8).map(c => String(c || '').trim()).join(' ');
            const isDateRow = Boolean(normalizeDateCell(a, null, null) || normalizeDateCell(b, null, null));
            if (!isDateRow) {
              const mh = parseMonthHeader(fullLine);
              if (mh) {
                ctxYear = mh.year;
                ctxMonth = mh.month;
                sawHeader = true;
                continue;
              }
            }
            const dateISO = normalizeDateCell(a, sawHeader ? ctxYear : tYear, sawHeader ? ctxMonth : tMonth)
              || normalizeDateCell(b, sawHeader ? ctxYear : tYear, sawHeader ? ctxMonth : tMonth);
            if (!dateISO) continue;
            const m1 = String(r[2] || '').trim();
            const k1 = String(r[3] || '').trim();
            const m2 = String(r[4] || '').trim();
            const k2 = String(r[5] || '').trim();
            if (!m1 && !k1 && !m2 && !k2) continue;

            const rec = { tanggal: dateISO, petugas: tab, m1, k1, m2, k2 };
            parsedRows.push(rec);
            if (dateISO === tanggal) {
              todayTimers[tab] = rec;
            }
          }
          // Samakan fallback baris dengan resolveAbsenRow() agar GET & POST selalu membaca baris yang sama
          const tDay = parseInt(tanggal.split('-')[2], 10);
          if (!todayTimers[tab] && !isNaN(tDay) && tDay >= 1 && tDay <= 31 && (!sawHeader || (tYear === 2026 && tMonth === 12))) {
            const fbRow = rows[4 + tDay]; // 0-indexed untuk baris sheet (5 + tDay)
            if (fbRow) {
              const m1 = String(fbRow[2] || '').trim();
              const k1 = String(fbRow[3] || '').trim();
              const m2 = String(fbRow[4] || '').trim();
              const k2 = String(fbRow[5] || '').trim();
              if (m1 || k1 || m2 || k2) {
                const fbRec = { tanggal, petugas: tab, m1, k1, m2, k2 };
                todayTimers[tab] = fbRec;
                if (!parsedRows.some(x => x.tanggal === tanggal)) parsedRows.push(fbRec);
              }
            }
          }
          // Filter monthly rows matching requested month (fallback all if none)
          const monthPrefix = `${tYear}-${String(tMonth).padStart(2, '0')}-`;
          const monthRows = parsedRows.filter(x => x.tanggal.startsWith(monthPrefix));
          tabs[tab] = monthRows.length ? monthRows : parsedRows;
        } catch (_) {
          tabs[tab] = [];
        }
      }));

      return res.status(200).json({ ok: true, tanggal, todayTimers, tabs });
    }

    // ---------------------------------------------------------
    // GET: RIWAYAT MUTASI (Barang Masuk & Barang Keluar)
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'mutasi') {
      const [masukResp, keluarResp] = await Promise.all([
        sheets.spreadsheets.values.get({ spreadsheetId: INVENTORY_ID, range: 'Barang_Masuk!A2:G200' }).catch(() => ({ data: { values: [] } })),
        sheets.spreadsheets.values.get({ spreadsheetId: INVENTORY_ID, range: 'Barang_Keluar!A2:G200' }).catch(() => ({ data: { values: [] } }))
      ]);
      return res.status(200).json({
        ok: true,
        masuk: masukResp.data.values || [],
        keluar: keluarResp.data.values || []
      });
    }

    // ---------------------------------------------------------
    // GET: ORDER GUDANG
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'order') {
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: INVENTORY_ID,
        range: 'Order_Gudang!A2:I500'
      });
      return res.status(200).json({ ok: true, rows: resp.data.values || [] });
    }

    // ---------------------------------------------------------
    // GET: REKAP KASIR
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'kasir') {
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: KASIR_ID,
        range: 'Rekap_Shift!A2:I200'
      });
      return res.status(200).json({ ok: true, rows: resp.data.values || [] });
    }

    // ---------------------------------------------------------
    // POST: MUTASI (Barang Masuk / Keluar)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'mutasi') {
      const { tipe, tanggal, nama, satuan, qty, pic, keterangan } = req.body || {};
      const tab = tipe === 'masuk' ? 'Barang_Masuk' : 'Barang_Keluar';
      const numQty = Math.max(0, Number(qty || 0));
      const nextNo = await getNextRowNumber(sheets, INVENTORY_ID, tab);
      const values = tipe === 'masuk'
        ? [[nextNo, tanggal, nama, satuan, numQty, String(pic).toUpperCase(), keterangan || '']]
        : [[nextNo, tanggal, nama, satuan, numQty, String(pic).toUpperCase()]];
      await sheets.spreadsheets.values.append({
        spreadsheetId: INVENTORY_ID,
        range: `${tab}!A:G`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values }
      });

      // Otomatis update Order_Gudang (kolom G = Diterima, kolom H = Status) saat Barang Masuk
      let ordersUpdated = 0;
      let orderUpdateError = null;
      if (tipe === 'masuk' && nama && numQty > 0) {
        try {
          const ordResp = await sheets.spreadsheets.values.get({
            spreadsheetId: INVENTORY_ID,
            range: 'Order_Gudang!A2:I500'
          });
          const ordRows = ordResp.data.values || [];
          const targetName = String(nama).trim().toLowerCase();
          let remaining = numQty;
          const updates = [];

          for (let i = 0; i < ordRows.length && remaining > 0; i++) {
            const row = ordRows[i] || [];
            const rowNama = String(row[2] || '').trim().toLowerCase();
            if (!rowNama || rowNama !== targetName) continue;
            const rowStatus = String(row[7] || '').trim().toLowerCase();
            const rowKet = String(row[8] || '').trim().toLowerCase();
            if (rowStatus === 'selesai' || rowKet.includes('cancel') || rowKet.includes('batal')) continue;

            const orderQty = Number(String(row[4] || 0).replace(/,/g, '.')) || 0;
            const prevDiterima = Number(String(row[6] || 0).replace(/,/g, '.')) || 0;
            if (orderQty <= 0) continue;

            const needed = Math.max(0, orderQty - prevDiterima);
            if (needed <= 0) continue;

            const add = Math.min(needed, remaining);
            const newDiterima = prevDiterima + add;
            remaining -= add;
            const newStatus = newDiterima >= orderQty ? 'Selesai' : 'Sebagian';
            const rowNum = i + 2;

            updates.push({
              range: `Order_Gudang!G${rowNum}:H${rowNum}`,
              values: [[newDiterima, newStatus]]
            });
          }

          if (updates.length > 0) {
            await sheets.spreadsheets.values.batchUpdate({
              spreadsheetId: INVENTORY_ID,
              requestBody: {
                valueInputOption: 'USER_ENTERED',
                data: updates
              }
            });
            ordersUpdated = updates.length;
          }
        } catch (ordErr) {
          orderUpdateError = ordErr.message;
        }
      }

      return res.status(200).json({ ok: true, ordersUpdated, ...(orderUpdateError ? { orderUpdateError } : {}) });
    }

    // ---------------------------------------------------------
    // POST: ORDER GUDANG
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'order') {
      if (session.role !== 'admin') return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat membuat order gudang.' });
      const { tanggal, nama, satuan, qty, pic, keterangan } = req.body || {};
      const nextNo = await getNextRowNumber(sheets, INVENTORY_ID, 'Order_Gudang');
      await sheets.spreadsheets.values.append({
        spreadsheetId: INVENTORY_ID,
        range: 'Order_Gudang!A:I',
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [[nextNo, tanggal, nama, satuan, qty, String(pic).toUpperCase(), 0, 'Menunggu Kiriman', keterangan || '']]
        }
      });
      return res.status(200).json({ ok: true });
    }

    // ---------------------------------------------------------
    // POST: ABSEN (Month-safe row resolution)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'absen') {
      const { petugas, jenis, waktu, tanggal } = req.body || {};
      const colMap = {
        'Jam Masuk 1': 'C',
        'Jam Keluar 1': 'D',
        'Jam Masuk 2': 'E',
        'Jam Keluar 2': 'F'
      };
      const col = colMap[jenis];
      if (!col || !tanggal) {
        return res.status(400).json({ ok: false, error: 'Parameter absen tidak valid' });
      }
      const tab = ABSEN_TABS.find(t => t.toLowerCase() === String(petugas).toLowerCase());
      if (!tab) return res.status(400).json({ ok: false, error: 'Tab petugas tidak ditemukan' });

      const rowNum = await resolveAbsenRow(sheets, tab, tanggal);
      if (!rowNum) {
        return res.status(404).json({ ok: false, error: `Baris tanggal ${tanggal} belum dibuat di tab ${tab}.` });
      }

      await sheets.spreadsheets.values.update({
        spreadsheetId: ABSEN_ID,
        range: `${tab}!${col}${rowNum}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [[waktu]] }
      });
      return res.status(200).json({ ok: true, rowNum });
    }

    // ---------------------------------------------------------
    // POST: ABSEN ROW CORRECTION (Admin, month-safe)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'absen_row') {
      if (session.role !== 'admin') return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat mengoreksi absen.' });
      const { petugas, tanggal, m1, k1, m2, k2 } = req.body || {};
      const tab = ABSEN_TABS.find(t => t.toLowerCase() === String(petugas).toLowerCase());
      if (!tab || !tanggal) {
        return res.status(400).json({ ok: false, error: 'Parameter koreksi absen tidak valid' });
      }
      const rowNum = await resolveAbsenRow(sheets, tab, tanggal);
      if (!rowNum) {
        return res.status(404).json({ ok: false, error: `Baris tanggal ${tanggal} belum dibuat di tab ${tab}.` });
      }
      await sheets.spreadsheets.values.update({
        spreadsheetId: ABSEN_ID,
        range: `${tab}!C${rowNum}:F${rowNum}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [[m1 || '', k1 || '', m2 || '', k2 || '']] }
      });
      return res.status(200).json({ ok: true, rowNum });
    }

    // ---------------------------------------------------------
    // POST: REKAP KASIR
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'kasir') {
      const { timestamp, tanggal, shift, petugas, modalAwal, cashLaci, modalLanjut, setoranBersih, catatan } = req.body || {};
      await sheets.spreadsheets.values.append({
        spreadsheetId: KASIR_ID,
        range: 'Rekap_Shift!A:I',
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [[
            timestamp || new Date().toISOString(),
            tanggal,
            shift,
            petugas,
            Number(modalAwal || 0),
            Number(cashLaci || 0),
            Number(modalLanjut || 0),
            Number(setoranBersih || 0),
            catatan || ''
          ]]
        }
      });
      return res.status(200).json({ ok: true });
    }

    // ---------------------------------------------------------
    // POST: SIMPAN / UPDATE 1 SEL JADWAL KE GOOGLE SHEETS
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'jadwal') {
      const { weekKey, nama, hari, tipe, s1m, s1s, s2m, s2s, locked } = req.body || {};
      if (!weekKey || !nama || !hari) {
        return res.status(400).json({ ok: false, error: 'Parameter jadwal tidak lengkap' });
      }
      // Non-admin hanya boleh mengubah jadwalnya sendiri
      if (session.role !== 'admin' && session.nama.toLowerCase() !== String(nama).toLowerCase()) {
        return res.status(403).json({ ok: false, error: 'Kamu hanya dapat mengubah jadwal milik sendiri.' });
      }

      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: JADWAL_ID,
        range: 'Jadwal_Mingguan!A2:I2000'
      });
      const targetWk = normalizeDateCell(weekKey, 2026, 12) || String(weekKey).trim();
      const rows = resp.data.values || [];
      let matchIdx = -1;
      for (let i = 0; i < rows.length; i++) {
        const rowWk = normalizeDateCell(rows[i]?.[0], 2026, 12) || String(rows[i]?.[0] || '').trim();
        if (
          rowWk === targetWk &&
          String(rows[i]?.[1] || '').trim().toLowerCase() === String(nama).trim().toLowerCase() &&
          String(rows[i]?.[2] || '').trim().toLowerCase() === String(hari).trim().toLowerCase()
        ) {
          matchIdx = i + 2; // 1-indexed sheet row starting at A2
          break;
        }
      }

      const rowValues = [[
        targetWk,
        String(nama).trim(),
        String(hari).trim(),
        String(tipe || 'MASUK').trim().toUpperCase(),
        String(s1m || '').trim(),
        String(s1s || '').trim(),
        String(s2m || '').trim(),
        String(s2s || '').trim(),
        locked ? 'true' : 'false'
      ]];

      if (matchIdx > 0) {
        await sheets.spreadsheets.values.update({
          spreadsheetId: JADWAL_ID,
          range: `Jadwal_Mingguan!A${matchIdx}:I${matchIdx}`,
          valueInputOption: 'RAW',
          requestBody: { values: rowValues }
        });
      } else {
        await sheets.spreadsheets.values.append({
          spreadsheetId: JADWAL_ID,
          range: 'Jadwal_Mingguan!A:I',
          valueInputOption: 'RAW',
          requestBody: { values: rowValues }
        });
      }
      return res.status(200).json({ ok: true });
    }

    // ---------------------------------------------------------
    // POST: KUNCI / BUKA KUNCI PEKAN (KHUSUS ADMIN)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'jadwal_lock') {
      if (session.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat mengunci/membuka pekan.' });
      }
      const { weekKey, locked } = req.body || {};
      if (!weekKey) {
        return res.status(400).json({ ok: false, error: 'weekKey wajib diisi' });
      }
      const targetWk = normalizeDateCell(weekKey, 2026, 12) || String(weekKey).trim();
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: JADWAL_ID,
        range: 'Jadwal_Mingguan!A2:I2000'
      });
      const rows = resp.data.values || [];
      const lockVal = locked ? 'true' : 'false';
      const dataUpdates = [];
      let foundMeta = false;
      for (let i = 0; i < rows.length; i++) {
        const rowWk = normalizeDateCell(rows[i]?.[0], 2026, 12) || String(rows[i]?.[0] || '').trim();
        if (rowWk === targetWk) {
          if (String(rows[i]?.[1] || '').trim() === '__LOCK__') foundMeta = true;
          dataUpdates.push({
            range: `Jadwal_Mingguan!I${i + 2}`,
            values: [[lockVal]]
          });
        }
      }
      if (dataUpdates.length) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: JADWAL_ID,
          requestBody: { valueInputOption: 'RAW', data: dataUpdates }
        });
      }
      if (!foundMeta) {
        await sheets.spreadsheets.values.append({
          spreadsheetId: JADWAL_ID,
          range: 'Jadwal_Mingguan!A:I',
          valueInputOption: 'RAW',
          requestBody: { values: [[targetWk, '__LOCK__', '', '', '', '', '', '', lockVal]] }
        });
      }
      return res.status(200).json({ ok: true, locked: !!locked });
    }

    // ---------------------------------------------------------
    // GET: PENGAJUAN IZIN / LIBUR (Lintas HP)
    // ---------------------------------------------------------
    if (req.method === 'GET' && action === 'izin') {
      try {
        const resp = await sheets.spreadsheets.values.get({
          spreadsheetId: ABSEN_ID,
          range: `${IZIN_TAB}!A2:G1000`
        });
        return res.status(200).json({ ok: true, rows: resp.data.values || [] });
      } catch (err) {
        const msg = String(err?.message || '');
        if (/Unable to parse range|not found/i.test(msg)) {
          return res.status(200).json({ ok: true, rows: [] });
        }
        throw err;
      }
    }

    // ---------------------------------------------------------
    // POST: AJUKAN IZIN / LIBUR
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'izin') {
      const { id, timestamp, petugas, tipe, tanggal, alasan, status } = req.body || {};
      if (!petugas || !tanggal || !tipe) {
        return res.status(400).json({ ok: false, error: 'Parameter pengajuan izin/libur tidak lengkap' });
      }
      if (session.role !== 'admin' && session.nama.toLowerCase() !== String(petugas).toLowerCase()) {
        return res.status(403).json({ ok: false, error: 'Kamu hanya dapat mengajukan izin/libur untuk dirimu sendiri.' });
      }
      await ensureIzinSheet(sheets);
      const recId = String(id || `IZ-${Date.now()}`).trim();
      const recTs = String(timestamp || new Date().toISOString()).trim();
      const recStatus = session.role === 'admin' ? String(status || 'Menunggu').trim() : 'Menunggu';
      await sheets.spreadsheets.values.append({
        spreadsheetId: ABSEN_ID,
        range: `${IZIN_TAB}!A:G`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: [[
            recId,
            recTs,
            String(petugas).trim(),
            String(tipe).trim().toUpperCase(),
            String(tanggal).trim(),
            String(alasan || '').trim(),
            recStatus
          ]]
        }
      });
      return res.status(200).json({ ok: true, id: recId });
    }

    // ---------------------------------------------------------
    // POST: UPDATE STATUS IZIN / LIBUR (KHUSUS ADMIN)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'izin_status') {
      if (session.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat menyetujui/menolak pengajuan.' });
      }
      const { id, status } = req.body || {};
      if (!id || !status) {
        return res.status(400).json({ ok: false, error: 'Parameter status izin tidak lengkap' });
      }
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: ABSEN_ID,
        range: `${IZIN_TAB}!A2:G1000`
      });
      const rows = resp.data.values || [];
      let rowNum = -1;
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i]?.[0] || '').trim() === String(id).trim()) {
          rowNum = i + 2;
          break;
        }
      }
      if (rowNum < 0) {
        return res.status(404).json({ ok: false, error: 'Data pengajuan tidak ditemukan di Google Sheets.' });
      }
      await sheets.spreadsheets.values.update({
        spreadsheetId: ABSEN_ID,
        range: `${IZIN_TAB}!G${rowNum}`,
        valueInputOption: 'RAW',
        requestBody: { values: [[String(status).trim()]] }
      });
      return res.status(200).json({ ok: true, rowNum });
    }

    // ---------------------------------------------------------
    // POST: KOREKSI QTY RIWAYAT MUTASI (KHUSUS ADMIN)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'mutasi_edit') {
      if (session.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat mengoreksi riwayat mutasi.' });
      }
      const { tipe, tanggal, nama, oldQty, newQty, rowHint } = req.body || {};
      const tab = tipe === 'masuk' ? 'Barang_Masuk' : 'Barang_Keluar';
      if (!nama || !newQty) {
        return res.status(400).json({ ok: false, error: 'Parameter koreksi mutasi tidak lengkap' });
      }
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: INVENTORY_ID,
        range: `${tab}!A2:G500`
      });
      const rows = resp.data.values || [];
      let rowNum = -1;
      const hint = Number(rowHint || -1);
      if (hint >= 2 && hint - 2 < rows.length) {
        const r = rows[hint - 2] || [];
        if (String(r[2] || '').trim().toLowerCase() === String(nama).trim().toLowerCase()) {
          rowNum = hint;
        }
      }
      if (rowNum < 0) {
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i] || [];
          const matchNama = String(r[2] || '').trim().toLowerCase() === String(nama).trim().toLowerCase();
          const matchTgl = !tanggal || String(r[1] || '').trim() === String(tanggal).trim();
          const matchQty = oldQty === undefined || Number(r[4] || 0) === Number(oldQty);
          if (matchNama && matchTgl && matchQty) {
            rowNum = i + 2;
            break;
          }
        }
      }
      if (rowNum < 0) {
        return res.status(404).json({ ok: false, error: `Baris mutasi ${nama} tidak ditemukan di tab ${tab}.` });
      }
      await sheets.spreadsheets.values.update({
        spreadsheetId: INVENTORY_ID,
        range: `${tab}!E${rowNum}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [[Number(newQty)]] }
      });
      return res.status(200).json({ ok: true, rowNum });
    }

    // ---------------------------------------------------------
    // POST: HAPUS BARIS RIWAYAT MUTASI (KHUSUS ADMIN)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'mutasi_delete') {
      if (session.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat menghapus riwayat mutasi.' });
      }
      const { tipe, tanggal, nama, qty, rowHint } = req.body || {};
      const tab = tipe === 'masuk' ? 'Barang_Masuk' : 'Barang_Keluar';
      if (!nama) {
        return res.status(400).json({ ok: false, error: 'Parameter hapus mutasi tidak lengkap' });
      }
      const [meta, resp] = await Promise.all([
        sheets.spreadsheets.get({ spreadsheetId: INVENTORY_ID, fields: 'sheets.properties(sheetId,title)' }),
        sheets.spreadsheets.values.get({ spreadsheetId: INVENTORY_ID, range: `${tab}!A2:G500` })
      ]);
      const sheetObj = (meta.data.sheets || []).find(s => s?.properties?.title === tab);
      if (!sheetObj) {
        return res.status(404).json({ ok: false, error: `Tab ${tab} tidak ditemukan.` });
      }
      const sheetId = sheetObj.properties.sheetId;
      const rows = resp.data.values || [];
      let rowNum = -1;
      const hint = Number(rowHint || -1);
      if (hint >= 2 && hint - 2 < rows.length) {
        const r = rows[hint - 2] || [];
        if (String(r[2] || '').trim().toLowerCase() === String(nama).trim().toLowerCase()) {
          rowNum = hint;
        }
      }
      if (rowNum < 0) {
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i] || [];
          const matchNama = String(r[2] || '').trim().toLowerCase() === String(nama).trim().toLowerCase();
          const matchTgl = !tanggal || String(r[1] || '').trim() === String(tanggal).trim();
          const matchQty = qty === undefined || Number(r[4] || 0) === Number(qty);
          if (matchNama && matchTgl && matchQty) {
            rowNum = i + 2;
            break;
          }
        }
      }
      if (rowNum < 0) {
        return res.status(404).json({ ok: false, error: `Baris mutasi ${nama} tidak ditemukan di tab ${tab}.` });
      }
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: INVENTORY_ID,
        requestBody: {
          requests: [{
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowNum - 1,
                endIndex: rowNum
              }
            }
          }]
        }
      });
      return res.status(200).json({ ok: true, rowNum });
    }

    // ---------------------------------------------------------
    // POST: ORDER GUDANG MASSAL (AUTO RESTOCK)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'order_batch') {
      if (session.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat membuat order gudang.' });
      }
      const { items } = req.body || {};
      if (!Array.isArray(items) || !items.length) {
        return res.status(400).json({ ok: false, error: 'Daftar item order kosong' });
      }
      const startNo = await getNextRowNumber(sheets, INVENTORY_ID, 'Order_Gudang');
      const values = items.map((it, idx) => [
        startNo + idx,
        it.tanggal || todayWIB(),
        it.nama || '',
        it.satuan || '',
        Number(it.qty || 1),
        String(it.pic || session.nama || 'ADMIN').toUpperCase(),
        0,
        'Menunggu Kiriman',
        it.keterangan || 'Auto Restock'
      ]);
      await sheets.spreadsheets.values.append({
        spreadsheetId: INVENTORY_ID,
        range: 'Order_Gudang!A:I',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values }
      });
      return res.status(200).json({ ok: true, count: values.length });
    }

    // ---------------------------------------------------------
    // POST: SIMPAN HASIL STOCK OPNAME & TUTUP MINGGUAN (KHUSUS ADMIN)
    // ---------------------------------------------------------
    if (req.method === 'POST' && action === 'opname_close') {
      if (session.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat menutup stock opname mingguan.' });
      }
      const { items } = req.body || {};
      if (!Array.isArray(items) || !items.length) {
        return res.status(400).json({ ok: false, error: 'Daftar hasil fisik aktual masih kosong.' });
      }

      const soResp = await sheets.spreadsheets.values.get({
        spreadsheetId: INVENTORY_ID,
        range: 'Stock_Opname!A5:K60'
      });
      const soRows = soResp.data.values || [];
      const rowMap = new Map();
      for (let i = 0; i < soRows.length; i++) {
        const nama = String(soRows[i]?.[1] || '').trim().toLowerCase();
        if (!nama || /^(total|jumlah|subtotal)$/.test(nama)) continue;
        rowMap.set(nama, 5 + i);
      }

      const updates = [];
      for (const it of items) {
        const key = String(it?.nama || '').trim().toLowerCase();
        const rowNum = rowMap.get(key);
        if (!rowNum) continue;
        const fisik = Number(it.fisik);
        if (!Number.isFinite(fisik) || fisik < 0) continue;
        updates.push({
          range: `Stock_Opname!D${rowNum}`,
          values: [[fisik]]
        });
      }

      if (!updates.length) {
        return res.status(400).json({ ok: false, error: 'Tidak ada baris bahan yang cocok di tab Stock_Opname.' });
      }

      // 1. Update kolom D (Stok Awal) dengan angka fisik aktual baru (rumus E, F, G tetap utuh)
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: INVENTORY_ID,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: updates
        }
      });

      // 2. Reset riwayat Barang_Masuk & Barang_Keluar (baris header 1 tetap utuh)
      await sheets.spreadsheets.values.batchClear({
        spreadsheetId: INVENTORY_ID,
        requestBody: {
          ranges: ['Barang_Masuk!A2:G2000', 'Barang_Keluar!A2:G2000']
        }
      });

      return res.status(200).json({ ok: true, updated: updates.length, cleared: ['Barang_Masuk', 'Barang_Keluar'] });
    }

    return res.status(400).json({ ok: false, error: 'Action tidak dikenali' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
