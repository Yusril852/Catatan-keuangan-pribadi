/**
 * BUKU KAS — Backend Google Apps Script (Web App) + Google Sheets sebagai database.
 *
 * Cara pakai singkat (detail di PANDUAN.md):
 *  1. Buat Google Sheet baru → Extensions → Apps Script → tempel file ini.
 *  2. Jalankan fungsi inisialisasi() sekali → lihat "Execution log" untuk TOKEN AKSES.
 *  3. Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone) → salin URL /exec.
 *
 * Keamanan: token disimpan di Script Properties (BUKAN di kode). Semua permintaan wajib membawa token.
 */

const VERSI = '1.0.0';
const SH = { TX: 'Transaksi', KAT: 'Kategori', SET: 'Pengaturan', LOG: 'Log' };
const TX_HEAD = ['ID', 'Tanggal', 'Jenis', 'Kategori', 'Nominal', 'Metode', 'Keterangan', 'Catatan', 'Dicatat', 'Diubah'];
const METODE = ['Tunai', 'Debit', 'Transfer', 'E-wallet'];
const JENIS = { in: 'Pemasukan', out: 'Pengeluaran' };
const KAT_AWAL = {
  in: ['Gaji', 'Usaha / penjualan', 'Bonus', 'Transfer masuk', 'Hadiah', 'Lainnya'],
  out: ['Makan & minum', 'Transportasi', 'Belanja kebutuhan', 'Tagihan & listrik', 'Sewa / cicilan', 'Kesehatan', 'Pendidikan', 'Hiburan', 'Lainnya']
};
const MAKS_NOMINAL = 9999999999999;
const MAKS_GAGAL = 10;

/* ============ INISIALISASI (jalankan manual sekali) ============ */
function inisialisasi() {
  const ss = ss_();
  const tx = ensure_(ss, SH.TX, TX_HEAD);
  tx.getRange('A:B').setNumberFormat('@');   // ID & tanggal disimpan sebagai teks (anti salah zona waktu)
  tx.getRange('I:J').setNumberFormat('@');
  tx.getRange('E:E').setNumberFormat('#,##0');
  const kat = ensure_(ss, SH.KAT, ['Jenis', 'Nama']);
  if (kat.getLastRow() < 2) {
    const rows = [];
    ['in', 'out'].forEach(k => KAT_AWAL[k].forEach(n => rows.push([JENIS[k], n])));
    kat.getRange(2, 1, rows.length, 2).setValues(rows);
  }
  const set = ensure_(ss, SH.SET, ['Kunci', 'Nilai']);
  const awal = { mata_uang: 'IDR', nama_buku: 'Buku Kas', saldo_awal: 0, versi_skema: 1 };
  const ada = readSet_(set);
  Object.keys(awal).forEach(k => { if (!(k in ada)) setSet_(set, k, awal[k]); });
  ensure_(ss, SH.LOG, ['Waktu', 'Aksi', 'ID', 'Data']);
  if (!prop_('API_TOKEN')) {
    const t = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    PropertiesService.getScriptProperties().setProperty('API_TOKEN', t);
    Logger.log('TOKEN AKSES ANDA (salin, simpan, jangan dibagikan): ' + t);
  } else {
    Logger.log('Token sudah ada. Lihat: Project Settings → Script properties → API_TOKEN. Untuk membuat token baru jalankan buatTokenBaru().');
  }
  Logger.log('Inisialisasi selesai. Sheet: ' + [SH.TX, SH.KAT, SH.SET, SH.LOG].join(', '));
}

/** Membuat token baru (token lama langsung tidak berlaku). Gunakan jika token bocor atau HP hilang. */
function buatTokenBaru() {
  const t = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  PropertiesService.getScriptProperties().setProperty('API_TOKEN', t);
  Logger.log('TOKEN BARU (masukkan ulang di setiap perangkat): ' + t);
}

/* ============ ENTRY POINT WEB APP ============ */
function doGet() {
  return out_({ ok: true, service: 'Buku Kas API', versi: VERSI }); // tidak mengembalikan data apa pun
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, code: 'bad_request', error: 'Permintaan tidak valid.' }); }
  const auth = cekToken_(req && req.token);
  if (!auth.ok) return out_(auth);
  try {
    return out_(route_(req.action, req.payload || {}));
  } catch (err) {
    if (err && err.user) return out_({ ok: false, code: err.code || 'validasi', error: err.message });
    console.error(err && err.stack || err);
    return out_({ ok: false, code: 'server', error: 'Terjadi kesalahan di server. Coba lagi.' });
  }
}

