import { useEffect, useState } from 'react'
import { digits, num, rupiah, today } from '../lib/format'
import { CODE_RE, DAY_MS } from '../lib/promos'

const EXAMPLE_ROBUX = 1000
const EXAMPLE_PRICE = 142500 // R$ 1.000 Via Payouts

const dateOf = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
const fmtLong = (d) => d.toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

/** Form buat / edit kode diskon & voucher */
export default function PromoForm({ initial, onCancel, onSubmit }) {
  const editing = !!initial
  const [form, setForm] = useState(() => ({
    code: initial?.code ?? '',
    kind: initial?.kind ?? 'percent',
    value: initial ? String(initial.value) : '',
    maxUses: initial?.max_uses != null ? String(initial.max_uses) : '',
    minRobux: initial?.min_robux != null ? String(initial.min_robux) : '',
    days: initial?.expires_at
      ? String(Math.max(1, Math.round((new Date(initial.expires_at) - new Date(initial.starts_at)) / DAY_MS)))
      : '',
    start: initial ? dateOf(initial.starts_at) : today(),
    active: initial?.active ?? true,
    notes: initial?.notes ?? '',
  }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, saving])

  // Mulai berlaku: tanggal tidak diubah = tetap; hari ini = sekarang juga; tanggal lain = jam 00.00 WIB
  const keepStart = editing && dateOf(initial.starts_at) === form.start
  const startsAt = keepStart ? new Date(initial.starts_at)
    : form.start === today() ? new Date() : new Date(`${form.start}T00:00:00+07:00`)
  const days = Number(form.days)
  const expiresAt = days > 0 ? new Date(startsAt.getTime() + days * DAY_MS) : null
  const value = Number(form.value)
  const example = !value ? null
    : form.kind === 'percent' ? Math.round((EXAMPLE_PRICE * (100 - Math.min(100, value))) / 100) : Math.max(0, EXAMPLE_PRICE - value)

  async function submit(e) {
    e.preventDefault()
    setError('')
    const code = form.code.trim().toUpperCase()
    if (!CODE_RE.test(code)) return setError('Kode 3–20 karakter: huruf, angka, tanda - atau _. Tanpa spasi.')
    if (!value || value <= 0) return setError('Isi besar potongan.')
    if (form.kind === 'percent' && value > 100) return setError('Diskon persen maksimal 100%.')
    if (!form.start) return setError('Isi tanggal mulai berlaku.')
    setSaving(true)
    try {
      await onSubmit({
        code,
        kind: form.kind,
        value,
        max_uses: form.maxUses ? Number(form.maxUses) : null,
        min_robux: form.minRobux ? Number(form.minRobux) : null,
        starts_at: startsAt.toISOString(),
        expires_at: expiresAt ? expiresAt.toISOString() : null,
        active: form.active,
        notes: form.notes.trim() || null,
      })
    } catch (err) {
      setError('Gagal menyimpan: ' + (err.message || err))
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-6"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onCancel() }}>
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="cf-title"
        className="bg-surface w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-line shadow-2xl shadow-black/70">
        <div className="flex items-center justify-between px-5 sm:px-6 h-16 border-b border-line sticky top-0 bg-surface z-10">
          <h2 id="cf-title" className="font-display font-bold text-xl tracking-tight">{editing ? 'Edit kode' : 'Buat kode baru'}</h2>
          <button type="button" onClick={onCancel} disabled={saving} className="btn-ghost py-1 px-2.5" aria-label="Tutup">Esc</button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div>
            <label className="label" htmlFor="c-code">Kode</label>
            <input id="c-code" type="text" autoFocus={!editing} maxLength={20} placeholder="HEMAT10" spellCheck={false} autoComplete="off"
              className="field font-mono text-lg tracking-[0.12em] uppercase"
              value={form.code} onChange={(e) => set('code')(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} />
            <p className="text-[12px] text-muted mt-1">Buyer mengetik kode ini di Discord (huruf besar/kecil tidak masalah).</p>
          </div>

          <div>
            <span className="label">Jenis</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jenis potongan">
              {[['percent', '🏷️ Diskon persen', 'mis. 10%'], ['amount', '🎟️ Voucher Rupiah', 'mis. Rp5.000']].map(([v, t, sub]) => (
                <button key={v} type="button" role="radio" aria-checked={form.kind === v} onClick={() => setForm((f) => ({ ...f, kind: v, value: '' }))}
                  className={`rounded-lg border px-3 py-2 text-left ${form.kind === v ? 'border-gold bg-gold/10' : 'border-line-strong hover:border-gold/50'}`}>
                  <span className="block text-sm font-semibold">{t}</span>
                  <span className="block text-[12px] text-muted">{sub}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label" htmlFor="c-value">{form.kind === 'percent' ? 'Besar diskon' : 'Potongan harga'}</label>
            <div className="relative">
              {form.kind === 'amount' && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-gold pointer-events-none">Rp</span>}
              <input id="c-value" type="text" inputMode="numeric" placeholder={form.kind === 'percent' ? '10' : '5.000'}
                className={`field tabular-nums ${form.kind === 'amount' ? 'pl-10' : 'pr-10'}`}
                value={form.value ? num(form.value) : ''} onChange={(e) => set('value')(digits(e.target.value).slice(0, form.kind === 'percent' ? 3 : 9))} />
              {form.kind === 'percent' && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-gold pointer-events-none">%</span>}
            </div>
            {example != null && (
              <p className="text-[12px] text-muted mt-1">
                Contoh: R$ {num(EXAMPLE_ROBUX)} Via Payouts <span className="line-through">{rupiah(EXAMPLE_PRICE)}</span> → <b className="text-yellow">{rupiah(example)}</b>
              </p>
            )}
          </div>

          <div>
            <label className="label" htmlFor="c-min">Minimal pembelian <span className="font-normal text-muted/70">(opsional)</span></label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-gold pointer-events-none">R$</span>
              <input id="c-min" type="text" inputMode="numeric" placeholder="Tanpa minimal" className="field tabular-nums pl-10"
                value={form.minRobux ? num(form.minRobux) : ''} onChange={(e) => set('minRobux')(digits(e.target.value).slice(0, 7).replace(/^0+/, ''))} />
            </div>
            <p className="text-[12px] text-muted mt-1">
              {form.minRobux
                ? <>Kode hanya berlaku untuk pembelian <b className="text-fg">R$ {num(form.minRobux)}</b> ke atas. Di bawah itu, harga normal.</>
                : 'Kosong = kode berlaku untuk semua jumlah Robux.'}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="c-max">Kuota user <span className="font-normal text-muted/70">(kosong = tanpa batas)</span></label>
              <input id="c-max" type="text" inputMode="numeric" placeholder="∞" className="field tabular-nums"
                value={form.maxUses ? num(form.maxUses) : ''} onChange={(e) => set('maxUses')(digits(e.target.value).slice(0, 6).replace(/^0+/, ''))} />
              <p className="text-[12px] text-muted mt-1">Tiap akun Discord & akun Roblox bisa pakai 1x. Top 3 Spender: 2x per akun Discord, bebas untuk username Roblox mana pun.</p>
            </div>
            <div>
              <label className="label" htmlFor="c-days">Masa berlaku <span className="font-normal text-muted/70">(hari)</span></label>
              <div className="relative">
                <input id="c-days" type="text" inputMode="numeric" placeholder="∞" className="field tabular-nums pr-14"
                  value={form.days} onChange={(e) => set('days')(digits(e.target.value).slice(0, 4).replace(/^0+/, ''))} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted pointer-events-none">hari</span>
              </div>
              <p className="text-[12px] text-muted mt-1">Kosong = berlaku selamanya.</p>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="c-start">Mulai berlaku</label>
            <input id="c-start" type="date" className="field" value={form.start} onChange={(e) => set('start')(e.target.value)} />
            <p className="text-[12px] text-muted mt-1.5">
              {expiresAt ? <>Berlaku sampai <b className="text-fg">{fmtLong(expiresAt)} WIB</b></> : 'Tidak ada tanggal kedaluwarsa.'}
            </p>
          </div>

          <div>
            <label className="label" htmlFor="c-notes">Catatan <span className="font-normal text-muted/70">(opsional, hanya terlihat owner)</span></label>
            <input id="c-notes" type="text" maxLength={200} placeholder="Promo event, giveaway, dll." className="field"
              value={form.notes} onChange={(e) => set('notes')(e.target.value)} />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-line-strong px-3.5 py-3 cursor-pointer">
            <span>
              <span className="block text-sm font-semibold">Aktif</span>
              <span className="block text-[12px] text-muted">Matikan untuk menghentikan kode sementara tanpa menghapusnya.</span>
            </span>
            <input type="checkbox" className="h-5 w-5 accent-[#ffd23f]" checked={form.active} onChange={(e) => set('active')(e.target.checked)} />
          </label>

          {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger">{error}</p>}
        </div>

        <div className="flex gap-3 px-5 sm:px-6 py-4 border-t border-line bg-surface sticky bottom-0">
          <button type="button" onClick={onCancel} disabled={saving} className="btn-ghost flex-1 py-3">Batal</button>
          <button type="submit" disabled={saving} className="btn-primary flex-[2] py-3">{saving ? 'Menyimpan…' : editing ? 'Simpan perubahan' : 'Buat kode'}</button>
        </div>
      </form>
    </div>
  )
}
