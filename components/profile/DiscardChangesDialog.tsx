'use client'

import { useEffect, useRef } from 'react'
import { useLang } from '@/lib/i18n/useLang'

// Edit profile's "Discard changes?" (the app uses the system alert). A native
// modal <dialog>: Esc keeps editing, and focus starts on "Keep editing".
export default function DiscardChangesDialog({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const { t } = useLang()
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="discard-title"
      aria-describedby="discard-body"
      className="otp-dialog !m-auto"
      onCancel={(e) => {
        e.preventDefault()
        onKeep()
      }}
    >
      <div className="p-6">
        <h2 id="discard-title" className="text-lg font-bold text-slate-900">{t('profile_discard_title')}</h2>
        <p id="discard-body" className="mt-1 text-sm text-slate-500">{t('profile_discard_body')}</p>
        <div className="mt-5 flex flex-col gap-2">
          <button type="button" autoFocus onClick={onKeep} className="ds-btn ds-btn-primary ds-btn-md w-full">
            {t('profile_discard_keep')}
          </button>
          <button type="button" onClick={onDiscard} className="tap-target w-full rounded-[12px] text-sm font-semibold text-red-600 transition-colors hover:bg-red-50">
            {t('profile_discard_confirm')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