function route_(action, p) {
  switch (action) {
    case 'ping': return { ok: true, versi: VERSI };
    case 'list': return aList_();
    case 'upsert': return aUpsert_(p);
    case 'bulk': return aBulk_(p);
    case 'delete': return aDelete_(p);
    case 'settings': return aSettings_(p);
    case 'wipe': return aWipe_(p);
    default: throw ue_('Aksi tidak dikenal.', 'bad_request');
  }
}

/* ============ AKSI ============ */
function aList_() {
  const sh = sheet_(SH.TX);
  return { ok: true, txs: readTx_(sh), categories: cats_(), settings: settings_(), serverTime: Date.now() };
}

function aUpsert_(p) {
  const tx = validTx_(p.tx);
  return locked_(() => {
    const sh = sheet_(SH.TX), ids = idCol_(sh), i = ids.indexOf(tx.id), now = Date.now();
    let saved, created = false;
    if (i < 0) {                                   // transaksi baru
      const row = rowOf_(tx, tx.createdAt || now, now);
      sh.getRange(sh.getLastRow() + 1, 1, 1, 10).setValues([row]);
      saved = rowTx_(row); created = true;
      log_('tambah', tx.id, saved);
    } else {                                        // sudah ada → idempotent / ubah
      const old = rowTx_(sh.getRange(i + 2, 1, 1, 10).getValues()[0]);
      if (same_(old, tx)) { saved = old; }          // permintaan ulang yang sama persis: tidak mengubah apa pun
      else {
        const row = rowOf_(tx, old.createdAt, now);
        sh.getRange(i + 2, 1, 1, 10).setValues([row]);
        saved = rowTx_(row);
        log_('ubah', tx.id, { sebelum: old, sesudah: saved });
      }
    }
    addCat_(tx.kind, tx.category);
    return { ok: true, tx: saved, created: created, categories: cats_() };
  });
}

function aBulk_(p) {
  const list = Array.isArray(p.txs) ? p.txs : [];
  if (!list.length && !p.settings) throw ue_('Tidak ada data untuk diproses.');
  if (list.length > 2000) throw ue_('Maksimal 2000 transaksi per permintaan.');
  return locked_(() => {
    const sh = sheet_(SH.TX), have = new Set(idCol_(sh).filter(String)), now = Date.now();
    const rows = [], rej = [], seen = new Set(), katBaru = [];
    let skipped = 0;
    list.forEach(t => {
      try {
        const v = validTx_(t);
        if (have.has(v.id) || seen.has(v.id)) { skipped++; return; }   // jangan menimpa / menggandakan
        seen.add(v.id);
        rows.push(rowOf_(v, v.createdAt || now, now));
        katBaru.push([v.kind, v.category]);
      } catch (e) { if (!e.user) throw e; rej.push({ id: t && t.id, error: e.message }); }
    });
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 10).setValues(rows);
    katBaru.forEach(k => addCat_(k[0], k[1]));
    if (p.settings) {
      const s = validSet_(p.settings), cur = settings_(), st = sheet_(SH.SET);
      if (!p.settingsOnlyIfEmpty || !cur.opening) setSet_(st, 'saldo_awal', s.opening);
      if (!p.settingsOnlyIfEmpty || cur.name === 'Buku Kas') setSet_(st, 'nama_buku', s.name);
    }
    log_('impor', '', { ditambah: rows.length, dilewati: skipped, ditolak: rej.length });
    return { ok: true, added: rows.length, skipped: skipped, rejected: rej };
  });
}

function aDelete_(p) {
  const id = String(p.id || '');
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(id)) throw ue_('ID transaksi tidak valid.');
  return locked_(() => {
    const sh = sheet_(SH.TX), i = idCol_(sh).indexOf(id);
    if (i < 0) return { ok: true, deleted: false };   // sudah tidak ada: dianggap berhasil (aman diulang)
    const old = rowTx_(sh.getRange(i + 2, 1, 1, 10).getValues()[0]);
    log_('hapus', id, old);                             // salinan tersimpan di sheet Log
    sh.deleteRow(i + 2);
    return { ok: true, deleted: true };
  });
}

