import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyRemoteShare } from '../lib/api-share-client.js'
import { generateAccessKey, normalizeApiBase, buildConnectionKey } from '../lib/keys.js'
import { REMOTE_KEY_REF, REMOTE_ROUTE, REMOTE_ROW_ID } from '../lib/remote.js'

function listen(server, port = 0, host = '127.0.0.1') {
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server.address())) })
}
function close(server) { return new Promise(resolve => { try { server.close(() => resolve()) } catch { resolve() } }) }
async function readJson(res) { const text = await res.text(); return text ? JSON.parse(text) : null }

function makeEditor() {
  const rows = new Map()
  const calls = { insert: [], editRow: [], remove: [] }
  return {
    calls, rows,
    entries() { return [...rows.values()] },
    async insert(row) { calls.insert.push(row); rows.set(row.id, { options: { id: row.id, name: row.name, config: structuredClone(row.config) } }) },
    async editRow(entry, change) { calls.editRow.push(entry.options.id); entry.options.config = change(structuredClone(entry.options.config || {}), {}) },
    async remove(entry) { calls.remove.push(entry.options.id); rows.delete(entry.options.id) },
  }
}
function makeCredentials() {
  const values = new Map()
  return { values, async set(ref, value) { values.set(ref, value) }, async resolve(ref) { return values.has(ref) ? { value: values.get(ref) } : undefined }, async unset(ref) { values.delete(ref) } }
}

test('知澜估算 plugin host is B-side only and still connects with a standalone-issued connection key', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-b-client-'))
  const prev = process.env.DSH_API_SHARE_DATA_DIR
  process.env.DSH_API_SHARE_DATA_DIR = tempDir

  // Mock A-side (standalone software) endpoint: only /v1/models is needed for connect/refresh.
  const seen = []
  const upstream = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization })
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ce1/m1', name: 'ce1 · m1' }, { id: 'ce1/m2', name: 'ce1 · m2' }] }))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}')
  })
  const upstreamAddr = await listen(upstream)
  const origin = `http://127.0.0.1:${upstreamAddr.port}`

  const routes = new Map()
  const disposers = []
  const editor = makeEditor()
  const credentials = makeCredentials()
  const defaultModel = { saved: [], async saveSelection(selection) { this.saved.push(selection) } }
  const ctx = {
    webServer: {
      getOrigin: () => 'http://127.0.0.1:59015',
      register(route) { routes.set(route.path, route); return () => { if (routes.get(route.path) === route) routes.delete(route.path) } },
    },
    configEditor: editor,
    credentials,
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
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
  async function getState() { const res = await fetch(`${appBase}/api-share/state`); assert.equal(res.status, 200); return readJson(res) }
  async function post(action, payload = {}) {
    const res = await fetch(`${appBase}/api-share/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }) })
    return { status: res.status, body: await readJson(res) }
  }

  try {
    await applyRemoteShare(ctx)
    assert.deepEqual([...routes.keys()].sort(), ['/api-share/action', '/api-share/state'])

    let state = await getState()
    assert.equal(state.scope, 'b-client')
    assert.equal(state.remote.connected, false)
    // No A-side view data leaks into the plugin state at all.
    for (const key of ['clients', 'providers', 'ops', 'admin', 'server']) assert.equal(key in state, false)
    assert.equal(fs.existsSync(path.join(tempDir, 'state.json')), false)

    // Former A-side actions are refused by the plugin host.
    for (const action of ['createClient', 'createClients', 'rotateClient', 'rotateClients', 'setClientRevoked', 'setClientsRevoked', 'deleteClient', 'deleteClients', 'saveProvider', 'deleteProvider', 'fetchModels', 'saveServer', 'setupAdminPassword', 'changeAdminPassword', 'revealClientKeys']) {
      const refused = await post(action, { name: 'x', id: 'x', password: 'whatever', adminPassword: 'whatever' })
      assert.equal(refused.status, 400, action)
      assert.match(refused.body.error, /已拆分到独立的/u)
      assert.equal(refused.body.state.scope, 'b-client')
    }
    assert.equal(editor.calls.insert.length, 0)
    assert.equal(fs.existsSync(path.join(tempDir, 'state.json')), false)

    // A connection key as issued by the standalone software connects this B machine.
    const accessKey = generateAccessKey()
    const connectionKey = buildConnectionKey({ apiBase: normalizeApiBase(origin), key: accessKey })
    let result = await post('connectRemote', { connectionKey })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.count, 2)
    assert.deepEqual(result.body.models, ['ce1/m1', 'ce1/m2'])
    assert.equal(editor.calls.insert.length, 1)
    assert.equal(editor.calls.insert[0].id, REMOTE_ROW_ID)
    assert.equal(editor.calls.insert[0].config.provider, REMOTE_ROUTE)
    assert.equal(editor.calls.insert[0].config.baseURL, `${origin}/v1`)
    assert.equal(JSON.stringify(editor.calls.insert[0]).includes(accessKey), false)
    assert.equal(credentials.values.get(REMOTE_KEY_REF), accessKey)
    assert.equal(seen.at(-1).auth, `Bearer ${accessKey}`)

    state = await getState()
    assert.equal(state.remote.connected, true)
    assert.equal(state.remote.url, `${origin}/v1`)
    assert.equal(state.remote.models.length, 2)
    const disk = JSON.parse(fs.readFileSync(path.join(tempDir, 'state.json'), 'utf8'))
    assert.deepEqual(Object.keys(disk).sort(), ['remote', 'version'])
    assert.equal(disk.remote.lastUrl, `${origin}/v1`)
    assert.equal(JSON.stringify(disk).includes(accessKey), false)

    // Default model is selected on the B-side provider row.
    result = await post('setDefaultModel', { model: 'ce1/m2' })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.deepEqual(defaultModel.saved, [{ provider: REMOTE_ROUTE, model: 'ce1/m2' }])

    // Refresh keeps the row in place.
    result = await post('refreshRemote', {})
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(editor.calls.editRow.length, 1)
    assert.equal(editor.calls.insert.length, 1)

    // Disconnect removes the provider row and credential.
    result = await post('disconnectRemote', {})
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(editor.rows.size, 0)
    assert.equal(credentials.values.has(REMOTE_KEY_REF), false)
    state = await getState()
    assert.equal(state.remote.connected, false)
  } finally {
    await close(app)
    await close(upstream)
    for (const dispose of disposers.reverse()) { try { dispose() } catch { /* ignore */ } }
    if (prev === undefined) delete process.env.DSH_API_SHARE_DATA_DIR
    else process.env.DSH_API_SHARE_DATA_DIR = prev
    try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})
