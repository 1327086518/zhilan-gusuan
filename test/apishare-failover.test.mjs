import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { generateAccessKey, hashAccessKey } from '../lib/keys.js'
import { normalizeState } from '../lib/store.js'
import {
  buildFailoverCandidates, createHubServer, isFailoverResponse, resolveCatalogModel,
} from '../lib/hub.js'

function listen(server, port = 0, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(server.address()))
  })
}
function close(server) {
  return new Promise(resolve => { try { server.close(() => resolve()) } catch { resolve() } })
}
async function readJson(response) {
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

async function startUpstream(responder) {
  const requests = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    let body = null
    try { body = raw ? JSON.parse(raw) : null } catch { /* keep null */ }
    requests.push({ url: req.url, method: req.method, auth: req.headers.authorization, body })
    await responder(req, res, body, requests)
  })
  const addr = await listen(server)
  return { server, requests, base: `http://127.0.0.1:${addr.port}` }
}

const successResponder = (content = 'backup-ok') => (req, res, body) => {
  if (body?.stream === true) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    res.write('data: {"choices":[{"delta":{"content":"backup-"}}]}\n\n')
    res.write('data: {"choices":[{"delta":{"content":"stream"}}]}\n\n')
    res.end('data: [DONE]\n\n')
    return
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ id: 'ok', object: 'chat.completion', model: body?.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }))
}

async function makeHub(providerSpecs, keyOverrides = {}) {
  const accessKey = generateAccessKey()
  const { state, warnings } = normalizeState({
    providers: providerSpecs,
    clients: [{ id: 'c1', name: 'B', keyHash: hashAccessKey(accessKey), keyPrefix: 'dsas_test', keyTail: accessKey.slice(-4), ...keyOverrides }],
  })
  assert.deepEqual(warnings, [])
  const hub = createHubServer({ getState: () => state, onUsed: () => {}, logger: { warn() {}, error() {} } })
  const addr = await listen(hub)
  return { state, hub, accessKey, base: `http://127.0.0.1:${addr.port}` }
}

async function chat(base, accessKey, model, extra = {}) {
  return fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json', accept: extra.stream ? 'text/event-stream' : 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 16, ...extra }),
  })
}

test('failover candidate order and retry classification', () => {
  const state = {
    providers: [
      { id: 'p1', apiKey: 'k1', models: ['shared', 'p1-only'] },
      { id: 'p2', apiKey: 'k2', models: ['shared'] },
      { id: 'p3', apiKey: '', models: ['shared'] },
      { id: 'p4', apiKey: 'k4', models: ['other'] },
    ],
  }
  const found = resolveCatalogModel(state, 'p1/shared')
  assert.deepEqual(buildFailoverCandidates(state, found.provider, found.modelId).map(p => p.id), ['p1', 'p2'])
  const nokey = resolveCatalogModel(state, 'p3/shared')
  assert.deepEqual(buildFailoverCandidates(state, nokey.provider, nokey.modelId).map(p => p.id), ['p1', 'p2'])
  assert.deepEqual(buildFailoverCandidates(state, found.provider, 'p1-only').map(p => p.id), ['p1'])

  for (const status of [401, 402, 403, 404, 408, 409, 425, 429, 500, 502, 503, 504]) {
    assert.equal(isFailoverResponse(status, ''), true, `status ${status}`)
  }
  assert.equal(isFailoverResponse(400, '{"error":{"message":"invalid messages"}}'), false)
  assert.equal(isFailoverResponse(400, '{"error":{"code":"Arrearage","message":"欠费"}}'), true)
  assert.equal(isFailoverResponse(429, ''), true)
})

