// ============================================
// Budget Tracker — app.js
// ============================================

let allTrx = [];
let pendingTrx = null;
let currentPage = 'dashboard';
let manualType  = 'out';
let catView     = 'cat'; // 'cat' = kategori besar, 'sub' = sub kategori
let showAllCat  = false;
let expandedCats = {};
let isAllExpanded = false;
let histCatFilter = '';
let inCatView = 'cat';
let inShowSubs = false;
let outCatView = 'cat';
let outShowSubs = false;
let showAllOut = false;
let billReminders = JSON.parse(localStorage.getItem('bill_reminders')) || [];
let editReminderId = null;
let isRemindersFetched = false;

// ---- INIT ----
// Aplikasi langsung tampil dari cache; splash hanya memudar singkat di atasnya
window.addEventListener('DOMContentLoaded', () => {
  loadSettingsForm();
  const sp = document.getElementById('splash');
  document.getElementById('app').classList.remove('hidden');
  startApp();
  requestAnimationFrame(() => sp.classList.add('out'));
  setTimeout(() => { sp.style.display = 'none'; }, 220);
});

function startApp() {
  initApp();
}

function updateHistoryUI() {
  if (typeof loadHistory === 'function') loadHistory();
}

function initApp() {
  const hasConfig = getCfg(CFG.SHEET_ID) && getCfg(CFG.GOOGLE_KEY);

  // Render instan dari memori lokal (Optimistic UI)
  const localTrx = JSON.parse(localStorage.getItem('trx')) || [];
  allTrx = localTrx;
  populateMonthFilters(); // setelah data lokal dimuat, supaya semua bulan & tahun langsung tersedia
  loadDashboard();
  updateHistoryUI();
  if (typeof renderBudgetRules === 'function') renderBudgetRules();
  if (typeof checkBudgetAlerts === 'function') checkBudgetAlerts();
  if (typeof renderBillReminders === 'function') renderBillReminders();
  attachNominalFormatter('reminder-nominal');

  const lastSync = localStorage.getItem('last_sync_time');
  if (lastSync) {
    const el = document.getElementById('sync-status-text');
    if (el) el.textContent = lastSync;
  }

  if (!hasConfig) {
    showToast('Isi Spreadsheet ID dan API Key di Pengaturan');
    return;
  }

  // Sinkronisasi data dari awan secara diam-diam di background
  refreshDataBackground(); 
}

async function refreshDataBackground() {
  const btn = document.getElementById('btn-refresh-cloud');
  const svg = btn?.querySelector('svg');
  
  if (btn) btn.disabled = true;
  if (svg) svg.classList.add('spinning');

  try {
    // Ambil transaksi dan kategori secara paralel agar proses loading lebih cepat
    const [cats, trx] = await Promise.all([
      Sheets.fetchCategories(),
      Sheets.fetchAll()
    ]);

    // Timpa variabel kategori lokal dengan data terbaru dari spreadsheet
    CATS_IN = cats.in;
    CATS_OUT = cats.out;
    renderCategorySummary();
    allTrx = trx;
    
    // Simpan ke local storage
    localStorage.setItem('trx', JSON.stringify(trx));
    
    fetchBudgetRulesFromCloud();
    fetchBillRemindersFromCloud();
 
    populateMonthFilters();
    
    // Jika user sedang membuka form input manual, refresh dropdown-nya
    if (currentPage === 'input' && !document.getElementById('input-manual-section').classList.contains('hidden')) {
      document.getElementById('manual-form-wrap').innerHTML = buildManualForm();
      initManualForm();
    }
    
    // Silent re-render
    loadDashboard();
    updateHistoryUI();

    const now = new Date();
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const timeStr = `✓ Tersinkronisasi dengan Google Sheets: ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}, ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} WIB`;
    
    const syncTextEl = document.getElementById('sync-status-text');
    if (syncTextEl) syncTextEl.textContent = timeStr;
    localStorage.setItem('last_sync_time', timeStr);

    return true;
  } catch(e) {
    showToast('Gagal load: ' + e.message);
    return false;
  } finally {
    if (btn) btn.disabled = false;
    if (svg) svg.classList.remove('spinning');
  }
}

const refreshData = refreshDataBackground;

async function triggerManualRefresh() {
  showToast('Menyinkronkan data dengan Google Sheets...');
  const success = await refreshDataBackground();
  if (success) {
    showToast('Data berhasil diperbarui');
  }
}

// ---- ROUTING ----
function showPage(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('page-' + name)?.classList.add('active');
  document.querySelector(`.nav-btn[data-page="${name}"]`)?.classList.add('active');
  currentPage = name;
  if (name === 'dashboard') loadDashboard();
  if (name === 'history')   loadHistory();
  if (name === 'settings')  loadSettingsForm();
  if (name === 'input')     initManualForm();
  if (name === 'budgeting') {
    renderBudgetRules();
    toggleBudgetScope();
    toggleBudgetType();

    // Populate Kategori & Sub Kategori Pengingat Tagihan
    const katEl = document.getElementById('reminder-kat');
    if (katEl) {
      const cats = CATS_OUT || {};
      const catKeys = Object.keys(cats);
      const prevKat = katEl.value;
      katEl.innerHTML = catKeys.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      if (prevKat && catKeys.includes(prevKat)) {
        katEl.value = prevKat;
      }
    }
    updateReminderSub();

    if (typeof renderBillReminders === 'function') renderBillReminders();
    if (typeof toggleReminderFreq === 'function') toggleReminderFreq();
    const dateInput = document.getElementById('reminder-date');
    if (dateInput && !dateInput.value) {
      dateInput.value = todayISO();
    }
  }
}

// ---- MONTH FILTERS ----
function getMonths() {
  const set = new Set(allTrx.map(t => monthKey(t.tanggal)).filter(Boolean));
  set.add(todayISO().slice(0, 7));
  return [...set].sort().reverse();
}
function populateMonthFilters() {
  const months = getMonths();
  const currentMonth = todayISO().slice(0, 7);
  
  ['dash-month-filter', 'hist-month-filter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prevVal = el.value; // Simpan pilihan user jika ada
      el.innerHTML = getMonthOpts(months, id === 'hist-month-filter');
      if (prevVal) {
        el.value = prevVal;
      } else {
        el.value = currentMonth;
      }
    }
  });
}
function selMonth(id) {
  return document.getElementById(id)?.value || todayISO().slice(0, 7);
}

// Periode: 'all', tahun ('2026'), atau bulan ('2026-05')
function isYearPeriod(period) { return /^\d{4}$/.test(period || ''); }
function isMonthPeriod(period) { return /^\d{4}-\d{2}$/.test(period || ''); }

function getPeriodTrx(period, type) {
  let trx = allTrx;
  if (isYearPeriod(period)) trx = trx.filter((t) => (t.tanggal || '').slice(0, 5) === period + '-');
  else if (period !== 'all') trx = trx.filter((t) => monthKey(t.tanggal) === period);
  return type ? trx.filter((t) => t.type === type) : trx;
}

