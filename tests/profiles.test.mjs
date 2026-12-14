import assert from 'node:assert/strict'
import test from 'node:test'
import { githubOwner, profileName, racePath, userName } from '../src/conditions.ts'
import { handleOK } from '../src/calendar.ts'

test('pasting a GitHub URL keeps only the owner, including on links to files or repositories', () => {
  const longest = 'a'.repeat(39)
  for (const [input, name] of [
    [' https://github.com/Handotdev/ ', 'Handotdev'],
    ['HTTP://WWW.GITHUB.COM/e-42/git-gp/issues/305?view=1#comment-8', 'e-42'],
    ['github.com/Hello-World?tab=repositories', 'Hello-World'],
    ['https://github.com/%6fctocat#top', 'octocat'],
    ['https://www.github.com/' + longest + '/repo/tree/main/' + 'folder/'.repeat(400), longest],
    ['https://github.com/orgs/firefly/repositories', 'firefly'],
    ['https://github.com/users/One/projects/3', 'One'],
  ]) {
    assert.equal(githubOwner(input), name)
    assert.equal(userName(input), name)
  }
  assert.equal(userName('  @Orbit-22  '), 'Orbit-22')
  assert.equal(userName('Pilot'), 'Pilot')
})

test('non-GitHub URLs and invalid owners never become a username', () => {
  for (const input of [
    'https://github.com.evil.example/pilot',
    'https://other.example/github.com/pilot',
    'https://github.com@other.example/pilot',
    'https://github.com/',
    'https://github.com//repo',
    'https://github.com/%2Fpilot',
    'https://github.com/%%%',
    'https://github.com/end-',
    'github.com/a--b/hello',
    'github.com/' + 'a'.repeat(40),
    'https://github.com/orgs/',
    'mailto:github.com/user',
    'https://gitlab.com/pilot',
  ]) {
    assert.equal(githubOwner(input), undefined)
    assert(!handleOK(userName(input)))
  }
})

test('profile routes share one canonical path and preserve night mode and frozen challenges', () => {
  assert.equal(profileName('/User-12/'), 'user-12')
  assert.equal(profileName('/1'), '1')
  assert.equal(profileName('/' + 'z'.repeat(39)), 'z'.repeat(39))
  for (const input of [
    '/',
    '/x--y',
    '/name-',
    '/@someone',
    '//other',
    '/a/b',
    '/api/record',
    '/icon.svg',
    '/' + 'x'.repeat(40),
  ]) {
    assert.equal(profileName(input), undefined)
  }
  assert.equal(racePath('/user-12', true), '/user-12?night=1')
  assert.equal(racePath('/user-12', false), '/user-12')
  assert.equal(racePath('#gp=random', true), '/?night=1#gp=random')
  assert.equal(racePath('?example=1', true), '/?night=1&example=1')
})
