module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST saja' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY belum diisi di Vercel' });
  const { pair, tf, style, method, image, question, last } = req.body || {};
  if (!image) return res.status(400).json({ error: 'Unggah screenshot grafik dulu' });
  const prompt = `Kamu RaszzzTrade.AI. Analisis screenshot grafik. Pair ${pair}, timeframe ${tf}, gaya ${style}, metode ${method}.
Jika bukan grafik atau tidak cocok dengan pair, isi sinyal "" dan jelaskan.
${question ? `Sinyal sebelumnya: ${JSON.stringify(last)}. Pertanyaan: ${String(question).slice(0, 300)}. Jawab di alasan.` : ''}
Balas JSON: {"sinyal":"BUY"|"SELL"|"","alasan":"bahasa Indonesia, apa dan mengapa, maks 90 kata","hargaUSD":angka harga terakhir yang terbaca di chart atau null}`;
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: image } }] }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });
    if (!r.ok) return res.status(r.status).json({ error: r.status === 429 ? 'Kuota AI habis, coba lagi nanti' : 'Layanan AI error ' + r.status });
    const j = await r.json();
    const out = JSON.parse(j.candidates[0].content.parts.map(p => p.text || '').join(''));
    try {
      const fx = await (await fetch('https://open.er-api.com/v6/latest/USD')).json();
      out.kursIDR = fx.rates.IDR;
    } catch { out.kursIDR = null; }
    res.json(out);
  } catch {
    res.status(500).json({ error: 'Analisis gagal, coba lagi' });
  }
};
