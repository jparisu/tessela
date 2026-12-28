import { fromZip, toZip } from '../export/writers'
import { readProject, type SavedProject } from '../engine/project'

/** A project as one file: a ZIP with the settings and changes as text, and the original image untouched. */
export async function packProject(p: SavedProject, image: Blob): Promise<Blob> {
  return new Blob([toZip([{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(p)) }, { name: p.image.file, data: new Uint8Array(await image.arrayBuffer()) }])], { type: 'application/octet-stream' })
}
export async function unpackProject(file: Blob): Promise<{ saved: SavedProject; image: Blob }> {
  const files = await fromZip(new Uint8Array(await file.arrayBuffer())), json = files.get('project.json')
  if (!json) throw new Error('This file is not a Tessela project.')
  let data: unknown
  try { data = JSON.parse(new TextDecoder().decode(json)) } catch { throw new Error('This project file is incomplete or damaged.') }
  const saved = readProject(data), image = files.get(saved.image.file)
  if (!image) throw new Error('The picture is missing from this project file.')
  return { saved, image: new Blob([image], { type: saved.image.type }) }
}
export async function isProject(file: File): Promise<boolean> {
  if (/\.tessela$/i.test(file.name)) return true
  const [a, b, c, d] = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  return a === 0x50 && b === 0x4b && c === 3 && d === 4
}

// ---- Projects kept in this browser, so that closing the page loses nothing

export interface Kept { id: string; name: string; when: number; thumb: string; saved: SavedProject }

let opening: Promise<IDBDatabase> | null = null
const database = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('tessela', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('images') }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => { opening = null; no(r.error) }
}))
async function use<T>(stores: ('projects' | 'images')[], mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const t = (await database()).transaction(stores, mode), r = work(t)
  return new Promise((ok, no) => { t.oncomplete = () => ok(r ? r.result : undefined); t.onerror = t.onabort = () => no(t.error ?? new Error('Storage failed')) })
}
/** The image is only written the first time: it never changes */
export const keep = (k: Kept, image: Blob | null) => use(image ? ['projects', 'images'] : ['projects'], 'readwrite', (t) => { t.objectStore('projects').put(k); if (image) t.objectStore('images').put(image, k.id) })
export const forget = (id: string) => use(['projects', 'images'], 'readwrite', (t) => { t.objectStore('projects').delete(id); t.objectStore('images').delete(id) })
export const kept = async (): Promise<Kept[]> => ((await use(['projects'], 'readonly', (t) => t.objectStore('projects').getAll() as IDBRequest<Kept[]>)) ?? []).sort((a, b) => b.when - a.when)
export const imageOf = (id: string) => use(['images'], 'readonly', (t) => t.objectStore('images').get(id) as IDBRequest<Blob | undefined>)
