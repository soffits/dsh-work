import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PUBLISH_REFUSAL, addedMatches, compilePatterns, publishGuard, publishes } from '../../src/core/gate.js'

test('a worker\'s shell refuses the ordinary ways of publishing and nothing else', () => {
  for (const command of ['git push', 'git -C repo push origin main', 'cd x && git push --force', 'npm publish', 'pnpm publish --access public', 'gh pr create --fill', 'gh release create v1', 'uv publish', 'twine upload dist/*']) assert.ok(publishes(command), command)
  for (const command of ['git status', 'git commit -m "push the button"', 'npm test', 'gh pr view 3', 'echo publish', 'git log --grep=pushed', 'git stash']) assert.ok(!publishes(command), command)
  assert.equal(publishGuard({ name: 'bash', arguments: { command: 'git push' } }), PUBLISH_REFUSAL)
  assert.equal(publishGuard({ name: 'bash', arguments: { command: 'git status' } }), undefined)
  assert.equal(publishGuard({ name: 'write', arguments: { content: 'git push' } }), undefined)
  assert.equal(publishGuard({ name: 'bash', arguments: undefined }), undefined)
})

test('the scan reads only added lines and names the files they are in', () => {
  const patterns = compilePatterns('# names\nacme-internal\n\n\\bsecret-\\d+\n')
  assert.equal(patterns.length, 2)
  const diff = ['diff --git a/a.txt b/a.txt', '--- a/a.txt', '+++ b/a.txt', '@@ -1 +1 @@', '-acme-internal was here', '+nothing', 'diff --git a/b.txt b/b.txt', '--- a/b.txt', '+++ b/b.txt', '@@ -0,0 +1,2 @@', '+see secret-42', '+and acme-internal', 'diff --git a/c.txt b/c.txt', '--- a/c.txt', '+++ /dev/null', '@@ -1 +0,0 @@', '-secret-7'].join('\n')
  assert.deepEqual(addedMatches(diff, patterns), ['b.txt'])
})
