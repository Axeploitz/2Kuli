import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useNoIndex } from '../lib/useNoIndex'
import { supabase } from '../lib/supabase'
import { checkOwner, ownerDirectory } from '../lib/transactions'
import { listPromoCodes, promoStatus, promoValueText } from '../lib/promos'
import {
  MAX_IMAGES, MAX_LEN, announceImageUrls, createAnnouncement, deleteAnnouncement, listAnnouncements,
  removeAnnounceImages, updateAnnouncement, uploadAnnounceImage,
} from '../lib/announce'
import DashboardHeader from '../components/DashboardHeader'

const fmtDateTime = (iso) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const EMPTY = { id: null, message: '', en: '', enFor: null, translator: null, images: [] } // images: [{ path, url }]
const TRANSLATE_TIMEOUT = 45_000

const STATUS = {
  translate: { label: 'Menerjemahkan…', tone: 'bg-gold/15 text-gold-soft' },
  draft: { label: 'Draft', tone: 'bg-line text-muted' },
  pending: { label: 'Mengantre…', tone: 'bg-gold/15 text-gold-soft' },
  sending: { label: 'Mengirim…', tone: 'bg-gold/15 text-gold-soft' },
  sent: { label: 'Terkirim', tone: 'bg-ok/15 text-ok' },
  partial: { label: 'Sebagian gagal', tone: 'bg-danger/15 text-danger' },
  failed: { label: 'Gagal', tone: 'bg-danger/15 text-danger' },
}
const TRANSLATOR = { claude: 'Claude AI', google: 'Google Translate' }

