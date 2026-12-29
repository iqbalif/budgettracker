// ============================================
// BUDGET TRACKER - PWA BACKEND (WEB APP ONLY)
// ============================================
// Salin seluruh isi file ini ke editor Apps Script (Extensions → Apps Script dari
// dalam spreadsheet-mu), lalu deploy ulang (lihat README → "Cara Deploy").
//
// Tidak ada yang perlu diisi: script yang dibuat dari dalam spreadsheet otomatis
// memakai spreadsheet itu. Isi SPREADSHEET_ID hanya jika script-mu berdiri sendiri
// (dibuat dari script.google.com, bukan dari menu Extensions).

var SPREADSHEET_ID = "";

function getSpreadsheet() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Script tidak terikat ke spreadsheet. Isi SPREADSHEET_ID di Code.gs.");
  return ss;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  // Tunggu sampai 15 detik: dua simpan yang berdekatan mengantre, bukan langsung gagal
  if (!lock.tryLock(15000)) {
    return jsonOut({ ok: false, error: "Sistem sibuk, coba lagi" });
  }

  try {
    var contents;
    try {
      contents = JSON.parse(e.postData.contents);
    } catch (err) {
      return jsonOut({ ok: false, error: "Format data tidak valid" });
    }

    if (contents.action) {
      return handleWebAppRequest(contents);
    }
    return jsonOut({ ok: false, error: "Aksi tidak dikenali" });

  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

function handleWebAppRequest(data) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(data.sheet);
    if (!sheet) throw new Error("Sheet tidak ditemukan: " + data.sheet);

    if (data.action === "append") {
      // Cari baris kosong pertama pada kolom B (Tanggal), tulis di sana
      var firstEmptyRow = findFirstEmptyRowByColumn(sheet, 2);
      var sumberA = sumberKategoriUntuk_(sheet, data);
      lepasDropdownSub_(sheet, sumberA, firstEmptyRow);
      sheet.getRange(firstEmptyRow, 1, 1, data.values.length).setValues([data.values]);
      segarkanDropdownBarisAman_(sheet, sumberA, [firstEmptyRow]);
      return jsonOut({ ok: true, row: firstEmptyRow });

    } else if (data.action === "update") {
      var rowU = resolveRow(sheet, data);
      var sumberU = sumberKategoriUntuk_(sheet, data);
      lepasDropdownSub_(sheet, sumberU, rowU);
      sheet.getRange(rowU, 1, 1, data.values.length).setValues([data.values]);
      segarkanDropdownBarisAman_(sheet, sumberU, [rowU]);
      return jsonOut({ ok: true, row: rowU });

    } else if (data.action === "delete") {
      // clearContent (bukan deleteRow) agar nomor baris data lain tidak bergeser
      var rowD = resolveRow(sheet, data);
      sheet.getRange(rowD, 1, 1, sheet.getLastColumn()).clearContent();
      return jsonOut({ ok: true, row: rowD });

    } else if (data.action === "add_category") {
      // Tambah kategori baru (dengan sub pertamanya) atau sub baru di kategori yang ada.
      // "sheet" = sheet kategori (Kategori Out / Kategori In), "trxSheet" = sheet transaksinya.
      var hasil = tambahKategori_(sheet, data);
      try {
        var trxSheet = data.trxSheet ? ss.getSheetByName(data.trxSheet) : null;
        if (trxSheet) segarkanDropdownKategori_(trxSheet, sheet.getName(), hasil.kategori);
      } catch (errDrop) {
        hasil.warning = "Kategori tersimpan, tapi dropdown di sheet transaksi belum diperbarui: " + errDrop.message;
      }
      hasil.ok = true;
      return jsonOut(hasil);

    } else if (data.action === "upsert") {
      // Budgeting & Pengingat: simpan SATU baris berdasarkan ID (kolom A).
      // Ada → ditimpa, belum ada → ditambahkan. Baris lain tidak disentuh.
      var upId = String(data.id || "").trim();
      if (!upId) throw new Error("ID kosong");
      var found = findRowsById(sheet, upId);
      var rowUp = found.length ? found[0] : Math.max(sheet.getLastRow(), 1) + 1;
      sheet.getRange(rowUp, 1, 1, data.values.length).setValues([data.values]);
      return jsonOut({ ok: true, row: rowUp });

    } else if (data.action === "remove") {
      // Budgeting & Pengingat: hapus baris dengan ID tersebut (jika ada)
      var rmId = String(data.id || "").trim();
      if (!rmId) throw new Error("ID kosong");
      var rowsRm = findRowsById(sheet, rmId);
      for (var k = rowsRm.length - 1; k >= 0; k--) sheet.deleteRow(rowsRm[k]);
      return jsonOut({ ok: true, removed: rowsRm.length });

    } else if (data.action === "overwrite_all") {
      // Tidak lagi dipakai aplikasi versi terbaru; dipertahankan untuk aplikasi versi lama
      var lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
      }
      if (data.values && data.values.length > 0) {
        sheet.getRange(2, 1, data.values.length, data.values[0].length).setValues(data.values);
      }
      return jsonOut({ ok: true });

    } else {
      throw new Error("Action tidak valid: " + data.action);
    }
  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  }
}

