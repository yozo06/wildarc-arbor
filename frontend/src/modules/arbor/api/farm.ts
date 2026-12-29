import { isLocal } from '../../../core/data/mode'
import * as local from '../../../core/data/local/api'

export type { CountAnswer, CountUndo } from '../../../core/data/local/life'
export type { FarmView, Land, PondLevel, Spot } from '../../../core/data/local/farmView'

// The farm screen is part of the phone version only: the server has no counts, landmarks or batches to draw yet.
const notOnServer = async (): Promise<never> => { throw new Error('Not available in the server version') }
export const getFarmView = isLocal() ? local.getFarmView : notOnServer
export const placePlants = isLocal() ? local.placePlants : notOnServer
export const setLandmark = isLocal() ? local.setLandmark : notOnServer
export const checkPond = isLocal() ? local.checkPond : notOnServer
export const countPlants = isLocal() ? local.countPlants : notOnServer
export const undoCount = isLocal() ? local.undoCount : notOnServer
