async function redis(cmd) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error('redis');
  return (await r.json()).result;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST saja' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY belum diisi di Vercel' });
  const { pair, tf, style, method, image, question, last, chat, history, cek } = req.body || {};
  const daftar = (process.env.KODE_AKSES || '').trim();
  if (daftar) {
    const kode = String(req.headers['x-kode'] || '').trim();
    const cocok = daftar.split(',').map(x => x.trim().split(':')).find(([k, sampai]) =>
      k && k === kode && Date.now() < Date.parse(sampai + 'T23:59:59+07:00'));
    if (!cocok) return res.status(401).json({ error: 'Kode akses salah atau habis' });
    if (cocok[2] !== 'bebas') {
      const id = String(req.headers['x-perangkat'] || '').slice(0, 64);
      if (!id) return res.status(401).json({ error: 'Perangkat tidak dikenali, muat ulang aplikasi' });
      try {
        const slot = (id.startsWith('mt5-') ? 'mt5:' : 'perangkat:') + kode;
        await redis(['SET', slot, id, 'NX']);
        if (await redis(['GET', slot]) !== id)
          return res.status(401).json({ error: 'Kode ini sudah dipakai di perangkat lain' });
      } catch {
        return res.status(401).json({ error: 'Database belum tersambung, hubungi penjual' });
      }
    }
  }
  if (cek) return res.json({ ok: true });
  if (!chat && !image) return res.status(400).json({ error: 'Unggah screenshot grafik dulu' });
  let prompt = `Kamu RaszzzTrade.AI. Analisis screenshot grafik. Pair ${pair}, timeframe ${tf}, gaya ${style}, metode ${method}.
Jika bukan grafik atau tidak cocok dengan pair, isi sinyal "" dan jelaskan.
${question ? `Sinyal sebelumnya: ${JSON.stringify(last)}. Pertanyaan: ${String(question).slice(0, 300)}. Jawab di alasan.` : ''}
Isi juga tren, momentum, support, resistance hanya dari yang terlihat di chart (string singkat, atau "-").
Balas JSON: {"tren":"","momentum":"","support":"","resistance":"","sinyal":"BUY"|"SELL"|"","alasan":"bahasa Indonesia, apa dan mengapa, maks 90 kata","hargaUSD":harga terakhir yang terbaca di chart atau null,"entry":angka atau null,"sl":angka atau null,"tp":angka atau null,"waktu":"syarat kapan harus entry, maks 30 kata"}
Entry, sl, tp harus berdasarkan level yang terlihat di chart. Jika skala harga tidak terbaca, isi null. BUY: sl<entry<tp. SELL: tp<entry<sl.`;
  if (chat) prompt = `Kamu asisten AI serbaguna bernama RaszzzTrade.AI. Jawab jujur dalam bahasa Indonesia, ringkas. Jangan menjanjikan profit.
Riwayat: ${JSON.stringify(history || []).slice(0, 3000)}
Pertanyaan: ${String(question).slice(0, 1000)}
${image ? 'Ada foto terlampir, jawab berdasarkan foto itu.' : ''}
Balas JSON: {"jawaban":"..."}`;
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, ...(chat && !image ? [] : [{ inline_data: { mime_type: image.startsWith('iVBOR') ? 'image/png' : 'image/jpeg', data: image } }])] }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });
    if (!r.ok) return res.status(r.status).json({ error: r.status === 429 ? 'Kuota AI habis, coba lagi nanti' : 'Layanan AI error ' + r.status });
    const j = await r.json();
    const out = JSON.parse(j.candidates[0].content.parts.map(p => p.text || '').join(''));
    if (chat) return res.json(out);
    const { entry: e, sl, tp } = out;
    const urut = out.sinyal === 'BUY' ? sl < e && e < tp : out.sinyal === 'SELL' ? tp < e && e < sl : false;
    if (!urut || [e, sl, tp].some(n => typeof n !== 'number')) out.entry = out.sl = out.tp = null;
    try {
      const fx = await (await fetch('https://open.er-api.com/v6/latest/USD')).json();
      out.kursIDR = fx.rates.IDR;
    } catch { out.kursIDR = null; }
    res.json(out);
  } catch {
    res.status(500).json({ error: 'Analisis gagal, coba lagi' });
  }
};
