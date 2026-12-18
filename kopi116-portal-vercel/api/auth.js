import crypto from 'crypto';

const STAFF_USERS = {
  nico: { id: 'nico', nama: 'Nico', role: 'staff' },
  rere: { id: 'rere', nama: 'Rere', role: 'staff' },
  akbar: { id: 'akbar', nama: 'Akbar', role: 'staff' },
  sadam: { id: 'sadam', nama: 'Sadam', role: 'admin' }
};

function getSessionSecret() {
  return String(
    process.env.SESSION_SECRET ||
    process.env.GOOGLE_PRIVATE_KEY?.slice(0, 64) ||
    'kopi116-dev-secret-change-in-vercel'
  ).trim();
}

export function signSessionToken(payload) {
  const secret = getSessionSecret();
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(authHeader) {
  const raw = String(authHeader || '').trim();
  const match = raw.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const parts = match[1].split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const secret = getSessionSecret();
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload || !payload.id || !payload.role || !payload.exp) return null;
    if (Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Gunakan metode POST' });
  }

  try {
    const { userId, pin } = req.body || {};
    const user = STAFF_USERS[String(userId || '').toLowerCase().trim()];
    if (!user) {
      return res.status(400).json({ ok: false, error: 'Akun tidak ditemukan' });
    }
    const cleanPin = String(pin || '').trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return res.status(400).json({ ok: false, error: 'PIN harus 4 digit angka' });
    }

    const expectedPin = user.role === 'admin'
      ? String(process.env.PIN_ADMIN || '1160').trim()
      : String(process.env.PIN_STAFF || '1234').trim();

    if (!safeEqual(cleanPin, expectedPin)) {
      return res.status(401).json({ ok: false, error: 'PIN salah' });
    }

    const exp = Date.now() + 12 * 60 * 60 * 1000; // 12 jam
    const token = signSessionToken({
      id: user.id,
      nama: user.nama,
      role: user.role,
      exp
    });

    return res.status(200).json({ ok: true, token, user, exp });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
