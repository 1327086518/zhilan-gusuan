import test from 'node:test'
import assert from 'node:assert/strict'

import { cleanDisplayName, resolveConfiguredModelName } from '../lib/provider-name.js'

test('the metered provider keeps its own configured display name', () => {
  const providers = [
    { id: 'deepseek-account', name: 'DeepSeek' },
    { id: 'aliyun', name: 'Acme 网关' },
    { id: 'ollama', name: 'Local model' },
  ]
  assert.equal(resolveConfiguredModelName(providers, 'aliyun'), 'Acme 网关')
  assert.equal(resolveConfiguredModelName([...providers].reverse(), 'aliyun'), 'Acme 网关')
})

test('a different installation with another configured name gets that name automatically', () => {
  assert.equal(resolveConfiguredModelName([{ id: 'aliyun', name: '张三的模型' }], 'aliyun'), '张三的模型')
  assert.equal(resolveConfiguredModelName([{ id: 'aliyun', name: 'Student Gateway' }], 'aliyun'), 'Student Gateway')
  assert.notEqual(
    resolveConfiguredModelName([{ id: 'aliyun', name: '甲同学' }], 'aliyun'),
    resolveConfiguredModelName([{ id: 'aliyun', name: '乙同学' }], 'aliyun'),
  )
})

test('unset or blank labels fall back to the route id, and unknown routes to no name', () => {
  assert.equal(resolveConfiguredModelName([{ id: 'aliyun' }], 'aliyun'), 'aliyun')
  assert.equal(resolveConfiguredModelName([{ id: 'aliyun', name: '   ' }], 'aliyun'), 'aliyun')
  assert.equal(resolveConfiguredModelName([{ id: 'ollama', name: 'Local' }], 'aliyun'), '')
  assert.equal(resolveConfiguredModelName(null, 'aliyun'), '')
  assert.equal(resolveConfiguredModelName([{ id: 'aliyun', name: 'X' }], ''), '')
})

test('display labels are trimmed, single-line, normalized, and bounded', () => {
  assert.equal(cleanDisplayName('  我的\n\t模型  '), '我的 模型')
  assert.equal(cleanDisplayName('Cafe\u0301'), 'Café')
  assert.equal(cleanDisplayName('\u0000\u0007'), '')
  assert.equal(cleanDisplayName(undefined), '')
  assert.equal(cleanDisplayName(42), '')
  const long = '模'.repeat(100)
  const result = cleanDisplayName(long)
  assert.equal(Array.from(result).length, 64)
  assert.equal(result.endsWith('…'), true)
})
