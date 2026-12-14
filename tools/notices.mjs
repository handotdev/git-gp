import { readFileSync, writeFileSync } from 'node:fs'
const deps = JSON.parse(readFileSync('package.json')).dependencies
const blocks = [
  'git.gp   /   Libraries and typefaces\n\nThree.js renders the city. fflate compresses replay links. ws runs the room relay. The fonts are distributed locally. Mediabunny packages video in the optional film studio.',
]
for (const name of Object.keys(deps).sort()) {
  const root = 'node_modules/' + name + '/'
  const { version, license } = JSON.parse(readFileSync(root + 'package.json'))
  const info = [name + ' ' + version + '   /   ' + license]
  if (name === 'mediabunny') {
    info.push(
      'Mediabunny by Vanilagy. The unmodified library is available in source form under MPL 2.0 at https://registry.npmjs.org/mediabunny/-/mediabunny-' +
        version +
        '.tgz (see package/src/).',
    )
  }
  info.push(readFileSync(root + (name === '@vercel/blob' ? 'license.md' : 'LICENSE'), 'utf8').trim())
  blocks.push(info.join('\n\n'))
}
writeFileSync('public/credits.txt', blocks.join('\n\n' + '-'.repeat(72) + '\n\n') + '\n')
