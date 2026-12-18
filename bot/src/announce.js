// Teks pengumuman buka/tutup topup (/opentopup, /closetopup).
// Tiap pengumuman dirangkai dari beberapa bagian yang dipilih acak, dan bagian yang dipakai
// pengumuman sebelumnya tidak dipakai lagi, jadi teks hari ini selalu beda dengan kemarin.

const OPEN = {
  title: [
    '🛒 WAKTUNYA JAJAN ROBUX!',
    '🎉 TOPUP ROBUX SUDAH BUKA!',
    '💎 ROBUX READY, GASKEUN!',
    '🚀 TOPUP 2KULI OPEN LAGI!',
    '🔥 YANG NUNGGU ROBUX, MERAPAT!',
    '✨ SAATNYA ISI ULANG ROBUX!',
    '🟢 TOPUP ROBUX OPEN, YUK ORDER!',
    '🎮 ROBUX SIAP DIKIRIM HARI INI!',
    '💰 JAJAN ROBUX DIBUKA LAGI!',
    '🛍️ TOKO ROBUX 2KULI SUDAH BUKA!',
    '⚡ ROBUX DATANG, LANGSUNG GAS!',
    '🌟 HARI BARU, ROBUX BARU!',
  ],
  intro: [
    'Lagi pengen beli Robux? Yuk, langsung top up di Community 2Kuli! 💖',
    'Mau beli gamepass, item limited, atau skin incaran? Robux-nya ada di sini! 💖',
    'Wishlist di Roblox udah numpuk? Saatnya diwujudkan bareng 2Kuli! 💖',
    'Butuh Robux buat mabar hari ini? Topup 2Kuli udah siap melayani! 💖',
    'Robux menipis? Tenang, 2Kuli udah buka lagi buat kamu! 💖',
    'Mau tampil beda di Roblox? Isi Robux dulu di Community 2Kuli! 💖',
    'Event Roblox lagi rame? Jangan sampai ketinggalan, topup sekarang! 💖',
    'Yang dari kemarin nanya kapan buka, sekarang udah open ya! 💖',
    'Saatnya upgrade akun Roblox kamu bareng Community 2Kuli! 💖',
    'Gamepass impian tinggal selangkah lagi, topup Robux-nya di sini! 💖',
    'Hari ini waktunya manjain akun Roblox kamu! 💖',
    'Topup Robux tanpa ribet, cukup buka tiket dan ikuti langkahnya! 💖',
  ],
  pitch: [
    'Harga terjangkau, proses aman, dan pastinya bikin dompet tetap happy! 🔥',
    'Prosesnya cepat, harganya bersahabat, dan admin siap bantu sampai beres! 🔥',
    'Aman, amanah, dan sudah banyak buyer yang puas. Giliran kamu sekarang! 🔥',
    'Cukup buka tiket, pilih jumlah, bayar, dan Robux langsung diproses! 🔥',
    'Bayar tinggal scan QRIS, semua e-wallet & m-banking bisa! 🔥',
    'Mulai dari 50 Robux aja, cocok buat yang mau coba dulu! 🔥',
    'Harga bersahabat, proses kilat, dijamin nggak bikin kantong bolong! 🔥',
    'Buyer dari luar negeri juga bisa, ada konversi kurs langsung di tiket! 🔥',
    'Semua pesanan dicatat rapi dan diproses satu per satu sampai selesai! 🔥',
    'Nggak perlu antre lama, order sekarang selagi topup masih buka! 🔥',
    'Sudah dipercaya banyak member, cek sendiri testimoninya! 🔥',
    'Proses transparan dari awal sampai Robux masuk ke akunmu! 🔥',
  ],
  order: ['🎫 Order sekarang', '🎫 Buka tiket di', '🎫 Langsung order di', '🎫 Mulai topup di'],
  testi: ['💬 Cek testimoni', '💬 Lihat testimoni buyer', '💬 Bukti transaksi', '💬 Kata buyer kami'],
}

