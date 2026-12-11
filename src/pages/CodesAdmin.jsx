import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useNoIndex } from '../lib/useNoIndex'
import { num, rupiah } from '../lib/format'
import { supabase } from '../lib/supabase'
import { checkOwner, ownerDirectory } from '../lib/transactions'
import {
  DAY_MS, deletePromoCode, deleteRedemption, listPromoCodes, listRedemptions, promoStatus, promoValueText, savePromoCode, setPromoActive,
} from '../lib/promos'
import DashboardHeader from '../components/DashboardHeader'
import PromoForm from '../components/PromoForm'

const fmtDateTime = (iso) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const FILTERS = [['all', 'Semua'], ['active', 'Aktif'], ['scheduled', 'Terjadwal'], ['ended', 'Selesai']]

function validityText(c, now) {
  const start = new Date(c.starts_at).getTime()
  if (start > now) return `Mulai ${fmtDateTime(c.starts_at)}`
  if (!c.expires_at) return 'Berlaku selamanya'
  const end = new Date(c.expires_at).getTime()
  if (end <= now) return `Berakhir ${fmtDateTime(c.expires_at)}`
  const left = end - now
  const rest = left >= DAY_MS ? `${Math.floor(left / DAY_MS)} hari lagi` : left >= 3600_000 ? `${Math.floor(left / 3600_000)} jam lagi` : 'kurang dari 1 jam'
  return `s/d ${fmtDateTime(c.expires_at)} · ${rest}`
}

