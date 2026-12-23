import { expect, it } from 'vitest'
import { runAll } from '../../src/lib/supabase'

it('reads past the 1000-row limit of the API, once each', async () => {
  const table = Array.from({ length: 2300 }, (_, id) => ({ id }))
  const requests: [number, number][] = []
  const all = await runAll<{ id: number }>(async (from, to) => {
    requests.push([from, to])
    return { data: table.slice(from, to + 1), error: null }
  })
  expect(all).toEqual(table)
  expect(requests).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
})