const CLOSE = {
  title: [
    '🔒 TOPUP ROBUX TUTUP DULU YA!',
    '🌙 TOPUP 2KULI ISTIRAHAT DULU!',
    '😴 ADMIN ISTIRAHAT, TOPUP TUTUP!',
    '🔴 TOPUP ROBUX SUDAH TUTUP!',
    '🛑 ORDER ROBUX DITUTUP SEMENTARA!',
    '🌃 SAMPAI JUMPA BESOK, PEJUANG ROBUX!',
    '💤 WAKTUNYA TOPUP REHAT SEJENAK!',
    '🔐 TOPUP CLOSED UNTUK HARI INI!',
    '🌌 TOPUP 2KULI TUTUP, SEE YOU!',
    '⏸️ TOPUP ROBUX DIJEDA DULU!',
    '🙏 TERIMA KASIH, TOPUP SUDAH TUTUP!',
    '🌙 OPERASIONAL TOPUP SELESAI!',
  ],
  intro: [
    'Topup Robux di Community 2Kuli sudah tutup untuk sekarang. 🙏',
    'Untuk sementara tiket topup belum bisa dibuka dulu ya. 🙏',
    'Admin lagi istirahat dulu, jadi order Robux kami tutup sementara. 🙏',
    'Hari ini topup sudah selesai, makasih buat semua yang sudah order! 🙏',
    'Topup lagi rehat sebentar biar besok bisa melayani lebih maksimal. 🙏',
    'Terima kasih banyak buat semua buyer hari ini, kalian luar biasa! 🙏',
    'Order Robux kami tutup dulu untuk sekarang. 🙏',
    'Makasih sudah percaya sama 2Kuli hari ini! Topup sekarang tutup dulu. 🙏',
    'Waktunya admin isi tenaga, topup kami tutup sementara. 🙏',
    'Topup sudah tutup, semoga Robux yang dibeli hari ini bermanfaat! 🙏',
    'Untuk sekarang panel topup kami kunci dulu ya. 🙏',
    'Sesi topup hari ini sudah berakhir, sampai ketemu lagi! 🙏',
  ],
  note: [
    'Tiket yang sudah terbuka tetap kami proses sampai selesai, jadi tenang aja. ✅',
    'Pesanan yang sudah masuk tetap diproses seperti biasa, nggak usah khawatir. ✅',
    'Yang sudah bayar tetap diproses ya, Robux-nya pasti dikirim. ✅',
    'Buyer yang tiketnya masih berjalan tetap dilayani sampai beres. ✅',
    'Order yang sudah dikonfirmasi tetap jalan seperti biasa. ✅',
    'Semua pesanan yang sudah masuk tetap jadi prioritas kami. ✅',
  ],
  outro: [
    'Pantau terus channel ini, nanti kami kabari begitu buka lagi! 👀',
    'Siapin wishlist-nya dari sekarang, besok tinggal gas order! 🛒',
    'Nanti panel tiket otomatis buka lagi, jangan sampai kelewatan ya! ⏰',
    'Sambil nunggu, intip dulu testimoni buyer lain. 💖',
    'Sampai jumpa di sesi topup berikutnya! 👋',
    'Istirahat yang cukup ya, besok kita jajan Robux lagi! 😴',
    'Simpan dulu budget-nya, besok Robux siap dikirim lagi! 💰',
    'Ditunggu order-an kalian di sesi berikutnya! 🚀',
    'Terima kasih sudah jadi bagian dari Community 2Kuli! 💛',
    'Nyalain notifikasi biar nggak ketinggalan info buka topup! 🔔',
  ],
}

const POOLS = {
  id: {
    open: OPEN, close: CLOSE,
    username: '👤 **Via Username juga buka!** Robux langsung dikirim ke akunmu, tanpa perlu join community.',
    discount: (d) => `🏷️ **Lagi DISKON ${d}%** untuk semua jumlah! Harga di tiket sudah otomatis terpotong.`,
    closeTesti: '💬 Testimoni buyer',
  },
}

const pick = (list, avoid) => {
  const options = list.map((_, i) => i).filter((i) => i !== avoid)
  return options[Math.floor(Math.random() * options.length)]
}

/** Pilih indeks tiap bagian, tidak sama dengan `last` (indeks pengumuman sebelumnya) */
function choose(pool, last = {}) {
  return Object.fromEntries(Object.keys(pool).map((k) => [k, pick(pool[k], last?.[k])]))
}

/**
 * @param {'open'|'close'} kind
 * @param {{ ticket: string, testi: string, discount?: number, username?: boolean, last?: object }} opts
 *   channel mention, diskon aktif, Via Username buka, indeks pengumuman sebelumnya (jenis yang sama)
 * @returns {{ content: string, used: object }}
 */
export function announcement(kind, { ticket, testi, discount = 0, username = false, last } = {}) {
  const P = POOLS.id
  if (kind === 'open') {
    const content = [
      '# 🎮 **ROBUX READY, BISA DIKIRIM HARI INI!** @everyone',
      '',
      '**Lagi pengen checkout gamepass incaran? Ini waktunya!** 👀💗',
      '',
      '🔥 **HARGA ROBUX LAGI TURUN!** Makin worth it buat nambah Robux tanpa bikin dompet menjerit!',
      '',
      '⚡ Proses cepat, harga bersahabat, dan siap dikirim hari ini!',
      ...(username ? ['', P.username] : []),
      ...(discount ? ['', P.discount(discount)] : []),
      '',
      `🎟️ **Yuk, langsung amankan Robux kamu di:** ${ticket}`,
      '',
      `💬 Masih ragu? Cek dulu review dari member lainnya di ${testi}`,
      '',
      '*Your next gamepass is closer than you think!* ✨',
    ].join('\n')
    return { content, used: last || {} }
  }
  const pool = P.close
  const i = choose(pool, last)
  const content = [
    `# ${pool.title[i.title]} @everyone`,
    pool.intro[i.intro],
    '',
    pool.note[i.note],
    pool.outro[i.outro],
    '',
    `${P.closeTesti}: ${testi}`,
  ].join('\n')
  return { content, used: i }
}
