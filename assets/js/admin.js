/* =========================================================
   SPPG Kemantan Agung — Admin Panel
   - Login dengan passcode: passcode membuka (dekripsi) token GitHub
     yang tersimpan terenkripsi di data/admins.json.
   - Setiap simpan = 1 commit ke repo lewat GitHub Contents API.
   Lihat rule.md bagian "Admin Panel".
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
    profil: 'data/profil.json',
    admins: 'data/admins.json'
  };

  var JENIS_PENERIMA = ['SD/MI', 'SMP', 'SMA', 'PAUD/KB/TK', 'Posyandu (3B)'];
  var SESSION_KEY = 'sppg_admin_session';

  var session = null;   // { id, nama, role, token }
  var store = {};       // { key: { data, sha } }
  var currentTab = null;

  /* =====================================================
     Utilitas
     ===================================================== */

  function esc(s) { return $('<div>').text(s == null ? '' : String(s)).html(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isSuper() { return session && session.role === 'superadmin'; }

  function initials(nama) {
    return String(nama || '?').trim().split(/\s+/).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }

  function slug(s) {
    return String(s || 'foto').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'foto';
  }

  function formatTanggal(iso) {
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatAngka(n) {
    return Number(n || 0).toLocaleString('id-ID');
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function setPath(obj, path, val) {
    var keys = path.split('.'), o = obj;
    keys.slice(0, -1).forEach(function (k) { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    o[keys[keys.length - 1]] = val;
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

  async function encryptToken(passcode, token) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await deriveKey(passcode, salt, 'encrypt');
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key,
      new TextEncoder().encode(JSON.stringify({ token: token })));
    return { salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(ct)) };
  }

  // Mengembalikan token jika passcode cocok, null jika tidak.
  async function decryptEntry(passcode, entry, iterasi) {
    try {
      var key = await deriveKey(passcode, b64ToBytes(entry.salt), 'decrypt', iterasi);
      var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(entry.iv) }, key, b64ToBytes(entry.data));
      return JSON.parse(new TextDecoder().decode(pt)).token || null;
    } catch (e) {
      return null;
    }
  }

  function newId() { return 'adm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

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
    var r = await gh('GET', FILES[key]);
    store[key] = { data: JSON.parse(b64ToUtf8(r.content)), sha: r.sha };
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
     field: { name, label, type, required, options, help, placeholder, folder, col }
     type: text | textarea | number | date | select | lines | list | gizi | photo | password
     ===================================================== */

  function fieldHtml(f, value) {
    var id = 'f_' + f.name.replace(/\./g, '_');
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
      case 'gizi':
        var kom = f.komponen || [];
        v = v || {};
        input = '<div class="table-responsive"><table class="table table-sm gizi-input mb-0" id="' + id + '"><thead><tr><th>Komponen</th><th>Porsi Kecil</th><th>Porsi Besar</th></tr></thead><tbody>' +
          kom.map(function (k) {
            var kc = getPath(v, 'porsi_kecil.' + k.key), bs = getPath(v, 'porsi_besar.' + k.key);
            return '<tr><td>' + esc(k.label) + ' <small class="text-muted">(' + esc(k.satuan) + ')</small></td>' +
              '<td><input type="number" step="0.01" min="0" class="form-control form-control-sm" data-porsi="porsi_kecil" data-key="' + esc(k.key) + '" value="' + esc(kc == null ? '' : kc) + '" required></td>' +
              '<td><input type="number" step="0.01" min="0" class="form-control form-control-sm" data-porsi="porsi_besar" data-key="' + esc(k.key) + '" value="' + esc(bs == null ? '' : bs) + '" required></td></tr>';
          }).join('') + '</tbody></table></div>';
        break;
      case 'photo':
        var src = v || '';
        input = '<div class="d-flex align-items-center gap-3 photo-field" id="' + id + '">' +
          '<img class="photo-preview" src="' + esc(src) + '" alt="" ' + (src ? '' : 'style="visibility:hidden"') + '>' +
          '<div class="flex-grow-1"><input type="file" accept="image/*" class="form-control form-control-sm mb-2">' +
          '<input type="text" class="form-control form-control-sm photo-path" value="' + esc(src) + '" placeholder="atau path, mis. assets/img/staff/nama.jpg">' +
          '<button type="button" class="btn btn-link btn-sm text-danger p-0 mt-1 photo-clear">Hapus foto</button></div></div>';
        help = '<div class="form-text">Foto otomatis diperkecil (maks 600px) lalu diunggah saat Simpan.</div>';
        break;
      default:
        input = '<input type="' + (f.type || 'text') + '" class="form-control" id="' + id + '" value="' + esc(v) + '"' + ph + req +
          (f.type === 'number' ? ' step="any" min="0"' : '') + (f.type === 'password' ? ' autocomplete="new-password"' : '') + '>';
    }
    return '<div class="' + (f.col || 'col-12') + ' mb-3" data-field="' + esc(f.name) + '">' + label + input + help + '</div>';
  }

  function listRow(val) {
    return '<div class="list-row"><input type="text" class="form-control" value="' + esc(val) + '">' +
      '<button type="button" class="btn btn-outline-danger btn-icon list-del" aria-label="Hapus baris"><i class="fa-solid fa-xmark"></i></button></div>';
  }

  function renderFields(fields, values) {
    return '<div class="row">' + fields.map(function (f) { return fieldHtml(f, getPath(values || {}, f.name)); }).join('') + '</div>';
  }

  // Baca nilai form. Melempar Error berisi pesan jika ada yang wajib kosong.
  function readFields($root, fields) {
    var out = {};
    fields.forEach(function (f) {
      var $w = $root.find('[data-field="' + f.name + '"]');
      var val;
      switch (f.type) {
        case 'lines':
          val = $w.find('textarea').val().split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
          break;
        case 'list':
          val = $w.find('.list-row input').map(function () { return $(this).val().trim(); }).get().filter(Boolean);
          break;
        case 'gizi':
          val = { porsi_kecil: {}, porsi_besar: {} };
          $w.find('input[data-porsi]').each(function () {
            var raw = $(this).val();
            if (raw === '') throw new Error('Semua nilai gizi wajib diisi.');
            val[$(this).data('porsi')][$(this).data('key')] = Number(raw);
          });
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
    .on('click', '.list-add', function () { $(this).prev('.list-field').append(listRow('')); })
    .on('click', '.list-del', function () {
      var $f = $(this).closest('.list-field');
      if ($f.find('.list-row').length > 1) $(this).closest('.list-row').remove();
      else $(this).siblings('input').val('');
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

  /* ---------- Modal form ---------- */

  var modal, modalSubmit;

  function openForm(opts) {
    var $m = $('#formModal');
    $m.find('.modal-title').text(opts.title);
    $m.find('.modal-body').html((opts.intro ? '<p class="text-muted">' + opts.intro + '</p>' : '') + renderFields(opts.fields, opts.values));
    $m.find('.form-error').addClass('d-none');
    modalSubmit = async function () {
      var vals = readFields($m.find('.modal-body'), opts.fields);
      await opts.onSubmit(vals);
    };
    modal.show();
  }

  /* =====================================================
     Login & sesi
     ===================================================== */

  async function login(passcode) {
    var auth = await $.ajax({ url: FILES.admins, dataType: 'json', cache: false });
    var iterasi = (auth.kdf && auth.kdf.iterasi) || CONFIG.iterasi;
    var list = auth.admins || [];
    for (var i = 0; i < list.length; i++) {
      var token = await decryptEntry(passcode, list[i], iterasi);
      if (token) {
        session = { id: list[i].id, nama: list[i].nama, role: list[i].role, token: token };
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
    var $c = $('#adminContent').html('<div class="text-center p-5"><div class="spinner-border text-primary"></div></div>');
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

  function menuFields(komponen) {
    return [
      { name: 'tanggal', label: 'Tanggal', type: 'date', required: true, col: 'col-md-6' },
      { name: 'menu', label: 'Daftar menu', type: 'list', required: true },
      { name: 'komposisi', label: 'Komposisi', type: 'text', placeholder: 'mis. Nasi putih + ayam + tahu + kol & timun + semangka' },
      { name: 'gizi', label: 'Nilai gizi', type: 'gizi', komponen: komponen, required: true },
      { name: 'catatan', label: 'Catatan (opsional)', type: 'text' }
    ];
  }

  function renderMenu($c) {
    var data = store.menu.data;
    var list = (data.daftar_menu || []).map(function (m, i) { return { m: m, i: i }; })
      .sort(function (a, b) { return a.m.tanggal < b.m.tanggal ? 1 : -1; });

    $c.html(panelHead('Menu & Nilai Gizi', 'Satu tanggal = satu menu. Menu hari ini tampil otomatis di website.',
      '<button class="btn btn-primary-bgn" id="btnAddMenu"><i class="fa-solid fa-plus me-1"></i>Tambah Menu</button>') +
      '<div class="table-wrap"><table class="table table-admin table-hover"><thead><tr><th>Tanggal</th><th>Menu</th><th>Kalori (K / B)</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      (list.length ? list.map(function (x) {
        var g = x.m.gizi || {};
        return '<tr><td class="text-nowrap">' + esc(formatTanggal(x.m.tanggal)) + '</td>' +
          '<td>' + esc((x.m.menu || []).join(', ')) + '</td>' +
          '<td class="text-nowrap">' + esc(getPath(g, 'porsi_kecil.kalori')) + ' / ' + esc(getPath(g, 'porsi_besar.kalori')) + '</td>' +
          '<td class="actions">' + actionBtns(x.i, { dup: true }) + '</td></tr>';
      }).join('') : '<tr><td colspan="4" class="text-center text-muted p-4">Belum ada menu.</td></tr>') +
      '</tbody></table></div>');

    $c.find('#btnAddMenu').on('click', function () { menuForm(null); });
    $c.find('[data-act]').on('click', run(async function () {
      var i = +$(this).data('i'), act = $(this).data('act');
      var item = data.daftar_menu[i];
      if (act === 'edit') menuForm(i);
      if (act === 'dup') menuForm(null, $.extend(clone(item), { tanggal: '' }));
      if (act === 'del' && confirmBox('Hapus menu tanggal ' + formatTanggal(item.tanggal) + '?')) {
        var draft = clone(data); draft.daftar_menu.splice(i, 1);
        await saveFile('menu', draft, 'Hapus menu ' + item.tanggal);
        refresh();
      }
    }));
  }

  function menuForm(index, preset) {
    var data = store.menu.data;
    var editing = index != null;
    var values = editing ? data.daftar_menu[index] : (preset || { tanggal: '', menu: [''] });
    openForm({
      title: editing ? 'Edit Menu' : 'Tambah Menu',
      fields: menuFields(data.komponen_gizi || []),
      values: values,
      onSubmit: async function (v) {
        var dup = (data.daftar_menu || []).some(function (m, i) { return m.tanggal === v.tanggal && i !== index; });
        if (dup) throw new Error('Menu untuk tanggal ' + formatTanggal(v.tanggal) + ' sudah ada. Edit menu tersebut saja.');
        var entry = { tanggal: v.tanggal, menu: v.menu, komposisi: v.komposisi || '', gizi: v.gizi, catatan: v.catatan || '' };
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
    { name: 'nama', label: 'Nama lengkap & gelar', type: 'text', required: true, placeholder: 'mis. Saripuddin, S.H.' },
    { name: 'jabatan', label: 'Jabatan', type: 'text', required: true },
    { name: 'deskripsi', label: 'Deskripsi tugas', type: 'textarea', rows: 2 },
    { name: 'foto', label: 'Foto', type: 'photo' }
  ];

  function renderStaff($c) {
    var data = store.staff.data;
    $c.html(panelHead('Staff', 'Urutan di sini = urutan tampil di website.',
      '<button class="btn btn-primary-bgn" id="btnAdd"><i class="fa-solid fa-plus me-1"></i>Tambah Staff</button>') +
      '<div class="table-wrap"><table class="table table-admin table-hover"><thead><tr><th></th><th>Nama</th><th>Jabatan</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      data.map(function (s, i) {
        return '<tr><td style="width:56px">' + thumbHtml(s.nama, s.foto) + '</td><td class="fw-semibold">' + esc(s.nama) + '</td><td>' + esc(s.jabatan) + '</td>' +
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
        var entry = { nama: v.nama, jabatan: v.jabatan, foto: v.foto, deskripsi: v.deskripsi || '' };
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
     TAB: Penerima manfaat (sekolah & 3B)
     ===================================================== */

  var PENERIMA_FIELDS = [
    { name: 'nama', label: 'Nama sekolah / posyandu', type: 'text', required: true },
    { name: 'jenis', label: 'Jenis', type: 'select', options: JENIS_PENERIMA, required: true },
    { name: 'porsi_kecil', label: 'Jumlah porsi kecil', type: 'number', col: 'col-md-6' },
    { name: 'porsi_besar', label: 'Jumlah porsi besar', type: 'number', col: 'col-md-6' }
  ];

  function renderPenerima($c) {
    var data = store.penerima.data;
    var tk = 0, tb = 0;
    data.forEach(function (p) { tk += +p.porsi_kecil || 0; tb += +p.porsi_besar || 0; });

    var tiles = [
      { num: data.length, lbl: 'Lembaga' },
      { num: tk, lbl: 'Porsi kecil' },
      { num: tb, lbl: 'Porsi besar' },
      { num: tk + tb, lbl: 'Total penerima' }
    ];

    $c.html(panelHead('Sekolah & 3B', 'Daftar sekolah dan posyandu (3B: ibu hamil, ibu menyusui, balita) yang dijangkau.',
      '<button class="btn btn-primary-bgn" id="btnAdd"><i class="fa-solid fa-plus me-1"></i>Tambah</button>') +
      '<div class="row g-2 mb-3">' + tiles.map(function (t) {
        return '<div class="col-6 col-md-3"><div class="summary-tile"><div class="num">' + formatAngka(t.num) + '</div><div class="lbl">' + t.lbl + '</div></div></div>';
      }).join('') + '</div>' +
      '<div class="table-wrap"><table class="table table-admin table-hover"><thead><tr><th>#</th><th>Nama</th><th>Jenis</th><th class="text-end">Kecil</th><th class="text-end">Besar</th><th class="text-end">Total</th><th class="text-end">Aksi</th></tr></thead><tbody>' +
      data.map(function (p, i) {
        var k = +p.porsi_kecil || 0, b = +p.porsi_besar || 0;
        return '<tr><td>' + (i + 1) + '</td><td>' + esc(p.nama) + '</td><td class="text-nowrap">' + esc(p.jenis) + '</td>' +
          '<td class="text-end">' + formatAngka(k) + '</td><td class="text-end">' + formatAngka(b) + '</td><td class="text-end fw-bold">' + formatAngka(k + b) + '</td>' +
          '<td class="actions">' + actionBtns(i, { move: true }) + '</td></tr>';
      }).join('') + '</tbody></table></div>');

    $c.find('#btnAdd').on('click', function () { penerimaForm(null); });
    $c.find('[data-act]').on('click', run(async function () {
      var i = +$(this).data('i'), act = $(this).data('act'), draft = clone(data);
      if (act === 'edit') return penerimaForm(i);
      if (act === 'up' || act === 'down') {
        if (!moveItem(draft, i, act === 'up' ? -1 : 1)) return;
        await saveFile('penerima', draft, 'Ubah urutan penerima manfaat');
      }
      if (act === 'del') {
        if (!confirmBox('Hapus ' + data[i].nama + '?')) return;
        draft.splice(i, 1);
        await saveFile('penerima', draft, 'Hapus penerima ' + data[i].nama);
      }
      refresh();
    }));
  }

  function penerimaForm(index) {
    var editing = index != null;
    openForm({
      title: editing ? 'Edit Penerima Manfaat' : 'Tambah Penerima Manfaat',
      fields: PENERIMA_FIELDS,
      values: editing ? store.penerima.data[index] : { jenis: JENIS_PENERIMA[0] },
      onSubmit: async function (v) {
        var entry = { nama: v.nama, jenis: v.jenis, porsi_kecil: v.porsi_kecil || 0, porsi_besar: v.porsi_besar || 0 };
        var draft = clone(store.penerima.data);
        if (editing) draft[index] = entry; else draft.push(entry);
        await saveFile('penerima', draft, (editing ? 'Edit' : 'Tambah') + ' penerima ' + v.nama);
        modal.hide(); refresh();
      }
    });
  }

  /* =====================================================
     TAB: Informasi (profil, alamat, kontak, aturan konsumsi)
     ===================================================== */

  var PROFIL_FIELDS = [
    { name: 'nama_singkat', label: 'Nama singkat', type: 'text', required: true, col: 'col-md-6' },
    { name: 'naungan', label: 'Naungan', type: 'text', col: 'col-md-6' },
    { name: 'nama_lengkap', label: 'Nama lengkap', type: 'text', required: true },
    { name: 'label_lokasi', label: 'Label lokasi (hero)', type: 'text' },
    { name: 'tagline', label: 'Tagline', type: 'text' },
    { name: 'deskripsi', label: 'Deskripsi', type: 'textarea', rows: 4 },
    { name: 'visi', label: 'Visi', type: 'textarea', rows: 2 },
    { name: 'misi', label: 'Misi', type: 'lines', rows: 5 },
    { name: 'alamat.jalan', label: 'Alamat (desa / jalan)', type: 'text', col: 'col-md-6' },
    { name: 'alamat.kecamatan', label: 'Kecamatan', type: 'text', col: 'col-md-6' },
    { name: 'alamat.kabupaten', label: 'Kabupaten', type: 'text', col: 'col-md-4' },
    { name: 'alamat.provinsi', label: 'Provinsi', type: 'text', col: 'col-md-4' },
    { name: 'alamat.kode_pos', label: 'Kode pos', type: 'text', col: 'col-md-4' },
    { name: 'maps_embed', label: 'URL embed Google Maps', type: 'text', help: 'Google Maps → Bagikan → Sematkan peta → salin URL di dalam src="…"' },
    { name: 'maps_link', label: 'URL link Google Maps', type: 'text' },
    { name: 'jam_operasional', label: 'Jam operasional', type: 'text' },
    { name: 'kontak.email', label: 'Email', type: 'email', col: 'col-md-6' },
    { name: 'kontak.telepon', label: 'Telepon', type: 'text', col: 'col-md-6' },
    { name: 'kontak.whatsapp', label: 'WhatsApp', type: 'text', col: 'col-md-6', placeholder: '62812xxxxxxx' },
    { name: 'kontak.instagram.username', label: 'Username Instagram', type: 'text', col: 'col-md-6', placeholder: 'tanpa @' },
    { name: 'kontak.tiktok.username', label: 'Username TikTok', type: 'text', col: 'col-md-6', placeholder: 'tanpa @' }
  ];

  var ATURAN_FIELDS = [
    { name: 'batas_konsumsi', label: 'Batas jam konsumsi', type: 'time', required: true, col: 'col-md-6' },
    { name: 'zona_waktu', label: 'Zona waktu (label)', type: 'text', col: 'col-md-6' },
    { name: 'pesan_peringatan', label: 'Pesan peringatan', type: 'text' },
    { name: 'aturan', label: 'Aturan (baris 1 = teks kecil, baris 2 = teks besar)', type: 'lines', rows: 2 }
  ];

  function renderInformasi($c) {
    $c.html(panelHead('Informasi', 'Profil, alamat, kontak, dan aturan konsumsi.') +
      '<form id="formProfil" class="card-bgn mb-4" novalidate><h3 class="card-bgn-title">Profil, Alamat & Kontak</h3>' +
      renderFields(PROFIL_FIELDS, store.profil.data) +
      '<button class="btn btn-primary-bgn"><i class="fa-solid fa-floppy-disk me-1"></i>Simpan Profil</button></form>' +
      '<form id="formAturan" class="card-bgn" novalidate><h3 class="card-bgn-title">Aturan Konsumsi</h3>' +
      renderFields(ATURAN_FIELDS, store.menu.data) +
      '<button class="btn btn-primary-bgn"><i class="fa-solid fa-floppy-disk me-1"></i>Simpan Aturan</button></form>');

    $c.find('#formProfil').on('submit', run(async function (e) {
      e.preventDefault();
      var v = readFields($(this), PROFIL_FIELDS);
      var draft = clone(store.profil.data);
      PROFIL_FIELDS.forEach(function (f) { setPath(draft, f.name, getPath(v, f.name)); });
      ['instagram', 'tiktok'].forEach(function (s) {
        var u = String(getPath(draft, 'kontak.' + s + '.username') || '').replace(/^@/, '');
        setPath(draft, 'kontak.' + s + '.username', u);
        setPath(draft, 'kontak.' + s + '.url', !u ? '' :
          s === 'instagram' ? 'https://www.instagram.com/' + u : 'https://www.tiktok.com/@' + u);
      });
      await saveFile('profil', draft, 'Update informasi profil');
    }));

    $c.find('#formAturan').on('submit', run(async function (e) {
      e.preventDefault();
      var v = readFields($(this), ATURAN_FIELDS);
      var draft = clone(store.menu.data);
      $.extend(draft, v);
      await saveFile('menu', draft, 'Update aturan konsumsi');
    }));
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
      var v = readFields($(this), [
        { name: 'nama', label: 'Nama admin', required: true }, { name: 'passcode', label: 'Passcode', required: true },
        { name: 'ulang', label: 'Ulangi passcode', required: true }, { name: 'role', label: 'Level' }]);
      busy(true, 'Memeriksa passcode…');
      try { await cekPasscodeBaru(v.passcode, v.ulang, null); } finally { busy(false); }
      var enc = await encryptToken(v.passcode, session.token);
      var draft = clone(auth);
      draft.admins.push($.extend({ id: newId(), nama: v.nama, role: v.role }, enc));
      await saveFile('admins', draft, 'Tambah admin ' + v.nama + ' (' + v.role + ')');
      refresh();
    }));

    $c.find('#formMyPass').on('submit', run(async function (e) {
      e.preventDefault();
      var v = readFields($(this), [{ name: 'passcode', label: 'Passcode baru', required: true }, { name: 'ulang', label: 'Ulangi', required: true }]);
      busy(true, 'Memeriksa passcode…');
      try { await cekPasscodeBaru(v.passcode, v.ulang, session.id); } finally { busy(false); }
      var enc = await encryptToken(v.passcode, session.token);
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

      busy(true, 'Memeriksa token & passcode…');
      try {
        var milikSaya = auth.admins.filter(function (a) { return a.id === session.id; })[0];
        if (!(await decryptEntry(mine, milikSaya, auth.kdf && auth.kdf.iterasi))) throw new Error('Passcode Anda salah.');
        await gh('GET', FILES.admins, null, token); // pastikan token baru bisa akses repo

        var draft = clone(auth), sisa = [];
        for (var i = 0; i < draft.admins.length; i++) {
          var a = draft.admins[i];
          var pass = a.id === session.id ? mine : $f.find('[data-field="p_' + a.id + '"] input').val();
          if (!pass) continue; // kosong = admin dihapus
          sisa.push($.extend(a, await encryptToken(pass, token)));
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
    { key: 'penerima', label: 'Sekolah & 3B', ikon: 'fa-solid fa-school', files: ['penerima'], render: renderPenerima, superOnly: true },
    { key: 'informasi', label: 'Informasi', ikon: 'fa-solid fa-circle-info', files: ['profil', 'menu'], render: renderInformasi, superOnly: true },
    { key: 'admin', label: 'Admin', ikon: 'fa-solid fa-user-shield', files: ['admins'], render: renderAdmin, superOnly: true }
  ];

  /* =====================================================
     Start
     ===================================================== */

  $(function () {
    modal = new bootstrap.Modal('#formModal');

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
    if (session && session.token) showApp(); else showLogin();
  });

})(jQuery);
