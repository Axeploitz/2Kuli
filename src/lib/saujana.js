import { supabase } from './supabase'

const TABLE = 'saujana_leaderboards'
export const SAUJANA_UNIVERSE_ID = '10772362908'
export const TOP_N = 5

function friendly(error) {
  const msg = error?.message || ''
  if (/saujana_leaderboards/.test(msg) && /does not exist|schema cache|relation/i.test(msg)) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-024-top-spender-saujana.sql di Supabase SQL Editor.')
  }
  return error
}

/** Parser CSV sederhana (mendukung kolom berkutip, koma & baris baru di dalam kutip) */
export function parseCsv(text) {
  const rows = []
  let row = [], field = '', q = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++ } else q = false }
      else field += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  const [head, ...body] = rows
  if (!head) return []
  const keys = head.map((h) => h.trim())
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])))
}

const REQUIRED = ['Id', 'Buyer User Id', 'Date and Time', 'Universe Id', 'Universe', 'Asset Type', 'Price']
const isSaujana = (r) => r['Universe Id'] === SAUJANA_UNIVERSE_ID || /saujana/i.test(r.Universe)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const MONTHS_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

/** Label periode dari tanggal pertama & terakhir (UTC, sama seperti laporan Roblox) */
export function periodLabel(from, to) {
  if (!from || !to) return ''
  const p = (iso) => {
    const d = new Date(iso)
    return { d: d.getUTCDate(), m: d.getUTCMonth(), y: d.getUTCFullYear() }
  }
  const a = p(from), b = p(to)
  const lastDay = new Date(Date.UTC(b.y, b.m + 1, 0)).getUTCDate()
  if (a.y === b.y && a.m === b.m) {
    return a.d === 1 && b.d === lastDay ? `${MONTHS_LONG[a.m]} ${a.y}` : `${a.d}–${b.d} ${MONTHS[a.m]} ${a.y}`
  }
  return `${a.d} ${MONTHS[a.m]}${a.y !== b.y ? ` ${a.y}` : ''} – ${b.d} ${MONTHS[b.m]} ${b.y}`
}

/**
 * Baca 1+ file CSV Sales Of Goods → pembelian di map Saujana saja.
 * Semua jenis pembelian di map Saujana dihitung (Game Pass, Developer Product, Private Server, dll),
 * memakai kolom Price (Robux yang dibayar pembeli). Transaksi dobel (Id sama) dihitung sekali.
 */
export async function readFiles(files) {
  const seen = new Set()
  const sales = [] // { buyer, t, type, price, revenue, held }
  let rows = 0, other = 0, first = null, last = null
  for (const file of files) {
    const data = parseCsv(await file.text())
    const missing = REQUIRED.filter((k) => !(k in (data[0] || {})))
    if (!data.length || missing.length) throw new Error(`${file.name}: bukan laporan Sales Of Goods (kolom ${missing.join(', ') || 'kosong'}).`)
    for (const r of data) {
      rows++
      if (seen.has(r.Id)) continue
      seen.add(r.Id)
      if (!isSaujana(r)) { other++; continue }
      const price = Number(r.Price) || 0
      const t = r['Date and Time']
      if (price <= 0 || !/^\d+$/.test(r['Buyer User Id']) || !t) continue
      sales.push({ buyer: r['Buyer User Id'], t, type: r['Asset Type'], price, revenue: Number(r.Revenue) || 0, held: /held/i.test(r['Hold Status'] || '') })
      if (!first || t < first) first = t
      if (!last || t > last) last = t
    }
  }
  if (!sales.length) throw new Error('Tidak ada pembelian di map Saujana pada file ini.')
  // Tanggal (UTC, sama dengan kolom "Date and Time" di laporan) untuk input tanggal
  return { files: files.map((f) => f.name), rows, other, sales, minDate: first.slice(0, 10), maxDate: last.slice(0, 10) }
}

