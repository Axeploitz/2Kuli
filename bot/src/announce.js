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

// Versi Inggris (gaul) untuk #international-chat
const OPEN_EN = {
  title: [
    '🛒 ROBUX SHOP IS OPEN, LET\'S GOOO!',
    '🎉 TOPUP IS BACK, NO CAP!',
    '💎 FRESH ROBUX JUST DROPPED!',
    '🚀 2KULI TOPUP IS LIVE RN!',
    '🔥 ROBUX TIME, PULL UP!',
    '✨ YOUR ROBUX FIX IS HERE!',
    '🟢 WE\'RE OPEN, COME GET YOUR ROBUX!',
    '🎮 ROBUX READY TO SEND TODAY!',
    '💰 BIG W: TOPUP IS OPEN!',
    '🛍️ 2KULI ROBUX STORE IS UP!',
    '⚡ ROBUX INCOMING, LET\'S GET IT!',
    '🌟 NEW DAY, NEW ROBUX!',
  ],
  intro: [
    'Need some Robux? Pull up to the 2Kuli Community, we got you! 💖',
    'Eyeing that gamepass, limited, or fit? Your Robux is right here! 💖',
    'Wishlist getting way too long? Time to cop it with 2Kuli! 💖',
    'Running low on Robux before the grind? We\'re open and ready! 💖',
    'Robux running dry? Don\'t stress, 2Kuli is back open! 💖',
    'Wanna glow up your Roblox avatar? Top up with 2Kuli first! 💖',
    'Big Roblox event going on? Don\'t miss out, top up now! 💖',
    'For everyone asking "when open?": we\'re open, fr fr! 💖',
    'Time to level up your Roblox account with 2Kuli! 💖',
    'That dream gamepass is one step away, grab your Robux here! 💖',
    'Treat your Roblox account today, you deserve it! 💖',
    'Robux topup with zero hassle: open a ticket and follow the steps! 💖',
  ],
  pitch: [
    'Cheap prices, safe process, and your wallet stays happy! 🔥',
    'Fast process, friendly prices, and admins who help till it\'s done! 🔥',
    'Safe, trusted, and tons of happy buyers already. Your turn! 🔥',
    'Open a ticket, pick an amount, pay, and we start processing! 🔥',
    'Pay from anywhere, the ticket shows your price in MYR, PHP, THB, SGD & USD! 🔥',
    'Starts from just 50 Robux, perfect if you wanna try us first! 🔥',
    'Friendly prices, lightning fast, zero stress. Lowkey the best deal! 🔥',
    'International buyers welcome, live currency conversion right in the ticket! 🔥',
    'Every order is tracked and processed one by one till it\'s done! 🔥',
    'No long queues, order now while we\'re still open! 🔥',
    'Trusted by tons of members, peep the testimonials yourself! 🔥',
    'Transparent from start to finish, till the Robux hits your account! 🔥',
  ],
  order: ['🎫 Order now', '🎫 Open a ticket in', '🎫 Cop yours in', '🎫 Start your topup in'],
  testi: ['💬 Check the reviews', '💬 See what buyers say', '💬 Proof & receipts', '💬 Buyer vibes'],
}

const CLOSE_EN = {
  title: [
    '🔒 TOPUP IS CLOSED FOR NOW!',
    '🌙 2KULI TOPUP IS TAKING A BREAK!',
    '😴 ADMINS ARE RESTING, TOPUP CLOSED!',
    '🔴 ROBUX TOPUP IS CLOSED!',
    '🛑 ROBUX ORDERS ARE PAUSED!',
    '🌃 SEE YOU TOMORROW, ROBUX GANG!',
    '💤 TOPUP IS ON A QUICK BREAK!',
    '🔐 TOPUP CLOSED FOR TODAY!',
    '🌌 2KULI TOPUP IS CLOSED, CYA!',
    '⏸️ ROBUX TOPUP ON PAUSE!',
    '🙏 THANK YOU, TOPUP IS CLOSED!',
    '🌙 THAT\'S A WRAP FOR TODAY!',
  ],
  intro: [
    'Robux topup at the 2Kuli Community is closed for now. 🙏',
    'Topup tickets can\'t be opened for a bit, hang tight. 🙏',
    'Admins are taking a breather, so Robux orders are paused. 🙏',
    'That\'s it for today, thanks to everyone who ordered! 🙏',
    'Taking a quick break so we can serve you even better next time. 🙏',
    'Huge thanks to all of today\'s buyers, you guys are the GOAT! 🙏',
    'Robux orders are closed for the moment. 🙏',
    'Thanks for trusting 2Kuli today! Topup is closed for now. 🙏',
    'Time for the admins to recharge, topup is paused. 🙏',
    'Topup is closed, hope you enjoy the Robux you got today! 🙏',
    'The topup panel is locked for now. 🙏',
    'Today\'s topup session is over, catch you next time! 🙏',
  ],
  note: [
    'Tickets that are already open will still be handled till they\'re done, no worries. ✅',
    'Orders already in will be processed as usual, chill. ✅',
    'Already paid? You\'re good, your Robux will still be sent. ✅',
    'Buyers with an ongoing ticket will still be served till it\'s done. ✅',
    'Confirmed orders keep moving like normal. ✅',
    'Every order already in stays our top priority. ✅',
  ],
  outro: [
    'Keep an eye on this channel, we\'ll let you know when we\'re back! 👀',
    'Get your wishlist ready, tomorrow you just gotta order! 🛒',
    'The ticket panel reopens automatically, don\'t miss it! ⏰',
    'While you wait, peep the other buyers\' reviews. 💖',
    'See you at the next topup session! 👋',
    'Get some good rest, we\'re back at it tomorrow! 😴',
    'Save that budget, Robux is coming back tomorrow! 💰',
    'Can\'t wait to see your orders next session! 🚀',
    'Thanks for being part of the 2Kuli Community! 💛',
    'Turn on notifications so you don\'t miss the reopening! 🔔',
  ],
}

const POOLS = {
  id: {
    open: OPEN, close: CLOSE,
    username: '👤 **Via Username juga buka!** Robux langsung dikirim ke akunmu, tanpa perlu join community.',
    discount: (d) => `🏷️ **Lagi DISKON ${d}%** untuk semua jumlah! Harga di tiket sudah otomatis terpotong.`,
    closeTesti: '💬 Testimoni buyer',
  },
  en: {
    open: OPEN_EN, close: CLOSE_EN,
    username: '👤 **Via Username is open too!** Robux goes straight to your account, no need to join the community.',
    discount: (d) => `🏷️ **${d}% OFF** on every amount! The price in your ticket is already discounted.`,
    closeTesti: '💬 Buyer reviews',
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
 * @param {{ lang?: 'id'|'en', ticket: string, testi: string, discount?: number, username?: boolean, last?: object }} opts
 *   bahasa, channel mention, diskon aktif, Via Username buka, indeks pengumuman sebelumnya (bahasa & jenis yang sama)
 * @returns {{ content: string, used: object }}
 */
export function announcement(kind, { lang = 'id', ticket, testi, discount = 0, username = false, last } = {}) {
  const P = POOLS[lang] || POOLS.id
  if (kind === 'open') {
    const pool = P.open
    const i = choose(pool, last)
    const content = [
      `# ${pool.title[i.title]} @everyone`,
      pool.intro[i.intro],
      '',
      pool.pitch[i.pitch],
      ...(username ? ['', P.username] : []),
      ...(discount ? ['', P.discount(discount)] : []),
      '',
      `${pool.order[i.order]}: ${ticket}`,
      `${pool.testi[i.testi]}: ${testi}`,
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