// Tentukan baris yang akan di-edit/hapus.
// - Jika aplikasi mengirim ID transaksi: cari barisnya di kolom A. Nomor baris dari
//   aplikasi hanya dipakai sebagai petunjuk, jadi cache yang usang di perangkat lain
//   tidak bisa lagi membuat edit/hapus mengenai transaksi yang salah.
// - Jika ID kosong (baris lama tanpa ID, atau aplikasi versi lama): pakai nomor baris.
function resolveRow(sheet, data) {
  var id = (data.id === undefined || data.id === null) ? "" : String(data.id).trim();
  var hintRow = parseInt(data.row, 10);

  if (!id) {
    if (!hintRow || hintRow < 2) throw new Error("Nomor baris tidak valid");
    return hintRow;
  }

  var matches = findRowsById(sheet, id);

  if (matches.length === 0) {
    throw new Error("Transaksi tidak ditemukan, mungkin sudah dihapus dari perangkat lain. Muat ulang data.");
  }
  // Jika ID kebetulan ganda, pilih baris yang sama dengan petunjuk dari aplikasi
  if (matches.indexOf(hintRow) !== -1) return hintRow;
  if (matches.length > 1) {
    throw new Error("ID transaksi ganda di sheet (" + id + "). Muat ulang data lalu coba lagi.");
  }
  return matches[0];
}

// Semua nomor baris (mulai baris 2) yang kolom A-nya sama dengan id
function findRowsById(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  var rows = [];
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) rows.push(i + 2);
  }
  return rows;
}

function findFirstEmptyRowByColumn(sheet, colIndex) {
  var range = sheet.getRange(1, colIndex, sheet.getLastRow() || 1, 1);
  var values = range.getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === "" || values[i][0] === null) return i + 1;
  }
  return values.length + 1;
}

function doGet(e) {
  var action = e.parameter.action;
  var ss;
  try { ss = getSpreadsheet(); } catch (err) { return jsonOut({ ok: false, error: err.message }); }

  // Ambil aturan budgeting
  if (action === "get_rules") {
    try {
      var data = ss.getSheetByName("BudgetRules").getDataRange().getValues();
      return jsonOut({ ok: true, data: data });
    } catch (err) {
      return jsonOut({ ok: false, error: err.message });
    }
  }

  // Ambil konfigurasi pengingat tagihan
  if (action === "get_reminders") {
    try {
      var dataR = ss.getSheetByName("Reminders").getDataRange().getValues();
      return jsonOut({ ok: true, data: dataR });
    } catch (err) {
      return jsonOut({ ok: false, error: err.message });
    }
  }

  return ContentService.createTextOutput("Budget Tracker Backend is Active.")
    .setMimeType(ContentService.MimeType.TEXT);
}

// ============================================
// DROPDOWN SUB KATEGORI MENGIKUTI KATEGORI
// Berjalan otomatis setiap kali kolom Kategori (D) diubah langsung di spreadsheet.
// Daftar sub dibaca dari sheet Kategori Out / Kategori In, jadi tidak perlu named range.
// Tidak perlu deploy ulang: onEdit dipanggil oleh spreadsheet, bukan oleh aplikasi.
// ============================================

var SUMBER_KATEGORI = { "Pengeluaran": "Kategori Out", "Pemasukan": "Kategori In" };
var KOLOM_KATEGORI = 4; // D
var KOLOM_SUB = 5;      // E

