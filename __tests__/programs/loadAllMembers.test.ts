import { describe, expect, it } from 'vitest'
import { loadAllMembers } from '@/components/programs/loadAllMembers'

const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${from + i}` }))

function pages(...list: Array<{ id: string }[] | Error>) {
  const urls: string[] = []
  const getJson = async (url: string) => {
    urls.push(url)
    const page = list[urls.length - 1]
    if (page instanceof Error) throw page
    return { data: page }
  }
  return { urls, getJson }
}

describe('assign members list', () => {
  it('reads pages of 500 until a short one, without duplicates', async () => {
    const { urls, getJson } = pages(rows(0, 500), rows(499, 500), rows(999, 3))
    const all = await loadAllMembers(getJson, () => false)
    expect(all).toHaveLength(1002)
    expect(urls).toEqual([0, 500, 1000].map(o => `/api/members?limit=500&offset=${o}`))
  })
  it('a failed page fails the whole load', async () => {
    const { getJson } = pages(rows(0, 500), new Error('HTTP 500'))
    await expect(loadAllMembers(getJson, () => false)).rejects.toThrow('HTTP 500')
  })
  it('stops asking once the dialog is closed', async () => {
    const { urls, getJson } = pages(rows(0, 500), rows(500, 500))
    await loadAllMembers(getJson, () => urls.length >= 1)
    expect(urls).toHaveLength(1)
  })
})
