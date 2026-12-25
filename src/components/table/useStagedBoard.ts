'use client'

// The staged board, fetched once a table is open. The effects, the figures and
// the animation library are not needed to draw the table, so it does not wait
// for them, and a player on the normal level never downloads them.

import { useEffect, useState } from 'react'
import type { StagedBoard } from './board/StagedBoard'

type Loaded = { Board: typeof StagedBoard } | 'failed' | null

let loaded: Loaded = null

export function useStagedBoard(wanted: boolean): Loaded {
  const [state, setState] = useState<Loaded>(loaded)
  useEffect(() => {
    if (!wanted || loaded) return
    let gone = false
    import('./board/StagedBoard').then(
      (module) => {
        loaded = { Board: module.StagedBoard }
        if (!gone) setState(loaded)
      },
      // Offline before it was ever fetched. Not kept, so the next table tries again.
      () => {
        if (!gone) setState('failed')
      },
    )
    return () => {
      gone = true
    }
  }, [wanted])
  return loaded ?? state
}