function aSettings_(p) {
  const s = validSet_(p.settings || {});
  return locked_(() => {
    const st = sheet_(SH.SET);
    setSet_(st, 'nama_buku', s.name); setSet_(st, 'saldo_awal', s.opening);
    log_('pengaturan', '', s);
    return { ok: true, settings: settings_() };
  });
}

function aWipe_(p) {
  if (p.confirm !== 'HAPUS-SEMUA') throw ue_('Konfirmasi penghapusan tidak valid.');
  return locked_(() => {
    const ss = ss_(), sh = sheet_(SH.TX), n = Math.max(0, sh.getLastRow() - 1);
    const nama = 'Cadangan_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
    if (n > 0) { sh.copyTo(ss).setName(nama); sh.deleteRows(2, n); }   // cadangkan dulu, baru kosongkan
    log_('hapus-semua', '', { jumlah: n, cadangan: n > 0 ? nama : null });
    return { ok: true, count: n, backup: n > 0 ? nama : '(kosong)' };
  });
}

/* ============ VALIDASI (di sisi server) ============ */
function validTx_(t) {
  if (!t || typeof t !== 'object') throw ue_('Data transaksi kosong.');
  const id = String(t.id || '');
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(id)) throw ue_('ID transaksi tidak valid.');
  const date = String(t.date || '');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
  if (!d || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date || +date.slice(0, 4) < 2000 || +date.slice(0, 4) > 2100)
    throw ue_('Tanggal tidak valid.');
  if (t.kind !== 'in' && t.kind !== 'out') throw ue_('Jenis harus pemasukan atau pengeluaran.');
  const name = String(t.name || '').trim();
  if (!name) throw ue_('Nama / keterangan wajib diisi.');
  if (name.length > 80) throw ue_('Nama maksimal 80 karakter.');
  const amount = Number(t.amount);
  if (!isFinite(amount) || Math.floor(amount) !== amount || amount <= 0 || amount > MAKS_NOMINAL) throw ue_('Nominal harus bilangan bulat lebih dari nol.');
  const category = String(t.category || '').trim();
  if (category.length > 40) throw ue_('Kategori maksimal 40 karakter.');
  const method = String(t.method || 'Tunai').trim() || 'Tunai';
  if (METODE.indexOf(method) < 0) throw ue_('Metode pembayaran tidak dikenal.');
  const note = String(t.note || '').trim();
  if (note.length > 200) throw ue_('Catatan maksimal 200 karakter.');
  let createdAt = Number(t.createdAt);
  if (!isFinite(createdAt) || createdAt < 1e12 || createdAt > Date.now() + 864e5) createdAt = 0;
  return { id: id, date: date, kind: t.kind, name: name, category: category, method: method, amount: amount, note: note, createdAt: createdAt };
}

function validSet_(s) {
  const name = String(s.name || '').trim();
  if (!name || name.length > 40) throw ue_('Nama buku kas wajib diisi (maks. 40 karakter).');
  const opening = Number(s.opening) || 0;
  if (Math.floor(opening) !== opening || opening < 0 || opening > MAKS_NOMINAL) throw ue_('Saldo awal tidak valid.');
  return { name: name, opening: opening };
}

/* ============ AKSES SHEET ============ */
function rowOf_(v, createdMs, updatedMs) {
  return [v.id, v.date, JENIS[v.kind], v.category, v.amount, v.method, v.name, v.note,
    new Date(createdMs).toISOString(), new Date(updatedMs).toISOString()];
}
function rowTx_(r) {
  return { id: String(r[0]), date: dstr_(r[1]), kind: r[2] === JENIS.in ? 'in' : 'out', category: String(r[3] || ''),
    amount: Number(r[4]), method: String(r[5] || 'Tunai'), name: String(r[6] || ''), note: String(r[7] || ''),
    createdAt: ms_(r[8]), updatedAt: ms_(r[9]) };
}
function readTx_(sh) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 10).getValues().filter(r => r[0] !== '').map(rowTx_);
}
function idCol_(sh) {
  const n = sh.getLastRow() - 1;
  return n < 1 ? [] : sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]));
}
function same_(a, b) {
  return a.date === b.date && a.kind === b.kind && a.name === b.name && a.category === b.category &&
    a.method === b.method && a.amount === b.amount && a.note === b.note;
}
function dstr_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v).slice(0, 10); }
function ms_(v) { return v instanceof Date ? v.getTime() : (Date.parse(String(v)) || 0); }

