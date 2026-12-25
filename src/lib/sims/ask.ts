// Asking for a simulation without stopping the page for it.
//
// A few hundred run-outs take tens of milliseconds at Hold'em and seconds at
// Omaha, and the moment they are wanted is the moment a card lands, with the
// table still shaking. So they run in a worker.
//
// One worker to each kind of question, holding one question: asking again drops
// the last, and stops it if it is still running, because a hand that has moved
// on has no use for the old answer.

import { answer, type Answers, type Question } from './answer'

type Kind = Question['kind']

export interface Asked<T> {
  /** The answer, or undefined while it is being worked out. */
  peek: () => T | undefined
  /** Called with the answer, at once if it is in. Never called if it is dropped. */
  whenIn: (listener: (value: T) => void) => void
}

/** Set once a worker has failed to start, so every later question skips trying. */
let broken = typeof Worker === 'undefined'
const workers: Partial<Record<Kind, { worker: Worker; busy: boolean }>> = {}

function workerFor(kind: Kind): Worker {
  const current = workers[kind]
  if (current && !current.busy) return current.worker
  current?.worker.terminate()
  const worker = new Worker(new URL('./sims.worker.ts', import.meta.url), { type: 'module' })
  workers[kind] = { worker, busy: false }
  return worker
}

export function ask<K extends Kind>(question: Extract<Question, { kind: K }>): Asked<Answers[K]> {
  const { kind } = question
  let value: Answers[K] | undefined
  const listeners: ((value: Answers[K]) => void)[] = []
  const settle = (result: Answers[K]) => {
    value = result
    for (const listener of listeners.splice(0)) listener(result)
  }
  // The page does the work after all, once it has drawn what it was drawing.
  const here = () => setTimeout(() => settle(answer(question) as Answers[K]), 0)

  if (broken) here()
  else {
    try {
      const worker = workerFor(kind)
      const slot = workers[kind]!
      slot.busy = true
      worker.onmessage = ({ data }: MessageEvent<Answers[K]>) => {
        slot.busy = false
        settle(data)
      }
      // Offline before the worker was ever fetched, or blocked.
      worker.onerror = () => {
        broken = true
        worker.terminate()
        delete workers[kind]
        here()
      }
      worker.postMessage(question)
    } catch {
      broken = true
      here()
    }
  }

  return {
    peek: () => value,
    whenIn: (listener) => {
      if (value === undefined) listeners.push(listener)
      else listener(value)
    },
  }
}
