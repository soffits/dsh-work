import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const fixture = async name => new Set(JSON.parse(await readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')).exports)

test('every DSH primitive the page takes exists in the DSH it supports', async () => {
  const exported = await fixture('dsh-client-ui-primitives-0.2.2-rc.1.json')
  const [, list] = client.match(/const \{([^}]*)\} = require\('@deepseek-ai\/dsh-client-ui-primitives'\)/)
  const used = list.split(',').map(name => name.trim()).filter(Boolean)
  assert.ok(used.length > 5)
  assert.deepEqual(used.filter(name => !exported.has(name)), [])
})

test('every kit piece the page uses is one the kit provides', async () => {
  const provided = await fixture('dsh-ui-kit-0.3.0.json')
  const used = [...new Set([...client.matchAll(/\bkit\.([A-Za-z]+)\b/g)].map(match => match[1]))]
  assert.ok(used.length > 8)
  assert.deepEqual(used.filter(name => !provided.has(name)), [])
})

test('the page names no assistant and every word it asks for exists in every language', async () => {
  assert.doesNotMatch(client, /\b(?:Sakina|Claude)\b/)
  const keys = new Set([...client.matchAll(/\bt\('([a-z][\w.-]*)'/g)].map(match => match[1]))
  for (const prefix of ['column', 'status']) for (const key of [...keys]) if (key === prefix) keys.delete(key)
  for (const tag of ['en', 'fr', 'zh']) {
    const words = JSON.parse(await readFile(new URL(`../locale/${tag}.json`, import.meta.url), 'utf8')).ui
    assert.deepEqual([...keys].filter(key => !(key in words)), [], tag)
  }
})

test('every task state and post kind the core has is worded in every language', async () => {
  const { TASK_STATES, POST_KINDS } = await import('../src/core/ledger.js')
  const keys = [...TASK_STATES.flatMap(state => [`task.${state}`, `count.${state}`]), ...POST_KINDS.map(kind => `post.${kind}`)]
  for (const tag of ['en', 'fr', 'zh']) {
    const words = JSON.parse(await readFile(new URL(`../locale/${tag}.json`, import.meta.url), 'utf8')).ui
    assert.deepEqual(keys.filter(key => !(key in words)), [], tag)
  }
  const [, order] = client.match(/const TASK_ORDER = \[([^\]]*)\]/)
  assert.deepEqual(order.split(',').map(name => name.trim().replace(/'/g, '')).sort(), [...TASK_STATES].sort())
})

test('every step of a replay and every report state is worded in every language', async () => {
  const { STEP_KINDS } = await import('../src/graph.js')
  const { REPORT_STATES } = await import('../src/core/ledger.js')
  const keys = [...['said', 'saidTask', ...STEP_KINDS].map(kind => `step.${kind}`), ...REPORT_STATES.map(state => `report.${state}`)]
  for (const tag of ['en', 'fr', 'zh']) {
    const words = JSON.parse(await readFile(new URL(`../locale/${tag}.json`, import.meta.url), 'utf8')).ui
    assert.deepEqual(keys.filter(key => !(key in words)), [], tag)
  }
  const [, edges] = client.match(/const STEP_EDGE = \{([^}]*)\}/)
  assert.deepEqual(edges.split(',').map(pair => pair.split(':')[0].trim()).sort(), [...STEP_KINDS].sort())
})

test('every reason the core holds a task for is worded in every language', async () => {
  const sources = await Promise.all(['engine.js', 'worktrees.js'].map(name => readFile(new URL(`../src/core/${name}`, import.meta.url), 'utf8')))
  const written = [...new Set(sources.flatMap(text => [...text.matchAll(/(?:\bcode: |\bhold\()'([a-z]+)'/g)].map(match => match[1])))].sort()
  const [, known] = client.match(/const HOLD_CODES = \[([^\]]*)\]/)
  assert.deepEqual(known.split(',').map(name => name.trim().replace(/'/g, '')).sort(), written)
  for (const tag of ['en', 'fr', 'zh']) {
    const words = JSON.parse(await readFile(new URL(`../locale/${tag}.json`, import.meta.url), 'utf8')).ui
    assert.deepEqual(written.filter(code => !(`task.held.${code}` in words)), [], tag)
  }
})
