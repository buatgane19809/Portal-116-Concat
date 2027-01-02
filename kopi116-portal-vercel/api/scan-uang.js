import { verifySessionToken } from './auth.js';

export const config = {
  maxDuration: 60
};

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

const DENOM_LABELS = {
  '100rb': '100 rb',
  '50rb': '50 rb',
  '20rb': '20 rb',
  '10rb': '10 rb',
  '5rb': '5 rb',
  '2rb': '2 rb',
  '1rb': '1 rb',
  '500rp': '500 rp'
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

    const model = String(process.env.GEMINI_MODEL || 'gemini-helium').trim();
    const isNewGen = /helium|neon|argon|carbon|gemini-3|gemini-4/i.test(model);

    const prompt = [
      'Hitung setiap pecahan uang tunai Rupiah Indonesia yang terlihat di foto ini.',
      'Kunci valid: "100rb" (Rp100.000 merah), "50rb" (Rp50.000 biru), "20rb" (Rp20.000 hijau), "10rb" (Rp10.000 ungu), "5rb" (Rp5.000 cokelat), "2rb" (Rp2.000 abu-abu), "1rb" (Rp1.000 kuning-hijau/koin), "500rp" (koin Rp500).',
      'Jangan hitung objek non-uang (kemasan, gelas, meja, tangan). Jangan hitung ganda lembar yang sama.',
      'Sertakan daftar "detections" dengan koordinat box ternormalisasi [ymin, xmin, ymax, xmax] skala 0-1000.',
      'Balas HANYA JSON valid dengan format:',
      '{"counts":{"100rb":0,"50rb":0,"20rb":0,"10rb":0,"5rb":0,"2rb":0,"1rb":0,"500rp":0},"detections":[{"denom":"50rb","box":[100,200,400,600],"uncertain":false}],"catatan":""}'
    ].join('\n');

    const generationConfig = {
      responseMimeType: 'application/json'
    };
    if (isNewGen) {
      // Gunakan thinking MINIMAL agar respon sangat cepat & tidak terkena HTTP 504 timeout
      generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
    } else if (/2\.5-flash/i.test(model)) {
      generationConfig.temperature = 0;
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    } else {
      generationConfig.temperature = 0;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);

    let geminiResp;
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      geminiResp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inlineData: { mimeType: cleanMime, data: cleanBase64 } }
            ]
          }],
          generationConfig
        })
      });
    } finally {
      clearTimeout(timer);
    }

    const geminiData = await geminiResp.json().catch(() => ({}));
    if (!geminiResp.ok) {
      const errMsg = geminiData?.error?.message || `Gemini API HTTP ${geminiResp.status}`;
      return res.status(502).json({ ok: false, error: errMsg });
    }

    const rawText = String(
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    ).trim();

    if (!rawText) {
      return res.status(502).json({ ok: false, error: 'AI tidak mengembalikan hasil. Coba foto ulang lebih dekat & terang.' });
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

    const srcCounts = parsed.counts && typeof parsed.counts === 'object' ? parsed.counts : parsed;
    const counts = {};
    let total = 0;
    let totalPieces = 0;
    for (const [key, value] of Object.entries(DENOM_VALUES)) {
      const qty = sanitizeCount(srcCounts[key]);
      counts[key] = qty;
      total += qty * value;
      totalPieces += qty;
    }

    const detections = Array.isArray(parsed.detections)
      ? parsed.detections
          .filter(d => d && DENOM_VALUES[d.denom] && Array.isArray(d.box) && d.box.length === 4)
          .slice(0, 80)
          .map(d => ({
            denom: d.denom,
            label: `1 × ${DENOM_LABELS[d.denom]}${d.uncertain ? ' ?' : ''}`,
            box: d.box.map(n => Math.max(0, Math.min(1000, Number(n) || 0))),
            uncertain: Boolean(d.uncertain)
          }))
      : [];

    return res.status(200).json({
      ok: true,
      counts,
      detections,
      total,
      totalPieces,
      catatan: String(parsed.catatan || '').trim(),
      model
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      return res.status(504).json({ ok: false, error: 'Proses AI terlalu lama (timeout). Coba foto ulang lebih dekat.' });
    }
    return res.status(500).json({ ok: false, error: err.message || 'Gagal memproses foto uang.' });
  }
}
