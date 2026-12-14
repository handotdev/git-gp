// One object per username and UTC day. An ETag is a compare-and-swap token, never
// a client-supplied time. Read through to origin on every attempt.
import { get, put, BlobPreconditionFailedError } from '@vercel/blob'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'

// A compressed GET can prefix the object ETag with W/. Conditional Blob
// writes compare the original quoted version returned by HEAD. Keep the
// version paired with these bytes instead of issuing a racy second lookup.
export function objectTag(header) {
  return header.startsWith('W/"') ? header.slice(2) : header
}

export const blobStore = {
  async read(path) {
    const result = await get(path, {
      access: 'private',
      useCache: false,
      abortSignal: AbortSignal.timeout(4600),
    })
    if (!result) return null
    if (result.statusCode !== 200 || !result.blob.etag) throw Error('Invalid storage response.')
    return { value: await new Response(result.stream).json(), etag: objectTag(result.blob.etag) }
  },
  async write(path, value, etag) {
    try {
      await put(path, JSON.stringify(value), {
        access: 'private',
        addRandomSuffix: false,
        contentType: 'application/json',
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
        abortSignal: AbortSignal.timeout(6000),
      })
      return true
    } catch (e) {
      if (
        e instanceof BlobPreconditionFailedError ||
        (!etag && /already exists|allowOverwrite/i.test(e.message))
      )
        return false
      throw e
    }
  },
}

// Single-process npm start/dev. Compare and rename in one synchronous
// turn so concurrent HTTP requests cannot both replace the same version.
export function localStore(dir = '.work/records') {
  function read(key) {
    try {
      const raw = readFileSync(join(dir, key), 'utf8')
      return { value: JSON.parse(raw), etag: createHash('sha256').update(raw).digest('hex') }
    } catch (e) {
      if (e.code === 'ENOENT') return null
      throw e
    }
  }
  return {
    read,
    write(key, value, etag) {
      if (read(key)?.etag !== etag) return false
      mkdirSync(dir, { recursive: true })
      const tmp = join(dir, randomUUID() + '.tmp')
      writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
      renameSync(tmp, join(dir, key))
      return true
    },
  }
}
