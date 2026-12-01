/* =========================================================
   SPPG Kemantan Agung — Admin Panel
   - Login dengan passcode: passcode membuka (dekripsi) paket
     { token GitHub, dataKey } yang tersimpan di data/admins.json.
   - dataKey dipakai untuk mengenkripsi data pribadi (PIC) di
     data/pic.enc.json, karena repo bersifat publik.
   - Setiap simpan = 1 commit ke repo lewat GitHub Contents API.
   Lihat rule.md bagian "Admin panel".
   ========================================================= */
(function ($) {
  'use strict';

  var CONFIG = {
    owner: 'sppgkemantanagung',
    repo: 'sppgkemantanagung.github.io',
    branch: 'main',
    iterasi: 310000,       // PBKDF2 (harus sama dengan data/admins.json)
    minPasscode: 12
  };

  var FILES = {
    menu: 'data/menu.json',
    staff: 'data/staff.json',
    relawan: 'data/relawan.json',
    penerima: 'data/penerima.json',
    pic: 'data/pic.enc.json',
    absen: 'data/absen.enc.json',
    distribusi: 'data/distribusi.enc.json',
    profil: 'data/profil.json',
    admins: 'data/admins.json'
  };

  var JENIS_PENERIMA = ['SD/MI', 'SMP', 'SMA', 'PAUD/KB/TK', 'Posyandu (3B)'];
  var JABATAN_PIC = ['Kepala Sekolah', 'Wakil Kepala Sekolah', 'Waka Kesiswaan', 'Guru', 'Wali Kelas', 'Operator Sekolah', 'Kader Posyandu', 'Ketua Kader Posyandu', 'Bidan Desa', 'Kepala PAUD'];
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var SESSION_KEY = 'sppg_admin_session';

  // Kata kunci untuk mengelompokkan item menu ke komponen (urutan = prioritas)
  var KATA_KUNCI = [
    ['buah', ['pisang', 'semangka', 'melon', 'jeruk', 'apel', 'anggur', 'kelengkeng', 'pepaya', 'salak', 'mangga', 'nanas', 'buah', 'jambu', 'pir', 'buah naga', 'rambutan', 'duku', 'alpukat', 'sirsak', 'belimbing']],
    ['sayur', ['kacang panjang', 'sayur', 'kol', 'timun', 'mentimun', 'selada', 'bayam', 'wortel', 'buncis', 'kangkung', 'sawi', 'tumis', 'sop', 'sup', 'capcay', 'labu', 'terong', 'tauge', 'toge', 'brokoli', 'susu', 'lalapan', 'urap', 'pecel']],
    ['protein_hewani', ['ayam', 'chicken', 'ikan', 'lele', 'nila', 'tongkol', 'patin', 'daging', 'sapi', 'telur', 'udang', 'bakso', 'nugget', 'sosis', 'rendang', 'kambing', 'bebek', 'fish', 'beef', 'egg', 'teri', 'cumi']],
    ['protein_nabati', ['tahu', 'tempe', 'kacang', 'oncom', 'edamame', 'kedelai']],
    ['karbohidrat', ['nasi', 'jagung', 'jasuke', 'roti', 'kentang', 'mie', 'mi', 'bihun', 'ubi', 'singkong', 'spaghetti', 'makaroni', 'lontong', 'ketupat', 'burger', 'bubur', 'pasta']]
  ];

  var DEFAULT_KOMPONEN_MENU = [
    { key: 'karbohidrat', label: 'Karbohidrat', ikon: 'fa-solid fa-bowl-rice', contoh: 'nasi / jagung / roti' },
    { key: 'protein_hewani', label: 'Protein Hewani', ikon: 'fa-solid fa-drumstick-bite', contoh: 'ayam / ikan / lele / daging / telur' },
    { key: 'protein_nabati', label: 'Protein Nabati', ikon: 'fa-solid fa-seedling', contoh: 'tahu / tempe / kacang' },
    { key: 'sayur', label: 'Sayur / Susu', ikon: 'fa-solid fa-carrot', contoh: 'sayur, atau susu sebagai pengganti' },
    { key: 'buah', label: 'Buah', ikon: 'fa-solid fa-apple-whole', contoh: 'buah segar' }
  ];

  var session = null;   // { id, nama, role, token, dataKey }
  var store = {};       // { key: { data, sha, plain? } }
  var ENC_FILES = ['pic', 'absen', 'distribusi'];   // file terenkripsi dengan dataKey
  var currentTab = null;

  /* =====================================================
     Utilitas
     ===================================================== */

  function esc(s) { return $('<div>').text(s == null ? '' : String(s)).html(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isSuper() { return session && session.role === 'superadmin'; }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  function initials(nama) {
    return String(nama || '?').trim().split(/\s+/).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }

  function slug(s) {
    return String(s || 'foto').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'foto';
  }

  function parseISO(iso) { var d = new Date(iso + 'T00:00:00'); return isNaN(d) ? null : d; }
  function toISO(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function todayISO() { return toISO(new Date()); }
  function selisihHari(a, b) { return Math.round((parseISO(a) - parseISO(b)) / 86400000); }

  function formatTanggal(iso, pendek) {
    var d = parseISO(iso);
    if (!d) return iso || '';
    return d.toLocaleDateString('id-ID', pendek
      ? { weekday: 'short', day: 'numeric', month: 'short' }
      : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatAngka(n, desimal) {
    return Number(n || 0).toLocaleString('id-ID', desimal ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function setPath(obj, path, val) {
    var keys = path.split('.'), o = obj;
    keys.slice(0, -1).forEach(function (k) { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    o[keys[keys.length - 1]] = val;
  }

  function debounce(fn, ms) {
    var t;
    return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
  }

  function busy(on, text) {
    $('#busyText').text(text || 'Memproses…');
    $('#busy').toggleClass('d-none', !on);
  }

  function toast(msg, type) {
    var cls = type === 'error' ? 'text-bg-danger' : 'text-bg-success';
    var $t = $('<div class="toast align-items-center border-0 ' + cls + '" role="alert"><div class="d-flex">' +
      '<div class="toast-body">' + esc(msg) + '</div>' +
      '<button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div></div>');
    $('#toastWrap').append($t);
    var t = new bootstrap.Toast($t[0], { delay: type === 'error' ? 8000 : 4000 });
    $t.on('hidden.bs.toast', function () { $t.remove(); });
    t.show();
  }

  function confirmBox(pesan) { return window.confirm(pesan); }

  // Nomor HP Indonesia -> format wa.me (62…)
  function waNumber(hp) {
    var d = String(hp || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.charAt(0) === '0') d = '62' + d.slice(1);
    else if (d.charAt(0) === '8') d = '62' + d;
    return d;
  }

  /* =====================================================
     Base64 & kriptografi (Web Crypto: PBKDF2 + AES-GCM)
     ===================================================== */

  function bytesToB64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function b64ToBytes(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  function utf8ToB64(str) { return bytesToB64(new TextEncoder().encode(str)); }
  function b64ToUtf8(b64) { return new TextDecoder().decode(b64ToBytes(b64)); }

  async function deriveKey(passcode, salt, usage, iterasi) {
    var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iterasi || CONFIG.iterasi, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, [usage]);
  }

  // Paket admin = { token, dataKey } dienkripsi dengan passcode.
  async function encryptPayload(passcode, payload) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await deriveKey(passcode, salt, 'encrypt');
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
    return { salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(ct)) };
  }

  function myPayload(token) { return { token: token || session.token, dataKey: session.dataKey }; }

  // Mengembalikan paket jika passcode cocok, null jika tidak.
  async function decryptEntry(passcode, entry, iterasi) {
    try {
      var key = await deriveKey(passcode, b64ToBytes(entry.salt), 'decrypt', iterasi);
      var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(entry.iv) }, key, b64ToBytes(entry.data));
      var p = JSON.parse(new TextDecoder().decode(pt));
      return p && p.token ? p : null;
    } catch (e) {
      return null;
    }
  }

  async function dataKeyObj() {
    if (!session.dataKey) throw new Error('Akun Anda belum punya kunci data PIC. Minta superadmin menghapus lalu menambahkan ulang akun Anda.');
    return crypto.subtle.importKey('raw', b64ToBytes(session.dataKey), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  async function encryptData(obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, await dataKeyObj(), new TextEncoder().encode(JSON.stringify(obj)));
    return { iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(ct)) };
  }

  async function decryptData(file) {
    if (!file || !file.data) return {};
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(file.iv) }, await dataKeyObj(), b64ToBytes(file.data));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  function newId(prefix) { return (prefix || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* =====================================================
     GitHub Contents API
     ===================================================== */

  function apiUrl(path) {
    return 'https://api.github.com/repos/' + CONFIG.owner + '/' + CONFIG.repo + '/contents/' + path;
  }

  async function gh(method, path, body, tokenOverride) {
    var res = await fetch(apiUrl(path) + (method === 'GET' ? '?ref=' + CONFIG.branch : ''), {
      method: method,
      cache: 'no-store',
      headers: {
        'Authorization': 'Bearer ' + (tokenOverride || session.token),
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
      var pesan = 'Gagal menghubungi GitHub (' + res.status + ').';
      if (res.status === 401) pesan = 'Token GitHub tidak valid atau kedaluwarsa. Hubungi superadmin untuk mengganti token.';
      else if (res.status === 403) pesan = 'Token tidak punya izin menulis ke repo, atau batas akses GitHub tercapai.';
      else if (res.status === 404) pesan = 'File atau repo tidak ditemukan: ' + path;
      else if (res.status === 409 || res.status === 422) pesan = 'Data sudah diubah admin lain. Muat ulang halaman lalu ulangi.';
      var err = new Error(pesan); err.status = res.status; throw err;
    }
    return res.json();
  }

  async function loadFile(key, force) {
    if (store[key] && !force) return store[key];
    try {
      var r = await gh('GET', FILES[key]);
      store[key] = { data: JSON.parse(b64ToUtf8(r.content)), sha: r.sha };
    } catch (e) {
      if (ENC_FILES.indexOf(key) >= 0 && e.status === 404) store[key] = { data: {}, sha: undefined };
      else throw e;
    }
    if (ENC_FILES.indexOf(key) >= 0) store[key].plain = await decryptData(store[key].data);
    return store[key];
  }

  // Simpan data baru (draft) sebagai satu commit.
  async function saveFile(key, data, pesan, tokenOverride) {
    busy(true, 'Menyimpan ke GitHub…');
    try {
      var r = await gh('PUT', FILES[key], {
        message: pesan + ' — oleh ' + session.nama,
        content: utf8ToB64(JSON.stringify(data, null, 2) + '\n'),
        sha: store[key] && store[key].sha,
        branch: CONFIG.branch
      }, tokenOverride);
      store[key] = { data: data, sha: r.content.sha };
      toast('Tersimpan. Website ter-update dalam ±1–2 menit.');
    } finally {
      busy(false);
    }
  }

  async function saveEnc(key, plain, pesan, ket) {
    var enc = await encryptData(plain);
    await saveFile(key, {
      versi: 1,
      keterangan: ket + ' terenkripsi. Hanya bisa dibaca lewat admin panel.',
      iv: enc.iv, data: enc.data
    }, pesan);
    store[key].plain = plain;
  }

  function savePic(plain, pesan) { return saveEnc('pic', plain, pesan, 'Data PIC'); }

  async function uploadImage(folder, nama, dataUrl) {
    var path = 'assets/img/' + folder + '/' + slug(nama) + '-' + Date.now() + '.jpg';
    await gh('PUT', path, {
      message: 'Upload foto ' + nama + ' — oleh ' + session.nama,
      content: dataUrl.split(',')[1],
      branch: CONFIG.branch
    });
    return path;
  }

  function resizeImage(file, max) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('File bukan gambar yang valid.')); };
      img.src = url;
    });
  }

  /* =====================================================
     Form builder generik
     field: { name, label, type, required, options, help, placeholder, col, list, rows }
     type: text | textarea | number | date | time | email | tel | select | lines | list | photo | password | heading
     ===================================================== */

  function fieldHtml(f, value) {
    if (f.type === 'heading') {
      return '<div class="col-12"><div class="form-heading">' + (f.ikon ? '<i class="' + f.ikon + ' me-2"></i>' : '') + esc(f.label) + '</div>' +
        (f.help ? '<p class="form-text mt-0 mb-3">' + esc(f.help) + '</p>' : '') + '</div>';
    }
    var id = 'f_' + f.name.replace(/\./g, '_') + '_' + Math.random().toString(36).slice(2, 6);
    var req = f.required ? ' required' : '';
    var label = '<label class="form-label" for="' + id + '">' + esc(f.label) + (f.required ? ' <span class="text-danger">*</span>' : '') + '</label>';
    var help = f.help ? '<div class="form-text">' + esc(f.help) + '</div>' : '';
    var ph = f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '';
    var v = value == null ? '' : value;
    var input;

    switch (f.type) {
      case 'textarea':
        input = '<textarea class="form-control" id="' + id + '" rows="' + (f.rows || 3) + '"' + ph + req + '>' + esc(v) + '</textarea>';
        break;
      case 'lines':
        input = '<textarea class="form-control" id="' + id + '" rows="' + (f.rows || 4) + '"' + ph + req + '>' + esc((v || []).join('\n')) + '</textarea>';
        help = help || '<div class="form-text">Satu baris = satu item.</div>';
        break;
      case 'select':
        input = '<select class="form-select" id="' + id + '"' + req + '>' + f.options.map(function (o) {
          var val = typeof o === 'object' ? o.value : o, lab = typeof o === 'object' ? o.label : o;
          return '<option value="' + esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + esc(lab) + '</option>';
        }).join('') + '</select>';
        break;
      case 'list':
        var items = (v && v.length) ? v : [''];
        input = '<div class="list-field" id="' + id + '">' + items.map(listRow).join('') + '</div>' +
          '<button type="button" class="btn btn-sm btn-outline-primary list-add"><i class="fa-solid fa-plus me-1"></i>Tambah baris</button>';
        break;
      case 'photo':
        var src = v || '';
        input = '<div class="d-flex align-items-center gap-3 photo-field" id="' + id + '">' +
          '<img class="photo-preview" src="' + esc(src) + '" alt="" ' + (src ? '' : 'style="visibility:hidden"') + '>' +
          '<div class="flex-grow-1"><input type="file" accept="image/*" class="form-control form-control-sm mb-2">' +
          '<input type="text" class="form-control form-control-sm photo-path" value="' + esc(src) + '" placeholder="atau path, mis. assets/img/staff/nama.jpg">' +
          '<button type="button" class="btn btn-link btn-sm text-danger p-0 mt-1 photo-clear">Hapus foto</button></div></div>';
        help = '<div class="form-text">Foto otomatis diperkecil (maks 600px) lalu diunggah saat Simpan. Disarankan foto setengah badan, rasio persegi.</div>';
        break;
      default:
        var listAttr = '', dl = '';
        if (f.list) {
          listAttr = ' list="' + id + '_dl"';
          dl = '<datalist id="' + id + '_dl">' + f.list.map(function (o) { return '<option value="' + esc(o) + '">'; }).join('') + '</datalist>';
        }
        input = '<input type="' + (f.type || 'text') + '" class="form-control" id="' + id + '" value="' + esc(v) + '"' + ph + req + listAttr +
          (f.type === 'number' ? ' step="any" min="0"' : '') + (f.type === 'password' ? ' autocomplete="new-password"' : '') + '>' + dl;
    }
    return '<div class="' + (f.col || 'col-12') + ' mb-3" data-field="' + esc(f.name) + '">' + label + input + help + '</div>';
  }

  function listRow(val) {
    return '<div class="list-row"><input type="text" class="form-control" value="' + esc(val) + '">' +
      '<button type="button" class="btn btn-outline-danger btn-icon list-del" aria-label="Hapus baris"><i class="fa-solid fa-xmark"></i></button></div>';
  }

  function renderFields(fields, values) {
    return '<div class="row">' + fields.map(function (f) { return fieldHtml(f, f.type === 'heading' ? null : getPath(values || {}, f.name)); }).join('') + '</div>';
  }

  // Baca nilai form. Melempar Error berisi pesan jika ada yang wajib kosong.
  function readFields($root, fields) {
    var out = {};
    fields.forEach(function (f) {
      if (f.type === 'heading') return;
      var $w = $root.find('[data-field="' + f.name + '"]');
      var val;
      switch (f.type) {
        case 'lines':
          val = $w.find('textarea').val().split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
          break;
        case 'list':
          val = $w.find('.list-row input').map(function () { return $(this).val().trim(); }).get().filter(Boolean);
          break;
        case 'photo':
          val = { path: $w.find('.photo-path').val().trim(), pending: $w.find('.photo-field').data('pending') || null };
          break;
        case 'number':
          var n = $w.find('input').val();
          val = n === '' ? null : Number(n);
          break;
        default:
          val = $w.find('input, textarea, select').first().val();
          val = typeof val === 'string' ? val.trim() : val;
      }
      var kosong = val == null || val === '' || (Array.isArray(val) && !val.length);
      if (f.required && kosong) throw new Error('"' + f.label + '" wajib diisi.');
      setPath(out, f.name, val);
    });
    return out;
  }

  // Unggah foto yang dipilih (jika ada) lalu kembalikan path akhirnya.
  async function resolvePhoto(photoVal, folder, nama) {
    if (photoVal.pending) {
      busy(true, 'Mengunggah foto…');
      try { return await uploadImage(folder, nama, photoVal.pending); } finally { busy(false); }
    }
    return photoVal.path;
  }

  // Event untuk field dinamis (berlaku di modal & panel)
  $(document)
    .on('click', '.list-add', function () { $(this).prev('.list-field').append(listRow('')).find('input').last().trigger('focus'); })
    .on('click', '.list-del', function () {
      var $f = $(this).closest('.list-field');
      if ($f.find('.list-row').length > 1) $(this).closest('.list-row').remove();
      else $(this).siblings('input').val('');
      $f.trigger('input');
    })
    .on('change', '.photo-field input[type=file]', async function () {
      var file = this.files[0], $f = $(this).closest('.photo-field');
      if (!file) return;
      try {
        var dataUrl = await resizeImage(file, 600);
        $f.data('pending', dataUrl);
        $f.find('.photo-preview').attr('src', dataUrl).css('visibility', 'visible');
      } catch (e) { toast(e.message, 'error'); }
    })
    .on('click', '.photo-clear', function () {
      var $f = $(this).closest('.photo-field');
      $f.removeData('pending').find('.photo-path').val('');
      $f.find('input[type=file]').val('');
      $f.find('.photo-preview').attr('src', '').css('visibility', 'hidden');
    });

  /* ---------- Modal ---------- */

  var modal, modalSubmit;

  function openModal(opts) {
    var $m = $('#formModal');
    $m.find('.modal-dialog').toggleClass('modal-xl', !!opts.xl).toggleClass('modal-lg', !opts.xl);
    $m.find('.modal-title').text(opts.title);
    $m.find('.modal-body').off().html(opts.html);
    $m.find('.form-error').addClass('d-none');
    modalSubmit = opts.onSubmit;
    $m.find('[type=submit]').html('<i class="fa-solid ' + (opts.submitIcon || 'fa-floppy-disk') + ' me-1"></i>' + esc(opts.submitLabel || 'Simpan'));
    if (opts.onMount) opts.onMount($m.find('.modal-body'));
    modal.show();
  }

  function openForm(opts) {
    openModal({
      title: opts.title,
      xl: opts.xl,
      html: (opts.intro ? '<p class="text-muted">' + opts.intro + '</p>' : '') + renderFields(opts.fields, opts.values),
      onSubmit: async function () {
        var vals = readFields($('#formModal .modal-body'), opts.fields);
        await opts.onSubmit(vals);
      }
    });
  }

  /* =====================================================
     Login & sesi
     ===================================================== */

  async function login(passcode) {
    var auth = await $.ajax({ url: FILES.admins, dataType: 'json', cache: false });
    var iterasi = (auth.kdf && auth.kdf.iterasi) || CONFIG.iterasi;
    var list = auth.admins || [];
    for (var i = 0; i < list.length; i++) {
      var p = await decryptEntry(passcode, list[i], iterasi);
      if (p) {
        session = { id: list[i].id, nama: list[i].nama, role: list[i].role, token: p.token, dataKey: p.dataKey || null };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        localStorage.setItem('skipgc', 't');   // kunjungan admin tidak dihitung GoatCounter
        return true;
      }
    }
    return false;
  }

  function logout() {
    sessionStorage.removeItem(SESSION_KEY);
    session = null; store = {};
    location.reload();
  }

  function showLogin() {
    $('#viewApp').addClass('d-none');
    $('#viewLogin').removeClass('d-none');
    $('#inputPasscode').trigger('focus');
  }

  function showApp() {
    $('#viewLogin').addClass('d-none');
    $('#viewApp').removeClass('d-none');
    $('#sesiNama').text(session.nama);
    $('#sesiRole').text(isSuper() ? 'Superadmin' : 'Admin');

    var tabs = TABS.filter(function (t) { return !t.superOnly || isSuper(); });
    $('#adminTabs').html(tabs.map(function (t) {
      return '<li class="nav-item"><button class="nav-link" data-tab="' + t.key + '"><i class="' + t.ikon + '"></i> ' + esc(t.label) + '</button></li>';
    }).join(''));
    openTab(tabs[0].key);
  }

  async function openTab(key) {
    var tab = TABS.filter(function (t) { return t.key === key; })[0];
    if (!tab || (tab.superOnly && !isSuper())) return;
    currentTab = key;
    $('#adminTabs .nav-link').removeClass('active').filter('[data-tab="' + key + '"]').addClass('active');
    var $c = $('#adminContent').off().html('<div class="text-center p-5"><div class="spinner-border text-primary"></div></div>');
    try {
      await Promise.all(tab.files.map(function (f) { return loadFile(f); }));
      tab.render($c);
    } catch (e) {
      $c.html('<div class="alert alert-danger"><i class="fa-solid fa-triangle-exclamation me-2"></i>' + esc(e.message) + '</div>');
      if (e.status === 401) toast(e.message, 'error');
    }
  }

  function refresh() { openTab(currentTab); }

  // Pembungkus aksi simpan: tampilkan error sebagai toast.
  function run(fn) {
    return async function () {
      try { await fn.apply(this, arguments); }
      catch (e) { busy(false); toast(e.message, 'error'); }
    };
  }

  function panelHead(title, sub, btnHtml) {
    return '<div class="panel-head"><div><h2 class="panel-title">' + esc(title) + '</h2>' +
      (sub ? '<p class="panel-sub">' + sub + '</p>' : '') + '</div>' + (btnHtml || '') + '</div>';
  }

  function moveItem(arr, i, dir) {
    var j = i + dir;
    if (j < 0 || j >= arr.length) return false;
    var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    return true;
  }

  function actionBtns(i, opts) {
    opts = opts || {};
    var h = '';
    if (opts.move) {
      h += '<button class="btn btn-light btn-icon" data-act="up" data-i="' + i + '" title="Naik"><i class="fa-solid fa-arrow-up"></i></button> ' +
        '<button class="btn btn-light btn-icon" data-act="down" data-i="' + i + '" title="Turun"><i class="fa-solid fa-arrow-down"></i></button> ';
    }
    if (opts.dup) h += '<button class="btn btn-light btn-icon" data-act="dup" data-i="' + i + '" title="Duplikat"><i class="fa-regular fa-copy"></i></button> ';
    h += '<button class="btn btn-outline-primary btn-icon" data-act="edit" data-i="' + i + '" title="Edit"><i class="fa-solid fa-pen"></i></button> ' +
      '<button class="btn btn-outline-danger btn-icon" data-act="del" data-i="' + i + '" title="Hapus"><i class="fa-solid fa-trash"></i></button>';
    return h;
  }

  function thumbHtml(nama, foto) {
    return foto
      ? '<img class="thumb" src="' + esc(foto) + '" alt="">'
      : '<span class="thumb-initial">' + esc(initials(nama)) + '</span>';
  }

  /* =====================================================
     TAB: Menu & nilai gizi
     ===================================================== */

  function komponenMenu() { return (store.menu.data.komponen_menu && store.menu.data.komponen_menu.length) ? store.menu.data.komponen_menu : DEFAULT_KOMPONEN_MENU; }
  function komponenGizi() { return store.menu.data.komponen_gizi || []; }

  function cocokKata(s, kata) {
    return new RegExp('(^|[^a-z])' + kata.replace(/ /g, '\\s+') + '([^a-z]|$)', 'i').test(s);
  }

  // Tebak komponen sebuah item menu dari kata kunci
  function klasifikasi(item) {
    for (var i = 0; i < KATA_KUNCI.length; i++) {
      if (KATA_KUNCI[i][1].some(function (k) { return cocokKata(item, k); })) return KATA_KUNCI[i][0];
    }
    return null;
  }

  // Bagi daftar item (+ daftar bahan) ke slot komponen
  function petakanKeSlot(items, bahan) {
    var kom = {}, pelengkap = [];
    items.forEach(function (it) {
      var c = klasifikasi(it);
      if (c && !kom[c]) kom[c] = { nama: it, bahan: '' };
      else pelengkap.push(it);
    });
    var dipakai = {};
    (bahan || []).forEach(function (b) {
      var c = klasifikasi(b);
      if (c && kom[c] && !dipakai[c]) { kom[c].bahan = b; dipakai[c] = true; }
    });
    return { komponen: kom, pelengkap: pelengkap };
  }

  // Ambil struktur komponen dari entri (mendukung data lama tanpa "komponen")
  function strukturEntri(e) {
    if (e.komponen) return { komponen: e.komponen, pelengkap: e.pelengkap || [] };
    return petakanKeSlot(e.menu || [], String(e.komposisi || '').split('+').map(function (s) { return s.trim(); }).filter(Boolean));
  }

  // Indeks riwayat: per slot -> daftar nama menu + bahan + frekuensi
  function indeksRiwayat(kecuali) {
    var idx = {};
    komponenMenu().forEach(function (k) { idx[k.key] = {}; });
    idx.pelengkap = {};
    (store.menu.data.daftar_menu || []).forEach(function (e, i) {
      if (i === kecuali) return;
      var s = strukturEntri(e);
      Object.keys(s.komponen).forEach(function (key) {
        var n = s.komponen[key].nama, id = norm(n);
        if (!idx[key] || !id) return;
        var r = idx[key][id] = idx[key][id] || { nama: n, bahan: '', jumlah: 0, terakhir: '' };
        r.jumlah++;
        if (e.tanggal > r.terakhir) { r.terakhir = e.tanggal; if (s.komponen[key].bahan) r.bahan = s.komponen[key].bahan; }
      });
      s.pelengkap.forEach(function (p) {
        var r = idx.pelengkap[norm(p)] = idx.pelengkap[norm(p)] || { nama: p, jumlah: 0 };
        r.jumlah++;
      });
    });
    return idx;
  }

  function urutRiwayat(obj) {
    return Object.keys(obj).map(function (k) { return obj[k]; })
      .sort(function (a, b) { return b.jumlah - a.jumlah || a.nama.localeCompare(b.nama); });
  }

  // Parser teks dari ahli gizi (tabel: nilai gizi / pk / pb / menu / komposisi)
  function parseAhliGizi(text) {
    var alias = { energi: 'kalori', kalori: 'kalori', kal: 'kalori', kkal: 'kalori', protein: 'protein', lemak: 'lemak', karbo: 'karbohidrat', karbohidrat: 'karbohidrat', kh: 'karbohidrat', serat: 'serat' };
    var urutan = ['kalori', 'protein', 'lemak', 'karbohidrat', 'serat'];
    var hasil = { gizi: { porsi_kecil: {}, porsi_besar: {} }, menu: [], bahan: [], terisi: 0 };
    var pisah = function (s) { return s.split('+').map(function (x) { return x.trim(); }).filter(Boolean); };

    text.split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var low = line.toLowerCase();
      if (/^nilai\s*gizi/.test(low) || (/protein/.test(low) && /lemak/.test(low))) {
        var kata = (low.replace(/^nilai\s*gizi/, '').match(/[a-z]+/g) || []).map(function (w) { return alias[w]; }).filter(Boolean);
        if (kata.length) urutan = kata;
        return;
      }
      var m = low.match(/^(pk|pb|porsi\s*kecil|porsi\s*besar)\b/);
      if (m) {
        var porsi = /^(pk|porsi\s*kecil)/.test(m[1]) ? 'porsi_kecil' : 'porsi_besar';
        var angka = (line.slice(m[0].length).match(/\d+(?:[.,]\d+)?/g) || []).map(function (n) { return Number(n.replace(',', '.')); });
        angka.forEach(function (n, i) { if (urutan[i]) { hasil.gizi[porsi][urutan[i]] = n; hasil.terisi++; } });
        return;
      }
      if (/^menu\b/.test(low)) { hasil.menu = pisah(line.replace(/^menu\s*:?\s*/i, '')); return; }
      if (/^komposisi\b/.test(low)) { hasil.bahan = pisah(line.replace(/^komposisi\s*:?\s*/i, '')); }
    });
    return hasil;
  }

  // Hari kerja berikutnya yang belum punya menu
  function tanggalSaranBerikutnya() {
    var ada = {};
    (store.menu.data.daftar_menu || []).forEach(function (e) { ada[e.tanggal] = true; });
    var d = new Date(); d.setHours(0, 0, 0, 0);
    for (var i = 0; i < 60; i++) {
      var iso = toISO(d);
      if (d.getDay() !== 0 && d.getDay() !== 6 && !ada[iso]) return iso;
      d.setDate(d.getDate() + 1);
    }
    return todayISO();
  }

  var menuFilter = '';

  function hariKerjaKeDepan(n) {
    var out = [], d = new Date(); d.setHours(0, 0, 0, 0);
    while (out.length < n) {
      if (d.getDay() !== 0 && d.getDay() !== 6) out.push(toISO(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  // Item menu terurut per komponen (+ pelengkap)
  function itemsMenu(e) {
    var s = strukturEntri(e);
    return komponenMenu().filter(function (k) { return s.komponen[k.key] && s.komponen[k.key].nama; }).map(function (k) {
      return { key: k.key, label: k.label, ikon: k.ikon, nama: s.komponen[k.key].nama };
    }).concat(s.pelengkap.map(function (p) {
      return { key: 'pelengkap', label: 'Pelengkap', ikon: 'fa-solid fa-plus', nama: p };
    }));
  }

  // Menu ditampilkan satu item per baris
  function menuLines(e, ringkas) {
    var it = itemsMenu(e);
    if (!it.length) return '<div class="text-muted small">Menu belum diisi.</div>';
    return '<ul class="mlines' + (ringkas ? ' mlines-sm' : '') + '">' + it.map(function (x) {
      return '<li title="' + esc(x.label) + '"><i class="' + esc(x.ikon) + ' mi-' + esc(x.key) + '"></i><span>' + esc(x.nama) + '</span></li>';
    }).join('') + '</ul>';
  }

  function nilaiGizi(e, porsi, key) {
    var v = getPath(e, 'gizi.' + porsi + '.' + key);
    return v == null || v === '' ? '–' : formatAngka(v, true);
  }

  // Tabel kecil semua komponen gizi: label | kecil | besar
  function giziMini(e) {
    return '<table class="gmini"><thead><tr><th></th><th>Kecil</th><th>Besar</th></tr></thead><tbody>' +
      komponenGizi().map(function (k) {
        return '<tr><td>' + esc(k.label) + ' <small>' + esc(k.satuan) + '</small></td>' +
          '<td>' + nilaiGizi(e, 'porsi_kecil', k.key) + '</td><td>' + nilaiGizi(e, 'porsi_besar', k.key) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  // Pemeriksaan otomatis: hal yang perlu ditindaklanjuti admin
  function periksaMenu(semua, today) {
    var KG = komponenGizi(), KM = komponenMenu(), out = [];
    var batasLalu = new Date(); batasLalu.setDate(batasLalu.getDate() - 14);
    var isoLalu = toISO(batasLalu);
    semua.forEach(function (x) {
      var e = x.m, t = e.tanggal;
      if (t < isoLalu) return;
      var label = formatTanggal(t, true);
      var kosongGizi = KG.filter(function (k) {
        return getPath(e, 'gizi.porsi_kecil.' + k.key) == null || getPath(e, 'gizi.porsi_besar.' + k.key) == null;
      });
      if (kosongGizi.length) out.push({ i: x.i, t: t, lvl: 'warn', ikon: 'fa-solid fa-flask', teks: '<b>' + esc(label) + '</b> — nilai gizi belum lengkap (' + esc(kosongGizi.map(function (k) { return k.label; }).join(', ')) + ')' });
      var s = strukturEntri(e);
      var kosongSlot = KM.filter(function (k) { return !s.komponen[k.key] || !s.komponen[k.key].nama; });
      if (t >= today && kosongSlot.length) out.push({ i: x.i, t: t, lvl: 'warn', ikon: 'fa-solid fa-puzzle-piece', teks: '<b>' + esc(label) + '</b> — komponen kosong: ' + esc(kosongSlot.map(function (k) { return k.label; }).join(', ')) });
      var terbalik = KG.filter(function (k) {
        var b = getPath(e, 'gizi.porsi_besar.' + k.key), kc = getPath(e, 'gizi.porsi_kecil.' + k.key);
        return b != null && kc != null && +b < +kc;
      });
      if (terbalik.length) {
        out.push({ i: x.i, t: t, lvl: 'danger', ikon: 'fa-solid fa-scale-unbalanced', teks: '<b>' + esc(label) + '</b> — porsi besar lebih kecil dari porsi kecil: ' + esc(terbalik.map(function (k) { return k.label; }).join(', ')) });
      }
      // Lauk hewani sama dalam 7 hari sebelumnya
      var lauk = s.komponen.protein_hewani && norm(s.komponen.protein_hewani.nama);
      if (t >= today && lauk) {
        var ulang = semua.filter(function (y) {
          var d = selisihHari(t, y.m.tanggal);
          var k = strukturEntri(y.m).komponen.protein_hewani;
          return d > 0 && d <= 7 && k && norm(k.nama) === lauk;
        })[0];
        if (ulang) out.push({ i: x.i, t: t, lvl: 'info', ikon: 'fa-solid fa-repeat', teks: '<b>' + esc(label) + '</b> — lauk <i>' + esc(s.komponen.protein_hewani.nama) + '</i> sama dengan ' + esc(formatTanggal(ulang.m.tanggal, true)) });
      }
    });
    return out.sort(function (a, b) { return a.t < b.t ? -1 : 1; });
  }

  var MENU_VIEW_KEY = 'sppg_menu_view_v2'; // v2: default berubah ke Kartu
  var MENU_VIEWS = [
    { key: 'kartu', label: 'Kartu', ikon: 'fa-solid fa-grip' },
    { key: 'tabel', label: 'Tabel', ikon: 'fa-solid fa-table' },
    { key: 'daftar', label: 'Daftar', ikon: 'fa-solid fa-list' },
    { key: 'kalender', label: 'Kalender', ikon: 'fa-regular fa-calendar-days' }
  ];
  var menuView = (function () {
    try { var v = localStorage.getItem(MENU_VIEW_KEY); return MENU_VIEWS.some(function (x) { return x.key === v; }) ? v : 'kartu'; }
    catch (e) { return 'kartu'; }
  })();
  var calBulan = null; // Date hari pertama bulan yang tampil di kalender

  function renderMenu($c) {
    var data = store.menu.data, today = todayISO();
    var KG = komponenGizi();
    var semua = (data.daftar_menu || []).map(function (m, i) { return { m: m, i: i }; })
      .sort(function (a, b) { return a.m.tanggal < b.m.tanggal ? 1 : -1; });
    var perTanggal = {};
    semua.forEach(function (x) { perTanggal[x.m.tanggal] = x; });
    var hariIni = perTanggal[today];

    // --- Kartu 1: menu hari ini (satu item per baris)
    var kartuHariIni = '<div class="mcard ' + (hariIni ? '' : 'mcard-warn') + '">' +
      '<div class="mcard-head"><span><i class="fa-regular fa-calendar-check me-2"></i>Menu Hari Ini</span><small>' + esc(formatTanggal(today)) + '</small></div>' +
      (hariIni
        ? menuLines(hariIni.m) +
          '<div class="mcard-foot justify-content-end">' + actionBtns(hariIni.i, { dup: true }) + '</div>'
        : '<div class="mcard-empty"><i class="fa-solid fa-triangle-exclamation"></i><div><b>Belum ada menu untuk hari ini.</b><br><small>Website menampilkan menu terakhir sebagai gantinya.</small></div></div>' +
          '<button class="btn btn-accent w-100 mt-2" data-isi="' + today + '"><i class="fa-solid fa-plus me-1"></i>Isi menu hari ini</button>') +
      '</div>';

    // --- Kartu 2: jadwal 5 hari kerja ke depan
    var jadwal = hariKerjaKeDepan(6).filter(function (t) { return t > today; }).slice(0, 5);
    var kosong = jadwal.filter(function (t) { return !perTanggal[t]; }).length;
    var kartuJadwal = '<div class="mcard">' +
      '<div class="mcard-head"><span><i class="fa-solid fa-calendar-week me-2"></i>5 Hari Kerja ke Depan</span>' +
      '<small class="' + (kosong ? 'text-warning-emphasis fw-bold' : 'text-success fw-bold') + '">' + (kosong ? kosong + ' belum diisi' : 'Lengkap') + '</small></div>' +
      '<ul class="jadwal">' + jadwal.map(function (t) {
        var x = perTanggal[t];
        var utama = x ? (getPath(strukturEntri(x.m), 'komponen.protein_hewani.nama') || (x.m.menu || [])[0] || '') : '';
        return '<li class="' + (x ? 'ok' : 'kosong') + '"><span class="jadwal-tgl">' + esc(formatTanggal(t, true)) + '</span>' +
          (x ? '<span class="jadwal-menu" title="' + esc((x.m.menu || []).join(', ')) + '"><i class="fa-solid fa-circle-check me-1"></i>' + esc(utama) + '</span>' +
            '<button class="btn btn-link btn-sm p-0" data-act="edit" data-i="' + x.i + '">Edit</button>'
            : '<span class="jadwal-menu text-muted">Belum ada menu</span><button class="btn btn-sm btn-outline-primary py-0" data-isi="' + t + '"><i class="fa-solid fa-plus"></i> Isi</button>') +
          '</li>';
      }).join('') + '</ul></div>';

    // --- Kartu 3: pemeriksaan (gizi belum lengkap, komponen kosong, lauk berulang, angka janggal)
    var temuan = periksaMenu(semua, today);
    var terakhir = semua.length ? semua[0].m.tanggal : '';
    var MAX_TEMUAN = 4;
    var kartuCek = '<div class="mcard">' +
      '<div class="mcard-head"><span><i class="fa-solid fa-stethoscope me-2"></i>Perlu Perhatian</span>' +
      '<small>' + (temuan.length ? '<b class="text-warning-emphasis">' + temuan.length + ' temuan</b>' : '<b class="text-success">Aman</b>') + '</small></div>' +
      (temuan.length
        ? '<ul class="cek-list">' + temuan.slice(0, MAX_TEMUAN).map(function (f) {
            return '<li class="cek-' + f.lvl + '"><i class="' + f.ikon + '"></i><span>' + f.teks + '</span>' +
              '<button class="btn btn-link btn-sm p-0" data-act="edit" data-i="' + f.i + '">Perbaiki</button></li>';
          }).join('') + '</ul>' +
          (temuan.length > MAX_TEMUAN ? '<div class="small text-muted mt-1">+' + (temuan.length - MAX_TEMUAN) + ' temuan lainnya</div>' : '')
        : '<div class="cek-ok"><i class="fa-solid fa-circle-check"></i><div><b>Semua menu lengkap.</b><br><small>Nilai gizi terisi, komponen lengkap, lauk tidak berulang dalam 7 hari.</small></div></div>') +
      '<div class="mcard-foot small"><span><i class="fa-solid fa-flag-checkered me-1"></i>Menu terisi sampai <b>' + (terakhir ? esc(formatTanggal(terakhir, true)) : '–') + '</b></span></div>' +
      '</div>';

    $c.html(panelHead('Menu & Nilai Gizi', 'Disusun Oleh Ahli Gizi.',
      '<button class="btn btn-primary-bgn btn-lg" id="btnAddMenu"><i class="fa-solid fa-plus me-1"></i>Tambah Menu</button>') +
      '<div class="row g-3 mb-4"><div class="col-md-6 col-xl-4">' + kartuHariIni + '</div><div class="col-md-6 col-xl-4">' + kartuJadwal + '</div><div class="col-xl-4">' + kartuCek + '</div></div>' +
      '<div class="d-flex flex-wrap gap-2 align-items-center mb-3"><h3 class="h5 fw-800 mb-0 me-auto">Daftar Menu</h3>' +
      '<div class="btn-group view-switch" role="group" aria-label="Model tampilan">' + MENU_VIEWS.map(function (v) {
        return '<button type="button" class="btn btn-sm btn-outline-primary" data-view="' + v.key + '" title="' + v.label + '" aria-label="Tampilan ' + v.label + '"><i class="' + v.ikon + '"></i><span class="d-none d-md-inline ms-1">' + v.label + '</span></button>';
      }).join('') + '</div>' +
      '<div class="input-group menu-search"><span class="input-group-text"><i class="fa-solid fa-magnifying-glass"></i></span>' +
      '<input type="search" class="form-control" id="menuCari" placeholder="Cari menu, bahan, atau tanggal…" value="' + esc(menuFilter) + '"></div></div>' +
      '<div id="menuRows"></div>');

    function kelompok(t) { return t > today ? 'Terjadwal' : t === today ? 'Hari Ini' : 'Riwayat'; }
    function cocok(x, q) {
      return !q || norm([x.m.tanggal, formatTanggal(x.m.tanggal), (x.m.menu || []).join(' '), x.m.komposisi].join(' ')).indexOf(q) >= 0;
    }
    function kelasTgl(t) { return t === today ? 'is-today' : t > today ? 'is-next' : ''; }
    function blokTanggal(t) {
      var d = parseISO(t);
      return '<div class="mrow-date"><span class="d-day">' + (d ? HARI[d.getDay()] : '') + '</span><span class="d-num">' + (d ? d.getDate() : '') + '</span>' +
        '<span class="d-mon">' + (d ? d.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' }) : '') + '</span></div>';
    }
    function catatan(e) {
      return e.catatan ? '<div class="small text-muted mt-1"><i class="fa-regular fa-note-sticky me-1"></i>' + esc(e.catatan) + '</div>' : '';
    }

    // 1. Daftar
    function viewDaftar(r) {
      var html = '', grupSebelum = '';
      r.forEach(function (x) {
        var t = x.m.tanggal, grup = kelompok(t);
        if (grup !== grupSebelum) { html += '<div class="mrow-group">' + grup + '</div>'; grupSebelum = grup; }
        html += '<div class="mrow ' + kelasTgl(t) + '">' + blokTanggal(t) +
          '<div class="mrow-menu">' + menuLines(x.m, true) + catatan(x.m) + '</div>' +
          '<div class="mrow-gizi">' + giziMini(x.m) + '</div>' +
          '<div class="mrow-act">' + actionBtns(x.i, { dup: true }) + '</div></div>';
      });
      return html;
    }

    // 2. Tabel (default)
    function viewTabel(r) {
      var kol = 3 + KG.length * 2, grupSebelum = '';
      var html = '<div class="table-wrap"><table class="table table-admin mtable"><thead><tr>' +
        '<th rowspan="2">Tanggal</th><th rowspan="2">Menu</th>' +
        KG.map(function (k) { return '<th colspan="2" class="text-center">' + esc(k.label) + ' <small>(' + esc(k.satuan) + ')</small></th>'; }).join('') +
        '<th rowspan="2"></th></tr><tr>' +
        KG.map(function () { return '<th class="text-end sub">Kecil</th><th class="text-end sub">Besar</th>'; }).join('') +
        '</tr></thead><tbody>';
      r.forEach(function (x) {
        var t = x.m.tanggal, grup = kelompok(t), d = parseISO(t);
        if (grup !== grupSebelum) { html += '<tr class="mt-group"><td colspan="' + kol + '">' + grup + '</td></tr>'; grupSebelum = grup; }
        html += '<tr class="' + kelasTgl(t) + '"><td class="mt-tgl"><b>' + (d ? HARI[d.getDay()] : '') + '</b><br>' +
          esc(d ? d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : t) + '</td>' +
          '<td class="mt-menu">' + menuLines(x.m, true) + catatan(x.m) + '</td>' +
          KG.map(function (k, j) {
            return '<td class="text-end mt-num' + (j % 2 ? '' : ' alt') + '">' + nilaiGizi(x.m, 'porsi_kecil', k.key) + '</td>' +
              '<td class="text-end mt-num' + (j % 2 ? '' : ' alt') + '">' + nilaiGizi(x.m, 'porsi_besar', k.key) + '</td>';
          }).join('') +
          '<td class="actions">' + actionBtns(x.i, { dup: true }) + '</td></tr>';
      });
      return html + '</tbody></table></div>';
    }

    // 3. Kartu (grid, 4 per baris di layar lebar)
    function viewKartu(r) {
      var html = '', grupSebelum = '', buka = false;
      r.forEach(function (x) {
        var t = x.m.tanggal, grup = kelompok(t), d = parseISO(t);
        if (grup !== grupSebelum) {
          if (buka) html += '</div>';
          html += '<div class="mrow-group">' + grup + '</div><div class="row g-3 mb-2">';
          grupSebelum = grup; buka = true;
        }
        html += '<div class="col-sm-6 col-lg-4 col-xl-3"><div class="mgrid ' + kelasTgl(t) + '">' +
          '<div class="mgrid-head"><div><div class="mgrid-day">' + (d ? HARI[d.getDay()] : '') + '</div>' +
          '<div class="mgrid-date">' + esc(d ? d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : t) + '</div></div>' +
          (t === today ? '<span class="badge text-bg-success">Hari ini</span>' : '') + '</div>' +
          '<div class="mgrid-body">' + menuLines(x.m, true) + catatan(x.m) + '</div>' +
          '<div class="mgrid-gizi">' + giziMini(x.m) + '</div>' +
          '<div class="mgrid-act">' + actionBtns(x.i, { dup: true }) + '</div></div></div>';
      });
      if (buka) html += '</div>';
      return html;
    }

    // 4. Kalender bulanan
    function viewKalender(q) {
      if (!calBulan) { calBulan = parseISO(today); calBulan.setDate(1); }
      var y = calBulan.getFullYear(), m = calBulan.getMonth();
      var awal = new Date(y, m, 1), geser = (awal.getDay() + 6) % 7; // Senin = kolom pertama
      var jmlHari = new Date(y, m + 1, 0).getDate();
      var terisi = 0;
      var sel = '';
      for (var i = 0; i < geser; i++) sel += '<div class="cal-cell cal-out"></div>';
      for (var tgl = 1; tgl <= jmlHari; tgl++) {
        var d = new Date(y, m, tgl), t = toISO(d), x = perTanggal[t], libur = d.getDay() === 0 || d.getDay() === 6;
        if (x) terisi++;
        var isi = '';
        if (x) {
          isi = '<div role="button" tabindex="0" class="cal-menu' + (cocok(x, q) ? '' : ' redup') + '" data-act="edit" data-i="' + x.i + '" title="Edit menu ' + esc(formatTanggal(t)) + '">' +
            menuLines(x.m, true) +
            '<span class="cal-kcal"><i class="fa-solid fa-fire-flame-curved"></i>' + nilaiGizi(x.m, 'porsi_kecil', 'kalori') + ' / ' + nilaiGizi(x.m, 'porsi_besar', 'kalori') + '</span></div>';
        } else if (!libur && t >= today) {
          isi = '<button type="button" class="cal-add" data-isi="' + t + '"><i class="fa-solid fa-plus"></i> Isi menu</button>';
        }
        sel += '<div class="cal-cell' + (libur ? ' cal-libur' : '') + (t === today ? ' cal-today' : '') + (x ? ' cal-ada' : '') + '">' +
          '<div class="cal-num">' + tgl + '</div>' + isi + '</div>';
      }
      var namaBulan = awal.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      return '<div class="cal-wrap"><div class="cal-bar">' +
        '<button class="btn btn-light btn-icon" data-cal="-1" aria-label="Bulan sebelumnya"><i class="fa-solid fa-chevron-left"></i></button>' +
        '<div class="cal-title">' + esc(namaBulan) + '<small>' + terisi + ' menu</small></div>' +
        '<button class="btn btn-light btn-icon" data-cal="1" aria-label="Bulan berikutnya"><i class="fa-solid fa-chevron-right"></i></button>' +
        '<button class="btn btn-sm btn-outline-primary ms-2" data-cal="0">Bulan ini</button></div>' +
        '<div class="cal-scroll"><div class="cal-grid">' +
        ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(function (h, i) { return '<div class="cal-hd' + (i > 4 ? ' cal-libur' : '') + '">' + h + '</div>'; }).join('') +
        sel + '</div></div>' +
        '<div class="small text-muted mt-2"><i class="fa-solid fa-fire-flame-curved me-1"></i>Angka = kalori porsi kecil / besar (kcal). Klik menu untuk mengedit.</div></div>';
    }

    function rows() {
      $c.find('[data-view]').each(function () {
        var on = $(this).data('view') === menuView;
        $(this).toggleClass('active', on).attr('aria-pressed', on);
      });
      var q = norm(menuFilter);
      if (menuView === 'kalender') { $('#menuRows').html(viewKalender(q)); return; }
      var r = semua.filter(function (x) { return cocok(x, q); });
      if (!r.length) { $('#menuRows').html('<div class="text-center text-muted p-5 card-bgn">Tidak ada menu yang cocok.</div>'); return; }
      $('#menuRows').html(menuView === 'daftar' ? viewDaftar(r) : menuView === 'kartu' ? viewKartu(r) : viewTabel(r));
    }
    rows();

    $c.find('#menuCari').on('input', function () { menuFilter = $(this).val(); rows(); });
    $c.on('click', '[data-view]', function () {
      menuView = $(this).data('view');
      try { localStorage.setItem(MENU_VIEW_KEY, menuView); } catch (e) { /* abaikan */ }
      rows();
    });
    $c.on('click', '[data-cal]', function () {
      var arah = +$(this).data('cal');
      if (!arah) { calBulan = parseISO(today); calBulan.setDate(1); }
      else calBulan = new Date(calBulan.getFullYear(), calBulan.getMonth() + arah, 1);
      rows();
    });
    $c.on('keydown', '.cal-menu', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $(this).trigger('click'); }
    });
    $c.find('#btnAddMenu').on('click', function () { menuForm(null); });
    $c.on('click', '[data-isi]', function () { menuForm(null, { tanggal: $(this).data('isi') }); });
    $c.on('click', '[data-act]', run(async function () {
      var i = +$(this).data('i'), act = $(this).data('act');
      var item = data.daftar_menu[i];
      if (act === 'edit') menuForm(i);
      if (act === 'dup') menuForm(null, $.extend(clone(item), { tanggal: tanggalSaranBerikutnya() }));
      if (act === 'del' && confirmBox('Hapus menu ' + formatTanggal(item.tanggal) + '?')) {
        var draft = clone(data); draft.daftar_menu.splice(i, 1);
        await saveFile('menu', draft, 'Hapus menu ' + item.tanggal);
        refresh();
      }
    }));
  }

  /* ---------- Form menu (dengan asisten) ---------- */

  function menuForm(index, preset) {
    var data = store.menu.data;
    var editing = index != null;
    var awal = editing ? data.daftar_menu[index] : (preset || { tanggal: tanggalSaranBerikutnya() });
    var struktur = strukturEntri(awal);
    var KM = komponenMenu(), KG = komponenGizi();
    var riwayat = indeksRiwayat(editing ? index : -1);
    var lainnya = (data.daftar_menu || []).map(function (e, i) { return { e: e, i: i }; })
      .filter(function (x) { return x.i !== index; })
      .sort(function (a, b) { return a.e.tanggal < b.e.tanggal ? 1 : -1; });
    var autoInfo = null; // { tanggal } jika gizi diisi otomatis

    var slotHtml = KM.map(function (k) {
      var v = struktur.komponen[k.key] || {};
      var opsi = urutRiwayat(riwayat[k.key] || {});
      return '<div class="mf-slot" data-slot="' + esc(k.key) + '">' +
        '<div class="mf-slot-icon"><i class="' + esc(k.ikon) + '"></i></div>' +
        '<div class="flex-grow-1 min-w-0"><div class="mf-slot-label">' + esc(k.label) + ' <small>' + esc(k.contoh || '') + '</small></div>' +
        '<div class="row g-2"><div class="col-sm-7"><input class="form-control mf-nama" list="dl_' + esc(k.key) + '" placeholder="Nama menu" value="' + esc(v.nama || '') + '"></div>' +
        '<div class="col-sm-5"><input class="form-control mf-bahan" placeholder="Bahan (komposisi)" value="' + esc(v.bahan || '') + '"></div></div>' +
        '<datalist id="dl_' + esc(k.key) + '">' + opsi.map(function (o) { return '<option value="' + esc(o.nama) + '">' + esc(o.jumlah + '× · terakhir ' + formatTanggal(o.terakhir, true)) + '</option>'; }).join('') + '</datalist>' +
        '</div></div>';
    }).join('');

    var giziHtml = '<div class="table-responsive"><table class="table table-sm gizi-input mb-0"><thead><tr><th>Komponen</th><th>Porsi Kecil</th><th>Porsi Besar</th></tr></thead><tbody>' +
      KG.map(function (k) {
        var kc = getPath(awal, 'gizi.porsi_kecil.' + k.key), bs = getPath(awal, 'gizi.porsi_besar.' + k.key);
        return '<tr><td>' + esc(k.label) + ' <small class="text-muted">(' + esc(k.satuan) + ')</small></td>' +
          '<td><input type="number" step="0.01" min="0" class="form-control form-control-sm" data-porsi="porsi_kecil" data-key="' + esc(k.key) + '" value="' + esc(kc == null ? '' : kc) + '"></td>' +
          '<td><input type="number" step="0.01" min="0" class="form-control form-control-sm" data-porsi="porsi_besar" data-key="' + esc(k.key) + '" value="' + esc(bs == null ? '' : bs) + '"></td></tr>';
      }).join('') +
      '<tr class="mf-calc"><td><small>Kalori dari makro <i class="fa-regular fa-circle-question" title="4×protein + 9×lemak + 4×karbohidrat"></i></small></td><td id="mfCalcK">–</td><td id="mfCalcB">–</td></tr>' +
      '</tbody></table></div>';

    var html =
      '<div class="row g-4">' +
      '<div class="col-lg-7">' +

      '<section class="mf-section"><div class="mf-title"><span class="mf-step">1</span>Tanggal</div>' +
      '<div class="row g-2 align-items-center"><div class="col-sm-5"><input type="date" id="mfTanggal" class="form-control form-control-lg" value="' + esc(awal.tanggal || '') + '"></div>' +
      '<div class="col-sm-7"><div id="mfHari" class="mf-hari"></div></div></div>' +
      '<div class="mf-quick mt-2">' + [0, 1, 2, 3].map(function (n) {
        var d = new Date(); d.setDate(d.getDate() + n); var iso = toISO(d);
        return '<button type="button" class="btn btn-sm btn-outline-secondary" data-tgl="' + iso + '">' + (n === 0 ? 'Hari ini' : n === 1 ? 'Besok' : formatTanggal(iso, true)) + '</button>';
      }).join(' ') + ' <button type="button" class="btn btn-sm btn-outline-primary" data-tgl="' + tanggalSaranBerikutnya() + '">Hari kerja kosong berikutnya</button></div>' +
      '</section>' +

      '<section class="mf-section"><div class="mf-title"><span class="mf-step">2</span>Isi cepat <span class="badge text-bg-light ms-1">opsional</span></div>' +
      '<div class="row g-2"><div class="col-md-6"><label class="form-label small mb-1">Salin dari menu sebelumnya</label>' +
      '<select class="form-select" id="mfTemplate"><option value="">— pilih menu —</option>' + lainnya.map(function (x) {
        return '<option value="' + x.i + '">' + esc(formatTanggal(x.e.tanggal, true) + ' · ' + (x.e.menu || []).slice(0, 3).join(', ')) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="col-md-6 d-flex align-items-end"><button type="button" class="btn btn-outline-primary w-100" data-bs-toggle="collapse" data-bs-target="#mfPasteBox"><i class="fa-regular fa-paste me-1"></i>Tempel tabel dari ahli gizi</button></div></div>' +
      '<div class="collapse mt-2" id="mfPasteBox"><textarea id="mfPaste" class="form-control font-monospace small" rows="6" placeholder="nilai gizi\tenergi\tprotein\tlemak\tkarbo\tserat\npk\t469.00\t18.90\t24.30\t56.10\t2.10\npb\t479.50\t23.00\t14.90\t63.60\t2.30\nmenu\tNasi Putih + Telur Balado + …\nkomposisi\tNasi Putih + Telur + …"></textarea>' +
      '<div class="d-flex gap-2 align-items-center mt-2"><button type="button" class="btn btn-primary-bgn btn-sm" id="mfPasteBtn"><i class="fa-solid fa-wand-magic-sparkles me-1"></i>Proses & isi otomatis</button><small id="mfPasteMsg" class="text-muted"></small></div></div>' +
      '</section>' +

      '<section class="mf-section"><div class="mf-title"><span class="mf-step">3</span>Komponen menu</div>' +
      '<p class="form-text mt-0">Ketik nama menu; saran muncul dari riwayat. Bahan terisi otomatis jika menu pernah dipakai.</p>' +
      slotHtml +
      '<div class="mf-slot"><div class="mf-slot-icon"><i class="fa-solid fa-plus"></i></div><div class="flex-grow-1 min-w-0"><div class="mf-slot-label">Pelengkap <small>saos, kerupuk, sambal, dll. (opsional)</small></div>' +
      '<div class="list-field" id="mfPelengkap">' + (struktur.pelengkap.length ? struktur.pelengkap : ['']).map(listRow).join('') + '</div>' +
      '<button type="button" class="btn btn-sm btn-outline-primary list-add"><i class="fa-solid fa-plus me-1"></i>Tambah pelengkap</button></div></div>' +
      '</section>' +

      '<section class="mf-section"><div class="mf-title"><span class="mf-step">4</span>Nilai gizi</div><div id="mfAutoInfo"></div>' + giziHtml + '</section>' +

      '<section class="mf-section"><div class="mf-title"><span class="mf-step">5</span>Catatan <span class="badge text-bg-light ms-1">opsional</span></div>' +
      '<input type="text" id="mfCatatan" class="form-control" value="' + esc(awal.catatan || '') + '" placeholder="mis. Menu pengganti karena stok ikan habis"></section>' +
      '</div>' +

      '<div class="col-lg-5"><div class="mf-side">' +
      '<div class="mf-card"><div class="mf-card-title"><i class="fa-solid fa-wand-magic-sparkles me-2"></i>Asisten Riwayat</div><div id="mfAssist"></div></div>' +
      '<div class="mf-card"><div class="mf-card-title"><i class="fa-solid fa-clipboard-check me-2"></i>Pemeriksaan</div><ul id="mfChecks" class="mf-checks"></ul></div>' +
      '<div class="mf-card"><div class="mf-card-title"><i class="fa-regular fa-eye me-2"></i>Pratinjau di website</div><div id="mfPreview"></div></div>' +
      '</div></div></div>';

    /* ---- helper baca/tulis form ---- */

    function $b() { return $('#formModal .modal-body'); }

    function baca() {
      var $r = $b(), kom = {};
      KM.forEach(function (k) {
        var $s = $r.find('.mf-slot[data-slot="' + k.key + '"]');
        var nama = $s.find('.mf-nama').val().trim(), bahan = $s.find('.mf-bahan').val().trim();
        if (nama) kom[k.key] = { nama: nama, bahan: bahan };
      });
      var gizi = { porsi_kecil: {}, porsi_besar: {} }, kosong = 0;
      $r.find('input[data-porsi]').each(function () {
        var v = $(this).val();
        if (v === '') kosong++;
        gizi[$(this).data('porsi')][$(this).data('key')] = v === '' ? null : Number(v);
      });
      return {
        tanggal: $r.find('#mfTanggal').val(),
        komponen: kom,
        pelengkap: $r.find('#mfPelengkap input').map(function () { return $(this).val().trim(); }).get().filter(Boolean),
        gizi: gizi, giziKosong: kosong,
        catatan: $r.find('#mfCatatan').val().trim()
      };
    }

    function isiSlot(kom, pelengkap, timpa) {
      var $r = $b();
      KM.forEach(function (k) {
        var $s = $r.find('.mf-slot[data-slot="' + k.key + '"]'), v = kom[k.key];
        if (!v && !timpa) return;
        $s.find('.mf-nama').val(v ? v.nama : '');
        $s.find('.mf-bahan').val(v ? (v.bahan || '') : '');
      });
      if (pelengkap) $r.find('#mfPelengkap').html((pelengkap.length ? pelengkap : ['']).map(listRow).join(''));
    }

    function isiGizi(g) {
      $b().find('input[data-porsi]').each(function () {
        var v = getPath(g, $(this).data('porsi') + '.' + $(this).data('key'));
        $(this).val(v == null ? '' : v);
      });
    }

    function kaloriMakro(p) {
      if (p.protein == null || p.lemak == null || p.karbohidrat == null) return null;
      return 4 * p.protein + 9 * p.lemak + 4 * p.karbohidrat;
    }

    function skorKemiripan(a, b) {
      var sama = 0, total = 0;
      KM.forEach(function (k) {
        var x = a[k.key] && norm(a[k.key].nama), y = b[k.key] && norm(b[k.key].nama);
        if (x || y) total++;
        if (x && y && x === y) sama++;
      });
      return { sama: sama, total: total };
    }

    /* ---- analisis: asisten, pemeriksaan, pratinjau ---- */

    function analisis() {
      var v = baca();
      var terisi = Object.keys(v.komponen).length;

      // Bandingkan dengan riwayat
      var banding = lainnya.map(function (x) {
        var s = skorKemiripan(v.komponen, strukturEntri(x.e).komponen);
        return { x: x, sama: s.sama, total: s.total };
      }).filter(function (b) { return b.sama > 0; })
        .sort(function (a, b) { return b.sama - a.sama || (a.x.e.tanggal < b.x.e.tanggal ? 1 : -1); });

      var persis = banding.filter(function (b) { return terisi >= 3 && b.sama === terisi && b.sama === Object.keys(strukturEntri(b.x.e).komponen).length; })[0];

      // Isi gizi otomatis bila menu persis sama & gizi masih kosong
      if (persis && v.giziKosong === KG.length * 2 && persis.x.e.gizi) {
        isiGizi(persis.x.e.gizi);
        autoInfo = { tanggal: persis.x.e.tanggal };
        v = baca();
      }
      $('#mfAutoInfo').html(autoInfo
        ? '<div class="alert alert-success py-2 small"><i class="fa-solid fa-wand-magic-sparkles me-1"></i>Nilai gizi diisi otomatis dari menu yang sama pada <strong>' + esc(formatTanggal(autoInfo.tanggal)) + '</strong>. Periksa kembali sebelum menyimpan.</div>'
        : '');

      // Asisten
      var a = '';
      if (!terisi) {
        a = '<p class="small text-muted mb-0">Isi komponen menu, maka asisten akan mencari menu yang sama atau mirip di riwayat dan menawarkan nilai gizinya.</p>';
      } else if (!banding.length) {
        a = '<p class="small mb-0"><i class="fa-solid fa-star text-warning me-1"></i>Kombinasi menu baru — belum ada di riwayat. Isi nilai gizi dari ahli gizi.</p>';
      } else {
        a = banding.slice(0, 4).map(function (b) {
          var e = b.x.e, persisIni = persis && b.x.i === persis.x.i;
          return '<div class="mf-match ' + (persisIni ? 'exact' : '') + '">' +
            '<div class="d-flex justify-content-between gap-2"><strong>' + esc(formatTanggal(e.tanggal, true)) + '</strong>' +
            '<span class="badge ' + (persisIni ? 'text-bg-success' : 'text-bg-secondary') + '">' + (persisIni ? 'Sama persis' : b.sama + '/' + Math.max(b.total, 1) + ' sama') + '</span></div>' +
            '<div class="small text-muted">' + esc((e.menu || []).join(', ')) + '</div>' +
            '<div class="small">Kalori K/B: ' + formatAngka(getPath(e, 'gizi.porsi_kecil.kalori'), true) + ' / ' + formatAngka(getPath(e, 'gizi.porsi_besar.kalori'), true) + '</div>' +
            '<div class="d-flex gap-1 mt-1"><button type="button" class="btn btn-sm btn-outline-primary" data-pakai-gizi="' + b.x.i + '">Pakai gizi</button>' +
            '<button type="button" class="btn btn-sm btn-outline-secondary" data-pakai-semua="' + b.x.i + '">Pakai semua</button></div></div>';
        }).join('') + (persis ? '' : '<p class="small text-muted mt-2 mb-0">Menu mirip hanya untuk acuan — nilai gizi bisa berbeda.</p>');
      }
      $('#mfAssist').html(a);

      // Pemeriksaan
      var cek = [];
      var add = function (lvl, txt) { cek.push({ lvl: lvl, txt: txt }); };
      if (!v.tanggal) add('err', 'Tanggal belum diisi.');
      else {
        var bentrok = lainnya.filter(function (x) { return x.e.tanggal === v.tanggal; })[0];
        if (bentrok) add('err', 'Sudah ada menu pada ' + formatTanggal(v.tanggal) + '. Edit menu tersebut saja.');
        var d = parseISO(v.tanggal);
        if (d && (d.getDay() === 0 || d.getDay() === 6)) add('warn', 'Tanggal jatuh pada hari ' + HARI[d.getDay()] + '.');
        if (v.tanggal < todayISO()) add('info', 'Tanggal sudah lewat — tersimpan sebagai riwayat.');
      }
      if (!terisi) add('err', 'Belum ada komponen menu.');
      KM.forEach(function (k) {
        if (!v.komponen[k.key]) add('warn', k.label + ' belum diisi (biasanya ' + (k.contoh || '-') + ').');
        else if (!v.komponen[k.key].bahan) add('info', 'Bahan untuk ' + k.label + ' kosong — akan memakai nama menu.');
      });
      if (v.tanggal && v.komponen.protein_hewani) {
        lainnya.forEach(function (x) {
          var s = strukturEntri(x.e).komponen.protein_hewani, jarak = selisihHari(v.tanggal, x.e.tanggal);
          if (s && norm(s.nama) === norm(v.komponen.protein_hewani.nama) && Math.abs(jarak) <= 7 && jarak !== 0) {
            add('warn', 'Protein hewani "' + v.komponen.protein_hewani.nama + '" juga disajikan ' + formatTanggal(x.e.tanggal, true) + ' (' + Math.abs(jarak) + ' hari ' + (jarak > 0 ? 'sebelumnya' : 'sesudahnya') + ').');
          }
        });
      }
      if (persis && v.tanggal) {
        var j = Math.abs(selisihHari(v.tanggal, persis.x.e.tanggal));
        if (j <= 14) add('warn', 'Menu yang sama persis sudah disajikan ' + j + ' hari dari tanggal ini — pertimbangkan variasi.');
      }
      if (v.giziKosong) add('err', v.giziKosong + ' nilai gizi belum diisi.');
      ['porsi_kecil', 'porsi_besar'].forEach(function (p) {
        var g = v.gizi[p], calc = kaloriMakro(g), label = p === 'porsi_kecil' ? 'Porsi kecil' : 'Porsi besar';
        $(p === 'porsi_kecil' ? '#mfCalcK' : '#mfCalcB').text(calc == null ? '–' : formatAngka(calc, true));
        if (calc != null && g.kalori) {
          var sel = Math.abs(calc - g.kalori) / g.kalori * 100;
          if (sel > 15) add('warn', label + ': kalori ' + formatAngka(g.kalori, true) + ' berbeda ' + Math.round(sel) + '% dari hitungan makro (' + formatAngka(calc, true) + '). Cek ulang angka.');
        }
      });
      KG.forEach(function (k) {
        var kc = v.gizi.porsi_kecil[k.key], bs = v.gizi.porsi_besar[k.key];
        if (kc != null && bs != null && bs < kc && k.key === 'kalori') add('warn', 'Kalori porsi besar lebih kecil dari porsi kecil.');
      });
      var adaErr = cek.some(function (c) { return c.lvl === 'err'; });
      if (!cek.length) add('ok', 'Semua pemeriksaan lolos. Siap disimpan.');
      else if (!adaErr) cek.unshift({ lvl: 'ok', txt: 'Bisa disimpan — perhatikan catatan di bawah.' });
      var ikon = { ok: 'fa-circle-check text-success', info: 'fa-circle-info text-primary', warn: 'fa-triangle-exclamation text-warning', err: 'fa-circle-xmark text-danger' };
      $('#mfChecks').html(cek.map(function (c) { return '<li><i class="fa-solid ' + ikon[c.lvl] + '"></i><span>' + esc(c.txt) + '</span></li>'; }).join(''));

      // Pratinjau
      var items = KM.filter(function (k) { return v.komponen[k.key]; }).map(function (k) {
        return '<li><i class="' + esc(k.ikon) + '"></i><span>' + esc(v.komponen[k.key].nama) + '</span><small>' + esc(k.label) + '</small></li>';
      }).concat(v.pelengkap.map(function (p) { return '<li><i class="fa-solid fa-plus"></i><span>' + esc(p) + '</span><small>Pelengkap</small></li>'; }));
      $('#mfPreview').html(
        '<div class="mf-prev-date">' + (v.tanggal ? esc(formatTanggal(v.tanggal)) : '<span class="text-muted">Tanggal belum dipilih</span>') + '</div>' +
        (items.length ? '<ul class="mf-prev-list">' + items.join('') + '</ul>' : '<p class="small text-muted">Belum ada menu.</p>') +
        '<div class="mf-prev-gizi">' + KG.map(function (k) {
          return '<div><span>' + esc(k.label) + '</span><b>' + (v.gizi.porsi_kecil[k.key] == null ? '–' : formatAngka(v.gizi.porsi_kecil[k.key], true)) + '</b><b>' +
            (v.gizi.porsi_besar[k.key] == null ? '–' : formatAngka(v.gizi.porsi_besar[k.key], true)) + '</b></div>';
        }).join('') + '</div>');

      // Label hari
      var d2 = parseISO(v.tanggal);
      $('#mfHari').html(d2 ? '<i class="fa-regular fa-calendar me-1"></i>' + esc(formatTanggal(v.tanggal)) : '');
    }

    openModal({
      title: editing ? 'Edit Menu — ' + formatTanggal(awal.tanggal) : 'Tambah Menu',
      xl: true,
      html: html,
      onMount: function ($body) {
        var jalankan = debounce(analisis, 200);
        $body.on('input change', 'input, select, textarea', function (e) {
          if ($(e.target).is('[data-porsi]')) autoInfo = null;
          if (!$(e.target).is('#mfTemplate, #mfPaste')) jalankan();
        });
        $body.on('input', '#mfPelengkap', jalankan);

        // Pilih nama menu dari riwayat -> isi bahan otomatis
        $body.on('change', '.mf-nama', function () {
          var slot = $(this).closest('.mf-slot').data('slot');
          var r = riwayat[slot] && riwayat[slot][norm($(this).val())];
          var $bahan = $(this).closest('.mf-slot').find('.mf-bahan');
          if (r && r.bahan && !$bahan.val()) $bahan.val(r.bahan);
          if (!r) { // nama baru: coba pindahkan ke slot yang benar bila jelas salah tempat
            var tebak = klasifikasi($(this).val());
            if (tebak && tebak !== slot) $(this).closest('.mf-slot').find('.mf-nama').attr('title', 'Sepertinya ini ' + tebak.replace('_', ' '));
          }
          jalankan();
        });

        $body.on('click', '[data-tgl]', function () { $('#mfTanggal').val($(this).data('tgl')).trigger('change'); });

        $body.on('change', '#mfTemplate', function () {
          var i = $(this).val();
          if (i === '') return;
          var e = data.daftar_menu[+i], s = strukturEntri(e);
          isiSlot(s.komponen, s.pelengkap, true);
          isiGizi(e.gizi || {});
          $('#mfCatatan').val('');
          autoInfo = { tanggal: e.tanggal };
          $(this).val('');
          analisis();
        });

        $body.on('click', '[data-pakai-gizi]', function () {
          var e = data.daftar_menu[+$(this).data('pakai-gizi')];
          if (baca().giziKosong < KG.length * 2 && !confirmBox('Timpa nilai gizi yang sudah diisi dengan data ' + formatTanggal(e.tanggal) + '?')) return;
          isiGizi(e.gizi || {}); autoInfo = { tanggal: e.tanggal }; analisis();
        });
        $body.on('click', '[data-pakai-semua]', function () {
          var e = data.daftar_menu[+$(this).data('pakai-semua')], s = strukturEntri(e);
          isiSlot(s.komponen, s.pelengkap, true); isiGizi(e.gizi || {}); autoInfo = { tanggal: e.tanggal }; analisis();
        });

        $body.on('click', '#mfPasteBtn', function () {
          var h = parseAhliGizi($('#mfPaste').val());
          var info = [];
          if (h.menu.length) {
            var s = petakanKeSlot(h.menu, h.bahan);
            isiSlot(s.komponen, s.pelengkap, true);
            info.push(Object.keys(s.komponen).length + ' komponen' + (s.pelengkap.length ? ' + ' + s.pelengkap.length + ' pelengkap' : ''));
          }
          if (h.terisi) {
            var g = {
              porsi_kecil: $.extend(baca().gizi.porsi_kecil, h.gizi.porsi_kecil),
              porsi_besar: $.extend(baca().gizi.porsi_besar, h.gizi.porsi_besar)
            };
            isiGizi(g); autoInfo = null;
            info.push(h.terisi + ' nilai gizi');
          }
          $('#mfPasteMsg').html(info.length
            ? '<i class="fa-solid fa-check text-success me-1"></i>Terisi: ' + esc(info.join(', ')) + '. Periksa tiap slot.'
            : '<i class="fa-solid fa-xmark text-danger me-1"></i>Format tidak dikenali. Pastikan ada baris pk/pb/menu/komposisi.');
          if (info.length) { bootstrap.Collapse.getOrCreateInstance('#mfPasteBox').hide(); analisis(); }
        });

        analisis();
      },
      onSubmit: async function () {
        var v = baca();
        if (!v.tanggal) throw new Error('Tanggal wajib diisi.');
        if (lainnya.some(function (x) { return x.e.tanggal === v.tanggal; })) throw new Error('Menu untuk ' + formatTanggal(v.tanggal) + ' sudah ada. Edit menu tersebut saja.');
        if (!Object.keys(v.komponen).length) throw new Error('Isi minimal satu komponen menu.');
        if (v.giziKosong) throw new Error('Semua nilai gizi wajib diisi (' + v.giziKosong + ' masih kosong).');

        var urut = KM.filter(function (k) { return v.komponen[k.key]; });
        var komponen = {};
        urut.forEach(function (k) { komponen[k.key] = { nama: v.komponen[k.key].nama, bahan: v.komponen[k.key].bahan || v.komponen[k.key].nama }; });
        var entry = {
          tanggal: v.tanggal,
          menu: urut.map(function (k) { return komponen[k.key].nama; }).concat(v.pelengkap),
          komponen: komponen,
          pelengkap: v.pelengkap,
          komposisi: urut.map(function (k) { return komponen[k.key].bahan; }).join(' + '),
          gizi: v.gizi,
          catatan: v.catatan
        };
        var draft = clone(data);
        draft.daftar_menu = draft.daftar_menu || [];
        if (editing) draft.daftar_menu[index] = entry; else draft.daftar_menu.push(entry);
        draft.daftar_menu.sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; });
        await saveFile('menu', draft, (editing ? 'Edit' : 'Tambah') + ' menu ' + v.tanggal);
        modal.hide(); refresh();
      }
    });
  }

  /* =====================================================
     TAB: Staff
     ===================================================== */

  var STAFF_FIELDS = [
    { name: 'nama', label: 'Nama lengkap & gelar', type: 'text', required: true, placeholder: 'mis. Saripuddin, S.H.', col: 'col-md-7' },
    { name: 'jabatan', label: 'Jabatan', type: 'text', required: true, col: 'col-md-5', list: ['Kepala SPPG', 'Pengawas Keuangan', 'Pengawas Gizi', 'Asisten Lapangan', 'Admin Gudang'] },
    { name: 'moto', label: 'Moto hidup', type: 'textarea', rows: 2, placeholder: 'mis. Bekerja ikhlas, melayani dengan hati.', help: 'Tampil sebagai kutipan di kartu staff. Singkat saja (± 1 kalimat).' },
    { name: 'deskripsi', label: 'Deskripsi tugas', type: 'textarea', rows: 2 },
    { name: 'foto', label: 'Foto', type: 'photo' }
  ];

  function renderStaff($c) {
    var data = store.staff.data;
    $c.html(panelHead('Staff', 'Pegawai Kantor SPPG Kemantan Agung',
      '<button class="btn btn-primary-bgn" id="btnAdd"><i class="fa-solid fa-plus me-1"></i>Tambah Staff</button>') +
      '<div class="table-wrap"><table class="table table-admin table-hover"><thead><tr><th></th><th>Nama</th><th>Jabatan</th><th>Moto</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      data.map(function (s, i) {
        return '<tr><td style="width:56px">' + thumbHtml(s.nama, s.foto) + '</td><td class="fw-semibold">' + esc(s.nama) + '</td><td>' + esc(s.jabatan) + '</td>' +
          '<td class="small fst-italic text-muted">' + (s.moto ? '“' + esc(s.moto) + '”' : '<span class="not-italic">—</span>') + '</td>' +
          '<td class="actions">' + actionBtns(i, { move: true }) + '</td></tr>';
      }).join('') + '</tbody></table></div>');

    $c.find('#btnAdd').on('click', function () { staffForm(null); });
    $c.find('[data-act]').on('click', run(async function () {
      var i = +$(this).data('i'), act = $(this).data('act'), draft = clone(data);
      if (act === 'edit') return staffForm(i);
      if (act === 'up' || act === 'down') {
        if (!moveItem(draft, i, act === 'up' ? -1 : 1)) return;
        await saveFile('staff', draft, 'Ubah urutan staff');
      }
      if (act === 'del') {
        if (!confirmBox('Hapus staff ' + data[i].nama + '?')) return;
        draft.splice(i, 1);
        await saveFile('staff', draft, 'Hapus staff ' + data[i].nama);
      }
      refresh();
    }));
  }

  function staffForm(index) {
    var data = store.staff.data, editing = index != null;
    openForm({
      title: editing ? 'Edit Staff' : 'Tambah Staff',
      fields: STAFF_FIELDS,
      values: editing ? data[index] : {},
      onSubmit: async function (v) {
        v.foto = await resolvePhoto(v.foto, 'staff', v.nama);
        var entry = { nama: v.nama, jabatan: v.jabatan, foto: v.foto, moto: v.moto || '', deskripsi: v.deskripsi || '' };
        var draft = clone(store.staff.data);
        if (editing) draft[index] = entry; else draft.push(entry);
        await saveFile('staff', draft, (editing ? 'Edit' : 'Tambah') + ' staff ' + v.nama);
        modal.hide(); refresh();
      }
    });
  }

  /* =====================================================
     TAB: Relawan
     ===================================================== */

  var TIM_FIELDS = [
    { name: 'tim', label: 'Nama tim', type: 'text', required: true },
    { name: 'ikon', label: 'Ikon (Font Awesome)', type: 'text', placeholder: 'fa-solid fa-users', help: 'Cari nama ikon di fontawesome.com/search?ic=free' },
    { name: 'deskripsi', label: 'Deskripsi tim', type: 'textarea', rows: 2 }
  ];
  var ANGGOTA_FIELDS = [
    { name: 'nama', label: 'Nama', type: 'text', required: true },
    { name: 'peran', label: 'Peran', type: 'select', options: [{ value: '', label: 'Anggota' }, { value: 'Koordinator', label: 'Koordinator' }] }
  ];

  function renderRelawan($c) {
    var data = store.relawan.data;
    var total = data.reduce(function (a, t) { return a + (t.anggota || []).length; }, 0);
    $c.html(panelHead('Relawan', 'Total <strong>' + total + '</strong> relawan dalam <strong>' + data.length + '</strong> tim.',
      '<div class="d-flex gap-2"><button class="btn btn-outline-primary" id="btnImpor"><i class="fa-solid fa-file-excel me-1"></i>Impor / Ekspor Excel</button>' +
      '<button class="btn btn-primary-bgn" id="btnAddTim"><i class="fa-solid fa-plus me-1"></i>Tambah Tim</button></div>') +
      data.map(function (t, ti) {
        var ang = t.anggota || [];
        return '<div class="card team-card mb-3"><div class="card-header">' +
          '<i class="' + esc(t.ikon || 'fa-solid fa-users') + ' text-primary"></i>' +
          '<strong class="me-auto">' + esc(t.tim) + ' <span class="text-muted fw-normal small">(' + ang.length + ' orang)</span></strong>' +
          '<span class="actions" data-tim="' + ti + '">' + actionBtns(ti, { move: true }) +
          ' <button class="btn btn-primary-bgn btn-sm" data-act="addm" data-i="' + ti + '"><i class="fa-solid fa-user-plus me-1"></i>Anggota</button></span></div>' +
          '<ul class="list-group list-group-flush">' + (ang.length ? ang.map(function (m, mi) {
            return '<li class="list-group-item d-flex align-items-center gap-2">' + thumbHtml(m.nama, '') +
              '<span class="me-auto">' + esc(m.nama) + (m.peran ? ' <span class="badge text-bg-warning">' + esc(m.peran) + '</span>' : '') + '</span>' +
              '<span class="actions" data-tim="' + ti + '" data-anggota="1">' + actionBtns(mi, { move: true }) + '</span></li>';
          }).join('') : '<li class="list-group-item text-muted small">Belum ada anggota.</li>') + '</ul></div>';
      }).join(''));

    $c.find('#btnAddTim').on('click', function () { timForm(null); });
    $c.find('#btnImpor').on('click', function () { bukaImpor('relawan'); });
    $c.find('[data-act]').on('click', run(async function () {
      var $wrap = $(this).closest('[data-tim]');
      var ti = +$wrap.data('tim'), isAnggota = !!$wrap.data('anggota');
      var i = +$(this).data('i'), act = $(this).data('act'), draft = clone(data);

      if (act === 'addm') return anggotaForm(ti, null);
      if (act === 'edit') return isAnggota ? anggotaForm(ti, i) : timForm(ti);

      var arr = isAnggota ? draft[ti].anggota : draft;
      if (act === 'up' || act === 'down') {
        if (!moveItem(arr, i, act === 'up' ? -1 : 1)) return;
        await saveFile('relawan', draft, 'Ubah urutan ' + (isAnggota ? 'anggota ' + draft[ti].tim : 'tim relawan'));
      }
      if (act === 'del') {
        var nama = isAnggota ? arr[i].nama : arr[i].tim;
        var pesan = isAnggota ? 'Hapus relawan ' + nama + '?' : 'Hapus tim ' + nama + ' beserta seluruh anggotanya?';
        if (!confirmBox(pesan)) return;
        arr.splice(i, 1);
        await saveFile('relawan', draft, 'Hapus ' + (isAnggota ? 'relawan ' : 'tim ') + nama);
      }
      refresh();
    }));
  }

  function timForm(ti) {
    var editing = ti != null;
    openForm({
      title: editing ? 'Edit Tim' : 'Tambah Tim',
      fields: TIM_FIELDS,
      values: editing ? store.relawan.data[ti] : { ikon: 'fa-solid fa-users' },
      onSubmit: async function (v) {
        var draft = clone(store.relawan.data);
        if (editing) $.extend(draft[ti], { tim: v.tim, ikon: v.ikon || 'fa-solid fa-users', deskripsi: v.deskripsi || '' });
        else draft.push({ tim: v.tim, ikon: v.ikon || 'fa-solid fa-users', deskripsi: v.deskripsi || '', anggota: [] });
        await saveFile('relawan', draft, (editing ? 'Edit' : 'Tambah') + ' tim ' + v.tim);
        modal.hide(); refresh();
      }
    });
  }

  function anggotaForm(ti, mi) {
    var tim = store.relawan.data[ti], editing = mi != null;
    openForm({
      title: (editing ? 'Edit Anggota — ' : 'Tambah Anggota — ') + tim.tim,
      fields: ANGGOTA_FIELDS,
      values: editing ? tim.anggota[mi] : {},
      onSubmit: async function (v) {
        var entry = { nama: v.nama, peran: v.peran || '' };
        var draft = clone(store.relawan.data);
        var ang = draft[ti].anggota = draft[ti].anggota || [];
        if (editing) ang[mi] = entry;
        else if (entry.peran === 'Koordinator') ang.unshift(entry); // koordinator di atas
        else ang.push(entry);
        await saveFile('relawan', draft, (editing ? 'Edit' : 'Tambah') + ' relawan ' + v.nama + ' (' + tim.tim + ')');
        modal.hide(); refresh();
      }
    });
  }

  /* =====================================================
     TAB: Penerima manfaat (sekolah & 3B) + PIC terenkripsi
     ===================================================== */

  var PENERIMA_FIELDS = [
    { name: 'nama', label: 'Nama sekolah / posyandu', type: 'text', required: true },
    { name: 'jenis', label: 'Jenis', type: 'select', options: JENIS_PENERIMA, required: true, col: 'col-md-4' },
    { name: 'porsi_kecil', label: 'Porsi kecil', type: 'number', col: 'col-6 col-md-4' },
    { name: 'porsi_besar', label: 'Porsi besar', type: 'number', col: 'col-6 col-md-4' },
    { type: 'heading', name: '_pic', label: 'PIC (penanggung jawab)', ikon: 'fa-solid fa-user-tag', help: '1 orang per lembaga. Data PIC dienkripsi dan tidak tampil di website publik.' },
    { name: 'pic.nama', label: 'Nama PIC', type: 'text', col: 'col-md-6' },
    { name: 'pic.jabatan', label: 'Jabatan (opsional)', type: 'text', col: 'col-md-6', list: JABATAN_PIC, placeholder: 'mis. Guru, Kader Posyandu' },
    { name: 'pic.hp', label: 'No. HP / WhatsApp', type: 'tel', col: 'col-md-6', placeholder: '08xxxxxxxxxx' }
  ];

  var penState = { q: '', jenis: '', sort: 'no', dir: 1 };

  function renderPenerima($c) {
    var data = store.penerima.data, pic = store.pic.plain || {};
    var tk = 0, tb = 0, adaPic = 0;
    data.forEach(function (p) {
      tk += +p.porsi_kecil || 0; tb += +p.porsi_besar || 0;
      if (p.id && pic[p.id] && pic[p.id].nama) adaPic++;
    });

    var tiles = [
      { num: formatAngka(data.length), lbl: 'Lembaga' },
      { num: formatAngka(tk + tb), lbl: 'Total penerima (K ' + formatAngka(tk) + ' · B ' + formatAngka(tb) + ')' },
      { num: adaPic + '/' + data.length, lbl: 'PIC terisi', warn: adaPic < data.length }
    ];

    var kolom = [
      { key: 'no', label: '#' }, { key: 'nama', label: 'Nama' }, { key: 'jenis', label: 'Jenis' },
      { key: 'porsi_kecil', label: 'Kecil', end: true }, { key: 'porsi_besar', label: 'Besar', end: true },
      { key: 'total', label: 'Total', end: true }, { key: 'pic', label: 'PIC' }
    ];

    $c.html(panelHead('Sekolah & 3B', 'SPPG Kemantan Agung',
      '<div class="d-flex gap-2"><button class="btn btn-outline-primary" id="btnImpor"><i class="fa-solid fa-file-excel me-1"></i>Impor / Ekspor Excel</button>' +
      '<button class="btn btn-primary-bgn" id="btnAdd"><i class="fa-solid fa-plus me-1"></i>Tambah</button></div>') +
      '<div class="row g-2 mb-3">' + tiles.map(function (t) {
        return '<div class="col-md-4"><div class="summary-tile ' + (t.warn ? 'tile-warn' : '') + '"><div class="num">' + t.num + '</div><div class="lbl">' + esc(t.lbl) + '</div></div></div>';
      }).join('') + '</div>' +
      '<div class="toolbar row g-2 mb-2">' +
      '<div class="col-md-6"><div class="input-group"><span class="input-group-text"><i class="fa-solid fa-magnifying-glass"></i></span>' +
      '<input type="search" id="penCari" class="form-control" placeholder="Cari nama lembaga, PIC, atau no. HP…" value="' + esc(penState.q) + '"></div></div>' +
      '<div class="col-md-3"><select id="penJenis" class="form-select"><option value="">Semua jenis</option>' + JENIS_PENERIMA.map(function (j) {
        return '<option' + (penState.jenis === j ? ' selected' : '') + '>' + esc(j) + '</option>';
      }).join('') + '<option value="__nopic"' + (penState.jenis === '__nopic' ? ' selected' : '') + '>⚠ Belum ada PIC</option></select></div>' +
      '<div class="col-md-3 d-flex align-items-center"><small class="text-muted" id="penInfo"></small></div></div>' +
      '<div class="table-wrap"><table class="table table-admin table-hover"><thead><tr>' + kolom.map(function (k) {
        return '<th class="sortable ' + (k.end ? 'text-end' : '') + '" data-sort="' + k.key + '">' + esc(k.label) + ' <i class="fa-solid fa-sort"></i></th>';
      }).join('') + '<th class="text-end">Aksi</th></tr></thead><tbody id="penRows"></tbody><tfoot id="penFoot"></tfoot></table></div>');

    function nilai(p, i, key) {
      if (key === 'no') return i;
      if (key === 'total') return (+p.porsi_kecil || 0) + (+p.porsi_besar || 0);
      if (key === 'pic') return norm(getPath(pic, (p.id || '') + '.nama') || '~');
      if (key === 'porsi_kecil' || key === 'porsi_besar') return +p[key] || 0;
      return norm(p[key]);
    }

    function rows() {
      var q = norm(penState.q);
      var r = data.map(function (p, i) { return { p: p, i: i, c: pic[p.id] || {} }; }).filter(function (x) {
        if (penState.jenis === '__nopic' && x.c.nama) return false;
        if (penState.jenis && penState.jenis !== '__nopic' && x.p.jenis !== penState.jenis) return false;
        return !q || norm([x.p.nama, x.p.jenis, x.c.nama, x.c.jabatan, x.c.hp].join(' ')).indexOf(q) >= 0;
      });
      r.sort(function (a, b) {
        var va = nilai(a.p, a.i, penState.sort), vb = nilai(b.p, b.i, penState.sort);
        return (va < vb ? -1 : va > vb ? 1 : 0) * penState.dir;
      });

      $c.find('th.sortable i').attr('class', 'fa-solid fa-sort');
      $c.find('th.sortable[data-sort="' + penState.sort + '"] i').attr('class', 'fa-solid ' + (penState.dir > 0 ? 'fa-sort-up' : 'fa-sort-down'));

      var sk = 0, sb = 0;
      $('#penRows').html(r.length ? r.map(function (x) {
        var k = +x.p.porsi_kecil || 0, b = +x.p.porsi_besar || 0; sk += k; sb += b;
        var wa = waNumber(x.c.hp);
        var picHtml = x.c.nama
          ? '<div class="fw-semibold">' + esc(x.c.nama) + '</div>' + (x.c.jabatan ? '<div class="small text-muted">' + esc(x.c.jabatan) + '</div>' : '') +
            (x.c.hp ? '<a class="small text-success text-decoration-none" href="https://wa.me/' + wa + '" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp me-1"></i>' + esc(x.c.hp) + '</a>' : '')
          : '<span class="badge text-bg-light text-warning-emphasis"><i class="fa-solid fa-triangle-exclamation me-1"></i>Belum ada PIC</span>';
        return '<tr><td>' + (x.i + 1) + '</td><td class="fw-semibold">' + esc(x.p.nama) + '</td><td class="text-nowrap"><span class="badge text-bg-light">' + esc(x.p.jenis) + '</span></td>' +
          '<td class="text-end">' + formatAngka(k) + '</td><td class="text-end">' + formatAngka(b) + '</td><td class="text-end fw-bold">' + formatAngka(k + b) + '</td>' +
          '<td>' + picHtml + '</td><td class="actions">' + actionBtns(x.i) + '</td></tr>';
      }).join('') : '<tr><td colspan="8" class="text-center text-muted p-4">Tidak ada data yang cocok.</td></tr>');
      $('#penFoot').html('<tr><th colspan="3">Total (' + r.length + ' lembaga)</th><th class="text-end">' + formatAngka(sk) + '</th><th class="text-end">' + formatAngka(sb) + '</th><th class="text-end">' + formatAngka(sk + sb) + '</th><th colspan="2"></th></tr>');
      $('#penInfo').text('Menampilkan ' + r.length + ' dari ' + data.length);
    }
    rows();

    $c.find('#penCari').on('input', function () { penState.q = $(this).val(); rows(); });
    $c.find('#penJenis').on('change', function () { penState.jenis = $(this).val(); rows(); });
    $c.find('th.sortable').on('click', function () {
      var k = $(this).data('sort');
      if (penState.sort === k) penState.dir *= -1; else { penState.sort = k; penState.dir = 1; }
      rows();
    });
    $c.find('#btnAdd').on('click', function () { penerimaForm(null); });
    $c.find('#btnImpor').on('click', function () { bukaImpor('penerima'); });
    $c.on('click', '[data-act]', run(async function () {
      var i = +$(this).data('i'), act = $(this).data('act'), p = data[i];
      if (act === 'edit') return penerimaForm(i);
      if (act === 'del') {
        if (!confirmBox('Hapus ' + p.nama + '?')) return;
        var draft = clone(data); draft.splice(i, 1);
        await saveFile('penerima', draft, 'Hapus penerima ' + p.nama);
        if (p.id && pic[p.id]) {
          var pd = clone(pic); delete pd[p.id];
          await savePic(pd, 'Hapus PIC ' + p.nama);
        }
        refresh();
      }
    }));
  }

  function penerimaForm(index) {
    var editing = index != null;
    var p = editing ? store.penerima.data[index] : { jenis: JENIS_PENERIMA[0] };
    var values = $.extend(clone(p), { pic: (p.id && store.pic.plain[p.id]) || {} });
    openForm({
      title: editing ? 'Edit — ' + p.nama : 'Tambah Penerima Manfaat',
      fields: PENERIMA_FIELDS,
      values: values,
      onSubmit: async function (v) {
        var hp = String(v.pic.hp || '').trim();
        if (hp && !/^\+?[\d\s-]{9,16}$/.test(hp)) throw new Error('No. HP tidak valid. Contoh: 081234567890');
        if ((hp || v.pic.jabatan) && !v.pic.nama) throw new Error('Isi nama PIC terlebih dahulu.');

        var draft = clone(store.penerima.data);
        draft.forEach(function (x) { if (!x.id) x.id = newId('pm'); });
        var id = editing ? draft[index].id : newId('pm');
        var entry = { id: id, nama: v.nama, jenis: v.jenis, porsi_kecil: v.porsi_kecil || 0, porsi_besar: v.porsi_besar || 0 };
        if (editing) draft[index] = entry; else draft.push(entry);

        if (JSON.stringify(draft) !== JSON.stringify(store.penerima.data)) {
          await saveFile('penerima', draft, (editing ? 'Edit' : 'Tambah') + ' penerima ' + v.nama);
        }
        var lama = store.pic.plain[id] || {};
        var baru = v.pic.nama ? { nama: v.pic.nama, jabatan: v.pic.jabatan || '', hp: hp } : null;
        if (JSON.stringify(lama) !== JSON.stringify(baru || {})) {
          var pd = clone(store.pic.plain);
          if (baru) pd[id] = baru; else delete pd[id];
          await savePic(pd, 'Update PIC ' + v.nama);
        }
        modal.hide(); refresh();
      }
    });
  }

  /* =====================================================
     Impor / ekspor Excel & CSV (SheetJS, dimuat hanya saat dibutuhkan)
     - Template berisi data saat ini  -> untuk memperbarui data lama
     - Template kosong                -> untuk menambah data baru
     - Pratinjau perubahan ditampilkan sebelum disimpan
     ===================================================== */

  var XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

  // Muat library CDN sekali saja (hanya saat dibutuhkan).
  var muatan = {};
  function loadScript(url, global, label) {
    if (window[global]) return Promise.resolve(window[global]);
    if (muatan[url]) return muatan[url];
    return (muatan[url] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url;
      s.onload = function () { resolve(window[global]); };
      s.onerror = function () { delete muatan[url]; reject(new Error('Gagal memuat modul ' + label + '. Periksa koneksi internet.')); };
      document.head.appendChild(s);
    }));
  }

  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    busy(true, 'Memuat modul Excel…');
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = XLSX_URL;
      s.onload = function () { busy(false); resolve(window.XLSX); };
      s.onerror = function () { busy(false); reject(new Error('Gagal memuat modul Excel. Periksa koneksi internet.')); };
      document.head.appendChild(s);
    });
  }

  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  var IMPOR = {
    penerima: {
      judul: 'Sekolah & 3B',
      file: 'sekolah-3b',
      cocok: 'kolom ID (atau Nama Lembaga bila ID kosong)',
      kolom: [
        { key: 'id', label: 'ID', alias: ['id'], lebar: 10, catatan: 'Jangan diubah. Kosongkan untuk data baru.' },
        { key: 'nama', label: 'Nama Lembaga', alias: ['namalembaga', 'nama', 'namasekolah', 'lembaga'], lebar: 50, wajib: true },
        { key: 'jenis', label: 'Jenis', alias: ['jenis', 'kategori'], lebar: 16, wajib: true, catatan: JENIS_PENERIMA.join(' / ') },
        { key: 'porsi_kecil', label: 'Porsi Kecil', alias: ['porsikecil', 'kecil', 'pk'], lebar: 12, catatan: 'Angka' },
        { key: 'porsi_besar', label: 'Porsi Besar', alias: ['porsibesar', 'besar', 'pb'], lebar: 12, catatan: 'Angka' },
        { key: 'pic_nama', label: 'PIC Nama', alias: ['picnama', 'namapic'], lebar: 28, catatan: '1 orang per lembaga' },
        { key: 'pic_jabatan', label: 'PIC Jabatan', alias: ['picjabatan', 'jabatanpic'], lebar: 24, catatan: 'Opsional, mis. Guru / Kader Posyandu' },
        { key: 'pic_hp', label: 'PIC No HP', alias: ['picnohp', 'pichp', 'nohppic', 'nohp', 'hp', 'nomorhp', 'whatsapp', 'wa'], lebar: 18, teks: true, catatan: 'mis. 081234567890' }
      ]
    },
    relawan: {
      judul: 'Relawan',
      file: 'relawan',
      cocok: 'kombinasi Tim + Nama',
      kolom: [
        { key: 'tim', label: 'Tim', alias: ['tim', 'timkerja', 'bagian', 'divisi'], lebar: 30, wajib: true, catatan: 'Tim baru dibuat otomatis' },
        { key: 'nama', label: 'Nama', alias: ['nama', 'namarelawan'], lebar: 34, wajib: true },
        { key: 'peran', label: 'Peran', alias: ['peran', 'posisi', 'jabatan'], lebar: 16, catatan: 'Koordinator / kosong' }
      ]
    }
  };

  function barisSaatIni(jenis) {
    if (jenis === 'penerima') {
      var pic = store.pic.plain || {};
      return store.penerima.data.map(function (p) {
        var c = pic[p.id] || {};
        return { id: p.id, nama: p.nama, jenis: p.jenis, porsi_kecil: p.porsi_kecil, porsi_besar: p.porsi_besar, pic_nama: c.nama, pic_jabatan: c.jabatan, pic_hp: c.hp };
      });
    }
    var out = [];
    store.relawan.data.forEach(function (t) {
      (t.anggota || []).forEach(function (m) { out.push({ tim: t.tim, nama: m.nama, peran: m.peran }); });
    });
    return out;
  }

  async function unduhTemplate(jenis, isiData) {
    var X = await loadXLSX(), cfg = IMPOR[jenis];
    var aoa = [cfg.kolom.map(function (c) { return c.label; })];
    if (isiData) {
      barisSaatIni(jenis).forEach(function (r) {
        aoa.push(cfg.kolom.map(function (c) { return r[c.key] == null ? '' : r[c.key]; }));
      });
    }
    var ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = cfg.kolom.map(function (c) { return { wch: c.lebar }; });
    // Kolom teks (No HP) diformat teks agar angka 0 di depan tidak hilang di Excel
    var akhir = aoa.length + 300;
    cfg.kolom.forEach(function (c, ci) {
      if (!c.teks) return;
      for (var r = 1; r < akhir; r++) {
        var ref = X.utils.encode_cell({ r: r, c: ci });
        var cell = ws[ref] || { v: '' };
        ws[ref] = { t: 's', v: String(cell.v == null ? '' : cell.v), z: '@' };
      }
    });
    ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: akhir - 1, c: cfg.kolom.length - 1 } });
    ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 0, c: cfg.kolom.length - 1 } }) };

    var petunjuk = [
      ['PETUNJUK IMPOR — ' + cfg.judul.toUpperCase()],
      [''],
      ['1. Isi data di sheet "Data". Baris pertama (judul kolom) jangan diubah.'],
      ['2. MENGUBAH data lama: pakai template "berisi data saat ini", ubah barisnya, lalu unggah kembali.'],
      ['   Data dicocokkan lewat ' + cfg.cocok + '.'],
      ['3. MENAMBAH data baru: tambahkan baris baru di bawah' + (jenis === 'penerima' ? ' dan biarkan kolom ID kosong.' : '.')],
      ['4. Mode "Sinkron penuh" di admin panel akan MENGHAPUS data yang tidak ada di file. Mode default hanya menambah & memperbarui.'],
      ['5. Simpan sebagai .xlsx (atau .csv), lalu unggah di admin panel. Perubahan ditampilkan dulu sebelum disimpan.'],
      [''],
      ['KOLOM', 'KETERANGAN']
    ].concat(cfg.kolom.map(function (c) { return [c.label + (c.wajib ? ' (wajib)' : ''), c.catatan || '']; }));
    if (jenis === 'penerima') {
      petunjuk.push([''], ['Pilihan Jenis:']);
      JENIS_PENERIMA.forEach(function (j) { petunjuk.push(['  ' + j]); });
      petunjuk.push([''], ['⚠ File ini berisi nomor HP PIC. Simpan dengan aman dan jangan disebarkan.']);
    } else {
      petunjuk.push([''], ['Tim yang sudah ada:']);
      store.relawan.data.forEach(function (t) { petunjuk.push(['  ' + t.tim]); });
    }
    var wsP = X.utils.aoa_to_sheet(petunjuk);
    wsP['!cols'] = [{ wch: 34 }, { wch: 60 }];

    var wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'Data');
    X.utils.book_append_sheet(wb, wsP, 'Petunjuk');
    X.writeFile(wb, cfg.file + '-' + (isiData ? 'data' : 'template') + '-' + todayISO() + '.xlsx');
  }

  // Baca file Excel/CSV -> { rows, ada: {kolom yang ditemukan} }
  async function bacaFile(jenis, file) {
    var X = await loadXLSX(), cfg = IMPOR[jenis];
    var wb = X.read(await file.arrayBuffer(), { type: 'array' });
    var ws = wb.Sheets.Data || wb.Sheets[wb.SheetNames[0]];
    var aoa = X.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: false });
    if (!aoa.length) throw new Error('File kosong.');

    var wajib = cfg.kolom.filter(function (c) { return c.wajib; });
    var hIdx = -1;
    for (var i = 0; i < Math.min(aoa.length, 10) && hIdx < 0; i++) {
      var hdr = aoa[i].map(normKey);
      if (wajib.every(function (c) { return c.alias.some(function (a) { return hdr.indexOf(a) >= 0; }); })) hIdx = i;
    }
    if (hIdx < 0) throw new Error('Judul kolom tidak dikenali. Kolom wajib: ' + wajib.map(function (c) { return c.label; }).join(', ') + '. Gunakan template dari tombol di atas.');

    var hdrN = aoa[hIdx].map(normKey), map = {};
    cfg.kolom.forEach(function (c) {
      for (var a = 0; a < c.alias.length; a++) {
        var pos = hdrN.indexOf(c.alias[a]);
        if (pos >= 0) { map[c.key] = pos; break; }
      }
    });

    var rows = [];
    aoa.slice(hIdx + 1).forEach(function (row, k) {
      var o = { _baris: hIdx + k + 2 }, isi = false;
      cfg.kolom.forEach(function (c) {
        if (map[c.key] == null) { o[c.key] = undefined; return; }
        o[c.key] = String(row[map[c.key]] == null ? '' : row[map[c.key]]).trim();
        if (o[c.key] !== '') isi = true;
      });
      if (isi) rows.push(o);
    });
    return { rows: rows, ada: map };
  }

  function normJenis(s) {
    var n = normKey(s);
    var persis = JENIS_PENERIMA.filter(function (j) { return normKey(j) === n; })[0];
    if (persis) return persis;
    if (/posyandu|3b/.test(n)) return 'Posyandu (3B)';
    if (/^(sma|smk|ma)/.test(n)) return 'SMA';
    if (/^(smp|mts)/.test(n)) return 'SMP';
    if (/^(sd|mi)/.test(n)) return 'SD/MI';
    if (/paud|^tk|^kb|^ra/.test(n)) return 'PAUD/KB/TK';
    return null;
  }

  function parseJumlah(s) {
    if (s === '' || s == null) return 0;
    var t = String(s).replace(/[.,\s]/g, '');
    return /^\d+$/.test(t) ? parseInt(t, 10) : null;
  }

  function normHp(s) {
    var t = String(s || '').replace(/[^\d+]/g, '');
    if (!t) return '';
    if (/^8\d{8,}$/.test(t)) t = '0' + t;             // Excel menghapus angka 0 di depan
    if (/^62\d{8,}$/.test(t)) t = '0' + t.slice(2);
    if (/^\+62\d{8,}$/.test(t)) t = '0' + t.slice(3);
    return /^0\d{8,14}$/.test(t) ? t : null;
  }

  // Bandingkan isi file dengan data sekarang
  function hitungPerubahan(jenis, hasilBaca, mode) {
    var rows = hasilBaca.rows, ada = hasilBaca.ada;
    var H = { baru: [], ubah: [], sama: [], hapus: [], error: [] };
    var dipakai = {};

    if (jenis === 'penerima') {
      var data = store.penerima.data, pic = store.pic.plain || {};
      var kunci = function (p) { return p.id || ('nama:' + norm(p.nama)); };
      var byId = {}, byNama = {};
      data.forEach(function (p) { if (p.id) byId[p.id] = p; byNama[norm(p.nama)] = p; });
      var adaPic = ada.pic_nama != null;

      rows.forEach(function (r) {
        var err = [];
        if (!r.nama) err.push('Nama Lembaga kosong');
        var lama = r.id ? byId[r.id] : byNama[norm(r.nama)];
        if (r.id && !lama) err.push('ID "' + r.id + '" tidak ditemukan — kosongkan ID untuk data baru');
        var jn = r.jenis === undefined ? (lama && lama.jenis) : normJenis(r.jenis);
        if (!jn) err.push('Jenis "' + (r.jenis || '') + '" tidak dikenal');
        var pk = r.porsi_kecil === undefined ? (lama ? lama.porsi_kecil : 0) : parseJumlah(r.porsi_kecil);
        var pb = r.porsi_besar === undefined ? (lama ? lama.porsi_besar : 0) : parseJumlah(r.porsi_besar);
        if (pk == null) err.push('Porsi Kecil bukan angka');
        if (pb == null) err.push('Porsi Besar bukan angka');
        var hp = r.pic_hp === undefined ? undefined : normHp(r.pic_hp);
        if (hp === null) err.push('No HP "' + r.pic_hp + '" tidak valid');
        if (adaPic && !r.pic_nama && (r.pic_hp || r.pic_jabatan)) err.push('PIC Nama kosong padahal jabatan/HP diisi');
        var k = lama ? kunci(lama) : 'baru:' + norm(r.nama);
        if (dipakai[k]) err.push('Duplikat dengan baris ' + dipakai[k]);
        if (err.length) { H.error.push({ r: r, ket: err.join('; ') }); return; }
        dipakai[k] = r._baris;

        var item = { nama: r.nama, jenis: jn, porsi_kecil: pk, porsi_besar: pb };
        var picLama = lama ? (pic[lama.id] || {}) : {};
        var picBaru = !adaPic ? undefined : (r.pic_nama ? {
          nama: r.pic_nama,
          jabatan: r.pic_jabatan === undefined ? (picLama.jabatan || '') : r.pic_jabatan,
          hp: hp === undefined ? (picLama.hp || '') : hp
        } : null);

        if (!lama) { H.baru.push({ r: r, item: item, pic: picBaru, ket: jn + ' · ' + formatAngka(pk + pb) + ' porsi' + (picBaru ? ' · PIC ' + picBaru.nama : '') }); return; }
        var beda = [];
        [['nama', 'Nama'], ['jenis', 'Jenis'], ['porsi_kecil', 'Kecil'], ['porsi_besar', 'Besar']].forEach(function (f) {
          if (String(lama[f[0]]) !== String(item[f[0]])) beda.push(f[1] + ': ' + lama[f[0]] + ' → ' + item[f[0]]);
        });
        if (picBaru !== undefined) {
          var a = [picLama.nama || '', picLama.jabatan || '', picLama.hp || ''].join('|');
          var b = picBaru ? [picBaru.nama, picBaru.jabatan || '', picBaru.hp || ''].join('|') : '||';
          if (a !== b) beda.push('PIC: ' + (picLama.nama || '–') + ' → ' + (picBaru ? picBaru.nama + (picBaru.hp ? ' (' + picBaru.hp + ')' : '') : '–'));
        }
        (beda.length ? H.ubah : H.sama).push({ r: r, lama: lama, item: item, pic: picBaru, ket: beda.join('; ') });
      });
      if (mode === 'sinkron') {
        data.forEach(function (p) { if (!dipakai[kunci(p)]) H.hapus.push({ lama: p, nama: p.nama, ket: p.jenis }); });
      }
      return H;
    }

    // relawan
    var tim = store.relawan.data, adaMember = {}, namaTim = {};
    tim.forEach(function (t) {
      namaTim[norm(t.tim)] = t.tim;
      (t.anggota || []).forEach(function (m) { adaMember[norm(t.tim) + '|' + norm(m.nama)] = { tim: t.tim, m: m }; });
    });
    rows.forEach(function (r) {
      var err = [];
      if (!r.tim) err.push('Tim kosong');
      if (!r.nama) err.push('Nama kosong');
      var peran;
      if (r.peran !== undefined) {
        if (!r.peran || /^anggota$/i.test(r.peran)) peran = '';
        else if (/koor/i.test(r.peran)) peran = 'Koordinator';
        else err.push('Peran "' + r.peran + '" tidak dikenal (isi Koordinator atau kosongkan)');
      }
      var k = norm(r.tim) + '|' + norm(r.nama);
      if (dipakai[k]) err.push('Duplikat dengan baris ' + dipakai[k]);
      if (err.length) { H.error.push({ r: r, ket: err.join('; ') }); return; }
      dipakai[k] = r._baris;

      var lama = adaMember[k], timFinal = namaTim[norm(r.tim)] || r.tim;
      if (!lama) {
        H.baru.push({ r: r, item: { tim: timFinal, nama: r.nama, peran: peran || '' }, ket: (namaTim[norm(r.tim)] ? '' : 'Tim baru · ') + timFinal + (peran ? ' · ' + peran : '') });
        return;
      }
      if (peran !== undefined && (lama.m.peran || '') !== peran) {
        H.ubah.push({ r: r, item: { tim: lama.tim, nama: lama.m.nama, peran: peran }, ket: 'Peran: ' + (lama.m.peran || 'Anggota') + ' → ' + (peran || 'Anggota') });
      } else {
        H.sama.push({ r: r, item: { tim: lama.tim, nama: lama.m.nama }, ket: lama.tim });
      }
    });
    if (mode === 'sinkron') {
      Object.keys(adaMember).forEach(function (k) {
        if (!dipakai[k]) H.hapus.push({ item: { tim: adaMember[k].tim, nama: adaMember[k].m.nama }, nama: adaMember[k].m.nama, ket: adaMember[k].tim });
      });
    }
    return H;
  }

  async function terapkanImpor(jenis, H) {
    var ringkas = '+' + H.baru.length + ' ~' + H.ubah.length + ' -' + H.hapus.length;

    if (jenis === 'penerima') {
      var draft = clone(store.penerima.data), pd = clone(store.pic.plain || {});
      draft.forEach(function (p) { if (!p.id) p.id = newId('pm'); });
      H.ubah.forEach(function (u) {
        var p = draft.filter(function (x) { return x.id === u.lama.id || (!u.lama.id && norm(x.nama) === norm(u.lama.nama)); })[0];
        if (!p) return;
        $.extend(p, u.item);
        if (u.pic !== undefined) { if (u.pic) pd[p.id] = u.pic; else delete pd[p.id]; }
      });
      H.baru.forEach(function (b) {
        var id = newId('pm');
        draft.push($.extend({ id: id }, b.item));
        if (b.pic) pd[id] = b.pic;
      });
      H.hapus.forEach(function (h) {
        draft = draft.filter(function (x) { return !(x.id === h.lama.id || (!h.lama.id && norm(x.nama) === norm(h.lama.nama))); });
        if (h.lama.id) delete pd[h.lama.id];
      });
      if (JSON.stringify(draft) !== JSON.stringify(store.penerima.data)) await saveFile('penerima', draft, 'Impor sekolah & 3B (' + ringkas + ')');
      if (JSON.stringify(pd) !== JSON.stringify(store.pic.plain || {})) await savePic(pd, 'Impor PIC sekolah & 3B');
      return;
    }

    var tim = clone(store.relawan.data);
    var cariTim = function (nama) {
      var t = tim.filter(function (x) { return norm(x.tim) === norm(nama); })[0];
      if (!t) { t = { tim: nama, ikon: 'fa-solid fa-users', deskripsi: '', anggota: [] }; tim.push(t); }
      t.anggota = t.anggota || [];
      return t;
    };
    H.ubah.forEach(function (u) {
      var t = cariTim(u.item.tim);
      t.anggota.forEach(function (m) { if (norm(m.nama) === norm(u.item.nama)) m.peran = u.item.peran; });
      t.anggota.sort(function (a, b) { return (b.peran === 'Koordinator') - (a.peran === 'Koordinator'); });
    });
    H.baru.forEach(function (b) {
      var t = cariTim(b.item.tim), m = { nama: b.item.nama, peran: b.item.peran };
      if (m.peran === 'Koordinator') t.anggota.unshift(m); else t.anggota.push(m);
    });
    H.hapus.forEach(function (h) {
      var t = cariTim(h.item.tim);
      t.anggota = t.anggota.filter(function (m) { return norm(m.nama) !== norm(h.item.nama); });
    });
    await saveFile('relawan', tim, 'Impor relawan (' + ringkas + ')');
  }

  function bukaImpor(jenis) {
    var cfg = IMPOR[jenis], hasilBaca = null, H = null;

    var html =
      '<div class="imp-step"><div class="mf-title"><span class="mf-step">1</span>Unduh template Excel</div>' +
      '<div class="row g-2">' +
      '<div class="col-md-6"><button type="button" class="imp-btn" data-tpl="data"><i class="fa-solid fa-file-pen"></i><span><b>Template + data saat ini</b><small>Untuk memperbarui data lama (juga sebagai ekspor/backup)</small></span></button></div>' +
      '<div class="col-md-6"><button type="button" class="imp-btn" data-tpl="kosong"><i class="fa-solid fa-file-circle-plus"></i><span><b>Template kosong</b><small>Untuk menambah data baru sekaligus</small></span></button></div>' +
      '</div><p class="small text-muted mt-2 mb-0"><i class="fa-solid fa-circle-info me-1"></i>Data dicocokkan lewat ' + esc(cfg.cocok) + '. Kolom yang tidak ada di file tidak akan diubah. Petunjuk lengkap ada di sheet "Petunjuk".</p></div>' +

      '<div class="imp-step"><div class="mf-title"><span class="mf-step">2</span>Pilih mode</div>' +
      '<div class="row g-2">' +
      '<div class="col-md-6"><label class="imp-mode"><input type="radio" name="impMode" value="tambah" checked><span><b>Tambah & perbarui</b><small>Data yang tidak ada di file dibiarkan. Aman.</small></span></label></div>' +
      '<div class="col-md-6"><label class="imp-mode danger"><input type="radio" name="impMode" value="sinkron"><span><b>Sinkron penuh</b><small>Data yang tidak ada di file akan DIHAPUS.</small></span></label></div>' +
      '</div></div>' +

      '<div class="imp-step"><div class="mf-title"><span class="mf-step">3</span>Unggah file (.xlsx, .xls, .csv)</div>' +
      '<label class="imp-drop" id="impDrop"><i class="fa-solid fa-cloud-arrow-up"></i><span id="impFileName">Klik untuk memilih file, atau seret file ke sini</span>' +
      '<input type="file" id="impFile" accept=".xlsx,.xls,.csv" hidden></label>' +
      '<div id="impPreview" class="mt-3"></div></div>';

    function status(lbl, cls) { return '<span class="badge ' + cls + '">' + lbl + '</span>'; }

    function tampilPreview() {
      if (!hasilBaca) return;
      H = hitungPerubahan(jenis, hasilBaca, $('input[name=impMode]:checked').val());
      var grup = [
        { k: 'error', lbl: 'Error (dilewati)', cls: 'text-bg-danger' },
        { k: 'baru', lbl: 'Baru', cls: 'text-bg-success' },
        { k: 'ubah', lbl: 'Diubah', cls: 'text-bg-primary' },
        { k: 'hapus', lbl: 'Dihapus', cls: 'text-bg-warning' },
        { k: 'sama', lbl: 'Tidak berubah', cls: 'text-bg-light' }
      ];
      var rowsHtml = '';
      grup.forEach(function (g) {
        H[g.k].forEach(function (x) {
          var nama = x.nama || (x.item && x.item.nama) || (x.r && x.r.nama) || '';
          var tim = jenis === 'relawan' && x.item ? x.item.tim : (jenis === 'relawan' && x.r ? x.r.tim : '');
          rowsHtml += '<tr class="imp-' + g.k + '"><td>' + (x.r ? x.r._baris : '–') + '</td><td>' + status(g.lbl, g.cls) + '</td>' +
            '<td class="fw-semibold">' + esc(nama) + (tim ? '<div class="small text-muted">' + esc(tim) + '</div>' : '') + '</td><td class="small">' + esc(x.ket || '') + '</td></tr>';
        });
      });
      $('#impPreview').html(
        '<div class="imp-summary">' + grup.map(function (g) {
          return '<div class="imp-sum imp-sum-' + g.k + '"><b>' + H[g.k].length + '</b><span>' + g.lbl + '</span></div>';
        }).join('') + '</div>' +
        (H.error.length ? '<div class="alert alert-danger py-2 small mt-2 mb-2"><i class="fa-solid fa-circle-xmark me-1"></i>' + H.error.length + ' baris error akan dilewati. Perbaiki di file lalu unggah ulang bila perlu.</div>' : '') +
        (H.hapus.length ? '<div class="alert alert-warning py-2 small mt-2 mb-2"><i class="fa-solid fa-triangle-exclamation me-1"></i>Mode sinkron: ' + H.hapus.length + ' data akan dihapus.</div>' : '') +
        '<div class="table-wrap imp-table mt-2"><table class="table table-sm table-admin mb-0"><thead><tr><th>Baris</th><th>Status</th><th>Nama</th><th>Keterangan</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="4" class="text-center text-muted p-3">Tidak ada data.</td></tr>') + '</tbody></table></div>');
    }

    async function prosesFile(file) {
      if (!file) return;
      $('#impFileName').text(file.name);
      $('#impPreview').html('<div class="text-center p-3"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Membaca file…</div>');
      try {
        hasilBaca = await bacaFile(jenis, file);
        tampilPreview();
      } catch (e) {
        hasilBaca = null; H = null;
        $('#impPreview').html('<div class="alert alert-danger py-2"><i class="fa-solid fa-circle-xmark me-1"></i>' + esc(e.message) + '</div>');
      }
    }

    openModal({
      title: 'Impor / Ekspor Excel — ' + cfg.judul,
      xl: true,
      html: html,
      submitLabel: 'Terapkan impor',
      submitIcon: 'fa-file-import',
      onMount: function ($b) {
        $b.on('click', '[data-tpl]', run(async function () { await unduhTemplate(jenis, $(this).data('tpl') === 'data'); }));
        $b.on('change', '#impFile', function () { prosesFile(this.files[0]); });
        $b.on('change', 'input[name=impMode]', tampilPreview);
        $b.on('dragover', '#impDrop', function (e) { e.preventDefault(); $(this).addClass('drag'); });
        $b.on('dragleave', '#impDrop', function () { $(this).removeClass('drag'); });
        $b.on('drop', '#impDrop', function (e) {
          e.preventDefault(); $(this).removeClass('drag');
          prosesFile(e.originalEvent.dataTransfer.files[0]);
        });
      },
      onSubmit: async function () {
        if (!H) throw new Error('Pilih file terlebih dahulu.');
        var total = H.baru.length + H.ubah.length + H.hapus.length;
        if (!total) throw new Error('Tidak ada perubahan untuk diterapkan.');
        if (!confirmBox('Terapkan impor?\n\nBaru: ' + H.baru.length + '\nDiubah: ' + H.ubah.length + '\nDihapus: ' + H.hapus.length +
          (H.error.length ? '\nError (dilewati): ' + H.error.length : ''))) return;
        await terapkanImpor(jenis, H);
        modal.hide(); refresh();
      }
    });
  }

  /* =====================================================
     TAB: Informasi — dipecah per bagian agar mudah dibaca
     ===================================================== */

  var INFO_SECTIONS = [
    {
      key: 'identitas', label: 'Identitas', ikon: 'fa-solid fa-id-card', file: 'profil',
      desc: 'Nama dan tagline yang tampil di navbar, judul halaman, dan bagian atas website.',
      fields: [
        { name: 'nama_singkat', label: 'Nama singkat', type: 'text', required: true, col: 'col-md-6', help: 'Tampil di navbar & footer.' },
        { name: 'naungan', label: 'Naungan', type: 'text', col: 'col-md-6' },
        { name: 'nama_lengkap', label: 'Nama lengkap', type: 'text', required: true, help: 'Judul besar di bagian atas website.' },
        { name: 'label_lokasi', label: 'Label lokasi', type: 'text', help: 'Baris kecil di bawah tagline.' },
        { name: 'tagline', label: 'Tagline', type: 'text' },
        { name: 'url_situs', label: 'Alamat website', type: 'text', placeholder: 'https://sppgkemantanagung.github.io/', help: 'Tujuan QR code pada label yang diunduh dari halaman Menu Hari Ini.' }
      ]
    },
    {
      key: 'tentang', label: 'Tentang', ikon: 'fa-solid fa-book-open', file: 'profil',
      desc: 'Isi section "Tentang" di website.',
      fields: [
        { name: 'deskripsi', label: 'Deskripsi', type: 'textarea', rows: 5 },
        { name: 'visi', label: 'Visi', type: 'textarea', rows: 2 },
        { name: 'misi', label: 'Misi', type: 'lines', rows: 5 }
      ]
    },
    {
      key: 'alamat', label: 'Alamat & Peta', ikon: 'fa-solid fa-map-location-dot', file: 'profil',
      desc: 'Alamat, jam operasional, dan peta lokasi.',
      fields: [
        { name: 'alamat.jalan', label: 'Desa / jalan', type: 'text', col: 'col-md-6' },
        { name: 'alamat.kecamatan', label: 'Kecamatan', type: 'text', col: 'col-md-6' },
        { name: 'alamat.kabupaten', label: 'Kabupaten', type: 'text', col: 'col-md-4' },
        { name: 'alamat.provinsi', label: 'Provinsi', type: 'text', col: 'col-md-4' },
        { name: 'alamat.kode_pos', label: 'Kode pos', type: 'text', col: 'col-md-4' },
        { name: 'jam_operasional', label: 'Jam operasional', type: 'text' },
        { name: 'maps_embed', label: 'URL embed Google Maps', type: 'text', help: 'Google Maps → Bagikan → Sematkan peta → salin URL di dalam src="…". Pratinjau di bawah ter-update otomatis.' },
        { name: 'maps_link', label: 'URL tombol "Buka di Google Maps"', type: 'text' }
      ],
      extra: '<div class="map-preview mt-1"><iframe id="infoMap" title="Pratinjau peta" loading="lazy"></iframe></div>'
    },
    {
      key: 'kontak', label: 'Kontak', ikon: 'fa-solid fa-address-book', file: 'profil',
      desc: 'Kontak pengaduan di bagian bawah website. Kolom yang kosong tidak ditampilkan.',
      fields: [
        { name: 'kontak.email', label: 'Email', type: 'email', col: 'col-md-6' },
        { name: 'kontak.telepon', label: 'Telepon', type: 'text', col: 'col-md-6' },
        { name: 'kontak.whatsapp', label: 'WhatsApp', type: 'text', col: 'col-md-6', placeholder: '62812xxxxxxx' },
        { name: 'kontak.instagram.username', label: 'Instagram', type: 'text', col: 'col-md-6', placeholder: 'username tanpa @' },
        { name: 'kontak.tiktok.username', label: 'TikTok', type: 'text', col: 'col-md-6', placeholder: 'username tanpa @' }
      ]
    },
    {
      key: 'aturan', label: 'Aturan Konsumsi', ikon: 'fa-regular fa-clock', file: 'menu',
      desc: 'Batas jam konsumsi per kelompok penerima, pesan peringatan, dan banner aturan di section Menu Hari Ini.',
      fields: function () {
        var b = store.menu.data.batas_konsumsi;
        var list = Array.isArray(b) ? b : [];
        return [{ type: 'heading', name: '_batas', label: 'Batas jam konsumsi per kelompok', ikon: 'fa-regular fa-clock' }]
          .concat([].concat.apply([], list.map(function (x, i) {
            return [
              { name: 'batas_konsumsi.' + i + '.kelompok', label: 'Kelompok ' + (i + 1), type: 'text', required: true, col: 'col-7 col-md-8' },
              { name: 'batas_konsumsi.' + i + '.jam', label: 'Batas jam', type: 'time', required: true, col: 'col-5 col-md-4' }
            ];
          })))
          .concat([{ type: 'heading', name: '_lain', label: 'Teks peringatan & aturan', ikon: 'fa-solid fa-triangle-exclamation' }])
          .concat(ATURAN_LAIN);
      }
    }
  ];

  var ATURAN_LAIN = [
        { name: 'zona_waktu', label: 'Zona waktu (label)', type: 'text', col: 'col-md-6' },
        { name: 'pesan_peringatan', label: 'Pesan peringatan', type: 'textarea', rows: 2 },
        { name: 'aturan', label: 'Banner aturan', type: 'lines', rows: 2, help: 'Baris 1 = teks kecil, baris 2 = teks besar.' }
  ];

  var infoAktif = 'identitas';
  function fieldsOf(s) { return typeof s.fields === 'function' ? s.fields() : s.fields; }

  function renderInformasi($c) {
    $c.html(panelHead('Informasi', 'SPPG Kemantan Agung') +
      '<div class="info-layout"><div class="list-group info-nav">' + INFO_SECTIONS.map(function (s) {
        return '<button type="button" class="list-group-item list-group-item-action" data-sec="' + s.key + '"><i class="' + s.ikon + ' me-2"></i>' + esc(s.label) + '</button>';
      }).join('') + '</div><div class="info-body" id="infoBody"></div></div>');

    function tampil(key) {
      infoAktif = key;
      var s = INFO_SECTIONS.filter(function (x) { return x.key === key; })[0];
      $c.find('.info-nav [data-sec]').removeClass('active').filter('[data-sec="' + key + '"]').addClass('active');
      $('#infoBody').html('<form class="card-bgn" novalidate><h3 class="card-bgn-title"><i class="' + s.ikon + ' me-2"></i>' + esc(s.label) + '</h3>' +
        '<p class="text-muted small">' + esc(s.desc) + '</p>' + renderFields(fieldsOf(s), store[s.file].data) + (s.extra || '') +
        '<div class="info-actions"><button class="btn btn-primary-bgn"><i class="fa-solid fa-floppy-disk me-1"></i>Simpan ' + esc(s.label) + '</button>' +
        '<span class="small text-muted ms-2 info-dirty d-none"><i class="fa-solid fa-circle text-warning me-1"></i>Ada perubahan belum disimpan</span></div></form>');

      var $f = $('#infoBody form');
      if (key === 'alamat') {
        var upd = function () { $('#infoMap').attr('src', $f.find('[data-field="maps_embed"] input').val() || 'about:blank'); };
        upd(); $f.find('[data-field="maps_embed"] input').on('change', upd);
      }
      $f.on('input change', function () { $f.find('.info-dirty').removeClass('d-none'); });
      $f.on('submit', run(async function (e) {
        e.preventDefault();
        var fl = fieldsOf(s), v = readFields($f, fl);
        var draft = clone(store[s.file].data);
        fl.forEach(function (f) { if (f.type !== 'heading') setPath(draft, f.name, getPath(v, f.name)); });
        if (key === 'kontak') {
          ['instagram', 'tiktok'].forEach(function (n) {
            var u = String(getPath(draft, 'kontak.' + n + '.username') || '').replace(/^@/, '');
            setPath(draft, 'kontak.' + n + '.username', u);
            setPath(draft, 'kontak.' + n + '.url', !u ? '' : n === 'instagram' ? 'https://www.instagram.com/' + u : 'https://www.tiktok.com/@' + u);
          });
        }
        await saveFile(s.file, draft, 'Update ' + s.label.toLowerCase());
        $f.find('.info-dirty').addClass('d-none');
      }));
    }

    $c.find('.info-nav').on('click', '[data-sec]', function () {
      if (!$('#infoBody .info-dirty').hasClass('d-none') && !confirmBox('Perubahan di bagian ini belum disimpan. Tinggalkan?')) return;
      tampil($(this).data('sec'));
    });
    tampil(infoAktif);
  }

  /* =====================================================
     TAB: Admin (tambah/hapus admin, ganti passcode, ganti token)
     ===================================================== */

  async function cekPasscodeBaru(passcode, ulang, kecualiId) {
    if (passcode.length < CONFIG.minPasscode) throw new Error('Passcode minimal ' + CONFIG.minPasscode + ' karakter.');
    if (passcode !== ulang) throw new Error('Ulangi passcode tidak sama.');
    // Passcode harus unik, karena login hanya memakai passcode.
    var auth = store.admins.data;
    for (var i = 0; i < auth.admins.length; i++) {
      var a = auth.admins[i];
      if (a.id === kecualiId) continue;
      if (await decryptEntry(passcode, a, auth.kdf && auth.kdf.iterasi)) throw new Error('Passcode sudah dipakai admin lain. Pilih passcode lain.');
    }
  }

  function renderAdmin($c) {
    var auth = store.admins.data;
    $c.html(panelHead('Admin', 'Admin Panel Management.') +
      '<div class="table-wrap mb-4"><table class="table table-admin"><thead><tr><th>Nama</th><th>Level</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      auth.admins.map(function (a, i) {
        var me = a.id === session.id;
        return '<tr><td class="fw-semibold">' + esc(a.nama) + (me ? ' <span class="badge text-bg-info">Anda</span>' : '') + '</td>' +
          '<td><span class="badge badge-role ' + (a.role === 'superadmin' ? 'text-bg-primary' : 'text-bg-secondary') + '">' + esc(a.role) + '</span></td>' +
          '<td class="actions">' + (me ? '' : '<button class="btn btn-outline-danger btn-icon" data-del="' + i + '" title="Hapus"><i class="fa-solid fa-trash"></i></button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +

      '<div class="row g-4">' +
      '<div class="col-lg-6"><form id="formAddAdmin" class="card-bgn h-100" novalidate><h3 class="card-bgn-title"><i class="fa-solid fa-user-plus me-2"></i>Tambah Admin</h3>' +
      renderFields([
        { name: 'nama', label: 'Nama admin', type: 'text', required: true },
        { name: 'passcode', label: 'Passcode', type: 'password', required: true, help: 'Minimal ' + CONFIG.minPasscode + ' karakter. Contoh pola kuat: ompreng-semangka-kerinci-37' },
        { name: 'ulang', label: 'Ulangi passcode', type: 'password', required: true },
        { name: 'role', label: 'Level', type: 'select', options: [{ value: 'admin', label: 'Admin (hanya menu)' }, { value: 'superadmin', label: 'Superadmin (semua fitur)' }] }
      ]) + '<button class="btn btn-primary-bgn">Tambah Admin</button></form></div>' +

      '<div class="col-lg-6"><form id="formMyPass" class="card-bgn h-100" novalidate><h3 class="card-bgn-title"><i class="fa-solid fa-key me-2"></i>Ganti Passcode Saya</h3>' +
      renderFields([
        { name: 'passcode', label: 'Passcode baru', type: 'password', required: true },
        { name: 'ulang', label: 'Ulangi passcode baru', type: 'password', required: true }
      ]) + '<button class="btn btn-primary-bgn">Ganti Passcode</button></form></div>' +

      '<div class="col-12"><form id="formToken" class="card-bgn" novalidate><h3 class="card-bgn-title"><i class="fa-brands fa-github me-2"></i>Ganti Token GitHub</h3>' +
      '<p class="text-muted small">Lakukan saat token kedaluwarsa, bocor, atau setelah menghapus admin (agar admin lama benar-benar tidak punya akses). ' +
      'Buat token baru dulu di GitHub (lihat rule.md), lalu cabut token lama. Karena passcode tidak disimpan, isi ulang passcode untuk setiap admin lain — kosongkan untuk menghapus admin tersebut.</p>' +
      renderFields([
        { name: 'token', label: 'Token GitHub baru', type: 'password', required: true, placeholder: 'github_pat_…' },
        { name: 'mine', label: 'Passcode Anda (' + session.nama + ')', type: 'password', required: true }
      ].concat(auth.admins.filter(function (a) { return a.id !== session.id; }).map(function (a) {
        return { name: 'p_' + a.id, label: 'Passcode untuk ' + a.nama + ' (' + a.role + ')', type: 'password', col: 'col-md-6' };
      }))) + '<button class="btn btn-danger"><i class="fa-solid fa-rotate me-1"></i>Ganti Token</button></form></div>' +
      '</div>');

    $c.find('[data-del]').on('click', run(async function () {
      var i = +$(this).data('del'), a = auth.admins[i];
      if (!confirmBox('Hapus admin ' + a.nama + '?\n\nAgar aksesnya benar-benar tertutup, lanjutkan dengan Ganti Token GitHub.')) return;
      var draft = clone(auth); draft.admins.splice(i, 1);
      await saveFile('admins', draft, 'Hapus admin ' + a.nama);
      refresh();
    }));

    $c.find('#formAddAdmin').on('submit', run(async function (e) {
      e.preventDefault();
      if (!session.dataKey) throw new Error('Sesi Anda belum punya kunci data. Keluar lalu masuk lagi.');
      var v = readFields($(this), [
        { name: 'nama', label: 'Nama admin', required: true }, { name: 'passcode', label: 'Passcode', required: true },
        { name: 'ulang', label: 'Ulangi passcode', required: true }, { name: 'role', label: 'Level' }]);
      busy(true, 'Memeriksa passcode…');
      try { await cekPasscodeBaru(v.passcode, v.ulang, null); } finally { busy(false); }
      var enc = await encryptPayload(v.passcode, myPayload());
      var draft = clone(auth);
      draft.admins.push($.extend({ id: newId('adm'), nama: v.nama, role: v.role }, enc));
      await saveFile('admins', draft, 'Tambah admin ' + v.nama + ' (' + v.role + ')');
      refresh();
    }));

    $c.find('#formMyPass').on('submit', run(async function (e) {
      e.preventDefault();
      var v = readFields($(this), [{ name: 'passcode', label: 'Passcode baru', required: true }, { name: 'ulang', label: 'Ulangi', required: true }]);
      busy(true, 'Memeriksa passcode…');
      try { await cekPasscodeBaru(v.passcode, v.ulang, session.id); } finally { busy(false); }
      var enc = await encryptPayload(v.passcode, myPayload());
      var draft = clone(auth);
      draft.admins.forEach(function (a) { if (a.id === session.id) $.extend(a, enc); });
      await saveFile('admins', draft, 'Ganti passcode ' + session.nama);
      refresh();
    }));

    $c.find('#formToken').on('submit', run(async function (e) {
      e.preventDefault();
      var $f = $(this);
      var token = $f.find('[data-field="token"] input').val().trim();
      var mine = $f.find('[data-field="mine"] input').val();
      if (!token || !mine) throw new Error('Token baru dan passcode Anda wajib diisi.');

      var draft;
      busy(true, 'Memeriksa token & passcode…');
      try {
        var milikSaya = auth.admins.filter(function (a) { return a.id === session.id; })[0];
        if (!(await decryptEntry(mine, milikSaya, auth.kdf && auth.kdf.iterasi))) throw new Error('Passcode Anda salah.');
        await gh('GET', FILES.admins, null, token); // pastikan token baru bisa akses repo

        draft = clone(auth);
        var sisa = [];
        for (var i = 0; i < draft.admins.length; i++) {
          var a = draft.admins[i];
          var pass = a.id === session.id ? mine : $f.find('[data-field="p_' + a.id + '"] input').val();
          if (!pass) continue; // kosong = admin dihapus
          sisa.push($.extend(a, await encryptPayload(pass, myPayload(token))));
        }
        draft.admins = sisa;
      } finally { busy(false); }

      if (!confirmBox('Simpan token baru untuk ' + draft.admins.length + ' admin? Admin yang passcode-nya dikosongkan akan dihapus.')) return;
      await saveFile('admins', draft, 'Ganti token GitHub', token);
      session.token = token;
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      refresh();
    }));
  }

  /* =====================================================
     Rekap Absen (superadmin)
     - Peserta = semua relawan + staff berjabatan Admin / Asisten Lapangan.
     - Semua dihitung HADIR; yang diinput hanya siapa tidak masuk di tanggal apa.
     - Tahap 1: rekap di web. Tahap 2: unggah scan daftar hadir (gambar/PDF).
     - Data (absen.enc.json) & lampiran dienkripsi dengan dataKey karena repo publik.
     ===================================================== */

  var ABSEN_STAFF = /admin|asisten\s*lapangan/i;
  var KET_ABSEN = [
    { k: 'S', label: 'Sakit', cls: 'ab-s' },
    { k: 'I', label: 'Izin', cls: 'ab-i' },
    { k: 'A', label: 'Alpa', cls: 'ab-a' },
    { k: 'C', label: 'Cuti', cls: 'ab-c' }
  ];
  var SIKLUS_ABSEN = ['', 'S', 'I', 'A', 'C'];
  var LAMPIRAN_DIR = 'data/absen-lampiran/';
  var MAX_LAMPIRAN = 50 * 1024 * 1024;   // batas aman GitHub API (file >50 MB ditolak / diperingatkan GitHub)
  var MAX_LAMPIRAN_TXT = '50 MB';

  function escA(s) { return esc(s).replace(/"/g, '&quot;'); }
  function ketAbsen(k) { return KET_ABSEN.filter(function (x) { return x.k === k; })[0] || KET_ABSEN[2]; }
  function tambahHari(iso, n) { var d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
  function seninDari(iso) { var d = parseISO(iso); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return toISO(d); }
  function rentangTgl(a, b) { var out = []; for (var t = a; t && t <= b && out.length < 31; t = tambahHari(t, 1)) out.push(t); return out; }
  function akhirPekan(iso) { var g = parseISO(iso).getDay(); return g === 0 || g === 6; }
  function hariPendek(iso) {
    var d = parseISO(iso);
    return d.toLocaleDateString('id-ID', { weekday: 'short' }) + ' ' + d.getDate();
  }
  function labelPeriode(r) {
    var a = parseISO(r.mulai), b = parseISO(r.selesai);
    if (!a || !b) return '';
    var bln = function (d) { return d.toLocaleDateString('id-ID', { month: 'short' }); };
    if (a.getFullYear() !== b.getFullYear()) return a.getDate() + ' ' + bln(a) + ' ' + a.getFullYear() + ' – ' + b.getDate() + ' ' + bln(b) + ' ' + b.getFullYear();
    if (a.getMonth() !== b.getMonth()) return a.getDate() + ' ' + bln(a) + ' – ' + b.getDate() + ' ' + bln(b) + ' ' + b.getFullYear();
    return (a.getDate() === b.getDate() ? '' : a.getDate() + '–') + b.getDate() + ' ' + bln(b) + ' ' + b.getFullYear();
  }
  function ukuranFile(n) { return n >= 1048576 ? formatAngka(n / 1048576, true) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }

  function absenData() {
    var p = store.absen.plain;
    if (!p || typeof p !== 'object') p = store.absen.plain = {};
    if (!Array.isArray(p.rekap)) p.rekap = [];
    return p;
  }
  function rekapById(id) { return absenData().rekap.filter(function (r) { return r.id === id; })[0]; }

  // Daftar peserta terbaru: staff (Admin / Asisten Lapangan) lalu relawan per tim.
  function pesertaAbsen() {
    var out = [], ada = {};
    function tambah(nama, kelompok, ket) {
      var n = String(nama || '').trim();
      if (!n || ada[norm(n)]) return;
      ada[norm(n)] = true;
      out.push({ nama: n, kelompok: kelompok, ket: ket || '' });
    }
    (store.staff.data || []).forEach(function (s) { if (ABSEN_STAFF.test(s.jabatan || '')) tambah(s.nama, 'Staff', s.jabatan); });
    (store.relawan.data || []).forEach(function (t) { (t.anggota || []).forEach(function (m) { tambah(m.nama, t.tim, m.peran); }); });
    return out;
  }

  function hitungRekap(r) {
    var hari = r.hari || [], peserta = r.peserta || [], tot = { S: 0, I: 0, A: 0, C: 0 }, per = {}, perHari = {};
    hari.forEach(function (t) { perHari[t] = 0; });
    peserta.forEach(function (p) {
      var a = (r.absen || {})[p.nama] || {}, c = { S: 0, I: 0, A: 0, C: 0, hadir: 0 };
      hari.forEach(function (t) {
        var k = a[t];
        if (k && c[k] != null) { c[k]++; tot[k]++; } else { c.hadir++; perHari[t]++; }
      });
      per[p.nama] = c;
    });
    var slot = hari.length * peserta.length, tidak = tot.S + tot.I + tot.A + tot.C;
    return { per: per, perHari: perHari, tot: tot, slot: slot, tidak: tidak, hadir: slot - tidak, persen: slot ? (slot - tidak) / slot * 100 : 100 };
  }

  function chipsKet(tot, kosong) {
    var h = KET_ABSEN.filter(function (x) { return tot[x.k]; }).map(function (x) {
      return '<span class="ab-chip ' + x.cls + '">' + x.k + ' ' + tot[x.k] + '</span>';
    }).join('');
    return h || (kosong == null ? '<span class="text-muted">—</span>' : kosong);
  }

  /* ---------- Panel utama ---------- */

  function renderAbsen($c) {
    var data = absenData(), today = todayISO(), mg = seninDari(today), jm = tambahHari(mg, 4);
    var list = data.rekap.slice().sort(function (a, b) { return a.mulai < b.mulai ? 1 : -1; });
    var ini = list.filter(function (r) { return r.mulai <= jm && r.selesai >= mg; })[0];
    var peserta = pesertaAbsen(), g = parseISO(today).getDay();
    var waktunya = g === 5 || g === 6 || g === 0;
    var adaLampiran = ini && (ini.lampiran || []).length;

    var head = panelHead('Rekap Absen',
      'Rekap Mingguan',
      '<div class="d-flex gap-2 flex-wrap"><button class="btn btn-outline-primary" data-ab="lain"><i class="fa-regular fa-calendar-plus me-1"></i>Periode Lain</button>' +
      '<button class="btn btn-primary-bgn" data-ab="' + (ini ? 'edit' : 'baru') + '"' + (ini ? ' data-id="' + esc(ini.id) + '"' : '') + '><i class="fa-solid fa-clipboard-check me-1"></i>Rekap Minggu Ini</button></div>');

    // --- Kartu 1: dua tahap minggu ini
    function langkah(no, done, judul, ket, tombol) {
      return '<li class="' + (done ? 'done' : '') + '"><span class="ab-step-no">' + (done ? '<i class="fa-solid fa-check"></i>' : no) + '</span>' +
        '<div class="ab-step-txt"><b>' + judul + '</b><small>' + ket + '</small></div>' + tombol + '</li>';
    }
    var h1 = ini ? hitungRekap(ini) : null;
    var kartuTahap = '<div class="mcard' + (waktunya && !(ini && adaLampiran) ? ' mcard-warn' : '') + '">' +
      '<div class="mcard-head"><span><i class="fa-solid fa-calendar-week me-2"></i>Minggu Ini · ' + esc(labelPeriode({ mulai: mg, selesai: jm })) + '</span>' +
      '<small class="fw-bold ' + (ini && adaLampiran ? 'text-success' : 'text-warning-emphasis') + '">' +
      (ini && adaLampiran ? 'Selesai' : waktunya ? 'Waktunya rekap!' : 'Rekap tiap Jumat') + '</small></div>' +
      '<ol class="ab-steps">' +
      langkah(1, !!ini, 'Rekap',
        ini ? esc(h1.tidak ? h1.tidak + ' hari tidak masuk · kehadiran ' + formatAngka(h1.persen, true) + '%' : 'Semua hadir penuh') : 'Input siapa yang tidak masuk',
        ini ? '<button class="btn btn-sm btn-outline-primary" data-ab="edit" data-id="' + esc(ini.id) + '"><i class="fa-solid fa-pen me-1"></i>Ubah</button>'
          : '<button class="btn btn-sm btn-primary-bgn" data-ab="baru"><i class="fa-solid fa-play me-1"></i>Mulai</button>') +
      langkah(2, !!adaLampiran, 'Upload scan daftar hadir',
        adaLampiran ? adaLampiran + ' file terlampir' : 'Gambar atau PDF yang sudah ditandatangani',
        '<button class="btn btn-sm ' + (adaLampiran ? 'btn-outline-primary' : 'btn-accent') + '" data-ab="upload"' + (ini ? ' data-id="' + esc(ini.id) + '"' : ' disabled title="Selesaikan tahap 1 dulu"') + '><i class="fa-solid fa-cloud-arrow-up me-1"></i>' + (adaLampiran ? 'Tambah' : 'Upload') + '</button>') +
      '</ol></div>';

    // --- Kartu 2: ringkasan minggu ini / cara kerja
    var kartuRingkas;
    if (ini) {
      var absenOrang = ini.peserta.map(function (p) { return { p: p, c: h1.per[p.nama] }; })
        .filter(function (x) { return x.c && x.c.hadir < ini.hari.length; })
        .sort(function (a, b) { return a.c.hadir - b.c.hadir; });
      kartuRingkas = '<div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-chart-simple me-2"></i>Kehadiran Minggu Ini</span><small class="text-muted">' + ini.hari.length + ' hari operasi</small></div>' +
        '<div class="ab-big"><span class="ab-big-num">' + formatAngka(h1.persen, true) + '%</span><div class="ab-bar"><span style="width:' + h1.persen.toFixed(1) + '%"></span></div>' +
        '<div class="ab-big-sub">' + h1.hadir + ' dari ' + h1.slot + ' kehadiran · ' + chipsKet(h1.tot, '<span class="text-success fw-bold">tanpa absen</span>') + '</div></div>' +
        (absenOrang.length ? '<ul class="ab-who">' + absenOrang.slice(0, 5).map(function (x) {
          var a = ini.absen[x.p.nama] || {};
          return '<li><span>' + esc(x.p.nama) + '</span><span>' + ini.hari.filter(function (t) { return a[t]; }).map(function (t) {
            var k = ketAbsen(a[t]); return '<span class="ab-chip ' + k.cls + '" title="' + escA(k.label) + '">' + esc(hariPendek(t)) + ' ' + k.k + '</span>';
          }).join('') + '</span></li>';
        }).join('') + (absenOrang.length > 5 ? '<li class="text-muted small">+' + (absenOrang.length - 5) + ' orang lainnya</li>' : '') + '</ul>' : '') + '</div>';
    } else {
      var grup = {};
      peserta.forEach(function (p) { grup[p.kelompok] = (grup[p.kelompok] || 0) + 1; });
      kartuRingkas = '<div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-lightbulb me-2"></i>Cara Rekap</span></div>' +
        '<ol class="ab-how"><li>Klik <b>Rekap Minggu Ini</b> — semua otomatis <b>hadir</b>.</li><li>Ketik nama yang <b>tidak masuk</b>, pilih hari &amp; keterangan, klik Tambah.</li><li>Simpan, lalu <b>upload scan</b> daftar hadir.</li></ol>' +
        '<div class="ab-grp-list">' + Object.keys(grup).map(function (k) { return '<span>' + esc(k) + ' <b>' + grup[k] + '</b></span>'; }).join('') + '</div></div>';
    }

    // --- Riwayat
    var riwayat = list.length ? '<div class="table-responsive"><table class="table ab-table align-middle mb-0"><thead><tr>' +
      '<th>Periode</th><th class="text-center">Hari</th><th>Kehadiran</th><th>Tidak Masuk</th><th>Scan Daftar Hadir</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      list.map(function (r) {
        var h = hitungRekap(r), lamp = r.lampiran || [];
        return '<tr' + (r === ini ? ' class="is-now"' : '') + '><td><b>' + esc(labelPeriode(r)) + '</b>' + (r === ini ? ' <span class="badge text-bg-primary">Minggu ini</span>' : '') +
          Object.keys(liburRekap(r)).sort().map(function (t) {
            return '<div class="small text-muted ab-note"><i class="fa-solid fa-ban me-1"></i>' + esc(hariPendek(t)) + ': ' + esc(liburRekap(r)[t] || 'tidak beroperasi') + '</div>';
          }).join('') + '</td>' +
          '<td class="text-center">' + r.hari.length + '</td>' +
          '<td><div class="ab-mini"><div class="ab-bar"><span style="width:' + h.persen.toFixed(1) + '%"></span></div><b>' + formatAngka(h.persen, true) + '%</b></div></td>' +
          '<td>' + chipsKet(h.tot) + '</td>' +
          '<td>' + (lamp.length ? lamp.map(function (m, li) {
            var pdf = /pdf/.test(m.tipe);
            return '<span class="ab-file"><button class="btn btn-link btn-sm p-0" data-ab="lihat" data-id="' + esc(r.id) + '" data-li="' + li + '" title="' + escA(m.nama + ' · ' + ukuranFile(m.ukuran)) + '">' +
              '<i class="fa-regular ' + (pdf ? 'fa-file-pdf' : 'fa-file-image') + ' me-1"></i>' + esc(m.nama.length > 22 ? m.nama.slice(0, 20) + '…' : m.nama) + '</button>' +
              '<button class="ab-x" data-ab="unduh" data-id="' + esc(r.id) + '" data-li="' + li + '" title="Unduh"><i class="fa-solid fa-download"></i></button>' +
              '<button class="ab-x" data-ab="dell" data-id="' + esc(r.id) + '" data-li="' + li + '" title="Hapus lampiran"><i class="fa-solid fa-xmark"></i></button></span>';
          }).join('') : '<span class="badge text-bg-warning">Belum upload</span>') + '</td>' +
          '<td class="text-end text-nowrap">' +
          '<button class="btn ' + (lamp.length ? 'btn-light' : 'btn-accent') + ' btn-icon" data-ab="upload" data-id="' + esc(r.id) + '" title="Upload scan"><i class="fa-solid fa-cloud-arrow-up"></i></button> ' +
          '<button class="btn btn-light btn-icon" data-ab="xls" data-id="' + esc(r.id) + '" title="Unduh Excel"><i class="fa-solid fa-file-excel"></i></button> ' +
          '<button class="btn btn-outline-primary btn-icon" data-ab="edit" data-id="' + esc(r.id) + '" title="Edit"><i class="fa-solid fa-pen"></i></button> ' +
          '<button class="btn btn-outline-danger btn-icon" data-ab="del" data-id="' + esc(r.id) + '" title="Hapus"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join('') + '</tbody></table></div>'
      : '<div class="text-center text-muted p-4"><i class="fa-regular fa-folder-open fa-2x mb-2 d-block"></i>Belum ada rekap absen.</div>';

    $c.html(head + kapasitasHtml() +
      '<div class="row g-3 mb-3"><div class="col-lg-7">' + kartuTahap + '</div><div class="col-lg-5">' + kartuRingkas + '</div></div>' +
      '<div class="card"><div class="card-header d-flex flex-wrap align-items-center gap-2"><span class="fw-bold me-auto"><i class="fa-solid fa-clock-rotate-left me-2 text-primary"></i>Riwayat Rekap</span>' +
      '<button class="btn btn-sm btn-outline-primary" data-ab="zip"' + (list.length ? '' : ' disabled') + ' title="Semua rekap + scan, untuk dipindah ke Google Drive"><i class="fa-solid fa-file-zipper me-1"></i>Unduh Semua (ZIP)</button></div>' + riwayat + '</div>');

    $c.on('click', '[data-ab]', run(async function () {
      var act = $(this).data('ab'), id = $(this).data('id'), li = +$(this).data('li');
      var r = id ? rekapById(id) : null;
      if (act === 'baru') return bukaRekap(null);
      if (act === 'lain') return bukaRekap(null, true);
      if (act === 'zip') return unduhZip('absen');
      if (!r) return;
      if (act === 'edit') return bukaRekap(r.id);
      if (act === 'upload') return bukaUpload(r.id);
      if (act === 'xls') return eksporAbsen(r);
      if (act === 'lihat') return bukaLampiran(r.lampiran[li], false);
      if (act === 'unduh') return bukaLampiran(r.lampiran[li], true);
      if (act === 'dell') return hapusLampiran(r.id, li);
      if (act === 'del') return hapusRekap(r.id);
    }));
  }

  /* ---------- Tahap 1: editor rekap ---------- */
  // 1 periode = selalu Senin–Jumat. Hari tidak beroperasi wajib diberi penyebab.

  var PENYEBAB_LIBUR = ['Tanggal merah', 'Cuti bersama', 'Libur sekolah', 'Karhutla / kabut asap', 'Banjir / bencana'];

  function liburRekap(r) {
    if (r.libur && typeof r.libur === 'object') return r.libur;
    var out = {};
    if (!Array.isArray(r.hari)) return out;   // rekap baru: semua hari beroperasi
    rentangTgl(r.mulai, r.selesai).forEach(function (t) { if ((r.hari || []).indexOf(t) < 0) out[t] = ''; });
    return out;
  }

  function bukaRekap(id, periodeLain) {
    var data = absenData(), mg = seninDari(todayISO());
    if (!id && !periodeLain) {
      var ada = data.rekap.filter(function (r) { return r.mulai <= tambahHari(mg, 4) && r.selesai >= mg; })[0];
      if (ada) id = ada.id;
    }
    var lama = id ? rekapById(id) : null;
    if (!lama && periodeLain) {
      // usulkan minggu terakhir yang belum direkap
      for (var w = 0; w < 26; w++) {
        var m = tambahHari(mg, -7 * w), f = tambahHari(m, 4);
        if (!data.rekap.some(function (r) { return r.mulai <= f && r.selesai >= m; })) { mg = m; break; }
      }
    }
    var d = lama ? clone(lama) : { id: newId('absen'), mulai: mg, peserta: pesertaAbsen(), absen: {} };
    d.mulai = seninDari(d.mulai);
    d.selesai = tambahHari(d.mulai, 4);
    if (!d.absen) d.absen = {};
    var libur = clone(liburRekap(d));        // { tanggal: penyebab }
    var pilih = {}, ket = 'I', editLibur = null;

    // Peserta berubah sejak rekap dibuat?
    var kini = pesertaAbsen(), nmKini = kini.map(function (p) { return p.nama; }), nmSnap = d.peserta.map(function (p) { return p.nama; });
    var tambahan = nmKini.filter(function (n) { return nmSnap.indexOf(n) < 0; }), hilang = nmSnap.filter(function (n) { return nmKini.indexOf(n) < 0; });

    function semuaHari() { return rentangTgl(d.mulai, d.selesai); }
    function hariAktif() { return semuaHari().filter(function (t) { return libur[t] == null; }); }
    function judul() { return (lama ? 'Edit' : 'Tahap 1 —') + ' Rekap Absen · ' + labelPeriode(d); }
    function bentrokDengan() {
      return absenData().rekap.filter(function (r) { return r.id !== d.id && r.mulai <= d.selesai && r.selesai >= d.mulai; })[0];
    }

    var html =
      (lama && (tambahan.length || hilang.length) ? '<div class="alert alert-info py-2 d-flex align-items-center gap-2 flex-wrap" id="abSyncBox"><i class="fa-solid fa-users-gear"></i>' +
        '<span class="me-auto">Data relawan/staff berubah sejak rekap ini dibuat' + (tambahan.length ? ' · <b>+' + tambahan.length + '</b> baru' : '') + (hilang.length ? ' · <b>−' + hilang.length + '</b> tidak ada lagi' : '') + '.</span>' +
        '<button type="button" class="btn btn-sm btn-primary-bgn" id="abSync">Perbarui daftar peserta</button></div>' : '') +
      '<div class="ab-sec"><div class="ab-sec-title"><span class="ab-num">1</span>Periode <small class="text-muted fw-normal ms-1">1 periode = Senin – Jumat</small></div>' +
      '<div class="ab-week"><button type="button" class="btn btn-light" data-wk="-1" title="Minggu sebelumnya"><i class="fa-solid fa-chevron-left"></i></button>' +
      '<div class="ab-week-lbl" id="abWeek"></div>' +
      '<button type="button" class="btn btn-light" data-wk="1" title="Minggu berikutnya"><i class="fa-solid fa-chevron-right"></i></button></div>' +
      '<div class="small text-danger mt-1 d-none" id="abBentrok"></div></div>' +

      '<div class="ab-sec ab-quick"><div class="ab-sec-title"><span class="ab-num">2</span>Siapa yang tidak masuk? <small class="text-muted fw-normal ms-1">Tidak diinput = hadir</small></div>' +
      '<div class="row g-2">' +
      '<div class="col-lg-4"><label class="form-label small mb-1" for="abNama">Nama <span class="text-muted fw-normal">(bisa pilih beberapa)</span></label><select class="form-select" id="abNama" multiple></select></div>' +
      '<div class="col-lg-5"><label class="form-label small mb-1">Hari</label><div class="ab-pick" id="abPick"></div></div>' +
      '<div class="col-lg-3"><label class="form-label small mb-1">Keterangan</label><div class="ab-ket" id="abKet"></div></div></div>' +
      '<div class="d-flex align-items-center gap-2 mt-2"><button type="button" class="btn btn-accent" id="abTambah"><i class="fa-solid fa-user-minus me-1"></i>Tambah</button>' +
      '<span class="small text-danger d-none" id="abErr"></span></div>' +
      '<div id="abList" class="mt-2"></div></div>' +

      '<div class="ab-sec mb-0"><div class="ab-sec-title"><span class="ab-num">3</span>Hasil rekap</div>' +
      '<div class="ab-hint"><span><i class="fa-solid fa-hand-pointer me-1"></i>Klik <b>kotak</b> untuk mengubah: ✓ → S → I → A → C</span>' +
      '<span><i class="fa-solid fa-calendar-xmark me-1"></i>Klik <b>nama hari</b> jika hari itu tidak beroperasi (tanggal merah, karhutla, dll.)</span></div>' +
      '<div id="abLiburBox"></div><div id="abMatrix"></div></div>';

    openModal({
      title: judul(),
      xl: true,
      html: html,
      submitLabel: 'Simpan Rekap',
      onMount: function ($b) {
        function setAbsen(nama, t, k) {
          if (k) (d.absen[nama] = d.absen[nama] || {})[t] = k;
          else if (d.absen[nama]) { delete d.absen[nama][t]; if (!Object.keys(d.absen[nama]).length) delete d.absen[nama]; }
        }
        function err(msg) { $b.find('#abErr').text(msg).toggleClass('d-none', !msg); }

        // --- Select2: cari nama, dikelompokkan per tim
        var $nama = $b.find('#abNama');
        function renderNama() {
          var grup = [], idx = {};
          d.peserta.forEach(function (p, i) {
            if (idx[p.kelompok] == null) { idx[p.kelompok] = grup.length; grup.push({ k: p.kelompok, o: [] }); }
            grup[idx[p.kelompok]].o.push('<option value="' + i + '">' + esc(p.nama) + '</option>');
          });
          if ($nama.data('select2')) $nama.select2('destroy');
          $nama.html(grup.map(function (g) { return '<optgroup label="' + escA(g.k) + '">' + g.o.join('') + '</optgroup>'; }).join(''));
          if (!$.fn.select2) return;   // cadangan: select biasa
          $nama.select2({
            theme: 'bootstrap-5',
            width: '100%',
            dropdownParent: $('#formModal'),
            placeholder: 'Cari nama…',
            closeOnSelect: false,
            language: { noResults: function () { return 'Nama tidak ditemukan'; } },
            templateResult: function (o) {
              if (!o.id) return o.text;
              var p = d.peserta[+o.id], n = Object.keys(d.absen[p.nama] || {}).filter(function (t) { return libur[t] == null; }).length;
              return $('<span class="ab-opt"></span>').text(o.text).append(n ? $('<small class="ab-opt-n"></small>').text(n + ' hari tidak masuk') : '');
            }
          });
        }

        function renderWeek() {
          var a = parseISO(d.mulai), z = parseISO(d.selesai);
          $b.find('#abWeek').html('<b>' + esc(a.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short' })) + '</b> – <b>' +
            esc(z.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })) + '</b>' +
            (d.mulai === seninDari(todayISO()) ? ' <span class="badge text-bg-primary ms-1">Minggu ini</span>' : ''));
          var b = bentrokDengan();
          $b.find('#abBentrok').html(b ? '<i class="fa-solid fa-triangle-exclamation me-1"></i>Minggu ini sudah punya rekap. Pilih minggu lain, atau tutup lalu edit rekap yang ada.' : '').toggleClass('d-none', !b);
          $('#formModal .modal-title').text(judul());
        }
        function renderPick() {
          var h = hariAktif();
          Object.keys(pilih).forEach(function (t) { if (h.indexOf(t) < 0) delete pilih[t]; });
          var semua = h.length && h.every(function (t) { return pilih[t]; });
          $b.find('#abPick').html(h.length ? '<button type="button" class="ab-pk ab-pk-all' + (semua ? ' on' : '') + '" data-pk="*">Semua</button>' +
            h.map(function (t) { return '<button type="button" class="ab-pk' + (pilih[t] ? ' on' : '') + '" data-pk="' + t + '">' + esc(hariPendek(t)) + '</button>'; }).join('')
            : '<span class="small text-muted">Tidak ada hari operasi.</span>');
        }
        function renderKet() {
          $b.find('#abKet').html(KET_ABSEN.map(function (x) {
            return '<button type="button" class="ab-kt ' + x.cls + (ket === x.k ? ' on' : '') + '" data-kt="' + x.k + '">' + esc(x.label) + '</button>';
          }).join(''));
        }
        function renderList() {
          var h = hariAktif(), rows = [], n = 0;
          d.peserta.forEach(function (p, i) {
            var a = d.absen[p.nama]; if (!a) return;
            var ts = h.filter(function (t) { return a[t]; });
            if (ts.length) { rows.push({ p: p, i: i, a: a, ts: ts }); n += ts.length; }
          });
          $b.find('#abList').html(rows.length
            ? '<div class="ab-list-title">Tidak masuk: <b>' + rows.length + ' orang</b> · ' + n + ' hari</div>' + rows.map(function (x) {
              return '<div class="ab-row"><span class="ab-row-nama">' + esc(x.p.nama) + ' <small>' + esc(x.p.kelompok) + '</small></span><span class="ab-row-tags">' +
                x.ts.map(function (t) {
                  var k = ketAbsen(x.a[t]);
                  return '<span class="ab-tag ' + k.cls + '">' + esc(hariPendek(t)) + ' · ' + esc(k.label) +
                    '<button type="button" class="ab-tag-x" data-n="' + x.i + '" data-t="' + t + '" aria-label="Hapus">&times;</button></span>';
                }).join('') + '</span></div>';
            }).join('')
            : '<div class="ab-empty"><i class="fa-solid fa-circle-check"></i> Belum ada yang tidak masuk — semua dihitung <b>hadir</b>.</div>');
        }
        function renderLiburBox() {
          var $box = $b.find('#abLiburBox');
          if (!editLibur) { $box.empty(); return; }
          var t = editLibur, off = libur[t] != null, x = parseISO(t);
          var tgl = x.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
          $box.html('<div class="ab-libur-box">' +
            '<div class="ab-libur-q"><i class="fa-solid fa-calendar-xmark me-2"></i>' + (off ? 'Ubah penyebab' : 'Tandai <b>' + esc(tgl) + '</b> tidak beroperasi?') + '</div>' +
            '<div class="ab-libur-presets">' + PENYEBAB_LIBUR.map(function (p) {
              return '<button type="button" class="ab-pk' + (libur[t] === p ? ' on' : '') + '" data-preset="' + escA(p) + '">' + esc(p) + '</button>';
            }).join('') + '</div>' +
            '<div class="d-flex gap-2 flex-wrap mt-2"><input type="text" class="form-control form-control-sm ab-libur-in" id="abLiburIn" maxlength="80" placeholder="Penyebab (wajib), mis. Karhutla / kabut asap" value="' + escA(libur[t] || '') + '">' +
            '<button type="button" class="btn btn-sm btn-primary-bgn" id="abLiburOk"><i class="fa-solid fa-check me-1"></i>' + (off ? 'Simpan' : 'Tandai libur') + '</button>' +
            (off ? '<button type="button" class="btn btn-sm btn-outline-success" id="abLiburBuka"><i class="fa-solid fa-rotate-left me-1"></i>Jadikan hari operasi</button>' : '') +
            '<button type="button" class="btn btn-sm btn-light" id="abLiburBatal">Batal</button></div>' +
            '<div class="small text-danger mt-1 d-none" id="abLiburErr">Penyebab wajib diisi.</div></div>');
          setTimeout(function () { $box.find('#abLiburIn').trigger('focus'); }, 50);
        }
        function renderMatrix() {
          var semua = semuaHari(), h = hariAktif(), st = hitungRekap({ hari: h, peserta: d.peserta, absen: d.absen }), grup = null;
          var offList = semua.filter(function (t) { return libur[t] != null; });
          var out = '<div class="ab-sum"><span><b>' + d.peserta.length + '</b> orang</span><span><b>' + h.length + '</b> hari operasi</span>' +
            '<span>Hadir <b>' + st.hadir + '</b>/' + st.slot + ' (' + formatAngka(st.persen, true) + '%)</span>' + chipsKet(st.tot, '') +
            offList.map(function (t) { return '<span class="ab-off-chip' + (libur[t] ? '' : ' wajib') + '"><i class="fa-solid fa-ban me-1"></i>' + esc(hariPendek(t)) + ': ' + esc(libur[t] || 'penyebab belum diisi') + '</span>'; }).join('') + '</div>';
          out += '<div class="table-responsive ab-mwrap"><table class="ab-matrix"><thead><tr><th class="ab-nm">Nama</th>' +
            semua.map(function (t) {
              var off = libur[t] != null;
              return '<th class="' + (off ? 'ab-off' : '') + (editLibur === t ? ' ab-edit' : '') + '"><button type="button" class="ab-dayhd" data-libur="' + t + '" title="' + escA(off ? 'Tidak beroperasi: ' + (libur[t] || '-') + ' (klik untuk ubah)' : 'Klik jika hari ini tidak beroperasi') + '">' +
                esc(hariPendek(t)) + (off ? '<small>' + esc(libur[t] || 'LIBUR') + '</small>' : '<small class="ab-dayhd-hint">operasi</small>') + '</button></th>';
            }).join('') + '<th>Hadir</th></tr></thead><tbody>';
          d.peserta.forEach(function (p, i) {
            if (p.kelompok !== grup) { grup = p.kelompok; out += '<tr class="ab-grp"><td colspan="' + (semua.length + 2) + '">' + esc(grup) + '</td></tr>'; }
            var a = d.absen[p.nama] || {}, c = st.per[p.nama];
            out += '<tr><td class="ab-nm">' + esc(p.nama) + (p.ket ? ' <small>' + esc(p.ket) + '</small>' : '') + '</td>' + semua.map(function (t) {
              if (libur[t] != null) return '<td class="ab-off"><span class="ab-cell ab-l">–</span></td>';
              var k = a[t] ? ketAbsen(a[t]) : null;
              return '<td><button type="button" class="ab-cell ' + (k ? k.cls : 'ab-h') + '" data-n="' + i + '" data-t="' + t + '" title="' + escA(hariPendek(t) + ': ' + (k ? k.label : 'Hadir')) + '">' + (k ? k.k : '✓') + '</button></td>';
            }).join('') + '<td class="ab-tot' + (c.hadir < h.length ? ' kurang' : '') + '">' + c.hadir + '/' + h.length + '</td></tr>';
          });
          out += '</tbody><tfoot><tr><td class="ab-nm">Hadir per hari</td>' + semua.map(function (t) {
            return libur[t] != null ? '<td class="ab-off">–</td>' : '<td>' + st.perHari[t] + '</td>';
          }).join('') + '<td></td></tr></tfoot></table></div>';
          $b.find('#abMatrix').html(out);
        }
        function renderSemua() { renderWeek(); renderPick(); renderList(); renderLiburBox(); renderMatrix(); }

        function tambah() {
          err('');
          var idx = ($nama.val() || []).map(Number);
          if (!idx.length) { err('Pilih nama dulu.'); if ($nama.data('select2')) $nama.select2('open'); return; }
          var ts = Object.keys(pilih).filter(function (t) { return pilih[t]; });
          if (!ts.length) { err('Pilih minimal satu hari.'); return; }
          idx.forEach(function (i) { ts.forEach(function (t) { setAbsen(d.peserta[i].nama, t, ket); }); });
          pilih = {};
          $nama.val(null).trigger('change');
          renderPick(); renderList(); renderMatrix();
        }
        function simpanLibur(buka) {
          var t = editLibur;
          if (buka) delete libur[t];
          else {
            var v = $b.find('#abLiburIn').val().trim();
            if (!v) { $b.find('#abLiburErr').removeClass('d-none'); $b.find('#abLiburIn').trigger('focus'); return; }
            libur[t] = v;
          }
          editLibur = null;
          renderSemua();
        }
        function geserMinggu(n) {
          var delta = 7 * n, geser = function (obj) {
            var o = {}; Object.keys(obj).forEach(function (t) { o[tambahHari(t, delta)] = obj[t]; }); return o;
          };
          d.mulai = tambahHari(d.mulai, delta); d.selesai = tambahHari(d.mulai, 4);
          Object.keys(d.absen).forEach(function (nm) { d.absen[nm] = geser(d.absen[nm]); });
          libur = geser(libur); pilih = {}; editLibur = null;
          renderSemua();
        }

        renderNama(); renderKet(); renderSemua();

        $b.on('click', '[data-wk]', function () { geserMinggu(+$(this).data('wk')); })
          .on('click', '.ab-pk[data-pk]', function () {
            var t = $(this).data('pk'), h = hariAktif();
            if (t === '*') { var on = !h.every(function (x) { return pilih[x]; }); h.forEach(function (x) { pilih[x] = on; }); }
            else pilih[t] = !pilih[t];
            err(''); renderPick();
          })
          .on('click', '.ab-kt', function () { ket = $(this).data('kt'); renderKet(); })
          .on('click', '#abTambah', tambah)
          .on('click', '.ab-tag-x', function () { setAbsen(d.peserta[+$(this).data('n')].nama, $(this).data('t'), ''); renderList(); renderMatrix(); })
          .on('click', '.ab-cell[data-n]', function () {
            var nama = d.peserta[+$(this).data('n')].nama, t = $(this).data('t'), k = (d.absen[nama] || {})[t] || '';
            setAbsen(nama, t, SIKLUS_ABSEN[(SIKLUS_ABSEN.indexOf(k) + 1) % SIKLUS_ABSEN.length]);
            renderList(); renderMatrix();
          })
          .on('click', '.ab-dayhd', function () {
            var t = $(this).data('libur');
            editLibur = editLibur === t ? null : t;
            renderLiburBox(); renderMatrix();
          })
          .on('click', '[data-preset]', function () { $b.find('#abLiburIn').val($(this).data('preset')); simpanLibur(false); })
          .on('click', '#abLiburOk', function () { simpanLibur(false); })
          .on('click', '#abLiburBuka', function () { simpanLibur(true); })
          .on('click', '#abLiburBatal', function () { editLibur = null; renderLiburBox(); renderMatrix(); })
          .on('keydown', '#abLiburIn', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); simpanLibur(false); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editLibur = null; renderLiburBox(); renderMatrix(); }
          })
          .on('click', '#abSync', function () {
            var nmBaru = pesertaAbsen().map(function (p) { return p.nama; });
            d.peserta = pesertaAbsen().concat(d.peserta.filter(function (p) { return nmBaru.indexOf(p.nama) < 0 && d.absen[p.nama]; }));
            $b.find('#abSyncBox').remove();
            renderNama(); renderSemua();
          });
        $('#formModal').one('hidden.bs.modal', function () { if ($nama.data('select2')) $nama.select2('destroy'); });
      },
      onSubmit: async function () {
        var h = hariAktif(), semua = absenData();
        var tanpaSebab = semuaHari().filter(function (t) { return libur[t] != null && !String(libur[t]).trim(); });
        if (tanpaSebab.length) throw new Error('Isi penyebab tidak beroperasi untuk: ' + tanpaSebab.map(hariPendek).join(', ') + ' (klik nama harinya di tabel).');
        var bentrok = bentrokDengan();
        if (bentrok) throw new Error('Minggu ' + labelPeriode(bentrok) + ' sudah punya rekap. Edit rekap itu saja.');
        var bersih = {};
        d.peserta.forEach(function (p) {
          var a = d.absen[p.nama], o = {};
          if (!a) return;
          h.forEach(function (t) { if (a[t]) o[t] = a[t]; });
          if (Object.keys(o).length) bersih[p.nama] = o;
        });
        var lb = {};
        semuaHari().forEach(function (t) { if (libur[t] != null) lb[t] = String(libur[t]).trim(); });
        var kini = lama ? rekapById(lama.id) : null, cap = { oleh: session.nama, waktu: new Date().toISOString() };
        var r = {
          id: d.id, mulai: d.mulai, selesai: d.selesai, hari: h, libur: lb, peserta: d.peserta, absen: bersih,
          lampiran: (kini && kini.lampiran) || [],
          dibuat: (kini && kini.dibuat) || cap, diperbarui: cap
        };
        var draft = clone(semua), ix = -1;
        draft.rekap.forEach(function (x, i) { if (x.id === r.id) ix = i; });
        if (ix >= 0) draft.rekap[ix] = r; else draft.rekap.push(r);
        draft.rekap.sort(function (a, b) { return a.mulai < b.mulai ? 1 : -1; });
        await saveEnc('absen', draft, (lama ? 'Edit' : 'Buat') + ' rekap absen ' + labelPeriode(r), 'Rekap absen');
        modal.hide(); refresh();
        if (!r.lampiran.length) toast('Tahap 1 selesai. Lanjutkan tahap 2: upload scan daftar hadir.');
      }
    });
  }

  /* ---------- Tahap 2: lampiran scan (terenkripsi) ---------- */

  async function encryptBytes(bytes) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, await dataKeyObj(), bytes));
    var out = new Uint8Array(12 + ct.length);
    out.set(iv); out.set(ct, 12);
    return out;
  }

  async function decryptBytes(buf) {
    var b = new Uint8Array(buf);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await dataKeyObj(), b.subarray(12)));
  }

  async function ghRaw(path) {
    var res = await fetch(apiUrl(path) + '?ref=' + CONFIG.branch, {
      cache: 'no-store',
      headers: { 'Authorization': 'Bearer ' + session.token, 'Accept': 'application/vnd.github.raw', 'X-GitHub-Api-Version': '2022-11-28' }
    });
    if (!res.ok) throw new Error(res.status === 404 ? 'File lampiran tidak ditemukan (mungkin baru diunggah, coba lagi sebentar).' : 'Gagal mengambil lampiran (' + res.status + ').');
    return res.arrayBuffer();
  }

  function jenisLampiran(f) {
    if (/^image\//.test(f.type)) return 'gambar';
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return 'pdf';
    return '';
  }

  /* ---------- Kompres lampiran ----------
     - Gambar: dikecilkan ke sisi terpanjang 2000 px, JPEG 0.8.
     - PDF: tiap halaman digambar ulang jadi JPEG (±170 dpi) lalu disatukan lagi
       jadi PDF (pdf.js + jsPDF). Cocok untuk hasil scan; teks jadi tidak bisa
       di-copy. Jika hasilnya tidak lebih kecil, file asli yang dipakai. */
  var PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  var PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  var JSZIP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
  var KOMPRES_MIN = 700 * 1024;          // file lebih kecil dari ini tidak dikompres
  var KOMPRES_MAX_INPUT = 300 * 1048576; // file asli maksimal (sebelum dikompres)
  var PDF_PX = 2000, PDF_JPG = 0.7;

  async function kompresPdf(bytes, progres) {
    var pdfjs = await loadScript(PDFJS_URL, 'pdfjsLib', 'PDF');
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    var jsp = await loadScript(JSPDF_URL, 'jspdf', 'PDF');
    var pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise, doc = null;
    for (var p = 1; p <= pdf.numPages; p++) {
      if (progres) progres(p, pdf.numPages);
      var page = await pdf.getPage(p), vp1 = page.getViewport({ scale: 1 });
      var vp = page.getViewport({ scale: Math.min(3, PDF_PX / Math.max(vp1.width, vp1.height)) });
      var c = document.createElement('canvas'), ctx = c.getContext('2d');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      var jpg = c.toDataURL('image/jpeg', PDF_JPG), w = vp1.width, h = vp1.height, o = w > h ? 'l' : 'p';
      if (!doc) doc = new jsp.jsPDF({ orientation: o, unit: 'pt', format: [w, h], compress: true });
      else doc.addPage([w, h], o);
      doc.addImage(jpg, 'JPEG', 0, 0, w, h, undefined, 'FAST');
      page.cleanup(); c.width = c.height = 0;
    }
    await pdf.destroy();
    return new Uint8Array(doc.output('arraybuffer'));
  }

  // Siapkan file untuk diunggah. kompres = true → gambar & PDF dikecilkan.
  async function siapkanLampiran(f, kompres, progres) {
    var j = jenisLampiran(f), asli = new Uint8Array(await f.arrayBuffer());
    var out = { bytes: asli, tipe: f.type || 'application/pdf', nama: f.name, asli: asli.length };
    if (j === 'gambar' && f.type !== 'image/gif' && (f.size > (kompres ? KOMPRES_MIN : 1.5 * 1048576))) {
      var url = await resizeImage(f, kompres ? 2000 : 2400);
      var b = b64ToBytes(url.split(',')[1]);
      if (b.length < asli.length) { out.bytes = b; out.tipe = 'image/jpeg'; out.nama = f.name.replace(/\.[^.]+$/, '') + '.jpg'; }
    } else if (j === 'pdf' && kompres && f.size > KOMPRES_MIN) {
      try {
        var k = await kompresPdf(asli, progres);
        if (k.length < asli.length * 0.9) { out.bytes = k; out.tipe = 'application/pdf'; }
      } catch (e) {
        if (asli.length > MAX_LAMPIRAN) throw new Error(f.name + ': gagal dikompres (' + e.message + ').');
        // PDF kecil yang gagal dikompres (mis. terkunci password) diunggah apa adanya
      }
    }
    return out;
  }

  /* ---------- Kapasitas penyimpanan ----------
     Situs GitHub Pages maksimal ±1 GB. Hampir seluruh isi repo adalah lampiran
     terenkripsi, jadi kapasitas dihitung dari total lampiran absen + distribusi
     yang masih tersimpan. Menghapus lampiran (setelah dipindah ke Drive)
     mengosongkan kapasitas ini. */
  var BATAS_SITUS = 1024 * 1048576, CADANGAN_SITUS = 5 * 1048576;

  function semuaLampiran() {
    var out = [];
    [['absen', 'rekap'], ['distribusi', 'rekap']].forEach(function (k) {
      var p = store[k[0]] && store[k[0]].plain;
      ((p && p[k[1]]) || []).forEach(function (r) { (r.lampiran || []).forEach(function (m) { out.push(m); }); });
    });
    return out;
  }
  function kapasitas() {
    var pakai = semuaLampiran().reduce(function (s, m) { return s + (m.ukuran || 0) + 28; }, 0) + CADANGAN_SITUS;
    return { pakai: pakai, batas: BATAS_SITUS, persen: Math.min(100, pakai / BATAS_SITUS * 100) };
  }
  // Kartu kapasitas: selalu tampil ringkas; jadi peringatan mulai 70%.
  function kapasitasHtml() {
    var k = kapasitas(), lvl = k.persen >= 90 ? 'danger' : k.persen >= 70 ? 'warn' : 'ok';
    return '<div class="stor stor-' + lvl + '"><div class="stor-top"><span><i class="fa-solid fa-hard-drive me-1"></i>Penyimpanan lampiran: <b>' + ukuranFile(k.pakai) + '</b> dari ' + ukuranFile(k.batas) +
      ' (' + formatAngka(k.persen, true) + '%)</span>' +
      (lvl === 'ok' ? '' : '<b class="stor-msg">' + (lvl === 'danger' ? 'Hampir penuh! ' : 'Mulai penuh. ') + 'Unduh semua (ZIP), pindahkan ke Google Drive, lalu hapus lampiran lama.</b>') +
      '</div><div class="stor-bar"><span style="width:' + k.persen.toFixed(1) + '%"></span></div></div>';
  }
  function cekKapasitas(tambah) {
    var k = kapasitas();
    if (k.pakai + tambah > k.batas) throw new Error('Penyimpanan penuh (' + ukuranFile(k.pakai) + ' dari ' + ukuranFile(k.batas) + '). Unduh semua lampiran (ZIP), pindahkan ke Google Drive, lalu hapus lampiran lama dulu.');
  }

  function bukaUpload(id) {
    var r = rekapById(id);
    if (!r) return;
    modalLampiran({
      title: 'Tahap 2 — Upload Scan · ' + labelPeriode(r),
      intro: 'Unggah scan / foto daftar hadir yang sudah ditandatangani.',
      ada: r.lampiran || [],
      dir: LAMPIRAN_DIR + r.id + '/',
      pesan: 'Lampiran absen ' + labelPeriode(r),
      simpan: async function (baru) {
        var draft = clone(absenData()), rr = draft.rekap.filter(function (x) { return x.id === r.id; })[0];
        rr.lampiran = (rr.lampiran || []).concat(baru);
        await saveEnc('absen', draft, 'Lampiran absen ' + labelPeriode(r), 'Rekap absen');
      }
    });
  }

  // Modal unggah lampiran terenkripsi (dipakai Rekap Absen & Rekap Distribusi).
  // o: { title, intro, ada: [lampiran], dir (diakhiri "/"), pesan (commit), simpan: async function (baru) }
  function modalLampiran(o) {
    var lamp = o.ada || [];
    openModal({
      title: o.title,
      html: '<p class="text-muted mb-3">' + o.intro + ' Bisa <b>gambar (JPG/PNG)</b> atau <b>PDF</b>, boleh beberapa file sekaligus (maks ' + MAX_LAMPIRAN_TXT + ' per file). ' +
        'File <b>dienkripsi</b> sebelum diunggah, hanya bisa dibuka lewat admin panel.</p>' +
        kapasitasHtml() +
        (lamp.length ? '<div class="small mb-2"><b>Sudah terlampir:</b> ' + lamp.map(function (m) { return esc(m.nama); }).join(', ') + '</div>' : '') +
        '<label class="ab-drop" for="abFile"><i class="fa-solid fa-cloud-arrow-up"></i><b>Pilih file</b><span>atau seret file ke sini</span>' +
        '<input type="file" id="abFile" multiple accept="image/*,application/pdf,.pdf"></label>' +
        '<div class="form-check mt-2"><input class="form-check-input" type="checkbox" id="abKompres" checked>' +
        '<label class="form-check-label" for="abKompres"><b>Kompres otomatis</b> <span class="text-muted small">(disarankan — PDF scan 20 MB biasanya jadi 1–3 MB, tetap jelas dibaca)</span></label></div>' +
        '<ul class="ab-files" id="abFiles"></ul>',
      submitLabel: 'Unggah',
      submitIcon: 'fa-cloud-arrow-up',
      onMount: function ($b) {
        function daftar() {
          var kp = $b.find('#abKompres').prop('checked'), files = $b.find('#abFile')[0].files || [];
          $b.find('#abFiles').html(Array.prototype.map.call(files, function (f) {
            var j = jenisLampiran(f), batas = kp ? KOMPRES_MAX_INPUT : MAX_LAMPIRAN;
            var salah = !j ? 'Bukan gambar/PDF' : j === 'pdf' && f.size > batas ? 'Terlalu besar (maks ' + ukuranFile(batas) + ')' : '';
            var info = !salah && kp && f.size > KOMPRES_MIN ? ' · akan dikompres' : '';
            return '<li class="' + (salah ? 'bad' : '') + '"><i class="fa-regular ' + (j === 'pdf' ? 'fa-file-pdf' : 'fa-file-image') + '"></i><span>' + esc(f.name) + '</span><small>' + ukuranFile(f.size) + (salah ? ' · ' + salah : info) + '</small></li>';
          }).join(''));
        }
        $b.on('change', '#abFile, #abKompres', daftar);
        var $d = $b.find('.ab-drop');
        $d.on('dragover', function (e) { e.preventDefault(); $d.addClass('over'); })
          .on('dragleave drop', function () { $d.removeClass('over'); })
          .on('drop', function (e) {
            e.preventDefault();
            var inp = $b.find('#abFile')[0];
            inp.files = e.originalEvent.dataTransfer.files;
            $(inp).trigger('change');
          });
      },
      onSubmit: async function () {
        var files = Array.prototype.slice.call($('#abFile')[0].files || []), kp = $('#abKompres').prop('checked');
        if (!files.length) throw new Error('Pilih file scan dulu.');
        files.forEach(function (f) {
          if (!jenisLampiran(f)) throw new Error(f.name + ': hanya gambar atau PDF.');
          if (jenisLampiran(f) === 'pdf' && f.size > (kp ? KOMPRES_MAX_INPUT : MAX_LAMPIRAN)) throw new Error(f.name + ': lebih dari ' + ukuranFile(kp ? KOMPRES_MAX_INPUT : MAX_LAMPIRAN) + '.');
        });
        var baru = [], gagal = null, asli = 0, jadi = 0;
        try {
          for (var i = 0; i < files.length; i++) {
            var ke = files.length > 1 ? ' (' + (i + 1) + '/' + files.length + ')' : '';
            busy(true, (kp ? 'Mengompres' : 'Menyiapkan') + ' ' + files[i].name + ke + '…');
            var s = await siapkanLampiran(files[i], kp, function (p, n) { busy(true, 'Mengompres ' + files[i].name + ke + ' — halaman ' + p + ' dari ' + n + '…'); });
            if (s.bytes.length > MAX_LAMPIRAN) throw new Error(files[i].name + ': masih ' + ukuranFile(s.bytes.length) + ' (maks ' + MAX_LAMPIRAN_TXT + ').' + (kp ? '' : ' Coba nyalakan Kompres otomatis.'));
            cekKapasitas(s.bytes.length);
            busy(true, 'Mengunggah ' + files[i].name + ke + ' · ' + ukuranFile(s.bytes.length) + '…');
            asli += s.asli; jadi += s.bytes.length;
            var path = o.dir + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.bin';
            var res = await gh('PUT', path, {
              message: o.pesan + ' — oleh ' + session.nama,
              content: bytesToB64(await encryptBytes(s.bytes)),
              branch: CONFIG.branch
            });
            baru.push({ nama: s.nama, tipe: s.tipe, ukuran: s.bytes.length, path: path, sha: res.content.sha, diunggah: new Date().toISOString(), oleh: session.nama });
          }
        } catch (e) { gagal = e; }
        finally { busy(false); }
        if (baru.length) await o.simpan(baru);
        if (gagal) { if (baru.length) refresh(); throw new Error((baru.length ? baru.length + ' file berhasil, sisanya gagal: ' : '') + gagal.message); }
        modal.hide(); refresh();
        if (jadi < asli) toast(baru.length + ' file terunggah. Ukuran ' + ukuranFile(asli) + ' → ' + ukuranFile(jadi) + ' (hemat ' + Math.round((1 - jadi / asli) * 100) + '%).');
      }
    });
  }

  async function bukaLampiran(m, unduh) {
    if (!m) return;
    var w = unduh ? null : window.open('', '_blank');
    if (w) w.document.write('<p style="font-family:sans-serif;padding:20px">Membuka lampiran…</p>');
    busy(true, 'Membuka lampiran…');
    try {
      var bytes = await decryptBytes(await ghRaw(m.path));
      var url = URL.createObjectURL(new Blob([bytes], { type: m.tipe }));
      if (w) w.location.href = url;
      else {
        var a = document.createElement('a');
        a.href = url; a.download = m.nama;
        document.body.appendChild(a); a.click(); a.remove();
      }
      setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    } catch (e) {
      if (w) w.close();
      throw e;
    } finally { busy(false); }
  }

  async function hapusFileRepo(m, pesan) {
    try { await gh('DELETE', m.path, { message: pesan + ' — oleh ' + session.nama, sha: m.sha, branch: CONFIG.branch }); }
    catch (e) { if (e.status !== 404) throw e; }
  }

  async function hapusLampiran(id, li) {
    var r = rekapById(id), m = r && r.lampiran[li];
    if (!m || !confirmBox('Hapus lampiran "' + m.nama + '"?')) return;
    busy(true, 'Menghapus lampiran…');
    try { await hapusFileRepo(m, 'Hapus lampiran absen ' + labelPeriode(r)); } finally { busy(false); }
    var draft = clone(absenData()), rr = draft.rekap.filter(function (x) { return x.id === id; })[0];
    rr.lampiran = rr.lampiran.filter(function (x) { return x.path !== m.path; });
    await saveEnc('absen', draft, 'Hapus lampiran absen ' + labelPeriode(r), 'Rekap absen');
    refresh();
  }

  async function hapusRekap(id) {
    var r = rekapById(id);
    var lamp = r.lampiran || [];
    if (!confirmBox('Hapus rekap absen ' + labelPeriode(r) + (lamp.length ? ' beserta ' + lamp.length + ' lampiran scan' : '') + '?')) return;
    busy(true, 'Menghapus lampiran…');
    try {
      for (var i = 0; i < lamp.length; i++) await hapusFileRepo(lamp[i], 'Hapus lampiran absen ' + labelPeriode(r));
    } finally { busy(false); }
    var draft = clone(absenData());
    draft.rekap = draft.rekap.filter(function (x) { return x.id !== id; });
    await saveEnc('absen', draft, 'Hapus rekap absen ' + labelPeriode(r), 'Rekap absen');
    refresh();
  }

  async function eksporAbsen(r, bukuSaja) {
    var X = await loadXLSX(), h = hitungRekap(r), nh = r.hari.length;
    var nama = (store.profil && store.profil.data && store.profil.data.nama) || 'SPPG Kemantan Agung';
    var lb = liburRekap(r), semua = rentangTgl(r.mulai, r.selesai);
    var head = ['No', 'Nama', 'Kelompok'].concat(semua.map(function (t) { return formatTanggal(t, true); }))
      .concat(['Hadir', 'Sakit', 'Izin', 'Alpa', 'Cuti', '% Hadir']);
    var rows = r.peserta.map(function (p, i) {
      var a = (r.absen || {})[p.nama] || {}, c = h.per[p.nama];
      return [i + 1, p.nama, p.kelompok].concat(semua.map(function (t) { return lb[t] != null ? 'Libur' : a[t] || 'H'; }))
        .concat([c.hadir, c.S, c.I, c.A, c.C, nh ? Math.round(c.hadir / nh * 1000) / 10 : 100]);
    });
    var aoa = [
      ['Rekap Absen Relawan — ' + nama],
      ['Periode: ' + formatTanggal(r.mulai) + ' s.d. ' + formatTanggal(r.selesai)],
      ['Keterangan: H = Hadir, S = Sakit, I = Izin, A = Alpa (tanpa keterangan), C = Cuti'],
      [],
      head
    ].concat(rows).concat([
      [],
      ['', 'Hadir per hari', ''].concat(semua.map(function (t) { return lb[t] != null ? '-' : h.perHari[t]; })).concat([h.hadir, h.tot.S, h.tot.I, h.tot.A, h.tot.C, Math.round(h.persen * 10) / 10])
    ]);
    var off = Object.keys(lb).sort();
    if (off.length) {
      aoa.push([], ['Tidak beroperasi:']);
      off.forEach(function (t) { aoa.push(['', formatTanggal(t) + ' — ' + (lb[t] || '-')]); });
    }
    var ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 5 }, { wch: 30 }, { wch: 18 }].concat(semua.map(function () { return { wch: 11 }; })).concat([{ wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 9 }]);
    var wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'Rekap Absen');
    if (bukuSaja) return wb;
    X.writeFile(wb, 'rekap-absen-' + r.mulai + '_' + r.selesai + '.xlsx');
  }

  /* =====================================================
     Rekap Distribusi (superadmin) — harian, biasanya sore
     - Normalnya SEMUA sekolah & 3B menerima porsi sesuai penerima.json.
     - Pengecualian:
       1. Hari libur (tanggal merah, dll.) → seluruh distribusi tidak ada.
       2. Jadwal per lembaga: PAUD/KB/TK bawaan Senin–Kamis (Jumat libur);
          sebagian juga libur Kamis → diatur di "Jadwal Lembaga".
       3. Perubahan harian: jumlah berubah (mis. kelas 12 libur) atau
          lembaga tidak dikirim hari itu.
     - Yang diinput hanya pengecualiannya; sisanya otomatis.
     - Tahap 1: rekap di web. Tahap 2: unggah bukti (tanda terima / BAST).
     - Data (distribusi.enc.json) & lampiran dienkripsi dengan dataKey.
     ===================================================== */

  var DS_DIR = 'data/distribusi-lampiran/';
  var DS_KET_UBAH = ['Kelas 12 libur', 'Sebagian kelas libur', 'Ujian sekolah', 'Siswa pulang cepat', 'Penambahan siswa'];
  var DS_KET_BATAL = ['Libur sekolah', 'Kegiatan sekolah', 'Tidak ada jadwal posyandu', 'Sekolah tutup'];
  var HARI_KERJA = [1, 2, 3, 4, 5];
  var dsBulan = null;   // 'YYYY-MM' bulan yang tampil di riwayat

  function distData() {
    var p = store.distribusi.plain;
    if (!p || typeof p !== 'object') p = store.distribusi.plain = {};
    if (!Array.isArray(p.rekap)) p.rekap = [];
    if (!p.jadwal || typeof p.jadwal !== 'object') p.jadwal = {};
    return p;
  }
  function dsById(id) { return distData().rekap.filter(function (r) { return r.id === id; })[0]; }
  function dsByTanggal(t) { return distData().rekap.filter(function (r) { return r.tanggal === t; })[0]; }
  function hariKerja(iso) { var g = parseISO(iso).getDay(); return g >= 1 && g <= 5; }
  function geserHariKerja(iso, n) {
    var t = tambahHari(iso, n);
    while (!hariKerja(t)) t = tambahHari(t, n);
    return t;
  }
  function geserBulan(ym, n) { var d = parseISO(ym + '-01'); d.setMonth(d.getMonth() + n); return toISO(d).slice(0, 7); }
  function labelBulan(ym) { return parseISO(ym + '-01').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }); }

  // Jadwal hari distribusi per lembaga (0=Minggu … 6=Sabtu). Hanya yang beda dari bawaan yang disimpan.
  function jadwalBawaan(jenis) { return jenis === 'PAUD/KB/TK' ? [1, 2, 3, 4] : HARI_KERJA.slice(); }
  function jadwalLembaga(l, jadwal) {
    var j = (jadwal || distData().jadwal)[l.id];
    return Array.isArray(j) ? j : jadwalBawaan(l.jenis);
  }
  function terjadwal(l, iso) { return jadwalLembaga(l).indexOf(parseISO(iso).getDay()) >= 0; }

  // Daftar lembaga terbaru, urut per jenis lalu sesuai urutan di penerima.json.
  function lembagaDist() {
    return (store.penerima.data || []).map(function (p, i) {
      return { id: p.id, nama: p.nama, jenis: p.jenis, nk: +p.porsi_kecil || 0, nb: +p.porsi_besar || 0, i: i };
    }).sort(function (a, b) {
      var x = JENIS_PENERIMA.indexOf(a.jenis), y = JENIS_PENERIMA.indexOf(b.jenis);
      return ((x < 0 ? 99 : x) - (y < 0 ? 99 : y)) || a.i - b.i;
    });
  }
  function barisDari(l, t) {
    var kirim = terjadwal(l, t);
    return { id: l.id, nama: l.nama, jenis: l.jenis, nk: l.nk, nb: l.nb, k: kirim ? l.nk : 0, b: kirim ? l.nb : 0, st: kirim ? 'kirim' : 'jadwal', ket: '' };
  }
  function barisBaru(t) { return lembagaDist().map(function (l) { return barisDari(l, t); }); }

  function dsBerubah(x) { return x.st === 'kirim' && (x.k !== x.nk || x.b !== x.nb); }
  function dsCatatan(x) { return x.st === 'batal' || dsBerubah(x); }

  // st: kirim | jadwal (libur sesuai jadwal lembaga) | batal (tidak dikirim hari itu)
  function hitungDist(r) {
    var o = { kirim: 0, terjadwal: 0, k: 0, b: 0, nk: 0, nb: 0, ubah: 0, batal: 0, jadwal: 0, perJenis: {} };
    if (!r.libur) (r.baris || []).forEach(function (x) {
      if (x.st === 'jadwal') { o.jadwal++; return; }
      o.terjadwal++; o.nk += x.nk; o.nb += x.nb;
      if (x.st === 'batal') { o.batal++; return; }
      var j = o.perJenis[x.jenis] = o.perJenis[x.jenis] || { n: 0, k: 0, b: 0 };
      o.kirim++; o.k += x.k; o.b += x.b; j.n++; j.k += x.k; j.b += x.b;
      if (dsBerubah(x)) o.ubah++;
    });
    o.total = o.k + o.b; o.normal = o.nk + o.nb; o.selisih = o.total - o.normal;
    return o;
  }

  function dsSelisih(n) { return n ? '<span class="ds-sel ' + (n < 0 ? 'min' : 'plus') + '">' + (n > 0 ? '+' : '−') + formatAngka(Math.abs(n)) + '</span>' : ''; }
  function dsChips(h, kosong) {
    var out = (h.ubah ? '<span class="ds-chip ds-c-ubah"><i class="fa-solid fa-pen me-1"></i>' + h.ubah + ' berubah</span>' : '') +
      (h.batal ? '<span class="ds-chip ds-c-batal"><i class="fa-solid fa-xmark me-1"></i>' + h.batal + ' tidak dikirim</span>' : '');
    return out || (kosong == null ? '<span class="text-muted small">Sesuai normal</span>' : kosong);
  }
  function dsRingkasBaris(x) {
    return x.st === 'batal' ? 'tidak dikirim' : formatAngka(x.k + x.b) + ' PM (normal ' + formatAngka(x.nk + x.nb) + ')';
  }

  /* ---------- Panel utama ---------- */

  function renderDistribusi($c) {
    var data = distData(), today = todayISO(), ini = dsByTanggal(today), kerja = hariKerja(today);
    var adaL = ini && (ini.lampiran || []).length;
    if (!dsBulan) dsBulan = today.slice(0, 7);

    var head = panelHead('Rekap Distribusi', 'Rekap harian — diisi sore setelah distribusi ke sekolah &amp; 3B.',
      '<div class="d-flex gap-2 flex-wrap">' +
      '<button class="btn btn-outline-primary" data-ds="jadwal"><i class="fa-solid fa-calendar-days me-1"></i>Jadwal Lembaga</button>' +
      '<button class="btn btn-outline-primary" data-ds="lain"><i class="fa-regular fa-calendar-plus me-1"></i>Tanggal Lain</button>' +
      '<button class="btn btn-primary-bgn" data-ds="tgl" data-t="' + today + '"><i class="fa-solid fa-truck-ramp-box me-1"></i>Rekap Hari Ini</button></div>');

    // --- Kartu 1: dua tahap hari ini
    function langkah(no, done, judul, ket, tombol) {
      return '<li class="' + (done ? 'done' : '') + '"><span class="ab-step-no">' + (done ? '<i class="fa-solid fa-check"></i>' : no) + '</span>' +
        '<div class="ab-step-txt"><b>' + judul + '</b><small>' + ket + '</small></div>' + tombol + '</li>';
    }
    var h1 = ini ? hitungDist(ini) : null, sore = new Date().getHours() >= 13;
    var status = ini ? (ini.libur ? 'Libur' : adaL ? 'Selesai' : 'Tinggal upload bukti') : !kerja ? 'Akhir pekan' : sore ? 'Waktunya rekap!' : 'Rekap sore ini';
    var kartuTahap = '<div class="mcard' + (kerja && sore && !(ini && (ini.libur || adaL)) ? ' mcard-warn' : '') + '">' +
      '<div class="mcard-head"><span><i class="fa-solid fa-truck-fast me-2"></i>Hari Ini · ' + esc(formatTanggal(today)) + '</span>' +
      '<small class="fw-bold ' + (ini && (ini.libur || adaL) ? 'text-success' : 'text-warning-emphasis') + '">' + status + '</small></div>';
    if (!kerja && !ini) {
      kartuTahap += '<div class="mcard-empty"><i class="fa-solid fa-mug-hot"></i><div>Hari ini <b>' + esc(HARI[parseISO(today).getDay()]) + '</b>, biasanya tidak ada distribusi.' +
        '<div class="mt-2"><button class="btn btn-sm btn-outline-primary" data-ds="tgl" data-t="' + today + '">Tetap rekap hari ini</button></div></div></div></div>';
    } else {
      kartuTahap += '<ol class="ab-steps">' +
        langkah(1, !!ini, 'Rekap distribusi',
          ini ? (ini.libur ? 'Tidak ada distribusi: ' + esc(ini.libur) : h1.kirim + ' lembaga · <strong>' + formatAngka(h1.total) + ' PM</strong>' + (h1.ubah + h1.batal ? ' · ' + (h1.ubah + h1.batal) + ' perubahan' : ' · sesuai normal'))
            : 'Sudah terisi otomatis sesuai jadwal — tinggal cek perubahan',
          ini ? '<button class="btn btn-sm btn-outline-primary" data-ds="tgl" data-t="' + today + '"><i class="fa-solid fa-pen me-1"></i>Ubah</button>'
            : '<button class="btn btn-sm btn-primary-bgn" data-ds="tgl" data-t="' + today + '"><i class="fa-solid fa-play me-1"></i>Mulai</button>') +
        (ini && ini.libur ? langkah(2, true, 'Upload bukti distribusi', 'Tidak perlu (libur)', '')
          : langkah(2, !!adaL, 'Upload bukti distribusi',
            adaL ? adaL + ' file terlampir' : 'Foto/scan tanda terima atau BAST (gambar / PDF)',
            '<button class="btn btn-sm ' + (adaL ? 'btn-outline-primary' : 'btn-accent') + '" data-ds="upload"' + (ini ? ' data-id="' + esc(ini.id) + '"' : ' disabled title="Selesaikan tahap 1 dulu"') + '><i class="fa-solid fa-cloud-arrow-up me-1"></i>' + (adaL ? 'Tambah' : 'Upload') + '</button>')) +
        '</ol></div>';
    }

    // --- Kartu 2: ringkasan hari ini (atau perkiraan sesuai jadwal)
    var kartuRingkas;
    if (ini && !ini.libur) {
      var catat = ini.baris.filter(dsCatatan);
      kartuRingkas = '<div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-chart-simple me-2"></i>Distribusi Hari Ini</span><small class="text-muted">' + h1.kirim + ' lembaga</small></div>' +
        '<div class="ab-big"><span class="ab-big-num">' + formatAngka(h1.total) + '</span> <span class="text-muted">PM</span> ' + dsSelisih(h1.selisih) +
        '<div class="ab-big-sub">Kecil <b>' + formatAngka(h1.k) + '</b> · Besar <b>' + formatAngka(h1.b) + '</b> · ' + dsChips(h1) + '</div></div>' +
        (catat.length ? '<ul class="ab-who">' + catat.slice(0, 5).map(function (x) {
          return '<li><span>' + esc(x.nama) + '</span><span class="ds-chip ' + (x.st === 'batal' ? 'ds-c-batal' : 'ds-c-ubah') + '">' + esc(dsRingkasBaris(x)) + '</span></li>';
        }).join('') + (catat.length > 5 ? '<li class="text-muted small">+' + (catat.length - 5) + ' lainnya</li>' : '') + '</ul>' : '') + '</div>';
    } else {
      var est = hitungDist({ baris: barisBaru(today) }), libJ = barisBaru(today).filter(function (x) { return x.st === 'jadwal'; });
      kartuRingkas = '<div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-lightbulb me-2"></i>Cara Rekap</span></div>' +
        '<ol class="ab-how"><li>Klik <b>Rekap Hari Ini</b> — semua lembaga otomatis terisi <b>porsi normal</b> sesuai jadwal.</li>' +
        '<li>Ada perubahan? Ganti angkanya, atau klik <b>✓</b> jika lembaga itu tidak dikirim.</li>' +
        '<li>Simpan, lalu <b>upload bukti</b> distribusi.</li></ol>' +
        (kerja ? '<div class="ds-est"><span>Normal hari ini: <b>' + est.kirim + ' lembaga · ' + formatAngka(est.total) + ' PM</b></span>' +
          (libJ.length ? '<small>' + libJ.length + ' lembaga libur sesuai jadwal ' + esc(HARI[parseISO(today).getDay()]) + ' (' + esc(libJ.map(function (x) { return x.jenis; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ')) + ')</small>' : '') + '</div>' : '') +
        '</div>';
    }

    // --- Pengingat: hari kerja yang belum direkap (45 hari terakhir, sejak rekap pertama)
    var pertama = data.rekap.reduce(function (m, r) { return !m || r.tanggal < m ? r.tanggal : m; }, null), belum = [];
    if (pertama) {
      var mulai = pertama > tambahHari(today, -45) ? pertama : tambahHari(today, -45);
      for (var t = mulai; t < today; t = tambahHari(t, 1)) if (hariKerja(t) && !dsByTanggal(t)) belum.push(t);
    }
    var tanpaBukti = data.rekap.filter(function (r) { return !r.libur && !(r.lampiran || []).length && r.tanggal < today; }).length;
    var pengingat = belum.length || tanpaBukti ? '<div class="alert alert-warning d-flex flex-wrap align-items-center gap-2 py-2">' +
      (belum.length ? '<span><i class="fa-solid fa-triangle-exclamation me-1"></i><b>' + belum.length + ' hari belum direkap:</b></span>' +
        belum.slice(-8).map(function (t) { return '<button class="btn btn-sm btn-light" data-ds="tgl" data-t="' + t + '">' + esc(formatTanggal(t, true)) + '</button>'; }).join('') : '') +
      (tanpaBukti ? '<span class="ms-auto small"><i class="fa-solid fa-paperclip me-1"></i>' + tanpaBukti + ' rekap belum ada bukti</span>' : '') + '</div>' : '';

    // --- Riwayat per bulan
    var rb = data.rekap.filter(function (r) { return r.tanggal.slice(0, 7) === dsBulan; }).sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; });
    var tb = { hari: 0, k: 0, b: 0, total: 0, selisih: 0 };
    var riwayat = rb.length ? '<div class="table-responsive"><table class="table ab-table align-middle mb-0"><thead><tr>' +
      '<th>Tanggal</th><th class="text-center">Lembaga</th><th class="text-end">Kecil</th><th class="text-end">Besar</th><th class="text-end">Total PM</th><th>Perubahan</th><th>Bukti</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      rb.map(function (r) {
        var h = hitungDist(r), lamp = r.lampiran || [], now = r.tanggal === today;
        if (!r.libur) { tb.hari++; tb.k += h.k; tb.b += h.b; tb.total += h.total; tb.selisih += h.selisih; }
        var tgl = '<td class="text-nowrap"><b>' + esc(formatTanggal(r.tanggal, true)) + '</b>' + (now ? ' <span class="badge text-bg-primary">Hari ini</span>' : '') + '</td>';
        var aksi = '<td class="text-end text-nowrap">' +
          (r.libur ? '' : '<button class="btn ' + (lamp.length ? 'btn-light' : 'btn-accent') + ' btn-icon" data-ds="upload" data-id="' + esc(r.id) + '" title="Upload bukti"><i class="fa-solid fa-cloud-arrow-up"></i></button> ' +
            '<button class="btn btn-light btn-icon" data-ds="xls" data-id="' + esc(r.id) + '" title="Unduh Excel"><i class="fa-solid fa-file-excel"></i></button> ') +
          '<button class="btn btn-outline-primary btn-icon" data-ds="tgl" data-t="' + r.tanggal + '" title="Edit"><i class="fa-solid fa-pen"></i></button> ' +
          '<button class="btn btn-outline-danger btn-icon" data-ds="del" data-id="' + esc(r.id) + '" title="Hapus"><i class="fa-solid fa-trash"></i></button></td>';
        if (r.libur) return '<tr class="ds-tr-libur' + (now ? ' is-now' : '') + '">' + tgl + '<td colspan="6"><span class="ab-off-chip"><i class="fa-solid fa-ban me-1"></i>Tidak ada distribusi · ' + esc(r.libur) + '</span></td>' + aksi + '</tr>';
        return '<tr' + (now ? ' class="is-now"' : '') + '>' + tgl +
          '<td class="text-center">' + h.kirim + (h.jadwal ? ' <small class="text-muted" title="Libur sesuai jadwal lembaga">(+' + h.jadwal + ' libur)</small>' : '') + '</td>' +
          '<td class="text-end">' + formatAngka(h.k) + '</td><td class="text-end">' + formatAngka(h.b) + '</td>' +
          '<td class="text-end text-nowrap"><b>' + formatAngka(h.total) + '</b> ' + dsSelisih(h.selisih) + '</td>' +
          '<td>' + dsChips(h) + '</td>' +
          '<td>' + (lamp.length ? lamp.map(function (m, li) {
            var pdf = /pdf/.test(m.tipe);
            return '<span class="ab-file"><button class="btn btn-link btn-sm p-0" data-ds="lihat" data-id="' + esc(r.id) + '" data-li="' + li + '" title="' + escA(m.nama + ' · ' + ukuranFile(m.ukuran)) + '">' +
              '<i class="fa-regular ' + (pdf ? 'fa-file-pdf' : 'fa-file-image') + ' me-1"></i>' + esc(m.nama.length > 18 ? m.nama.slice(0, 16) + '…' : m.nama) + '</button>' +
              '<button class="ab-x" data-ds="unduh" data-id="' + esc(r.id) + '" data-li="' + li + '" title="Unduh"><i class="fa-solid fa-download"></i></button>' +
              '<button class="ab-x" data-ds="dell" data-id="' + esc(r.id) + '" data-li="' + li + '" title="Hapus lampiran"><i class="fa-solid fa-xmark"></i></button></span>';
          }).join('') : '<span class="badge text-bg-warning">Belum upload</span>') + '</td>' + aksi + '</tr>';
      }).join('') + '</tbody><tfoot><tr><th>Total ' + tb.hari + ' hari</th><th></th><th class="text-end">' + formatAngka(tb.k) + '</th><th class="text-end">' + formatAngka(tb.b) + '</th>' +
      '<th class="text-end text-nowrap">' + formatAngka(tb.total) + ' ' + dsSelisih(tb.selisih) + '</th><th colspan="3"></th></tr></tfoot></table></div>'
      : '<div class="text-center text-muted p-4"><i class="fa-regular fa-folder-open fa-2x mb-2 d-block"></i>Belum ada rekap distribusi di bulan ini.</div>';

    $c.html(head + kapasitasHtml() + pengingat +
      '<div class="row g-3 mb-3"><div class="col-lg-7">' + kartuTahap + '</div><div class="col-lg-5">' + kartuRingkas + '</div></div>' +
      '<div class="card"><div class="card-header d-flex flex-wrap align-items-center gap-2"><span class="fw-bold me-auto"><i class="fa-solid fa-clock-rotate-left me-2 text-primary"></i>Riwayat Rekap</span>' +
      '<div class="btn-group btn-group-sm"><button class="btn btn-light" data-ds="bln" data-n="-1" title="Bulan sebelumnya"><i class="fa-solid fa-chevron-left"></i></button>' +
      '<span class="btn btn-light disabled ds-bulan">' + esc(labelBulan(dsBulan)) + '</span>' +
      '<button class="btn btn-light" data-ds="bln" data-n="1" title="Bulan berikutnya"><i class="fa-solid fa-chevron-right"></i></button></div>' +
      '<button class="btn btn-sm btn-outline-primary" data-ds="zip"' + (data.rekap.length ? '' : ' disabled') + ' title="Semua rekap + bukti, untuk dipindah ke Google Drive"><i class="fa-solid fa-file-zipper me-1"></i>Unduh Semua (ZIP)</button>' +
      '<button class="btn btn-sm btn-outline-success" data-ds="xlsbln"' + (rb.length ? '' : ' disabled') + '><i class="fa-solid fa-file-excel me-1"></i>Excel Bulan Ini</button></div>' + riwayat + '</div>');

    $c.on('click', '[data-ds]', run(async function () {
      var act = $(this).data('ds'), id = $(this).data('id'), li = +$(this).data('li');
      if (act === 'tgl') return bukaDist(String($(this).data('t')));
      if (act === 'lain') return bukaDist(saranTanggalDist());
      if (act === 'jadwal') return bukaJadwal();
      if (act === 'bln') { dsBulan = geserBulan(dsBulan, +$(this).data('n')); return refresh(); }
      if (act === 'xlsbln') return eksporDistBulan(dsBulan);
      if (act === 'zip') return unduhZip('distribusi');
      var r = id ? dsById(id) : null;
      if (!r) return;
      if (act === 'upload') return uploadDist(r.id);
      if (act === 'xls') return eksporDist(r);
      if (act === 'lihat') return bukaLampiran(r.lampiran[li], false);
      if (act === 'unduh') return bukaLampiran(r.lampiran[li], true);
      if (act === 'dell') return hapusLampiranDist(r.id, li);
      if (act === 'del') return hapusDist(r.id);
    }));
  }

  // Tanggal usulan untuk "Tanggal Lain": hari kerja terakhir yang belum direkap.
  function saranTanggalDist() {
    var t = todayISO();
    for (var i = 0; i < 60; i++) {
      t = geserHariKerja(t, -1);
      if (!dsByTanggal(t)) return t;
    }
    return geserHariKerja(todayISO(), -1);
  }

  /* ---------- Tahap 1: editor rekap harian ---------- */

  function bukaDist(t, paksa) {
    var lama = dsByTanggal(t);
    var d = lama ? clone(lama) : { id: newId('dist'), tanggal: t, baris: barisBaru(t) };
    if (!Array.isArray(d.baris) || !d.baris.length) d.baris = barisBaru(t);   // rekap libur tidak menyimpan baris
    var libur = d.libur || '', liburOn = !!d.libur, dirty = !!paksa;
    var g = parseISO(t).getDay();

    // Lembaga / porsi normal berubah sejak rekap dibuat?
    var kini = lembagaDist(), byId = {};
    kini.forEach(function (l) { byId[l.id] = l; });
    var adaId = d.baris.map(function (x) { return x.id; });
    var beda = lama && !lama.libur ? kini.filter(function (l) { return adaId.indexOf(l.id) < 0; }).length +
      d.baris.filter(function (x) { var l = byId[x.id]; return !l || l.nk !== x.nk || l.nb !== x.nb || l.nama !== x.nama; }).length : 0;

    // Perubahan di rekap sebelumnya (bisa dipakai lagi, mis. kelas 12 libur seminggu)
    var prev = distData().rekap.filter(function (r) { return r.tanggal < t && !r.libur && (r.baris || []).length; })
      .sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; })[0];
    var prevUbah = !lama && prev ? prev.baris.filter(dsCatatan) : [];

    var html =
      (beda ? '<div class="alert alert-info py-2 d-flex align-items-center gap-2 flex-wrap" id="dsSyncBox"><i class="fa-solid fa-school"></i>' +
        '<span class="me-auto">Data Sekolah &amp; 3B berubah sejak rekap ini dibuat (' + beda + ' lembaga).</span>' +
        '<button type="button" class="btn btn-sm btn-primary-bgn" id="dsSync">Perbarui daftar lembaga</button></div>' : '') +

      '<div class="ab-sec"><div class="ab-sec-title"><span class="ab-num">1</span>Tanggal</div>' +
      '<div class="ab-week"><button type="button" class="btn btn-light" data-dn="-1" title="Hari kerja sebelumnya"><i class="fa-solid fa-chevron-left"></i></button>' +
      '<div class="ab-week-lbl"><b>' + esc(formatTanggal(t)) + '</b>' + (t === todayISO() ? ' <span class="badge text-bg-primary ms-1">Hari ini</span>' : '') +
      (lama ? ' <span class="badge text-bg-success ms-1">Sudah direkap</span>' : '') + '</div>' +
      '<input type="date" class="form-control ds-date" id="dsDate" value="' + t + '" aria-label="Pilih tanggal">' +
      '<button type="button" class="btn btn-light" data-dn="1" title="Hari kerja berikutnya"><i class="fa-solid fa-chevron-right"></i></button></div>' +
      (!hariKerja(t) ? '<div class="small text-warning-emphasis mt-1"><i class="fa-solid fa-triangle-exclamation me-1"></i>' + HARI[g] + ' biasanya tidak ada distribusi.</div>' : '') +
      '<div class="ds-libur mt-2"><div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="dsLibur"' + (liburOn ? ' checked' : '') + '>' +
      '<label class="form-check-label" for="dsLibur">Hari ini <b>tidak ada distribusi sama sekali</b> (tanggal merah / libur)</label></div>' +
      '<div id="dsLiburBox" class="mt-2' + (liburOn ? '' : ' d-none') + '"><div class="ab-libur-presets">' + PENYEBAB_LIBUR.map(function (p) {
        return '<button type="button" class="ab-pk' + (libur === p ? ' on' : '') + '" data-preset="' + escA(p) + '">' + esc(p) + '</button>';
      }).join('') + '</div>' +
      '<input type="text" class="form-control form-control-sm mt-2" id="dsLiburIn" maxlength="80" placeholder="Penyebab (wajib), mis. Tanggal merah – Hari Natal" value="' + escA(libur) + '"></div></div></div>' +

      '<div id="dsIsi"' + (liburOn ? ' class="d-none"' : '') + '>' +
      (prevUbah.length ? '<div class="alert alert-warning py-2 d-flex align-items-start gap-2 flex-wrap" id="dsCarry"><i class="fa-solid fa-clock-rotate-left mt-1"></i>' +
        '<div class="me-auto small"><b>' + esc(formatTanggal(prev.tanggal, true)) + '</b> ada ' + prevUbah.length + ' perubahan: ' +
        prevUbah.slice(0, 3).map(function (x) { return esc(x.nama) + ' (' + esc(dsRingkasBaris(x)) + ')'; }).join(', ') + (prevUbah.length > 3 ? ', …' : '') +
        '<br>Masih berlaku hari ini?</div><button type="button" class="btn btn-sm btn-accent" id="dsCarryOk"><i class="fa-solid fa-copy me-1"></i>Pakai lagi</button></div>' : '') +
      '<div class="ab-sec mb-0"><div class="ab-sec-title"><span class="ab-num">2</span>Jumlah distribusi <small class="text-muted fw-normal ms-1">sudah terisi porsi normal — ubah yang berbeda saja</small></div>' +
      '<div class="ab-hint"><span><i class="fa-solid fa-keyboard me-1"></i>Ketik angka baru jika jumlah berubah (Enter = lanjut ke kolom berikutnya)</span>' +
      '<span><i class="fa-solid fa-circle-check me-1"></i>Klik <b>✓</b> untuk menandai lembaga tidak dikirim</span></div>' +
      '<div id="dsTable"></div></div></div>' +
      '<datalist id="dsKetUbah">' + DS_KET_UBAH.map(function (k) { return '<option value="' + escA(k) + '">'; }).join('') + '</datalist>' +
      '<datalist id="dsKetBatal">' + DS_KET_BATAL.map(function (k) { return '<option value="' + escA(k) + '">'; }).join('') + '</datalist>' +
      '<div class="ds-sum" id="dsSum"></div>';

    openModal({
      title: (lama ? 'Edit' : 'Tahap 1 —') + ' Rekap Distribusi · ' + formatTanggal(t, true),
      xl: true,
      html: html,
      submitLabel: 'Simpan Rekap',
      onMount: function ($b) {
        function rowHtml(x, i) {
          var off = x.st !== 'kirim', ub = dsBerubah(x), tot = off ? 0 : x.k + x.b;
          var lbl = x.st === 'jadwal' ? 'Libur sesuai jadwal (' + HARI[g] + ')' : x.st === 'batal' ? 'Tidak dikirim' : '';
          var bisaKirim = terjadwal(x, t);
          return '<tr class="ds-row' + (off ? ' ds-off' : '') + (ub ? ' ds-ch' : '') + (x.st === 'batal' ? ' ds-bt' : '') + '" data-i="' + i + '">' +
            '<td class="ds-tgc"><button type="button" class="ds-tg" data-tg="' + i + '" title="' + escA(off ? (bisaKirim ? 'Tandai dikirim' : 'Tetap kirim walau jadwal libur') : 'Tandai tidak dikirim') + '">' +
            (off ? '<i class="fa-solid fa-xmark"></i>' : '<i class="fa-solid fa-check"></i>') + '</button></td>' +
            '<td class="ds-nm"><span>' + esc(x.nama) + '</span>' + (lbl ? '<small class="ds-st">' + lbl + '</small>' : '') +
            (x.st === 'jadwal' ? '' : '<input type="text" class="form-control form-control-sm ds-ket" data-i="' + i + '" maxlength="80" list="' + (x.st === 'batal' ? 'dsKetBatal' : 'dsKetUbah') + '" placeholder="Keterangan (opsional), mis. ' + (x.st === 'batal' ? 'Libur sekolah' : 'Kelas 12 libur') + '" value="' + escA(x.ket || '') + '">') + '</td>' +
            ['k', 'b'].map(function (f) {
              var n = f === 'k' ? x.nk : x.nb;
              return '<td class="ds-nc"><input type="number" class="form-control form-control-sm ds-n" data-i="' + i + '" data-f="' + f + '" min="0" step="1" inputmode="numeric" value="' + (off ? '' : x[f]) + '"' +
                (off ? ' disabled placeholder="–"' : '') + ' aria-label="' + (f === 'k' ? 'Porsi kecil' : 'Porsi besar') + ' ' + escA(x.nama) + '">' +
                '<small class="ds-norm' + (!off && x[f] !== n ? ' on' : '') + '">normal ' + n + '</small></td>';
            }).join('') +
            '<td class="ds-tot"><b>' + (off ? '–' : formatAngka(tot)) + '</b>' + (off ? '' : dsSelisih(tot - x.nk - x.nb)) + '</td>' +
            '<td class="ds-rs">' + (ub ? '<button type="button" class="ab-x" data-rs="' + i + '" title="Kembalikan ke normal"><i class="fa-solid fa-rotate-left"></i></button>' : '') + '</td></tr>';
        }
        function renderTable() {
          var grup = null, out = '<div class="table-responsive ds-wrap"><table class="ds-table"><thead><tr><th></th><th class="text-start">Lembaga</th><th>Porsi Kecil</th><th>Porsi Besar</th><th>Total</th><th></th></tr></thead><tbody>';
          d.baris.forEach(function (x, i) {
            if (x.jenis !== grup) { grup = x.jenis; out += '<tr class="ab-grp"><td colspan="6">' + esc(grup) + ' <span class="ds-gsum" data-gj="' + escA(grup) + '"></span></td></tr>'; }
            out += rowHtml(x, i);
          });
          $b.find('#dsTable').html(out + '</tbody></table></div>');
          renderSum();
        }
        function renderRow(i) {
          var $old = $b.find('tr.ds-row[data-i="' + i + '"]');
          $old.replaceWith(rowHtml(d.baris[i], i));
          renderSum();
        }
        function renderSum() {
          if (liburOn) { $b.find('#dsSum').html('<span class="ab-off-chip"><i class="fa-solid fa-ban me-1"></i>Tidak ada distribusi' + (libur ? ' · ' + esc(libur) : '') + '</span>'); return; }
          var h = hitungDist({ baris: d.baris });
          $b.find('.ds-gsum').each(function () {
            var j = h.perJenis[$(this).data('gj')];
            $(this).text(j ? j.n + ' lembaga · ' + formatAngka(j.k + j.b) + ' PM' : 'tidak ada yang dikirim');
          });
          $b.find('#dsSum').html('<span><b>' + h.kirim + '</b> lembaga dikirim' + (h.jadwal ? ' <small class="text-muted">(' + h.jadwal + ' libur jadwal)</small>' : '') + '</span>' +
            '<span>Kecil <b>' + formatAngka(h.k) + '</b></span><span>Besar <b>' + formatAngka(h.b) + '</b></span>' +
            '<span class="ds-sum-tot">Total <b>' + formatAngka(h.total) + ' PM</b> ' + dsSelisih(h.selisih) + '</span>' + dsChips(h, ''));
        }
        function setLibur(on) {
          liburOn = on; dirty = true;
          $b.find('#dsLiburBox').toggleClass('d-none', !on);
          $b.find('#dsIsi').toggleClass('d-none', on);
          if (on) setTimeout(function () { $b.find('#dsLiburIn').trigger('focus'); }, 50);
          renderSum();
        }
        function pindah(t2) {
          if (!t2 || t2 === t) return;
          if (dirty && !confirmBox('Perubahan di tanggal ini belum disimpan. Tetap pindah tanggal?')) { $b.find('#dsDate').val(t); return; }
          bukaDist(t2);
        }

        renderTable();

        $b.on('click', '[data-dn]', function () { pindah(geserHariKerja(t, +$(this).data('dn'))); })
          .on('change', '#dsDate', function () { pindah(this.value); })
          .on('change', '#dsLibur', function () { setLibur(this.checked); })
          .on('click', '[data-preset]', function () {
            libur = String($(this).data('preset')); dirty = true;
            $b.find('#dsLiburIn').val(libur);
            $b.find('[data-preset]').removeClass('on').filter(this).addClass('on');
            renderSum();
          })
          .on('input', '#dsLiburIn', function () { libur = this.value; dirty = true; $b.find('[data-preset]').removeClass('on'); renderSum(); })
          .on('focus', '.ds-n', function () { this.select(); })
          .on('input', '.ds-n', function () {
            var i = +$(this).data('i'), f = $(this).data('f'), x = d.baris[i], v = parseInt(this.value, 10);
            x[f] = isNaN(v) || v < 0 ? 0 : v; dirty = true;
            var $tr = $(this).closest('tr'), tot = x.k + x.b, ub = dsBerubah(x);
            $tr.toggleClass('ds-ch', ub);
            $(this).siblings('.ds-norm').toggleClass('on', x[f] !== (f === 'k' ? x.nk : x.nb));
            $tr.find('.ds-tot').html('<b>' + formatAngka(tot) + '</b>' + dsSelisih(tot - x.nk - x.nb));
            $tr.find('.ds-rs').html(ub ? '<button type="button" class="ab-x" data-rs="' + i + '" title="Kembalikan ke normal"><i class="fa-solid fa-rotate-left"></i></button>' : '');
            renderSum();
          })
          .on('keydown', '.ds-n, .ds-ket', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            var $all = $b.find('.ds-n:not(:disabled)'), ix = $all.index(this);
            if ($(this).hasClass('ds-ket')) ix = $all.index($(this).closest('tr').find('.ds-n').last());
            if (ix >= 0 && ix < $all.length - 1) $all.eq(ix + 1).trigger('focus');
          })
          .on('input', '.ds-ket', function () { d.baris[+$(this).data('i')].ket = this.value; dirty = true; })
          .on('click', '[data-rs]', function () {
            var i = +$(this).data('rs'), x = d.baris[i];
            x.k = x.nk; x.b = x.nb; x.ket = ''; dirty = true;
            renderRow(i);
          })
          .on('click', '[data-tg]', function () {
            var i = +$(this).data('tg'), x = d.baris[i];
            if (x.st === 'kirim') { x.st = terjadwal(x, t) ? 'batal' : 'jadwal'; x.k = 0; x.b = 0; }
            else { x.st = 'kirim'; x.k = x.nk; x.b = x.nb; }
            x.ket = ''; dirty = true;
            renderRow(i);
            if (x.st === 'batal') $b.find('tr.ds-row[data-i="' + i + '"] .ds-ket').trigger('focus');
          })
          .on('click', '#dsCarryOk', function () {
            var n = 0;
            prevUbah.forEach(function (p) {
              var x = d.baris.filter(function (y) { return y.id === p.id; })[0];
              if (!x || x.st === 'jadwal') return;
              if (p.st === 'batal') { x.st = 'batal'; x.k = 0; x.b = 0; }
              else { x.st = 'kirim'; x.k = p.k; x.b = p.b; }
              x.ket = p.ket || ''; n++;
            });
            dirty = true;
            $b.find('#dsCarry').replaceWith('<div class="alert alert-success py-2 small"><i class="fa-solid fa-check me-1"></i>' + n + ' perubahan dari ' + esc(formatTanggal(prev.tanggal, true)) + ' diterapkan. Cek lagi jumlahnya di bawah.</div>');
            renderTable();
          })
          .on('click', '#dsSync', function () {
            var lamaById = {};
            d.baris.forEach(function (x) { lamaById[x.id] = x; });
            d.baris = kini.map(function (l) {
              var x = lamaById[l.id];
              if (!x) return barisDari(l, t);
              var normal = !dsCatatan(x) && x.st === 'kirim';
              x.nama = l.nama; x.jenis = l.jenis; x.nk = l.nk; x.nb = l.nb;
              if (normal) { x.k = l.nk; x.b = l.nb; }
              return x;
            });
            dirty = true;
            $b.find('#dsSyncBox').remove();
            renderTable();
          });
      },
      onSubmit: async function () {
        var cap = { oleh: session.nama, waktu: new Date().toISOString() }, kini2 = dsById(d.id), r;
        if (liburOn) {
          var sebab = String(libur || '').trim();
          if (!sebab) throw new Error('Isi penyebab tidak ada distribusi (mis. Tanggal merah).');
          r = { id: d.id, tanggal: t, libur: sebab, baris: [] };
        } else {
          d.baris.forEach(function (x) {
            if (x.st === 'kirim' && !(x.k + x.b)) throw new Error(x.nama + ': jumlahnya 0. Klik ✓ untuk menandai tidak dikirim.');
          });
          r = {
            id: d.id, tanggal: t,
            baris: d.baris.map(function (x) {
              return { id: x.id, nama: x.nama, jenis: x.jenis, nk: x.nk, nb: x.nb, k: x.st === 'kirim' ? x.k : 0, b: x.st === 'kirim' ? x.b : 0, st: x.st, ket: x.st === 'jadwal' ? '' : String(x.ket || '').trim() };
            })
          };
        }
        r.lampiran = (kini2 && kini2.lampiran) || [];
        r.dibuat = (kini2 && kini2.dibuat) || cap;
        r.diperbarui = cap;
        var draft = clone(distData()), ix = -1;
        draft.rekap.forEach(function (x, i) { if (x.id === r.id || x.tanggal === r.tanggal) ix = i; });
        if (ix >= 0) draft.rekap[ix] = r; else draft.rekap.push(r);
        draft.rekap.sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; });
        await saveEnc('distribusi', draft, (kini2 ? 'Edit' : 'Buat') + ' rekap distribusi ' + t, 'Rekap distribusi');
        dsBulan = t.slice(0, 7);
        modal.hide(); refresh();
        if (!r.libur && !r.lampiran.length) toast('Tahap 1 selesai. Lanjutkan tahap 2: upload bukti distribusi.');
      }
    });
  }

  /* ---------- Jadwal hari distribusi per lembaga ---------- */

  function bukaJadwal() {
    var jd = clone(distData().jadwal), HR = HARI_KERJA;
    var urut = ['PAUD/KB/TK'].concat(JENIS_PENERIMA.filter(function (j) { return j !== 'PAUD/KB/TK'; }));
    var list = lembagaDist().sort(function (a, b) { return (urut.indexOf(a.jenis) - urut.indexOf(b.jenis)) || a.i - b.i; });

    function render($b) {
      var grup = null, out = '<div class="table-responsive ds-wrap"><table class="ds-table ds-jadwal"><thead><tr><th class="text-start">Lembaga</th>' +
        HR.map(function (g) { return '<th>' + HARI[g].slice(0, 3) + '</th>'; }).join('') + '<th></th></tr></thead><tbody>';
      list.forEach(function (l) {
        if (l.jenis !== grup) {
          grup = l.jenis;
          out += '<tr class="ab-grp"><td colspan="' + (HR.length + 2) + '">' + esc(grup) + ' <span class="ds-gsum">bawaan ' + esc(jadwalBawaan(grup).map(function (g) { return HARI[g].slice(0, 3); }).join(', ')) + '</span></td></tr>';
        }
        var j = jadwalLembaga(l, jd), ubah = Array.isArray(jd[l.id]);
        out += '<tr><td class="ds-nm text-start"><span>' + esc(l.nama) + '</span></td>' + HR.map(function (g) {
          var on = j.indexOf(g) >= 0;
          return '<td><button type="button" class="ds-dy' + (on ? ' on' : '') + '" data-l="' + escA(l.id) + '" data-g="' + g + '" title="' + escA(HARI[g] + ': ' + (on ? 'distribusi' : 'libur')) + '">' + (on ? '<i class="fa-solid fa-check"></i>' : '–') + '</button></td>';
        }).join('') + '<td class="text-nowrap">' + (ubah ? '<span class="ds-chip ds-c-ubah">khusus</span><button type="button" class="ab-x" data-rj="' + escA(l.id) + '" title="Kembalikan ke bawaan"><i class="fa-solid fa-rotate-left"></i></button>' : '') + '</td></tr>';
      });
      $b.find('#dsJadwal').html(out + '</tbody></table></div>');
    }

    openModal({
      title: 'Jadwal Hari Distribusi per Lembaga',
      html: '<p class="text-muted mb-2">Bawaan: semua lembaga <b>Senin–Jumat</b>, kecuali <b>PAUD/KB/TK Senin–Kamis</b> (Jumat libur). ' +
        'Untuk PAUD/TK yang juga <b>libur hari Kamis</b>, klik kotak <b>Kam</b>-nya. Tanggal merah tidak diatur di sini, tapi langsung di rekap harian.</p>' +
        '<p class="small text-muted mb-3"><i class="fa-solid fa-circle-info me-1"></i>Jadwal dipakai untuk rekap baru; rekap yang sudah disimpan tidak berubah.</p>' +
        '<div id="dsJadwal"></div>',
      submitLabel: 'Simpan Jadwal',
      onMount: function ($b) {
        render($b);
        $b.on('click', '.ds-dy', function () {
          var id = String($(this).data('l')), g = +$(this).data('g'), l = list.filter(function (x) { return x.id === id; })[0];
          var j = jadwalLembaga(l, jd).slice(), ix = j.indexOf(g);
          if (ix >= 0) j.splice(ix, 1); else j.push(g);
          j.sort();
          if (j.join() === jadwalBawaan(l.jenis).join()) delete jd[id]; else jd[id] = j;
          render($b);
        }).on('click', '[data-rj]', function () { delete jd[String($(this).data('rj'))]; render($b); });
      },
      onSubmit: async function () {
        var draft = clone(distData());
        draft.jadwal = jd;
        await saveEnc('distribusi', draft, 'Ubah jadwal distribusi lembaga', 'Rekap distribusi');
        modal.hide(); refresh();
      }
    });
  }

  /* ---------- Tahap 2: bukti distribusi ---------- */

  function uploadDist(id) {
    var r = dsById(id);
    if (!r) return;
    modalLampiran({
      title: 'Tahap 2 — Upload Bukti · ' + formatTanggal(r.tanggal, true),
      intro: 'Unggah foto / scan bukti distribusi (tanda terima, BAST, atau foto serah terima).',
      ada: r.lampiran || [],
      dir: DS_DIR + r.id + '/',
      pesan: 'Bukti distribusi ' + r.tanggal,
      simpan: async function (baru) {
        var draft = clone(distData()), rr = draft.rekap.filter(function (x) { return x.id === r.id; })[0];
        rr.lampiran = (rr.lampiran || []).concat(baru);
        await saveEnc('distribusi', draft, 'Bukti distribusi ' + r.tanggal, 'Rekap distribusi');
      }
    });
  }

  async function hapusLampiranDist(id, li) {
    var r = dsById(id), m = r && r.lampiran[li];
    if (!m || !confirmBox('Hapus bukti "' + m.nama + '"?')) return;
    busy(true, 'Menghapus lampiran…');
    try { await hapusFileRepo(m, 'Hapus bukti distribusi ' + r.tanggal); } finally { busy(false); }
    var draft = clone(distData()), rr = draft.rekap.filter(function (x) { return x.id === id; })[0];
    rr.lampiran = rr.lampiran.filter(function (x) { return x.path !== m.path; });
    await saveEnc('distribusi', draft, 'Hapus bukti distribusi ' + r.tanggal, 'Rekap distribusi');
    refresh();
  }

  async function hapusDist(id) {
    var r = dsById(id), lamp = r.lampiran || [];
    if (!confirmBox('Hapus rekap distribusi ' + formatTanggal(r.tanggal) + (lamp.length ? ' beserta ' + lamp.length + ' file bukti' : '') + '?')) return;
    busy(true, 'Menghapus lampiran…');
    try {
      for (var i = 0; i < lamp.length; i++) await hapusFileRepo(lamp[i], 'Hapus bukti distribusi ' + r.tanggal);
    } finally { busy(false); }
    var draft = clone(distData());
    draft.rekap = draft.rekap.filter(function (x) { return x.id !== id; });
    await saveEnc('distribusi', draft, 'Hapus rekap distribusi ' + r.tanggal, 'Rekap distribusi');
    refresh();
  }

  /* ---------- Excel ---------- */

  function namaSppg() {
    var p = store.profil && store.profil.data;
    return (p && (p.nama_lengkap || p.nama_singkat)) || 'SPPG Kemantan Agung';
  }
  var DS_STATUS = { kirim: 'Dikirim', jadwal: 'Libur (jadwal)', batal: 'Tidak dikirim' };

  async function eksporDist(r, bukuSaja) {
    var X = await loadXLSX(), h = hitungDist(r);
    var aoa = [['Rekap Distribusi — ' + namaSppg()], ['Tanggal: ' + formatTanggal(r.tanggal)], []];
    if (r.libur) aoa.push(['Tidak ada distribusi: ' + r.libur]);
    else {
      aoa.push(['No', 'Nama Lembaga', 'Jenis', 'Porsi Kecil', 'Porsi Besar', 'Total PM', 'Normal', 'Selisih', 'Status', 'Keterangan']);
      r.baris.forEach(function (x, i) {
        var kirim = x.st === 'kirim', normal = x.st === 'jadwal' ? 0 : x.nk + x.nb;
        aoa.push([i + 1, x.nama, x.jenis, x.k, x.b, x.k + x.b, normal, kirim || x.st === 'batal' ? x.k + x.b - normal : 0, DS_STATUS[x.st] || x.st, x.ket || '']);
      });
      aoa.push([], ['', 'TOTAL (' + h.kirim + ' lembaga)', '', h.k, h.b, h.total, h.normal, h.selisih]);
    }
    var ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 5 }, { wch: 44 }, { wch: 14 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 9 }, { wch: 9 }, { wch: 15 }, { wch: 30 }];
    var wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'Distribusi');
    if (bukuSaja) return wb;
    X.writeFile(wb, 'rekap-distribusi-' + r.tanggal + '.xlsx');
  }

  async function eksporDistBulan(ym, bukuSaja) {
    var list = distData().rekap.filter(function (r) { return r.tanggal.slice(0, 7) === ym; }).sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : 1; });
    if (!list.length) throw new Error('Belum ada rekap di bulan ini.');
    var X = await loadXLSX(), wb = X.utils.book_new(), bln = labelBulan(ym);

    // Sheet 1: ringkasan per hari
    var tot = { k: 0, b: 0, t: 0, n: 0, s: 0 };
    var a1 = [['Rekap Distribusi Bulanan — ' + namaSppg()], ['Bulan: ' + bln], [],
      ['Tanggal', 'Hari', 'Status', 'Lembaga Dikirim', 'Porsi Kecil', 'Porsi Besar', 'Total PM', 'Normal', 'Selisih', 'Keterangan', 'Bukti']];
    list.forEach(function (r) {
      var d = parseISO(r.tanggal), h = hitungDist(r);
      if (r.libur) { a1.push([r.tanggal, HARI[d.getDay()], 'Libur', 0, 0, 0, 0, 0, 0, r.libur, '-']); return; }
      tot.k += h.k; tot.b += h.b; tot.t += h.total; tot.n += h.normal; tot.s += h.selisih;
      a1.push([r.tanggal, HARI[d.getDay()], 'Distribusi', h.kirim, h.k, h.b, h.total, h.normal, h.selisih,
        r.baris.filter(dsCatatan).map(function (x) { return x.nama + ': ' + dsRingkasBaris(x) + (x.ket ? ' – ' + x.ket : ''); }).join('; '),
        (r.lampiran || []).length ? (r.lampiran || []).length + ' file' : 'Belum']);
    });
    a1.push([], ['TOTAL', '', list.filter(function (r) { return !r.libur; }).length + ' hari', '', tot.k, tot.b, tot.t, tot.n, tot.s]);
    var ws1 = X.utils.aoa_to_sheet(a1);
    ws1['!cols'] = [{ wch: 12 }, { wch: 8 }, { wch: 11 }, { wch: 9 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 9 }, { wch: 9 }, { wch: 60 }, { wch: 8 }];
    X.utils.book_append_sheet(wb, ws1, 'Ringkasan');

    // Sheet 2: per lembaga × tanggal (total PM yang dikirim)
    var hari = list.filter(function (r) { return !r.libur; }), urut = [], info = {};
    lembagaDist().forEach(function (l) { urut.push(l.id); info[l.id] = { nama: l.nama, jenis: l.jenis }; });
    hari.forEach(function (r) { r.baris.forEach(function (x) { if (!info[x.id]) { urut.push(x.id); info[x.id] = { nama: x.nama, jenis: x.jenis }; } }); });
    var a2 = [['Distribusi per Lembaga (total PM) — ' + bln], ['Keterangan: L = libur sesuai jadwal, X = tidak dikirim'], [],
      ['No', 'Nama Lembaga', 'Jenis'].concat(hari.map(function (r) { return formatTanggal(r.tanggal, true); })).concat(['Total PM', 'Hari Dikirim'])];
    urut.forEach(function (id, i) {
      var sum = 0, n = 0;
      var sel = hari.map(function (r) {
        var x = r.baris.filter(function (y) { return y.id === id; })[0];
        if (!x) return '';
        if (x.st === 'jadwal') return 'L';
        if (x.st === 'batal') return 'X';
        sum += x.k + x.b; n++;
        return x.k + x.b;
      });
      a2.push([i + 1, info[id].nama, info[id].jenis].concat(sel).concat([sum, n]));
    });
    a2.push([], ['', 'TOTAL', ''].concat(hari.map(function (r) { return hitungDist(r).total; })).concat([tot.t, '']));
    var ws2 = X.utils.aoa_to_sheet(a2);
    ws2['!cols'] = [{ wch: 5 }, { wch: 44 }, { wch: 14 }].concat(hari.map(function () { return { wch: 11 }; })).concat([{ wch: 10 }, { wch: 11 }]);
    X.utils.book_append_sheet(wb, ws2, 'Per Lembaga');

    if (bukuSaja) return wb;
    X.writeFile(wb, 'rekap-distribusi-' + ym + '.xlsx');
  }

  /* ---------- Unduh semua (ZIP) — arsip untuk dipindah ke Google Drive ----------
     Isi ZIP: Excel rekap + semua lampiran yang sudah didekripsi (bisa langsung dibuka).
     Distribusi: per bulan → "2026-12/Rekap Distribusi 2026-12.xlsx" + "2026-12/2026-12-01 - bast.pdf"
     Absen: per periode → "2026-11-30 sd 2026-12-04/Rekap Absen ….xlsx" + scan. */

  function namaAman(s) { return String(s || 'file').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file'; }

  async function unduhZip(jenis) {
    var dist = jenis === 'distribusi';
    var list = (dist ? distData() : absenData()).rekap.slice().sort(function (a, b) {
      var x = dist ? a.tanggal : a.mulai, y = dist ? b.tanggal : b.mulai; return x < y ? -1 : 1;
    });
    if (!list.length) throw new Error('Belum ada rekap untuk diunduh.');
    var X = await loadXLSX();
    busy(true, 'Memuat modul ZIP…');
    var JSZip;
    try { JSZip = await loadScript(JSZIP_URL, 'JSZip', 'ZIP'); } finally { busy(false); }

    var zip = new JSZip(), dipakai = {}, gagal = [], tugas = [];
    function xbuf(wb) { return X.write(wb, { type: 'array', bookType: 'xlsx' }); }
    function unik(path) {
      var p = path, n = 2, dot = path.lastIndexOf('.');
      while (dipakai[p.toLowerCase()]) p = (dot > 0 ? path.slice(0, dot) + ' (' + n + ')' + path.slice(dot) : path + ' (' + n + ')'), n++;
      dipakai[p.toLowerCase()] = true;
      return p;
    }
    try {
      busy(true, 'Menyusun Excel rekap…');
      if (dist) {
        var bulan = [];
        list.forEach(function (r) { var b = r.tanggal.slice(0, 7); if (bulan.indexOf(b) < 0) bulan.push(b); });
        for (var i = 0; i < bulan.length; i++) zip.file(unik(bulan[i] + '/Rekap Distribusi ' + bulan[i] + '.xlsx'), xbuf(await eksporDistBulan(bulan[i], true)));
        list.forEach(function (r) {
          (r.lampiran || []).forEach(function (m) { tugas.push({ path: r.tanggal.slice(0, 7) + '/' + r.tanggal + ' - ' + namaAman(m.nama), m: m }); });
        });
      } else {
        for (var j = 0; j < list.length; j++) {
          var r = list[j], f = r.mulai + ' sd ' + r.selesai;
          zip.file(unik(f + '/Rekap Absen ' + f + '.xlsx'), xbuf(await eksporAbsen(r, true)));
          (r.lampiran || []).forEach(function (m) { tugas.push({ path: f + '/' + namaAman(m.nama), m: m }); });
        }
      }
      for (var k = 0; k < tugas.length; k++) {
        busy(true, 'Mengambil lampiran ' + (k + 1) + ' dari ' + tugas.length + '…');
        try { zip.file(unik(tugas[k].path), await decryptBytes(await ghRaw(tugas[k].m.path))); }
        catch (e) { gagal.push(tugas[k].path + ' — ' + e.message); }
      }
      if (gagal.length) zip.file('GAGAL DIUNDUH.txt', 'File berikut gagal diambil, unduh manual dari admin panel:\r\n\r\n' + gagal.join('\r\n'));
      var blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, function (m) { busy(true, 'Membuat ZIP… ' + Math.round(m.percent) + '%'); });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'Arsip Rekap ' + (dist ? 'Distribusi' : 'Absen') + ' ' + todayISO() + '.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    } finally { busy(false); }
    toast('ZIP terunduh: ' + list.length + ' rekap, ' + (tugas.length - gagal.length) + ' lampiran (' + ukuranFile(blob.size) + ').' + (gagal.length ? ' ' + gagal.length + ' file gagal, lihat "GAGAL DIUNDUH.txt".' : ''), gagal.length ? 'error' : undefined);
  }

  /* =====================================================
     Log Pengunjung (superadmin) — GoatCounter
     - index.html memuat script GoatCounter (tanpa cookie, tanpa data pribadi).
     - Statistik dibuka di dashboard GoatCounter.
     - Perangkat admin tidak dihitung: GoatCounter melewati browser yang
       punya localStorage "skipgc" = "t" (diset saat login admin).
     ===================================================== */

  var GOATCOUNTER = 'https://sppgkemantanagung.goatcounter.com';

  function renderLog($c) {
    var dilewati = localStorage.getItem('skipgc') === 't';
    var fitur = [
      ['fa-solid fa-chart-column', 'Ada pengunjung atau tidak', 'Jumlah kunjungan per hari; pilih rentang pendek (mis. 1 hari) untuk melihat per jam.'],
      ['fa-solid fa-mobile-screen', 'Perangkat', 'Bagian <b>Sizes</b>: HP, tablet, laptop/monitor (dari ukuran layar).'],
      ['fa-brands fa-android', 'Sistem & browser', 'Bagian <b>Systems</b> (Android, iOS, Windows) dan <b>Browsers</b>.'],
      ['fa-solid fa-link', 'Asal kunjungan', 'Bagian <b>Referrers</b> (Facebook, Google, dll.) dan <b>Locations</b>.']
    ];
    $c.html(panelHead('Log Pengunjung', 'Statistik pengunjung website lewat GoatCounter (gratis, tanpa cookie, tanpa data pribadi).') +
      '<div class="row g-3">' +
      '<div class="col-lg-7"><div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-chart-line me-2"></i>Dashboard Statistik</span></div>' +
      '<p class="mb-3">Grafik pengunjung, jam kunjungan, dan perangkat ada di dashboard GoatCounter. Login dengan email &amp; password akun GoatCounter.</p>' +
      '<a class="btn btn-primary-bgn btn-lg" href="' + GOATCOUNTER + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square me-2"></i>Buka Statistik</a>' +
      '<div class="small text-muted mt-2">' + esc(GOATCOUNTER.replace('https://', '')) + '</div></div></div>' +
      '<div class="col-lg-5"><div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-laptop me-2"></i>Perangkat ini</span></div>' +
      '<p class="mb-2">Kunjungan dari browser ini ke website <b>' + (dilewati ? 'tidak dihitung' : 'dihitung') + '</b>.</p>' +
      '<p class="small text-muted">Perangkat yang pernah login admin otomatis tidak dihitung, agar statistik hanya berisi pengunjung sungguhan.</p>' +
      '<button class="btn btn-outline-primary btn-sm" id="lgDevice">' + (dilewati ? 'Hitung kunjungan perangkat ini' : 'Jangan hitung perangkat ini') + '</button></div></div>' +
      '<div class="col-12"><div class="mcard"><div class="mcard-head"><span><i class="fa-solid fa-circle-question me-2"></i>Yang bisa dilihat di dashboard</span></div>' +
      '<div class="row g-3">' + fitur.map(function (f) {
        return '<div class="col-md-6 col-xl-3"><div class="lg-fitur"><i class="' + f[0] + '"></i><div><b>' + f[1] + '</b><small>' + f[2] + '</small></div></div></div>';
      }).join('') + '</div>' +
      '<p class="small text-muted mt-3 mb-0"><i class="fa-solid fa-circle-info me-1"></i>Laptop dan PC tidak bisa dibedakan pasti oleh layanan statistik mana pun; keduanya terlihat sebagai komputer (dibedakan dari ukuran layar).</p></div></div>' +
      '</div>');
    $c.find('#lgDevice').on('click', function () {
      if (dilewati) localStorage.removeItem('skipgc'); else localStorage.setItem('skipgc', 't');
      refresh();
    });
  }

  /* =====================================================
     Daftar tab
     ===================================================== */

  var TABS = [
    { key: 'menu', label: 'Menu & Gizi', ikon: 'fa-solid fa-bowl-food', files: ['menu'], render: renderMenu },
    { key: 'staff', label: 'Staff', ikon: 'fa-solid fa-user-tie', files: ['staff'], render: renderStaff, superOnly: true },
    { key: 'relawan', label: 'Relawan', ikon: 'fa-solid fa-people-group', files: ['relawan'], render: renderRelawan, superOnly: true },
    { key: 'absen', label: 'Rekap Absen', ikon: 'fa-solid fa-clipboard-user', files: ['absen', 'staff', 'relawan', 'distribusi'], render: renderAbsen, superOnly: true },
    { key: 'distribusi', label: 'Rekap Distribusi', ikon: 'fa-solid fa-truck-fast', files: ['distribusi', 'penerima', 'profil', 'absen'], render: renderDistribusi, superOnly: true },
    { key: 'penerima', label: 'Sekolah & 3B', ikon: 'fa-solid fa-school', files: ['penerima', 'pic'], render: renderPenerima, superOnly: true },
    { key: 'informasi', label: 'Informasi', ikon: 'fa-solid fa-circle-info', files: ['profil', 'menu'], render: renderInformasi, superOnly: true },
    { key: 'log', label: 'Log Pengunjung', ikon: 'fa-solid fa-chart-line', files: [], render: renderLog, superOnly: true },
    { key: 'admin', label: 'Admin', ikon: 'fa-solid fa-user-shield', files: ['admins'], render: renderAdmin, superOnly: true }
  ];

  /* =====================================================
     Start
     ===================================================== */

  $(function () {
    modal = new bootstrap.Modal('#formModal', { backdrop: 'static' });

    $('#formModalForm').on('submit', async function (e) {
      e.preventDefault();
      var $btn = $(this).find('[type=submit]').prop('disabled', true);
      var $err = $(this).find('.form-error').addClass('d-none');
      try { await modalSubmit(); }
      catch (err) { busy(false); $err.text(err.message).removeClass('d-none'); }
      finally { $btn.prop('disabled', false); }
    });

    $('#adminTabs').on('click', '[data-tab]', function () { openTab($(this).data('tab')); });
    $('#btnLogout').on('click', logout);
    $('#togglePass').on('click', function () {
      var $i = $('#inputPasscode');
      $i.attr('type', $i.attr('type') === 'password' ? 'text' : 'password');
    });

    $('#formLogin').on('submit', async function (e) {
      e.preventDefault();
      var pass = $('#inputPasscode').val();
      if (!pass) return;
      var $btn = $('#btnLogin').prop('disabled', true).html('<span class="spinner-border spinner-border-sm me-2"></span>Memeriksa…');
      $('#loginError').addClass('d-none');
      try {
        if (await login(pass)) showApp();
        else $('#loginError').text('Passcode salah.').removeClass('d-none');
      } catch (err) {
        $('#loginError').text(location.protocol === 'file:'
          ? 'Buka halaman ini lewat server (Live Server / GitHub Pages), bukan dari folder.'
          : 'Gagal memuat data admin. Periksa koneksi internet.').removeClass('d-none');
      } finally {
        $btn.prop('disabled', false).html('<i class="fa-solid fa-right-to-bracket me-2"></i>Masuk');
      }
    });

    if (!window.crypto || !crypto.subtle) {
      $('#viewLogin').removeClass('d-none');
      $('#loginError').text('Browser tidak mendukung enkripsi. Buka lewat https:// atau localhost dengan browser terbaru.').removeClass('d-none');
      $('#btnLogin').prop('disabled', true);
      return;
    }

    try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch (e) { session = null; }
    // Sesi lama (sebelum ada kunci data) harus login ulang
    if (session && session.token && session.dataKey) showApp(); else { sessionStorage.removeItem(SESSION_KEY); showLogin(); }
  });

})(jQuery);
