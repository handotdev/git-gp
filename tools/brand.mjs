import { writeFileSync } from 'node:fs'
import { favicon } from '../src/identity.ts'
writeFileSync('public/icon.svg', favicon + '\n')