function onEdit(e) {
  var sheet = e.range.getSheet();
  var sumber = SUMBER_KATEGORI[sheet.getName()];
  if (!sumber) return;
  // Hanya jalan kalau yang diedit mencakup kolom D
  if (e.range.getColumn() > KOLOM_KATEGORI || e.range.getLastColumn() < KOLOM_KATEGORI) return;

  var awal = Math.max(e.range.getRow(), 2);
  var akhir = e.range.getLastRow();
  if (akhir < awal) return;
  aturDropdownSub_(sheet, sumber, awal, akhir - awal + 1);
}

// Untuk menerapkan dropdown tersaring ke semua baris yang sudah ada, pakai menu
// "Budget Tracker → Segarkan dropdown sub" (fungsi segarkanDropdownSubSemua di bawah).
// Fungsi lama terapkanDropdownSubSemua dihapus karena ikut mengosongkan sub transaksi lama
// yang namanya tidak ada di daftar kategorinya.

function aturDropdownSub_(sheet, namaSumber, barisAwal, jumlah) {
  var sumber = sheet.getParent().getSheetByName(namaSumber);
  var data = sumber.getRange(2, 1, Math.max(sumber.getLastRow() - 1, 1), 2).getValues();

  // Kelompokkan sub per kategori
  var subPer = {};
  data.forEach(function (r) {
    var kat = String(r[0]).trim(), sub = String(r[1]).trim();
    if (!kat || !sub) return;
    (subPer[kat] = subPer[kat] || []).push(sub);
  });

  var kategori = sheet.getRange(barisAwal, KOLOM_KATEGORI, jumlah, 1).getValues();
  var selSub = sheet.getRange(barisAwal, KOLOM_SUB, jumlah, 1);
  var nilaiSub = selSub.getValues();
  var aturan = [];

  for (var i = 0; i < jumlah; i++) {
    var subs = subPer[String(kategori[i][0]).trim()];
    if (!subs) { aturan.push([null]); continue; } // kategori kosong / tidak dikenal: tanpa dropdown
    aturan.push([SpreadsheetApp.newDataValidation().requireValueInList(subs, true).setAllowInvalid(false).build()]);
    // Kosongkan sub lama kalau bukan milik kategori yang baru dipilih
    if (nilaiSub[i][0] !== "" && subs.indexOf(String(nilaiSub[i][0]).trim()) === -1) nilaiSub[i][0] = "";
  }

  selSub.setDataValidations(aturan);
  selSub.setValues(nilaiSub);
}

// ============================================
// TAMBAH KATEGORI DARI APLIKASI
// Baris baru selalu disisipkan DI DALAM daftar (tidak di bawahnya), supaya
// dropdown yang membaca 'Kategori Out'!A2:A96 dan sejenisnya ikut melebar.
// ============================================

function tambahKategori_(sheet, data) {
  var kategori = String(data.kategori || "").trim();
  var sub = String(data.sub || "").trim();
  if (!kategori || !sub) throw new Error("Nama kategori dan sub kategori harus diisi");
  if (kategori.length > 60 || sub.length > 60) throw new Error("Nama terlalu panjang (maksimal 60 huruf)");

  var akhirDaftar = barisTerakhirKolomA_(sheet);
  if (akhirDaftar < 2) throw new Error("Daftar kategori di sheet " + sheet.getName() + " masih kosong");
  var isi = sheet.getRange(2, 1, akhirDaftar - 1, 2).getValues();

  // Kelompok kategori berurutan: { nama, awal, akhir, subs }
  var kelompok = [];
  isi.forEach(function (r, i) {
    var k = String(r[0]).trim();
    if (!k) return;
    var last = kelompok[kelompok.length - 1];
    if (last && last.nama === k) { last.akhir = i + 2; last.subs.push(String(r[1]).trim()); }
    else kelompok.push({ nama: k, awal: i + 2, akhir: i + 2, subs: [String(r[1]).trim()] });
  });

  var kecil = function (s) { return s.toLowerCase(); };
  var ada = kelompok.filter(function (x) { return kecil(x.nama) === kecil(kategori); });
  var setelah;

  if (data.isNew) {
    if (ada.length) throw new Error("Kategori \"" + ada[0].nama + "\" sudah ada");
    // Kategori baru masuk tepat sebelum kelompok terakhir (mis. Lain-lain tetap paling bawah)
    var terakhir = kelompok[kelompok.length - 1];
    setelah = (kelompok.length > 1 && terakhir.awal > 2) ? terakhir.awal - 1 : akhirDaftar;
  } else {
    if (!ada.length) throw new Error("Kategori \"" + kategori + "\" tidak ditemukan. Muat ulang data.");
    var g = ada[ada.length - 1];
    kategori = g.nama;
    var semuaSub = [];
    ada.forEach(function (x) { semuaSub = semuaSub.concat(x.subs); });
    if (semuaSub.some(function (s) { return kecil(s) === kecil(sub); })) throw new Error("Sub kategori \"" + sub + "\" sudah ada di " + kategori);
    // Sub baru masuk tepat di bawah sub terakhir kelompoknya
    setelah = g.akhir;
  }

  var baris = sisipkanDiDalamDaftar_(sheet, setelah, akhirDaftar, [kategori, sub]);
  return { kategori: kategori, sub: sub, row: baris };
}

