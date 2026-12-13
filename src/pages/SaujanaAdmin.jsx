import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useNoIndex } from '../lib/useNoIndex'
import { supabase } from '../lib/supabase'
import { checkOwner, ownerDirectory } from '../lib/transactions'
import {
  CLOSING, MAJESTY, TOP_N, addMajesty, findRobloxUser, headerMessage, listMajesty, majestyMessages, removeMajesty, syncPatch, updateMajesty, cardUrls, createLeaderboard, deleteLeaderboard, entryMessage, fmtRobux, listLeaderboards, rankSales, readFiles as readCsvFiles, updateLeaderboard,
} from '../lib/saujana'
import DashboardHeader from '../components/DashboardHeader'
import DiscordChannelPreview from '../components/DiscordChannelPreview'

const fmtDateTime = (iso) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const CHANNEL = '#top-spender-saujana'

const STATUS = {
  resolve: { label: 'Mencari akun…', tone: 'bg-gold/15 text-gold-soft' },
  resolving: { label: 'Mencari akun…', tone: 'bg-gold/15 text-gold-soft' },
  draft: { label: 'Siap dicek', tone: 'bg-line text-muted' },
  pending: { label: 'Mengantre…', tone: 'bg-gold/15 text-gold-soft' },
  sending: { label: 'Mengirim…', tone: 'bg-gold/15 text-gold-soft' },
  sent: { label: 'Terkirim', tone: 'bg-ok/15 text-ok' },
  partial: { label: 'Sebagian gagal', tone: 'bg-danger/15 text-danger' },
  failed: { label: 'Gagal', tone: 'bg-danger/15 text-danger' },
}
const WORKING = ['resolve', 'resolving', 'pending', 'sending']

const memberLabel = (c) => c.global_name && c.global_name !== c.username ? `${c.global_name} (${c.username})` : c.username
/** Nama yang tampil di mention Discord: nickname server → display name → username */
const mentionName = (row) => (id) => {
  for (const e of row.entries || []) {
    const c = (e.candidates || []).find((x) => x.id === id)
    if (c && !c.missing) return c.nick || c.global_name || c.username
  }
  return row.source?.mentions?.[id] || null
}

