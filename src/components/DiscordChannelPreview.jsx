// Preview channel Discord (tema gelap) semirip mungkin dengan tampilan aslinya:
// pesan beruntun dari bot yang sama digabung (hanya pesan pertama yang ada nama & foto),
// markdown Discord (# judul, ```blok kode```, **tebal**, *miring*, `kode`), mention <@id>, emoji Twemoji, dan lampiran gambar.

const FONT = '"gg sans", "Noto Sans", "Helvetica Neue", Helvetica, Arial, sans-serif'
const MONO = 'Consolas, "Andale Mono WT", "Andale Mono", "Lucida Console", "Lucida Sans Typewriter", "DejaVu Sans Mono", Monaco, "Courier New", Courier, monospace'

// ---------- Emoji (Discord memakai Twemoji) ----------
const EMOJI_RE = /\p{Extended_Pictographic}(?:️|⃣)?(?:‍\p{Extended_Pictographic}(?:️)?)*/gu
function emojiUrl(e) {
  const cps = [...e].map((c) => c.codePointAt(0).toString(16))
  const code = (e.includes('‍') ? cps : cps.filter((c) => c !== 'fe0f')).join('-')
  return `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${code}.svg`
}
function withEmoji(text, key) {
  const out = []
  let last = 0, i = 0
  for (const m of text.matchAll(EMOJI_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(<img key={`${key}-e${i++}`} src={emojiUrl(m[0])} alt={m[0]} draggable={false} className="inline-block align-bottom object-contain" style={{ width: '1.375em', height: '1.375em', margin: '0 .05em 0 .1em' }} />)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

// ---------- Markdown inline ----------
const INLINE_RE = /(\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*([^*\n]+?)\*|_([^_\n]+?)_|`([^`\n]+?)`|<@!?(\d{15,21})>|<#(\d{15,21})>|@(everyone|here)\b)/
function inline(text, ctx, key = 'i') {
  const out = []
  let rest = text, n = 0
  while (rest) {
    const m = rest.match(INLINE_RE)
    if (!m) { out.push(...withEmoji(rest, `${key}-${n}`)); break }
    if (m.index) out.push(...withEmoji(rest.slice(0, m.index), `${key}-${n}t`))
    const k = `${key}-${n++}`
    if (m[2] != null) out.push(<strong key={k} className="font-bold">{inline(m[2], ctx, k)}</strong>)
    else if (m[3] != null) out.push(<u key={k}>{inline(m[3], ctx, k)}</u>)
    else if (m[4] != null) out.push(<s key={k}>{inline(m[4], ctx, k)}</s>)
    else if (m[5] != null || m[6] != null) out.push(<em key={k}>{inline(m[5] ?? m[6], ctx, k)}</em>)
    else if (m[7] != null) out.push(<code key={k} className="rounded-[4px] bg-[#2b2d31] px-[.2em] py-[.1em] text-[85%]" style={{ fontFamily: MONO }}>{m[7]}</code>)
    else if (m[8] != null) {
      const name = ctx.mention?.(m[8])
      out.push(
        <span key={k} className="rounded-[3px] px-[2px] font-medium cursor-pointer bg-[rgba(88,101,242,.3)] text-[#c9cdfb] hover:bg-[#5865f2] hover:text-white">
          @{name || 'unknown-user'}
        </span>,
      )
    } else if (m[9] != null) {
      out.push(
        <span key={k} className="rounded-[3px] px-[2px] font-medium cursor-pointer bg-[rgba(88,101,242,.3)] text-[#c9cdfb] hover:bg-[#5865f2] hover:text-white">
          <svg width="16" height="16" viewBox="0 0 24 24" className="inline-block align-[-0.2em] mr-0.5" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84ZM14.15 14l.67-4H9.85l-.67 4h4.97Z" clipRule="evenodd" /></svg>
          {inline(ctx.channel?.(m[9]) || 'unknown', {}, `${k}-c`)}
        </span>,
      )
    } else if (m[10] != null) {
      out.push(<span key={k} className="rounded-[3px] px-[2px] font-medium cursor-pointer bg-[rgba(88,101,242,.3)] text-[#c9cdfb] hover:bg-[#5865f2] hover:text-white">@{m[10]}</span>)
    }
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

// ---------- Markdown blok ----------
function blocks(content, ctx) {
  const parts = []
  // Pisahkan blok kode ```...```; baris baru tepat sebelum/sesudah blok kode tidak tampil di Discord
  const re = /```(?:([a-z0-9_+-]+)\n)?([\s\S]*?)```/gi
  let last = 0, m, n = 0
  while ((m = re.exec(content))) {
    parts.push({ text: content.slice(last, m.index).replace(/\n$/, '') })
    parts.push({ code: m[2].replace(/^\n/, '').replace(/\n$/, '') })
    last = m.index + m[0].length
    if (content[last] === '\n') last++
  }
  parts.push({ text: content.slice(last) })

  const out = []
  for (const p of parts) {
    const k = `b${n++}`
    if (p.code != null) {
      out.push(
        <pre key={k} className="mt-1.5 max-w-[90%] rounded-[4px] border border-[#1e1f22] bg-[#2b2d31] p-[.5em] text-[0.875rem] leading-[1.125rem] text-[#dbdee1] whitespace-pre-wrap break-words" style={{ fontFamily: MONO }}>
          {p.code}
        </pre>,
      )
      continue
    }
    if (!p.text) continue
    const lines = p.text.split('\n')
    let para = []
    const flush = () => {
      if (!para.length) return
      const lk = `${k}-p${out.length}`
      out.push(<div key={lk} className="whitespace-pre-wrap break-words">{para.map((l, i) => <span key={i}>{i > 0 && '\n'}{inline(l, ctx, `${lk}-${i}`)}</span>)}</div>)
      para = []
    }
    lines.forEach((line, i) => {
      const h = line.match(/^(#{1,3}) (.+)$/)
      const sub = line.match(/^-# (.+)$/)
      if (h) {
        flush()
        const size = h[1].length === 1 ? 'text-[1.5rem]' : h[1].length === 2 ? 'text-[1.25rem]' : 'text-[1rem]'
        out.push(<div key={`${k}-h${i}`} role="heading" aria-level={h[1].length} className={`${size} font-bold leading-[1.375] text-[#f2f3f5] mt-2 mb-1 first:mt-1 break-words`}>{inline(h[2], ctx, `${k}-h${i}`)}</div>)
      } else if (sub) {
        flush()
        out.push(<div key={`${k}-s${i}`} className="text-[0.8125rem] text-[#949ba4]">{inline(sub[1], ctx, `${k}-s${i}`)}</div>)
      } else para.push(line)
    })
    flush()
  }
  return out
}

