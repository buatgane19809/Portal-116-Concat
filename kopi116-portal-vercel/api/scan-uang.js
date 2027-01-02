import { verifySessionToken } from './auth.js';

const DENOM_VALUES = {
  '100rb': 100000,
  '50rb': 50000,
  '20rb': 20000,
  '10rb': 10000,
  '5rb': 5000,
  '2rb': 2000,
  '1rb': 1000,
  '500rp': 500
};

function sanitizeCount(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 && n <= 5000 ? n : 0;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method tidak didukung.' });
  }

  const session = verifySessionToken(req.headers?.authorization);
  if (!session) {
    return res.status(401).json({ ok: false, error: 'Sesi tidak valid atau sudah berakhir. Silakan login ulang.' });
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(500).json({
      ok: false,
      error: 'GEMINI_API_KEY belum diisi di Environment Variables Vercel.'
    });
  }

  try {
    const { imageBase64, mimeType } = req.body || {};
    const cleanBase64 = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) {
      return res.status(400).json({ ok: false, error: 'Foto tidak ditemukan. Silakan ambil foto ulang.' });
    }
    const cleanMime = String(mimeType || 'image/jpeg').startsWith('image/')
      ? String(mimeType || 'image/jpeg')
      : 'image/jpeg';

    const model = String(process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const prompt = [
      'Kamu adalah asisten penghitung uang tunai Rupiah Indonesia untuk kasir kedai kopi.',
      'Hitung JUMLAH LEMBAR/KEPING setiap pecahan Rupiah yang TERLIHAT JELAS di foto ini.',
      'Pecahan valid:',
      '- "100rb" = uang kertas Rp100.000 (merah)',
      '- "50rb" = uang kertas Rp50.000 (biru)',
      '- "20rb" = uang kertas Rp20.000 (hijau)',
      '- "10rb" = uang kertas Rp10.000 (ungu)',
      '- "5rb" = uang kertas Rp5.000 (cokelat/kuning kecokelatan)',
      '- "2rb" = uang kertas Rp2.000 (abu-abu)',
      '- "1rb" = uang kertas Rp1.000 (kuning-hijau) atau koin Rp1.000',
      '- "500rp" = koin Rp500 (perak/emas)',
      'Aturan penting:',
      '- Jangan menghitung ganda lembar yang sama.',
      '- Jika ada bagian uang yang tertutup/buram dan tidak bisa dipastikan, tulis singkat di field "catatan".',
      '- Jika tidak ada uang terlihat, semua angka = 0 dan jelaskan di "catatan".',
      'Balas HANYA dalam JSON valid dengan struktur persis:',
      '{"100rb":0,"50rb":0,"20rb":0,"10rb":0,"5rb":0,"2rb":0,"1rb":0,"500rp":0,"catatan":""}'
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const geminiResp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inlineData: { mimeType: cleanMime, data: cleanBase64 } }
          ]
        }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json'
        }
      })
    });

    const geminiData = await geminiResp.json().catch(() => ({}));
    if (!geminiResp.ok) {
      const errMsg = geminiData?.error?.message || `Gemini API HTTP ${geminiResp.status}`;
      return res.status(502).json({ ok: false, error: errMsg });
    }

    const rawText = String(
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    ).trim();

    if (!rawText) {
      return res.status(502).json({ ok: false, error: 'AI tidak mengembalikan hasil. Coba foto ulang dengan cahaya lebih terang.' });
    }

    let parsed = {};
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(502).json({ ok: false, error: 'Format hasil AI tidak terbaca. Silakan coba lagi.' });
      }
      parsed = JSON.parse(jsonMatch[0]);
    }

    const counts = {};
    let total = 0;
    let totalPieces = 0;
    for (const [key, value] of Object.entries(DENOM_VALUES)) {
      const qty = sanitizeCount(parsed[key]);
      counts[key] = qty;
      total += qty * value;
      totalPieces += qty;
    }

    return res.status(200).json({
      ok: true,
      counts,
      total,
      totalPieces,
      catatan: String(parsed.catatan || '').trim(),
      model
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Gagal memproses foto uang.' });
  }
}