export default function AnnounceAdmin() {
  useNoIndex()
  const { session, signOut } = useAuth()
  const [owner, setOwner] = useState(null)
  const [directory, setDirectory] = useState([])
  const [history, setHistory] = useState([])
  const [urls, setUrls] = useState({})
  const [codes, setCodes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [uploading, setUploading] = useState(0)
  const [translating, setTranslating] = useState(false)
  const [sending, setSending] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const textRef = useRef(null)
  const fileRef = useRef(null)
  const formRef = useRef(form)
  formRef.current = form

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [h, dir, c] = await Promise.all([listAnnouncements(), ownerDirectory().catch(() => []), listPromoCodes().catch(() => [])])
      setHistory(h)
      setDirectory(dir)
      setCodes(c)
      setUrls(await announceImageUrls(h.flatMap((a) => a.images || [])))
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

  // Realtime: hasil terjemahan & status kirim dari bot langsung muncul
  useEffect(() => {
    if (!owner) return
    let t
    const ch = supabase.channel('announce-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, (payload) => {
        const row = payload.new
        const f = formRef.current
        if (row?.id && row.id === f.id && row.status === 'draft' && payload.old?.status !== 'draft') {
          if (row.message_en) setForm((x) => (x.id === row.id ? { ...x, en: row.message_en, enFor: row.message, translator: row.translator } : x))
          setTranslating(false)
          if (row.error) setError('Terjemahan gagal: ' + row.error)
        }
        clearTimeout(t)
        t = setTimeout(() => load(true), 400)
      })
      .subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [owner, load])

  // Bot tidak menjawab (offline / migrasi belum dijalankan)
  useEffect(() => {
    if (!translating) return
    const t = setTimeout(() => {
      setTranslating(false)
      setError('Bot belum mengirim terjemahan. Pastikan bot Discord online, lalu coba lagi. Kamu juga bisa menulis versi Inggris sendiri.')
    }, TRANSLATE_TIMEOUT)
    return () => clearTimeout(t)
  }, [translating])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(t)
  }, [notice])

  const nameOfId = (id) => directory.find((d) => d.id === id)?.name || '–'
  const myName = directory.find((d) => d.id === session?.user?.id)?.name || ''
  const activeCodes = useMemo(() => codes.filter((c) => promoStatus(c, 0).key === 'active' || promoStatus(c, 0).key === 'scheduled'), [codes])
  const stale = !!form.en && form.enFor != null && form.enFor.trim() !== form.message.trim()
  const busyAll = sending || uploading > 0

  // ---- Gambar ----
  async function addFiles(fileList) {
    const files = [...fileList].filter((f) => f.type.startsWith('image/'))
    const room = MAX_IMAGES - formRef.current.images.length
    if (!files.length) return
    if (room <= 0) return setError(`Maksimal ${MAX_IMAGES} gambar per pengumuman.`)
    setError('')
    const take = files.slice(0, room)
    setUploading((n) => n + take.length)
    await Promise.all(take.map(async (file) => {
      try {
        const path = await uploadAnnounceImage(file)
        setForm((f) => ({ ...f, images: [...f.images, { path, url: URL.createObjectURL(file) }] }))
      } catch (e) {
        setError('Upload gambar gagal: ' + e.message)
      } finally {
        setUploading((n) => n - 1)
      }
    }))
    if (files.length > room) setError(`Hanya ${room} gambar pertama yang dipakai (maks ${MAX_IMAGES}).`)
  }

  function removeImage(img) {
    setForm((f) => ({ ...f, images: f.images.filter((x) => x.path !== img.path) }))
    const used = history.some((a) => (a.images || []).includes(img.path) && a.id !== form.id)
    if (!used) removeAnnounceImages([img.path]).catch(() => {})
  }

  useEffect(() => {
    if (!owner) return
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
      if (files.length) { e.preventDefault(); addFiles(files) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  function insertAtCursor(text) {
    const el = textRef.current
    const m = form.message
    const start = el ? el.selectionStart : m.length
    const end = el ? el.selectionEnd : m.length
    const next = (m.slice(0, start) + text + m.slice(end)).slice(0, MAX_LEN)
    setForm((f) => ({ ...f, message: next }))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + text.length, start + text.length) })
  }

  // ---- Terjemahkan (bot mengisi versi Inggris) ----
  async function translate() {
    const message = form.message.trim()
    if (!message) return setError('Tulis pesannya dulu.')
    setError('')
    setTranslating(true)
    try {
      const values = { message, message_en: null, images: form.images.map((i) => i.path), status: 'translate', error: null }
      const row = form.id ? await updateAnnouncement(form.id, values) : await createAnnouncement(values)
      setForm((f) => ({ ...f, id: row.id }))
    } catch (e) {
      setTranslating(false)
      setError(e.message)
    }
  }

  // ---- Kirim ----
  async function send() {
    const message = form.message.trim()
    if (!message) return setError('Tulis pesannya dulu.')
    if (uploading) return setError('Tunggu upload gambar selesai.')
    const en = form.en.trim()
    const extra = !en ? '\n\nVersi Inggris belum ada: bot akan menerjemahkan otomatis sebelum mengirim.'
      : stale ? '\n\n⚠️ Pesan Indonesia sudah diubah setelah diterjemahkan. Versi Inggris yang lama tetap dipakai.' : ''
    if (!window.confirm(`Kirim pengumuman ini ke Discord dengan tag @everyone?\n\n🇮🇩 Indonesia → #indo-chat & #cek-topup\n🌐 Inggris → #international-chat${form.images.length ? `\n🖼️ ${form.images.length} gambar` : ''}${extra}`)) return
    setSending(true)
    setError('')
    try {
      const values = { message, message_en: en || null, images: form.images.map((i) => i.path), status: 'pending', error: null, mention_everyone: true }
      if (form.id) await updateAnnouncement(form.id, values)
      else await createAnnouncement(values)
      form.images.forEach((i) => URL.revokeObjectURL(i.url))
      setForm(EMPTY)
      setTranslating(false)
      setNotice('Pengumuman dikirim ke bot. Status terlihat di Riwayat.')
      load(true)
    } catch (e) {
      setError(e.message)
    }
    setSending(false)
  }

  function reset() {
    if ((form.message || form.images.length) && !window.confirm('Kosongkan form? Draft tetap tersimpan di Riwayat.')) return
    setForm(EMPTY)
    setTranslating(false)
  }

  function reuse(a, asDraft) {
    if ((form.message || form.images.length) && !window.confirm('Ganti isi form dengan pengumuman ini?')) return
    setForm({
      id: asDraft ? a.id : null,
      message: a.message,
      en: a.message_en || '',
      enFor: a.message_en ? a.message : null,
      translator: a.translator,
      images: (a.images || []).map((path) => ({ path, url: urls[path] })),
    })
    setTranslating(a.status === 'translate' && asDraft)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function remove(a) {
    if (!window.confirm('Hapus dari riwayat? Pesan yang sudah terkirim di Discord tidak ikut terhapus.')) return
    try {
      await deleteAnnouncement(a.id)
      const others = history.filter((x) => x.id !== a.id)
      const orphan = (a.images || []).filter((p) => !others.some((x) => (x.images || []).includes(p)) && !form.images.some((i) => i.path === p))
      removeAnnounceImages(orphan).catch(() => {})
      setHistory(others)
      if (form.id === a.id) setForm((f) => ({ ...f, id: null }))
    } catch (e) {
      setError(e.message)
    }
  }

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

  const count = form.message.length

  return (
    <div className="min-h-screen bg-gold-page">
      {header}

      <main className="max-w-6xl mx-auto px-5 sm:px-8 py-10">
        <div className="mb-8">
          <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-bg/60 mb-2">Pengumuman Discord</p>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-bg">Announce</h1>
          <p className="text-bg/70 mt-1.5 text-sm max-w-[66ch]">
            Tulis dalam Bahasa Indonesia. Bot mengirim ke #indo-chat dan #cek-topup, lalu versi Inggris (diterjemahkan otomatis &amp; dirapikan) ke #international-chat. Semua dengan tag @everyone.
          </p>
        </div>

        {error && <p role="alert" className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}

        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] gap-4 sm:gap-6 items-start">
          {/* Form */}
          <section className="card p-4 sm:p-6 shadow-2xl shadow-black/40 space-y-5" aria-label="Tulis pengumuman">
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <label className="label" htmlFor="a-msg">🇮🇩 Pesan (Bahasa Indonesia)</label>
                <span className={`text-[12px] tabular-nums ${count > MAX_LEN - 100 ? 'text-gold-soft' : 'text-muted'}`}>{count}/{MAX_LEN}</span>
              </div>
              <textarea id="a-msg" ref={textRef} rows={7} maxLength={MAX_LEN}
                placeholder={'HALO GUYS HARI INI ADA DISKON 20% 🔥\nINI VOUCHER NYA : HEMAT20\nBerlaku sampai besok, buruan order!'}
                className="field leading-relaxed resize-y min-h-[10rem]"
                value={form.message} onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))} />
              <p className="text-[12px] text-muted mt-1">
                Tag @everyone ditambahkan otomatis di baris pertama. Format Discord bisa dipakai: **tebal**, *miring*, &gt; kutipan.
              </p>
              {activeCodes.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[12px] text-muted mr-1">Sisipkan kode:</span>
                  {activeCodes.slice(0, 8).map((c) => (
                    <button key={c.id} type="button" onClick={() => insertAtCursor(c.code)}
                      title={`${promoValueText(c)} · klik untuk menyisipkan`}
                      className="rounded-md border border-gold/40 bg-gold/10 px-2 py-0.5 font-mono text-[12px] font-bold tracking-wider text-yellow hover:bg-gold/20">
                      {c.code} <span className="font-sans font-semibold text-gold-soft">−{promoValueText(c)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Gambar */}
            <div>
              <span className="label">🖼️ Gambar <span className="font-normal text-muted/70">(opsional, maks {MAX_IMAGES})</span></span>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}
                className={`rounded-xl border border-dashed p-3 transition-colors ${dragOver ? 'border-gold bg-gold/10' : 'border-line-strong'}`}>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {form.images.map((img) => (
                    <div key={img.path} className="relative aspect-square rounded-lg overflow-hidden border border-line-strong bg-raised group">
                      {img.url ? <img src={img.url} alt="" className="w-full h-full object-cover" /> : <span className="grid place-items-center h-full text-[11px] text-muted">Gambar</span>}
                      <button type="button" onClick={() => removeImage(img)} aria-label="Hapus gambar"
                        className="absolute top-1 right-1 grid place-items-center w-7 h-7 rounded-full bg-black/70 text-fg text-sm hover:bg-danger">×</button>
                    </div>
                  ))}
                  {Array.from({ length: uploading }).map((_, i) => <div key={`u${i}`} className="aspect-square rounded-lg bg-raised animate-pulse" />)}
                  {form.images.length + uploading < MAX_IMAGES && (
                    <button type="button" onClick={() => fileRef.current?.click()}
                      className="aspect-square rounded-lg border border-line-strong hover:border-gold/60 hover:bg-gold/5 grid place-items-center text-center px-2 text-[12px] text-muted">
                      <span><span className="block text-2xl leading-none mb-1 text-gold">+</span>Tambah gambar<br /><span className="text-muted/70">atau tempel / seret</span></span>
                    </button>
                  )}
                </div>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple className="sr-only"
                  onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
              </div>
            </div>

            {/* Versi Inggris */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="label mb-0" htmlFor="a-en">🌐 Versi Inggris <span className="font-normal text-muted/70">(#international-chat)</span></label>
                <button type="button" onClick={translate} disabled={translating || !form.message.trim() || busyAll} className="btn-ghost py-1.5 px-3 text-sm">
                  {translating ? <><Spinner /> Menerjemahkan…</> : form.en ? '🔄 Terjemahkan ulang' : '✨ Terjemahkan otomatis'}
                </button>
              </div>
              <textarea id="a-en" rows={6} maxLength={MAX_LEN} disabled={translating}
                placeholder="Klik “Terjemahkan otomatis”, atau biarkan kosong: bot menerjemahkan saat mengirim."
                className="field mt-1.5 leading-relaxed resize-y min-h-[8rem] disabled:opacity-60"
                value={form.en} onChange={(e) => setForm((f) => ({ ...f, en: e.target.value }))} />
              <p className="text-[12px] text-muted mt-1">
                {stale
                  ? <span className="text-gold-soft">⚠️ Pesan Indonesia berubah setelah diterjemahkan. Klik “Terjemahkan ulang” supaya sama.</span>
                  : form.translator ? `Diterjemahkan oleh ${TRANSLATOR[form.translator] || form.translator}. Boleh diedit sebelum dikirim.`
                    : 'Grammar dirapikan otomatis. Kode voucher, harga, dan link tidak ikut diterjemahkan.'}
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-3 pt-1">
              <button type="button" onClick={reset} disabled={busyAll} className="btn-ghost py-3 sm:flex-1">Kosongkan</button>
              <button type="button" onClick={send} disabled={busyAll || translating || !form.message.trim()} className="btn-primary py-3 sm:flex-[2]">
                {sending ? 'Mengirim…' : '📣 Kirim ke 3 channel'}
              </button>
            </div>
          </section>

          {/* Preview */}
          <section className="space-y-4 lg:sticky lg:top-24" aria-label="Preview Discord">
            <DiscordPreview title="#indo-chat · #cek-topup" flag="🇮🇩" text={form.message} images={form.images} />
            <DiscordPreview title="#international-chat" flag="🌐" text={form.en} images={form.images}
              empty={translating ? 'Bot sedang menerjemahkan…' : 'Versi Inggris muncul di sini setelah diterjemahkan.'} />
          </section>
        </div>

        {/* Riwayat */}
        <section className="card mt-8 shadow-2xl shadow-black/40" aria-label="Riwayat pengumuman">
          <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-line">
            <h2 className="font-display font-bold text-lg tracking-tight">Riwayat</h2>
            <span className="text-[13px] text-muted tabular-nums">{history.filter((a) => a.status === 'sent').length} terkirim</span>
          </div>
          {loading ? <p className="py-12 text-center text-muted">Memuat…</p>
            : history.length === 0 ? <p className="py-12 text-center text-muted">Belum ada pengumuman.</p>
              : (
                <ul>
                  {history.map((a) => {
                    const st = STATUS[a.status] || STATUS.draft
                    const draft = a.status === 'draft' || a.status === 'translate'
                    return (
                      <li key={a.id} className={`px-4 sm:px-5 py-4 border-b border-line last:border-0 ${form.id === a.id ? 'bg-gold/5' : ''}`}>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                          <span className={`rounded-md px-2 py-0.5 text-[12px] font-bold ${st.tone}`}>{st.label}</span>
                          <span className="text-muted">{fmtDateTime(a.sent_at || a.created_at)} · {nameOfId(a.created_by)}</span>
                          {a.translator && <span className="text-muted/80">· {TRANSLATOR[a.translator] || a.translator}</span>}
                        </div>
                        <p className="mt-2 text-sm whitespace-pre-wrap break-words line-clamp-4">{a.message}</p>
                        {(a.images || []).length > 0 && (
                          <div className="mt-2 flex gap-1.5">
                            {a.images.map((p) => (urls[p]
                              ? <a key={p} href={urls[p]} target="_blank" rel="noreferrer"><img src={urls[p]} alt="" className="w-12 h-12 rounded-md object-cover border border-line-strong" loading="lazy" /></a>
                              : <span key={p} className="w-12 h-12 rounded-md bg-raised inline-block" />))}
                          </div>
                        )}
                        {(a.results || []).length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {a.results.map((r) => (r.ok
                              ? <a key={r.channel_id} href={r.url} target="_blank" rel="noreferrer"
                                className="rounded-md bg-ok/10 px-2 py-0.5 text-[12px] font-semibold text-ok hover:bg-ok/20">✓ #{r.channel_name || r.channel_id} {r.lang === 'en' ? '🌐' : '🇮🇩'} ↗</a>
                              : <span key={r.channel_id} title={r.error} className="rounded-md bg-danger/10 px-2 py-0.5 text-[12px] font-semibold text-danger">✕ #{r.channel_name || r.channel_id}: {r.error}</span>))}
                          </div>
                        )}
                        {a.error && <p className="mt-2 text-[12px] text-danger">{a.error}</p>}
                        <div className="mt-2.5 flex flex-wrap gap-2 text-sm">
                          {draft
                            ? <button onClick={() => reuse(a, true)} className="btn-ghost py-1 px-3">Lanjutkan draft</button>
                            : <button onClick={() => reuse(a, false)} className="btn-ghost py-1 px-3">Pakai lagi</button>}
                          {!['pending', 'sending'].includes(a.status) && (
                            <button onClick={() => remove(a)} className="px-3 py-1 rounded-md text-muted hover:bg-danger/10 hover:text-danger">Hapus</button>
                          )}
                        </div>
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

function Spinner() {
  return <span aria-hidden="true" className="inline-block w-3.5 h-3.5 rounded-full border-2 border-current border-r-transparent animate-spin" />
}

/** Tampilan mirip pesan Discord */
function DiscordPreview({ title, flag, text, images, empty = 'Pesan muncul di sini.' }) {
  const body = String(text || '').replace(/@(everyone|here)\b/gi, '').trim()
  return (
    <div className="rounded-xl border border-black/40 bg-[#313338] shadow-xl shadow-black/30 overflow-hidden">
      <div className="px-4 py-2 border-b border-black/30 text-[12px] font-semibold text-[#b5bac1] flex items-center gap-1.5">
        <span>{flag}</span><span className="truncate">{title}</span>
      </div>
      <div className="px-4 py-3 flex gap-3">
        <span className="shrink-0 grid place-items-center w-10 h-10 rounded-full bg-gold text-bg font-display font-extrabold">2K</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-tight">
            <span className="font-semibold text-[#f2f3f5]">2Kuli</span>
            <span className="ml-1.5 align-middle rounded bg-[#5865f2] px-1 py-px text-[10px] font-bold text-white">APP</span>
            <span className="ml-2 text-[12px] text-[#949ba4]">Hari ini</span>
          </p>
          {body ? (
            <div className="mt-1 text-[15px] leading-[1.375] text-[#dbdee1] whitespace-pre-wrap break-words">
              <span className="rounded px-0.5 bg-[#5865f2]/30 text-[#c9cdfb] font-medium">@everyone</span>{'\n'}
              <DiscordText text={body} />
            </div>
          ) : <p className="mt-1 text-[14px] italic text-[#949ba4]">{empty}</p>}
          {images.length > 0 && (
            <div className={`mt-2 grid gap-1 max-w-sm ${images.length > 1 ? 'grid-cols-2' : ''}`}>
              {images.map((img) => (img.url
                ? <img key={img.path} src={img.url} alt="" className={`rounded-lg object-cover w-full ${images.length > 1 ? 'aspect-square' : 'max-h-72'}`} />
                : <span key={img.path} className="rounded-lg bg-black/20 aspect-square" />))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Markdown Discord sederhana: **tebal**, *miring*, __garis bawah__, ~~coret~~, `kode` */
function DiscordText({ text }) {
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|`[^`]+`|\*[^*\n]+\*)/g)
  return parts.map((p, i) => {
    if (/^\*\*.+\*\*$/s.test(p)) return <strong key={i} className="font-bold">{p.slice(2, -2)}</strong>
    if (/^__.+__$/s.test(p)) return <u key={i}>{p.slice(2, -2)}</u>
    if (/^~~.+~~$/s.test(p)) return <s key={i}>{p.slice(2, -2)}</s>
    if (/^`.+`$/s.test(p)) return <code key={i} className="rounded bg-[#1e1f22] px-1 py-0.5 text-[13px] font-mono">{p.slice(1, -1)}</code>
    if (/^\*[^*].*\*$/s.test(p)) return <em key={i}>{p.slice(1, -1)}</em>
    return <span key={i}>{p}</span>
  })
}