test('quota exhaustion falls over to another provider with the same upstream model id', async () => {
  const primary = await startUpstream((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '10' })
    res.end(JSON.stringify({ error: { message: 'quota exceeded', type: 'insufficient_quota', code: 'insufficient_quota' } }))
  })
  const backup = await startUpstream(successResponder('backup-ok'))
  const hub = await makeHub([
    { id: 'primary', name: 'Primary', baseURL: `${primary.base}/v1`, apiKey: 'sk-primary', models: ['shared-model', 'primary-only'] },
    { id: 'backup', name: 'Backup', baseURL: `${backup.base}/v1`, apiKey: 'sk-backup', models: ['shared-model'] },
  ])
  try {
    const res = await chat(hub.base, hub.accessKey, 'primary/shared-model')
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('x-api-share-provider'), 'backup')
    assert.equal(res.headers.get('x-api-share-attempts'), '2')
    assert.equal(res.headers.get('x-api-share-failover'), '1')
    const body = await readJson(res)
    assert.equal(body.choices[0].message.content, 'backup-ok')
    assert.equal(body.model, 'shared-model')
    assert.equal(primary.requests.length, 1)
    assert.equal(primary.requests[0].auth, 'Bearer sk-primary')
    assert.equal(backup.requests.length, 1)
    assert.equal(backup.requests[0].auth, 'Bearer sk-backup')
    assert.equal(backup.requests[0].body.model, 'shared-model')

    // Only the primary lists this model, so its 429 is passed through without failover.
    const limited = await chat(hub.base, hub.accessKey, 'primary/primary-only')
    assert.equal(limited.status, 429)
    assert.equal(limited.headers.get('x-api-share-provider'), 'primary')
    assert.equal(limited.headers.get('x-api-share-attempts'), '1')
    assert.equal(limited.headers.get('x-api-share-failover'), null)
    assert.equal((await readJson(limited)).error.code, 'insufficient_quota')
    assert.equal(backup.requests.length, 1)
  } finally {
    await close(hub.hub)
    await close(primary.server)
    await close(backup.server)
  }
})

test('streaming requests also fail over before any bytes are sent', async () => {
  const primary = await startUpstream((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"rate limit","type":"rate_limit_error"}}')
  })
  const backup = await startUpstream(successResponder())
  const hub = await makeHub([
    { id: 'primary', name: 'Primary', baseURL: `${primary.base}/v1`, apiKey: 'sk-primary', models: ['shared-model'] },
    { id: 'backup', name: 'Backup', baseURL: `${backup.base}/v1`, apiKey: 'sk-backup', models: ['shared-model'] },
  ])
  try {
    const res = await chat(hub.base, hub.accessKey, 'primary/shared-model', { stream: true })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /text\/event-stream/u)
    assert.equal(res.headers.get('x-api-share-provider'), 'backup')
    assert.equal(res.headers.get('x-api-share-attempts'), '2')
    const text = await res.text()
    assert.ok(text.includes('backup-'))
    assert.ok(text.includes('stream'))
    assert.ok(text.trim().endsWith('data: [DONE]'))
    assert.equal(primary.requests.length, 1)
    assert.equal(backup.requests.length, 1)
    assert.equal(backup.requests[0].body.stream, true)
  } finally {
    await close(hub.hub)
    await close(primary.server)
    await close(backup.server)
  }
})

