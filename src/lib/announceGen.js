// Generator pesan pengumuman acak (menu Announce). Berjalan di browser, tanpa AI / biaya.
// Dengan kode promo: pesan promo yang menyebut potongan, minimal pembelian, kuota, masa berlaku,
// plus baris "🎟️ Kode Voucher : KODE". Tanpa kode: pesan ajakan topup biasa.
import { promoValueText } from './promos'

export const TICKET_CHANNEL_ID = '1438996808381628617' // #ticket-topup
export const TESTI_CHANNEL_ID = '1456448582076076274' // #testimoni
export const CHANNEL_NAMES = { [TICKET_CHANNEL_ID]: 'ticket-topup', [TESTI_CHANNEL_ID]: 'testimoni' }
const TICKET = `<#${TICKET_CHANNEL_ID}>`
const TESTI = `<#${TESTI_CHANNEL_ID}>`

export const VOUCHER_LABEL = '🎟️ Kode Voucher :'
export const voucherLine = (code) => `${VOUCHER_LABEL} **${code}**`

const PROMO = {
  title: [
    '🔥 PROMO SPESIAL HARI INI!',
    '🎉 ADA VOUCHER BARU NIH GUYS!',
    '💸 WAKTUNYA HEMAT BELI ROBUX!',
    '🚨 DISKON ALERT! 🚨',
    '🎁 BAGI-BAGI VOUCHER ROBUX!',
    '⚡ FLASH PROMO 2KULI!',
  ],
  intro: [
    'Halo guys! Hari ini ada potongan **{val}** buat topup Robux di 2Kuli.',
    'Buat kalian yang mau topup Robux, ada voucher **{val}** yang bisa langsung dipakai!',
    'Lumayan banget nih, potongan **{val}** khusus buat kalian yang gercep.',
    'Kabar gembira! Topup Robux sekarang bisa lebih murah, ada potongan **{val}** buat kalian.',
    'Dompet aman, Robux tetap jalan! Pakai voucher ini dan dapat potongan **{val}**.',
  ],
  howto: [
    'Masukkan kodenya waktu buka tiket, atau lewat tombol 🎟️ di dalam tiket.',
    'Tinggal ketik kodenya pas buka tiket, potongan langsung terpasang otomatis.',
    'Cara pakainya gampang: isi kode di kolom voucher waktu buka tiket.',
  ],
  quota: ['Kuota cuma **{n} orang**, siapa cepat dia dapat!', 'Terbatas buat **{n} orang** pertama aja, jangan sampai kehabisan!'],
  cta: [
    `👉 Order sekarang di ${TICKET}`,
    `👉 Langsung gas buka tiket di ${TICKET}`,
    `👉 Buruan cek ${TICKET} sebelum kehabisan!`,
  ],
  outro: ['Jangan sampai kelewatan! 🔥', 'Gas sebelum kuotanya habis! 🚀', 'Happy topup guys! 💛', 'Sampai ketemu di tiket! 😎', 'Kapan lagi hemat kayak gini? 🤑'],
}

const PLAIN = {
  title: [
    '🛒 TOPUP ROBUX 2KULI LAGI BUKA!',
    '💎 STOK ROBUX AMAN, GAS ORDER!',
    '⚡ TOPUP ROBUX CEPAT & AMAN',
    '🎮 LAGI BUTUH ROBUX?',
    '🚀 JAJAN ROBUX DI 2KULI AJA!',
  ],
  intro: [
    'Halo guys! Topup Robux di 2Kuli lagi buka, prosesnya cepat dan aman.',
    'Butuh Robux buat item, gamepass, atau skin baru? 2Kuli siap bantu!',
    'Stok Robux lagi aman nih, yuk langsung order sebelum ramai!',
    'Yang dari kemarin nanya kapan bisa order, sekarang udah bisa ya!',
    'Main makin seru kalau Robux-nya penuh. Yuk topup di 2Kuli!',
  ],
  points: [
    '✅ Bayar gampang tinggal scan QRIS',
    '✅ Semua e-wallet & m-banking bisa',
    `✅ Harga bersaing, cek pricelist di ${TICKET}`,
    `✅ Sudah banyak buyer puas, cek ${TESTI}`,
    '✅ Admin fast respon & ramah',
    '✅ Proses aman dan terpercaya',
  ],
  cta: PROMO.cta,
  outro: PROMO.outro,
}

const fmtDate = (iso) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const at = (list, r) => list[Math.floor(r * list.length) % list.length]

/** Angka acak untuk tiap bagian. Disimpan supaya ganti kode menghasilkan pesan yang sama dengan isi kode baru. */
export const newSeed = () => Array.from({ length: 8 }, () => Math.random())

/** Susun pesan. promo: baris dari tabel promo_codes atau null. */
export function buildMessage(seed, promo) {
  const [a, b, c, d, e, f, g, h] = seed
  if (!promo) {
    const first = Math.floor(c * PLAIN.points.length)
    const second = (first + 1 + Math.floor(d * (PLAIN.points.length - 1))) % PLAIN.points.length
    return [
      `**${at(PLAIN.title, a)}**`,
      at(PLAIN.intro, b),
      '',
      PLAIN.points[first],
      PLAIN.points[second],
      '',
      at(PLAIN.cta, e),
      at(PLAIN.outro, f),
    ].join('\n')
  }
  const details = [
    promo.min_robux ? `Berlaku untuk pembelian minimal **R$ ${Number(promo.min_robux).toLocaleString('id-ID')}**.` : null,
    promo.max_uses ? at(PROMO.quota, g).replace('{n}', Number(promo.max_uses).toLocaleString('id-ID')) : null,
    promo.expires_at ? `Berlaku sampai **${fmtDate(promo.expires_at)} WIB**.` : null,
    '1 akun cuma bisa pakai 1x ya.',
  ].filter(Boolean)
  return [
    `**${at(PROMO.title, a)}**`,
    at(PROMO.intro, b).replace('{val}', promoValueText(promo)),
    '',
    voucherLine(promo.code),
    ...details,
    at(PROMO.howto, h),
    '',
    at(PROMO.cta, e),
    at(PROMO.outro, f),
  ].join('\n')
}
