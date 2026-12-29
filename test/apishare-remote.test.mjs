import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { generateAccessKey } from '../lib/keys.js'
import {
  REMOTE_KEY_REF, REMOTE_PLUGIN_NAME, REMOTE_ROUTE, REMOTE_ROW_ID, applyRemote, buildRemoteRowConfig,
  fetchModelsFromEndpoint, fetchUpstreamModels, modelsFromListing, remoteRowView, removeRemote, resolveRemoteKey,
} from '../lib/remote.js'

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

function listen(server, port = 0, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(server.address()))
  })
}

test('model listings normalize standard OpenAI and API Share capability hints', () => {
  const fromHub = modelsFromListing({
    object: 'list',
    data: [
      { id: 'acme/m1', name: 'Acme · m1', context_window: 128000, max_tokens: 8192, input: ['text', 'image'], reasoning: true },
      { id: 'acme/m2', name: 'Acme · m2' },
      { id: 'acme/m1', name: 'duplicate ignored' },
    ],
  })
  assert.deepEqual(fromHub, [
    { id: 'acme/m1', name: 'Acme · m1', contextWindow: 128000, maxTokens: 8192, input: ['text', 'image'], reasoning: true },
    { id: 'acme/m2', name: 'Acme · m2' },
  ])

  const fromGoogle = modelsFromListing({
    models: [
      { name: 'models/gemini-x', displayName: 'Gemini X', inputTokenLimit: 200000, outputTokenLimit: 16384 },
      { id: 'plain', object: 'model' },
    ],
  })
  assert.deepEqual(fromGoogle, [
    { id: 'gemini-x', name: 'Gemini X', contextWindow: 200000, maxTokens: 16384 },
    { id: 'plain', name: 'plain' },
  ])
  assert.deepEqual(modelsFromListing(['a', 'a', 'b']), [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }])
  assert.deepEqual(modelsFromListing(null), [])
})

