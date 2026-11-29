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
      if (key === 'pic' && e.status === 404) store[key] = { data: {}, sha: undefined };
      else throw e;
    }
    if (key === 'pic') store.pic.plain = await decryptData(store.pic.data);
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

  async function savePic(plain, pesan) {
    var enc = await encryptData(plain);
    await saveFile('pic', {
      versi: 1,
      keterangan: 'Data PIC terenkripsi. Hanya bisa dibaca lewat admin panel.',
      iv: enc.iv, data: enc.data
    }, pesan);
    store.pic.plain = plain;
  }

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

  function renderMenu($c) {
    var data = store.menu.data, today = todayISO();
    var list = (data.daftar_menu || []).map(function (m, i) { return { m: m, i: i }; })
      .sort(function (a, b) { return a.m.tanggal < b.m.tanggal ? 1 : -1; });
    var hariIni = list.filter(function (x) { return x.m.tanggal === today; })[0];
    var akanDatang = list.filter(function (x) { return x.m.tanggal > today; }).length;

    $c.html(panelHead('Menu & Nilai Gizi', 'Satu tanggal = satu menu. Menu hari ini tampil otomatis di website.',
      '<button class="btn btn-primary-bgn btn-lg" id="btnAddMenu"><i class="fa-solid fa-plus me-1"></i>Tambah Menu</button>') +
      '<div class="row g-2 mb-3">' +
      '<div class="col-md-4"><div class="summary-tile ' + (hariIni ? '' : 'tile-warn') + '"><div class="lbl">Menu hari ini</div><div class="fw-bold">' +
      (hariIni ? esc((hariIni.m.menu || []).slice(0, 3).join(', ')) + '…' : '<i class="fa-solid fa-triangle-exclamation me-1"></i>Belum diisi') + '</div></div></div>' +
      '<div class="col-6 col-md-4"><div class="summary-tile"><div class="num">' + akanDatang + '</div><div class="lbl">Menu terjadwal ke depan</div></div></div>' +
      '<div class="col-6 col-md-4"><div class="summary-tile"><div class="num">' + list.length + '</div><div class="lbl">Total riwayat menu</div></div></div></div>' +
      '<div class="toolbar mb-2"><div class="input-group"><span class="input-group-text"><i class="fa-solid fa-magnifying-glass"></i></span>' +
      '<input type="search" class="form-control" id="menuCari" placeholder="Cari menu atau tanggal…" value="' + esc(menuFilter) + '"></div></div>' +
      '<div class="table-wrap"><table class="table table-admin table-hover"><thead><tr><th>Tanggal</th><th>Menu</th><th class="text-end">Kalori K / B</th><th class="text-end">Aksi</th></tr></thead><tbody id="menuRows"></tbody></table></div>');

    function rows() {
      var q = norm(menuFilter);
      var r = list.filter(function (x) {
        return !q || norm(x.m.tanggal + ' ' + formatTanggal(x.m.tanggal) + ' ' + (x.m.menu || []).join(' ')).indexOf(q) >= 0;
      });
      $('#menuRows').html(r.length ? r.map(function (x) {
        var g = x.m.gizi || {}, t = x.m.tanggal;
        var badge = t === today ? '<span class="badge text-bg-success ms-1">Hari ini</span>' : t > today ? '<span class="badge text-bg-info ms-1">Terjadwal</span>' : '';
        return '<tr><td class="text-nowrap">' + esc(formatTanggal(t)) + badge + '</td>' +
          '<td>' + esc((x.m.menu || []).join(', ')) + '</td>' +
          '<td class="text-end text-nowrap">' + formatAngka(getPath(g, 'porsi_kecil.kalori'), true) + ' / ' + formatAngka(getPath(g, 'porsi_besar.kalori'), true) + '</td>' +
          '<td class="actions">' + actionBtns(x.i, { dup: true }) + '</td></tr>';
      }).join('') : '<tr><td colspan="4" class="text-center text-muted p-4">Tidak ada menu yang cocok.</td></tr>');
    }
    rows();

    $c.find('#menuCari').on('input', function () { menuFilter = $(this).val(); rows(); });
    $c.find('#btnAddMenu').on('click', function () { menuForm(null); });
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
    $c.html(panelHead('Staff', 'Urutan di sini = urutan tampil di website.',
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
    { name: 'peran', label: 'Peran', type: 'select', options: [{ value: '', label: 'Anggota' }, { value: 'Koordinator', label: 'Koordinator' }] },
    { name: 'foto', label: 'Foto', type: 'photo' }
  ];

  function renderRelawan($c) {
    var data = store.relawan.data;
    var total = data.reduce(function (a, t) { return a + (t.anggota || []).length; }, 0);
    $c.html(panelHead('Relawan', 'Total <strong>' + total + '</strong> relawan dalam <strong>' + data.length + '</strong> tim.',
      '<button class="btn btn-primary-bgn" id="btnAddTim"><i class="fa-solid fa-plus me-1"></i>Tambah Tim</button>') +
      data.map(function (t, ti) {
        var ang = t.anggota || [];
        return '<div class="card team-card mb-3"><div class="card-header">' +
          '<i class="' + esc(t.ikon || 'fa-solid fa-users') + ' text-primary"></i>' +
          '<strong class="me-auto">' + esc(t.tim) + ' <span class="text-muted fw-normal small">(' + ang.length + ' orang)</span></strong>' +
          '<span class="actions" data-tim="' + ti + '">' + actionBtns(ti, { move: true }) +
          ' <button class="btn btn-primary-bgn btn-sm" data-act="addm" data-i="' + ti + '"><i class="fa-solid fa-user-plus me-1"></i>Anggota</button></span></div>' +
          '<ul class="list-group list-group-flush">' + (ang.length ? ang.map(function (m, mi) {
            return '<li class="list-group-item d-flex align-items-center gap-2">' + thumbHtml(m.nama, m.foto) +
              '<span class="me-auto">' + esc(m.nama) + (m.peran ? ' <span class="badge text-bg-warning">' + esc(m.peran) + '</span>' : '') + '</span>' +
              '<span class="actions" data-tim="' + ti + '" data-anggota="1">' + actionBtns(mi, { move: true }) + '</span></li>';
          }).join('') : '<li class="list-group-item text-muted small">Belum ada anggota.</li>') + '</ul></div>';
      }).join(''));

    $c.find('#btnAddTim').on('click', function () { timForm(null); });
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
        v.foto = await resolvePhoto(v.foto, 'relawan', v.nama);
        var entry = { nama: v.nama, peran: v.peran || '', foto: v.foto };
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

    $c.html(panelHead('Sekolah & 3B', 'Sekolah dan posyandu (3B: ibu hamil, ibu menyusui, balita) yang dijangkau.',
      '<div class="d-flex gap-2"><button class="btn btn-outline-primary" id="btnCsv"><i class="fa-solid fa-file-csv me-1"></i>Unduh CSV</button>' +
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
    $c.find('#btnCsv').on('click', function () {
      var cell = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; };
      var lines = [['No', 'Nama', 'Jenis', 'Porsi Kecil', 'Porsi Besar', 'Total', 'PIC Nama', 'PIC Jabatan', 'PIC HP'].map(cell).join(',')];
      data.forEach(function (p, i) {
        var c = pic[p.id] || {}, k = +p.porsi_kecil || 0, b = +p.porsi_besar || 0;
        lines.push([i + 1, p.nama, p.jenis, k, b, k + b, c.nama, c.jabatan, c.hp].map(cell).join(','));
      });
      var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'penerima-manfaat-' + todayISO() + '.csv';
      a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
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
        { name: 'tagline', label: 'Tagline', type: 'text' }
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
      desc: 'Peringatan masa konsumsi dan banner aturan di section Menu Hari Ini.',
      fields: [
        { name: 'batas_konsumsi', label: 'Batas jam konsumsi', type: 'time', required: true, col: 'col-md-6' },
        { name: 'zona_waktu', label: 'Zona waktu (label)', type: 'text', col: 'col-md-6' },
        { name: 'pesan_peringatan', label: 'Pesan peringatan', type: 'textarea', rows: 2 },
        { name: 'aturan', label: 'Banner aturan', type: 'lines', rows: 2, help: 'Baris 1 = teks kecil, baris 2 = teks besar.' }
      ]
    }
  ];

  var infoAktif = 'identitas';

  function renderInformasi($c) {
    $c.html(panelHead('Informasi', 'Pilih bagian yang ingin diubah. Setiap bagian disimpan terpisah.') +
      '<div class="info-layout"><div class="list-group info-nav">' + INFO_SECTIONS.map(function (s) {
        return '<button type="button" class="list-group-item list-group-item-action" data-sec="' + s.key + '"><i class="' + s.ikon + ' me-2"></i>' + esc(s.label) + '</button>';
      }).join('') + '</div><div class="info-body" id="infoBody"></div></div>');

    function tampil(key) {
      infoAktif = key;
      var s = INFO_SECTIONS.filter(function (x) { return x.key === key; })[0];
      $c.find('.info-nav [data-sec]').removeClass('active').filter('[data-sec="' + key + '"]').addClass('active');
      $('#infoBody').html('<form class="card-bgn" novalidate><h3 class="card-bgn-title"><i class="' + s.ikon + ' me-2"></i>' + esc(s.label) + '</h3>' +
        '<p class="text-muted small">' + esc(s.desc) + '</p>' + renderFields(s.fields, store[s.file].data) + (s.extra || '') +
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
        var v = readFields($f, s.fields);
        var draft = clone(store[s.file].data);
        s.fields.forEach(function (f) { setPath(draft, f.name, getPath(v, f.name)); });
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
    $c.html(panelHead('Admin', 'Admin hanya bisa mengelola menu. Superadmin bisa mengelola semuanya.') +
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
     Daftar tab
     ===================================================== */

  var TABS = [
    { key: 'menu', label: 'Menu & Gizi', ikon: 'fa-solid fa-bowl-food', files: ['menu'], render: renderMenu },
    { key: 'staff', label: 'Staff', ikon: 'fa-solid fa-user-tie', files: ['staff'], render: renderStaff, superOnly: true },
    { key: 'relawan', label: 'Relawan', ikon: 'fa-solid fa-people-group', files: ['relawan'], render: renderRelawan, superOnly: true },
    { key: 'penerima', label: 'Sekolah & 3B', ikon: 'fa-solid fa-school', files: ['penerima', 'pic'], render: renderPenerima, superOnly: true },
    { key: 'informasi', label: 'Informasi', ikon: 'fa-solid fa-circle-info', files: ['profil', 'menu'], render: renderInformasi, superOnly: true },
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