// Sisipkan satu baris berisi nilai [A, B] tepat setelah baris "setelah".
// Kalau "setelah" adalah baris terakhir daftar, baris disisipkan SEBELUM-nya lalu isinya
// ditukar, supaya baris baru tetap di dalam rentang yang dibaca dropdown.
function sisipkanDiDalamDaftar_(sheet, setelah, akhirDaftar, nilai) {
  var baris;
  if (setelah < akhirDaftar) {
    sheet.insertRowAfter(setelah);
    baris = setelah + 1;
    sheet.getRange(baris, 1, 1, 2).setValues([nilai]);
    salinRumusKolomC_(sheet, baris, baris + 1);
  } else {
    sheet.insertRowBefore(akhirDaftar);
    var lama = sheet.getRange(akhirDaftar + 1, 1, 1, 2).getValues();
    sheet.getRange(akhirDaftar, 1, 1, 2).setValues(lama);
    baris = akhirDaftar + 1;
    sheet.getRange(baris, 1, 1, 2).setValues([nilai]);
    salinRumusKolomC_(sheet, akhirDaftar, baris);
  }
  return baris;
}

// Kolom C ("Nama Range Excel") berisi rumus per baris: salin ke baris baru dari tetangganya
function salinRumusKolomC_(sheet, tujuan, contoh) {
  var rumus = sheet.getRange(contoh, 3).getFormulaR1C1();
  if (rumus) sheet.getRange(tujuan, 3).setFormulaR1C1(rumus);
}

function barisTerakhirKolomA_(sheet) {
  var n = sheet.getLastRow();
  if (n < 2) return n;
  var a = sheet.getRange(1, 1, n, 1).getValues();
  for (var i = n - 1; i >= 1; i--) { if (String(a[i][0]).trim() !== "") return i + 1; }
  return 1;
}

// ============================================
// DROPDOWN SUB TERSARING UNTUK PERUBAHAN DARI APLIKASI
// onEdit hanya berjalan saat sheet diketik langsung. Fungsi di bawah dipanggil
// setiap kali aplikasi menulis, dan HANYA mengganti aturan dropdown: nilai sel tidak diubah.
// ============================================

function daftarSubPerKategori_(ss, namaSumber) {
  var sumber = ss.getSheetByName(namaSumber);
  if (!sumber) return null;
  var n = Math.max(sumber.getLastRow() - 1, 1);
  var subPer = {};
  sumber.getRange(2, 1, n, 2).getValues().forEach(function (r) {
    var kat = String(r[0]).trim(), sub = String(r[1]).trim();
    if (!kat || !sub) return;
    (subPer[kat] = subPer[kat] || []).push(sub);
  });
  return subPer;
}

function aturanSub_(subs) {
  return subs ? SpreadsheetApp.newDataValidation().requireValueInList(subs, true).setAllowInvalid(false).build() : null;
}

