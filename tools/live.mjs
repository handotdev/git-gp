import { lookup } from '../server/calendar.mjs'
import { course, check } from '../src/course.ts'
import { drive } from './challenge.mjs'
for (const handle of process.argv.slice(2)) {
  try {
    const data = process.env.GP_URL
      ? await (await fetch(process.env.GP_URL + '/api/calendar?user=' + encodeURIComponent(handle))).json()
      : await lookup(handle)
    if (data.error) {
      console.log(handle, data.error)
      continue
    }
    const t = course(data)
    const { source, start } = data
    const { total, active, end } = t.cal
    console.log({
      handle,
      source,
      start,
      end,
      total,
      active,
      length: Math.round(t.length),
      valid: check(t).valid,
      time: drive(t).ms,
    })
  } catch (e) {
    console.error(e.code, e.message)
    process.exitCode = 1
  }
}
