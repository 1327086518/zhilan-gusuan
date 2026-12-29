import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { generateAccessKey, hashAccessKey } from '../lib/keys.js'
import { normalizeState } from '../lib/store.js'
import { createHubServer, HubRuntime } from '../lib/hub.js'

function listen(server, port = 0, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error)
    server.once('error', onError)
    server.listen(port, host, () => {
      server.off('error', onError)
      resolve(server.address())
    })
  })
}

function close(server) {
  return new Promise((resolve) => {
    try { server.close(() => resolve()) } catch { resolve() }
  })
}

async function readJson(response) {
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

test('A-side hub relays models and streaming chat with access-key auth', async () => {
  const seen = []
  const upstream = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : {}
    seen.push({ url: req.url, method: req.method, auth: req.headers.authorization, body })
    if (req.url === '/v1/chat/completions') {
      if (body.stream === true) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        res.write('data: {"choices":[{"delta":{"content":"po"}}]}\n\n')
        await new Promise(resolve => setTimeout(resolve, 5))
        res.write('data: {"choices":[{"delta":{"content":"ng"}}]}\n\n')
        res.end('data: [DONE]\n\n')
      } else {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'cmpl-1', object: 'chat.completion', model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }] }))
      }
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"not found"}}')
  })
  const upstreamAddr = await listen(upstream)
  const upstreamBase = `http://127.0.0.1:${upstreamAddr.port}`

  const accessKey = generateAccessKey()
  const { state, warnings } = normalizeState({
    providers: [
      { id: 'acme', name: 'Acme', baseURL: `${upstreamBase}/v1`, apiKey: 'sk-upstream-secret', models: ['model-a', 'org/model-b'], vision: true },
      { id: 'other', name: 'Other', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-other-secret', models: ['model-c'] },
    ],
    clients: [{ id: 'c1', name: 'B 机', keyHash: hashAccessKey(accessKey), keyPrefix: 'dsas_abcd', keyTail: accessKey.slice(-4) }],
  })
  assert.deepEqual(warnings, [])

  const used = []
  const hub = createHubServer({
    getState: () => state,
    onUsed: (id) => used.push(id),
    logger: { warn() {}, error() {} },
  })
  const hubAddr = await listen(hub)
  const hubBase = `http://127.0.0.1:${hubAddr.port}`

  try {
    // Health is public and reveals no secrets.
    const healthRes = await fetch(`${hubBase}/health`)
    assert.equal(healthRes.status, 200)
    const health = await readJson(healthRes)
    assert.equal(health.ok, true)
    assert.equal(health.providers, 2)
    assert.equal(health.models, 3)
    assert.equal(JSON.stringify(health).includes('sk-upstream-secret'), false)

    // Auth failures.
    assert.equal((await fetch(`${hubBase}/v1/models`)).status, 401)
    assert.equal((await fetch(`${hubBase}/v1/models`, { headers: { authorization: 'Bearer dsas_wrong' } })).status, 401)

    // Catalog is namespaced and includes capability hints.
    const modelsRes = await fetch(`${hubBase}/v1/models`, { headers: { authorization: `Bearer ${accessKey}` } })
    assert.equal(modelsRes.status, 200)
    const models = await readJson(modelsRes)
    assert.deepEqual(models.data.map(item => item.id), ['acme/model-a', 'acme/org/model-b', 'other/model-c'])
    assert.deepEqual(models.data[0].input, ['text', 'image'])
    assert.deepEqual(models.data[1].input, ['text', 'image'])
    assert.equal(models.data[2].input, undefined)
    assert.equal(JSON.stringify(models).includes('sk-upstream-secret'), false)

    // Non-streaming chat: model is rewritten for upstream and the upstream key is injected.
    const chatRes = await fetch(`${hubBase}/v1/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'acme/org/model-b', messages: [{ role: 'user', content: 'ping' }], stream: false }),
    })
    assert.equal(chatRes.status, 200, await chatRes.clone().text())
    const chat = await readJson(chatRes)
    assert.equal(chat.choices[0].message.content, 'pong')
    assert.equal(chat.model, 'org/model-b')
    assert.equal(seen.at(-1).url, '/v1/chat/completions')
    assert.equal(seen.at(-1).auth, 'Bearer sk-upstream-secret')
    assert.equal(seen.at(-1).body.model, 'org/model-b')
    assert.deepEqual(used, ['c1'])

    // Streaming chat keeps SSE chunks and order intact.
    const streamRes = await fetch(`${hubBase}/v1/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ model: 'acme/model-a', stream: true, messages: [{ role: 'user', content: 'ping' }] }),
    })
    assert.equal(streamRes.status, 200)
    assert.match(streamRes.headers.get('content-type'), /text\/event-stream/u)
    const streamText = await streamRes.text()
    assert.ok(streamText.includes('"content":"po"'))
    assert.ok(streamText.includes('"content":"ng"'))
    assert.ok(streamText.trim().endsWith('data: [DONE]'))
    assert.ok(streamText.indexOf('"po"') < streamText.indexOf('"ng"'))
    assert.equal(seen.at(-1).body.stream, true)
    assert.equal(seen.at(-1).body.model, 'model-a')

    // Unknown model, wrong method and malformed body fail cleanly.
    const unknown = await fetch(`${hubBase}/v1/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'acme/nope', messages: [] }),
    })
    assert.equal(unknown.status, 404)
    assert.equal((await readJson(unknown)).error.code, 'model_not_found')

    const badJson = await fetch(`${hubBase}/v1/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json' }, body: '{oops',
    })
    assert.equal(badJson.status, 400)

    const wrongMethod = await fetch(`${hubBase}/v1/chat/completions`, { headers: { authorization: `Bearer ${accessKey}` } })
    assert.equal(wrongMethod.status, 405)

    // Upstream connection failure maps to 502 and never leaks the upstream key.
    const failRes = await fetch(`${hubBase}/v1/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'other/model-c', messages: [] }),
    })
    assert.equal(failRes.status, 502)
    const failText = await failRes.text()
    assert.equal(JSON.parse(failText).error.type, 'upstream_error')
    assert.equal(failText.includes('sk-other-secret'), false)

    // Revocation takes effect immediately on the next request.
    state.clients[0].revoked = true
    assert.equal((await fetch(`${hubBase}/v1/models`, { headers: { authorization: `Bearer ${accessKey}` } })).status, 401)
    state.clients[0].revoked = false
    assert.equal((await fetch(`${hubBase}/v1/models`, { headers: { authorization: `Bearer ${accessKey}` } })).status, 200)

    // A unique bare model id also resolves; ambiguous or unknown bare ids do not.
    const bare = await fetch(`${hubBase}/v1/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${accessKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'model-a', messages: [] }),
    })
    assert.equal(bare.status, 200)
    assert.equal(seen.at(-1).body.model, 'model-a')
  } finally {
    await close(hub)
    await close(upstream)
  }
})