export default function SaujanaAdmin() {
  useNoIndex()
  const { session, signOut } = useAuth()
  const [owner, setOwner] = useState(null)
  const [directory, setDirectory] = useState([])
  const [history, setHistory] = useState([])
  const [urls, setUrls] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [csv, setCsv] = useState(null) // hasil baca CSV (pembelian Saujana)
  const [range, setRange] = useState({ from: '', to: '' }) // YYYY-MM-DD (UTC)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [activeId, setActiveId] = useState(null)
  const [majesty, setMajesty] = useState([]) // Majesty Member (pernah masuk TOP 5)
  const [majestyError, setMajestyError] = useState('')
  const fileRef = useRef(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [h, dir, maj] = await Promise.all([
        listLeaderboards(), ownerDirectory().catch(() => []), listMajesty().catch((e) => ({ error: e.message })),
      ])
      setHistory(h)
      if (Array.isArray(maj)) { setMajesty(maj); setMajestyError('') } else setMajestyError(maj.error)
      setDirectory(dir)
      setUrls(await cardUrls(h.flatMap((r) => (r.entries || []).map((e) => e.card))))
      setError('')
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

  // Realtime: hasil cari akun & status kirim dari bot langsung muncul
  useEffect(() => {
    if (!owner) return
    let t
    const ch = supabase.channel('saujana-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'saujana_leaderboards' }, () => {
        clearTimeout(t)
        t = setTimeout(() => load(true), 400)
      })
      .subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [owner, load])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(t)
  }, [notice])

  const myName = directory.find((d) => d.id === session?.user?.id)?.name || ''
  const nameOfId = (id) => directory.find((d) => d.id === id)?.name || '–'
  const active = history.find((r) => r.id === activeId) || history[0] || null
  const rangeError = csv && (!range.from || !range.to) ? 'Isi tanggal mulai & sampai.' : range.from > range.to ? 'Tanggal mulai harus sebelum tanggal sampai.' : ''
  const analysis = useMemo(() => (csv && !rangeError ? rankSales(csv, range.from, range.to, majesty) : null), [csv, range, rangeError, majesty])
  const setAnalysis = (v) => { if (!v) setCsv(null) }

  // Draft mengikuti Majesty Member terbaru (TOP 5 = spender baru, member pindah ke daftar paling bawah)
  useEffect(() => {
    if (!active || majestyError || !['draft', 'failed'].includes(active.status)) return
    const patch = syncPatch(active, majesty)
    if (!patch) return
    setHistory((h) => h.map((r) => (r.id === active.id ? { ...r, ...patch } : r)))
    updateLeaderboard(active.id, patch).catch((e) => setError(e.message))
  }, [active, majesty, majestyError])

  // ---- Upload CSV ----
  async function readFiles(list) {
    const files = [...list].filter((f) => /\.csv$/i.test(f.name) || f.type === 'text/csv')
    if (!files.length) return setError('Pilih file .csv laporan Sales Of Goods.')
    setReading(true)
    setError('')
    try {
      const data = await readCsvFiles(files)
      setCsv(data)
      setRange({ from: data.minDate, to: data.maxDate })
    } catch (e) {
      setCsv(null)
      setError(e.message)
    }
    setReading(false)
  }

  async function startLeaderboard() {
    if (!analysis?.top.length) return setError('Tidak ada pembelian Saujana di rentang tanggal ini.')
    if (majestyError) return setError(majestyError)
    setSaving(true)
    try {
      const row = await createLeaderboard({
        period: analysis.period,
        source: { files: analysis.files, rows: analysis.rows, purchases: analysis.purchases, buyers: analysis.buyers, robux: analysis.robux, date_from: analysis.fromDate, date_to: analysis.toDate, by_type: analysis.byType, totals: analysis.totals },
        entries: analysis.top.slice(0, TOP_N).map(({ rank, roblox_id, total, purchases }) => ({ rank, roblox_id, total, purchases })),
        majesty: analysis.majesty,
        status: 'resolve',
      })
      setAnalysis(null)
      setActiveId(row.id)
      setNotice('Bot sedang mencari akun Roblox & Discord, lalu membuat gambar profil…')
      load(true)
    } catch (e) {
      setError(e.message)
    }
    setSaving(false)
  }

  // ---- Edit akun Discord ----
  async function saveEntries(row, entries, extra = {}) {
    setHistory((h) => h.map((r) => (r.id === row.id ? { ...r, entries, ...extra } : r)))
    try {
      await updateLeaderboard(row.id, { entries, ...extra })
    } catch (e) {
      setError(e.message)
      load(true)
    }
  }

  const setEntry = (row, rank, patch, refresh = false) =>
    saveEntries(row, row.entries.map((e) => (e.rank === rank ? { ...e, ...patch } : e)), refresh ? { status: 'resolve', error: null } : {})

  function searchDiscord(row, rank, query) {
    const q = query.trim()
    if (!q) return
    saveEntries(row, row.entries.map((e) => (e.rank === rank ? { ...e, query: q } : e)), { status: 'resolve', error: null })
  }

  async function send(row) {
    const untagged = row.entries.filter((e) => !e.discord_id).map((e) => `TOP ${e.rank}`)
    const again = row.status === 'sent' || row.status === 'partial'
    const msg = [
      again ? `Leaderboard ini sudah pernah dikirim. Kirim LAGI ke ${CHANNEL} (dengan tag @everyone)?` : `Kirim ke ${CHANNEL}?\n\nJudul periode + tag @everyone → TOP 1–${row.entries.length} → penutup → MAJESTY BADGE → daftar Majesty Member\n\nSetelah terkirim, TOP 1–${row.entries.length} otomatis jadi Majesty Member.`,
      untagged.length ? `\n${untagged.join(', ')} tanpa tag Discord (ditulis @username Roblox).` : '',
    ].join('')
    if (!window.confirm(msg)) return
    setSaving(true)
    try {
      await updateLeaderboard(row.id, { status: 'pending', error: null, results: [] })
      setNotice(`Dikirim ke bot. Status terlihat di sini.`)
      load(true)
    } catch (e) {
      setError(e.message)
    }
    setSaving(false)
  }

  // Pesan yang sudah terkirim di-edit bot mengikuti data & format terbaru (tanpa kirim ulang / ping)
  async function editSent(row) {
    if (!window.confirm(`Perbarui pesan yang sudah terkirim di ${CHANNEL} sesuai preview sekarang?\nPesan di-edit (tidak dikirim ulang, tidak ada ping @everyone).`)) return
    setSaving(true)
    try {
      const fresh = syncPatch(row, majesty)?.majesty ?? row.majesty // tag Discord Majesty Member terbaru
      await updateLeaderboard(row.id, { majesty: fresh, error: null, source: { ...row.source, edit_request: new Date().toISOString() } })
      setNotice('Bot sedang memperbarui pesan di Discord…')
      load(true)
    } catch (e) {
      setError(e.message)
    }
    setSaving(false)
  }

  async function remove(row) {
    if (!window.confirm('Hapus leaderboard ini dari riwayat? Pesan yang sudah terkirim di Discord tidak ikut terhapus.')) return
    try {
      await deleteLeaderboard(row)
      if (activeId === row.id) setActiveId(null)
      load(true)
    } catch (e) {
      setError(e.message)
    }
  }

  const majestyMenu = <MajestyManager members={majesty} error={majestyError} onChanged={() => load(true)} onError={setError} onNotice={setNotice} />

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

  return (
    <div className="min-h-screen bg-gold-page">
      {header}

      <main className="max-w-6xl mx-auto px-5 sm:px-8 py-10">
        <div className="mb-8">
          <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-bg/60 mb-2">Discord Saujana</p>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-bg">Top Spender Saujana</h1>
          <p className="text-bg/70 mt-1.5 text-sm max-w-[70ch]">
            Upload laporan CSV Sales Of Goods. Semua pembelian di map Saujana dihitung (Game Pass, Developer Product, Private Server, dll),
            lalu bot mengirim TOP {TOP_N} beserta gambar profil Roblox &amp; tag Discord ke {CHANNEL}.
          </p>
        </div>

        {error && <p role="alert" className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}

        {/* Upload */}
        <section className="card p-4 sm:p-6 shadow-2xl shadow-black/40" aria-label="Upload CSV">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); readFiles(e.dataTransfer.files) }}
            className={`rounded-xl border border-dashed p-5 text-center transition-colors ${dragOver ? 'border-gold bg-gold/10' : 'border-line-strong'}`}>
            <p className="text-sm text-muted">Seret file CSV ke sini, atau</p>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={reading} className="btn-ghost mt-2 py-2 px-4">
              {reading ? 'Membaca…' : '📄 Pilih file CSV'}
            </button>
            <p className="text-[12px] text-muted/80 mt-2">Bisa beberapa file sekaligus (misal 2 bulan). Transaksi dobel otomatis dihitung sekali.</p>
            <input ref={fileRef} type="file" accept=".csv,text/csv" multiple className="sr-only"
              onChange={(e) => { readFiles(e.target.files); e.target.value = '' }} />
          </div>

          {csv && (
            <div className="mt-5">
              <div className="flex flex-wrap items-end gap-3 mb-4">
                <div>
                  <label className="label" htmlFor="sj-from">Dari tanggal</label>
                  <input id="sj-from" type="date" className="field py-2 text-sm" value={range.from} min={csv.minDate} max={csv.maxDate}
                    onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
                </div>
                <div>
                  <label className="label" htmlFor="sj-to">Sampai tanggal</label>
                  <input id="sj-to" type="date" className="field py-2 text-sm" value={range.to} min={csv.minDate} max={csv.maxDate}
                    onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
                </div>
                {(range.from !== csv.minDate || range.to !== csv.maxDate) && (
                  <button type="button" onClick={() => setRange({ from: csv.minDate, to: csv.maxDate })} className="btn-ghost py-2 px-3 text-sm">Semua tanggal</button>
                )}
                <p className="text-[12px] text-muted basis-full">
                  Isi laporan: {csv.minDate.split('-').reverse().join('/')} – {csv.maxDate.split('-').reverse().join('/')}. Tanggal mengikuti kolom &quot;Date and Time&quot; di laporan (UTC), kedua tanggal ikut dihitung.
                </p>
                {rangeError && <p className="text-[12px] text-danger basis-full">{rangeError}</p>}
              </div>
            </div>
          )}

          {analysis && (
            <div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <Stat label="Periode" value={analysis.period || '–'} />
                <Stat label="Pembelian Saujana" value={analysis.purchases.toLocaleString('id-ID')} />
                <Stat label="Pembeli" value={analysis.buyers.toLocaleString('id-ID')} />
                <Stat label="Dibayar semua pemain" value={`R$ ${fmtRobux(analysis.robux)}`} />
              </div>
              <p className="text-[12px] text-muted mt-2">
                Total semua pembeli dari kolom <b>Price</b> (harga yang dibayar pemain, dipakai untuk peringkat). Masuk ke grup (kolom <b>Revenue</b>, setelah potongan Roblox ±30%):{' '}
                <b className="text-fg">R$ {fmtRobux(Math.round(analysis.revenue))}</b>
                {analysis.heldRevenue > 0 && <>, R$ {fmtRobux(Math.round(analysis.heldRevenue))} di antaranya masih <i>Held</i> (belum cair)</>}.
              </p>
              <p className="text-[12px] text-muted mt-1">
                {analysis.files.join(', ')} · {Object.entries(analysis.byType).map(([k, v]) => `${k}: R$ ${fmtRobux(v)}`).join(' · ')}
                {analysis.other > 0 && ` · ${analysis.other.toLocaleString('id-ID')} transaksi game lain tidak dihitung`}
              </p>
              <ol className="mt-4 divide-y divide-line rounded-lg border border-line">
                {analysis.top.slice(0, TOP_N).map((t) => (
                  <li key={t.roblox_id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="w-14 font-display font-extrabold text-gold">TOP {t.rank}</span>
                    <a href={`https://www.roblox.com/users/${t.roblox_id}/profile`} target="_blank" rel="noreferrer" className="font-mono text-muted hover:text-fg">ID {t.roblox_id} ↗</a>
                    <span className="ml-auto text-muted text-[12px]">{t.purchases}x beli</span>
                    <span className="font-bold tabular-nums">R$ {fmtRobux(t.total)}</span>
                  </li>
                ))}
              </ol>
              {analysis.majesty.length > 0 && (
                <div className="mt-4">
                  <p className="text-[12px] text-muted mb-1.5">
                    👑 <b className="text-fg">Majesty Member</b> tidak ikut TOP baru (sudah pernah masuk). Mereka tampil di daftar paling bawah dengan spending periode ini:
                  </p>
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {analysis.majesty.map((m) => (
                      <li key={m.roblox_id} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <span className="font-semibold">@{m.name || m.roblox_id}</span>
                        {m.since && <span className="text-[12px] text-muted">sejak {m.since}</span>}
                        <span className="ml-auto text-muted text-[12px]">{m.purchases ? `${m.purchases}x beli` : 'tidak ada spending'}</span>
                        <span className="font-bold tabular-nums w-28 text-right">{m.total ? `R$ ${fmtRobux(m.total)}` : '–'}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
                <button type="button" onClick={() => setAnalysis(null)} className="btn-ghost py-3 sm:flex-1">Batal</button>
                <button type="button" onClick={startLeaderboard} disabled={saving || !analysis.top.length} className="btn-primary py-3 sm:flex-[2]">
                  {saving ? 'Menyimpan…' : 'Lanjut: cari akun & buat gambar profil'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Leaderboard aktif */}
        {/* Leaderboard aktif; menu Majesty Member ada di atas preview Discord */}
        {active
          ? <Editor row={active} urls={urls} saving={saving} onEntry={setEntry} onSearch={searchDiscord} onSend={send} onEditSent={editSent} majestyMenu={majestyMenu} />
          : <section className="card mt-8 shadow-2xl shadow-black/40" aria-label="Majesty Member">{majestyMenu}</section>}

        {/* Riwayat */}
        <section className="card mt-8 shadow-2xl shadow-black/40" aria-label="Riwayat leaderboard">
          <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-line">
            <h2 className="font-display font-bold text-lg tracking-tight">Riwayat</h2>
            <span className="text-[13px] text-muted tabular-nums">{history.filter((r) => r.status === 'sent').length} terkirim</span>
          </div>
          {loading ? <p className="py-12 text-center text-muted">Memuat…</p>
            : history.length === 0 ? <p className="py-12 text-center text-muted">Belum ada leaderboard.</p>
              : (
                <ul>
                  {history.map((r) => {
                    const st = STATUS[r.status] || STATUS.draft
                    return (
                      <li key={r.id} className={`px-4 sm:px-5 py-3.5 border-b border-line last:border-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] ${active?.id === r.id ? 'bg-gold/5' : ''}`}>
                        <span className={`rounded-md px-2 py-0.5 text-[12px] font-bold ${st.tone}`}>{st.label}</span>
                        <span className="font-semibold">{r.period || 'Tanpa periode'}</span>
                        <span className="text-muted">{fmtDateTime(r.sent_at || r.created_at)} · {nameOfId(r.created_by)}</span>
                        <span className="ml-auto flex gap-2">
                          {active?.id !== r.id && <button onClick={() => setActiveId(r.id)} className="btn-ghost py-1 px-3">Buka</button>}
                          {!WORKING.includes(r.status) && (
                            <button onClick={() => remove(r)} className="px-3 py-1 rounded-md text-muted hover:bg-danger/10 hover:text-danger">Hapus</button>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
        </section>
      </main>

      {notice && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-lg border border-gold/40 bg-raised px-4 py-3 text-sm font-semibold shadow-2xl shadow-black/60">
          <span className="h-2 w-2 rounded-full bg-yellow" aria-hidden="true" />
          {notice}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div className="rounded-lg border border-line px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p className="font-bold mt-0.5 truncate">{value}</p>
    </div>
  )
}

function Editor({ row, urls, saving, onEntry, onSearch, onSend, onEditSent, majestyMenu }) {
  const st = STATUS[row.status] || STATUS.draft
  const working = WORKING.includes(row.status)
  const entries = [...(row.entries || [])].sort((a, b) => a.rank - b.rank)
  const resultOf = (rank) => (row.results || []).find((r) => r.rank === rank)
  const extras = [[-1, 'Judul + @everyone'], [0, 'Penutup'], [100, 'MAJESTY BADGE'], [200, 'Majesty Member'], [201, 'Majesty Member (2)'], [202, 'Majesty Member (3)']].map(([rank, label]) => ({ ...resultOf(rank), label })).filter((r) => r.rank != null)

  return (
    <section className="card mt-8 shadow-2xl shadow-black/40" aria-label="Leaderboard">
      <div className="flex flex-wrap items-center gap-3 px-4 sm:px-5 py-4 border-b border-line">
        <h2 className="font-display font-bold text-lg tracking-tight">TOP {entries.length} · {row.period || 'Tanpa periode'}</h2>
        <span className={`rounded-md px-2 py-0.5 text-[12px] font-bold ${st.tone}`}>{st.label}</span>
        {row.source?.purchases > 0 && (
          <span className="text-[12px] text-muted">{row.source.purchases.toLocaleString('id-ID')} pembelian · R$ {fmtRobux(row.source.robux)}</span>
        )}
      </div>
      {row.error && <p className="mx-4 sm:mx-5 mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm text-danger">{row.error}</p>}

      <ul>
        {entries.map((e) => (
          <EntryRow key={e.rank} e={e} url={urls[e.card]} disabled={working || saving} result={resultOf(e.rank)}
            onChange={(patch, refresh) => onEntry(row, e.rank, patch, refresh)} onSearch={(q) => onSearch(row, e.rank, q)} />
        ))}
      </ul>

      {majestyMenu}

      <div className="px-4 sm:px-5 py-4 border-t border-line">
        <h3 className="font-display font-bold tracking-tight mb-1">👁️ Preview di Discord</h3>
        <p className="text-[12px] text-muted mb-3">Tampilan yang akan muncul di {CHANNEL}, dikirim berurutan oleh bot: judul periode dengan tag @everyone, TOP 1–{entries.length} (spender baru), pesan penutup, info MAJESTY BADGE, lalu daftar Majesty Member.</p>
        <DiscordChannelPreview
          channelName={row.source?.channel_name || CHANNEL.slice(1)}
          bot={row.source?.bot}
          mention={mentionName(row)}
          channel={(id) => row.source?.channels?.[id]}
          messages={[
            { content: headerMessage(row), highlight: true },
            ...entries.map((e) => ({
              content: entryMessage(e),
              image: { url: urls[e.card], width: 1600, height: 700, placeholder: e.card_error ? 'Gambar gagal dibuat' : 'Gambar profil sedang dibuat…' },
            })),
            { content: CLOSING },
            { content: MAJESTY },
            ...majestyMessages(row).map((content) => ({ content })),
          ]}
        />
        {extras.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {extras.map((r) => (r.ok
              ? <a key={r.rank} href={r.url} target="_blank" rel="noreferrer" className="rounded-md bg-ok/10 px-2 py-0.5 text-[12px] font-semibold text-ok hover:bg-ok/20">✓ {r.label} ↗</a>
              : <span key={r.rank} className="rounded-md bg-danger/10 px-2 py-0.5 text-[12px] font-semibold text-danger">✕ {r.label}: {r.error}</span>))}
          </div>
        )}
        {['sent', 'partial'].includes(row.status) && (() => {
          const editing = row.source?.edit_request && (!row.source.edited_at || row.source.edit_request > row.source.edited_at)
          const log = row.source?.edit_log
          return (
            <div className="mt-4">
              <button type="button" onClick={() => onEditSent(row)} disabled={saving || editing} className="btn-primary w-full py-3">
                {editing ? 'Bot sedang memperbarui pesan…' : `✏️ Perbarui pesan di ${CHANNEL}`}
              </button>
              <p className="text-[12px] text-muted mt-1.5">
                Pesan yang sudah terkirim di-edit sesuai preview di atas (tag Discord, Majesty Member, format terbaru). Tidak dikirim ulang dan tidak ada ping.
                {!editing && log && ` Terakhir: ${log.filter((x) => x.ok).length} pesan diperbarui${log.some((x) => !x.ok) ? `, ${log.filter((x) => !x.ok).length} gagal` : ''}.`}
              </p>
            </div>
          )
        })()}
        <button type="button" onClick={() => onSend(row)} disabled={working || saving || !entries.length}
          className={`${['sent', 'partial'].includes(row.status) ? 'btn-ghost' : 'btn-primary'} w-full py-3 mt-4`}>
          {row.status === 'sending' || row.status === 'pending' ? 'Mengirim…'
            : row.status === 'resolve' || row.status === 'resolving' ? 'Menunggu bot mencari akun…'
              : row.status === 'sent' || row.status === 'partial' ? `🔁 Kirim lagi ke ${CHANNEL}` : `🏆 Kirim ke ${CHANNEL}`}
        </button>
      </div>
    </section>
  )
}

function EntryRow({ e, url, disabled, result, onChange, onSearch }) {
  const [query, setQuery] = useState('')
  const [manual, setManual] = useState('')
  const candidates = e.candidates || []
  const inList = candidates.some((c) => c.id === e.discord_id)
  const choice = e.discord_id ? (inList ? e.discord_id : 'manual') : 'none'
  const [showManual, setShowManual] = useState(false)

  function pick(v) {
    if (v === 'manual') { setShowManual(true); return }
    setShowManual(false)
    onChange({ discord_id: v === 'none' ? null : v })
  }

  function saveManual() {
    const id = manual.trim().replace(/[<@!>]/g, '')
    if (!/^\d{15,21}$/.test(id)) return window.alert('ID Discord berupa 17–20 digit angka. Di Discord: klik kanan akun → Copy User ID.')
    onChange({ discord_id: id }, !(e.candidates || []).some((c) => c.id === id)) // ID baru: bot ambil nama akunnya
    setShowManual(false)
    setManual('')
  }

  return (
    <li className="px-4 sm:px-5 py-5 border-b border-line grid md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] gap-4">
      <div>
        {url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Kartu profil TOP ${e.rank}`} className="w-full rounded-lg border border-line-strong" loading="lazy" /></a>
          : <div className="aspect-[16/7] rounded-lg bg-raised grid place-items-center text-[12px] text-muted text-center px-3">{e.card_error ? `Gambar gagal dibuat: ${e.card_error}` : 'Gambar profil sedang dibuat…'}</div>}
      </div>
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-display font-extrabold text-xl text-gold">TOP {e.rank}</span>
          <a href={`https://www.roblox.com/users/${e.roblox_id}/profile`} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
            {e.name ? <>{e.display_name || e.name} <span className="text-muted font-normal">@{e.name}</span></> : `ID ${e.roblox_id}`} ↗
          </a>
          <span className="ml-auto font-bold tabular-nums">R$ {fmtRobux(e.total)}</span>
        </div>

        <div>
          <label className="label" htmlFor={`d-${e.rank}`}>Akun Discord</label>
          <select id={`d-${e.rank}`} value={showManual ? 'manual' : choice} onChange={(ev) => pick(ev.target.value)} disabled={disabled} className="field py-2 text-sm">
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>@{memberLabel(c)}{c.nick ? ` · nick ${c.nick}` : ''}{c.note ? ` · ${c.note}` : c.score >= 100 ? ' · nama sama' : ''}</option>
            ))}
            {e.discord_id && !inList && <option value="manual">ID {e.discord_id}</option>}
            {(!e.discord_id || inList) && <option value="manual">Isi ID Discord manual…</option>}
            <option value="none">Tanpa tag (tulis @{e.name || 'username Roblox'})</option>
          </select>
          {showManual && (
            <div className="mt-2 flex gap-2">
              <input value={manual} onChange={(ev) => setManual(ev.target.value)} placeholder="ID Discord, contoh 1512097453707362516" inputMode="numeric"
                className="field py-2 text-sm font-mono" onKeyDown={(ev) => ev.key === 'Enter' && saveManual()} />
              <button type="button" onClick={saveManual} className="btn-ghost py-2 px-4 text-sm">Simpan</button>
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <input value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder="Cari nama di server Discord…" disabled={disabled}
              className="field py-2 text-sm" onKeyDown={(ev) => { if (ev.key === 'Enter' && query.trim()) { onSearch(query); setQuery('') } }} />
            <button type="button" disabled={disabled || !query.trim()} onClick={() => { onSearch(query); setQuery('') }} className="btn-ghost py-2 px-4 text-sm shrink-0">Cari</button>
          </div>
          {!candidates.length && e.name && <p className="text-[12px] text-muted mt-1">Tidak ketemu otomatis. Cari nama Discordnya, isi ID manual, atau kirim tanpa tag.</p>}
        </div>

        {result && (result.ok
          ? <a href={result.url} target="_blank" rel="noreferrer" className="inline-block rounded-md bg-ok/10 px-2 py-0.5 text-[12px] font-semibold text-ok hover:bg-ok/20">✓ Terkirim ↗</a>
          : <span className="inline-block rounded-md bg-danger/10 px-2 py-0.5 text-[12px] font-semibold text-danger">✕ {result.error}</span>)}
      </div>
    </li>
  )
}

function MajestyManager({ members, error, onChanged, onError, onNotice }) {
  const [q, setQ] = useState('')
  const [discord, setDiscord] = useState('')
  const [since, setSince] = useState('')
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState({}) // roblox_id → discord id yang sedang diketik

  async function add() {
    const dId = discord.trim().replace(/[<@!>]/g, '')
    if (dId && !/^\d{15,21}$/.test(dId)) return onError('ID Discord berupa 17–20 digit angka.')
    setBusy(true)
    try {
      const u = await findRobloxUser(q)
      if (!u) throw new Error(`Akun Roblox "${q.trim()}" tidak ditemukan.`)
      await addMajesty({ roblox_id: String(u.id), name: u.name, display_name: u.displayName, discord_id: dId || null, since: since.trim().toUpperCase() })
      setQ(''); setDiscord('')
      onNotice(`@${u.name} ditambahkan ke Majesty Member.`)
      onChanged()
    } catch (e) {
      onError(e.message)
    }
    setBusy(false)
  }

  async function saveDiscord(m) {
    const v = (edit[m.roblox_id] ?? '').trim().replace(/[<@!>]/g, '')
    if (v && !/^\d{15,21}$/.test(v)) return onError('ID Discord berupa 17–20 digit angka.')
    try {
      await updateMajesty(m.roblox_id, { discord_id: v || null })
      setEdit((x) => { const n = { ...x }; delete n[m.roblox_id]; return n })
      onChanged()
    } catch (e) { onError(e.message) }
  }

  async function remove(m) {
    if (!window.confirm(`Keluarkan @${m.name || m.roblox_id} dari Majesty Member? Dia bisa masuk TOP baru lagi.`)) return
    try { await removeMajesty(m.roblox_id); onChanged() } catch (e) { onError(e.message) }
  }

  return (
    <div aria-label="Majesty Member" className="border-t border-line first:border-t-0">
      <div className="px-4 sm:px-5 py-4 border-b border-line">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display font-bold text-lg tracking-tight">👑 Majesty Member</h3>
          <span className="text-[13px] text-muted tabular-nums">{members.length} akun</span>
        </div>
        <p className="text-[12px] text-muted mt-1 max-w-[75ch]">
          Akun yang pernah masuk TOP 5. Tidak diumumkan lagi sebagai TOP baru, hanya tampil di daftar paling bawah dengan spending periode terbaru.
          TOP 5 baru otomatis masuk ke sini setelah leaderboard terkirim. Tag Discord diambil dari sini.
        </p>
      </div>
      {error ? <p className="m-4 sm:m-5 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm text-danger">{error}</p> : (
        <>
          <ul>
            {members.map((m) => (
              <li key={m.roblox_id} className="px-4 sm:px-5 py-3 border-b border-line flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <a href={`https://www.roblox.com/users/${m.roblox_id}/profile`} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
                  {m.display_name || m.name} <span className="text-muted font-normal">@{m.name || m.roblox_id}</span> ↗
                </a>
                {m.since && <span className="rounded-md bg-gold/15 px-2 py-0.5 text-[12px] font-bold text-gold-soft">{m.since}{m.rank ? ` · TOP ${m.rank}` : ''}</span>}
                <span className="ml-auto flex items-center gap-2">
                  <input value={edit[m.roblox_id] ?? m.discord_id ?? ''} onChange={(e) => setEdit((x) => ({ ...x, [m.roblox_id]: e.target.value }))}
                    placeholder="ID Discord (opsional)" inputMode="numeric" className="field py-1.5 text-[13px] font-mono w-52"
                    onKeyDown={(e) => e.key === 'Enter' && saveDiscord(m)} />
                  {edit[m.roblox_id] !== undefined && edit[m.roblox_id] !== (m.discord_id ?? '') && (
                    <button type="button" onClick={() => saveDiscord(m)} className="btn-ghost py-1.5 px-3 text-[13px]">Simpan</button>
                  )}
                  <button type="button" onClick={() => remove(m)} className="px-3 py-1.5 rounded-md text-muted hover:bg-danger/10 hover:text-danger text-[13px]">Keluarkan</button>
                </span>
              </li>
            ))}
            {members.length === 0 && <li className="py-8 text-center text-muted text-sm">Belum ada Majesty Member.</li>}
          </ul>
          <div className="px-4 sm:px-5 py-4 flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[12rem]">
              <label className="label" htmlFor="mj-q">Tambah manual</label>
              <input id="mj-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Username / ID Roblox" className="field py-2 text-sm" />
            </div>
            <input value={discord} onChange={(e) => setDiscord(e.target.value)} placeholder="ID Discord (opsional)" inputMode="numeric" className="field py-2 text-sm font-mono w-52" />
            <input value={since} onChange={(e) => setSince(e.target.value)} placeholder="Sejak, mis. NOV 2026" className="field py-2 text-sm w-40" />
            <button type="button" onClick={add} disabled={busy || !q.trim()} className="btn-ghost py-2 px-4 text-sm">{busy ? 'Mencari…' : 'Tambah'}</button>
          </div>
        </>
      )}
    </div>
  )
}
