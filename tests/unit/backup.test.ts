import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { pack, safeName, unpack } from '../../src/backup/backup'
import { memoryMarkdown, roadmapMarkdown } from '../../src/backup/markdown'
import { sample } from './sample'

const data = sample()
const originals: Record<string, Uint8Array> = { 'f1f1f1-file': new Uint8Array([137, 80, 0, 255]), 'f2f2f2-file': new Uint8Array([1, 2, 3]) }
const readBytes = async (id: string) => (originals[id]?.slice().buffer as ArrayBuffer) ?? null
const zipOf = async (missing = false) => (await pack(data, missing ? async () => null : readBytes)).zip.arrayBuffer()
/** The same ZIP with one part replaced. */
async function tampered(path: string, change: (old: string) => string | Uint8Array) {
  const zip = await JSZip.loadAsync(await zipOf())
  zip.file(path, change(await zip.file(path)!.async('string')))
  return zip.generateAsync({ type: 'arraybuffer' })
}

describe('backup and restore', () => {
  it('brings everything back, byte for byte, with new ids and the same links', async () => {
    const { data: back, bytes, damaged } = await unpack(await zipOf())
    expect(damaged).toEqual([])
    const allOld = [data.project, ...data.entries, ...data.files, ...data.phases, ...data.milestones, ...data.tasks].map((r) => r.id)
    const allNew = [back.project, ...back.entries, ...back.files, ...back.phases, ...back.milestones, ...back.tasks].map((r) => r.id)
    expect(allNew).toHaveLength(allOld.length)
    expect(allNew.filter((id) => allOld.includes(id))).toEqual([])
    expect(back.project.last_backup_at).toBeTruthy() // the ZIP it came from
    back.project.last_backup_at = null
    // Undo the new ids: apart from them, nothing may differ.
    let text = JSON.stringify(back)
    allNew.forEach((id, i) => { text = text.replaceAll(id, allOld[i]) })
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(data)))
    back.files.forEach((f, i) => expect(new Uint8Array(bytes.get(f.id)!)).toEqual(originals[data.files[i].id]))
  })
  it('keeps two files with the same name apart', async () => {
    const zip = await JSZip.loadAsync(await zipOf())
    expect(Object.keys(zip.files).filter((n) => /^files\/./.test(n))).toEqual(['files/001-chat-1.png', 'files/002-chat-1.png'])
  })
  it('reports originals that are damaged or missing, and restores the rest', async () => {
    const result = await unpack(await tampered('files/001-chat-1.png', () => new Uint8Array([9, 9, 9, 9])))
    expect(result.damaged).toEqual(['chat 1.png'])
    expect(result.data.entries).toHaveLength(3)
    expect((await pack(data, async () => null)).missing).toHaveLength(2)
    expect((await unpack(await zipOf(true))).damaged).toHaveLength(2)
  })
  it('refuses what is not a valid backup, with a reason', async () => {
    await expect(unpack(new TextEncoder().encode('hello').buffer as ArrayBuffer)).rejects.toThrow('not a readable ZIP')
    await expect(unpack(await new JSZip().file('a.txt', 'x').generateAsync({ type: 'arraybuffer' }))).rejects.toThrow('no project.json')
    await expect(unpack(await tampered('project.json', (s) => s.slice(0, 200)))).rejects.toThrow('damaged')
    await expect(unpack(await tampered('project.json', (s) => s.replace('"version": 2', '"version": 1')))).rejects.toThrow('full-stack prototype')
    await expect(unpack(await tampered('project.json', (s) => s.replace('"version": 2', '"version": 3')))).rejects.toThrow('newer version')
    await expect(unpack(await tampered('project.json', (s) => s.replace('"status": "upcoming"', '"status": "someday"')))).rejects.toThrow('damaged at')
  })
  it('makes safe file names without losing other scripts or the extension', () => {
    expect(safeName('../..\\evil?.pdf')).toBe('....evil.pdf')
    expect(safeName('नोट्स 1.pdf')).toBe('नोट्स-1.pdf')
  })
})

describe('Markdown', () => {
  it('lists memory with sources and files', () => {
    const text = memoryMarkdown(data)
    for (const part of ['# QEC study', '## Decisions', '### Write our own simulator', 'Based on: Tuesday call', 'Files: chat 1.png']) expect(text).toContain(part)
  })
  it('lists the roadmap with its tasks', () => {
    expect(roadmapMarkdown(data)).toContain('### Baseline (10 Jan 2027), upcoming, 0%\n\n- [ ] Read the paper')
  })
})