function shiftMonthKey(mon, delta) {
  if (!mon || mon === 'all') return '';
  const [year, month] = mon.split('-').map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function getMonthTransactions(mon) {
  if (!mon) return [];
  return allTrx.filter((t) => monthKey(t.tanggal) === mon);
}

function getMonthlyTotals(mon) {
  const trx = getMonthTransactions(mon);
  return {
    trx,
    ins: trx.filter((t) => t.type === 'in'),
    outs: trx.filter((t) => t.type === 'out')
  };
}

function calcPctChange(current, previous) {
  if (!previous) return 0;
  return Math.round((Math.abs(current - previous) / previous) * 100);
}

// ---- DASHBOARD ----
function loadDashboard() {
  const mon  = selMonth('dash-month-filter');
  const trx  = getPeriodTrx(mon);
  
  const ins  = trx.filter(t => t.type === 'in');
  const outs = trx.filter(t => t.type === 'out');

  const totalIn  = ins.reduce((s, t)  => s + t.nominal, 0);
  const totalOut = outs.reduce((s, t) => s + t.nominal, 0);

  document.getElementById('dash-in').textContent  = fmtRp(totalIn);
  document.getElementById('dash-out').textContent = fmtRp(totalOut);
  const rateEl = document.getElementById('dash-spending-rate');
  if (rateEl) {
    if (mon === 'all' || totalIn === 0) {
      rateEl.textContent = '';
    } else {
      const rate = totalOut / totalIn * 100;
      rateEl.textContent = `Pengeluaran ${fmtPctValue(rate)} dari pemasukan`;
      rateEl.style.color = rate < 70 ? '#A7D8A7' : rate <= 90 ? '#F3C97B' : '#F4956A';
    }
  }
  updateHeroMoM(mon, totalIn, totalOut);
  updateHeroSub(mon, totalOut);
  
  checkBudgetAlerts(mon, totalIn, totalOut, outs);

  // 1. Rekap Pemasukan
  renderInRekap(ins);
  renderOutRekap(outs);
  renderTop3Transactions(outs);
  renderDashboardAnomaly(mon);
  renderDailyChart(mon, outs);

  // 2. Breakdown Pengeluaran
  const conNeed = outs.filter(t=>t.utilitas==='Consumptive'&&t.urgensi==='Kebutuhan').reduce((s,t)=>s+t.nominal,0);
  const conWant = outs.filter(t=>t.utilitas==='Consumptive'&&t.urgensi==='Keinginan').reduce((s,t)=>s+t.nominal,0);
  const proNeed = outs.filter(t=>t.utilitas==='Productive'&&t.urgensi==='Kebutuhan').reduce((s,t)=>s+t.nominal,0);
  const proWant = outs.filter(t=>t.utilitas==='Productive'&&t.urgensi==='Keinginan').reduce((s,t)=>s+t.nominal,0);

  renderMatrix(conNeed, conWant, proNeed, proWant);
  renderUtilChart(conNeed, conWant, proNeed, proWant);
}

// Pembanding untuk tahun: tahun sebelumnya. Untuk tahun yang masih berjalan, hanya sampai
// tanggal yang sama tahun lalu, supaya 3 bulan tidak dibandingkan dengan 12 bulan.
function getPreviousYearTotals(year) {
  const prevYear = String(Number(year) - 1);
  const today = todayISO();
  const running = year === today.slice(0, 4) && today.slice(5) !== '12-31';
  const trx = getPeriodTrx(prevYear).filter((t) => !running || t.tanggal.slice(5) <= today.slice(5));
  const month = Number(today.slice(5, 7));
  const range = month === 1 ? 'Jan' : `Jan–${MONTHS_SHORT[month - 1]}`;
  return {
    totals: { ins: trx.filter((t) => t.type === 'in'), outs: trx.filter((t) => t.type === 'out') },
    label: running ? `${range} ${prevYear}` : prevYear
  };
}
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Jumlah bulan untuk rata-rata: dari bulan pertama yang ada transaksinya sampai Desember,
// atau sampai bulan ini untuk tahun berjalan.
function countActiveMonths(year) {
  const months = getPeriodTrx(year).map((t) => Number(t.tanggal.slice(5, 7))).filter(Boolean);
  if (!months.length) return 0;
  const today = todayISO();
  const last = year === today.slice(0, 4) ? Math.max(Number(today.slice(5, 7)), ...months) : 12;
  return last - Math.min(...months) + 1;
}

function updateHeroMoM(mon, totalIn, totalOut) {
  const inEl = document.getElementById('dash-in-mom');
  const outEl = document.getElementById('dash-out-mom');
  if (!inEl || !outEl) return;

  if (mon === 'all') {
    inEl.style.display = 'none';
    outEl.style.display = 'none';
    inEl.textContent = '';
    outEl.textContent = '';
    return;
  }

  let prevTotals, prevLabel;
  if (isYearPeriod(mon)) {
    ({ totals: prevTotals, label: prevLabel } = getPreviousYearTotals(mon));
  } else {
    prevTotals = getMonthlyTotals(shiftMonthKey(mon, -1));
    prevLabel = 'bulan lalu';
  }
  const prevIn = prevTotals.ins.reduce((sum, t) => sum + t.nominal, 0);
  const prevOut = prevTotals.outs.reduce((sum, t) => sum + t.nominal, 0);

  if (!prevIn) {
    inEl.style.display = 'none';
    inEl.textContent = '';
  } else {
    const pct = calcPctChange(totalIn, prevIn);
    inEl.style.display = 'block';
    inEl.style.color = totalIn >= prevIn ? '#7EC87E' : '#F4956A';
    inEl.textContent = `${totalIn < prevIn ? '↓' : (totalIn > prevIn ? '↑' : '•')} ${pct}% dari ${prevLabel}`;
  }

  if (!prevOut) {
    outEl.style.display = 'none';
    outEl.textContent = '';
  } else {
    const pct = calcPctChange(totalOut, prevOut);
    outEl.style.display = 'block';
    outEl.style.color = totalOut <= prevOut ? '#7EC87E' : '#F4956A';
    outEl.textContent = `${totalOut < prevOut ? '↓' : (totalOut > prevOut ? '↑' : '•')} ${pct}% dari ${prevLabel}`;
  }
}

function updateHeroSub(mon, totalOut) {
  const el = document.getElementById('dash-hero-sub'); // Elemen Bawah
  const topDaysEl = document.getElementById('dash-hero-days'); // Elemen Atas
  const titleEl = document.getElementById('dash-hero-title');
  // Label kartu: "Bulan ini · hari X dari Y" atau "Tahun ini" untuk periode berjalan, "Ringkasan" untuk lainnya
  if (titleEl) {
    titleEl.textContent = mon === todayISO().slice(0, 7) ? 'Bulan ini'
      : mon === todayISO().slice(0, 4) ? 'Tahun ini' : 'Ringkasan';
  }
  
  if (!el) return;

  // Jika filter "Semua Bulan" dipilih
  if (mon === 'all' || !mon) {
    el.style.display = 'none';
    el.innerHTML = '';
    if(topDaysEl) topDaysEl.innerHTML = '';
    return;
  }

  // Tahun: rata-rata per bulan
  if (isYearPeriod(mon)) {
    const months = countActiveMonths(mon);
    el.style.display = months ? 'block' : 'none';
    el.textContent = months ? `Rata-rata pengeluaran bulanan: ${fmtRp(totalOut / months)}` : '';
    if (topDaysEl) topDaysEl.textContent = '';
    return;
  }

  const today = new Date();
  const currentMon = todayISO().slice(0, 7); 
  const [year, month] = mon.split('-').map(Number);
  const totalDaysInMonth = new Date(year, month, 0).getDate(); 

  el.style.display = 'block';

  if (mon === currentMon) {
    // ---- BULAN BERJALAN ----
    const dayOfMonth = today.getDate();
    const dailyAvg = dayOfMonth ? totalOut / dayOfMonth : 0;
    
    // Teks Bawah: Hanya fokus ke uang
    el.innerHTML = `Rata-rata pengeluaran harian: ${fmtRp(dailyAvg)}`;
    
    // Teks Atas: Progress Hari (Format: • HARI 17/31)
    if(topDaysEl) {
      topDaysEl.textContent = ` · hari ${dayOfMonth} dari ${totalDaysInMonth}`;
    }
  } else {
    // ---- BULAN LALU (SEJARAH) ----
    const dailyAvg = totalOut / totalDaysInMonth;
    el.innerHTML = `Rata-rata pengeluaran harian: ${fmtRp(dailyAvg)}`;
    
    // Kosongkan indikator atas karena bulannya sudah lewat
    if(topDaysEl) topDaysEl.innerHTML = '';
  }
}

function renderTop3Transactions(outs) {
  const el = document.getElementById('dash-top3');
  if (!el) return;

  const top3 = [...outs].sort((a, b) => b.nominal - a.nominal).slice(0, 3);
  if (!top3.length) {
    el.innerHTML = '<p class="empty-state" style="font-size:13px;padding:12px 0;">Belum ada transaksi besar di periode ini</p>';
    return;
  }

  el.innerHTML = top3.map((t) => `
    <div class="top3-item" onclick='openTrxModal(${jsArg(JSON.stringify(t))})'>
      <div class="top3-left">${escapeHtml(t.deskripsi || '(tanpa deskripsi)')}${t.sub_kategori ? `<span class="top3-sub"> · ${escapeHtml(t.sub_kategori)}</span>` : ''}</div>
      <div class="top3-right">${fmtRp(t.nominal)}</div>
    </div>
  `).join('');
}

function renderDashboardAnomaly(mon) {
  const el = document.getElementById('dash-anomaly');
  if (!el) return;
  if (!isMonthPeriod(mon)) { // perbandingan ini khusus antarbulan
    el.innerHTML = '';
    return;
  }

  const prevMon = shiftMonthKey(mon, -1);
  const currentOuts = getMonthlyTotals(mon).outs;
  const prevOuts = getMonthlyTotals(prevMon).outs;
  const currentCatMap = {};
  const prevCatMap = {};

  currentOuts.forEach((t) => { currentCatMap[t.kategori] = (currentCatMap[t.kategori] || 0) + t.nominal; });
  prevOuts.forEach((t) => { prevCatMap[t.kategori] = (prevCatMap[t.kategori] || 0) + t.nominal; });

  const warnings = Object.keys(currentCatMap).filter((kat) => {
    const curr = currentCatMap[kat] || 0;
    const prev = prevCatMap[kat] || 0;
    return prev > 0 && curr > prev * 1.5 && curr > 100000;
  }).map((kat) => {
    const curr = currentCatMap[kat];
    const prev = prevCatMap[kat];
    const pct = Math.round(((curr - prev) / prev) * 100);
    return `<div class="note-warn">${icon('warn', 14)}<span>${escapeHtml(kat)} naik ${pct}% vs bulan lalu</span></div>`;
  });

  el.innerHTML = warnings.join('');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Nilai JS (string/objek) yang aman ditaruh di dalam atribut onclick="..." / onclick='...'.
// JSON.stringify membuat literal JS-nya, escapeHtml menjaga tanda petik (' dan ") tidak memutus atribut HTML.
function jsArg(value) {
  return escapeHtml(JSON.stringify(value ?? ''));
}

function parseNominalInputValue(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

function formatNominalInputValue(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits ? Number(digits).toLocaleString('id-ID') : '';
}

function attachNominalFormatter(target) {
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (!el || el.dataset.nominalFormatter === '1') return;

  const syncValue = () => {
    const raw = el.value;
    const cursor = el.selectionStart ?? raw.length;
    const digitsBeforeCursor = raw.slice(0, cursor).replace(/\D/g, '').length;
    const formatted = formatNominalInputValue(raw);
    el.value = formatted;

    let nextCursor = formatted.length;
    if (digitsBeforeCursor > 0) {
      let digitCount = 0;
      for (let i = 0; i < formatted.length; i += 1) {
        if (/\d/.test(formatted[i])) digitCount += 1;
        if (digitCount >= digitsBeforeCursor) {
          nextCursor = i + 1;
          break;
        }
      }
    }

    requestAnimationFrame(() => {
      try {
        el.setSelectionRange(nextCursor, nextCursor);
      } catch (_) {}
    });
  };

  el.addEventListener('input', syncValue);
  el.dataset.nominalFormatter = '1';
  el.value = formatNominalInputValue(el.value);
}

// ---- MATRIX & CHART DINAMIS ----
function renderMatrix(conNeed, conWant, proNeed, proWant) {
  const hasCon = (conNeed + conWant) > 0;
  const hasPro = (proNeed + proWant) > 0;
  const mxEl = document.getElementById('dash-breakdown-matrix');

  if (!hasCon && !hasPro) {
    mxEl.innerHTML = '';
    return;
  }

  let html = `<div class="matrix-grid">
    <div class="matrix-label-row">
      <div></div><div class="matrix-col-hdr">Kebutuhan</div><div class="matrix-col-hdr">Keinginan</div>
    </div>`;

  if (hasCon) {
    html += `<div class="matrix-row">
      <div class="matrix-row-hdr">Consumptive</div>
      <div class="matrix-cell mc-nk" onclick="jumpToMatrixHistory('Kebutuhan', 'Consumptive')" style="cursor:pointer;" title="Lihat Riwayat">${fmtRp(conNeed)}</div>
      <div class="matrix-cell mc-wk" onclick="jumpToMatrixHistory('Keinginan', 'Consumptive')" style="cursor:pointer;" title="Lihat Riwayat">${fmtRp(conWant)}</div>
    </div>`;
  }
  if (hasPro) {
    html += `<div class="matrix-row">
      <div class="matrix-row-hdr">Productive</div>
      <div class="matrix-cell mc-np" onclick="jumpToMatrixHistory('Kebutuhan', 'Productive')" style="cursor:pointer;" title="Lihat Riwayat">${fmtRp(proNeed)}</div>
      <div class="matrix-cell mc-wp" onclick="jumpToMatrixHistory('Keinginan', 'Productive')" style="cursor:pointer;" title="Lihat Riwayat">${fmtRp(proWant)}</div>
    </div>`;
  }
  html += `</div>`;
  mxEl.innerHTML = html;
}

function renderUtilChart(conNeed, conWant, proNeed, proWant) {
  const hasCon = (conNeed + conWant) > 0;
  const hasPro = (proNeed + proWant) > 0;
  const maxTotal = Math.max(conNeed+conWant, proNeed+proWant, 1);
  const chEl = document.getElementById('util-chart');

  if (!hasCon && !hasPro) {
    chEl.innerHTML = '<p class="empty-state" style="padding:12px 0;font-size:13px;">Belum ada pengeluaran di periode ini</p>';
    return;
  }

  const bar = (label, need, want) => {
    const total = need + want;
    if (total === 0) return '';
    const pNeed = (need/maxTotal*100).toFixed(1);
    const pWant = (want/maxTotal*100).toFixed(1);
    return `<div class="uc-row">
      <div class="uc-lbl">${label}</div>
      <div class="uc-bar-wrap">
        <div class="uc-bar">
          ${need>0?`<div class="uc-seg uc-need" style="width:${pNeed}%" title="Kebutuhan: ${fmtRp(need)}"></div>`:''}
          ${want>0?`<div class="uc-seg uc-want" style="width:${pWant}%" title="Keinginan: ${fmtRp(want)}"></div>`:''}
        </div>
        <span class="uc-total">${fmtRp(total)}</span>
      </div>
    </div>`;
  };

  const legend = `<div class="uc-legend">
    <span class="uc-dot uc-need"></span>Kebutuhan
    <span class="uc-dot uc-want" style="margin-left:12px"></span>Keinginan
  </div>`;

  chEl.innerHTML = legend + bar('Consumptive', conNeed, conWant) + bar('Productive', proNeed, proWant);
}

// ---- IKON GARIS (satu gaya dengan ikon navigasi) ----
const ICONS = {
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  warn:     '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  danger:   '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  check:    '<polyline points="20 6 9 17 4 12"/>'
};
function icon(name, size = 16) {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// ---- REKAP PEMASUKAN & PENGELUARAN ----
// Satu kartu per rekap: bar komposisi di atas, lalu baris per kategori dengan titik warna yang sama.
const REKAP_COLORS = {
  out: ['#8B4513', '#C4763A', '#D9A441', '#7A8B5A', '#4F7A6B', '#5E7A99', '#8A6B93', '#B08A7A'],
  in:  ['#3D6B40', '#6F9A5B', '#A3BF7A', '#4F7A6B', '#8FB3A3', '#B9A45C', '#7A8B5A', '#9DB89A']
};
// Varian lebih terang supaya tetap terbaca di mode gelap
const REKAP_COLORS_DARK = {
  out: ['#E8A07A', '#D9A441', '#C4763A', '#A3B87A', '#6FA896', '#8AA7C7', '#B595BF', '#C9A79A'],
  in:  ['#8FCB92', '#B5D48E', '#6FA896', '#D4C27A', '#A9C7B8', '#7FB07A', '#C2D4A8', '#9DB89A']
};
function isDarkTheme() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
const REKAP_LIMIT = 8;

// Satu format persen di seluruh aplikasi: koma, satu desimal (61,2%)
function fmtPctValue(value) {
  return (Number(value) || 0).toFixed(1).replace('.', ',') + '%';
}

function fmtPct(part, total) {
  if (!total) return '0%';
  return fmtPctValue(part / total * 100);
}

// Mengembalikan jumlah baris total (sebelum dipotong `limit`)
function renderRekap(el, trx, kind, view, showSubs, limit) {
  const total = trx.reduce((s, t) => s + t.nominal, 0);
  const map = {};
  trx.forEach((t) => {
    const key = view === 'sub' ? (t.sub_kategori || t.kategori) : t.kategori;
    if (!map[key]) map[key] = { total: 0, subs: {} };
    map[key].total += t.nominal;
    if (view !== 'sub' && t.sub_kategori) {
      map[key].subs[t.sub_kategori] = (map[key].subs[t.sub_kategori] || 0) + t.nominal;
    }
  });

  const sorted = Object.entries(map).sort((a, b) => b[1].total - a[1].total);
  const palette = isDarkTheme() ? REKAP_COLORS_DARK : REKAP_COLORS;
  const colors = palette[kind] || palette.out;
  const colorOf = (i) => colors[i] || 'var(--text-3)';

  const segs = total > 0 ? sorted.map(([label, d], i) =>
    `<i style="width:${Math.max(d.total / total * 100, 0).toFixed(2)}%;background:${colorOf(i)}" title="${escapeHtml(label)}: ${fmtRp(d.total)}"></i>`
  ).join('') : '';

  const shown = limit ? sorted.slice(0, limit) : sorted;
  const rows = shown.map(([label, d], i) => {
    const subRows = showSubs
      ? Object.entries(d.subs).sort((a, b) => b[1] - a[1])
          .map(([sub, val]) => `<div class="ir-sub"><span>${escapeHtml(sub)}</span><span>${fmtRp(val)}</span></div>`).join('')
      : '';
    return `<div class="ir-item" onclick='jumpToHistory(${jsArg(label)})'>
      <div class="ir-head">
        <span class="ir-kat"><span class="ir-dot" style="background:${colorOf(i)}"></span>${escapeHtml(label)}</span>
        <span class="ir-val ${kind}">${fmtRp(d.total)} <span class="ir-pct">${fmtPct(d.total, total)}</span></span>
      </div>
      ${subRows ? `<div class="ir-subs">${subRows}</div>` : ''}
    </div>`;
  }).join('');

  el.innerHTML = `<div class="rk-stack">${segs}</div>${rows}`;
  return sorted.length;
}

function renderInRekap(ins) {
  const el = document.getElementById('dash-in-rekap');
  if (!el) return;
  if (!ins.length) {
    el.innerHTML = '<p class="empty-state" style="font-size:13px;padding:16px;">Belum ada pemasukan di periode ini</p>';
    return;
  }
  renderRekap(el, ins, 'in', inCatView, inShowSubs, 0);
}

function renderOutRekap(outs) {
  const el = document.getElementById('dash-out-rekap');
  const btnShow = document.getElementById('btn-show-all-out');
  if (!el) return;
  if (!outs.length) {
    el.innerHTML = '<p class="empty-state" style="font-size:13px;padding:16px;">Belum ada pengeluaran di periode ini</p>';
    if (btnShow) btnShow.style.display = 'none';
    return;
  }
  const totalItems = renderRekap(el, outs, 'out', outCatView, outShowSubs, showAllOut ? 0 : REKAP_LIMIT);
  if (btnShow) {
    if (totalItems > REKAP_LIMIT) {
      btnShow.style.display = 'block';
      btnShow.textContent = showAllOut ? 'Sembunyikan' : `Lihat Semua (${totalItems})`;
    } else {
      btnShow.style.display = 'none';
    }
  }
}

// ---- GRAFIK PENGELUARAN HARIAN ----
let dailyChartData = null;

function renderDailyChart(mon, outs) {
  const el = document.getElementById('dash-daily');
  if (!el) return;
  if (isYearPeriod(mon) && outs.length) { renderMonthlyChart(el, mon, outs); return; }
  if (!isMonthPeriod(mon) || !outs.length) { el.innerHTML = ''; dailyChartData = null; return; }

  const [y, m] = mon.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const totals = Array(days).fill(0);
  outs.forEach((t) => {
    const d = parseInt((t.tanggal || '').slice(8, 10), 10);
    if (d >= 1 && d <= days) totals[d - 1] += t.nominal;
  });

  const max = Math.max(...totals, 1);
  const today = todayISO();
  const isCurrent = mon === today.slice(0, 7);
  const todayD = isCurrent ? parseInt(today.slice(8, 10), 10) : 0;
  const peakD = totals.indexOf(Math.max(...totals)) + 1;
  dailyChartData = { mon, totals };

  const bars = totals.map((v, i) => {
    const d = i + 1;
    const cls = ['dc-bar', d === todayD ? 'today' : '', isCurrent && d > todayD ? 'future' : '', v ? '' : 'zero'].filter(Boolean).join(' ');
    const h = v ? Math.max(v / max * 100, 5) : 0;
    return `<button type="button" class="${cls}" data-day="${d}" onclick="showDailyInfo(${d})" aria-label="Tanggal ${d}: ${fmtRp(v)}"><i style="height:${h.toFixed(1)}%"></i></button>`;
  }).join('');

  el.innerHTML = `
    <div class="section-row" style="margin-top:32px;"><span class="section-label">Pengeluaran Harian</span></div>
    <div class="dc-card">
      <div class="dc-info" id="dc-info"></div>
      <div class="dc-bars">${bars}</div>
      <div class="dc-axis"><span>1</span><span>${Math.ceil(days / 2)}</span><span>${days}</span></div>
    </div>`;
  showDailyInfo(isCurrent ? todayD : peakD);
}

function showDailyInfo(day) {
  const info = document.getElementById('dc-info');
  if (!info || !dailyChartData) return;
  const iso = `${dailyChartData.mon}-${String(day).padStart(2, '0')}`;
  const val = dailyChartData.totals[day - 1] || 0;
  document.querySelectorAll('#dash-daily .dc-bar').forEach((b) => b.classList.toggle('sel', Number(b.dataset.day) === day));
  info.innerHTML = `<span>${getIndonesianDayName(iso)}, ${fmtDate(iso)}${iso === todayISO() ? ' · hari ini' : ''}</span><b>${val ? fmtRp(val) : 'Tidak ada pengeluaran'}</b>`;
}

// Pengganti grafik harian saat satu tahun dipilih: 12 batang, satu per bulan
function renderMonthlyChart(el, year, outs) {
  const totals = Array(12).fill(0);
  outs.forEach((t) => {
    const m = Number(t.tanggal.slice(5, 7));
    if (m >= 1 && m <= 12) totals[m - 1] += t.nominal;
  });
  const max = Math.max(...totals, 1);
  const today = todayISO();
  const isCurrent = year === today.slice(0, 4);
  const thisMonth = isCurrent ? Number(today.slice(5, 7)) : 0;
  dailyChartData = { year, totals };

  const bars = totals.map((v, i) => {
    const m = i + 1;
    const cls = ['dc-bar', m === thisMonth ? 'today' : '', isCurrent && m > thisMonth && !v ? 'future' : '', v ? '' : 'zero'].filter(Boolean).join(' ');
    const h = v ? Math.max(v / max * 100, 5) : 0;
    return `<button type="button" class="${cls}" data-day="${m}" onclick="showMonthlyInfo(${m})" aria-label="${MONTHS_SHORT[i]} ${year}: ${fmtRp(v)}"><i style="height:${h.toFixed(1)}%"></i></button>`;
  }).join('');

  el.innerHTML = `
    <div class="section-row" style="margin-top:32px;"><span class="section-label">Pengeluaran Bulanan</span></div>
    <div class="dc-card">
      <div class="dc-info" id="dc-info"></div>
      <div class="dc-bars months">${bars}</div>
      <div class="dc-axis months" aria-hidden="true">${MONTHS_SHORT.map((m) => `<span>${m[0]}</span>`).join('')}</div>
    </div>`;
  showMonthlyInfo(thisMonth || totals.indexOf(Math.max(...totals)) + 1);
}

function showMonthlyInfo(month) {
  const info = document.getElementById('dc-info');
  if (!info || !dailyChartData || !dailyChartData.year) return;
  const val = dailyChartData.totals[month - 1] || 0;
  const name = new Date(Number(dailyChartData.year), month - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const isNow = todayISO().slice(0, 7) === `${dailyChartData.year}-${String(month).padStart(2, '0')}`;
  document.querySelectorAll('#dash-daily .dc-bar').forEach((b) => b.classList.toggle('sel', Number(b.dataset.day) === month));
  info.innerHTML = `<span>${name}${isNow ? ' · bulan ini' : ''}</span><b>${val ? fmtRp(val) : 'Tidak ada pengeluaran'}</b>`;
}

function switchInView(view) {
  inCatView = view;
  document.getElementById('in-csw-cat').classList.toggle('active', view === 'cat');
  document.getElementById('in-csw-sub').classList.toggle('active', view === 'sub');
  
  const toggleRincian = document.getElementById('in-toggle-rincian');
  if (toggleRincian) toggleRincian.style.display = (view === 'sub') ? 'none' : 'inline-flex';

  const mon = selMonth('dash-month-filter');
  const ins = getPeriodTrx(mon, 'in');
  renderInRekap(ins);
}

function toggleInSubs() {
  inShowSubs = !inShowSubs;
  document.getElementById('in-csw-hide').classList.toggle('active', !inShowSubs);
  document.getElementById('in-csw-show').classList.toggle('active', inShowSubs);
  const mon = selMonth('dash-month-filter');
  const ins = getPeriodTrx(mon, 'in');
  renderInRekap(ins);
}

function switchOutView(view) {
  outCatView = view;
  document.getElementById('out-csw-cat').classList.toggle('active', view === 'cat');
  document.getElementById('out-csw-sub').classList.toggle('active', view === 'sub');

  const toggleRincian = document.getElementById('out-toggle-rincian');
  if (toggleRincian) toggleRincian.style.display = (view === 'sub') ? 'none' : 'inline-flex';

  const mon = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  renderOutRekap(outs);
}

function toggleOutSubs() {
  outShowSubs = !outShowSubs;
  document.getElementById('out-csw-hide').classList.toggle('active', !outShowSubs);
  document.getElementById('out-csw-show').classList.toggle('active', outShowSubs);
  const mon = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  renderOutRekap(outs);
}

function toggleShowAllOut() {
  showAllOut = !showAllOut;
  const mon = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  renderOutRekap(outs);
}

// ---- RINCIAN PENGELUARAN (Switch & Expand All) ----
function switchCatView(view) {
  catView = view;
  document.getElementById('csw-cat').classList.toggle('active', view === 'cat');
  document.getElementById('csw-sub').classList.toggle('active', view === 'sub');
  
  const mon  = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  renderTopBars(outs);
}

function toggleExpandAll() {
  isAllExpanded = !isAllExpanded;
  const mon  = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  
  const map = {};
  outs.forEach(t => { if (t.sub_kategori) map[t.kategori] = true; });
  Object.keys(map).forEach(k => { expandedCats[k] = isAllExpanded; });
  
  renderTopBars(outs);
}

function toggleCat(kat) {
  expandedCats[kat] = !expandedCats[kat];
  const mon  = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  renderTopBars(outs);
}

function toggleShowAllCat() {
  showAllCat = !showAllCat;
  const mon  = selMonth('dash-month-filter');
  const outs = getPeriodTrx(mon, 'out');
  renderTopBars(outs);
}

function jumpToHistory(kat) {
  // Samakan bulan
  const mon = selMonth('dash-month-filter');
  document.getElementById('hist-month-filter').value = mon;

  // -- SAPU BERSIH SEMUA FILTER LAIN --
  const typeFilter = document.getElementById('hist-type-filter');
  const urgFilter = document.getElementById('hist-urg-filter');
  const utilFilter = document.getElementById('hist-util-filter');
  const searchEl = document.getElementById('hist-search');
  
  if (typeFilter) typeFilter.value = '';
  if (urgFilter) urgFilter.value = '';
  if (utilFilter) utilFilter.value = '';
  if (searchEl) searchEl.value = '';

  // Set filter kategori sesuai yang diklik
  histCatFilter = kat;
  showPage('history');
}

function renderTopBars(outs) {
  const map = {};
  
  if (catView === 'cat') {
    outs.forEach(t => {
      if (!map[t.kategori]) map[t.kategori] = { total: 0, subs: {} };
      map[t.kategori].total += t.nominal;
      if (t.sub_kategori) map[t.kategori].subs[t.sub_kategori] = (map[t.kategori].subs[t.sub_kategori] || 0) + t.nominal;
    });
  } else {
    outs.forEach(t => {
      const key = t.sub_kategori ? t.kategori + ' › ' + t.sub_kategori : t.kategori;
      if (!map[key]) map[key] = { total: 0, subs: {} };
      map[key].total += t.nominal;
    });
  }

  let sorted = Object.entries(map).sort((a,b) => b[1].total - a[1].total);
  const totalItems = sorted.length;
  
  if (!showAllCat) sorted = sorted.slice(0, 8);

  const mx = sorted[0]?.[1].total || 1;
  const barsEl = document.getElementById('dash-cat-bars');
  const btnShow = document.getElementById('btn-show-all-cat');
  const btnExpandAll = document.getElementById('btn-expand-all');

  if (!sorted.length) {
    barsEl.innerHTML = '<p class="empty-state" style="padding:12px 0;font-size:13px;">Belum ada pengeluaran di periode ini</p>';
    if(btnShow) btnShow.style.display = 'none';
    if(btnExpandAll) btnExpandAll.style.display = 'none';
    return;
  }

  let hasAnySubs = false;

  barsEl.innerHTML = sorted.map(([kat, data]) => {
    if (catView === 'sub') {
      return `
        <div class="cb-group">
          <div class="cb-row">
            <div class="cb-label"><span>${kat}</span><span>${fmtRp(data.total)}</span></div>
            <div class="cb-track"><div class="cb-fill" style="width:${(data.total/mx*100).toFixed(1)}%"></div></div>
          </div>
        </div>`;
    } else {
      const isExp = expandedCats[kat];
      const hasSubs = Object.keys(data.subs).length > 0;
      if(hasSubs) hasAnySubs = true;
      let subHtml = '';

      if (isExp && hasSubs) {
        const subSorted = Object.entries(data.subs).sort((a,b) => b[1]-a[1]);
        subHtml = `<div class="cb-sub-list">` + subSorted.map(([sKat, sVal]) => `
          <div class="cb-sub-row">
            <div class="cb-label"><span>${sKat}</span><span>${fmtRp(sVal)}</span></div>
            <div class="cb-track" style="height:4px;"><div class="cb-fill" style="width:${(sVal/data.total*100).toFixed(1)}%;background:var(--text-3)"></div></div>
          </div>
        `).join('') + `</div>`;
      }

      return `
        <div class="cb-group">
          <div class="cb-row" ${hasSubs ? `onclick="toggleCat('${kat}')" style="cursor:pointer;"` : ''}>
            <div class="cb-label">
              <span class="cb-label-main">
                <span style="display:flex;align-items:center;gap:4px;">
                  ${kat}
                  ${hasSubs ? `<svg class="chevron ${isExp?'open':''}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"></polyline></svg>` : ''}
                </span>
                <button class="cb-jump" type="button" onclick='event.stopPropagation();jumpToHistory(${jsArg(kat)})'>→ Riwayat</button>
              </span>
              <span>${fmtRp(data.total)}</span>
            </div>
            <div class="cb-track"><div class="cb-fill" style="width:${(data.total/mx*100).toFixed(1)}%"></div></div>
          </div>
          ${subHtml}
        </div>`;
    }
  }).join('');

  if (btnShow) {
    if (totalItems > 8) {
      btnShow.style.display = 'block';
      btnShow.textContent = showAllCat ? 'Sembunyikan' : `Lihat Semua (${totalItems})`;
    } else {
      btnShow.style.display = 'none';
    }
  }

  if (btnExpandAll) {
    if (catView === 'cat' && hasAnySubs) {
      btnExpandAll.style.display = 'block';
      btnExpandAll.textContent = isAllExpanded ? 'Tutup Semua Rincian ↑' : 'Buka Semua Rincian ↓';
    } else {
      btnExpandAll.style.display = 'none';
    }
  }
}

// ---- RENTANG TANGGAL RIWAYAT ----
let lastHistPeriod = '';

// Tanggal Dari dan Sampai ikut dihitung. Kolom kosong berarti tanpa batas di sisi itu,
// dan urutan yang terbalik tetap dibaca benar.
function getHistRange() {
  const read = (id) => {
    const v = document.getElementById(id)?.value || '';
    return v >= '1900' ? v : ''; // abaikan tahun yang belum selesai diketik
  };
  const from = read('hist-from');
  const to = read('hist-to');
  return from && to && from > to ? { from: to, to: from } : { from, to };
}

function getRangeTrx() {
  const { from, to } = getHistRange();
  return allTrx.filter((t) => t.tanggal && (!from || t.tanggal >= from) && (!to || t.tanggal <= to));
}

// Tampilkan kolom tanggal hanya saat "Pilih tanggal…" dipakai. Isian awalnya mengikuti periode sebelumnya.
function syncHistRange() {
  const period = selMonth('hist-month-filter');
  const box = document.getElementById('hist-range');
  const from = document.getElementById('hist-from');
  const to = document.getElementById('hist-to');
  if (!box || !from || !to) return;
  if (period === 'custom' && lastHistPeriod !== 'custom' && !from.value && !to.value) {
    const today = todayISO();
    const base = isYearPeriod(lastHistPeriod) || isMonthPeriod(lastHistPeriod) ? lastHistPeriod : today.slice(0, 7);
    if (isYearPeriod(base)) {
      from.value = `${base}-01-01`;
      to.value = `${base}-12-31`;
    } else {
      const [y, m] = base.split('-').map(Number);
      from.value = `${base}-01`;
      to.value = `${base}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
    }
    if (to.value > today && from.value <= today) to.value = today;
  }
  lastHistPeriod = period;
  box.classList.toggle('hidden', period !== 'custom');
}

function getFilteredHistoryTrx() {
  const mon    = selMonth('hist-month-filter');
  const type   = document.getElementById('hist-type-filter')?.value || '';
  const urg    = document.getElementById('hist-urg-filter')?.value  || '';
  const util   = document.getElementById('hist-util-filter')?.value || ''; // Tambahan baru
  const search = (document.getElementById('hist-search')?.value || '').toLowerCase().trim();

  let trx = mon === 'custom' ? getRangeTrx() : getPeriodTrx(mon);
  if (type)   trx = trx.filter(t => t.type === type);
  if (urg)    trx = trx.filter(t => t.urgensi === urg);
  if (util)   trx = trx.filter(t => t.utilitas === util); // Tambahan baru
  if (histCatFilter) trx = trx.filter(t => t.kategori === histCatFilter || t.sub_kategori === histCatFilter);
  if (search) trx = trx.filter(t =>
    (t.deskripsi + t.kategori + t.sub_kategori).toLowerCase().includes(search)
  );
  return trx;
}

function jumpToMatrixHistory(urgensi, utilitas) {
  // Samakan bulan
  const mon = selMonth('dash-month-filter');
  document.getElementById('hist-month-filter').value = mon;
  
  // -- SAPU BERSIH FILTER KATEGORI & PENCARIAN --
  histCatFilter = ''; 
  const searchEl = document.getElementById('hist-search');
  if (searchEl) searchEl.value = '';
  
  // Set filter dropdown spesifik untuk matrix
  document.getElementById('hist-type-filter').value = 'out'; // Pastikan Pengeluaran
  document.getElementById('hist-urg-filter').value = urgensi;
  document.getElementById('hist-util-filter').value = utilitas;
  
  // Pindah halaman
  showPage('history');
}

// ---- HISTORY ----
function loadHistory() {
  syncHistRange();
  const trx = getFilteredHistoryTrx();

  // --- LOGIKA BARU: STATEFUL COLORING ---
  const currentMonth = todayISO().slice(0, 7);
  const filterIds = [
    { id: 'hist-month-filter', default: currentMonth },
    { id: 'hist-type-filter',  default: '' },
    { id: 'hist-urg-filter',   default: '' },
    { id: 'hist-util-filter',  default: '' }
  ];

  filterIds.forEach(f => {
    const el = document.getElementById(f.id);
    if (el) {
      // Jika nilai tidak sama dengan default, beri class 'active'
      if (el.value !== f.default && el.value !== 'all') {
        el.classList.add('active');
      } else {
        el.classList.remove('active');
      }
    }
  });
  // ---------------------------------------

  const chipEl = document.getElementById('hist-cat-chip');
  if (chipEl) {
    chipEl.innerHTML = histCatFilter
      ? `<button type="button" class="hist-filter-chip" onclick="histCatFilter='';loadHistory()">Filter: ${escapeHtml(histCatFilter)} ✕</button>`
      : '';
  }

  const totalIn  = trx.filter(t=>t.type==='in').reduce((s,t)=>s+t.nominal,0);
  const totalOut = trx.filter(t=>t.type==='out').reduce((s,t)=>s+t.nominal,0);
  const saldo    = totalIn - totalOut;

  document.getElementById('hist-summary').innerHTML = `
    <div class="hs-item"><div class="hs-label">Masuk</div><div class="hs-val" style="color:var(--in)">${fmtRp(totalIn)}</div></div>
    <div class="hs-item"><div class="hs-label">Keluar</div><div class="hs-val" style="color:var(--out)">${fmtRp(totalOut)}</div></div>
    <div class="hs-item"><div class="hs-label">Saldo</div><div class="hs-val" style="color:${saldo>=0?'var(--in)':'var(--out)'}">${saldo < 0 ? '−' : ''}${fmtRp(Math.abs(saldo))}</div></div>`;

  const listEl  = document.getElementById('history-list');
  const emptyEl = document.getElementById('hist-empty');
  if (!trx.length) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  const groups = {};
  trx.forEach(t => {
    const key = t.tanggal || 'unknown';
    if (!groups[key]) groups[key] = [];
    groups[key].push(t);
  });

  const sortedDates = Object.keys(groups).sort().reverse();
  listEl.innerHTML = sortedDates.map(date => {
    const items = groups[date];
    const net = items.reduce((sum, t) => sum + (t.type === 'in' ? t.nominal : -t.nominal), 0);
    const dayLabel = `${getIndonesianDayName(date) ? getIndonesianDayName(date) + ', ' : ''}${fmtDate(date)}`;
    return `
    <div class="trx-date-group"><span>${dayLabel}</span><span class="trx-day-total">${net < 0 ? '−' : '+'}${fmtRp(Math.abs(net))}</span></div>
    <div class="trx-day">${items.map(trxCard).join('')}</div>`;
  }).join('');
}

function exportCSV() {
  const trx = getFilteredHistoryTrx();
  if (!trx.length) {
    showToast('Tidak ada transaksi untuk diexport');
    return;
  }

  const rows = [
    ['ID', 'Tanggal', 'Tipe', 'Kategori', 'Sub Kategori', 'Deskripsi', 'Nominal', 'Urgensi', 'Utilitas'],
    ...trx.map((t) => [
      t.id_transaksi || '',
      t.tanggal || '',
      t.type === 'out' ? 'Pengeluaran' : 'Pemasukan',
      t.kategori || '',
      t.sub_kategori || '',
      t.deskripsi || '',
      t.nominal || 0,
      t.urgensi || '',
      t.utilitas || ''
    ])
  ];

  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const mon = selMonth('hist-month-filter');
  a.href = url;
  const { from, to } = getHistRange();
  a.download = `budget-${mon === 'custom' ? `${from || 'awal'}_${to || 'akhir'}` : mon}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---- TRX CARD ----
function trxCard(t) {
  const isOut = t.type === 'out';
  const badges = isOut ? `
    ${t.urgensi ? `<span class="tbadge ${t.urgensi==='Kebutuhan'?'b-need':'b-want'}">${escapeHtml(t.urgensi)}</span>` : ''}
    ${t.utilitas === 'Productive' ? `<span class="tbadge b-prod">Productive</span>` : ''}
  ` : '';
  return `
    <div class="trx-card" onclick='openTrxModal(${jsArg(JSON.stringify(t))})'>
      <div class="trx-left">
        <div class="trx-desc">${escapeHtml(t.deskripsi || '(tanpa deskripsi)')}</div>
        <div class="trx-meta">
          <span>${escapeHtml(t.kategori)}</span>${t.sub_kategori?`<span>· ${escapeHtml(t.sub_kategori)}</span>`:''}
          ${badges}
        </div>
      </div>
      <div class="trx-right">
        <div class="trx-amt ${isOut?'out':'in'}">${isOut?'−':'+'}${fmtRp(t.nominal)}</div>
      </div>
    </div>`;
}

// ---- TRX DETAIL MODAL ----
function openTrxModal(json) {
  const t = JSON.parse(json);
  const isOut = t.type === 'out';
  const rows = [
    ['Tanggal',   fmtDate(t.tanggal)],
    ['Tipe',      isOut ? 'Pengeluaran' : 'Pemasukan'],
    ['Kategori',  t.kategori],
    ['Sub Kategori', t.sub_kategori],
    ...(isOut ? [
      ['Urgensi',   t.urgensi],
      ['Utilitas',  t.utilitas],
    ] : []),
    ['ID Transaksi', t.id_transaksi || '–'],
  ].filter(([,v]) => v);

  document.getElementById('modal-content').innerHTML = `
    <h2 class="modal-title">${escapeHtml(t.deskripsi || '(tanpa deskripsi)')}</h2>
    <div style="font-size:24px;font-weight:500;color:${isOut?'var(--out)':'var(--in)'};margin-bottom:16px;">${isOut?'−':'+'}${fmtRp(t.nominal)}</div>
    <div style="margin-bottom:16px;">${rows.map(([k,v])=>`<div class="mdetail-row"><span class="mdetail-key">${escapeHtml(k)}</span><span class="mdetail-val">${escapeHtml(v)}</span></div>`).join('')}</div>
    <div class="modal-icon-actions">
      <button class="micon-btn dup" type="button" onclick='openDuplicateModal(${jsArg(JSON.stringify(t))})'>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>Duplikat</span>
      </button>
      <button class="micon-btn edit" type="button" onclick='openEditModal(${jsArg(JSON.stringify(t))})'>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg><span>Edit</span>
      </button>
      <button class="micon-btn del" type="button" onclick='confirmDelete(${jsArg(JSON.stringify(t))})'>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg><span>Hapus</span>
      </button>
      <button class="micon-btn close" type="button" onclick="closeModal()">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg><span>Tutup</span>
      </button>
    </div>`;
  openModal();
}

// ---- EDIT MODAL ----
function openEditModal(json) {
  const t = JSON.parse(json);
  const isOut = t.type === 'out';
  const cats = isOut ? CATS_OUT : CATS_IN;
  const catKeys = Object.keys(cats);
  const activeKat = catKeys.includes(t.kategori) ? t.kategori : (catKeys[0] || '');
  const subs = cats[activeKat] || [];
  const activeSub = subs.includes(t.sub_kategori) ? t.sub_kategori : (subs[0] || '');

  document.getElementById('modal-content').innerHTML = `
    <h2 class="modal-title">Edit Transaksi</h2>
    <div class="modal-banner"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg><span>Kamu sedang mengubah transaksi ${escapeHtml(fmtDate(t.tanggal))}, bukan membuat transaksi baru.</span></div>
    <div class="modal-field"><label>Deskripsi</label><input id="e-desc" value="${escapeHtml(t.deskripsi || '')}" /></div>
    <div class="modal-field"><label>Nominal (Rp)</label><input id="e-nominal" type="text" inputmode="numeric" value="${formatNominalInputValue(t.nominal)}" style="text-align:right" /></div>
    <div class="modal-field"><label>Tanggal</label><input id="e-tgl" type="date" value="${t.tanggal}" /></div>
    <div class="modal-field"><label>Kategori</label>
      <select id="e-kat" data-prev="${escapeHtml(activeKat)}" onchange="editUpdateSub(${isOut})">${catOptionsHtml(isOut ? 'out' : 'in', activeKat)}</select>
    </div>
    <div class="modal-field"><label>Sub Kategori</label>
      <select id="e-sub" data-prev="${escapeHtml(activeSub)}" onchange="handleSubSelect('e-kat', 'e-sub', '${isOut ? 'out' : 'in'}')">${subOptionsHtml(isOut ? 'out' : 'in', activeKat, activeSub)}</select>
    </div>
    ${isOut ? `
    <div class="modal-field"><label>Urgensi</label>
      <select id="e-urg"><option ${t.urgensi==='Kebutuhan'?'selected':''}>Kebutuhan</option><option ${t.urgensi==='Keinginan'?'selected':''}>Keinginan</option></select>
    </div>
    <div class="modal-field"><label>Utilitas</label>
      <select id="e-util"><option ${t.utilitas==='Consumptive'?'selected':''}>Consumptive</option><option ${t.utilitas==='Productive'?'selected':''}>Productive</option></select>
    </div>` : ''}
    <div class="modal-actions">
      <button class="mbtn sec" onclick='openTrxModal(${jsArg(JSON.stringify(t))})'>Batal</button>
      <button class="mbtn pri" onclick='doEdit(${jsArg(JSON.stringify(t))})'>Simpan perubahan</button>
    </div>
    <button class="mbtn-new" type="button" onclick='doDuplicate(${jsArg(JSON.stringify(t))}, this)'>Simpan sebagai transaksi baru</button>`;
  attachNominalFormatter('e-nominal');
  openModal();
}

function openDuplicateModal(json) {
  const t = JSON.parse(json);
  const isOut = t.type === 'out';
  const cats = isOut ? CATS_OUT : CATS_IN;
  const catKeys = Object.keys(cats);
  const activeKat = catKeys.includes(t.kategori) ? t.kategori : (catKeys[0] || '');
  const subs = cats[activeKat] || [];
  const activeSub = subs.includes(t.sub_kategori) ? t.sub_kategori : (subs[0] || '');

  document.getElementById('modal-content').innerHTML = `
    <h2 class="modal-title">Duplikasi Transaksi</h2>
    <div class="modal-field"><label>Deskripsi</label><input id="e-desc" value="${escapeHtml(t.deskripsi || '')}" /></div>
    <div class="modal-field"><label>Nominal (Rp)</label><input id="e-nominal" type="text" inputmode="numeric" value="${formatNominalInputValue(t.nominal)}" style="text-align:right" /></div>
    <div class="modal-field"><label>Tanggal</label><input id="e-tgl" type="date" value="${todayISO()}" /></div>
    <div class="modal-field"><label>Kategori</label>
      <select id="e-kat" data-prev="${escapeHtml(activeKat)}" onchange="editUpdateSub(${isOut})">${catOptionsHtml(isOut ? 'out' : 'in', activeKat)}</select>
    </div>
    <div class="modal-field"><label>Sub Kategori</label>
      <select id="e-sub" data-prev="${escapeHtml(activeSub)}" onchange="handleSubSelect('e-kat', 'e-sub', '${isOut ? 'out' : 'in'}')">${subOptionsHtml(isOut ? 'out' : 'in', activeKat, activeSub)}</select>
    </div>
    ${isOut ? `
    <div class="modal-field"><label>Urgensi</label>
      <select id="e-urg"><option ${t.urgensi==='Kebutuhan'?'selected':''}>Kebutuhan</option><option ${t.urgensi==='Keinginan'?'selected':''}>Keinginan</option></select>
    </div>
    <div class="modal-field"><label>Utilitas</label>
      <select id="e-util"><option ${t.utilitas==='Consumptive'?'selected':''}>Consumptive</option><option ${t.utilitas==='Productive'?'selected':''}>Productive</option></select>
    </div>` : ''}
    <div class="modal-actions">
      <button class="mbtn sec" onclick='openTrxModal(${jsArg(JSON.stringify(t))})'>Batal</button>
      <button class="mbtn pri" onclick='doDuplicate(${jsArg(JSON.stringify(t))})'>Simpan sebagai baru</button>
    </div>`;
  attachNominalFormatter('e-nominal');
  openModal();
}

function editUpdateSub(isOut) {
  handleCatSelect('e-kat', 'e-sub', isOut ? 'out' : 'in');
}

async function doEdit(json) {
  const orig  = JSON.parse(json);
  const isOut = orig.type === 'out';
  const updated = {
    ...orig,
    deskripsi:    document.getElementById('e-desc').value.trim() || '(tanpa deskripsi)',
    nominal:      parseNominalInputValue(document.getElementById('e-nominal').value),
    tanggal:      document.getElementById('e-tgl').value,
    kategori:     document.getElementById('e-kat').value,
    sub_kategori: document.getElementById('e-sub').value,
    ...(isOut ? { urgensi: document.getElementById('e-urg').value, utilitas: document.getElementById('e-util').value } : {})
  };
  if (!updated.nominal) { showToast('Isi nominal dulu'); return; }
  if (!updated.tanggal) { showToast('Isi tanggal dulu'); return; }

  // Indikator Loading Nyala
  const btn = document.querySelector('.modal-actions .mbtn.pri');
  const btnText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    await Sheets.updateTransaction(updated);
    closeModal(); // Modal baru ditutup SETELAH berhasil simpan
    showToast('Transaksi diperbarui', { undo: () => Sheets.updateTransaction(orig) });
    await refreshData();
  } catch(e) { 
    await showSaveError('Gagal update', e);
    if (btn) { btn.disabled = false; btn.textContent = btnText; }
  }
}

async function doDuplicate(json, btnEl) {
  const orig = JSON.parse(json);
  const isOut = orig.type === 'out';
  const duplicated = {
    type:         orig.type,
    deskripsi:    document.getElementById('e-desc').value.trim() || '(tanpa deskripsi)',
    nominal:      parseNominalInputValue(document.getElementById('e-nominal').value),
    tanggal:      document.getElementById('e-tgl').value || todayISO(),
    kategori:     document.getElementById('e-kat').value,
    sub_kategori: document.getElementById('e-sub').value,
    ...(isOut ? {
      urgensi:  document.getElementById('e-urg').value,
      utilitas: document.getElementById('e-util').value,
    } : { urgensi: '', utilitas: '' })
  };
  if (!duplicated.nominal) { showToast('Isi nominal dulu'); return; }
  if (!duplicated.tanggal) { showToast('Isi tanggal dulu'); return; }

  // Indikator Loading Nyala
  const btn = btnEl || document.querySelector('.modal-actions .mbtn.pri');
  const btnText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    const newId = await Sheets.addTransaction(duplicated);
    closeModal(); // Modal baru ditutup SETELAH berhasil simpan
    showToast(btnEl ? 'Tersimpan sebagai transaksi baru' : 'Transaksi diduplikasi', { undo: undoAdd(newId, duplicated.type) });
    await refreshData();
  } catch (e) {
    await showSaveError('Gagal duplikasi', e);
    if (btn) { btn.disabled = false; btn.textContent = btnText; }
  }
}

// ---- DELETE ----
function confirmDelete(json) {
  const t = JSON.parse(json);
  document.getElementById('modal-content').innerHTML = `
    <h2 class="modal-title">Hapus Transaksi?</h2>
    <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;">"${escapeHtml(t.deskripsi)}" — ${fmtRp(t.nominal)}<br>Aksi ini tidak bisa dibatalkan.</p>
    <div class="modal-actions">
      <button class="mbtn sec" onclick="closeModal()">Batal</button>
      <button class="mbtn del" onclick='doDelete(${jsArg(JSON.stringify(t))})'>Hapus</button>
    </div>`;
}

async function doDelete(json) {
  const t = JSON.parse(json);
  closeModal();
  try {
    showToast('Menghapus...');
    const res = await Sheets.deleteTransaction(t);
    if (res && res.already) {
      showToast('Transaksi sudah terhapus sebelumnya');
      await refreshData();
      return;
    }
    // Urungkan: tambahkan kembali dengan ID yang sama (barisnya bisa pindah ke baris kosong lain)
    showToast('Transaksi dihapus', { undo: () => Sheets.addTransaction(t) });
    await refreshData();
  } catch(e) { await showSaveError('Gagal hapus', e); }
}

// ---- INPUT TABS ----
function switchInputTab(tab) {
  document.getElementById('itab-ai').classList.toggle('active', tab === 'ai');
  document.getElementById('itab-manual').classList.toggle('active', tab === 'manual');
  document.getElementById('input-ai-section').classList.toggle('hidden', tab !== 'ai');
  document.getElementById('input-manual-section').classList.toggle('hidden', tab !== 'manual');
  const sub = document.getElementById('input-page-sub');
  if (sub) sub.textContent = tab === 'manual' ? 'Isi rincian transaksinya' : 'Ketik bebas, AI yang mengklasifikasikan';
  if (tab === 'manual') initManualForm();
}

// ---- AI INPUT ----
async function parseWithAI() {
  const txt = document.getElementById('ai-text').value.trim();
  if (!txt) { showToast('Tulis deskripsi transaksinya dulu'); return; }

  const btnEl   = document.getElementById('btn-parse');
  const loadEl  = document.getElementById('ai-loading');
  const errEl   = document.getElementById('ai-error');
  const resEl   = document.getElementById('ai-result');

  btnEl.disabled = true;
  loadEl.classList.remove('hidden');
  errEl.classList.add('hidden');
  resEl.classList.add('hidden');

  try {
    pendingTrx = await AI.parse(txt);
    showAIResult(pendingTrx, resEl, txt);
  } catch(e) {
    errEl.textContent = e.message;
    errEl.classList.remove('hidden');
  } finally {
    loadEl.classList.add('hidden');
    btnEl.disabled = false;
  }
}

function showAIResult(t, el, typed = '') {
  prepareAIDescription(t, typed);
  const isOut = t.type === 'out';
  const cats = isOut ? CATS_OUT : CATS_IN;
  const catKeys = Object.keys(cats);
  const activeKat = catKeys.includes(t.kategori) ? t.kategori : (catKeys[0] || '');
  const subs = cats[activeKat] || [];
  const activeSub = subs.includes(t.sub_kategori) ? t.sub_kategori : (subs[0] || '');
  const catOpts = catOptionsHtml(isOut ? 'out' : 'in', activeKat);
  const subOpts = subOptionsHtml(isOut ? 'out' : 'in', activeKat, activeSub);

  el.innerHTML = `
    <div class="rp-head">
      <div style="flex:1">
        <div style="font-size:12px;color:var(--text-3);margin-bottom:4px;text-transform:uppercase;letter-spacing:.05em">Deskripsi</div>
        <input class="rp-edit-input" id="pre-desc" value="${escapeHtml(t.deskripsi || '')}" oninput="renderAIDescOptions()" />
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:12px;color:var(--text-3);margin-bottom:4px;text-transform:uppercase;letter-spacing:.05em">Nominal</div>
        <input class="rp-edit-input" id="pre-nominal" type="text" inputmode="numeric" value="${formatNominalInputValue(t.nominal)}" style="text-align:right;width:120px" />
      </div>
      <div class="rp-desc-opts" id="pre-desc-opts"></div>
    </div>
    <div class="rp-fields">
      <div class="rp-row"><span class="rp-key">Tipe</span><span class="rp-val">${isOut?'↓ Pengeluaran':'↑ Pemasukan'}</span></div>
      <div class="rp-row"><span class="rp-key">Tanggal</span>
        <input class="rp-edit-input" id="pre-tgl" type="date" value="${t.tanggal}" style="width:auto;font-size:13px" />
      </div>
      <div class="rp-row"><span class="rp-key">Kategori</span>
        <select class="rp-edit-sel" id="pre-kat" data-prev="${escapeHtml(activeKat)}" onchange="previewUpdateSub(${isOut})">${catOpts}</select>
      </div>
      <div class="rp-row"><span class="rp-key">Sub Kategori</span>
        <select class="rp-edit-sel" id="pre-sub" data-prev="${escapeHtml(activeSub)}" onchange="handleSubSelect('pre-kat', 'pre-sub', '${isOut ? 'out' : 'in'}')">${subOpts}</select>
      </div>
      ${isOut ? `
      <div class="rp-row"><span class="rp-key">Urgensi</span>
        <select class="rp-edit-sel" id="pre-urg">
          <option ${t.urgensi==='Kebutuhan'?'selected':''}>Kebutuhan</option>
          <option ${t.urgensi==='Keinginan'?'selected':''}>Keinginan</option>
        </select>
      </div>
      <div class="rp-row"><span class="rp-key">Utilitas</span>
        <select class="rp-edit-sel" id="pre-util">
          <option ${t.utilitas==='Consumptive'?'selected':''}>Consumptive</option>
          <option ${t.utilitas==='Productive'?'selected':''}>Productive</option>
        </select>
      </div>` : ''}
    </div>
    <div class="rp-actions">
      <button class="btn-save" onclick="saveAI()">Simpan</button>
      <button class="btn-cancel" onclick="cancelAI()">Batal</button>
    </div>`;
  attachNominalFormatter('pre-nominal');
  renderAIDescOptions();
  el.classList.remove('hidden');
}

// ---- OPSI DESKRIPSI HASIL AI ----
// Kolom deskripsi terisi versi setia (kata-kata user). Versi Rapi dan Lengkap ditawarkan
// sebagai chip hanya jika isinya berbeda; baris teks asli muncul hanya jika AI mengubah kata.
let aiDesc = null;

function prepareAIDescription(t, typed) {
  const clean = (v) => String(v || '').replace(/\s+/g, ' ').trim();
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const asli = AI.originalText(typed, t.nominal);
  let setia = clean(t.deskripsi) || asli;
  const rapi = clean(t.deskripsi_rapi);
  // Jika versi Rapi hanya berbeda huruf kapital, pakai kapitalnya ("Saos abc" → "Saos ABC").
  // Tidak berlaku bila user memakai tanda kutip, karena isinya harus persis.
  const caps = (x) => (x.match(/\p{Lu}/gu) || []).length;
  if (rapi && same(rapi, setia) && caps(rapi) > caps(setia) && !/["\u201C\u201D]/.test(typed)) setia = rapi;
  const lengkap = clean(t.deskripsi_lengkap);
  t.deskripsi = setia;
  aiDesc = {
    setia,
    rapi: rapi && !same(rapi, setia) ? rapi : '',
    lengkap: lengkap && !same(lengkap, setia) && !same(lengkap, rapi) && !AI.addsGuess(lengkap, asli, setia, rapi) ? lengkap : '',
    asli: asli && AI.wordsChanged(asli, setia) ? asli : ''
  };
}

function renderAIDescOptions() {
  const box = document.getElementById('pre-desc-opts');
  const input = document.getElementById('pre-desc');
  if (!box || !input || !aiDesc) return;
  const chip = (key, label) => (aiDesc[key]
    ? `<button type="button" class="rp-chip${input.value === aiDesc[key] ? ' on' : ''}" aria-pressed="${input.value === aiDesc[key]}" onclick="pickAIDesc('${key}')"><b>${label}</b><span>${escapeHtml(aiDesc[key])}</span></button>`
    : '');
  const chips = chip('rapi', 'Rapi') + chip('lengkap', 'Lengkap');
  const orig = aiDesc.asli
    ? `<div class="rp-orig"><span>Kamu ketik: “${escapeHtml(aiDesc.asli)}”</span><button type="button" onclick="pickAIDesc('asli')">${input.value === aiDesc.asli ? 'Pakai hasil AI' : 'Pakai teks asli'}</button></div>`
    : '';
  box.innerHTML = (chips ? `<div class="rp-chips">${chips}</div>` : '') + orig;
}

// Ketuk sekali untuk memakai, ketuk lagi untuk kembali ke versi setia
function pickAIDesc(key) {
  const input = document.getElementById('pre-desc');
  if (!input || !aiDesc) return;
  input.value = input.value === aiDesc[key] ? aiDesc.setia : aiDesc[key];
  renderAIDescOptions();
}

function previewUpdateSub(isOut) {
  handleCatSelect('pre-kat', 'pre-sub', isOut ? 'out' : 'in');
}

async function saveAI() {
  if (!pendingTrx) return;
  const isOut = pendingTrx.type === 'out';
  const finalTrx = {
    ...pendingTrx,
    deskripsi:    document.getElementById('pre-desc')?.value    || pendingTrx.deskripsi,
    nominal:      parseNominalInputValue(document.getElementById('pre-nominal')?.value) || pendingTrx.nominal,
    tanggal:      document.getElementById('pre-tgl')?.value     || pendingTrx.tanggal,
    kategori:     document.getElementById('pre-kat')?.value     || pendingTrx.kategori,
    sub_kategori: document.getElementById('pre-sub')?.value     || pendingTrx.sub_kategori,
    ...(isOut ? {
      urgensi:  document.getElementById('pre-urg')?.value  || pendingTrx.urgensi,
      utilitas: document.getElementById('pre-util')?.value || pendingTrx.utilitas,
    } : {})
  };

  // Indikator Loading Nyala
  const btn = document.querySelector('#ai-result .btn-save');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    const newId = await Sheets.addTransaction(finalTrx);
    pendingTrx = null;
    document.getElementById('ai-text').value = '';
    document.getElementById('ai-result').classList.add('hidden');
    showToast('Transaksi tersimpan', { undo: undoAdd(newId, finalTrx.type) });
    await refreshData();
  } catch(e) { 
    await showSaveError('Gagal simpan', e);
    // Kembalikan tombol jika gagal
    if (btn) { btn.disabled = false; btn.textContent = 'Simpan'; }
  }
}

function cancelAI() {
  pendingTrx = null;
  document.getElementById('ai-result').classList.add('hidden');
}

// ---- MANUAL FORM ----
function initManualForm() {
  const wrap = document.getElementById('manual-form-wrap');
  if (!wrap) return;
  if (!wrap.innerHTML) wrap.innerHTML = buildManualForm();
  attachNominalFormatter('m-nominal');
  setManualType(manualType);
}

function buildManualForm() {
  return `
    <div class="manual-form">
      <div class="mf-tipe-row">
        <button class="tipe-btn active-out" id="m-btn-out" onclick="setManualType('out')">↓ Pengeluaran</button>
        <button class="tipe-btn" id="m-btn-in" onclick="setManualType('in')">↑ Pemasukan</button>
      </div>
      <div class="mf-field"><label>Deskripsi</label><input id="m-desc" placeholder="Makan siang, bayar listrik, gaji, dll" /></div>
      <div class="mf-field"><label>Nominal (Rp)</label><input id="m-nominal" type="text" inputmode="numeric" placeholder="50.000" style="text-align:right" /></div>
      <div class="mf-field"><label>Tanggal</label><input id="m-tgl" type="date" value="${todayISO()}" /></div>
      <div class="mf-field"><label>Kategori</label><select id="m-kat" onchange="updateManualKat()"></select></div>
      <div class="mf-field"><label>Sub Kategori</label><select id="m-sub" onchange="handleSubSelect('m-kat', 'm-sub', manualType)"></select></div>
      <div id="m-out-extras">
        <div class="mf-field"><label>Urgensi</label>
          <select id="m-urg"><option>Kebutuhan</option><option>Keinginan</option></select>
        </div>
        <div class="mf-field"><label>Utilitas</label>
          <select id="m-util"><option>Consumptive</option><option>Productive</option></select>
        </div>
      </div>
      <button class="btn-save" style="width:100%;margin-top:4px;" onclick="saveManual()">Simpan Transaksi</button>
    </div>`;
}

function setManualType(type) {
  manualType = type;
  const isOut = type === 'out';
  document.getElementById('m-btn-out').className = 'tipe-btn' + (isOut ? ' active-out' : '');
  document.getElementById('m-btn-in').className  = 'tipe-btn' + (!isOut ? ' active-in' : '');
  document.getElementById('m-out-extras').style.display = isOut ? '' : 'none';
  updateManualKat();
}

function updateManualKat() {
  const katEl = document.getElementById('m-kat');
  const subEl = document.getElementById('m-sub');
  if (!katEl || !subEl) return;
  const type = manualType;

  // Pilihan "+ Kategori baru…": kembalikan pilihan lama lalu buka jendela tambah
  if (katEl.value === NEW_OPT) {
    katEl.value = katEl.dataset.prev || (katEl.options[0] ? katEl.options[0].value : '');
    openCategoryDialog({ mode: 'cat', type, onDone: (kat, sub) => fillCatSelects('m-kat', 'm-sub', type, kat, sub) });
    return;
  }

  const catKeys = Object.keys(catsFor(type));
  const prevKat = katEl.value;
  if (!catKeys.length) {
    katEl.innerHTML = '';
    subEl.innerHTML = '';
    return;
  }

  const activeKat = catKeys.includes(prevKat) ? prevKat : catKeys[0];
  const prevSub = subEl.value;
  const subs = catsFor(type)[activeKat] || [];
  const activeSub = subs.includes(prevSub) ? prevSub : (subs[0] || '');
  fillCatSelects('m-kat', 'm-sub', type, activeKat, activeSub);
}

async function saveManual() {
  const isOut = manualType === 'out';
  const trx = {
    type:         manualType,
    deskripsi:    document.getElementById('m-desc').value.trim() || '(tanpa deskripsi)',
    nominal:      parseNominalInputValue(document.getElementById('m-nominal').value),
    tanggal:      document.getElementById('m-tgl').value,
    kategori:     document.getElementById('m-kat').value,
    sub_kategori: document.getElementById('m-sub').value,
    ...(isOut ? {
      urgensi:  document.getElementById('m-urg').value,
      utilitas: document.getElementById('m-util').value,
    } : { urgensi: '', utilitas: '' })
  };
  if (!trx.nominal) { showToast('Isi nominal dulu'); return; }
  if (!trx.tanggal) { showToast('Isi tanggal dulu'); return; }

  // Indikator Loading Nyala
  const btn = document.querySelector('.manual-form .btn-save');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    const newId = await Sheets.addTransaction(trx);
    showToast('Tersimpan', { undo: undoAdd(newId, trx.type) });
    document.getElementById('m-desc').value   = '';
    document.getElementById('m-nominal').value = '';
    document.getElementById('m-tgl').value    = todayISO();
    await refreshData();
  } catch(e) { 
    await showSaveError('Gagal simpan', e, false); // tanpa muat ulang, supaya isian form tidak hilang
  } finally {
    // Indikator Loading Mati
    if (btn) { btn.disabled = false; btn.textContent = 'Simpan Transaksi'; }
  }
}

// ---- TEMA ----
function setTheme(pref) {
  try { localStorage.setItem('bt_theme', pref); } catch (e) {}
  if (typeof window.applyTheme === 'function') window.applyTheme();
  onThemeChanged();
}

// Dipanggil juga oleh skrip di index.html saat tema perangkat berubah (mode Otomatis)
function onThemeChanged() {
  const pref = localStorage.getItem('bt_theme') || 'auto';
  document.querySelectorAll('#theme-switch .theme-opt').forEach((b) => b.classList.toggle('active', b.dataset.themeOpt === pref));
  if (document.getElementById('app') && !document.getElementById('app').classList.contains('hidden')) loadDashboard();
}
window.onThemeChanged = onThemeChanged;

// ============================================
// TAMBAH KATEGORI & SUB KATEGORI DARI APLIKASI
// Pilihan "+ Kategori baru…" / "+ Sub kategori baru…" ada di setiap dropdown kategori.
// Hanya menambah; mengganti nama dan menghapus tetap lewat spreadsheet karena nama
// kategori tersimpan di transaksi lama dan aturan budget.
// ============================================
const NEW_OPT = '__new__';
let catDlg = null;

function catsFor(type) { return type === 'out' ? CATS_OUT : CATS_IN; }

function catOptionsHtml(type, active) {
  const keys = Object.keys(catsFor(type) || {});
  return keys.map((c) => `<option value="${escapeHtml(c)}"${c === active ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')
    + (keys.length ? `<option value="${NEW_OPT}">+ Kategori baru…</option>` : '');
}

function subOptionsHtml(type, kat, active) {
  const cats = catsFor(type) || {};
  if (!cats[kat]) return '';
  const subs = cats[kat];
  const opts = subs.length
    ? subs.map((s) => `<option value="${escapeHtml(s)}"${s === active ? ' selected' : ''}>${escapeHtml(s)}</option>`).join('')
    : '<option value="">–</option>';
  return opts + `<option value="${NEW_OPT}">+ Sub kategori baru…</option>`;
}

function fillCatSelects(katId, subId, type, kat, sub) {
  const katEl = document.getElementById(katId);
  const subEl = document.getElementById(subId);
  if (katEl) { katEl.innerHTML = catOptionsHtml(type, kat); katEl.value = kat; katEl.dataset.prev = kat; }
  if (subEl) {
    subEl.innerHTML = subOptionsHtml(type, kat, sub);
    if (sub) subEl.value = sub;
    subEl.dataset.prev = subEl.value;
  }
}

// Dipanggil saat dropdown Kategori berubah (form Edit, Duplikasi, hasil AI)
function handleCatSelect(katId, subId, type) {
  const katEl = document.getElementById(katId);
  const subEl = document.getElementById(subId);
  if (!katEl || !subEl) return;
  if (katEl.value === NEW_OPT) {
    katEl.value = katEl.dataset.prev || katEl.options[0].value;
    openCategoryDialog({ mode: 'cat', type, onDone: (kat, sub) => fillCatSelects(katId, subId, type, kat, sub) });
    return;
  }
  katEl.dataset.prev = katEl.value;
  subEl.innerHTML = subOptionsHtml(type, katEl.value, '');
  subEl.dataset.prev = subEl.value;
}

// Dipanggil saat dropdown Sub Kategori berubah (semua form)
function handleSubSelect(katId, subId, type) {
  const katEl = document.getElementById(katId);
  const subEl = document.getElementById(subId);
  if (!katEl || !subEl) return;
  if (subEl.value === NEW_OPT) {
    subEl.value = subEl.dataset.prev || subEl.options[0].value;
    openCategoryDialog({ mode: 'sub', type, kategori: katEl.value, onDone: (kat, sub) => fillCatSelects(katId, subId, type, kat, sub) });
    return;
  }
  subEl.dataset.prev = subEl.value;
}

// mode: 'cat' (kategori baru + sub pertama), 'sub' (sub baru di kategori tertentu),
//       'any' (dari Pengaturan: pilih jenis dan kategori dulu)
function openCategoryDialog(opts) {
  catDlg = { mode: opts.mode, type: opts.type || 'out', kategori: opts.kategori || '', onDone: opts.onDone || null };
  renderCategoryDialog();
  document.getElementById('cat-overlay').classList.remove('hidden');
  const first = document.querySelector('#cat-dialog input:not([hidden]), #cat-dialog select');
  if (first) setTimeout(() => first.focus(), 50);
}

function closeCategoryDialog() {
  document.getElementById('cat-overlay').classList.add('hidden');
  catDlg = null;
}

function renderCategoryDialog() {
  const d = catDlg;
  const typeLabel = d.type === 'out' ? 'pengeluaran' : 'pemasukan';
  let title, sub, body;

  if (d.mode === 'cat') {
    title = 'Kategori baru';
    sub = `Untuk ${typeLabel}`;
    body = `
      <div class="modal-field"><label for="cd-kat">Nama kategori</label><input id="cd-kat" maxlength="60" autocomplete="off" /></div>
      <div class="modal-field"><label for="cd-sub">Sub kategori pertama</label><input id="cd-sub" maxlength="60" autocomplete="off" /></div>
      <p class="cd-help">Setiap kategori perlu minimal satu sub kategori.</p>`;
  } else if (d.mode === 'sub') {
    title = 'Sub kategori baru';
    sub = `Di kategori ${escapeHtml(d.kategori)}`;
    body = `<div class="modal-field"><label for="cd-sub">Nama sub kategori</label><input id="cd-sub" maxlength="60" autocomplete="off" /></div>`;
  } else {
    title = 'Tambah kategori atau sub';
    sub = 'Ditulis ke sheet Kategori ' + (d.type === 'out' ? 'Out' : 'In');
    const keys = Object.keys(catsFor(d.type) || {});
    const parent = d.kategori && keys.includes(d.kategori) ? d.kategori : NEW_OPT;
    const isNew = parent === NEW_OPT;
    body = `
      <div class="modal-field"><label>Jenis</label>
        <div class="theme-switch">
          <button type="button" class="theme-opt${d.type === 'out' ? ' active' : ''}" onclick="switchCategoryDialogType('out')">Pengeluaran</button>
          <button type="button" class="theme-opt${d.type === 'in' ? ' active' : ''}" onclick="switchCategoryDialogType('in')">Pemasukan</button>
        </div>
      </div>
      <div class="modal-field"><label for="cd-parent">Kategori</label>
        <select id="cd-parent" onchange="catDlg.kategori = this.value === '${NEW_OPT}' ? '' : this.value; renderCategoryDialog()">
          <option value="${NEW_OPT}"${isNew ? ' selected' : ''}>+ Kategori baru…</option>
          ${keys.map((c) => `<option value="${escapeHtml(c)}"${c === parent ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>
      ${isNew ? '<div class="modal-field"><label for="cd-kat">Nama kategori</label><input id="cd-kat" maxlength="60" autocomplete="off" /></div>' : ''}
      <div class="modal-field"><label for="cd-sub">${isNew ? 'Sub kategori pertama' : 'Nama sub kategori'}</label><input id="cd-sub" maxlength="60" autocomplete="off" /></div>
      ${isNew ? '<p class="cd-help">Setiap kategori perlu minimal satu sub kategori.</p>' : ''}`;
  }

  document.getElementById('cat-dialog').innerHTML = `
    <h2 class="modal-title" style="margin-bottom:4px">${title}</h2>
    <p class="cd-sub">${sub}</p>
    <form id="cd-form" onsubmit="event.preventDefault(); submitCategoryDialog()">
      ${body}
      <p class="cd-err hidden" id="cd-err" role="alert"></p>
      <div class="modal-actions">
        <button type="button" class="mbtn sec" onclick="closeCategoryDialog()">Batal</button>
        <button type="submit" class="mbtn pri" id="cd-save">Tambah</button>
      </div>
    </form>`;
}

function switchCategoryDialogType(type) {
  if (!catDlg) return;
  catDlg.type = type;
  catDlg.kategori = '';
  renderCategoryDialog();
}

function showCategoryDialogError(msg) {
  const el = document.getElementById('cd-err');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

async function submitCategoryDialog() {
  const d = catDlg;
  if (!d) return;
  const val = (id) => (document.getElementById(id)?.value || '').trim();
  const parent = document.getElementById('cd-parent')?.value;
  const isNew = d.mode === 'cat' || (d.mode === 'any' && parent === NEW_OPT);
  const kategori = isNew ? val('cd-kat') : (d.mode === 'sub' ? d.kategori : parent);
  const sub = val('cd-sub');
  const cats = catsFor(d.type) || {};
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  if (isNew && !kategori) return showCategoryDialogError('Isi nama kategori');
  if (!sub) return showCategoryDialogError(isNew ? 'Isi sub kategori pertama' : 'Isi nama sub kategori');
  if (isNew) {
    const dup = Object.keys(cats).find((c) => same(c, kategori));
    if (dup) return showCategoryDialogError(`Kategori "${dup}" sudah ada`);
  } else {
    if (!cats[kategori]) return showCategoryDialogError('Kategori tidak ditemukan. Muat ulang data.');
    const dup = cats[kategori].find((s) => same(s, sub));
    if (dup) return showCategoryDialogError(`Sub kategori "${dup}" sudah ada di ${kategori}`);
  }

  const btn = document.getElementById('cd-save');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
  try {
    const res = await Sheets.addCategory({ type: d.type, kategori, sub, isNew });
    const finalKat = res.kategori || kategori;
    const finalSub = res.sub || sub;
    addCategoryLocal(d.type, finalKat, finalSub, isNew);
    const onDone = d.onDone;
    closeCategoryDialog();
    renderCategorySummary();
    if (onDone) onDone(finalKat, finalSub);
    showToast(res.warning || (isNew ? `Kategori ${finalKat} ditambahkan` : `Sub kategori ${finalSub} ditambahkan`));
  } catch (e) {
    const outdated = /Action tidak valid/i.test(e.message);
    showCategoryDialogError(outdated ? 'Apps Script belum versi terbaru. Deploy ulang Code.gs lalu coba lagi.' : e.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Tambah'; }
  }
}

// Perbarui daftar kategori di memori dengan urutan yang sama seperti di sheet:
// sub baru di akhir kelompoknya, kategori baru sebelum kategori terakhir.
function addCategoryLocal(type, kategori, sub, isNew) {
  const cats = catsFor(type) || {};
  let next;
  if (isNew) {
    const keys = Object.keys(cats);
    next = {};
    keys.forEach((k, i) => {
      if (i === keys.length - 1 && keys.length > 1) next[kategori] = [sub];
      next[k] = cats[k];
    });
    if (!next[kategori]) next[kategori] = [sub];
  } else {
    next = { ...cats, [kategori]: [...(cats[kategori] || []), sub] };
  }
  if (type === 'out') CATS_OUT = next; else CATS_IN = next;
}

function renderCategorySummary() {
  const label = (cats) => {
    const keys = Object.keys(cats || {});
    if (!keys.length) return 'Belum dimuat';
    const subs = keys.reduce((n, k) => n + (cats[k] || []).length, 0);
    return `${keys.length} kategori · ${subs} sub`;
  };
  const outEl = document.getElementById('cat-count-out');
  const inEl = document.getElementById('cat-count-in');
  if (outEl) outEl.textContent = label(CATS_OUT);
  if (inEl) inEl.textContent = label(CATS_IN);
}

// ---- SETTINGS ----
function loadSettingsForm() {
  renderCategorySummary();
  const themePref = localStorage.getItem('bt_theme') || 'auto';
  document.querySelectorAll('#theme-switch .theme-opt').forEach((b) => b.classList.toggle('active', b.dataset.themeOpt === themePref));
  document.getElementById('cfg-sheet-id').value  = getCfg(CFG.SHEET_ID);
  document.getElementById('cfg-google-key').value = getCfg(CFG.GOOGLE_KEY);
  document.getElementById('cfg-gemini-key').value = getCfg(CFG.GEMINI_KEY);
  document.getElementById('cfg-script-url').value = getCfg(CFG.SCRIPT_URL);
  document.getElementById('cfg-sheet-in').value   = getCfg(CFG.SHEET_IN, DEF_SHEET_IN);
  document.getElementById('cfg-sheet-out').value  = getCfg(CFG.SHEET_OUT, DEF_SHEET_OUT);
}

async function saveSettings() {
  const isConfirmed = confirm("Apakah anda yakin ingin menyimpan pengaturan?");
  if (!isConfirmed) {
    showToast('Simpan dibatalkan');
    return;
  }

  setCfg(CFG.SHEET_ID,   document.getElementById('cfg-sheet-id').value.trim());
  setCfg(CFG.GOOGLE_KEY, document.getElementById('cfg-google-key').value.trim());
  setCfg(CFG.GEMINI_KEY, document.getElementById('cfg-gemini-key').value.trim());
  setCfg(CFG.SCRIPT_URL, document.getElementById('cfg-script-url').value.trim());
  setCfg(CFG.SHEET_IN,   document.getElementById('cfg-sheet-in').value.trim()  || DEF_SHEET_IN);
  setCfg(CFG.SHEET_OUT,  document.getElementById('cfg-sheet-out').value.trim() || DEF_SHEET_OUT);

  const msg = document.getElementById('settings-msg');
  msg.textContent = 'Pengaturan tersimpan!';
  msg.className   = 'settings-msg ok';
  msg.classList.remove('hidden');
  setTimeout(() => msg.classList.add('hidden'), 2500);

  refreshData().then(() => {
    populateMonthFilters();
    loadDashboard();
  });
}

// ---- MODAL ----
function openModal()  { document.getElementById('modal-overlay').classList.remove('hidden'); }
function closeModal() { document.getElementById('modal-overlay').classList.add('hidden'); }

// ---- TOAST ----
// opts.undo: fungsi async yang membatalkan perubahan terakhir. Hanya satu perubahan
// terakhir yang bisa diurungkan, dan hanya selama pesannya tampil (8 detik).
// Tidak ada riwayat yang disimpan: begitu pesan hilang, data lamanya ikut hilang.
let _tt;
let _undoFn = null;
const UNDO_MS = 8000;

function showToast(msg, opts = {}) {
  const el = document.getElementById('toast');
  _undoFn = typeof opts.undo === 'function' ? opts.undo : null;
  el.textContent = '';
  const text = document.createElement('span');
  text.textContent = msg;
  el.appendChild(text);
  if (_undoFn) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo';
    btn.textContent = 'Urungkan';
    btn.addEventListener('click', runUndo);
    el.appendChild(btn);
  }
  el.classList.toggle('has-action', !!_undoFn);
  el.classList.remove('hidden');
  clearTimeout(_tt);
  _tt = setTimeout(() => { el.classList.add('hidden'); _undoFn = null; }, opts.ms || (_undoFn ? UNDO_MS : 2800));
}

// Pesan gagal tampil lebih lama supaya sempat dibaca. Daftar dimuat ulang dulu, jadi yang terlihat
// di layar selalu sama dengan isi sheet walau penyimpanannya bermasalah.
async function showSaveError(prefix, e, reload = true) {
  if (reload && e.unconfirmed) await refreshData();
  showToast(`${prefix}: ${e.message}`, { ms: 7000 });
}

async function runUndo() {
  const fn = _undoFn;
  if (!fn) return;
  _undoFn = null;
  showToast('Mengurungkan...');
  try {
    await fn();
    showToast('Perubahan diurungkan');
    await refreshData();
  } catch (e) {
    await showSaveError('Gagal mengurungkan', e);
  }
}

// Urungkan transaksi yang baru ditambahkan: hapus lagi lewat ID-nya
function undoAdd(id, type) {
  if (!id) return null;
  return () => Sheets.deleteTransaction({ id_transaksi: id, type });
}

// ============================================
// LOGIKA HALAMAN BUDGETING
// ============================================

let budgetRules = JSON.parse(localStorage.getItem('budget_rules')) || [];
let editBudgetId = null;

// ---- SINKRON PER ITEM ----
// Aturan budget & pengingat disimpan SATU BARIS per perubahan (upsert / remove berdasarkan ID),
// bukan menimpa seluruh sheet. Dengan begitu perangkat yang datanya belum termuat
// tidak bisa menghapus data perangkat lain.
function budgetRuleRow(r) {
  return [r.id || '', r.scope || '', r.target || '', r.type || '', r.base || '', r.baseTarget || '', r.limit || 0];
}

function billReminderRow(r) {
  return [
    r.id || '', r.name || '', r.nominal || 0, r.freq || '', r.interval || 1, r.timing || '', r.date || '',
    r.kategori || '', r.sub_kategori || '', r.urgensi || '', r.utilitas || '', r.settled_history || ''
  ];
}

// item ada di daftar lokal → simpan barisnya; sudah tidak ada → hapus barisnya di sheet
async function syncItemToCloud(sheet, id, item, toRow, label) {
  if (!getCfg(CFG.SCRIPT_URL) || !id) return;
  try {
    if (item) await Sheets.post({ action: 'upsert', sheet, id, values: toRow(item) });
    else      await Sheets.post({ action: 'remove', sheet, id });
  } catch (e) {
    console.error('Gagal sinkron ' + sheet, e);
    const outdated = /Action tidak valid/i.test(e.message);
    showToast(outdated
      ? 'Apps Script belum versi terbaru. Deploy ulang Code.gs agar ' + label + ' tersimpan.'
      : label + ' belum tersimpan ke Sheets: ' + e.message);
  }
}

function syncBudgetRuleToCloud(id) {
  return syncItemToCloud('BudgetRules', id, budgetRules.find((r) => r.id === id), budgetRuleRow, 'Aturan budget');
}

async function fetchBudgetRulesFromCloud() {
  const url = getCfg(CFG.SCRIPT_URL);
  if (!url) return;
  try {
    const res = await fetch(`${url}?action=get_rules`);
    if (!res.ok) return;
    const json = await res.json();
    
    // Perbaikan: Baca json.data, bukan json.values
    if (json && json.ok && Array.isArray(json.data)) {
      let parsedData = [];
      
      // Jika length > 1, berarti ada aturan (baris 0 adalah Header)
      if (json.data.length > 1) {
        const rows = json.data.slice(1);
        parsedData = rows.map(r => ({
          id: r[0],
          scope: r[1],
          target: r[2],
          type: r[3],
          base: r[4] === '' ? null : r[4],
          baseTarget: r[5] === '' ? null : r[5],
          limit: parseInt(r[6], 10) || 0
        }));
      }
      
      budgetRules = parsedData;
      localStorage.setItem('budget_rules', JSON.stringify(parsedData));
      
      if (typeof renderBudgetRules === 'function') renderBudgetRules();
      if (typeof checkBudgetAlerts === 'function') checkBudgetAlerts();
    }
  } catch(e) {
    console.error('Failed to fetch budget rules', e);
  }
}

function syncBillReminderToCloud(id) {
  return syncItemToCloud('Reminders', id, billReminders.find((r) => r.id === id), billReminderRow, 'Pengingat');
}

async function fetchBillRemindersFromCloud() {
  const url = getCfg(CFG.SCRIPT_URL);
  if (!url) return;
  try {
    const res = await fetch(`${url}?action=get_reminders`);
    if (!res.ok) return;
    const json = await res.json();
    
    if (json && json.ok && Array.isArray(json.data)) {
      let parsedData = [];
      
      if (json.data.length > 1) {
        const rows = json.data.slice(1);
        parsedData = rows.map(r => ({
          id: r[0],
          name: r[1],
          nominal: parseFloat(r[2]) || 0,
          freq: r[3],
          interval: parseInt(r[4], 10) || 1,
          timing: r[5],
          date: (() => {
            const d = new Date(r[6]);
            if (!isNaN(d.getTime())) {
              const y = d.getFullYear();
              const m = String(d.getMonth() + 1).padStart(2, '0');
              const day = String(d.getDate()).padStart(2, '0');
              return `${y}-${m}-${day}`;
            }
            return String(r[6] || '').slice(0, 10);
          })(),
          kategori: r[7] || '',
          sub_kategori: r[8] || '',
          urgensi: r[9] || '',
          utilitas: r[10] || '',
          settled_history: (() => {
            const raw = String(r[11] || '').trim();
            // Jika kosong atau mengandung koma (multi-bulan), biarkan teks aslinya
            if (!raw || raw.includes(',')) return raw;
            
            // Jika tunggal dan tidak sengaja ter-parse jadi ISO Timestamp lengkap oleh Google Sheets
            const d = new Date(raw);
            if (!isNaN(d.getTime()) && (raw.includes('T') || raw.length > 10)) {
              const y = d.getFullYear();
              const m = String(d.getMonth() + 1).padStart(2, '0');
              const day = String(d.getDate()).padStart(2, '0');
              return `${y}-${m}-${day}`;
            }
            return raw;
          })()
        }));
      }
      
      billReminders = parsedData;
      localStorage.setItem('bill_reminders', JSON.stringify(parsedData));
      isRemindersFetched = true;
      
      if (typeof renderBillReminders === 'function') renderBillReminders();
      if (typeof checkBudgetAlerts === 'function') checkBudgetAlerts();
    }
  } catch(e) {
    console.error('Failed to fetch bill reminders', e);
  }
}

function loadBudgeting() {
  renderBudgetRules();
  toggleBudgetScope();
  toggleBudgetType();
}

// 1. Tampilkan Target Berdasarkan Cakupan
function toggleBudgetScope() {
  const scope = document.getElementById('budget-scope').value;
  const targetRow = document.getElementById('budget-target-row');
  const targetSel = document.getElementById('budget-target');
  const targetLabel = document.getElementById('budget-target-label');
  
  targetSel.innerHTML = '';
  if (scope === 'all') {
    targetRow.classList.add('hidden');
  } else if (scope === 'kategori') {
    targetRow.classList.remove('hidden');
    targetLabel.textContent = 'Pilih Kategori';
    Object.keys(CATS_OUT || {}).forEach(c => targetSel.innerHTML += `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`);
  } else if (scope === 'sub') {
    targetRow.classList.remove('hidden');
    targetLabel.textContent = 'Pilih Sub-Kategori';
    Object.keys(CATS_OUT || {}).forEach(c => {
      const subs = CATS_OUT[c] || [];
      subs.forEach(s => targetSel.innerHTML += `<option value="${escapeHtml(s)}">${escapeHtml(s)} (${escapeHtml(c)})</option>`);
    });
  } else if (scope === 'urgensi') {
    targetRow.classList.remove('hidden');
    targetLabel.textContent = 'Pilih Urgensi';
    ['Kebutuhan', 'Keinginan'].forEach(u => targetSel.innerHTML += `<option value="${u}">${u}</option>`);
  } else if (scope === 'utilitas') {
    targetRow.classList.remove('hidden');
    targetLabel.textContent = 'Pilih Utilitas';
    ['Consumptive', 'Productive'].forEach(ut => targetSel.innerHTML += `<option value="${ut}">${ut}</option>`);
  }
}

// 2. Tampilkan Pembanding & Label Berdasarkan Tipe
function toggleBudgetType() {
  const type = document.getElementById('budget-type').value;
  const baseRow = document.getElementById('budget-base-row');
  const limitLabel = document.getElementById('budget-limit-label');
  const limitInput = document.getElementById('budget-limit');

  limitInput.value = ''; // Selalu kosongkan saat ganti tipe

  if (type === 'percent') {
    baseRow.classList.remove('hidden');
    limitLabel.textContent = 'Batas Persentase (%)';
    limitInput.placeholder = 'Contoh: 15';
  } else {
    baseRow.classList.add('hidden');
    limitLabel.textContent = 'Batas Nominal (Rp)';
    limitInput.placeholder = '0';
    const baseTargetRow = document.getElementById('budget-base-target-row');
    if (baseTargetRow) baseTargetRow.classList.add('hidden');
  }
  toggleBudgetBase();
}

function toggleBudgetBase() {
  const base = document.getElementById('budget-base').value;
  const row = document.getElementById('budget-base-target-row');
  const sel = document.getElementById('budget-base-target');
  const label = document.getElementById('budget-base-target-label');
  if (!row || !sel) return;
  
  sel.innerHTML = '';
  if (base === 'in' || base === 'out' || document.getElementById('budget-type').value !== 'percent') {
    row.classList.add('hidden');
  } else if (base === 'kategori') {
    row.classList.remove('hidden');
    label.textContent = 'Pilih Kategori Pembanding';
    const allCats = [...Object.keys(CATS_IN || {}), ...Object.keys(CATS_OUT || {})];
    const uniqueCats = [...new Set(allCats)];
    uniqueCats.forEach(c => sel.innerHTML += `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`);
  } else if (base === 'sub') {
    row.classList.remove('hidden');
    label.textContent = 'Pilih Sub-Kategori Pembanding';
    
    const combinedCats = {};
    for (let c in (CATS_IN || {})) combinedCats[c] = [...(CATS_IN[c] || [])];
    for (let c in (CATS_OUT || {})) {
      if (!combinedCats[c]) combinedCats[c] = [];
      combinedCats[c] = [...new Set([...combinedCats[c], ...(CATS_OUT[c] || [])])];
    }
    
    Object.keys(combinedCats).forEach(c => {
      combinedCats[c].forEach(s => sel.innerHTML += `<option value="${escapeHtml(s)}">${escapeHtml(s)} (${escapeHtml(c)})</option>`);
    });
  }
}

// 3. Format Otomatis: Ribuan (Rp) vs Puluhan (%)
function formatBudgetLimit(el) {
  const type = document.getElementById('budget-type').value;
  let val = el.value.replace(/[^0-9]/g, ''); // Hapus semua selain angka
  
  if (!val) {
    el.value = '';
    return;
  }

  if (type === 'nominal') {
    el.value = parseInt(val, 10).toLocaleString('id-ID');
  } else {
    let num = parseInt(val, 10);
    if (num > 100) num = 100; // Persen mentok di 100
    el.value = num;
  }
}

// 4. Tombol Tambah Aturan (Selesai Diperbaiki)
function addBudgetRule() {
  const scope = document.getElementById('budget-scope').value;
  const target = document.getElementById('budget-target').value;
  const type = document.getElementById('budget-type').value;
  const base = document.getElementById('budget-base').value;
  const baseTarget = document.getElementById('budget-base-target')?.value || null;
  const limitRaw = document.getElementById('budget-limit').value.replace(/[^0-9]/g, '');
  const limit = parseInt(limitRaw, 10);

  if (!limitRaw || isNaN(limit) || limit <= 0) {
    alert('Masukkan batas nominal atau persentase dengan benar!');
    return;
  }

  const editedBudgetId = editBudgetId;
  if (editBudgetId) {
    const idx = budgetRules.findIndex(x => x.id === editBudgetId);
    if (idx !== -1) {
      budgetRules[idx].scope = scope;
      budgetRules[idx].target = scope === 'all' ? 'Semua Pengeluaran' : target;
      budgetRules[idx].type = type;
      budgetRules[idx].base = type === 'percent' ? base : null;
      budgetRules[idx].baseTarget = (type === 'percent' && (base === 'kategori' || base === 'sub')) ? baseTarget : null;
      budgetRules[idx].limit = limit;
    }
  } else {
    const newRule = {
      id: 'br_' + Date.now(),
      scope: scope,
      target: scope === 'all' ? 'Semua Pengeluaran' : target,
      type: type,
      base: type === 'percent' ? base : null,
      baseTarget: (type === 'percent' && (base === 'kategori' || base === 'sub')) ? baseTarget : null,
      limit: limit
    };
    budgetRules.push(newRule);
  }

  localStorage.setItem('budget_rules', JSON.stringify(budgetRules));
  
  cancelBudgetEdit();
  renderBudgetRules();
  loadDashboard(); // Update peringatan di dashboard
  syncBudgetRuleToCloud(editedBudgetId || budgetRules[budgetRules.length - 1].id);
}

function cancelBudgetEdit() {
  editBudgetId = null;

  document.getElementById('budget-scope').value = 'all';
  toggleBudgetScope();

  document.getElementById('budget-type').value = 'nominal';
  toggleBudgetType();

  document.getElementById('budget-limit').value = '';

  const badge = document.getElementById('budget-edit-badge');
  if (badge) badge.classList.add('hidden');

  const cancelBtn = document.getElementById('btn-cancel-budget');
  if (cancelBtn) cancelBtn.classList.add('hidden');

  const formCard = document.getElementById('budget-form-card');
  if (formCard) {
    formCard.classList.add('hidden');
    formCard.classList.remove('is-editing');
  }

  const toggleBtn = document.getElementById('btn-toggle-budget-form');
  if (toggleBtn) {
    toggleBtn.textContent = '+ Aturan';
    toggleBtn.classList.remove('is-open');
  }

  const btn = document.getElementById('btn-save-budget');
  if (btn) btn.textContent = 'Tambah Aturan';
}

// 5. Render Daftar Aturan
function renderBudgetRules() {
  const list = document.getElementById('budget-rules-list');
  if (!list) return;

  if (budgetRules.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-3);font-size:13px;padding:20px;">Belum ada aturan budget.</div>';
    return;
  }

  // Ambil data transaksi bulan berjalan untuk kalkulasi real-time progress
  const monthEl = document.getElementById('dash-month-filter');
  const mon = monthEl ? monthEl.value : '';
  const currentMon = isMonthPeriod(mon) ? mon : todayISO().slice(0, 7); // aturan budget dihitung per bulan
  const monthTrx = allTrx.filter(t => monthKey(t.tanggal) === currentMon);

  const totalIn = monthTrx.filter(t => t.type === 'in').reduce((s, t) => s + t.nominal, 0);
  const totalOut = monthTrx.filter(t => t.type === 'out').reduce((s, t) => s + t.nominal, 0);

  list.innerHTML = budgetRules.map(r => {
    let title = r.scope === 'all' ? 'Seluruh Pengeluaran' : r.target;
    
    // 1. HITUNG REALISASI PENGELUARAN (USAGE)
    let usage = 0;
    if (r.scope === 'all') usage = totalOut;
    else if (r.scope === 'kategori') usage = monthTrx.filter(t => t.type === 'out' && t.kategori === r.target).reduce((s, t) => s + t.nominal, 0);
    else if (r.scope === 'sub') usage = monthTrx.filter(t => t.type === 'out' && t.sub_kategori === r.target).reduce((s, t) => s + t.nominal, 0);
    else if (r.scope === 'urgensi') usage = monthTrx.filter(t => t.type === 'out' && t.urgensi === r.target).reduce((s, t) => s + t.nominal, 0);
    else if (r.scope === 'utilitas') usage = monthTrx.filter(t => t.type === 'out' && t.utilitas === r.target).reduce((s, t) => s + t.nominal, 0);

    // 2. HITUNG AMBANG BATAS LIMIT ATURAN (LIMIT VALUE)
    let limitVal = 0;
    if (r.type === 'nominal') limitVal = r.limit;
    else if (r.type === 'percent') {
      let baseVal = 0;
      if (r.base === 'in') baseVal = totalIn;
      else if (r.base === 'out') baseVal = totalOut;
      else if (r.base === 'kategori') baseVal = monthTrx.filter(t => t.kategori === r.baseTarget).reduce((s, t) => s + t.nominal, 0);
      else if (r.base === 'sub') baseVal = monthTrx.filter(t => t.sub_kategori === r.baseTarget).reduce((s, t) => s + t.nominal, 0);
      limitVal = (r.limit / 100) * baseVal;
    }

    // 3. KALKULASI PERSENTASE & WARNA WARNI EVALUASI
    const pct = limitVal > 0 ? (usage / limitVal) * 100 : 0;
    const barColor = pct >= 100 ? 'var(--out)' : pct >= 80 ? 'var(--warn-bar)' : 'var(--accent)';
    const statusColor = pct >= 100 ? 'var(--out)' : pct >= 80 ? 'var(--warn)' : 'var(--text-2)';
    const statusText = pct >= 100 
      ? `${icon('danger', 13)} Lewat batas (${fmtPctValue(pct)})` 
      : pct >= 80 
        ? `${icon('warn', 13)} Mendekati batas (${fmtPctValue(pct)})` 
        : `${fmtPctValue(pct)} terpakai`;

    return `
      <div class="budget-rule-card" style="padding:16px; border-radius:12px; border:1px solid var(--border); margin-bottom:12px; display:flex; flex-direction:column; gap:12px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; width:100%;">
          <div>
            <div style="font-weight:500; font-size:15px; color:var(--text); margin-bottom:2px;">${escapeHtml(title)}</div>
            <div style="font-size:12px; color:var(--text-3); text-transform:uppercase; letter-spacing:0.02em;">
              ${r.type === 'percent' ? `Persentase: ${r.limit}% dari ${r.base === 'in' ? 'Pemasukan' : r.base === 'out' ? 'Pengeluaran' : escapeHtml(r.baseTarget)}` : 'Nominal Tetap'}
            </div>
          </div>
          <div style="display:flex; gap:8px;">
            <button onclick="editBudgetRule('${r.id}')" class="btn-sm ghost">Edit</button>
            <button onclick="deleteBudgetRule('${r.id}')" class="btn-sm danger">Hapus</button>
          </div>
        </div>

        <div style="width:100%;">
          <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-2); margin-bottom:8px;">
            <span>Terpakai: <b>${fmtRp(usage)}</b></span>
            <span>Batas: <b>${fmtRp(limitVal)}</b></span>
          </div>
          <div style="width:100%; height:7px; background:var(--bg-muted); border-radius:4px; overflow:hidden;">
            <div style="height:100%; width:${Math.min(pct, 100)}%; background:${barColor}; border-radius:4px; transition: width 0.3s ease;"></div>
          </div>
          <div class="rule-status" style="color:${statusColor};">
            ${statusText}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function editBudgetRule(id) {
  const r = budgetRules.find(x => x.id === id);
  if (!r) return;
  
  editBudgetId = id;
  
  document.getElementById('budget-scope').value = r.scope;
  toggleBudgetScope();
  
  if (r.scope !== 'all') {
    document.getElementById('budget-target').value = r.target;
  }
  
  document.getElementById('budget-type').value = r.type;
  toggleBudgetType();
  
  if (r.type === 'percent') {
    document.getElementById('budget-base').value = r.base;
    toggleBudgetBase();
    if (r.base === 'kategori' || r.base === 'sub') {
      document.getElementById('budget-base-target').value = r.baseTarget;
    }
  }
  
  const limitInput = document.getElementById('budget-limit');
  limitInput.value = r.limit;
  formatBudgetLimit(limitInput);
  
  const btn = document.getElementById('btn-save-budget');
  if (btn) btn.textContent = 'Simpan Perubahan';

  const badge = document.getElementById('budget-edit-badge');
  if (badge) badge.classList.remove('hidden');

  const cancelBtn = document.getElementById('btn-cancel-budget');
  if (cancelBtn) cancelBtn.classList.remove('hidden');

  const formCard = document.getElementById('budget-form-card');
  if (formCard) {
    formCard.classList.remove('hidden');
    formCard.classList.add('is-editing');
  }

  const toggleBtn = document.getElementById('btn-toggle-budget-form');
  if (toggleBtn) {
    toggleBtn.textContent = '✕ Tutup';
    toggleBtn.classList.add('is-open');
  }
  
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 6. Hapus Aturan
function deleteBudgetRule(id) {
  const r = budgetRules.find(x => x.id === id);
  const targetName = r ? (r.scope === 'all' ? 'Seluruh Pengeluaran' : r.target) : 'aturan ini';
  
  if (!confirm(`Apakah Anda yakin ingin menghapus aturan budget untuk "${targetName}"?`)) {
    return; // Batalkan jika user klik Cancel
  }

  budgetRules = budgetRules.filter(r => r.id !== id);
  localStorage.setItem('budget_rules', JSON.stringify(budgetRules));
  renderBudgetRules();
  loadDashboard(); 
  syncBudgetRuleToCloud(id);
}

// ============================================
// NOTIFIKASI DASHBOARD
// ============================================
function checkBudgetAlerts() {
  const alertContainer = document.getElementById('dash-budget-alert');
  if (!alertContainer) return;
  alertContainer.innerHTML = '';

  let budgetAlertsHtml = '';
  let billRemindersHtml = '';
  
  const rules = JSON.parse(localStorage.getItem('budget_rules')) || [];
  const monthEl = document.getElementById('dash-month-filter');
  const mon = monthEl ? monthEl.value : '';
  const rawTrx = typeof allTrx !== 'undefined' ? allTrx : [];
  const currentMon = isMonthPeriod(mon) ? mon : todayISO().slice(0, 7); // aturan budget dihitung per bulan
  const monthTrx = rawTrx.filter(t => monthKey(t.tanggal) === currentMon);

  const totalIn = monthTrx.filter(t => t.type === 'in').reduce((s, t) => s + t.nominal, 0);
  const totalOut = monthTrx.filter(t => t.type === 'out').reduce((s, t) => s + t.nominal, 0);

  let alertsHtml = '';

  if (isMonthPeriod(mon) && rules.length > 0) {
    rules.forEach(r => {
      let usage = 0;
      
      // Hitung Uang Keluar
      if (r.scope === 'all') usage = totalOut;
      else if (r.scope === 'kategori') usage = monthTrx.filter(t => t.type === 'out' && t.kategori === r.target).reduce((s, t) => s + t.nominal, 0);
      else if (r.scope === 'sub') usage = monthTrx.filter(t => t.type === 'out' && t.sub_kategori === r.target).reduce((s, t) => s + t.nominal, 0);
      else if (r.scope === 'urgensi') usage = monthTrx.filter(t => t.type === 'out' && t.urgensi === r.target).reduce((s, t) => s + t.nominal, 0);
      else if (r.scope === 'utilitas') usage = monthTrx.filter(t => t.type === 'out' && t.utilitas === r.target).reduce((s, t) => s + t.nominal, 0);

      // Hitung Limit Pembanding
      let limitVal = 0;
      if (r.type === 'nominal') limitVal = r.limit;
      else if (r.type === 'percent') {
        let baseVal = 0;
        if (r.base === 'in') baseVal = totalIn;
        else if (r.base === 'out') baseVal = totalOut;
        else if (r.base === 'kategori') {
          baseVal = monthTrx.filter(t => t.kategori === r.baseTarget).reduce((s, t) => s + t.nominal, 0);
        } else if (r.base === 'sub') {
          baseVal = monthTrx.filter(t => t.sub_kategori === r.baseTarget).reduce((s, t) => s + t.nominal, 0);
        }
        limitVal = (r.limit / 100) * baseVal;
      }

      // Tampilkan Peringatan
      if (limitVal > 0) {
        const pct = (usage / limitVal) * 100;
        if (pct >= 80) { // Hanya muncul jika sudah >= 80%
          const isDanger = pct >= 100;
          const title = r.scope === 'all' ? 'Seluruh Pengeluaran' : r.target;

          let basis = '';
          if (r.type === 'percent') {
            const baseStr = r.base === 'in' ? 'pemasukan' : r.base === 'out' ? 'pengeluaran' : escapeHtml(r.baseTarget);
            basis = ` · ${r.limit}% dari ${baseStr}`;
          }

          alertsHtml += `
            <div class="al-row ${isDanger ? 'danger' : 'warn'}">
              <span class="al-ico">${icon(isDanger ? 'danger' : 'warn', 18)}</span>
              <div class="al-body">
                <div class="al-title"><span>${escapeHtml(title)}</span><span class="al-pct">${fmtPctValue(pct)}</span></div>
                <div class="al-sub">${fmtRp(usage)} dari ${fmtRp(limitVal)}${basis}</div>
                <div class="al-bar"><i style="width:${Math.min(pct, 100)}%"></i></div>
              </div>
            </div>`;
        }
      }
    });
  }

  if (alertsHtml) {
    budgetAlertsHtml = `<div class="section-row" style="margin-top:32px; margin-bottom:12px;"><span class="section-label">Peringatan Budget</span></div><div class="alert-panel">${alertsHtml}</div>`;
  }

  // Baca billReminders
  const localReminders = JSON.parse(localStorage.getItem('bill_reminders')) || [];
  if (localReminders.length > 0) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const cutoffDate = new Date(today);
    cutoffDate.setDate(today.getDate() - 3);
    cutoffDate.setHours(0, 0, 0, 0);

    const reminderCards = [];
    localReminders.forEach(r => {
      // Calculate next due date
      const parts = r.date.split('-');
      if (parts.length !== 3) return;
      const startDate = new Date(parts[0], parts[1] - 1, parts[2]);
      startDate.setHours(0, 0, 0, 0);

      let nextDue = null;
      if (r.freq === 'Sekali Saja') {
        nextDue = startDate;
      } else if (r.freq === 'Harian') {
        if (today < startDate) {
          nextDue = startDate;
        } else {
          let occurrence = new Date(startDate);
          while (occurrence < cutoffDate) {
            occurrence.setDate(occurrence.getDate() + r.interval);
          }
          nextDue = occurrence;
        }
      } else if (r.freq === 'Mingguan') {
        if (today < startDate) {
          nextDue = startDate;
        } else {
          let currentOccurrence = new Date(startDate);
          while (currentOccurrence < cutoffDate) {
            currentOccurrence.setDate(currentOccurrence.getDate() + r.interval * 7);
          }
          nextDue = currentOccurrence;
        }
      } else if (r.freq === 'Bulanan') {
        if (r.timing === 'Akhir Bulan') {
          let currentOccurrenceMonth = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
          let occurrence = new Date(currentOccurrenceMonth.getFullYear(), currentOccurrenceMonth.getMonth() + 1, 0);
          occurrence.setHours(0, 0, 0, 0);
          while (occurrence < cutoffDate) {
            currentOccurrenceMonth.setMonth(currentOccurrenceMonth.getMonth() + r.interval);
            occurrence = new Date(currentOccurrenceMonth.getFullYear(), currentOccurrenceMonth.getMonth() + 1, 0);
            occurrence.setHours(0, 0, 0, 0);
          }
          nextDue = occurrence;
        } else {
          const dayOfMonth = startDate.getDate();
          let currentOccurrence = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
          let occurrence = new Date(currentOccurrence.getFullYear(), currentOccurrence.getMonth(), dayOfMonth);
          if (occurrence.getMonth() !== currentOccurrence.getMonth()) {
            occurrence = new Date(currentOccurrence.getFullYear(), currentOccurrence.getMonth() + 1, 0);
          }
          occurrence.setHours(0, 0, 0, 0);
          while (occurrence < cutoffDate) {
            currentOccurrence.setMonth(currentOccurrence.getMonth() + r.interval);
            occurrence = new Date(currentOccurrence.getFullYear(), currentOccurrence.getMonth(), dayOfMonth);
            if (occurrence.getMonth() !== currentOccurrence.getMonth()) {
              occurrence = new Date(currentOccurrence.getFullYear(), currentOccurrence.getMonth() + 1, 0);
            }
            occurrence.setHours(0, 0, 0, 0);
          }
          nextDue = occurrence;
        }
      } else if (r.freq === 'Tahunan') {
        const dayOfMonth = startDate.getDate();
        const monthOfYear = startDate.getMonth();
        let currentOccurrenceYear = startDate.getFullYear();
        let occurrence = new Date(currentOccurrenceYear, monthOfYear, dayOfMonth);
        if (occurrence.getMonth() !== monthOfYear) {
          occurrence = new Date(currentOccurrenceYear, monthOfYear + 1, 0);
        }
        occurrence.setHours(0, 0, 0, 0);
        while (occurrence < cutoffDate) {
          currentOccurrenceYear += r.interval;
          occurrence = new Date(currentOccurrenceYear, monthOfYear, dayOfMonth);
          if (occurrence.getMonth() !== monthOfYear) {
            occurrence = new Date(currentOccurrenceYear, monthOfYear + 1, 0);
          }
          occurrence.setHours(0, 0, 0, 0);
        }
        nextDue = occurrence;
      }

      if (nextDue) {
        const diffTime = nextDue.getTime() - today.getTime();
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays >= -3 && diffDays <= 1) {
          let dueLabel = '';
          if (diffDays === 0) dueLabel = 'Hari Ini';
          else if (diffDays === 1) dueLabel = 'Besok';
          else if (diffDays > 1) dueLabel = `${diffDays} hari lagi`;
          else if (diffDays === -1) dueLabel = '1 hari yang lalu (Belum Dibayar)';
          else if (diffDays < -1) dueLabel = `${Math.abs(diffDays)} hari yang lalu (Belum Dibayar)`;

          // Generate natural text for tooltip/description
          let descText = '';
          if (r.freq === 'Sekali Saja') {
            descText = `Sekali Saja`;
          } else if (r.freq === 'Harian') {
            descText = r.interval === 1 ? 'Setiap Hari' : `Setiap ${r.interval} Hari`;
          } else if (r.freq === 'Mingguan') {
            const dayName = getIndonesianDayName(r.date);
            descText = r.interval === 1 ? `Setiap ${dayName}` : `Setiap ${r.interval} Minggu (${dayName})`;
          } else if (r.freq === 'Bulanan') {
            if (r.timing === 'Akhir Bulan') {
              descText = r.interval === 1 ? 'Setiap Akhir Bulan' : `Setiap ${r.interval} Bulan di Akhir Bulan`;
            } else {
              const dNum = startDate.getDate();
              descText = r.interval === 1 ? `Setiap Bulan tgl ${dNum}` : `Tiap ${r.interval} Bulan tgl ${dNum}`;
            }
          } else if (r.freq === 'Tahunan') {
            const dMonth = getIndonesianDayMonth(r.date);
            descText = r.interval === 1 ? `Setiap Tahun tgl ${dMonth}` : `Tiap ${r.interval} Tahun tgl ${dMonth}`;
          }

          const occurrenceStr = nextDue.getFullYear() + '-' + String(nextDue.getMonth() + 1).padStart(2, '0') + '-' + String(nextDue.getDate()).padStart(2, '0');
          const historyArr = (r.settled_history || '').split(',').filter(Boolean);
          const isSettled = historyArr.includes(occurrenceStr);
          if (isSettled && diffDays !== 0) {
            return;
          }

          const isLate = diffDays < 0 && !isSettled;
          const dueShort = diffDays === 0 ? 'Hari ini' : diffDays === 1 ? 'Besok' : `Telat ${Math.abs(diffDays)} hari`;
          const amount = r.nominal > 0 ? ` · <span class="nowrap">${fmtRp(r.nominal)}</span>` : '';
          const settleCall = `toggleSettleReminder(${jsArg(r.id)}, ${jsArg(occurrenceStr)})`;
          const actions = isSettled
            ? `<span class="al-done">${icon('check', 14)}Lunas</span><button class="btn-sm ghost" onclick="${settleCall}">Batal</button>`
            : `<button class="btn-sm ghost" onclick="payBillReminder(${jsArg(r.name)}, ${Number(r.nominal) || 0}, ${jsArg(r.kategori || '')}, ${jsArg(r.sub_kategori || '')}, ${jsArg(r.urgensi || 'Kebutuhan')}, ${jsArg(r.utilitas || 'Consumptive')})">Input</button><button class="btn-sm ok" onclick="${settleCall}">Selesai</button>`;

          const cardHtml = `
            <div class="al-row bill${isSettled ? ' settled' : ''}${isLate ? ' late' : ''}" title="${escapeHtml(dueLabel)} (${escapeHtml(descText)})">
              <span class="al-ico">${icon('calendar', 18)}</span>
              <div class="al-body">
                <div class="al-title"><span>${escapeHtml(r.name)}</span></div>
                <div class="al-sub"><b>${dueShort}</b>${amount}</div>
              </div>
              <div class="al-actions">${actions}</div>
            </div>`;
          reminderCards.push({ html: cardHtml, isSettled: isSettled });
        }
      }
    });

    // Sort so that isSettled: true is pushed to the bottom
    reminderCards.sort((a, b) => {
      if (a.isSettled === b.isSettled) return 0;
      return a.isSettled ? 1 : -1;
    });

    const remindersHtml = reminderCards.map(c => c.html).join('');
    if (remindersHtml) {
      const headerHtml = `<div class="section-row" style="margin-top:32px; margin-bottom:12px;"><span class="section-label">Pengingat Tagihan Terdekat</span></div>`;
      billRemindersHtml = headerHtml + `<div class="alert-panel">${remindersHtml}</div>`;
    }
  }

  alertContainer.innerHTML = billRemindersHtml + budgetAlertsHtml;
}

// ============================================
// PENGINGAT TAGIHAN (BILL REMINDERS)
// ============================================

function getIndonesianDayName(dateString) {
  if (!dateString) return '';
  const parts = dateString.split('-');
  if (parts.length !== 3) return '';
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return days[date.getDay()];
}

function getIndonesianDayMonth(dateString) {
  if (!dateString) return '';
  const parts = dateString.split('-');
  if (parts.length !== 3) return '';
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${date.getDate()} ${months[date.getMonth()]}`;
}

function updateReminderSub() {
  const katEl = document.getElementById('reminder-kat');
  const subEl = document.getElementById('reminder-sub');
  if (!katEl || !subEl) return;

  const cats = CATS_OUT || {};
  const catKeys = Object.keys(cats);

  // If category dropdown is empty, populate it
  if (!katEl.options.length) {
    katEl.innerHTML = catKeys.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }

  const activeKat = katEl.value || catKeys[0];
  const subs = cats[activeKat] || [];
  const prevSub = subEl.value;

  subEl.innerHTML = subs.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  if (subs.length) {
    if (subs.includes(prevSub)) {
      subEl.value = prevSub;
    } else {
      subEl.value = subs[0];
    }
  }
}

function toggleReminderFreq() {
  const freqEl = document.getElementById('reminder-freq');
  if (!freqEl) return;
  const freq = freqEl.value;

  const customToggleRow = document.getElementById('reminder-custom-toggle-row');
  const customToggle = document.getElementById('reminder-custom-toggle');

  if (freq === 'Sekali Saja') {
    if (customToggleRow) customToggleRow.classList.add('hidden');
    if (customToggle) customToggle.checked = false;
  } else {
    if (customToggleRow) customToggleRow.classList.remove('hidden');
  }

  const isCustom = customToggle ? customToggle.checked : false;

  const intervalRow = document.getElementById('reminder-interval-row');
  const intervalLabel = document.getElementById('reminder-interval-label');
  const timingRow = document.getElementById('reminder-timing-row');
  const timingSelect = document.getElementById('reminder-timing');
  const dateRow = document.getElementById('reminder-date-row');

  // Rule 1: Interval Row
  if (freq !== 'Sekali Saja' && isCustom) {
    if (intervalRow) intervalRow.classList.remove('hidden');
    if (intervalLabel) {
      if (freq === 'Harian') intervalLabel.textContent = 'Hari';
      else if (freq === 'Mingguan') intervalLabel.textContent = 'Minggu';
      else if (freq === 'Bulanan') intervalLabel.textContent = 'Bulan';
      else if (freq === 'Tahunan') intervalLabel.textContent = 'Tahun';
    }
  } else {
    if (intervalRow) intervalRow.classList.add('hidden');
  }

  // Rule 2: Timing Row
  if (freq === 'Bulanan') {
    if (timingRow) {
      timingRow.classList.remove('hidden');
      const label = timingRow.querySelector('label');
      if (label) label.textContent = 'Opsi Waktu';
      if (timingSelect) {
        const prevVal = timingSelect.value;
        const options = ['Tanggal Spesifik', 'Akhir Bulan'];
        timingSelect.innerHTML = options.map(o => `<option value="${o}">${o}</option>`).join('');
        if (options.includes(prevVal)) {
          timingSelect.value = prevVal;
        }
      }
    }
  } else if (freq === 'Tahunan') {
    if (timingRow) timingRow.classList.add('hidden');
    if (dateRow) dateRow.classList.remove('hidden');
  } else {
    if (timingRow) timingRow.classList.add('hidden');
  }

  // Rule 3: Date Row (only hidden if timing is "Akhir Bulan" and timing row is visible)
  const isTimingVisible = timingRow && !timingRow.classList.contains('hidden');
  const timingVal = (isTimingVisible && timingSelect) ? timingSelect.value : 'Tanggal Spesifik';

  if (freq !== 'Tahunan') {
    if (timingVal === 'Akhir Bulan') {
      if (dateRow) dateRow.classList.add('hidden');
    } else {
      if (dateRow) dateRow.classList.remove('hidden');
    }
  }

  const metaToggle = document.getElementById('reminder-meta-toggle');
  const metadataSection = document.getElementById('reminder-metadata-section');
  if (metaToggle && metadataSection) {
    if (metaToggle.checked) {
      metadataSection.classList.remove('hidden');
    } else {
      metadataSection.classList.add('hidden');
    }
  }
}

function addBillReminder() {
  const nameInput = document.getElementById('reminder-name');
  const nominalInput = document.getElementById('reminder-nominal');
  const freqSelect = document.getElementById('reminder-freq');
  const intervalInput = document.getElementById('reminder-interval');
  const timingSelect = document.getElementById('reminder-timing');
  const dateInput = document.getElementById('reminder-date');
  const customToggle = document.getElementById('reminder-custom-toggle');

  const katSelect = document.getElementById('reminder-kat');
  const subSelect = document.getElementById('reminder-sub');
  const urgSelect = document.getElementById('reminder-urg');
  const utilSelect = document.getElementById('reminder-util');

  const name = nameInput ? nameInput.value.trim() : '';
  const nominal = nominalInput ? parseNominalInputValue(nominalInput.value) : 0;
  const freq = freqSelect ? freqSelect.value : 'Sekali Saja';

  const isCustom = customToggle ? customToggle.checked : false;
  let interval = 1;
  if (freq !== 'Sekali Saja' && isCustom && intervalInput) {
    interval = Math.max(1, parseInt(intervalInput.value, 10) || 1);
  }

  const timingRow = document.getElementById('reminder-timing-row');
  const isTimingVisible = timingRow && !timingRow.classList.contains('hidden');
  const timing = (isTimingVisible && timingSelect) ? timingSelect.value : 'Tanggal Spesifik';

  const dateRow = document.getElementById('reminder-date-row');
  const isDateHidden = dateRow ? dateRow.classList.contains('hidden') : false;
  let date = '';
  if (isDateHidden) {
    date = todayISO();
  } else {
    date = dateInput ? dateInput.value : '';
  }

  const metaToggle = document.getElementById('reminder-meta-toggle');
  const isMetaEnabled = metaToggle ? metaToggle.checked : false;

  let kategori = katSelect ? katSelect.value : '';
  let sub_kategori = subSelect ? subSelect.value : '';
  let urgensi = urgSelect ? urgSelect.value : 'Kebutuhan';
  let utilitas = utilSelect ? utilSelect.value : 'Consumptive';

  if (!isMetaEnabled) {
    kategori = "";
    sub_kategori = "";
    urgensi = "";
    utilitas = "";
  }

  if (!name) {
    showToast('Nama tagihan harus diisi');
    return;
  }
  if (!date) {
    showToast('Pilih tanggal jatuh tempo / mulai');
    return;
  }

  const editedReminderId = editReminderId;
  if (editReminderId) {
    const rem = billReminders.find(x => x.id === editReminderId);
    if (rem) {
      rem.name = name;
      rem.nominal = nominal;
      rem.freq = freq;
      rem.interval = interval;
      rem.timing = timing;
      rem.date = date;
      rem.kategori = kategori;
      rem.sub_kategori = sub_kategori;
      rem.urgensi = urgensi;
      rem.utilitas = utilitas;
    }
    localStorage.setItem('bill_reminders', JSON.stringify(billReminders));
    cancelReminderEdit();
    showToast('Pengingat tagihan berhasil diperbarui');
  } else {
    const newReminder = {
      id: 'rem_' + Date.now(),
      name: name,
      nominal: nominal,
      freq: freq,
      interval: interval,
      timing: timing,
      date: date,
      kategori: kategori,
      sub_kategori: sub_kategori,
      urgensi: urgensi,
      utilitas: utilitas
    };
    billReminders.push(newReminder);
    localStorage.setItem('bill_reminders', JSON.stringify(billReminders));
    cancelReminderEdit();
    showToast('Pengingat tagihan berhasil ditambahkan');
  }

  syncBillReminderToCloud(editedReminderId || billReminders[billReminders.length - 1].id);
  renderBillReminders();
}

function cancelReminderEdit() {
  editReminderId = null;

  const nameInput = document.getElementById('reminder-name');
  const nominalInput = document.getElementById('reminder-nominal');
  const freqSelect = document.getElementById('reminder-freq');
  const intervalInput = document.getElementById('reminder-interval');
  const dateInput = document.getElementById('reminder-date');
  const customToggle = document.getElementById('reminder-custom-toggle');

  const katSelect = document.getElementById('reminder-kat');
  const urgSelect = document.getElementById('reminder-urg');
  const utilSelect = document.getElementById('reminder-util');

  if (nameInput) nameInput.value = '';
  if (nominalInput) nominalInput.value = '';
  if (intervalInput) intervalInput.value = '1';
  if (dateInput) dateInput.value = todayISO();
  if (customToggle) customToggle.checked = false;

  const metaToggle = document.getElementById('reminder-meta-toggle');
  if (metaToggle) metaToggle.checked = false;

  if (freqSelect) freqSelect.value = 'Sekali Saja';
  toggleReminderFreq();

  if (katSelect && katSelect.options.length > 0) {
    katSelect.selectedIndex = 0;
    updateReminderSub();
  }
  if (urgSelect) urgSelect.value = 'Kebutuhan';
  if (utilSelect) utilSelect.value = 'Consumptive';

  const badge = document.getElementById('reminder-edit-badge');
  if (badge) badge.classList.add('hidden');

  const cancelBtn = document.getElementById('btn-cancel-reminder');
  if (cancelBtn) cancelBtn.classList.add('hidden');

  const formCard = document.getElementById('reminder-form-card');
  if (formCard) {
    formCard.classList.add('hidden');
    formCard.classList.remove('is-editing');
  }

  const toggleBtn = document.getElementById('btn-toggle-reminder-form');
  if (toggleBtn) {
    toggleBtn.textContent = '+ Tagihan';
    toggleBtn.classList.remove('is-open');
  }

  const btn = document.getElementById('btn-save-reminder');
  if (btn) btn.textContent = 'Tambah Pengingat';
}

function deleteBillReminder(id) {
  const r = billReminders.find(x => x.id === id);
  const reminderName = r ? r.name : 'pengingat ini';

  if (!confirm(`Apakah Anda yakin ingin menghapus pengingat tagihan "${reminderName}"?`)) {
    return; // Batalkan jika user klik Cancel
  }

  billReminders = billReminders.filter(r => r.id !== id);
  localStorage.setItem('bill_reminders', JSON.stringify(billReminders));
  syncBillReminderToCloud(id);
  if (editReminderId === id) {
    cancelReminderEdit();
  }
  renderBillReminders();
  showToast('Pengingat tagihan berhasil dihapus');
}

function renderBillReminders() {
  const list = document.getElementById('bill-reminders-list');
  if (!list) return;

  const todayStr = todayISO();

  if (billReminders.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-3);font-size:13px;padding:20px;">Belum ada pengingat tagihan.</div>';
    return;
  }

  // 1. LOGIKA PENGELOMPOKAN (GROUPING)
  const grouped = {};
  billReminders.forEach(r => {
    const freq = r.freq || 'Sekali Saja';
    if (!grouped[freq]) {
      grouped[freq] = [];
    }
    grouped[freq].push(r);
  });

  // 2. URUTAN IMPLEMENTASI TAMPILAN
  const groupOrder = ["Sekali Saja", "Harian", "Mingguan", "Bulanan", "Tahunan"];
  let isFirst = true;
  let finalHtml = '';

  groupOrder.forEach(freq => {
    const items = grouped[freq] || [];
    if (items.length === 0) return;

    // 3. LOGIKA URUTAN INTERNAL (SORTING)
    if (freq === 'Bulanan') {
      const getDayVal = (r) => {
        if (r.timing === 'Akhir Bulan') return 99;
        const parts = r.date.split('-');
        return parts.length === 3 ? parseInt(parts[2], 10) : 0;
      };
      
      // Urutkan: Reguler (interval === 1) di atas, Kustom (interval > 1) di bawah.
      // Jika tipe intervalnya sama, urutkan kronologis berdasarkan hari jatuh tempo.
      items.sort((a, b) => {
        const isCustomA = (a.interval > 1) ? 1 : 0;
        const isCustomB = (b.interval > 1) ? 1 : 0;
        
        if (isCustomA !== isCustomB) {
          return isCustomA - isCustomB; // 0 (reguler) akan naik ke atas, 1 (kustom) turun ke bawah
        }
        return getDayVal(a) - getDayVal(b); // Urutan kronologis internal
      });
    } else {
      items.sort((a, b) => a.date.localeCompare(b.date));
    }

    // 4. SUB-JUDUL KELOMPOK (HEADER HTML)
    finalHtml += `<div style="font-size: 12px; font-weight: 500; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.05em; margin-top: ${isFirst ? '12px' : '22px'}; margin-bottom: 8px;">${freq}</div>`;
    isFirst = false;

    // Render cards inside group
    const groupHtml = items.map(r => {
      let descText = '';
      const parts = r.date.split('-');
      const dayNum = parts.length === 3 ? parseInt(parts[2], 10) : '';

      let overdueBadge = '';
      if (r.freq === 'Sekali Saja' && r.date < todayStr) {
        overdueBadge = `<span style="background: rgba(196, 118, 58, 0.12); color: var(--out); font-size: 12px; font-weight: 500; padding: 2px 8px; border-radius: 4px; margin-left: 8px; display: inline-block;">Sudah Lewat</span>`;
      }

      let customCycleBadge = '';
      if (r.interval > 1) {
        let unitLabel = 'Periode';
        if (r.freq === 'Harian') unitLabel = 'Hari';
        else if (r.freq === 'Mingguan') unitLabel = 'Minggu';
        else if (r.freq === 'Bulanan') unitLabel = 'Bulan';
        else if (r.freq === 'Tahunan') unitLabel = 'Tahun';
        
        customCycleBadge = `<span style="background: rgba(139, 115, 85, 0.1); color: var(--accent); font-size: 12px; font-weight: 500; padding: 2px 8px; border-radius: 4px; margin-left: 8px; text-transform: uppercase; letter-spacing: 0.03em;">Tiap ${r.interval} ${unitLabel}</span>`;
      }

      if (r.freq === 'Sekali Saja') {
        descText = `Jatuh tempo: ${fmtDate(r.date)}`;
      } else if (r.freq === 'Harian') {
        descText = `Berulang setiap hari`;
      } else if (r.freq === 'Mingguan') {
        const dayName = getIndonesianDayName(r.date);
        descText = `Setiap hari ${dayName}`;
      } else if (r.freq === 'Bulanan') {
        if (r.timing === 'Akhir Bulan') {
          descText = 'Setiap akhir bulan';
        } else {
          descText = `Setiap tanggal ${dayNum}`;
        }
      } else if (r.freq === 'Tahunan') {
        const dayMonth = getIndonesianDayMonth(r.date);
        descText = `Setiap tanggal ${dayMonth}`;
      }

      const nominalHtml = r.nominal > 0 ? `<div style="font-size: 13px; font-weight: 500; color: var(--accent); margin-top: 4px;">${fmtRp(r.nominal)}</div>` : '';

      return `
        <div class="budget-rule-card" style="display:flex; justify-content:space-between; align-items:center; padding:16px; border-radius:var(--r-md); border:1px solid var(--border); margin-bottom:12px;">
          <div>
            <div style="font-weight:500; font-size:14px; color:var(--text); margin-bottom:4px; display: flex; align-items: center; flex-wrap: wrap;">${escapeHtml(r.name)}${customCycleBadge}</div>
            <div style="font-size:12px; color:var(--text-3);">${descText}${overdueBadge}</div>
            ${nominalHtml}
          </div>
          <div style="display:flex; gap:8px;">
            <button onclick="editBillReminder('${r.id}')" class="btn-sm ghost">Edit</button>
            <button onclick="deleteBillReminder('${r.id}')" class="btn-sm danger">Hapus</button>
          </div>
        </div>
      `;
    }).join('');

    finalHtml += groupHtml;
  });

  // 5. SATUKAN OUTPUT TEMPLATE NYA
  list.innerHTML = finalHtml;
}

function editBillReminder(id) {
  const r = billReminders.find(x => x.id === id);
  if (!r) return;

  editReminderId = id;

  const nameInput = document.getElementById('reminder-name');
  const nominalInput = document.getElementById('reminder-nominal');
  const freqSelect = document.getElementById('reminder-freq');
  const intervalInput = document.getElementById('reminder-interval');
  const timingSelect = document.getElementById('reminder-timing');
  const dateInput = document.getElementById('reminder-date');
  const customToggle = document.getElementById('reminder-custom-toggle');

  const katSelect = document.getElementById('reminder-kat');
  const subSelect = document.getElementById('reminder-sub');
  const urgSelect = document.getElementById('reminder-urg');
  const utilSelect = document.getElementById('reminder-util');

  if (nameInput) nameInput.value = r.name || '';
  if (nominalInput) {
    nominalInput.value = r.nominal > 0 ? formatNominalInputValue(r.nominal.toString()) : '';
  }
  if (freqSelect) freqSelect.value = r.freq || 'Sekali Saja';
  if (customToggle) customToggle.checked = (r.interval > 1);
  if (intervalInput) intervalInput.value = r.interval || 1;

  toggleReminderFreq();

  if (timingSelect && r.timing) timingSelect.value = r.timing;
  toggleReminderFreq();

  if (dateInput) dateInput.value = r.date || '';

  if (katSelect && r.kategori) {
    katSelect.value = r.kategori;
    updateReminderSub();
  }
  if (subSelect && r.sub_kategori) {
    subSelect.value = r.sub_kategori;
  }
  if (urgSelect && r.urgensi) urgSelect.value = r.urgensi;
  if (utilSelect && r.utilitas) utilSelect.value = r.utilitas;

  const metaToggle = document.getElementById('reminder-meta-toggle');
  if (metaToggle) {
    metaToggle.checked = (r.kategori && r.kategori !== "");
  }

  const btn = document.getElementById('btn-save-reminder');
  if (btn) btn.textContent = 'Simpan Perubahan';

  const badge = document.getElementById('reminder-edit-badge');
  if (badge) badge.classList.remove('hidden');

  const cancelBtn = document.getElementById('btn-cancel-reminder');
  if (cancelBtn) cancelBtn.classList.remove('hidden');

  const formCard = document.getElementById('reminder-form-card');
  if (formCard) {
    formCard.classList.remove('hidden');
    formCard.classList.add('is-editing');
  }

  const toggleBtn = document.getElementById('btn-toggle-reminder-form');
  if (toggleBtn) {
    toggleBtn.textContent = '✕ Tutup';
    toggleBtn.classList.add('is-open');
  }

  toggleReminderFreq();

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function payBillReminder(name, nominal, kategori, sub_kategori, urgensi, utilitas) {
  showPage('input');
  switchInputTab('manual');
  setManualType('out');
  const descInput = document.getElementById('m-desc');
  const nominalInput = document.getElementById('m-nominal');
  if (descInput) descInput.value = name;
  if (nominalInput) {
    nominalInput.value = nominal > 0 ? formatNominalInputValue(nominal.toString()) : '';
    attachNominalFormatter(nominalInput);
  }

  const katSelect = document.getElementById('m-kat');
  const subSelect = document.getElementById('m-sub');
  const urgSelect = document.getElementById('m-urg');
  const utilSelect = document.getElementById('m-util');

  if (katSelect && kategori) {
    katSelect.value = kategori;
    updateManualKat();
  }
  if (subSelect && sub_kategori) {
    subSelect.value = sub_kategori;
  }
  if (urgSelect && urgensi) urgSelect.value = urgensi;
  if (utilSelect && utilitas) utilSelect.value = utilitas;
}

function toggleSettleReminder(reminderId, dateStr) {
  const rem = billReminders.find(r => r.id === reminderId);
  if (!rem) return;
  let historyArr = (rem.settled_history || '').split(',').filter(Boolean);
  const idx = historyArr.indexOf(dateStr);
  if (idx === -1) {
    historyArr.push(dateStr);
  } else {
    historyArr.splice(idx, 1);
  }
  rem.settled_history = historyArr.join(',');
  localStorage.setItem('bill_reminders', JSON.stringify(billReminders));
  syncBillReminderToCloud(reminderId);
  loadDashboard();
}

function toggleBudgetForm() {
  const card = document.getElementById('budget-form-card');
  const btn = document.getElementById('btn-toggle-budget-form');
  if (!card || !btn) return;
  const isHidden = card.classList.toggle('hidden');
  btn.textContent = isHidden ? '+ Aturan' : '✕ Tutup';
  btn.classList.toggle('is-open', !isHidden);
}
function toggleReminderForm() {
  const card = document.getElementById('reminder-form-card');
  const btn = document.getElementById('btn-toggle-reminder-form');
  if (!card || !btn) return;
  const isHidden = card.classList.toggle('hidden');
  btn.textContent = isHidden ? '+ Tagihan' : '✕ Tutup';
  btn.classList.toggle('is-open', !isHidden);
}