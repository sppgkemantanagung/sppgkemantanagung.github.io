/* =========================================================
   SPPG Kemantan Agung — Script utama
   Semua konten dibaca dari folder /data (JSON). Lihat rule.md.
   ========================================================= */
(function ($) {
  'use strict';

  var DATA_PATH = 'data/';
  var TIMEZONE = 'Asia/Jakarta';

  // Selalu ambil JSON terbaru (hindari cache GitHub Pages / browser)
  $.ajaxSetup({ cache: false });

  /* ---------------- Utilitas ---------------- */

  function esc(str) {
    return $('<div>').text(str == null ? '' : String(str)).html();
  }

  function initials(nama) {
    return String(nama || '?').trim().split(/\s+/).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }

  function avatar(nama, foto, size) {
    var cls = 'avatar' + (size ? ' ' + size : '');
    if (foto) {
      // Jika foto gagal dimuat, diganti inisial (lihat listener "error" di initUI)
      return '<div class="' + cls + '"><img src="' + esc(foto) + '" alt="' + esc(nama) + '" loading="lazy" ' +
        'data-initial="' + esc(initials(nama)) + '"></div>';
    }
    return '<div class="' + cls + '">' + esc(initials(nama)) + '</div>';
  }

  // Tanggal "hari ini" menurut WIB dalam format YYYY-MM-DD
  function todayWIB() {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    return parts; // en-CA => YYYY-MM-DD
  }

  // Menit sejak tengah malam menurut WIB
  function nowMinutesWIB() {
    var p = new Intl.DateTimeFormat('en-GB', {
      timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date()).split(':');
    return (parseInt(p[0], 10) % 24) * 60 + parseInt(p[1], 10);
  }

  function formatTanggal(iso) {
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatAngka(n) {
    var num = Number(n);
    if (isNaN(num)) return esc(n);
    return num.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function loadJSON(file) {
    return $.getJSON(DATA_PATH + file);
  }

  function showError($el, pesan) {
    $el.html('<div class="col-12 empty-state"><i class="fa-solid fa-triangle-exclamation me-2"></i>' + esc(pesan) + '</div>');
  }

  /* ---------------- Log kunjungan (anonim) ----------------
     Dikirim ke Google Apps Script (tools/log-pengunjung.gs) jika
     profil.json punya "log_url". Tidak ada IP/nama/cookie; ID pengunjung
     = kode acak di localStorage. Perangkat admin tidak dihitung. */

  function deteksiPerangkat(ua) {
    var tablet = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ||
      (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    var perangkat = tablet ? 'Tablet' : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'HP' : 'Komputer';
    var m, os = 'Lainnya';
    if ((m = ua.match(/Android\s(\d+)/))) os = 'Android ' + m[1];
    else if (/iPhone|iPad|iPod/.test(ua) || (tablet && /Macintosh/.test(ua))) os = 'iOS';
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/Mac OS X/.test(ua)) os = 'macOS';
    else if (/Linux/.test(ua)) os = 'Linux';
    var b = [
      [/FBAN|FBAV|FB_IAB/, 'Facebook (aplikasi)'], [/Instagram/, 'Instagram (aplikasi)'], [/TikTok|musical_ly/i, 'TikTok (aplikasi)'],
      [/SamsungBrowser/, 'Samsung Internet'], [/MiuiBrowser/, 'Mi Browser'], [/UCBrowser/, 'UC Browser'],
      [/OPR\/|Opera/, 'Opera'], [/Edg\//, 'Edge'], [/CriOS|Chrome\//, 'Chrome'], [/FxiOS|Firefox\//, 'Firefox'], [/Safari\//, 'Safari']
    ].filter(function (x) { return x[0].test(ua); })[0];
    return { perangkat: perangkat, os: os, browser: b ? b[1] : 'Lainnya' };
  }

  function catatKunjungan(url) {
    try {
      if (!url || !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) return;
      if (location.protocol === 'file:' || /^(localhost|127\.|10\.|192\.168\.)/.test(location.hostname)) return;
      if (localStorage.getItem('sppg_tanpa_log') === '1') return;
      var ua = navigator.userAgent || '';
      if (navigator.webdriver || /bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(ua)) return;

      var acak = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };
      var pid = localStorage.getItem('sppg_pid'), baru = !pid;
      if (!pid) { pid = acak(); localStorage.setItem('sppg_pid', pid); }
      var ref = '';
      try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) { ref = ''; }
      if (ref === location.hostname) ref = '';
      var q = new URLSearchParams(location.search);
      var dasar = $.extend({
        kunjungan: acak(), pengunjung: pid,
        halaman: location.pathname + (location.hash || ''), judul: document.title,
        sumber: q.get('utm_source') || q.get('src') || ref || 'Langsung',
        layar: screen.width + 'x' + screen.height,
        bahasa: navigator.language || '',
        zona: (Intl.DateTimeFormat().resolvedOptions().timeZone || ''),
        koneksi: (navigator.connection && navigator.connection.effectiveType) || '',
        ua: ua
      }, deteksiPerangkat(ua));
      var kirim = function (data) {
        var body = JSON.stringify(data);
        if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return;
        fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, body: body }).catch(function () {});
      };
      kirim($.extend({ jenis: 'view', baru: baru }, dasar));

      var mulai = Date.now(), scroll = 0, selesai = false;
      $(window).on('scroll.log', function () {
        var h = document.documentElement.scrollHeight - window.innerHeight;
        if (h > 0) scroll = Math.max(scroll, Math.round(window.scrollY / h * 100));
      });
      var akhir = function () {
        if (selesai) return;
        selesai = true;
        kirim({ jenis: 'end', kunjungan: dasar.kunjungan, pengunjung: pid, durasi: Math.round((Date.now() - mulai) / 1000), scroll: scroll, ua: ua });
      };
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') akhir(); });
      window.addEventListener('pagehide', akhir);
    } catch (e) { /* log tidak boleh mengganggu website */ }
  }

  /* ---------------- Profil ---------------- */

  function renderProfil(p) {
    profilData = p || {};
    catatKunjungan(profilData.log_url);
    // Isi semua elemen [data-bind="key"] dengan nilai teks dari profil.json
    $('[data-bind]').each(function () {
      var key = $(this).data('bind');
      if (p[key] != null && typeof p[key] !== 'object') $(this).text(p[key]);
    });

    if (p.nama_singkat) document.title = p.nama_singkat + ' | ' + (p.naungan || 'Badan Gizi Nasional');
    if (p.logo) $('#brandLogo').html('<img src="' + esc(p.logo) + '" alt="Logo">');

    // Logo mitra (BGN, MBG, SPPG). File yang belum ada otomatis disembunyikan.
    $('#logoMitra').html((p.logo_mitra || []).filter(function (l) { return l.file; }).map(function (l) {
      return '<img src="' + esc(l.file) + '" alt="Logo ' + esc(l.nama) + '" title="' + esc(l.nama) + '" data-hide-on-error>';
    }).join(''));

    $('#misi').html((p.misi || []).map(function (m) { return '<li>' + esc(m) + '</li>'; }).join(''));

    var a = p.alamat || {};
    var alamat = [a.jalan, 'Kec. ' + (a.kecamatan || ''), a.kabupaten, a.provinsi, a.kode_pos]
      .filter(function (x) { return x && x !== 'Kec. '; }).join(', ');
    $('#alamatLengkap').text(alamat);

    if (p.maps_embed) $('#petaLokasi').attr('src', p.maps_embed);
    if (p.maps_link) $('#linkMaps').attr('href', p.maps_link); else $('#linkMaps').hide();

    renderKontak(p.kontak || {});
  }

  function renderKontak(k) {
    var items = [];
    if (k.email) items.push({ ikon: 'fa-solid fa-envelope', label: 'Email', nilai: k.email, url: 'mailto:' + k.email });
    if (k.whatsapp) items.push({ ikon: 'fa-brands fa-whatsapp', label: 'WhatsApp', nilai: k.whatsapp, url: 'https://wa.me/' + String(k.whatsapp).replace(/\D/g, '') });
    if (k.telepon) items.push({ ikon: 'fa-solid fa-phone', label: 'Telepon', nilai: k.telepon, url: 'tel:' + k.telepon });
    if (k.instagram && k.instagram.username) items.push({ ikon: 'fa-brands fa-instagram', label: 'Instagram', nilai: '@' + k.instagram.username, url: k.instagram.url });
    if (k.tiktok && k.tiktok.username) items.push({ ikon: 'fa-brands fa-tiktok', label: 'TikTok', nilai: '@' + k.tiktok.username, url: k.tiktok.url });

    $('#daftarKontak').html(items.map(function (it) {
      return '<div class="col-sm-6 col-lg-3"><a class="contact-card" href="' + esc(it.url) + '" target="_blank" rel="noopener">' +
        '<i class="' + it.ikon + '"></i><div><div class="contact-label">' + esc(it.label) + '</div>' +
        '<div class="contact-value">' + esc(it.nilai) + '</div></div></a></div>';
    }).join(''));
  }

  /* ---------------- Staff ---------------- */

  function renderStaff(list) {
    if (!list.length) return showError($('#daftarStaff'), 'Data staff belum tersedia.');
    $('#daftarStaff').html(list.map(function (s, i) {
      return '<div class="col-sm-6 col-lg-4 col-xl"><div class="card-bgn person-card" role="button" tabindex="0" data-staff="' + i + '" aria-label="Lihat profil ' + esc(s.nama) + '">' +
        avatar(s.nama, s.foto) +
        '<div class="person-name">' + esc(s.nama) + '</div>' +
        '<div class="person-role">' + esc(s.jabatan) + '</div>' +
        (s.moto ? '<blockquote class="person-moto">“' + esc(s.moto) + '”</blockquote>' : '') +
        '<div class="person-more">Lihat profil <i class="fa-solid fa-arrow-right ms-1"></i></div>' +
        '</div></div>';
    }).join(''));

    function buka(i) {
      var s = list[i];
      $('#staffModalFoto').html(avatar(s.nama, s.foto, 'xl'));
      $('#staffModalNama').text(s.nama);
      $('#staffModalJabatan').text(s.jabatan);
      $('#staffModalMoto').toggle(!!s.moto).text(s.moto ? '“' + s.moto + '”' : '');
      $('#staffModalDesk').toggle(!!s.deskripsi).html(s.deskripsi
        ? '<div class="staff-modal-label">Tugas & tanggung jawab</div><p class="mb-0">' + esc(s.deskripsi) + '</p>' : '');
      bootstrap.Modal.getOrCreateInstance('#staffModal').show();
    }
    $('#daftarStaff').off('click keydown')
      .on('click', '[data-staff]', function () { buka(+$(this).data('staff')); })
      .on('keydown', '[data-staff]', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); buka(+$(this).data('staff')); }
      });
  }

  /* ---------------- Relawan ---------------- */

  function renderRelawan(tim) {
    if (!tim.length) return showError($('#daftarRelawan'), 'Data relawan belum tersedia.');
    var total = 0;
    $('#daftarRelawan').html(tim.map(function (t) {
      var anggota = t.anggota || [];
      total += anggota.length;
      return '<div class="masonry-item"><div class="card-bgn">' +
        '<div class="team-head"><div class="team-icon"><i class="' + esc(t.ikon || 'fa-solid fa-users') + '"></i></div>' +
        '<div><h3 class="team-name h6">' + esc(t.tim) + '</h3><div class="team-count">' + anggota.length + ' orang</div></div></div>' +
        (t.deskripsi ? '<p class="team-desc">' + esc(t.deskripsi) + '</p>' : '') +
        '<ul class="member-list">' + anggota.map(function (m) {
          return '<li>' + avatar(m.nama, '', 'sm') + '<span>' + esc(m.nama) + '</span>' +
            (m.peran ? '<span class="member-badge">' + esc(m.peran) + '</span>' : '') + '</li>';
        }).join('') + '</ul></div></div>';
    }).join(''));
    $('#totalRelawan').text(total);
    $('#totalTim').text(tim.length);
  }

  /* ---------------- Penerima manfaat (sekolah & 3B) ---------------- */

  var JENIS_URUTAN = ['SD/MI', 'SMP', 'SMA', 'PAUD/KB/TK', 'Posyandu (3B)'];
  var JENIS_IKON = {
    'SD/MI': 'fa-solid fa-child-reaching', 'SMP': 'fa-solid fa-user-graduate', 'SMA': 'fa-solid fa-graduation-cap',
    'PAUD/KB/TK': 'fa-solid fa-shapes', 'Posyandu (3B)': 'fa-solid fa-person-breastfeeding'
  };

  function jumlah(p) { return (+p.porsi_kecil || 0) + (+p.porsi_besar || 0); }
  function angka(n) { return Number(n || 0).toLocaleString('id-ID'); }

  function renderPenerima(list) {
    if (!list.length) {
      $('#daftarPenerima').html('<tr><td colspan="6" class="empty-state">Data belum tersedia.</td></tr>');
      return;
    }
    var jenisAda = JENIS_URUTAN.filter(function (j) { return list.some(function (p) { return p.jenis === j; }); });
    list.forEach(function (p) { if (jenisAda.indexOf(p.jenis) < 0) jenisAda.push(p.jenis); });

    $('#ringkasanPenerima').html(jenisAda.map(function (j) {
      var grup = list.filter(function (p) { return p.jenis === j; });
      var total = grup.reduce(function (a, p) { return a + jumlah(p); }, 0);
      return '<div class="col-6 col-md-4 col-lg"><div class="card-bgn jenis-card">' +
        '<i class="' + (JENIS_IKON[j] || 'fa-solid fa-building') + '"></i>' +
        '<div class="jenis-name">' + esc(j) + '</div>' +
        '<div class="jenis-num">' + angka(total) + '</div>' +
        '<div class="jenis-sub">' + grup.length + ' lembaga</div></div></div>';
    }).join(''));

    $('#filterPenerima').html(['Semua'].concat(jenisAda).map(function (j, i) {
      return '<button type="button" class="btn btn-sm ' + (i === 0 ? 'btn-primary-bgn' : 'btn-outline-primary') + '" data-jenis="' + esc(j) + '">' + esc(j) + '</button>';
    }).join('')).off('click').on('click', 'button', function () {
      $(this).addClass('btn-primary-bgn').removeClass('btn-outline-primary')
        .siblings().removeClass('btn-primary-bgn').addClass('btn-outline-primary');
      tampilkan($(this).data('jenis'));
    });

    function tampilkan(jenis) {
      var rows = jenis === 'Semua' ? list : list.filter(function (p) { return p.jenis === jenis; });
      var tk = 0, tb = 0;
      $('#daftarPenerima').html(rows.map(function (p, i) {
        tk += +p.porsi_kecil || 0; tb += +p.porsi_besar || 0;
        return '<tr><td>' + (i + 1) + '</td><td class="fw-semibold">' + esc(p.nama) + '</td>' +
          '<td><span class="jenis-badge">' + esc(p.jenis) + '</span></td>' +
          '<td class="text-end">' + angka(p.porsi_kecil) + '</td><td class="text-end">' + angka(p.porsi_besar) + '</td>' +
          '<td class="text-end fw-bold">' + angka(jumlah(p)) + '</td></tr>';
      }).join(''));
      $('#totalPenerima').html('<tr><th colspan="3">Total</th><th class="text-end">' + angka(tk) + '</th>' +
        '<th class="text-end">' + angka(tb) + '</th><th class="text-end">' + angka(tk + tb) + '</th></tr>');
    }
    tampilkan('Semua');
  }

  // Kartu angka di hero, dihitung otomatis dari data
  function renderStatistik(penerima, relawan) {
    var posyandu = penerima.filter(function (p) { return /posyandu/i.test(p.jenis); });
    var stats = [
      { ikon: 'fa-solid fa-children', nilai: penerima.reduce(function (a, p) { return a + jumlah(p); }, 0), label: 'Penerima Manfaat' },
      { ikon: 'fa-solid fa-school', nilai: penerima.length - posyandu.length, label: 'Sekolah & PAUD' },
      { ikon: 'fa-solid fa-person-breastfeeding', nilai: posyandu.length, label: 'Posyandu (3B)' },
      { ikon: 'fa-solid fa-people-group', nilai: relawan.reduce(function (a, t) { return a + (t.anggota || []).length; }, 0), label: 'Relawan' }
    ];
    $('#statistik').html(stats.map(function (st) {
      return '<div class="col-6"><div class="stat-card"><i class="' + st.ikon + '"></i>' +
        '<div class="stat-value">' + angka(st.nilai) + '</div><div class="stat-label">' + st.label + '</div></div></div>';
    }).join(''));
  }

  /* ---------------- Menu hari ini ---------------- */

  var menuData = null;

  function pilihMenuAwal(daftar) {
    var today = todayWIB();
    var exact = daftar.filter(function (m) { return m.tanggal === today; })[0];
    if (exact) return exact;
    // Menu terakhir yang sudah lewat, jika tidak ada pakai yang paling dekat ke depan
    var lalu = daftar.filter(function (m) { return m.tanggal < today; });
    return lalu.length ? lalu[0] : daftar[daftar.length - 1];
  }

  function renderGizi($tbody, nilai) {
    nilai = nilai || {};
    $tbody.html((menuData.komponen_gizi || []).map(function (k) {
      return '<tr><td>' + esc(k.label) + ' <span class="satuan">(' + esc(k.satuan) + ')</span></td>' +
        '<td>' + (nilai[k.key] != null ? formatAngka(nilai[k.key]) : '-') + '</td></tr>';
    }).join(''));
  }

  // Daftar batas konsumsi per kelompok (mendukung format lama: string "13:00")
  function daftarBatas() {
    var b = menuData.batas_konsumsi;
    if (Array.isArray(b)) return b;
    return [{ kelompok: 'Semua penerima', jam: b || '13:00', ikon: 'fa-regular fa-clock' }];
  }

  function updateStatusKonsumsi(item) {
    var hariIni = item && item.tanggal === todayWIB();
    var zona = menuData.zona_waktu || 'WIB';
    var now = nowMinutesWIB();

    $('#batasKelompok').html(daftarBatas().map(function (b) {
      var p = String(b.jam || '13:00').split(':');
      var sisa = parseInt(p[0], 10) * 60 + parseInt(p[1] || 0, 10) - now;
      var status = '';
      if (hariIni) {
        if (sisa > 0) {
          var jam = Math.floor(sisa / 60), menit = sisa % 60;
          status = '<div class="batas-status aman"><i class="fa-solid fa-circle-check me-1"></i>Aman · sisa ' + (jam ? jam + ' j ' : '') + menit + ' m</div>';
        } else {
          status = '<div class="batas-status lewat"><i class="fa-solid fa-ban me-1"></i>Lewat batas — jangan dikonsumsi</div>';
        }
      }
      return '<div class="batas-item' + (hariIni && sisa <= 0 ? ' is-lewat' : '') + '">' +
        '<div class="batas-label"><i class="' + esc(b.ikon || 'fa-regular fa-clock') + ' me-2"></i>' + esc(b.kelompok) + '</div>' +
        '<div class="batas-jam">' + esc(b.jam) + ' <small>' + esc(zona) + '</small></div>' + status + '</div>';
    }).join(''));
  }

  function tampilkanMenu(item) {
    if (!item) {
      $('#menuTanggal').text('Menu belum tersedia.');
      $('#daftarMenu').html('<li class="empty-state">Belum ada data menu.</li>');
      return;
    }
    var isToday = item.tanggal === todayWIB();
    $('#menuTanggal').html((isToday ? '<strong>Hari ini</strong> · ' : 'Menu tanggal ') + esc(formatTanggal(item.tanggal)));
    $('#menuSelect').val(item.tanggal);

    // Menu terstruktur (komponen) ditampilkan dengan label; data lama cukup daftar nama
    var km = menuData.komponen_menu || [];
    var baris = item.komponen
      ? km.filter(function (k) { return item.komponen[k.key]; }).map(function (k) {
          return { nama: item.komponen[k.key].nama, label: k.label, ikon: k.ikon };
        }).concat((item.pelengkap || []).map(function (p) { return { nama: p, label: 'Pelengkap', ikon: 'fa-solid fa-plus' }; }))
      : (item.menu || []).map(function (m) { return { nama: m }; });
    $('#daftarMenu').html(baris.map(function (b) {
      return '<li><i class="' + esc(b.ikon || 'fa-solid fa-circle-check') + '"></i><span>' + esc(b.nama) + '</span>' +
        (b.label ? '<small class="menu-tag">' + esc(b.label) + '</small>' : '') + '</li>';
    }).join(''));
    $('#komposisiMenu').toggleClass('d-none', !item.komposisi)
      .html(item.komposisi ? '<strong>Komposisi:</strong> ' + esc(item.komposisi) : '');
    $('#catatanMenu').text(item.catatan || '');

    var g = item.gizi || {};
    renderGizi($('#giziKecil'), g.porsi_kecil);
    renderGizi($('#giziBesar'), g.porsi_besar);
    updateStatusKonsumsi(item);
  }

  function renderMenu(data) {
    menuData = data;
    var daftar = (data.daftar_menu || []).slice().sort(function (a, b) {
      return a.tanggal < b.tanggal ? 1 : -1; // terbaru di atas
    });

    $('#pesanPeringatan').toggle(!!data.pesan_peringatan)
      .html(data.pesan_peringatan ? '<i class="fa-solid fa-triangle-exclamation me-2"></i>' + esc(data.pesan_peringatan) : '');

    var aturan = data.aturan || [];
    $('#aturanTeks').html(
      (aturan[0] ? '<div class="rule-sub">' + esc(aturan[0]) + '</div>' : '') +
      (aturan[1] ? '<div class="rule-main">' + esc(aturan[1]) + '</div>' : '')
    );
    if (!aturan.length) $('#aturan').hide();

    var today = todayWIB();
    $('#menuSelect').html(daftar.map(function (m) {
      return '<option value="' + esc(m.tanggal) + '">' + esc(formatTanggal(m.tanggal)) +
        (m.tanggal === today ? ' (Hari ini)' : '') + '</option>';
    }).join('')).off('change').on('change', function () {
      var val = $(this).val();
      tampilkanMenu(daftar.filter(function (m) { return m.tanggal === val; })[0]);
    });
    if (!daftar.length) $('#menuSelect').closest('.menu-picker').hide();

    tampilkanMenu(pilihMenuAwal(daftar));

    // Perbarui status setiap menit
    setInterval(function () {
      var val = $('#menuSelect').val();
      updateStatusKonsumsi(daftar.filter(function (m) { return m.tanggal === val; })[0]);
    }, 60000);
  }

  /* ---------------- Label QR (unduh PNG hitam-putih) ---------------- */

  var QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
  var profilData = {};

  function muatScript(url, cek) {
    if (cek()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url; s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Gagal memuat ' + url)); };
      document.head.appendChild(s);
    });
  }

  // Ambil karakter ikon Font Awesome dari CSS (tidak perlu menghafal kode unicode)
  function glyph(nama) {
    var i = document.createElement('i');
    i.className = 'fa-solid ' + nama;
    i.style.position = 'absolute'; i.style.visibility = 'hidden';
    document.body.appendChild(i);
    var c = getComputedStyle(i, '::before').content || '';
    i.remove();
    return c.replace(/^["']|["']$/g, '');
  }

  function urlSitus() {
    return profilData.url_situs || (location.origin + location.pathname.replace(/[^/]*$/, ''));
  }

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Perkecil ukuran font sampai teks muat di lebar maksimum
  function pasFont(ctx, teks, maxW, size, gaya) {
    do { ctx.font = gaya + ' ' + size + 'px "Plus Jakarta Sans", sans-serif'; size -= 2; }
    while (ctx.measureText(teks).width > maxW && size > 10);
    return size + 2;
  }

  // QR dengan modul bulat, finder membulat, dan ikon mangkuk di tengah (koreksi error level H)
  function gambarQR(ctx, qr, x, y, size) {
    // Ukuran modul dibulatkan ke piksel utuh agar tepi tajam (lebih mudah dipindai)
    var n = qr.getModuleCount(), c = Math.floor(size / n);
    x += Math.floor((size - c * n) / 2); y += Math.floor((size - c * n) / 2);
    // Logo kecil (±5% luas) agar cadangan koreksi error tetap besar bila label rusak / basah
    var logo = Math.round(n * 0.22); if ((n - logo) % 2) logo++;
    var l0 = (n - logo) / 2, l1 = l0 + logo;
    function finder(r, k) { return (r < 7 && k < 7) || (r < 7 && k >= n - 7) || (r >= n - 7 && k < 7); }
    function gelap(r, k) {
      if (r < 0 || k < 0 || r >= n || k >= n || finder(r, k)) return false;
      if (r >= l0 && r < l1 && k >= l0 && k < l1) return false;
      return qr.isDark(r, k);
    }

    // Modul kotak penuh yang saling menyambung; hanya sudut terluar yang dibulatkan.
    // Tinta menutup seluruh modul (tidak ada celah seperti gaya titik), lebih tahan cetak & noda.
    var rad = c * 0.38, bisaRound = typeof ctx.roundRect === 'function';
    ctx.fillStyle = '#000';
    for (var r = 0; r < n; r++) {
      for (var k = 0; k < n; k++) {
        if (!gelap(r, k)) continue;
        var px = x + k * c, py = y + r * c;
        if (!bisaRound) { ctx.fillRect(px, py, c, c); continue; }
        var atas = gelap(r - 1, k), bawah = gelap(r + 1, k), kiri = gelap(r, k - 1), kanan = gelap(r, k + 1);
        ctx.beginPath();
        ctx.roundRect(px, py, c, c, [
          atas || kiri ? 0 : rad, atas || kanan ? 0 : rad,
          bawah || kanan ? 0 : rad, bawah || kiri ? 0 : rad
        ]);
        ctx.fill();
      }
    }
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(function (p) {
      var fx = x + p[1] * c, fy = y + p[0] * c;
      ctx.lineWidth = c; ctx.strokeStyle = '#000';
      rrect(ctx, fx + c / 2, fy + c / 2, 6 * c, 6 * c, 1.5 * c); ctx.stroke();
      rrect(ctx, fx + 2 * c, fy + 2 * c, 3 * c, 3 * c, c); ctx.fill();
    });
    var lx = x + l0 * c, ls = logo * c, m = c * 0.7;
    rrect(ctx, lx + m, y + l0 * c + m, ls - 2 * m, ls - 2 * m, ls * 0.24); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 ' + Math.round(ls * 0.42) + 'px "Font Awesome 6 Free"';
    ctx.fillText(glyph('fa-bowl-food'), lx + ls / 2, y + l0 * c + ls / 2 + ls * 0.02);
  }

  function gambarLabel(qr) {
    var W = 1260, H = 840;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    var FA = '"Font Awesome 6 Free"';
    var spasi = function (v) { if ('letterSpacing' in ctx) ctx.letterSpacing = v; };

    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#000'; ctx.fillStyle = '#000';
    ctx.lineWidth = 6; rrect(ctx, 16, 16, W - 32, H - 32, 30); ctx.stroke();

    // --- Kiri: QR + bingkai bidik kamera
    var qs = 500, qx = 100, qy = (H - qs) / 2;
    gambarQR(ctx, qr, qx, qy, qs);
    ctx.fillStyle = '#000';
    var pad = 36, bl = 74, x1 = qx - pad, y1 = qy - pad, x2 = qx + qs + pad, y2 = qy + qs + pad;
    ctx.lineWidth = 11; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    [[x1, y1, 1, 1], [x2, y1, -1, 1], [x1, y2, 1, -1], [x2, y2, -1, -1]].forEach(function (s) {
      ctx.beginPath();
      ctx.moveTo(s[0], s[1] + s[3] * bl);
      ctx.arcTo(s[0], s[1], s[0] + s[2] * bl, s[1], 24);
      ctx.lineTo(s[0] + s[2] * bl, s[1]);
      ctx.stroke();
    });
    // Garis "sinar" kecil di dua sudut
    ctx.lineWidth = 6;
    [[x1, y1, -1, -1], [x2, y2, 1, 1]].forEach(function (s) {
      [-28, 0, 28].forEach(function (deg) {
        var a = Math.atan2(s[3], s[2]) + deg * Math.PI / 180;
        ctx.beginPath();
        ctx.moveTo(s[0] + Math.cos(a) * 26, s[1] + Math.sin(a) * 26);
        ctx.lineTo(s[0] + Math.cos(a) * (deg ? 44 : 52), s[1] + Math.sin(a) * (deg ? 44 : 52));
        ctx.stroke();
      });
    });

    // --- Kanan: ajakan, batas jam konsumsi, langkah
    var rx = 730, rw = 470, cx = rx + rw / 2;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    // Pita "PINDAI KODE INI"
    spasi('4px');
    ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    var pita = 'PINDAI KODE INI', pw = ctx.measureText(pita).width + 92;
    rrect(ctx, cx - pw / 2, 46, pw, 48, 24); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(pita, cx + 16, 71);
    ctx.font = '900 20px ' + FA; spasi('0px');
    ctx.fillText(glyph('fa-camera'), cx - pw / 2 + 32, 70);
    ctx.fillStyle = '#000';

    // Judul
    pasFont(ctx, 'MENU & GIZI', rw, 80, '800');
    ctx.fillText('MENU & GIZI', cx, 146);
    rrect(ctx, rx + 55, 190, rw - 110, 64, 16); ctx.fill();
    ctx.fillStyle = '#fff'; spasi('6px');
    pasFont(ctx, 'HARI INI', rw - 170, 46, '800');
    ctx.fillText('HARI INI', cx + 3, 223);
    spasi('0px'); ctx.fillStyle = '#000';

    // Batas jam konsumsi per kelompok (dari menu.json)
    var batas = menuData ? daftarBatas() : [];
    var zona = (menuData && menuData.zona_waktu) || 'WIB';
    if (batas.length) {
      // Judul seksi di tengah garis putus-putus
      var judul = 'KONSUMSI SEBELUM JAM';
      ctx.lineWidth = 3; ctx.setLineDash([12, 9]);
      ctx.beginPath(); ctx.moveTo(rx, 296); ctx.lineTo(rx + rw, 296); ctx.stroke();
      ctx.setLineDash([]);
      spasi('2px'); ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
      var jw = ctx.measureText(judul).width + 44;
      ctx.fillStyle = '#fff'; ctx.fillRect(cx - jw / 2 - 10, 280, jw + 20, 32);
      ctx.fillStyle = '#000';
      ctx.fillText(judul, cx + 14, 297); spasi('0px');
      ctx.font = '900 18px ' + FA;
      ctx.fillText(glyph('fa-clock'), cx - jw / 2 + 12, 296);

      // Kartu tiket: atas = kelompok, bawah (hitam) = jam
      var gap = 12, bw = (rw - gap * (batas.length - 1)) / batas.length, by = 320, bh = 132, sp = 54;
      var label = function (b) { return String(b.kelompok || '').replace(/\s*\/\s*/g, ' · ').toUpperCase(); };
      // Ukuran huruf seragam di semua kartu (mengikuti teks terpanjang)
      var ukLabel = Math.min.apply(null, batas.map(function (b) { return pasFont(ctx, label(b), bw - 16, 17, '800'); }));
      var ukJam = Math.min.apply(null, batas.map(function (b) { return pasFont(ctx, String(b.jam || ''), bw - 30, 36, '800'); }));
      batas.forEach(function (b, i) {
        var bx = rx + i * (bw + gap), bc = bx + bw / 2;
        ctx.save(); rrect(ctx, bx, by, bw, bh, 16); ctx.clip();
        ctx.fillRect(bx, by + sp, bw, bh - sp);
        ctx.restore();
        ctx.lineWidth = 4; rrect(ctx, bx, by, bw, bh, 16); ctx.stroke();
        ctx.font = '900 17px ' + FA;
        var ik = glyph(String(b.ikon || 'fa-clock').replace(/fa-(solid|regular)\s*/g, '').trim());
        var lbl = label(b);
        ctx.font = '800 ' + ukLabel + 'px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(lbl, bc, by + 39);
        ctx.font = '900 16px ' + FA; ctx.fillText(ik, bc, by + 17);
        ctx.fillStyle = '#fff';
        ctx.font = '800 ' + ukJam + 'px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(String(b.jam || ''), bc, by + sp + 30);
        spasi('3px'); ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(zona, bc + 1.5, by + bh - 15); spasi('0px');
        ctx.fillStyle = '#000';
      });

      // Peringatan
      var pesan = 'LEWAT JAM? JANGAN DIKONSUMSI!';
      pasFont(ctx, pesan, rw - 40, 20, '800');
      var mw = ctx.measureText(pesan).width;
      ctx.fillText(pesan, cx + 14, 484);
      ctx.font = '900 20px ' + FA;
      ctx.fillText(glyph('fa-ban'), cx - mw / 2 - 2, 483);
    }

    // Tiga langkah (ringkas)
    var langkah = [[glyph('fa-mobile-screen-button'), 'Buka kamera'], [glyph('fa-qrcode'), 'Pindai kode'], [glyph('fa-leaf'), 'Cek gizinya']];
    var lx = [rx + 75, cx, rx + rw - 75], ly = 552;
    lx.forEach(function (x, i) {
      if (i) {
        var a = lx[i - 1] + 44, b = x - 44;
        ctx.lineWidth = 3; ctx.setLineDash([7, 6]);
        ctx.beginPath(); ctx.moveTo(a, ly); ctx.lineTo(b - 6, ly); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(b, ly); ctx.lineTo(b - 12, ly - 8); ctx.lineTo(b - 12, ly + 8); ctx.closePath(); ctx.fill();
      }
      ctx.beginPath(); ctx.arc(x, ly, 34, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.stroke();
      ctx.font = '900 28px ' + FA;
      ctx.fillText(langkah[i][0], x, ly + 1);
      ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(langkah[i][1], x, ly + 56);
    });

    // Alamat situs
    var domain = urlSitus().replace(/^https?:\/\//, '').replace(/\/$/, '');
    rrect(ctx, rx, 646, rw, 58, 29); ctx.lineWidth = 4; ctx.stroke();
    ctx.font = '900 22px ' + FA;
    ctx.fillText(glyph('fa-globe'), rx + 38, 675);
    pasFont(ctx, domain, rw - 100, 24, '700');
    ctx.textAlign = 'left';
    ctx.fillText(domain, rx + 64, 676);

    // Identitas
    ctx.textAlign = 'center';
    var nama = profilData.nama_singkat || '';
    var lokasi = profilData.label_lokasi || '';
    if (nama) { pasFont(ctx, nama.toUpperCase(), rw, 22, '800'); ctx.fillText(nama.toUpperCase(), cx, 744); }
    if (lokasi) { pasFont(ctx, lokasi, rw, 17, '600'); ctx.fillText(lokasi, cx, 774); }

    return cv;
  }

  function unduhLabel() {
    var $btn = $('#btnLabel'), asli = $btn.html();
    $btn.prop('disabled', true).html('<span class="spinner-border spinner-border-sm me-2"></span>Membuat label…');
    var font = document.fonts ? Promise.all([
      document.fonts.load('800 40px "Plus Jakarta Sans"'),
      document.fonts.load('700 20px "Plus Jakarta Sans"'),
      document.fonts.load('600 18px "Plus Jakarta Sans"'),
      document.fonts.load('900 40px "Font Awesome 6 Free"')
    ]) : Promise.resolve();

    Promise.all([muatScript(QR_LIB, function () { return !!window.qrcode; }), font]).then(function () {
      var qr = window.qrcode(0, 'H');
      qr.addData(urlSitus());
      qr.make();
      var cv = gambarLabel(qr);
      cv.toBlob(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'label-qr-' + String(profilData.nama_singkat || 'sppg').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      }, 'image/png');
    }).catch(function (e) {
      alert('Label gagal dibuat: ' + e.message);
    }).then(function () {
      $btn.prop('disabled', false).html(asli);
    });
  }

  /* ---------------- UI umum ---------------- */

  function initUI() {
    $('#tahun').text(new Date().getFullYear());
    $('#btnLabel').on('click', unduhLabel);

    // Fallback foto rusak -> inisial nama
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (img.tagName !== 'IMG') return;
      if (img.hasAttribute('data-initial')) {
        img.parentNode.textContent = img.getAttribute('data-initial');
      } else if (img.hasAttribute('data-hide-on-error')) {
        img.remove();
      }
    }, true);

    $(window).on('scroll', function () {
      var y = $(this).scrollTop();
      $('#mainNav').toggleClass('scrolled', y > 40);
      $('#toTop').toggleClass('show', y > 400);
    }).trigger('scroll');

    // Tutup menu mobile setelah klik link
    $('#navMenu .nav-link').on('click', function () {
      var el = document.getElementById('navMenu');
      if (el.classList.contains('show')) bootstrap.Collapse.getOrCreateInstance(el).hide();
    });
  }

  /* ---------------- Start ---------------- */

  $(function () {
    initUI();

    // Dibuka langsung dari folder (file://): browser memblokir pembacaan JSON.
    if (location.protocol === 'file:') {
      $('body').prepend(
        '<div class="file-warning"><i class="fa-solid fa-triangle-exclamation me-2"></i>' +
        'Data tidak bisa dimuat karena halaman dibuka langsung dari folder (file://). ' +
        'Jalankan lewat server lokal, misalnya VS Code <strong>Live Server</strong> atau <code>npx serve .</code> ' +
        '— lihat rule.md bagian 6.</div>'
      );
    }

    loadJSON('profil.json').done(renderProfil)
      .fail(function () { console.error('Gagal memuat data/profil.json'); });

    loadJSON('menu.json').done(renderMenu)
      .fail(function () { $('#menuTanggal').text('Gagal memuat data menu.'); });

    loadJSON('staff.json').done(renderStaff)
      .fail(function () { showError($('#daftarStaff'), 'Gagal memuat data staff.'); });

    var reqRelawan = loadJSON('relawan.json').done(renderRelawan)
      .fail(function () { showError($('#daftarRelawan'), 'Gagal memuat data relawan.'); });

    var reqPenerima = loadJSON('penerima.json').done(renderPenerima)
      .fail(function () { $('#daftarPenerima').html('<tr><td colspan="6" class="empty-state">Gagal memuat data penerima.</td></tr>'); });

    $.when(reqPenerima, reqRelawan).done(function (p, r) { renderStatistik(p[0], r[0]); });
  });

})(jQuery);