// ---------- Komponen ----------
function BotAvatar({ bot, size = 40 }) {
  return bot?.avatar
    ? <img src={bot.avatar} alt="" className="rounded-full object-cover" style={{ width: size, height: size }} />
    : <span className="grid place-items-center rounded-full bg-[#f0b232] text-[#1e1f22] font-extrabold" style={{ width: size, height: size }}>2K</span>
}

const timeText = (d) => d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

function Attachment({ image }) {
  const w = Math.min(550, image.width || 550)
  const h = image.width && image.height ? Math.round((w / image.width) * image.height) : null
  return (
    <div className="mt-1 max-w-full" style={{ width: w }}>
      {image.url
        ? <a href={image.url} target="_blank" rel="noreferrer"><img src={image.url} alt="" className="block w-full rounded-lg cursor-zoom-in" style={h ? { aspectRatio: `${image.width}/${image.height}` } : undefined} /></a>
        : <div className="grid place-items-center rounded-lg bg-[#2b2d31] text-[13px] text-[#949ba4]" style={{ height: h || 240 }}>{image.placeholder || 'Gambar'}</div>}
    </div>
  )
}

/**
 * messages: [{ content, image?: { url, width, height, placeholder? } }]
 * bot: { name, color, avatar } · mention(id) → nama yang tampil · channelName
 */
export default function DiscordChannelPreview({ messages, bot, mention, channel, channelName = 'channel' }) {
  const now = new Date()
  const ctx = { mention, channel }
  return (
    <div className="rounded-xl overflow-hidden border border-black/40 bg-[#313338] text-[#dbdee1] shadow-xl shadow-black/30" style={{ fontFamily: FONT }}>
      {/* Header channel */}
      <div className="h-12 px-4 flex items-center gap-2 border-b border-[#1f2023] shadow-[0_1px_0_rgba(4,4,5,.2)]">
        <svg width="24" height="24" viewBox="0 0 24 24" className="text-[#80848e] shrink-0" aria-hidden="true">
          <path fill="currentColor" fillRule="evenodd" d="M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84ZM14.15 14l.67-4H9.85l-.67 4h4.97Z" clipRule="evenodd" />
        </svg>
        <span className="font-semibold text-[#f2f3f5] truncate">{channelName}</span>
      </div>

      <div className="py-4 text-[1rem] leading-[1.375rem]">
        {messages.map((msg, i) => (
          <div key={i} className={`group relative pl-[72px] pr-12 ${msg.highlight ? 'bg-[rgba(240,177,50,.1)] hover:bg-[rgba(240,177,50,.08)] before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[#f0b132]' : 'hover:bg-[#2e3035]'} ${i === 0 ? 'mt-0 pt-0.5 pb-0.5' : 'py-0.5'}`}>
            {i === 0 ? (
              <>
                <span className="absolute left-4 top-0.5"><BotAvatar bot={bot} /></span>
                <h3 className="leading-[1.375rem] flex items-center flex-wrap gap-x-1">
                  <span className="font-medium hover:underline cursor-pointer" style={{ color: bot?.color || '#f2f3f5' }}>{bot?.name || '2Kuli'}</span>
                  <span className="inline-flex items-center gap-0.5 rounded-[4px] bg-[#5865f2] px-[.275rem] h-[.9375rem] text-[.625rem] font-semibold leading-none text-white uppercase">
                    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.7 7.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4l3.3 3.29 7.3-7.3a1 1 0 0 1 1.4 0Z" /></svg>
                    APP
                  </span>
                  <span className="ml-1 text-[.75rem] text-[#949ba4] font-normal">Hari ini pukul {timeText(now)}</span>
                </h3>
              </>
            ) : (
              <span className="absolute left-0 w-[72px] text-center top-1 text-[.6875rem] text-[#949ba4] opacity-0 group-hover:opacity-100">{timeText(now)}</span>
            )}
            <div className="break-words">{blocks(msg.content, ctx)}</div>
            {msg.image && <Attachment image={msg.image} />}
          </div>
        ))}
      </div>
    </div>
  )
}
