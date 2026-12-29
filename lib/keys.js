/**
 * Access-key and connection-key primitives for API Share.
 *
 * An access key (`dsas_…`) authenticates B -> A. A connection key
 * (`dsapi1_…`) bundles A's API base and one access key so B only ever pastes
 * a single string into the plugin.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const ACCESS_KEY_PREFIX = 'dsas_'
export const CONNECTION_KEY_PREFIX = 'dsapi1_'
const ACCESS_KEY_PATTERN = /^dsas_[A-Za-z0-9_-]{32,}$/u

export function generateAccessKey() {
  return ACCESS_KEY_PREFIX + randomBytes(32).toString('base64url')
}

export function hashAccessKey(key) {
  return createHash('sha256').update(String(key), 'utf8').digest('hex')
}

export function accessKeyMatches(key, hash) {
  if (typeof key !== 'string' || typeof hash !== 'string' || !/^[0-9a-f]{64}$/iu.test(hash)) return false
  const actual = Buffer.from(hashAccessKey(key), 'hex')
  const expected = Buffer.from(hash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function accessKeyTail(key, size = 4) {
  return String(key || '').slice(-size)
}

export function accessKeyPrefix(key, size = 4) {
  const raw = String(key || '')
  if (!raw.startsWith(ACCESS_KEY_PREFIX)) return raw.slice(0, ACCESS_KEY_PREFIX.length + size)
  return raw.slice(0, ACCESS_KEY_PREFIX.length + size)
}

/**
 * Normalize any URL the user meant as the API root into an origin-like base
 * ending in `/v1`.
 *
 * Accepted examples:
 *   http://192.168.1.20:4320            -> http://192.168.1.20:4320/v1
 *   http://192.168.1.20:4320/v1/        -> http://192.168.1.20:4320/v1
 *   https://api.example.com/prefix      -> https://api.example.com/prefix/v1
 */
export function normalizeApiBase(raw) {
  const text = String(raw ?? '').trim()
  if (!text) throw new Error('地址不能为空')
  let url
  try {
    url = new URL(text)
  } catch {
    throw new Error('地址格式不对，应类似 http://192.168.1.20:4320 或 https://api.example.com/v1')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('地址必须以 http:// 或 https:// 开头')
  }
  if (url.username || url.password) {
    throw new Error('地址里不要带用户名或密码')
  }
  let pathname = url.pathname.replace(/\/+$/u, '')
  if (!pathname.endsWith('/v1')) pathname += '/v1'
  return url.origin + pathname
}

/** Origin-ish base without the trailing `/v1`. */
export function normalizeOrigin(raw) {
  return normalizeApiBase(raw).slice(0, -3)
}

export function buildConnectionKey({ apiBase, key }) {
  if (typeof key !== 'string' || !ACCESS_KEY_PATTERN.test(key)) {
    throw new Error('访问 Key 格式不对')
  }
  const normalized = normalizeApiBase(apiBase)
  const payload = Buffer.from(JSON.stringify({ v: 1, u: normalized, k: key }), 'utf8').toString('base64url')
  return CONNECTION_KEY_PREFIX + payload
}

export function parseConnectionKey(input) {
  const text = String(input ?? '').trim()
  if (!text) throw new Error('请粘贴 A 机生成的连接 Key')
  if (!text.startsWith(CONNECTION_KEY_PREFIX)) {
    if (ACCESS_KEY_PATTERN.test(text)) {
      throw new Error('这是访问 Key，但连接 Key 还缺少 A 机地址；请粘贴 A 机生成的完整连接 Key（dsapi1_ 开头）')
    }
    throw new Error('连接 Key 格式不对，应以 dsapi1_ 开头')
  }
  let parsed
  try {
    parsed = JSON.parse(Buffer.from(text.slice(CONNECTION_KEY_PREFIX.length), 'base64url').toString('utf8'))
  } catch {
    throw new Error('连接 Key 已损坏，请从 A 机重新复制')
  }
  if (!parsed || parsed.v !== 1 || typeof parsed.u !== 'string' || typeof parsed.k !== 'string') {
    throw new Error('连接 Key 版本不受支持，请升级插件或重新生成')
  }
  const apiBase = normalizeApiBase(parsed.u)
  if (!ACCESS_KEY_PATTERN.test(parsed.k)) throw new Error('连接 Key 里的访问凭据格式不对')
  return { apiBase, key: parsed.k }
}
