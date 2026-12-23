// Helper API Roblox (publik, tanpa login)
import dns from 'node:dns'
import { Agent, fetch } from 'undici'

export const GROUP_ID = Number(process.env.ROBLOX_GROUP_ID || 559137025)
export const GROUP_URL = process.env.ROBLOX_GROUP_URL || `https://www.roblox.com/share/g/${GROUP_ID}`

// Kadang satu server Roblox (IP tertentu) tidak bisa dijangkau dari VPS sementara server lain normal.
// IP yang gagal tersambung ditandai 10 menit; percobaan berikutnya memakai IP Roblox lain (dari DNS publik).
const CONNECT_ERRORS = new Set(['ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'ECONNRESET'])
const badIps = new Map() // ip -> sampai kapan dihindari
const isBad = (ip) => (badIps.get(ip) || 0) > Date.now()
// Server edge Roblox melayani semua domain *.roblox.com, jadi IP yang pernah didapat untuk domain mana pun bisa dipakai.
// Tiap DNS publik sering memberi IP edge yang berbeda, jadi ditanya satu per satu lalu digabung.
const knownIps = new Set()
const resolvers = ['1.1.1.1', '8.8.8.8', '9.9.9.9', '208.67.222.222'].map((server) => {
  const r = new dns.promises.Resolver({ timeout: 2500, tries: 1 })
  r.setServers([server])
  return r
})
async function alternativeIps(hostname) {
  const lists = await Promise.all(resolvers.map((r) => r.resolve4(hostname).catch(() => [])))
  for (const ip of lists.flat()) knownIps.add(ip)
  return [...knownIps].filter((ip) => !isBad(ip))
}

function robloxLookup(hostname, opts, cb) {
  dns.lookup(hostname, { family: 4 }, async (err, address) => {
    if (!err) knownIps.add(address)
    let ip = err ? null : address
    if (!ip || isBad(ip)) {
      const alt = await alternativeIps(hostname)
      ip = alt[Math.floor(Math.random() * alt.length)] || ip
      if (ip && ip !== address) console.warn(`🔀 ${hostname}: pakai IP Roblox lain ${ip}${address ? ` (bukan ${address})` : ''}`)
    }
    if (!ip) return cb(err || new Error(`DNS ${hostname} gagal`))
    return opts?.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4)
  })
}
const robloxAgent = new Agent({ connect: { lookup: robloxLookup } })

/**
 * fetch ke Roblox dengan coba ulang otomatis: API Roblox kadang lambat / timeout sesaat.
 * Coba sampai 4x (timeout 10 detik per percobaan) untuk timeout, gangguan jaringan, 429 dan 5xx.
 */
async function fetchRetry(url, init = {}, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { ...init, dispatcher: robloxAgent, signal: AbortSignal.timeout(10_000) })
      if ((res.status === 429 || res.status >= 500) && i < tries) throw Object.assign(new Error(`HTTP ${res.status}`), { retry: true })
      return res
    } catch (e) {
      const c = e?.cause
      if (c?.address && CONNECT_ERRORS.has(c.code)) badIps.set(c.address, Date.now() + 10 * 60_000)
      if (i >= tries) throw e
      await new Promise((r) => setTimeout(r, 1000 * i))
    }
  }
}

async function get(url, init) {
  const res = await fetchRetry(url, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } })
  if (res.status === 429) throw new Error('Roblox sedang membatasi request, coba lagi sebentar.')
  if (!res.ok) throw new Error(`Roblox API error ${res.status}`)
  return res.json()
}

export const isValidUsername = (s) => /^[A-Za-z0-9_]{3,20}$/.test(s)

/** Cari akun dari username persis. null kalau tidak ada. */
export async function findUserByName(username) {
  const d = await get('https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
  })
  const u = d.data?.[0]
  return u ? { id: u.id, name: u.name, displayName: u.displayName } : null
}

export async function findUserById(id) {
  const u = await get(`https://users.roblox.com/v1/users/${id}`)
  return { id: u.id, name: u.name, displayName: u.displayName, created: u.created }
}

export async function headshot(userId) {
  try {
    const d = await get(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`)
    return d.data?.[0]?.imageUrl || null
  } catch {
    return null
  }
}

/** Avatar headshot banyak user sekaligus → Map(userId → url). Gagal = Map kosong. */
export async function headshots(userIds) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))]
  if (!ids.length) return new Map()
  try {
    const d = await get(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.join(',')}&size=420x420&format=Png&isCircular=false`)
    return new Map((d.data || []).filter((x) => x.state === 'Completed' && x.imageUrl).map((x) => [String(x.targetId), x.imageUrl]))
  } catch {
    return new Map()
  }
}