function cats_() {
  const sh = sheet_(SH.KAT), n = sh.getLastRow() - 1, out = { in: [], out: [] };
  if (n < 1) return out;
  sh.getRange(2, 1, n, 2).getValues().forEach(r => {
    const k = r[0] === JENIS.in ? 'in' : r[0] === JENIS.out ? 'out' : null;
    if (k && r[1] !== '') out[k].push(String(r[1]));
  });
  return out;
}
function addCat_(kind, name) {
  name = String(name || '').trim();
  if (!name) return;
  const c = cats_();
  if (c[kind].some(x => x.toLowerCase() === name.toLowerCase())) return;
  const sh = sheet_(SH.KAT);
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[JENIS[kind], name]]);
}

function readSet_(sh) {
  const n = sh.getLastRow() - 1, o = {};
  if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(r => { if (r[0] !== '') o[String(r[0])] = r[1]; });
  return o;
}
function setSet_(sh, key, val) {
  const n = sh.getLastRow() - 1;
  if (n > 0) {
    const keys = sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0])), i = keys.indexOf(key);
    if (i >= 0) { sh.getRange(i + 2, 2).setValue(val); return; }
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[key, val]]);
}
function settings_() {
  const o = readSet_(sheet_(SH.SET));
  return { name: String(o.nama_buku || 'Buku Kas'), opening: Number(o.saldo_awal) || 0, currency: String(o.mata_uang || 'IDR') };
}

function log_(aksi, id, data) {
  const sh = sheet_(SH.LOG);
  sh.getRange(sh.getLastRow() + 1, 1, 1, 4).setValues([[new Date().toISOString(), aksi, id || '', JSON.stringify(data || '').slice(0, 45000)]]);
}

/* ============ UTILITAS, TOKEN, LOCK ============ */
function ss_() {
  const id = prop_('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
function sheet_(name) {
  const s = ss_().getSheetByName(name);
  if (!s) throw ue_('Database belum dibuat. Jalankan fungsi inisialisasi() di Apps Script.', 'setup');
  return s;
}
function ensure_(ss, name, head) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function ue_(msg, code) { const e = new Error(msg); e.user = true; e.code = code || 'validasi'; return e; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function locked_(fn) {
  const l = LockService.getScriptLock();
  if (!l.tryLock(25000)) throw ue_('Server sedang sibuk. Coba lagi sebentar lagi.', 'busy');
  try { return fn(); } finally { l.releaseLock(); }
}

function cekToken_(t) {
  const asli = prop_('API_TOKEN');
  if (!asli) return { ok: false, code: 'setup', error: 'Backend belum diinisialisasi (token belum dibuat).' };
  const cache = CacheService.getScriptCache(), gagal = Number(cache.get('gagal') || 0);
  if (safeEq_(String(t || ''), asli)) { if (gagal) cache.remove('gagal'); return { ok: true }; }
  cache.put('gagal', String(gagal + 1), 600);
  if (gagal + 1 >= MAKS_GAGAL) console.warn('Banyak percobaan token salah: ' + (gagal + 1));
  return { ok: false, code: gagal + 1 >= MAKS_GAGAL ? 'locked' : 'auth',
    error: gagal + 1 >= MAKS_GAGAL ? 'Terlalu banyak percobaan salah. Coba lagi beberapa menit.' : 'Token akses salah.' };
}
function safeEq_(a, b) {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

/* ============ CADANGAN OTOMATIS (opsional, lihat PANDUAN.md) ============ */
/** Menyalin seluruh spreadsheet ke folder Drive "Cadangan Buku Kas" dan menyimpan 14 salinan terbaru. */
function cadangHarian() {
  const ss = ss_(), nama = 'Cadangan Buku Kas ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const it = DriveApp.getFoldersByName('Cadangan Buku Kas');
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder('Cadangan Buku Kas');
  DriveApp.getFileById(ss.getId()).makeCopy(nama, folder);
  const files = [], f = folder.getFiles();
  while (f.hasNext()) files.push(f.next());
  files.sort((a, b) => b.getDateCreated() - a.getDateCreated()).slice(14).forEach(x => x.setTrashed(true));
}
/** Jalankan sekali untuk membuat pemicu cadangan setiap hari pukul 02.00. */
function pasangCadanganOtomatis() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'cadangHarian').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('cadangHarian').timeBased().everyDays(1).atHour(2).create();
}
