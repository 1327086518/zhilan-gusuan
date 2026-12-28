import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, SNAPSHOT_PATH } from '../index.js'

const usage = { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 50 }
const modelEvent = (seq, time) => ({
  type: 'assistant/message',
  seq,
  time,
  data: {
    usage,
    message: { source: { kind: 'model', provider: 'aliyun', model: 'qwen4-max' } },
  },
})

function harness() {
  const cleanups = []
  let onEvent
  let route
  let reads = 0
  let providerName = '我的自定义模型'
  const time = Date.parse('2026-12-28T05:00:00Z')
  const ctx = {
    llm: {
      listProviders: () => [
        { id: 'aliyun', name: providerName },
        { id: 'other-route', name: '其他人的模型' },
      ],
    },
    get(name) {
      return this[name]
    },
    effect(setup) {
      const cleanup = setup()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
    on(name, handler) {
      assert.equal(name, 'session/event')
      onEvent = handler
      return () => { onEvent = undefined }
    },
    webServer: {
      register(value) {
        route = value
        return () => { route = undefined }
      },
    },
    sessionQuery: {
      async listSessions() {
        return [{ header: { id: 'session-a' }, live: false, persisted: true }]
      },
      async readSession(id) {
        reads += 1
        assert.equal(id, 'session-a')
        return {
          session: { id: 'session-a' },
          inheritedEventCount: 0,
          events: [modelEvent(1, time)],
        }
      },
    },
  }
  apply(ctx, {})
  return {
    ctx,
    route: () => route,
    emit: (session, event) => onEvent?.(session, event),
    reads: () => reads,
    setProviderName: value => { providerName = value },
    dispose: () => { while (cleanups.length > 0) cleanups.pop()() },
  }
}

async function until(check, timeoutMs = 1000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for host initialization')
    await new Promise(resolve => setImmediate(resolve))
  }
}

test('host replays history once, exposes the authenticated route and folds live completions', async () => {
  const h = harness()
  await until(() => h.route() !== undefined)
  const route = h.route()
  assert.equal(route.kind, 'exact')
  assert.equal(route.path, SNAPSHOT_PATH)
  assert.equal(route.auth, undefined) // the web server's default is authenticated
  const read = async () => {
    const response = await route.resource(new Request(`http://127.0.0.1${SNAPSHOT_PATH}`))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }
  await until(() => h.reads() === 1)
  let report
  // Poll the route until the asynchronous replay marks the ledger ready.
  for (let i = 0; i < 100; i += 1) {
    report = await read()
    if (report.status === 'ready') break
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.equal(report.status, 'ready')
  assert.equal(report.diagnostics.trackedCalls, 1)
  assert.equal(report.diagnostics.sessionsLoaded, 1)
  assert.equal(report.provider, 'aliyun')
  assert.equal(report.configuredModelName, '我的自定义模型')

  // A rename in DSH's Models settings is visible on the next report without
  // restarting or rebuilding the plugin.
  h.setProviderName('改名后的模型')
  report = await read()
  assert.equal(report.configuredModelName, '改名后的模型')

  const next = modelEvent(2, Date.parse('2026-12-28T05:00:01Z'))
  h.emit({ header: { id: 'session-a' }, inheritedEventCount: 0 }, next)
  h.emit({ header: { id: 'session-a' }, inheritedEventCount: 0 }, next)
  report = await read()
  assert.equal(report.diagnostics.trackedCalls, 2)
  assert.equal(report.lifetime.calls, 2)
  assert.ok(report.lifetime.amount > 0)

  h.dispose()
  assert.equal(h.route(), undefined)
})
