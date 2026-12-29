import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyApiShare as apply } from '../lib/api-share-host.js'
import { parseConnectionKey } from '../lib/keys.js'
import { REMOTE_KEY_REF, REMOTE_ROW_ID, REMOTE_ROUTE } from '../lib/remote.js'

function listen(server, port = 0, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(server.address()))
  })
}

function close(server) {
  return new Promise(resolve => {
    try { server.close(() => resolve()) } catch { resolve() }
  })
}

async function readJson(response) {
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

function makeEditor() {
  const rows = new Map()
  const calls = { insert: [], editRow: [], remove: [] }
  return {
    calls, rows,
    entries() { return [...rows.values()] },
    async insert(row) {
      calls.insert.push(row)
      rows.set(row.id, { options: { id: row.id, name: row.name, config: structuredClone(row.config) } })
    },
    async editRow(entry, change) {
      calls.editRow.push(entry.options.id)
      entry.options.config = change(structuredClone(entry.options.config || {}), {})
    },
    async remove(entry) {
      calls.remove.push(entry.options.id)
      rows.delete(entry.options.id)
    },
  }
}

function makeCredentials() {
  const values = new Map()
  return {
    values,
    async set(ref, value) { values.set(ref, value) },
    async resolve(ref) { return values.has(ref) ? { value: values.get(ref) } : undefined },
    async unset(ref) { values.delete(ref) },
  }
}

test('end-to-end host flow: A configures a provider and server, B connects with one key', async () => {
  const seen = []
  const upstream = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : {}
    seen.push({ url: req.url, auth: req.headers.authorization, body })
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'm1' }, { id: 'm2' }] }))
    } else if (req.url === '/v1/chat/completions') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }))
    } else {
      res.writeHead(404); res.end('{}')
    }
  })
  const upstreamAddr = await listen(upstream)
  const upstreamBase = `http://127.0.0.1:${upstreamAddr.port}`

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-api-share-test-'))
  const previousDataDir = process.env.DSH_API_SHARE_DATA_DIR
  process.env.DSH_API_SHARE_DATA_DIR = tempDir

  const routes = new Map()
  const disposers = []
  const editor = makeEditor()
  const credentials = makeCredentials()
  const defaultModel = { saved: [], async saveSelection(selection) { this.saved.push(selection) } }

  const ctx = {
    webServer: {
      getOrigin: () => 'http://127.0.0.1:59015',
      register(route) {
        routes.set(route.path, route)
        return () => { if (routes.get(route.path) === route) routes.delete(route.path) }
      },
    },
    configEditor: editor,
    credentials,
    effect(fn) { const disposer = fn(); disposers.push(disposer); return disposer },
    get(name) { return name === 'agentDefaultModel' ? defaultModel : undefined },
  }

  const app = http.createServer(async (req, res) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname
    const route = routes.get(pathname)
    if (!route) { res.writeHead(404); res.end('{}'); return }
    await route.handler(req, res)
  })
  const appAddr = await listen(app)
  const appBase = `http://127.0.0.1:${appAddr.port}`

  async function getState() {
    const res = await fetch(`${appBase}/api-share/state`)
    assert.equal(res.status, 200)
    return readJson(res)
  }
  async function post(action, payload = {}) {
    const res = await fetch(`${appBase}/api-share/action`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    })
    return { status: res.status, body: await readJson(res) }
  }

  try {
    await apply(ctx)
    assert.deepEqual([...routes.keys()].sort(), ['/api-share/action', '/api-share/state'])

    let state = await getState()
    assert.equal(state.ok, true)
    assert.equal(state.server.enabled, false)
    assert.equal(state.server.status.running, false)
    assert.deepEqual(state.providers, [])
    assert.deepEqual(state.clients, [])
    assert.equal(state.remote.connected, false)

    // A adds a third-party provider; the upstream key is accepted but never returned.
    let result = await post('saveProvider', {
      providerId: 'mock', name: 'Mock 供应商', baseURL: `${upstreamBase}/v1`, apiKey: 'sk-upstream-secret',
      models: 'm1, m2', vision: true, reasoning: false,
    })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    state = await getState()
    assert.equal(state.providers.length, 1)
    assert.equal(state.providers[0].id, 'mock')
    assert.deepEqual(state.providers[0].models, ['m1', 'm2'])
    assert.equal(state.providers[0].hasKey, true)
    assert.equal(JSON.stringify(state).includes('sk-upstream-secret'), false)
    assert.equal(JSON.stringify(state).includes('apiKey'), false)

    // A can discover models from the upstream using the saved key (apiKey omitted).
    result = await post('fetchModels', { providerId: 'mock' })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.deepEqual(result.body.models, ['m1', 'm2'])

    // Pick a free port for the relay and enable it.
    const probe = http.createServer()
    const probeAddr = await listen(probe)
    const relayPort = probeAddr.port
    await close(probe)
    result = await post('saveServer', { enabled: true, port: relayPort, lan: false, publicOrigin: '' })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    state = await getState()
    assert.equal(state.server.status.running, true)
    assert.equal(state.server.port, relayPort)
    assert.equal(state.server.effectiveOrigin, `http://127.0.0.1:${relayPort}`)

    // A generates one connection key for B.
    result = await post('createClient', { name: 'B 笔记本' })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    const connectionKey = result.body.connectionKey
    assert.ok(connectionKey.startsWith('dsapi1_'))
    const parsed = parseConnectionKey(connectionKey)
    assert.equal(parsed.apiBase, `http://127.0.0.1:${relayPort}/v1`)
    state = await getState()
    assert.equal(state.clients.length, 1)
    assert.equal(JSON.stringify(state).includes(parsed.key), false)
    assert.equal(JSON.stringify(state).includes('keyHash'), false)

    // The relay rejects missing keys and serves the catalog with the issued key.
    assert.equal((await fetch(`${parsed.apiBase}/models`)).status, 401)
    const modelsRes = await fetch(`${parsed.apiBase}/models`, { headers: { authorization: `Bearer ${parsed.key}` } })
    assert.equal(modelsRes.status, 200)
    const models = await readJson(modelsRes)
    assert.deepEqual(models.data.map(item => item.id), ['mock/m1', 'mock/m2'])

    // Relay chat works and injects the upstream key only on A.
    const chatRes = await fetch(`${parsed.apiBase}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${parsed.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'mock/m1', messages: [{ role: 'user', content: 'hi' }] }),
    })
    assert.equal(chatRes.status, 200)
    assert.equal((await readJson(chatRes)).choices[0].message.content, 'ok')
    assert.equal(seen.at(-1).auth, 'Bearer sk-upstream-secret')
    assert.equal(seen.at(-1).body.model, 'm1')

    // B pastes only the connection key: plugin discovers A, fetches models, inserts one DSH row.
    result = await post('connectRemote', { connectionKey })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.count, 2)
    assert.equal(editor.calls.insert.length, 1)
    assert.equal(editor.calls.insert[0].id, REMOTE_ROW_ID)
    assert.equal(editor.calls.insert[0].name, '@deepseek-ai/dsh-llm-pi-ai/provider')
    assert.equal(editor.calls.insert[0].config.provider, REMOTE_ROUTE)
    assert.equal(editor.calls.insert[0].config.baseURL, parsed.apiBase)
    assert.equal(editor.calls.insert[0].config.api, 'openai-completions')
    assert.equal(editor.calls.insert[0].config.apiKeyEnv, REMOTE_KEY_REF)
    assert.equal(JSON.stringify(editor.calls.insert[0]).includes(parsed.key), false)
    assert.equal(credentials.values.get(REMOTE_KEY_REF), parsed.key)

    state = await getState()
    assert.equal(state.remote.connected, true)
    assert.equal(state.remote.url, parsed.apiBase)
    assert.equal(state.remote.models.length, 2)
    assert.equal(state.remote.models[0].id, 'mock/m1')

    // B sets a default and refreshes models (row is edited in place, not duplicated).
    result = await post('setDefaultModel', { model: 'mock/m1' })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.deepEqual(defaultModel.saved, [{ provider: 'apishare', model: 'mock/m1' }])
    result = await post('refreshRemote', {})
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(editor.calls.editRow.length, 1)
    assert.equal(editor.calls.insert.length, 1)

    // A revokes, restores and rotates, then deletes the B key.
    state = await getState()
    const clientId = state.clients[0].id
    result = await post('setClientRevoked', { id: clientId, revoked: true })
    assert.equal(result.status, 200)
    assert.equal((await fetch(`${parsed.apiBase}/models`, { headers: { authorization: `Bearer ${parsed.key}` } })).status, 401)
    result = await post('setClientRevoked', { id: clientId, revoked: false })
    assert.equal(result.status, 200)
    assert.equal((await fetch(`${parsed.apiBase}/models`, { headers: { authorization: `Bearer ${parsed.key}` } })).status, 200)

    result = await post('rotateClient', { id: clientId })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    const rotated = parseConnectionKey(result.body.connectionKey)
    assert.notEqual(rotated.key, parsed.key)
    assert.equal((await fetch(`${parsed.apiBase}/models`, { headers: { authorization: `Bearer ${parsed.key}` } })).status, 401)
    assert.equal((await fetch(`${parsed.apiBase}/models`, { headers: { authorization: `Bearer ${rotated.key}` } })).status, 200)

    // B disconnects: row and credential are removed.
    result = await post('disconnectRemote', {})
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(editor.rows.size, 0)
    assert.equal(credentials.values.has(REMOTE_KEY_REF), false)
    state = await getState()
    assert.equal(state.remote.connected, false)

    // Garbled input produces a clear 400 rather than a crash.
    result = await post('connectRemote', { connectionKey: 'nonsense' })
    assert.equal(result.status, 400)
    assert.match(result.body.error, /连接 Key/u)

    result = await post('deleteClient', { id: clientId })
    assert.equal(result.status, 200)
    assert.equal((await fetch(`${parsed.apiBase}/models`, { headers: { authorization: `Bearer ${rotated.key}` } })).status, 401)

    // Unknown action is rejected cleanly.
    result = await post('noSuchAction', {})
    assert.equal(result.status, 400)
    assert.match(result.body.error, /未知操作/u)

    // Saved state exists and is private to the temp directory.
    assert.equal(fs.existsSync(path.join(tempDir, 'state.json')), true)
    const saved = JSON.parse(fs.readFileSync(path.join(tempDir, 'state.json'), 'utf8'))
    assert.equal(saved.providers[0].apiKey, 'sk-upstream-secret')
  } finally {
    for (const dispose of disposers) {
      try { if (typeof dispose === 'function') await dispose() } catch { /* ignore */ }
    }
    await close(app)
    await close(upstream)
    if (previousDataDir === undefined) delete process.env.DSH_API_SHARE_DATA_DIR
    else process.env.DSH_API_SHARE_DATA_DIR = previousDataDir
    try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})