test('access denied, quota-signature 400 and network errors fail over; ordinary 400 does not', async () => {
  const denied = await startUpstream((req, res) => {
    res.writeHead(403, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"Access denied","type":"access_denied","code":"access_denied"}}')
  })
  const arrearage = await startUpstream((req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end('{"error":{"code":"Arrearage","message":"账户欠费，额度用尽"}}')
  })
  const badRequest = await startUpstream((req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"invalid messages","type":"invalid_request_error"}}')
  })
  const backup = await startUpstream(successResponder('fallback-ok'))
  const hub = await makeHub([
    { id: 'denied', name: 'Denied', baseURL: `${denied.base}/v1`, apiKey: 'sk-denied', models: ['denied-model'] },
    { id: 'arrearage', name: 'Arrearage', baseURL: `${arrearage.base}/v1`, apiKey: 'sk-arrearage', models: ['arrearage-model'] },
    { id: 'bad', name: 'Bad', baseURL: `${badRequest.base}/v1`, apiKey: 'sk-bad', models: ['bad-model'] },
    { id: 'offline', name: 'Offline', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-offline', models: ['offline-model'] },
    { id: 'backup', name: 'Backup', baseURL: `${backup.base}/v1`, apiKey: 'sk-backup', models: ['denied-model', 'arrearage-model', 'bad-model', 'offline-model'] },
  ])
  try {
    for (const model of ['denied/denied-model', 'arrearage/arrearage-model', 'offline/offline-model']) {
      const res = await chat(hub.base, hub.accessKey, model)
      assert.equal(res.status, 200, model)
      assert.equal(res.headers.get('x-api-share-provider'), 'backup', model)
      assert.equal(res.headers.get('x-api-share-failover'), '1', model)
      assert.equal((await readJson(res)).choices[0].message.content, 'fallback-ok')
    }
    assert.equal(denied.requests.length, 1)
    assert.equal(arrearage.requests.length, 1)
    assert.equal(backup.requests.length, 3)

    // A normal request-shape error must not be replayed against other providers.
    const before = backup.requests.length
    const res = await chat(hub.base, hub.accessKey, 'bad/bad-model')
    assert.equal(res.status, 400)
    assert.equal(res.headers.get('x-api-share-provider'), 'bad')
    assert.equal(res.headers.get('x-api-share-attempts'), '1')
    assert.equal(res.headers.get('x-api-share-failover'), null)
    assert.equal(backup.requests.length, before)
  } finally {
    await close(hub.hub)
    await close(denied.server)
    await close(arrearage.server)
    await close(badRequest.server)
    await close(backup.server)
  }
})

test('all providers failing relays the last upstream error', async () => {
  const first = await startUpstream((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"first exhausted","type":"insufficient_quota"}}')
  })
  const second = await startUpstream((req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"second unavailable","type":"server_error"}}')
  })
  const third = await startUpstream((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"third exhausted","type":"insufficient_quota"}}')
  })
  const hub = await makeHub([
    { id: 'first', name: 'First', baseURL: `${first.base}/v1`, apiKey: 'sk-first', models: ['shared-model'] },
    { id: 'second', name: 'Second', baseURL: `${second.base}/v1`, apiKey: 'sk-second', models: ['shared-model'] },
    { id: 'third', name: 'Third', baseURL: `${third.base}/v1`, apiKey: 'sk-third', models: ['shared-model'] },
  ])
  try {
    const failed = await chat(hub.base, hub.accessKey, 'first/shared-model')
    assert.equal(failed.status, 429)
    assert.equal(failed.headers.get('x-api-share-provider'), 'third')
    assert.equal(failed.headers.get('x-api-share-attempts'), '3')
    assert.equal(failed.headers.get('x-api-share-failover'), '1')
    assert.equal((await readJson(failed)).error.message, 'third exhausted')
    assert.equal(first.requests.length, 1)
    assert.equal(second.requests.length, 1)
    assert.equal(third.requests.length, 1)
  } finally {
    await close(hub.hub)
    await close(first.server)
    await close(second.server)
    await close(third.server)
  }
})

test('missing primary key is skipped and a keyed backup handles the request', async () => {
  const first = await startUpstream((req, res) => {
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"should not be called"}}')
  })
  const backup = await startUpstream(successResponder('third-ok'))
  const hub = await makeHub([
    { id: 'nokey', name: 'NoKey', baseURL: `${first.base}/v1`, apiKey: '', models: ['shared-model'] },
    { id: 'backup', name: 'Backup', baseURL: `${backup.base}/v1`, apiKey: 'sk-backup', models: ['shared-model'] },
  ])
  try {
    // The keyless primary is skipped; the next keyed provider handles the request.
    const recovered = await chat(hub.base, hub.accessKey, 'nokey/shared-model')
    assert.equal(recovered.status, 200)
    assert.equal(recovered.headers.get('x-api-share-provider'), 'backup')
    assert.equal(recovered.headers.get('x-api-share-attempts'), '1')
    assert.equal((await readJson(recovered)).choices[0].message.content, 'third-ok')
    assert.equal(first.requests.length, 0)
    assert.equal(backup.requests.length, 1)
  } finally {
    await close(hub.hub)
    await close(first.server)
    await close(backup.server)
  }
})
