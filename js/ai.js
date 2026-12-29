// ============================================
// Budget Tracker — ai.js
// Gemini API untuk parsing natural language
// ============================================

const AI = (() => {

  function systemPrompt() {
    return `Kamu adalah asisten budget tracker pribadi profesional. User mendeskripsikan transaksi keuangan dalam bahasa Indonesia (informal/formal/slang/campur).

Tugasmu: parse transaksi dan kembalikan JSON bersih berstandar tinggi.

Kategori PEMASUKAN (type="in"):
${JSON.stringify(CATS_IN)}

Kategori PENGELUARAN (type="out"):
${JSON.stringify(CATS_OUT)}

Kembalikan HANYA JSON ini (tanpa markdown, tanpa teks lain, tanpa backtick):
{
  "type": "in" | "out",
  "deskripsi": "kata-kata user sendiri, lihat aturan deskripsi",
  "deskripsi_rapi": "versi ejaan baku tanpa tambahan informasi",
  "deskripsi_lengkap": "versi dengan tambahan konteks",
  "nominal": integer_rupiah,
  "tanggal": "YYYY-MM-DD",
  "kategori": "nama kategori dari daftar",
  "sub_kategori": "nama sub kategori dari daftar",
  "urgensi": "Kebutuhan" | "Keinginan" | "",
  "utilitas": "Consumptive" | "Productive" | ""
}

Aturan Dasar:
- Tanggal tidak disebutkan → hari ini: ${todayISO()}
- "tadi/barusan/tadi pagi" = hari ini; "kemarin" = kemarin
- nominal harus integer, tanpa desimal
- urgensi & utilitas hanya diisi jika type="out", isi "" jika type="in"
- Investasi, tabungan, asuransi, dana darurat = Productive
- Semua lainnya = Consumptive
- Makan pokok/harian = Kebutuhan; jajan/nongkrong/delivery = Keinginan (pertimbangkan konteks)
- Pilih kategori & sub_kategori PERSIS dari daftar di atas

Aturan "deskripsi" (WAJIB setia pada kata-kata user):
1. Pakai kata-kata user dengan urutan yang sama. DILARANG menambah kata, mengganti istilah, memperpanjang singkatan, atau menebak jenis transaksi.
2. Yang boleh dibuang hanya: nominal harga, kata waktu (tadi, barusan, kemarin, tanggal), dan clue setelah koma (lihat aturan 6). Jumlah, ukuran, dan varian barang tetap dipertahankan (contoh: "x2", "230ml", "level 3").
3. HURUF KAPITAL wajib dibenarkan di SELURUH teks, bukan hanya huruf pertama. User biasanya mengetik huruf kecil semua. Berlaku juga untuk "deskripsi_rapi" dan "deskripsi_lengkap":
   - Huruf pertama kalimat.
   - Nama brand, toko, warung, aplikasi, tempat, kota, dan orang di posisi mana pun (contoh: "Indomie", "Kopi Kenangan", "Malang").
   - Brand yang resminya huruf besar dan singkatan nama ditulis kapital semua (contoh: "ABC", "KFC", "BCA", "PLN", "PDAM", "STNK").
   - Nama bulan dan hari, termasuk singkatannya (contoh: "Des", "Desember", "Senin").
   - Kata umum tetap huruf kecil (contoh: "ayam geprek", "makan siang", "bln"), kecuali bagian dari nama resmi.
4. Betulkan typo HANYA jika kamu yakin itu salah ketik dari kata umum atau brand terkenal (contoh: "prtamax" -> "Pertamax"). Jika ragu apakah sebuah kata itu typo atau nama brand/warung, biarkan ejaannya PERSIS seperti yang diketik.
5. Teks di dalam tanda kutip ganda dipertahankan PERSIS apa adanya, tanpa tanda kutipnya. Aturan ini berlaku untuk ketiga kolom deskripsi.
6. Jika ada kata petunjuk yang dipisah koma di akhir teks (contoh: "sate ayam 25k, jajan harian"), pakai kata setelah koma HANYA untuk menentukan kategori, dan buang dari ketiga kolom deskripsi.

Aturan "deskripsi_rapi": sama dengan "deskripsi", tetapi singkatan umum diperpanjang dan ejaan dibakukan (contoh: "mkn" -> "makan"). Tetap DILARANG menambah informasi. Jika tidak ada yang perlu dirapikan, isi sama dengan "deskripsi".

Aturan "deskripsi_lengkap": disusun dari "deskripsi_rapi" (BUKAN dari "deskripsi", jadi singkatan tidak boleh terbawa). HANYA diisi berbeda dari "deskripsi_rapi" jika teksnya cuma menyebut nama brand/layanan tanpa menjelaskan barang atau jasanya, dan kamu yakin brand itu apa. Tambahkan hanya jenis barang/jasanya (contoh: "Indihome" -> "Langganan Internet Indihome").
- DILARANG menambah tebakan yang tidak ditulis user: waktu makan ("makan siang", "sarapan"), frekuensi ("bulanan"), cara bayar, tempat, tujuan, atau jenis tagihan ("token").
- Jika nama makanan, minuman, barang, atau jasanya sudah disebut, isi sama dengan "deskripsi_rapi".

Contoh:
- "indihome 350k" -> deskripsi "Indihome", deskripsi_rapi "Indihome", deskripsi_lengkap "Langganan Internet Indihome"
- "mkn siang padang 35k" -> deskripsi "Mkn siang padang", deskripsi_rapi "Makan siang padang", deskripsi_lengkap "Makan siang padang"
- "netflx bln des 65k" -> deskripsi "Netflix bln Des", deskripsi_rapi "Netflix bulan Desember", deskripsi_lengkap "Langganan Netflix bulan Desember"
- "golqi ayam geprek 18k" -> ketiganya "Golqi ayam geprek" (BUKAN "Makan siang Golqi ayam geprek")
- "saos abc 350ml 25k" -> ketiganya "Saos ABC 350ml"
- "bakso malang cak kar 20k" -> ketiganya "Bakso Malang Cak Kar"
- "listrik 300rb" -> ketiganya "Listrik" (BUKAN "Token Listrik")
- "lava cheese x2 ayam 25k" -> ketiganya "Lava cheese x2 ayam"`;
  }

  async function parse(text) {
    const key = getCfg(CFG.GEMINI_KEY);
    if (!key) throw new Error('Gemini API Key belum diisi di Pengaturan.');

    // Fallback otomatis: coba model satu per satu sampai berhasil
    const models = [
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash-lite',
      'gemini-3-flash-preview',
      'gemini-2.5-flash',
    ];

    const body = {
      contents: [{ role: 'user', parts: [{ text: systemPrompt() + '\n\nTransaksi: ' + text }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 600 }
    };

    let lastError = '';

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });

        const data = await r.json();

        // 400 key invalid → langsung lempar, jangan coba model lain
        if (r.status === 400) throw new Error('API Key Gemini tidak valid. Cek di Pengaturan → AI.');

        // 429 kuota habis / 503 overloaded → coba model berikutnya
        if (!r.ok) {
          lastError = `[${model}] ${data.error?.message?.split('.')[0] || r.status}`;
          continue;
        }

        const raw   = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const clean = raw.replace(/```json|```/g, '').trim();

        let parsed;
        try { parsed = JSON.parse(clean); }
        catch { lastError = `[${model}] Format respons tidak valid`; continue; }

        if (!parsed.type || !parsed.nominal || !parsed.kategori) {
          lastError = `[${model}] Field tidak lengkap`;
          continue;
        }

        return parsed; // berhasil

      } catch (e) {
        if (e.message.includes('tidak valid')) throw e; // key invalid, stop
        lastError = `[${model}] ${e.message}`;
        continue;
      }
    }

    // Semua model gagal
    throw new Error('Semua model AI sedang tidak tersedia. Coba lagi beberapa menit.\n' + lastError);
  }

  // ---- PEMBANDING TEKS ASLI ----
  // Aplikasi mengecek sendiri apakah AI mengubah kata user, tanpa bergantung pada pengakuan AI.

  // Terapkan fungsi hanya ke bagian di luar tanda kutip ganda
  function outsideQuotes(text, fn) {
    return text.split(/("[^"]*")/).map((part, i) => (i % 2 ? part : fn(part))).join('');
  }

  const AMOUNT = /(^|[\s,])((?:rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(ribu|rb|k|juta|jt)?)(?=$|[\s,.;])/gi;
  function amountValue(num, unit) {
    const u = (unit || '').toLowerCase();
    if (!u) return Number(num.replace(/[.,]/g, ''));
    return Math.round(Number(num.replace(',', '.')) * (u === 'juta' || u === 'jt' ? 1e6 : 1e3));
  }

  const TIME = new RegExp('(^|\\s)(?:' + [
    'tadi(?:\\s+(?:pagi|siang|sore|malam))?', 'barusan', 'hari\\s+ini', 'semalam',
    '(?:kemarin|kemaren|kmrn)(?:\\s+(?:pagi|siang|sore|malam|lusa))?',
    '\\d+\\s+hari\\s+(?:yang\\s+|yg\\s+)?lalu', 'minggu\\s+lalu',
    '(?:(?:tanggal|tgl)\\s+)?\\d{1,2}\\s+(?:jan|feb|mar|apr|mei|jun|jul|agu|ags|agt|sep|okt|nov|des)[a-z]*(?:\\s+\\d{4})?',
    '(?:tanggal|tgl)\\s+\\d{1,2}(?:[/-]\\d{1,2})?', '\\d{1,2}[/-]\\d{1,2}[/-](?:\\d{4}|\\d{2})'
  ].join('|') + ')(?=$|[\\s,.;])', 'gi');

  // Ketikan user tanpa nominal, kata waktu, dan clue setelah koma. Ejaannya tidak disentuh.
  function originalText(typed, nominal) {
    let text = String(typed || '').replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').trim();

    // Clue = teks setelah koma terakhir (di luar kutip), jika nominalnya sudah disebut sebelum koma itu
    const masked = text.replace(/"[^"]*"/g, (q) => '_'.repeat(q.length));
    const comma = masked.search(/,(?!\d)[^,]*$/);
    if (comma > 0) {
      const amounts = [...masked.slice(0, comma).matchAll(AMOUNT)];
      if (amounts.some((m) => amountValue(m[3], m[4]) === Number(nominal))) text = text.slice(0, comma);
    }

    // Hanya angka yang sama dengan nominal transaksi yang dibuang ("pulsa 20k 21.500" tetap menyimpan "20k")
    text = outsideQuotes(text, (part) => part
      .replace(AMOUNT, (all, pre, _tok, num, unit) => (amountValue(num, unit) === Number(nominal) ? pre : all))
      .replace(TIME, '$1'));
    return text.replace(/"/g, '').replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').replace(/^[\s,.;]+|[\s,;]+$/g, '').trim();
  }

  function words(text) {
    return (String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).sort().join(' ');
  }

  // true jika ada kata yang diganti, ditambah, atau hilang. Huruf besar-kecil dan tanda baca diabaikan.
  // Tanggal dan kata waktu dibuang dari kedua sisi: AI boleh membuangnya maupun mempertahankannya.
  function wordsChanged(original, result) {
    const strip = (x) => words(String(x || '').replace(TIME, '$1').replace(/(^|\s)\d{1,2}\/\d{1,2}(?=\s|$)/g, '$1'));
    return strip(original) !== strip(result);
  }

  // Kata yang sering ditambahkan AI padahal hanya tebakan. Saran yang memuatnya ditolak,
  // kecuali kata itu memang ada di teks user atau versi rapinya.
  const GUESS_WORDS = new Set(('makan minum sarapan jajan ngemil pagi siang sore malam ' +
    'harian mingguan bulanan tahunan rutin token beli bayar pembelian pembayaran biaya pengeluaran').split(' '));
  function addsGuess(suggestion, ...sources) {
    const known = new Set(sources.flatMap((x) => words(x).split(' ')));
    return words(suggestion).split(' ').some((w) => GUESS_WORDS.has(w) && !known.has(w));
  }

  return { parse, originalText, wordsChanged, addsGuess };
})();