/** Peringkat spender dari pembelian di rentang tanggal fromDate..toDate (YYYY-MM-DD, UTC, termasuk kedua ujung) */
export function rankSales(data, fromDate, toDate) {
  const byBuyer = new Map()
  const byType = {}
  let robux = 0, revenue = 0, heldRevenue = 0
  for (const s of data.sales) {
    const day = s.t.slice(0, 10)
    if ((fromDate && day < fromDate) || (toDate && day > toDate)) continue
    const b = byBuyer.get(s.buyer) || { roblox_id: s.buyer, total: 0, purchases: 0 }
    b.total += s.price
    b.purchases++
    byBuyer.set(s.buyer, b)
    byType[s.type] = (byType[s.type] || 0) + s.price
    robux += s.price
    revenue += s.revenue
    if (s.held) heldRevenue += s.revenue
  }
  const ranking = [...byBuyer.values()].sort((a, b) => b.total - a.total || b.purchases - a.purchases)
  return {
    files: data.files, rows: data.rows, other: data.other, robux, revenue, heldRevenue, byType, fromDate, toDate,
    buyers: ranking.length, purchases: ranking.reduce((s, b) => s + b.purchases, 0),
    period: periodLabel(`${fromDate}T00:00:00Z`, `${toDate}T00:00:00Z`),
    top: ranking.slice(0, 10).map((b, i) => ({ rank: i + 1, ...b, total: Math.round(b.total) })),
  }
}

export async function listLeaderboards(limit = 20) {
  const { data, error } = await supabase.from(TABLE).select('*').order('created_at', { ascending: false }).limit(limit)
  if (error) throw friendly(error)
  return data
}

export async function createLeaderboard(values) {
  const { data, error } = await supabase.from(TABLE).insert(values).select().single()
  if (error) throw friendly(error)
  return data
}

export async function updateLeaderboard(id, values) {
  const { data, error } = await supabase.from(TABLE).update(values).eq('id', id).select().single()
  if (error) throw friendly(error)
  return data
}

export async function deleteLeaderboard(row) {
  const cards = (row.entries || []).map((e) => e.card).filter(Boolean)
  const { error } = await supabase.from(TABLE).delete().eq('id', row.id)
  if (error) throw friendly(error)
  if (cards.length) await supabase.storage.from('announce').remove(cards).catch(() => {})
}

export async function cardUrls(paths) {
  const list = [...new Set(paths.filter(Boolean))]
  if (!list.length) return {}
  const { data, error } = await supabase.storage.from('announce').createSignedUrls(list, 3600)
  if (error) return {}
  return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]))
}

const THANKS = 'Thank you for your incredible support and generosity. Your contributions mean so much to us and help make Saujana even better. We truly appreciate every single one of you! ❤️'
export const fmtRobux = (n) => Number(n || 0).toLocaleString('de-DE')

/** Sama persis dengan pesan yang dikirim bot (bot/src/saujana.js) */
export function entryMessage(e) {
  const tag = e.discord_id ? `<@${e.discord_id}>` : `@${e.name || e.roblox_id}`
  return `${e.rank > 1 ? '=================================\n\n' : ''}# TOP ${e.rank} ${tag} 💖\n\`\`\`${THANKS}\`\`\`\n**TOTAL : ${fmtRobux(e.total)} Robux**`
}

export const CLOSING = [
  '# TOP SPENDER SAUJANA 💖',
  'Leaderboard Top Spender Saujana akan diperbarui setiap bulan. Terima kasih atas dukungan kalian! ❤️',
  'The Saujana Top Spender Leaderboard will be updated every month. Thank you for your support! ❤️',
  '```Data diambil dari laporan Sales Of Goods komunitas.```',
  "```Data is sourced from the community's Sales Of Goods reports.```",
].join('\n')

export const TICKET_CHANNEL_ID = '1407395440181117099' // #【🎫】open-ticket
export const MAJESTY = [
  '====================',
  '',
  '# THE TOP 5 SPENDERS CAN CLAIM AN EXCLUSIVE **MAJESTY BADGE!**',
  `*please text <#${TICKET_CHANNEL_ID}>  to claim yours!*`,
  '',
  '```BADGE KHUSUS MAJESTY AKAN DIPERBARUI SETIAP BULAN (THE EXCLUSIVE MAJESTY BADGE UPDATE EVERY MONTH)',
  'EXCLUSIVE BENEFITS :',
  '- MAJESTY Join Notification',
  '- MAJESTY Custom Profile tag',
  '- MAJESTY Chat Tag',
  '- MAJESTY Tag',
  '- MAJESTY Overhead```',
].join('\n')

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** "NOV - DEC 2026" dari rentang tanggal leaderboard (sama dengan bot) */
export function periodHeading(row) {
  const a = row.source?.date_from, b = row.source?.date_to
  if (!a || !b) return String(row.period || '').toUpperCase()
  const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number)
  if (ya === yb && ma === mb) return `${MON[ma - 1]} ${ya}`
  return ya === yb ? `${MON[ma - 1]} - ${MON[mb - 1]} ${yb}` : `${MON[ma - 1]} ${ya} - ${MON[mb - 1]} ${yb}`
}
export const headerMessage = (row) => `@everyone\n# 🔊 TOP SPENDER PERIODE ${periodHeading(row)}`