export default function CodesAdmin() {
  useNoIndex()
  const { session, signOut } = useAuth()
  const [owner, setOwner] = useState(null)
  const [codes, setCodes] = useState([])
  const [redemptions, setRedemptions] = useState([])
  const [directory, setDirectory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | row
  const [open, setOpen] = useState(null) // id kode yang daftar pemakaiannya dibuka
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const [c, r, dir] = await Promise.all([listPromoCodes(), listRedemptions(), ownerDirectory().catch(() => [])])
      setCodes(c)
      setRedemptions(r)
      setDirectory(dir)
      setNow(Date.now())
    } catch (e) {
      setError(e.message)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    checkOwner()
      .then((ok) => { setOwner(ok); if (ok) load(); else setLoading(false) })
      .catch((e) => { setOwner(false); setLoading(false); setError(e.message) })
  }, [load])

  // Realtime: pemakaian kode dari Discord langsung muncul
  useEffect(() => {
    if (!owner) return
    let t
    const ch = supabase.channel('codes-realtime')
    const refresh = () => { clearTimeout(t); t = setTimeout(() => load(true), 500) }
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'promo_codes' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promo_redemptions' }, refresh)
      .subscribe()
    const tick = setInterval(() => setNow(Date.now()), 60_000) // status kedaluwarsa ikut berubah
    return () => { clearTimeout(t); clearInterval(tick); supabase.removeChannel(ch) }
  }, [owner, load])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(t)
  }, [notice])

  const usesOf = useMemo(() => {
    const m = new Map()
    for (const r of redemptions) {
      const u = m.get(r.code_id) || { all: [], used: 0, reserved: 0, saved: 0 }
      u.all.push(r)
      if (r.status === 'used') u.used += 1
      else u.reserved += 1
      m.set(r.code_id, u)
    }
    return m
  }, [redemptions])
  const uses = (id) => usesOf.get(id) || { all: [], used: 0, reserved: 0 }

  const rows = useMemo(() => {
    const needle = q.trim().toUpperCase()
    return codes
      .map((c) => ({ c, u: uses(c.id), st: promoStatus(c, uses(c.id).all.length, now) }))
      .filter(({ st }) => filter === 'all' || (filter === 'ended' ? ['expired', 'full', 'inactive'].includes(st.key) : st.key === filter))
      .filter(({ c }) => !needle || c.code.includes(needle) || (c.notes || '').toUpperCase().includes(needle))
  }, [codes, usesOf, filter, q, now]) // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).slice(0, 7)
    return {
      active: codes.filter((c) => promoStatus(c, uses(c.id).all.length, now).key === 'active').length,
      used: redemptions.filter((r) => r.status === 'used').length,
      month: redemptions.filter((r) => r.status === 'used' && new Date(r.used_at || r.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).startsWith(month)).length,
      reserved: redemptions.filter((r) => r.status === 'reserved').length,
    }
  }, [codes, redemptions, now]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSubmit(values) {
    const isNew = editing === 'new'
    await savePromoCode(isNew ? null : editing, values)
    setNotice(isNew ? `Kode ${values.code} dibuat.` : 'Perubahan tersimpan.')
    setEditing(null)
    load(true)
  }

  async function handleToggle(c) {
    try {
      await setPromoActive(c.id, !c.active)
      setCodes((list) => list.map((x) => (x.id === c.id ? { ...x, active: !c.active } : x)))
      setNotice(c.active ? `Kode ${c.code} dinonaktifkan.` : `Kode ${c.code} diaktifkan.`)
    } catch (e) {
      setError(e.message)
    }
  }

  async function handleDelete(c) {
    const n = uses(c.id).all.length
    if (!window.confirm(`Hapus kode ${c.code}?${n ? `\nRiwayat ${n} pemakaian ikut terhapus. Transaksi yang sudah tercatat tidak berubah.` : ''}`)) return
    try {
      await deletePromoCode(c.id)
      setCodes((list) => list.filter((x) => x.id !== c.id))
      setNotice(`Kode ${c.code} dihapus.`)
    } catch (e) {
      setError(e.message)
    }
  }

  async function handleFreeSlot(r, c) {
    if (!window.confirm(`Hapus pemakaian ini dari kode ${c.code}?\nKuota kembali 1 dan akun Discord ini bisa memakai kode lagi.`)) return
    try {
      await deleteRedemption(r.id)
      setRedemptions((list) => list.filter((x) => x.id !== r.id))
      setNotice('Pemakaian dihapus, kuota kembali.')
    } catch (e) {
      setError(e.message)
    }
  }

  async function copy(code) {
    try {
      await navigator.clipboard.writeText(code)
      setNotice(`Kode ${code} disalin.`)
    } catch { /* clipboard diblokir browser */ }
  }

  const myName = directory.find((d) => d.id === session?.user?.id)?.name || ''
  const nameOfId = (id) => directory.find((d) => d.id === id)?.name || '–'
  const closeForm = useCallback(() => setEditing(null), [])
  const header = <DashboardHeader name={myName} email={session?.user?.email} onSignOut={signOut} showTabs={owner !== false} />

  if (owner === false) {
    return (
      <div className="min-h-screen bg-gold-page">
        {header}
        <main className="max-w-xl mx-auto px-5 py-24">
          <div className="card p-6 sm:p-8 shadow-2xl shadow-black/40">
            <p className="eyebrow mb-3">Akses ditolak</p>
            <h1 className="font-display font-bold text-3xl tracking-tight">Akun belum terdaftar sebagai owner</h1>
            {error && <p className="mt-4 text-danger text-sm">{error}</p>}
          </div>
        </main>
      </div>
    )
  }

  const busy = loading || owner === null

  return (
    <div className="min-h-screen bg-gold-page">
      {header}

      <main className="max-w-6xl mx-auto px-5 sm:px-8 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-bg/60 mb-2">Diskon &amp; voucher</p>
            <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-bg">Code</h1>
            <p className="text-bg/70 mt-1.5 text-sm max-w-[62ch]">
              Buyer memasukkan kode di popup topup Discord (di bawah pilihan bahasa). Kuota terpakai saat buyer klik Payment,
              dan kembali otomatis kalau tiket batal sebelum bayar.
            </p>
          </div>
          <button onClick={() => setEditing('new')} disabled={busy} className="btn-dark px-5 py-3">
            <span className="text-lg leading-none -mt-0.5">+</span> Buat kode
          </button>
        </div>

        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-label="Ringkasan kode">
          <Stat label="Kode aktif" value={busy ? '…' : num(stats.active)} accent />
          <Stat label="Total dipakai (sudah bayar)" value={busy ? '…' : num(stats.used)} />
          <Stat label="Dipakai bulan ini" value={busy ? '…' : num(stats.month)} />
          <Stat label="Sedang di tiket (belum bayar)" value={busy ? '…' : num(stats.reserved)} />
        </section>

        <section className="card mt-8 shadow-2xl shadow-black/40">
          <div className="p-4 sm:p-5 border-b border-line flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[12rem]">
              <label className="label" htmlFor="cq">Cari</label>
              <input id="cq" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode atau catatan" className="field py-2" />
            </div>
            <div>
              <span className="label">Status</span>
              <div className="flex rounded-lg border border-line-strong overflow-hidden text-sm" role="group" aria-label="Filter status">
                {FILTERS.map(([v, t]) => (
                  <button key={v} type="button" onClick={() => setFilter(v)} aria-pressed={filter === v}
                    className={`px-3 py-2 font-semibold ${filter === v ? 'bg-gold/15 text-yellow' : 'text-muted hover:text-fg'}`}>{t}</button>
                ))}
              </div>
            </div>
            <button onClick={() => load(true)} disabled={busy} className="btn-ghost py-2">Refresh</button>
          </div>

          {error && <p role="alert" className="m-4 sm:m-5 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}

          {busy ? (
            <p className="py-14 text-center text-muted">Memuat…</p>
          ) : rows.length === 0 ? (
            <div className="py-14 px-5 text-center">
              <p className="text-muted">{codes.length ? 'Tidak ada kode yang cocok dengan filter.' : 'Belum ada kode. Buat kode pertama untuk promo atau giveaway.'}</p>
              {!codes.length && <button onClick={() => setEditing('new')} className="btn-primary mt-4 px-5">+ Buat kode</button>}
            </div>
          ) : (
            <ul>
              {rows.map(({ c, u, st }) => {
                const total = u.all.length
                const pct = c.max_uses ? Math.min(100, (total / c.max_uses) * 100) : 0
                const expanded = open === c.id
                return (
                  <li key={c.id} className="border-b border-line last:border-0">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 sm:px-5 py-4">
                      {/* Kode + nilai */}
                      <div className="flex items-center gap-3 min-w-0 flex-1 basis-64">
                        <button type="button" onClick={() => copy(c.code)} title="Salin kode"
                          className="group relative shrink-0 rounded-lg border border-dashed border-gold/60 bg-gold/5 px-3 py-2 font-mono font-bold tracking-[0.12em] text-yellow hover:bg-gold/15">
                          {c.code}
                          <span className="ml-2 text-[11px] font-sans font-semibold tracking-normal text-muted group-hover:text-gold-soft">Salin</span>
                        </button>
                        <div className="min-w-0">
                          <p className="font-display font-bold text-lg tabular-nums leading-tight">−{promoValueText(c)}</p>
                          <p className="text-[12px] text-muted truncate">{c.kind === 'percent' ? 'Diskon persen' : 'Voucher Rupiah'}{c.min_robux ? ` · min. R$ ${num(c.min_robux)}` : ''}{c.notes ? ` · ${c.notes}` : ''}</p>
                        </div>
                      </div>

                      {/* Kuota */}
                      <div className="w-full sm:w-44">
                        <p className="text-[13px] tabular-nums">
                          <b className="text-fg">{num(total)}</b>
                          <span className="text-muted"> / {c.max_uses ? num(c.max_uses) : '∞'} user</span>
                          {u.reserved > 0 && <span className="text-[11px] text-gold-soft"> · {u.reserved} di tiket</span>}
                        </p>
                        <div className="mt-1.5 h-1.5 rounded-full bg-line overflow-hidden" aria-hidden="true">
                          <div className={`h-full rounded-full ${pct >= 100 ? 'bg-danger' : 'bg-gradient-to-r from-gold to-yellow'}`}
                            style={{ width: c.max_uses ? `${pct}%` : total ? '100%' : '0%', opacity: c.max_uses ? 1 : 0.35 }} />
                        </div>
                      </div>

                      {/* Masa berlaku + status */}
                      <div className="min-w-0 flex-1 basis-56 text-[13px]">
                        <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${st.tone}`}>{st.label}</span>
                        <p className="text-muted mt-1 tabular-nums">{validityText(c, now)}</p>
                      </div>

                      {/* Aksi */}
                      <div className="flex items-center gap-1.5 text-sm ml-auto">
                        <button onClick={() => setOpen(expanded ? null : c.id)} aria-expanded={expanded}
                          className="px-2.5 py-1.5 rounded-md font-semibold text-muted hover:bg-raised hover:text-fg">
                          Pemakaian {expanded ? '▴' : '▾'}
                        </button>
                        <button onClick={() => handleToggle(c)} className="px-2.5 py-1.5 rounded-md font-semibold hover:bg-raised hover:text-yellow">
                          {c.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button onClick={() => setEditing(c)} className="px-2.5 py-1.5 rounded-md font-semibold hover:bg-raised hover:text-yellow">Edit</button>
                        <button onClick={() => handleDelete(c)} className="px-2.5 py-1.5 rounded-md text-muted hover:bg-danger/10 hover:text-danger">Hapus</button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="px-4 sm:px-5 pb-4">
                        <div className="rounded-xl border border-line bg-bg/40">
                          <p className="px-4 py-2.5 border-b border-line text-[12px] text-muted">
                            Dibuat {fmtDateTime(c.created_at)} oleh {nameOfId(c.created_by)}
                          </p>
                          {u.all.length === 0 ? (
                            <p className="px-4 py-6 text-center text-sm text-muted">Belum ada yang memakai kode ini.</p>
                          ) : (
                            <ul>
                              {u.all.map((r) => {
                                const tx = r.robux_transactions
                                return (
                                  <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 border-b border-line last:border-0 text-[13px]">
                                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${r.status === 'used' ? 'bg-ok/15 text-ok' : 'bg-gold/15 text-gold-soft'}`}>
                                      {r.status === 'used' ? 'Sudah bayar' : 'Di tiket'}
                                    </span>
                                    <span className="font-semibold min-w-0 truncate">
                                      {tx ? (tx.buyer_display_name || tx.buyer_username) : r.roblox_username ? `@${r.roblox_username}` : 'Belum ada transaksi'}
                                      {tx && <span className="text-muted font-normal"> @{tx.buyer_username}</span>}
                                    </span>
                                    {tx && <span className="tabular-nums">R$ {num(tx.robux)} · <b className="text-yellow">{rupiah(tx.amount)}</b></span>}
                                    <span className="text-muted tabular-nums">Discord ID {r.discord_user_id}</span>
                                    <span className="text-muted tabular-nums ml-auto">{fmtDateTime(r.used_at || r.created_at)}</span>
                                    <button onClick={() => handleFreeSlot(r, c)} className="px-2 py-1 rounded-md text-muted hover:bg-danger/10 hover:text-danger"
                                      title="Hapus pemakaian ini, kuota kembali 1">Hapus</button>
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </main>

      {editing && (
        <PromoForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing}
          onCancel={closeForm} onSubmit={handleSubmit} />
      )}

      {notice && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-lg border border-gold/40 bg-raised px-4 py-3 text-sm font-semibold shadow-2xl shadow-black/60">
          <span className="h-2 w-2 rounded-full bg-yellow" aria-hidden="true" />
          {notice}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, accent }) {
  return (
    <div className={`card p-4 sm:p-5 shadow-xl shadow-black/30 ${accent ? 'border-gold/50' : ''}`}>
      <p className="text-[13px] text-muted">{label}</p>
      <p className={`font-display font-bold mt-2 tabular-nums tracking-tight break-words ${accent ? 'text-yellow text-2xl sm:text-3xl' : 'text-xl sm:text-2xl'}`}>{value}</p>
    </div>
  )
}
