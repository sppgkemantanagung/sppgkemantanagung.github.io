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

  /* ---------------- Profil ---------------- */

  function renderProfil(p) {
    // Isi semua elemen [data-bind="key"] dengan nilai teks dari profil.json
    $('[data-bind]').each(function () {
      var key = $(this).data('bind');
      if (p[key] != null && typeof p[key] !== 'object') $(this).text(p[key]);
    });

    if (p.nama_singkat) document.title = p.nama_singkat + ' | ' + (p.naungan || 'Badan Gizi Nasional');
    if (p.logo) $('#brandLogo').html('<img src="' + esc(p.logo) + '" alt="Logo">');

    // Logo mitra (BGN, MBG, SPPG). File yang belum ada otomatis disembunyikan.
    $('#logoMitra').html((p.logo_mitra || []).map(function (l) {
      return '<img src="' + esc(l.file) + '" alt="Logo ' + esc(l.nama) + '" title="' + esc(l.nama) + '" data-hide-on-error>';
    }).join(''));

    var s = (p.statistik || []).map(function (st) {
      return '<div class="col-6 col-sm-4 col-lg-6"><div class="stat-card">' +
        '<i class="' + esc(st.ikon) + '"></i>' +
        '<div class="stat-value">' + esc(st.nilai) + '</div>' +
        '<div class="stat-label">' + esc(st.label) + '</div></div></div>';
    }).join('');
    $('#statistik').html(s);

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
    $('#daftarStaff').html(list.map(function (s) {
      return '<div class="col-sm-6 col-lg-4 col-xl"><div class="card-bgn person-card">' +
        avatar(s.nama, s.foto) +
        '<div class="person-name">' + esc(s.nama) + '</div>' +
        '<div class="person-role">' + esc(s.jabatan) + '</div>' +
        (s.deskripsi ? '<p class="person-desc">' + esc(s.deskripsi) + '</p>' : '') +
        '</div></div>';
    }).join(''));
  }

  /* ---------------- Relawan ---------------- */

  function renderRelawan(tim) {
    if (!tim.length) return showError($('#daftarRelawan'), 'Data relawan belum tersedia.');
    var total = 0;
    $('#daftarRelawan').html(tim.map(function (t) {
      var anggota = t.anggota || [];
      total += anggota.length;
      return '<div class="col-md-6 col-lg-4"><div class="card-bgn h-100">' +
        '<div class="team-head"><div class="team-icon"><i class="' + esc(t.ikon || 'fa-solid fa-users') + '"></i></div>' +
        '<div><h3 class="team-name h6">' + esc(t.tim) + '</h3><div class="team-count">' + anggota.length + ' orang</div></div></div>' +
        (t.deskripsi ? '<p class="team-desc">' + esc(t.deskripsi) + '</p>' : '') +
        '<ul class="member-list">' + anggota.map(function (m) {
          return '<li>' + avatar(m.nama, m.foto, 'sm') + '<span>' + esc(m.nama) + '</span>' +
            (m.peran ? '<span class="member-badge">' + esc(m.peran) + '</span>' : '') + '</li>';
        }).join('') + '</ul></div></div>';
    }).join(''));
    $('#totalRelawan').text(total);
    $('#totalTim').text(tim.length);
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

  function updateStatusKonsumsi(item) {
    var $pill = $('#statusKonsumsi');
    if (!item || item.tanggal !== todayWIB()) { $pill.addClass('d-none'); return; }

    var batas = String(menuData.batas_konsumsi || '13:00').split(':');
    var batasMenit = parseInt(batas[0], 10) * 60 + parseInt(batas[1] || 0, 10);
    var sisa = batasMenit - nowMinutesWIB();

    $pill.removeClass('d-none aman lewat');
    if (sisa > 0) {
      var jam = Math.floor(sisa / 60), menit = sisa % 60;
      $pill.addClass('aman').html('<i class="fa-solid fa-circle-check me-1"></i>Aman dikonsumsi · sisa ' +
        (jam ? jam + ' jam ' : '') + menit + ' menit');
    } else {
      $pill.addClass('lewat').html('<i class="fa-solid fa-ban me-1"></i>Batas waktu konsumsi terlewati');
    }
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

    $('#daftarMenu').html((item.menu || []).map(function (m) {
      return '<li><i class="fa-solid fa-circle-check"></i>' + esc(m) + '</li>';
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

    $('#batasJam').text(data.batas_konsumsi || '13:00');
    $('#zonaWaktu').text(data.zona_waktu || 'WIB');
    $('#pesanPeringatan').text(data.pesan_peringatan || '');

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

  /* ---------------- UI umum ---------------- */

  function initUI() {
    $('#tahun').text(new Date().getFullYear());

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

    loadJSON('relawan.json').done(renderRelawan)
      .fail(function () { showError($('#daftarRelawan'), 'Gagal memuat data relawan.'); });
  });

})(jQuery);