// Baris tertentu (mis. baris yang baru ditulis aplikasi)
function segarkanDropdownBaris_(sheet, namaSumber, rows) {
  var subPer = daftarSubPerKategori_(sheet.getParent(), namaSumber);
  if (!subPer) return;
  rows.forEach(function (r) {
    var kat = String(sheet.getRange(r, KOLOM_KATEGORI).getValue()).trim();
    sheet.getRange(r, KOLOM_SUB).setDataValidation(aturanSub_(subPer[kat]));
  });
}

// Sheet kategori untuk sheet transaksi ini. Aplikasi baru mengirim catSheet;
// untuk aplikasi lama yang masih tersimpan di cache HP, tebak dari nama sheet.
function sumberKategoriUntuk_(sheet, data) {
  return data.catSheet || SUMBER_KATEGORI[sheet.getName()] || "";
}

// Lepas dulu dropdown Sub Kategori di baris yang akan ditulis. Dropdown tersaring
// menolak nilai di luar daftarnya, jadi tanpa langkah ini mengganti kategori dari
// aplikasi (mis. Belanja Barang → Kebutuhan Pribadi) gagal menulis sub barunya,
// atau baris bekas transaksi yang dihapus menolak transaksi baru berkategori lain.
// Dropdown yang benar dipasang lagi sesudah nilai tertulis.
function lepasDropdownSub_(sheet, namaSumber, row) {
  if (!namaSumber) return;
  try { sheet.getRange(row, KOLOM_SUB).setDataValidation(null); } catch (err) { console.warn("Dropdown sub gagal dilepas: " + err.message); }
}

// Versi aman: kegagalan dropdown tidak boleh menggagalkan penyimpanan transaksi
function segarkanDropdownBarisAman_(sheet, namaSumber, rows) {
  if (!namaSumber) return;
  try { segarkanDropdownBaris_(sheet, namaSumber, rows); } catch (err) { console.warn("Dropdown sub gagal diperbarui: " + err.message); }
}

// Semua baris yang kategorinya = kategori (setelah sub baru ditambahkan)
function segarkanDropdownKategori_(sheet, namaSumber, kategori) {
  var n = sheet.getLastRow() - 1;
  if (n < 1) return;
  var subPer = daftarSubPerKategori_(sheet.getParent(), namaSumber);
  if (!subPer) return;
  var aturanBaru = aturanSub_(subPer[kategori]);
  var kat = sheet.getRange(2, KOLOM_KATEGORI, n, 1).getValues();
  var sel = sheet.getRange(2, KOLOM_SUB, n, 1);
  var aturan = sel.getDataValidations();
  var berubah = false;
  for (var i = 0; i < n; i++) {
    if (String(kat[i][0]).trim() === kategori) { aturan[i][0] = aturanBaru; berubah = true; }
  }
  if (berubah) sel.setDataValidations(aturan);
}

// ============================================
// MENU "Budget Tracker" DI SPREADSHEET
// Muncul otomatis setiap spreadsheet dibuka (tidak perlu deploy ulang).
// Pakai setelah menambah atau mengganti sub kategori LANGSUNG di sheet Kategori Out / In.
// ============================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Budget Tracker')
    .addItem('Segarkan dropdown sub', 'segarkanDropdownSubSemua')
    .addToUi();
}

// Menyalin ulang daftar sub terbaru ke dropdown Sub Kategori di semua baris transaksi.
// Isi sel TIDAK diubah, jadi sub lama yang namanya sudah tidak ada di daftar
// tetap utuh (hanya ditandai merah oleh spreadsheet).
function segarkanDropdownSubSemua() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var jumlah = 0;
  Object.keys(SUMBER_KATEGORI).forEach(function (nama) {
    var sheet = ss.getSheetByName(nama);
    if (!sheet) return;
    var n = sheet.getLastRow() - 1;
    if (n < 1) return;
    var subPer = daftarSubPerKategori_(ss, SUMBER_KATEGORI[nama]);
    if (!subPer) return;
    var kat = sheet.getRange(2, KOLOM_KATEGORI, n, 1).getValues();
    var aturan = kat.map(function (r) { return [aturanSub_(subPer[String(r[0]).trim()])]; });
    sheet.getRange(2, KOLOM_SUB, n, 1).setDataValidations(aturan);
    jumlah += n;
  });
  ss.toast('Dropdown sub di ' + jumlah + ' baris sudah diperbarui. Isi sel tidak diubah.', 'Budget Tracker', 5);
}
