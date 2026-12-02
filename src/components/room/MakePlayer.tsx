'use client'

import { useState } from 'react'
import { AvatarEditor } from '@/components/profile/AvatarEditor'
import { AVATAR_BG_SWATCHES, freshSeed, type AvatarSpec } from '@/lib/avatar'
import { sound } from '@/lib/sound'
import { useProfile } from '@/store/profile'

const primaryButton =
  'flex w-full items-center justify-center rounded-2xl bg-primary py-4 text-base font-semibold text-primary-foreground transition enabled:hover:bg-primary/90 enabled:active:scale-[0.98] disabled:opacity-30'
const quietButton =
  '-mt-3 flex min-h-11 w-full items-center justify-center text-sm text-muted-foreground transition hover:text-foreground'

export function MakePlayer({ onSignIn }: { onSignIn: (() => void) | null }) {
  const createProfile = useProfile((s) => s.createProfile)
  const [spec, setSpec] = useState<AvatarSpec>(() => ({
    seed: freshSeed(),
    backgroundColor: AVATAR_BG_SWATCHES[1],
  }))
  const [name, setName] = useState('')

  const make = () => {
    if (!name.trim()) return
    sound.play('call')
    createProfile(name, spec)
  }

  return (
    <>
      <div className="w-full rounded-3xl border border-foreground/10 bg-foreground/[0.02] p-5">
        <p className="mb-4 font-semibold">Make your player</p>
        <AvatarEditor
          spec={spec}
          name={name}
          onSpecChange={setSpec}
          onNameChange={setName}
          onSubmit={make}
          avatarSize={96}
          compact
        />
      </div>
      <button type="button" onClick={make} disabled={!name.trim()} className={primaryButton}>
        Next
      </button>
      {onSignIn && (
        <button type="button" onClick={onSignIn} className={quietButton}>
          Already have an account? Sign in
        </button>
      )}
    </>
  )
}
