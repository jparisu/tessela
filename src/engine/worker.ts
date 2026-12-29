import { Pipeline, type Stop, type Target } from './pipeline'
import type { RGBA } from './prepare'
import type { Frozen, Keeps, Params, Project, Result } from './types'

export type Request =
  | { id: number; type: 'image'; image: RGBA }
  | { id: number; type: 'run'; project: Project; preview: boolean; draft: boolean; stop?: Stop }
  | { id: number; type: 'preview'; params: Params }
  | { id: number; type: 'freeze'; project: Project; what: Target; as: string; keeps?: Keeps; stop?: Stop }
export type Reply = { id: number; ok: true; result?: Result; preview?: RGBA; frozen?: Frozen | null } | { id: number; ok: false; error: string }

const pipeline = new Pipeline()
/** Smaller working copy used while a slider moves, with its own cache */
const draft = new Pipeline()
export const DRAFT_SIZE = 560

self.onmessage = (e: MessageEvent<Request>) => {
  const m = e.data
  let reply: Reply
  try {
    if (m.type === 'image') {
      pipeline.setImage(m.image); draft.setImage(m.image)
      reply = { id: m.id, ok: true }
    } else if (m.type === 'preview') reply = { id: m.id, ok: true, preview: draft.prepared(m.params) }
    else if (m.type === 'freeze') reply = { id: m.id, ok: true, frozen: pipeline.freeze(m.project, m.what, m.as, m.keeps, m.stop) }
    else {
      const pl = m.draft ? draft : pipeline
      const project = m.draft ? { ...m.project, params: { ...m.project.params, resolution: Math.min(DRAFT_SIZE, m.project.params.resolution) } } : m.project
      const result = pl.run(project, m.stop)
      reply = { id: m.id, ok: true, result, preview: m.preview ? pl.prepared(project.params) : undefined }
    }
  } catch (err) {
    reply = { id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  // Copied, not transferred: the pipeline keeps its buffers for the next run
  ;(self as unknown as Worker).postMessage(reply)
}
