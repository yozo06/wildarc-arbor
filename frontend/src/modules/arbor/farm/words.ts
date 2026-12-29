import type { Job, Work } from './beds'

// The words on the farm. The job screens, which whoever works the land uses, are in English and Hindi; the rest
// of Arbor is in English for now. Add a language by adding a column.

export type Lang = 'en' | 'hi'

const en = {
  other: 'हिन्दी', start: 'Start', later: 'Not today', then: 'Then', done: 'Done', skip: 'Leave it for now', undo: 'Undo', close: 'Back to the farm',
  ask: 'Is this plant alive?', alive: 'Alive', dead: 'Dead', unsure: 'Not sure', nextFew: 'Next {n} are alive', why: 'What happened?', back: 'Go back',
  counted: 'Counted', nextJob: 'Next job', water: 'How high is the water?', full: 'Full', half: 'Half', low: 'Low',
  dried_out: 'Dried out', waterlogged: 'Too much water', pest_or_disease: 'Pest or disease', animal: 'Animals', damaged: 'Cut or damaged', unknown: 'Not sure',
  clear: 'Nothing is waiting', clearSub: 'Go and enjoy the farm.',
  job_add: 'Add your first plants', job_place: 'Show where it stands', job_count: 'Count the plants', job_pond: 'Check the pond',
  job_cut: 'Cut down', job_trim: 'Trim', job_treat: 'Treat', job_replant: 'Replant',
  sub_add: 'Each planting becomes a bed on your land.', sub_pond: 'One look, one tap.', plants: '{n} plants', plant: '1 plant',
}
export type Word = keyof typeof en

const hi: Record<Word, string> = {
  other: 'English', start: 'शुरू करें', later: 'आज नहीं', then: 'फिर', done: 'हो गया', skip: 'अभी छोड़ें', undo: 'वापस लें', close: 'खेत पर वापस',
  ask: 'क्या यह पौधा ज़िंदा है?', alive: 'ज़िंदा', dead: 'मर गया', unsure: 'पता नहीं', nextFew: 'अगले {n} ज़िंदा हैं', why: 'क्या हुआ?', back: 'वापस',
  counted: 'गिनती पूरी', nextJob: 'अगला काम', water: 'पानी कितना है?', full: 'पूरा', half: 'आधा', low: 'कम',
  dried_out: 'सूख गया', waterlogged: 'ज़्यादा पानी', pest_or_disease: 'कीड़ा या बीमारी', animal: 'जानवर', damaged: 'कटा या टूटा', unknown: 'पता नहीं',
  clear: 'कोई काम बाकी नहीं', clearSub: 'अब आराम करें।',
  job_add: 'पहले पौधे जोड़ें', job_place: 'दिखाएँ यह कहाँ है', job_count: 'पौधे गिनें', job_pond: 'तालाब देखें',
  job_cut: 'काटें', job_trim: 'छाँटें', job_treat: 'इलाज करें', job_replant: 'फिर से लगाएँ',
  sub_add: 'हर रोपाई आपकी ज़मीन पर एक क्यारी बनती है।', sub_pond: 'देखें और एक बटन दबाएँ।', plants: '{n} पौधे', plant: '1 पौधा',
}

export const say = (lang: Lang, word: Word, n?: number): string => (lang === 'hi' ? hi : en)[word].replace('{n}', String(n ?? ''))

const howMany = (lang: Lang, n: number) => (n === 1 ? say(lang, 'plant') : say(lang, 'plants', n))
export const workWord = (lang: Lang, work: Work): string => say(lang, `job_${work}`)

export function jobTitle(lang: Lang, job: Job): string {
  return job.type === 'work' ? workWord(lang, job.work) : say(lang, `job_${job.type}`)
}

export function jobDetail(lang: Lang, job: Job): string {
  if (job.type === 'add') return say(lang, 'sub_add')
  if (job.type === 'pond') return say(lang, 'sub_pond')
  return job.type === 'work' ? howMany(lang, job.plants.length) : `${job.bed.name}, ${howMany(lang, job.plants.length)}`
}
