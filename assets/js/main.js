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

    var reqRelawan = loadJSON('relawan.json').done(renderRelawan)
      .fail(function () { showError($('#daftarRelawan'), 'Gagal memuat data relawan.'); });

    var reqPenerima = loadJSON('penerima.json').done(renderPenerima)
      .fail(function () { $('#daftarPenerima').html('<tr><td colspan="6" class="empty-state">Gagal memuat data penerima.</td></tr>'); });

    $.when(reqPenerima, reqRelawan).done(function (p, r) { renderStatistik(p[0], r[0]); });
  });

})(jQuery);
