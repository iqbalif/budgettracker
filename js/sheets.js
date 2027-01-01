// ============================================
// Budget Tracker — sheets.js
// Google Sheets API layer (UNFORMATTED_VALUE)
// ============================================

const Sheets = (() => {

  function baseUrl() {
    const id = getCfg(CFG.SHEET_ID);
    if (!id) throw new Error('Spreadsheet ID belum diisi.');
    return `https://sheets.googleapis.com/v4/spreadsheets/${id}`;
  }
  function apiKey() { return getCfg(CFG.GOOGLE_KEY); }
  function scriptUrl() { return getCfg(CFG.SCRIPT_URL); }

  async function gGet(range) {
    const url = `${baseUrl()}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&key=${apiKey()}`;
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('Gagal baca data Google Sheets.');
    return (await r.json()).values || [];
  }

  // Kirim perintah tulis ke Apps Script dan BACA jawabannya.
  // Content-Type text/plain = "simple request" (tanpa preflight CORS), sehingga
  // respons JSON { ok, error } dari Apps Script bisa dibaca dan kegagalan tidak lagi diam-diam.
  //
  // Dua jenis kegagalan dibedakan:
  // - Ditolak: Apps Script menjawab { ok: false }. Pasti tidak tersimpan.
  // - Tidak pasti (err.ambiguous): jawabannya hilang atau tidak terbaca. Perintahnya bisa saja
  //   sudah dijalankan, jadi hasilnya harus dicek dulu ke sheet sebelum dianggap gagal.
  const POST_TIMEOUT_MS = 45000;

  async function sendOnce(payload) {
    const url = scriptUrl();
    if (!url) throw new Error('Apps Script URL belum diisi di Pengaturan.');
    if (navigator.onLine === false) throw new Error('Tidak ada koneksi internet. Belum ada yang dikirim.');

    const ambiguous = (msg) => Object.assign(new Error(msg), { ambiguous: true });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), POST_TIMEOUT_MS);
    let text;
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      text = await r.text();
    } catch (e) {
      throw ambiguous('Tidak ada jawaban dari Apps Script.');
    } finally {
      clearTimeout(timer);
    }

    let data;
    try { data = JSON.parse(text); }
    catch (e) { throw ambiguous('Jawaban Apps Script tidak terbaca. Cek URL & deployment Apps Script.'); }

    if (!data || !data.ok) throw new Error((data && data.error) || 'Apps Script menolak permintaan.');
    return data;
  }

  async function scriptPost(payload) {
    try {
      return await sendOnce(payload);
    } catch (e) {
      // upsert & remove aman diulang: hasilnya sama walau dijalankan dua kali
      if (e.ambiguous && (payload.action === 'upsert' || payload.action === 'remove')) return sendOnce(payload);
      throw e;
    }
  }

  // Jalankan perintah; jika jawabannya tidak pasti, cek sheet beberapa kali lewat check().
  // check() mengembalikan true bila perubahan sudah terlihat di sheet.
  async function postConfirmed(payload, check) {
    try {
      return await scriptPost(payload);
    } catch (e) {
      if (!e.ambiguous || !check) throw e;
      let readable = false;
      for (const wait of [0, 1500, 3000, 5000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        try {
          if (await check()) return { ok: true, confirmed: true };
          readable = true;
        } catch (_) { /* sheet belum bisa dibaca, coba lagi */ }
      }
      throw Object.assign(new Error(readable
        ? `${e.message} Perubahannya tidak ditemukan di sheet.`
        : 'Koneksi terputus, hasilnya belum bisa dipastikan. Muat ulang data dulu sebelum mencoba lagi.'), { unconfirmed: true });
    }
  }

  async function readRowById(type, id) {
    const isOut = type === 'out';
    const sheet = isOut ? getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT) : getCfg(CFG.SHEET_IN, DEF_SHEET_IN);
    const rows = await gGet(`${sheet}!A2:${isOut ? 'I' : 'G'}`);
    const i = rows.findIndex((r) => String(r[0] ?? '').trim() === String(id).trim());
    if (i === -1) return null;
    return (isOut ? parsePengeluaran : parsePemasukan)(rows[i], i + 2) || {};
  }

  // ---- TANGGAL KEBAL ERROR ----
  function serialToISO(val) {
    if (!val) return '';
    if (typeof val === 'number') {
      const ms = (val - 25569) * 86400 * 1000;
      return new Date(ms).toISOString().split('T')[0];
    }
    const s = String(val).trim();
    const bulanMap = { 'jan':1,'feb':2,'mar':3,'apr':4,'mei':5,'jun':6,'jul':7,'agu':8,'sep':9,'okt':10,'nov':11,'des':12 };
    if (s.includes('-') && isNaN(Number(s))) {
      const p = s.split('-');
      if (p.length === 3) {
        const bln = bulanMap[p[1].toLowerCase()];
        if (bln) {
          const yr = p[2].length === 2 ? '20' + p[2] : p[2];
          return yr + '-' + String(bln).padStart(2,'0') + '-' + p[0].padStart(2,'0');
        }
      }
    }
    if (s.includes('/')) {
      const p = s.split('/');
      if (p.length === 3) {
        const year = p[2].length === 2 ? '20' + p[2] : p[2];
        return year + '-' + p[1].padStart(2,'0') + '-' + p[0].padStart(2,'0');
      }
    }
    return s;
  }

  // ---- NOMINAL KEBAL ERROR ----
  function parseNominalRobust(val) {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    let s = String(val).replace(/[,.]00$/, '').replace(/[^0-9-]/g, '');
    return parseFloat(s) || 0;
  }

  // ---- FORMAT PREFIX (Apostrof) ----
  function formatTanggalIndonesia(isoDate) {
    const bulan = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
    const [y, m, d] = isoDate.split('-');
    return "'" + parseInt(d) + '-' + bulan[parseInt(m)-1] + '-' + y;
  }

  function makeYearMon(isoDate) {
    const [y, m] = isoDate.split('-');
    return "'" + y + ' ' + m;
  }

  function parsePemasukan(row, rowNum) {
    if (!row || row.length < 4) return null;
    const nominal = parseNominalRobust(row[6]);
    if (!nominal) return null;
    return {
      _row: rowNum, _sheet: 'in', id_transaksi: row[0] || '', type: 'in',
      tanggal: serialToISO(row[1]), yearmon: row[2] || '', kategori: row[3] || '', sub_kategori: row[4] || '', deskripsi: row[5] || '', nominal
    };
  }

  function parsePengeluaran(row, rowNum) {
    if (!row || row.length < 4) return null;
    const nominal = parseNominalRobust(row[6]);
    if (!nominal) return null;
    return {
      _row: rowNum, _sheet: 'out', id_transaksi: row[0] || '', type: 'out',
      tanggal: serialToISO(row[1]), yearmon: row[2] || '', kategori: row[3] || '', sub_kategori: row[4] || '', deskripsi: row[5] || '', nominal,
      urgensi: row[7] || '', utilitas: row[8] || ''
    };
  }

  async function fetchAll() {
    const [rowsIn, rowsOut] = await Promise.all([
      gGet(`${getCfg(CFG.SHEET_IN, DEF_SHEET_IN)}!A2:G`),
      gGet(`${getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT)}!A2:I`),
    ]);
    const ins = rowsIn.map((r, i) => parsePemasukan(r, i + 2)).filter(Boolean);
    const outs = rowsOut.map((r, i) => parsePengeluaran(r, i + 2)).filter(Boolean);
    return [...ins, ...outs].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  }

  const unconfirmedAdds = new Map();

  async function addTransaction(trx) {
    // Transaksi baru dapat ID baru; ID lama hanya dipakai saat mengembalikan transaksi yang dihapus (Urungkan)
    // Jika percobaan sebelumnya dengan isi yang sama belum pasti hasilnya, pakai lagi ID-nya supaya tidak dobel.
    const key = JSON.stringify([trx.type, trx.tanggal, trx.kategori, trx.sub_kategori, trx.deskripsi, trx.nominal]);
    const pendingId = unconfirmedAdds.get(key);
    const id = trx.id_transaksi || pendingId || ((typeof genID === 'function') ? genID() : "TRX-" + new Date().getTime().toString().slice(-6));
    const tglFmt = formatTanggalIndonesia(trx.tanggal);
    const ym = makeYearMon(trx.tanggal);
    const isOut = trx.type === 'out';
    const sheet = isOut ? getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT) : getCfg(CFG.SHEET_IN, DEF_SHEET_IN);
    const values = isOut
      ? [id, tglFmt, ym, trx.kategori, trx.sub_kategori, trx.deskripsi, trx.nominal, trx.urgensi || '', trx.utilitas || '']
      : [id, tglFmt, ym, trx.kategori, trx.sub_kategori, trx.deskripsi, trx.nominal];
    const exists = async () => !!(await readRowById(trx.type, id));
    if (pendingId && await exists()) { unconfirmedAdds.delete(key); return id; }
    try {
      await postConfirmed({ action: 'append', sheet, catSheet: catSheetFor(trx.type), values }, exists);
      unconfirmedAdds.delete(key);
      return id;
    } catch (e) {
      if (e.unconfirmed) unconfirmedAdds.set(key, id);
      throw e;
    }
  }

  async function updateTransaction(trx) {
    const tglFmt = formatTanggalIndonesia(trx.tanggal);
    const ym = makeYearMon(trx.tanggal);
    const isOut = trx.type === 'out';
    const sheet = isOut ? getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT) : getCfg(CFG.SHEET_IN, DEF_SHEET_IN);
    const values = isOut
      ? [trx.id_transaksi, tglFmt, ym, trx.kategori, trx.sub_kategori, trx.deskripsi, trx.nominal, trx.urgensi || '', trx.utilitas || '']
      : [trx.id_transaksi, tglFmt, ym, trx.kategori, trx.sub_kategori, trx.deskripsi, trx.nominal];
    const fields = ['tanggal', 'kategori', 'sub_kategori', 'deskripsi', 'nominal', ...(isOut ? ['urgensi', 'utilitas'] : [])];
    const applied = async () => {
      const row = await readRowById(trx.type, trx.id_transaksi);
      return !!row && fields.every((f) => String(row[f] ?? '').trim() === String(trx[f] ?? '').trim());
    };
    await postConfirmed({ action: 'update', sheet, catSheet: catSheetFor(trx.type), row: trx._row, id: trx.id_transaksi || '', values }, trx.id_transaksi ? applied : null);
  }

  async function deleteTransaction(trx) {
    const sheet = trx.type === 'in' ? getCfg(CFG.SHEET_IN, DEF_SHEET_IN) : getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT);
    const id = trx.id_transaksi || '';
    const gone = async () => !(await readRowById(trx.type, id));
    try {
      return await postConfirmed({ action: 'delete', sheet, row: trx._row, id }, id ? gone : null);
    } catch (e) {
      // Barisnya memang sudah tidak ada: tujuannya tercapai, bukan kegagalan
      if (id && /tidak ditemukan/i.test(e.message) && !e.unconfirmed) return { ok: true, already: true };
      throw e;
    }
  }

  // ---- FUNGSI TARIK KATEGORI OTOMATIS ----
  // Sheet daftar kategori untuk tipe transaksi
  function catSheetFor(type) { return type === 'out' ? 'Kategori Out' : 'Kategori In'; }

  // Tambah kategori baru (isNew = true, beserta sub pertamanya) atau sub baru di kategori yang ada.
  // Apps Script menyisipkan barisnya di dalam daftar agar dropdown di spreadsheet ikut melebar.
  async function addCategory({ type, kategori, sub, isNew }) {
    const trxSheet = type === 'out' ? getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT) : getCfg(CFG.SHEET_IN, DEF_SHEET_IN);
    const added = async () => ((await fetchCategories())[type][kategori] || []).includes(sub);
    return postConfirmed({ action: 'add_category', sheet: catSheetFor(type), trxSheet, kategori, sub, isNew: !!isNew }, added);
  }

  async function fetchCategories() {
    const [rowsIn, rowsOut] = await Promise.all([
      gGet('Kategori In!A2:B'),
      gGet('Kategori Out!A2:B')
    ]);

    function parseToMap(rows) {
      const map = {};
      rows.forEach(row => {
        const kat = (row[0] || '').toString().trim();
        const sub = (row[1] || '').toString().trim();
        if (!kat) return; // Abaikan baris kosong
        if (!map[kat]) map[kat] = [];
        if (sub && !map[kat].includes(sub)) map[kat].push(sub);
      });
      return map;
    }

    return {
      in: parseToMap(rowsIn),
      out: parseToMap(rowsOut)
    };
  }

  return { fetchAll, addTransaction, updateTransaction, deleteTransaction, fetchCategories, addCategory, post: scriptPost };
})();