test('HubRuntime starts, stops and reports bind failures', async () => {
  const blocker = http.createServer()
  const blockerAddr = await listen(blocker)
  try {
    const state = { server: { enabled: true, host: '127.0.0.1', port: blockerAddr.port }, providers: [], clients: [] }
    const runtime = new HubRuntime({ getState: () => state, logger: { warn() {} } })
    let status = await runtime.reconcile()
    assert.equal(status.running, false)
    assert.match(status.error, /已被占用/u)

    // A loopback-only listener also blocks the wildcard bind on Windows.
    state.server = { enabled: true, host: '0.0.0.0', port: blockerAddr.port }
    status = await runtime.reconcile()
    assert.equal(status.running, false)
    assert.match(status.error, /已被占用/u)

    state.server.enabled = false
    status = await runtime.reconcile()
    assert.equal(status.running, false)
    assert.equal(status.error, null)

    // Find a free port by binding and releasing one.
    const probe = http.createServer()
    const probeAddr = await listen(probe)
    const freePort = probeAddr.port
    await close(probe)
    state.server = { enabled: true, host: '127.0.0.1', port: freePort }
    status = await runtime.reconcile()
    assert.equal(status.running, true)
    assert.equal(status.port, freePort)
    const health = await fetch(`http://127.0.0.1:${freePort}/health`)
    assert.equal(health.status, 200)

    state.server.enabled = false
    status = await runtime.reconcile()
    assert.equal(status.running, false)
    await assert.rejects(fetch(`http://127.0.0.1:${freePort}/health`))
  } finally {
    await close(blocker)
  }
})