test('provider row config is a valid pi-ai OpenAI-compatible route', () => {
  const config = buildRemoteRowConfig({
    apiBase: 'http://192.168.1.20:4320',
    models: [
      { id: 'acme/m1', name: 'Acme · m1', contextWindow: 128000, maxTokens: 8192, input: ['text', 'image', 'audio'], reasoning: true },
      { id: 'acme/m2', name: 'Acme · m2', reasoning: false },
    ],
  })
  assert.equal(config.provider, REMOTE_ROUTE)
  assert.equal(config.api, 'openai-completions')
  assert.equal(config.apiKeyEnv, REMOTE_KEY_REF)
  assert.equal(config.baseURL, 'http://192.168.1.20:4320/v1')
  assert.deepEqual(config.models, [
    { id: 'acme/m1', name: 'Acme · m1', contextWindow: 128000, maxTokens: 8192, input: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' } },
    { id: 'acme/m2', name: 'Acme · m2', reasoningEfforts: false },
  ])
  assert.throws(() => buildRemoteRowConfig({ apiBase: '', models: [{ id: 'x' }] }), /地址不能为空/u)
  assert.throws(() => buildRemoteRowConfig({ apiBase: 'http://127.0.0.1:1', models: [] }), /没有可接入的模型/u)
})

test('applyRemote inserts then edits the row and keeps the access key out of YAML', async () => {
  const editor = makeEditor()
  const credentials = makeCredentials()
  const key = generateAccessKey()
  const models = [{ id: 'acme/m1', name: 'Acme · m1', input: ['text'] }]

  const first = await applyRemote({ configEditor: editor, credentials, apiBase: 'http://127.0.0.1:4320', key, models })
  assert.equal(first.baseURL, 'http://127.0.0.1:4320/v1')
  assert.equal(editor.calls.insert.length, 1)
  assert.equal(editor.calls.insert[0].id, REMOTE_ROW_ID)
  assert.equal(editor.calls.insert[0].name, REMOTE_PLUGIN_NAME)
  assert.equal(editor.calls.insert[0].config.apiKeyEnv, REMOTE_KEY_REF)
  assert.equal(JSON.stringify(editor.calls.insert[0]).includes(key), false)
  assert.equal(credentials.values.get(REMOTE_KEY_REF), key)

  const view = remoteRowView(editor)
  assert.equal(view.connected, true)
  assert.equal(view.url, 'http://127.0.0.1:4320/v1')
  assert.equal(view.route, 'apishare')
  assert.deepEqual(view.models, [{ id: 'acme/m1', name: 'Acme · m1' }])

  const key2 = generateAccessKey()
  await applyRemote({ configEditor: editor, credentials, apiBase: 'http://127.0.0.1:4320', key: key2, models: [{ id: 'acme/m1' }, { id: 'acme/m2' }] })
  assert.equal(editor.calls.insert.length, 1)
  assert.equal(editor.calls.editRow.length, 1)
  assert.equal(editor.rows.size, 1)
  assert.equal(remoteRowView(editor).models.length, 2)
  assert.equal(await resolveRemoteKey(credentials), key2)

  const result = await removeRemote({ configEditor: editor, credentials })
  assert.equal(result.removed, true)
  assert.equal(editor.calls.remove[0], REMOTE_ROW_ID)
  assert.equal(remoteRowView(editor).connected, false)
  assert.equal(credentials.values.has(REMOTE_KEY_REF), false)
})

test('applyRemote fails before inserting when credentials cannot be written', async () => {
  const editor = makeEditor()
  const credentials = {
    async set() { throw new Error('disk full') },
    async resolve() { return undefined },
    async unset() {},
  }
  await assert.rejects(applyRemote({ configEditor: editor, credentials, apiBase: 'http://127.0.0.1:1', key: generateAccessKey(), models: [{ id: 'x' }] }), /disk full/u)
  assert.equal(editor.calls.insert.length, 0)
})

test('fetchModelsFromEndpoint handles success, auth errors and unreachable hosts', async () => {
  let mode = 'ok'
  const server = http.createServer((req, res) => {
    assert.equal(req.url, '/v1/models')
    if (mode === 'ok') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'p/m1', name: 'P · m1', input: ['text', 'image'] }] }))
    } else {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'bad key' } }))
    }
  })
  const addr = await listen(server)
  const apiBase = `http://127.0.0.1:${addr.port}/v1`
  try {
    const models = await fetchModelsFromEndpoint({ apiBase, key: 'dsas_test' })
    assert.deepEqual(models, [{ id: 'p/m1', name: 'P · m1', input: ['text', 'image'] }])
    mode = 'fail'
    await assert.rejects(fetchModelsFromEndpoint({ apiBase, key: 'dsas_test' }), /拒绝了访问 Key/u)
    await assert.rejects(fetchModelsFromEndpoint({ apiBase: 'http://127.0.0.1:1/v1', key: 'x' }), /无法连接/u)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('fetchUpstreamModels returns bare ids and respects timeout', async () => {
  const hanging = []
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'qwen4-max' }, { id: 'deepseek-v4' }] }))
    } else if (req.url.startsWith('/slow/')) {
      hanging.push(res)
    } else {
      res.writeHead(404); res.end('{}')
    }
  })
  const addr = await listen(server)
  const base = `http://127.0.0.1:${addr.port}`
  try {
    assert.deepEqual(await fetchUpstreamModels({ baseURL: `${base}/v1`, apiKey: 'sk-test' }), ['qwen4-max', 'deepseek-v4'])
    await assert.rejects(fetchModelsFromEndpoint({ apiBase: `${base}/slow/v1`, key: 'x', timeoutMs: 60, label: 'A 机' }), /没有在/u)
  } finally {
    for (const res of hanging) { try { res.destroy() } catch { /* ignore */ } }
    await new Promise(resolve => server.close(resolve))
  }
})
