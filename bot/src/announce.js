// Teks pengumuman buka/tutup topup (/opentopup, /closetopup).
// Tiap pengumuman dirangkai dari beberapa bagian yang dipilih acak, dan bagian yang dipakai
// pengumuman sebelumnya tidak dipakai lagi, jadi teks hari ini selalu beda dengan kemarin.

const OPEN = {
  title: [
    '🎮 **ROBUX READY, BISA DIKIRIM HARI INI!**',
    '🛒 **TOKO ROBUX 2KULI UDAH BUKA!**',
    '💎 **ROBUX READY STOCK, GASKEUN!**',
    '🚀 **TOPUP ROBUX OPEN, SIAP KIRIM!**',
    '🔥 **YANG NUNGGU ROBUX, MERAPAT!**',
    '✨ **SAATNYA ISI ULANG ROBUX!**',
    '🎉 **TOPUP ROBUX UDAH BUKA LAGI!**',
    '⚡ **ROBUX DATANG, LANGSUNG GAS!**',
  ],
  hook: [
    '**Lagi pengen checkout gamepass incaran? Ini waktunya!** 👀💗',
    '**Wishlist Roblox udah numpuk? Saatnya diwujudin!** 👀💗',
    '**Item incaran udah nunggu di keranjang? Gas sekarang!** 👀💗',
    '**Robux tinggal dikit? Waktunya isi ulang!** 👀💗',
    '**Mau tampil beda di Roblox hari ini? Bisa banget!** 👀💗',
    '**Event Roblox lagi rame, jangan sampai ketinggalan!** 👀💗',
    '**Yang dari kemarin nanya kapan buka, sekarang udah open!** 👀💗',
    '**Gamepass impian tinggal selangkah lagi!** 👀💗',
  ],
  price: [
    'Makin worth it buat nambah Robux tanpa bikin dompet menjerit!',
    'Kesempatan pas buat borong Robux lebih banyak dengan budget yang sama!',
    'Jajan Robux jadi makin hemat, sayang banget kalau dilewatin!',
    'Budget sama, Robux yang didapet makin lumayan!',
    'Momen yang pas buat stok Robux sebelum harganya naik lagi!',
    'Dompet aman, akun Roblox makin keren!',
    'Waktu terbaik buat checkout semua wishlist kamu!',
    'Hemat lebih banyak, main makin puas!',
  ],
  pitch: [
    '⚡ Proses cepat, harga bersahabat, dan siap dikirim hari ini!',
    '⚡ Bayar tinggal scan QRIS, semua e-wallet & m-banking bisa!',
    '⚡ Aman, amanah, dan admin siap bantu sampai Robux masuk!',
    '⚡ Cukup buka tiket, pilih jumlah, bayar, langsung diproses!',
    '⚡ Mulai dari 50 Robux aja, cocok buat yang mau coba dulu!',
    '⚡ Semua pesanan dicatat rapi dan diproses sampai selesai!',
    '⚡ Nggak perlu antre lama, order selagi toko masih buka!',
    '⚡ Proses transparan dari awal sampai Robux masuk ke akunmu!',
  ],
  order: [
    '🎟️ **Yuk, langsung amankan Robux kamu di:**',
    '🎟️ **Order sekarang di:**',
    '🎟️ **Langsung buka tiket di:**',
    '🎟️ **Jangan sampai kehabisan, order di:**',
  ],
  testi: [
    '💬 Masih ragu? Cek dulu review dari member lainnya di',
    '💬 Penasaran? Lihat testimoni buyer lain di',
    '💬 Udah banyak yang puas, cek buktinya di',
    '💬 Biar makin yakin, intip review member di',
  ],
  outro: [
    '*Your next gamepass is closer than you think!* ✨',
    '*Your dream item is just one ticket away!* ✨',
    '*Level up your Roblox game today!* ✨',
    '*More Robux, more fun!* ✨',
    '*Don\'t just wish it, get it!* ✨',
    '*Your wishlist won\'t checkout itself!* ✨',
  ],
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
    const pool = P.open
    const i = choose(pool, last)
    const content = [
      `# ${pool.title[i.title]} @everyone`,
      '',
      pool.hook[i.hook],
      '',
      `🔥 **HARGA ROBUX LAGI TURUN!** ${pool.price[i.price]}`,
      '',
      pool.pitch[i.pitch],
      ...(username ? ['', P.username] : []),
      ...(discount ? ['', P.discount(discount)] : []),
      '',
      `${pool.order[i.order]} ${ticket}`,
      '',
      `${pool.testi[i.testi]} ${testi}`,
      '',
      pool.outro[i.outro],
    ].join('\n')
    return { content, used: i }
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
