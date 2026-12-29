import { isLocal } from '../../../core/data/mode'
import * as local from '../../../core/data/local/api'

export type { BatchInput, BatchSummary } from '../../../core/data/local/batches'

// The phone version only: the server's tables have no column for a batch yet, so there it has none to show.
const notOnServer = async (): Promise<never> => { throw new Error('Not available in the server version') }
export const createBatch = isLocal() ? local.createBatch : notOnServer
export const previewBatch = isLocal() ? local.previewBatch : notOnServer
export const getBatches = isLocal() ? local.getBatches : async () => []
export const createMixedBatch = isLocal() ? local.createMixedBatch : notOnServer
