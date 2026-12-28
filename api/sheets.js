import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

// Variabili d'ambiente su Vercel (mai nel codice: il repository è pubblico)
//   KAMA_PASSWORD  password di accesso, almeno 12 caratteri
//   SHEETS_URL     indirizzo /exec dello script Google
const COOKIE = 'kama_session';
const DAYS = 30;

const digest = s => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));
// La firma dipende dalla password: cambiarla chiude tutte le sessioni.
const sign = (exp, password) => createHmac('sha256', password).update(`${COOKIE}:${exp}`).digest('hex');

function loggedIn(req, password) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`));
  return !!m && Number(m[1]) > Date.now() && same(m[2], sign(m[1], password));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const { KAMA_PASSWORD: password, SHEETS_URL: url } = process.env;

  // Configurazione incompleta: resta chiuso.
  if (!password || password.length < 12 || !url) {
    res.status(503).json({ error: 'Accesso non configurato' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non consentito' });
    return;
  }

  try {
    let body = null;
    if (req.method === 'POST') {
      try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { body = null; }
      if (!body || typeof body !== 'object') { res.status(400).json({ error: 'Richiesta non valida' }); return; }
    }

    if (body?.action === 'login') {
      if (typeof body.password !== 'string' || !same(body.password, password)) {
        await new Promise(r => setTimeout(r, 1000)); // rallenta i tentativi a raffica
        res.status(401).json({ error: 'Password errata' });
        return;
      }
      const exp = Date.now() + DAYS * 864e5;
      res.setHeader('Set-Cookie', `${COOKIE}=${exp}.${sign(exp, password)}; Path=/api/sheets; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`);
      res.status(200).json({ ok: true });
      return;
    }

    if (!loggedIn(req, password)) { res.status(401).json({ error: 'Accesso richiesto' }); return; }

    if (body) {
      await fetch(`${url}?data=${encodeURIComponent(JSON.stringify(body))}`);
      res.status(200).json({ ok: true });
    } else {
      const response = await fetch(url);
      res.status(200).json(await response.json());
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore di collegamento al foglio' });
  }
}
