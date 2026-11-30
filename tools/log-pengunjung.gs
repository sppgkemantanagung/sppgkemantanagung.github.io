/**
 * Log Pengunjung — SPPG Kemantan Agung
 * Google Apps Script yang menerima log kunjungan dari website (doPost)
 * dan mengirim data log ke admin panel (doGet, wajib pakai kunci).
 *
 * CARA PASANG (sekali saja):
 * 1. Buat Google Sheet baru (mis. "Log Pengunjung SPPG").
 * 2. Menu Ekstensi → Apps Script. Hapus isi Code.gs, tempel seluruh file ini, Simpan.
 * 3. Pilih fungsi "setup" di toolbar → Jalankan → izinkan akses.
 *    Buka "Log eksekusi": catat KUNCI ADMIN yang muncul.
 * 4. Terapkan → Deployment baru → jenis "Aplikasi web":
 *      - Jalankan sebagai : Saya
 *      - Yang memiliki akses: Siapa saja
 *    Salin URL aplikasi web (berakhiran /exec).
 * 5. Admin panel → tab Log Pengunjung → isi URL & kunci → Simpan.
 *
 * Jika kode ini diubah: Terapkan → Kelola deployment → edit → Versi baru
 * (URL tetap sama).
 *
 * Data yang disimpan anonim: tidak ada IP, nama, atau cookie.
 * ID pengunjung = kode acak di browser pengunjung.
 */

var SHEET = 'Log';
var KOLOM = ['waktu', 'jenis', 'kunjungan', 'pengunjung', 'baru', 'halaman', 'judul', 'sumber',
  'perangkat', 'os', 'browser', 'layar', 'bahasa', 'zona', 'koneksi', 'durasi', 'scroll', 'ua'];
var MAKS_BACA = 60000;   // baris terakhir yang dibaca saat admin meminta data

function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  if (sh.getLastRow() === 0) {
    sh.appendRow(KOLOM);
    sh.setFrozenRows(1);
  }
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('KUNCI')) p.setProperty('KUNCI', Utilities.getUuid().replace(/-/g, ''));
  Logger.log('KUNCI ADMIN: ' + p.getProperty('KUNCI'));
}

// Ganti kunci jika bocor (lalu perbarui di admin panel).
function gantiKunci() {
  PropertiesService.getScriptProperties().setProperty('KUNCI', Utilities.getUuid().replace(/-/g, ''));
  setup();
}

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (!d || (d.jenis !== 'view' && d.jenis !== 'end')) return balas({ ok: true });
    if (/bot|crawl|spider|slurp|headless|lighthouse/i.test(d.ua || '')) return balas({ ok: true });
    var s = function (v, n) { return String(v == null ? '' : v).slice(0, n || 120); };
    var angka = function (v, maks) { v = Number(v) || 0; return Math.max(0, Math.min(v, maks)); };
    var baris = [
      new Date(), s(d.jenis, 8), s(d.kunjungan, 24), s(d.pengunjung, 24), d.baru ? 1 : 0,
      s(d.halaman), s(d.judul), s(d.sumber, 60), s(d.perangkat, 16), s(d.os, 24), s(d.browser, 32),
      s(d.layar, 16), s(d.bahasa, 16), s(d.zona, 40), s(d.koneksi, 8),
      Math.round(angka(d.durasi, 86400)), Math.round(angka(d.scroll, 100)), s(d.ua, 300)
    ];
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try { SpreadsheetApp.getActive().getSheetByName(SHEET).appendRow(baris); }
    finally { lock.releaseLock(); }
  } catch (err) { /* abaikan data rusak */ }
  return balas({ ok: true });
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  var kunci = PropertiesService.getScriptProperties().getProperty('KUNCI');
  if (!kunci || p.kunci !== kunci) return balas({ ok: false, error: 'Kunci salah.' });
  var dari = new Date((p.dari || '2000-01-01') + 'T00:00:00+07:00');
  var sampai = new Date((p.sampai || '2999-12-31') + 'T23:59:59+07:00');
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
  var n = sh ? sh.getLastRow() : 0;
  if (n < 2) return balas({ ok: true, kolom: KOLOM, baris: [], total: 0 });
  var mulai = Math.max(2, n - MAKS_BACA + 1);
  var nilai = sh.getRange(mulai, 1, n - mulai + 1, KOLOM.length).getValues();
  var out = [];
  for (var i = 0; i < nilai.length; i++) {
    var t = nilai[i][0];
    if (t instanceof Date && t >= dari && t <= sampai) {
      nilai[i][0] = t.getTime();
      out.push(nilai[i]);
    }
  }
  return balas({ ok: true, kolom: KOLOM, baris: out, total: n - 1, terpotong: mulai > 2 });
}

function balas(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
