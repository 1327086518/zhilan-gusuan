import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const read = name => readFile(new URL(name, root), 'utf8')
const arrayLiteral = source => JSON.parse(source.replace(/'/g, '"'))

test('manifest targets the verified DSH 0.4 runtime and keeps its bundle wiring', async () => {
  const pkg = JSON.parse(await read('package.json'))
  assert.equal(pkg.name, 'dsh-zhilan-meter')
  assert.equal(pkg.version, '0.8.0')
  assert.equal(pkg.engines.dsh, '^0.4.0-rc.1')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.deepEqual(pkg.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-locale',
  ])
})

test('host and client inject names DSH 0.4 service keys without legacy dotted aliases', async () => {
  const host = await read('index.js')
  const client = await read('client.js')
  const hostInject = host.match(/export const inject = (\[[^\]]+\])/)?.[1]
  const clientInject = client.match(/inject: (\[[^\]]+\])/)?.[1]
  assert.ok(hostInject, 'host inject list missing')
  assert.ok(clientInject, 'client inject list missing')
  const hostKeys = arrayLiteral(hostInject)
  const clientKeys = arrayLiteral(clientInject)
  assert.deepEqual(hostKeys, ['sessionQuery', 'webServer'])
  assert.deepEqual(clientKeys, ['slots', 'locale'])
  for (const key of [...hostKeys, ...clientKeys]) {
    assert.equal(key.includes('.'), false, `legacy associated key: ${key}`)
  }
  assert.ok(client.includes("name: 'conversation.composer.dock'"))
})
