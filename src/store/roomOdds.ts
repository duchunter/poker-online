'use client'

// Your win chance at a multiplayer table: hidden unless switched on from the
// browser console. Kept apart from the profile's "Show odds" setting (which
// still governs single-player) and from the synced profile, so it needs no
// migration and never travels to another device. Remembered in this browser.
//
//   pip.showOdds()   // show it at multiplayer tables
//   pip.hideOdds()   // hide it again (the default)

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface RoomOddsStore {
  show: boolean
  setShow: (show: boolean) => void
}

export const useRoomOdds = create<RoomOddsStore>()(
  persist(
    (set) => ({
      show: false,
      setShow: (show) => set({ show }),
    }),
    { name: 'pip.roomOdds' },
  ),
)

interface PipConsole {
  showOdds: () => string
  hideOdds: () => string
}

declare global {
  interface Window {
    pip?: Partial<PipConsole>
  }
}

// Put `pip.showOdds()` / `pip.hideOdds()` on `window` as soon as a multiplayer
// table's code loads, so the commands are there before you sit down.
if (typeof window !== 'undefined') {
  const set = (show: boolean) => {
    useRoomOdds.getState().setShow(show)
    return show ? 'Odds shown at multiplayer tables.' : 'Odds hidden at multiplayer tables.'
  }
  window.pip = {
    ...window.pip,
    showOdds: () => set(true),
    hideOdds: () => set(false),
  }
}
