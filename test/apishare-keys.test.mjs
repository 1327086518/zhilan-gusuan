import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACCESS_KEY_PREFIX, CONNECTION_KEY_PREFIX, accessKeyMatches, accessKeyPrefix, accessKeyTail,
  buildConnectionKey, generateAccessKey, hashAccessKey, normalizeApiBase, normalizeOrigin, parseConnectionKey,
} from '../lib/keys.js'

test('access keys are unique, prefixed and verifiable by hash only', () => {
  const first = generateAccessKey()
  const second = generateAccessKey()
  assert.match(first, /^dsas_[A-Za-z0-9_-]{43}$/u)
  assert.notEqual(first, second)
  assert.equal(hashAccessKey(first).length, 64)
  assert.equal(accessKeyMatches(first, hashAccessKey(first)), true)
  assert.equal(accessKeyMatches(second, hashAccessKey(first)), false)
  assert.equal(accessKeyMatches(first, 'not-a-hash'), false)
  assert.equal(accessKeyTail(first), first.slice(-4))
  assert.equal(accessKeyPrefix(first), first.slice(0, ACCESS_KEY_PREFIX.length + 4))
})

test('API base normalization accepts origin, /v1 and path prefixes', () => {
  assert.equal(normalizeApiBase('http://192.168.1.20:4320'), 'http://192.168.1.20:4320/v1')
  assert.equal(normalizeApiBase('http://192.168.1.20:4320/'), 'http://192.168.1.20:4320/v1')
  assert.equal(normalizeApiBase('http://192.168.1.20:4320/v1/'), 'http://192.168.1.20:4320/v1')
  assert.equal(normalizeApiBase('https://api.example.com/prefix'), 'https://api.example.com/prefix/v1')
  assert.equal(normalizeApiBase('https://api.example.com/prefix/v1'), 'https://api.example.com/prefix/v1')
  assert.equal(normalizeOrigin('https://api.example.com/prefix/v1/'), 'https://api.example.com/prefix')
  assert.throws(() => normalizeApiBase('ftp://example.com'), /http/u)
  assert.throws(() => normalizeApiBase('not a url'), /地址格式/u)
  assert.throws(() => normalizeApiBase('http://user:pass@example.com'), /用户名或密码/u)
  assert.throws(() => normalizeApiBase(''), /不能为空/u)
})

test('connection key round-trips the API base and access key', () => {
  const key = generateAccessKey()
  const packed = buildConnectionKey({ apiBase: 'http://192.168.1.20:4320', key })
  assert.ok(packed.startsWith(CONNECTION_KEY_PREFIX))
  assert.equal(packed.includes(key), false, 'payload should be encoded, not plain text')
  assert.deepEqual(parseConnectionKey(packed), { apiBase: 'http://192.168.1.20:4320/v1', key })
  assert.deepEqual(parseConnectionKey('  ' + packed + '\n'), { apiBase: 'http://192.168.1.20:4320/v1', key })
})

test('connection key rejects malformed, wrong-version and raw-key inputs clearly', () => {
  assert.throws(() => parseConnectionKey(''), /请粘贴/u)
  assert.throws(() => parseConnectionKey(generateAccessKey()), /这是访问 Key/u)
  assert.throws(() => parseConnectionKey('dsapi1_%%%'), /已损坏/u)
  const badVersion = CONNECTION_KEY_PREFIX + Buffer.from(JSON.stringify({ v: 2, u: 'http://x/v1', k: generateAccessKey() })).toString('base64url')
  assert.throws(() => parseConnectionKey(badVersion), /版本不受支持/u)
  const badKey = CONNECTION_KEY_PREFIX + Buffer.from(JSON.stringify({ v: 1, u: 'http://x/v1', k: 'sk-nope' })).toString('base64url')
  assert.throws(() => parseConnectionKey(badKey), /访问凭据格式不对/u)
})

test('a tampered connection key yields a different access key that A will reject', () => {
  const original = generateAccessKey()
  const packed = buildConnectionKey({ apiBase: 'http://10.0.0.8:4320', key: original })
  const raw = JSON.parse(Buffer.from(packed.slice(CONNECTION_KEY_PREFIX.length), 'base64url').toString('utf8'))
  raw.k = generateAccessKey()
  const tampered = CONNECTION_KEY_PREFIX + Buffer.from(JSON.stringify(raw)).toString('base64url')
  const parsed = parseConnectionKey(tampered)
  assert.notEqual(parsed.key, original)
  assert.equal(accessKeyMatches(parsed.key, hashAccessKey(original)), false)
})