/** Role user di grup 2Kuli, atau null kalau belum member. */
export async function groupMembership(userId) {
  const d = await get(`https://groups.roblox.com/v2/users/${userId}/groups/roles?includeLocked=true`)
  const m = d.data?.find((g) => g.group.id === GROUP_ID)
  return m ? { role: m.role.name, rank: m.role.rank } : null
}

export async function groupInfo() {
  try {
    const g = await get(`https://groups.roblox.com/v1/groups/${GROUP_ID}`)
    return { name: g.name, members: g.memberCount }
  } catch {
    return { name: '2Kuli Project', members: null }
  }
}

export const PAYOUT_MIN_DAYS = 14
const DAY = 24 * 60 * 60 * 1000

/**
 * Apakah user boleh menerima payout Robux dari grup.
 * Lewat Roblox Open Cloud (ROBLOX_API_KEY, izin group:read): ambil tanggal join grup
 * lalu hitung aturan minimal 14 hari menjadi member.
 * status: 'eligible' | 'ineligible' | 'unchecked'; eligibleAt: tanggal mulai eligible
 */
export async function payoutEligibility(userId) {
  if (!process.env.ROBLOX_API_KEY) return { status: 'unchecked', reason: 'ROBLOX_API_KEY belum diisi' }
  return eligibilityByJoinDate(userId)
}

/** Open Cloud: GET /cloud/v2/groups/{id}/memberships?filter=user == 'users/{userId}' */
export async function groupJoinDate(userId) {
  const url = `https://apis.roblox.com/cloud/v2/groups/${GROUP_ID}/memberships?maxPageSize=1&filter=${encodeURIComponent(`user == 'users/${userId}'`)}`
  const res = await fetchRetry(url, { headers: { 'x-api-key': process.env.ROBLOX_API_KEY } })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
  const d = await res.json()
  const m = d.groupMemberships?.[0]
  if (!m) return null // bukan member
  return m.createTime ? new Date(m.createTime) : undefined // undefined = member tapi tanggal tidak ada
}

async function eligibilityByJoinDate(userId) {
  try {
    const joined = await groupJoinDate(userId)
    if (joined === null) return { status: 'ineligible', raw: 'NotInGroup', source: 'api-key' }
    if (!joined) return { status: 'unchecked', reason: 'tanggal join tidak tersedia' }
    const eligibleAt = new Date(joined.getTime() + PAYOUT_MIN_DAYS * DAY)
    const ok = Date.now() >= eligibleAt.getTime()
    return { status: ok ? 'eligible' : 'ineligible', raw: ok ? 'Eligible' : 'PendingInGroup', joinedAt: joined, eligibleAt, source: 'api-key' }
  } catch (e) {
    return { status: 'unchecked', reason: e.message }
  }
}

export const profileUrl = (id) => `https://www.roblox.com/users/${id}/profile`

/** Data profil untuk kartu Top Spender: nama, foto avatar (badan & kepala), background profil, jumlah teman/follower. */
export async function profileCardData(userId) {
  const thumb = async (url) => {
    try {
      const t = (await get(url)).data?.[0]
      return t?.state === 'Completed' ? t.imageUrl : null
    } catch { return null }
  }
  const count = async (path) => {
    try { return (await get(`https://friends.roblox.com/v1/users/${userId}/${path}/count`)).count ?? null } catch { return null }
  }
  // Halaman profil Roblox: nama, jumlah teman, dan background profil (asset AvatarBackground) yang dipasang pemain
  let header = null, backgroundId = null
  try {
    const d = await get('https://apis.roblox.com/profile-platform-api/v1/profiles/get', {
      method: 'POST',
      body: JSON.stringify({ profileId: String(userId), profileType: 'User', components: [{ component: 'UserProfileHeader' }, { component: 'ProfileBackground' }] }),
    })
    header = d.components?.UserProfileHeader || null
    backgroundId = d.components?.ProfileBackground?.assetId || null
  } catch { /* pakai API biasa */ }

  const [u, avatar, headshotUrl, background] = await Promise.all([
    header?.names ? { id: Number(userId), name: header.names.username, displayName: header.names.displayName } : findUserById(userId),
    thumb(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=720x720&format=Png&isCircular=false`),
    thumb(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=420x420&format=Png&isCircular=false`),
    backgroundId ? thumb(`https://thumbnails.roblox.com/v1/assets?assetIds=${backgroundId}&size=768x432&format=Png`) : null,
  ])
  const c = header?.counts
  const [friends, followers, following] = c
    ? [c.friendsCount, c.followersCount, c.followingsCount]
    : await Promise.all([count('friends'), count('followers'), count('followings')])
  return { ...u, avatar, headshot: headshotUrl, background, friends: friends ?? null, followers: followers ?? null, following: following ?? null }
}
