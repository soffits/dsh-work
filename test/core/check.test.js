import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCheck, TIMED_OUT } from '../../src/core/check.js'

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'check-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('a check runs in its folder, and its output and exit code are kept', async (t) => {
  const dir = folder(t)
  const file = join(dir, 'out.txt')
  assert.equal(await runCheck({ dir, command: 'pwd; echo to-stderr >&2; exit 3', file, seconds: 10 }), 3)
  assert.equal(readFileSync(file, 'utf8'), `${dir}\nto-stderr\n`)
  assert.equal(await runCheck({ dir, command: 'true', file, seconds: 10 }), 0)
})

test('a check that runs out of time is killed with everything it started, while they still print', async (t) => {
  const dir = folder(t)
  const file = join(dir, 'out.txt')
  const faults = []
  const onFault = (error) => faults.push(error)
  process.on('uncaughtException', onFault)
  t.after(() => process.off('uncaughtException', onFault))
  const started = Date.now()
  const code = await runCheck({ dir, command: `(while :; do echo child; done) & echo $! > ${join(dir, 'pid')}; while :; do echo parent; done`, file, seconds: 1 })
  assert.equal(code, TIMED_OUT)
  assert.ok(Date.now() - started < 5000)
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.deepEqual(faults, [])
  const pid = Number(readFileSync(join(dir, 'pid'), 'utf8'))
  const state = existsSync(`/proc/${pid}/stat`) ? readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)[0] : 'gone'
  assert.ok(state === 'gone' || state === 'Z', `the child is ${state}`)
  assert.match(readFileSync(file, 'utf8'), /parent\n/)
})
