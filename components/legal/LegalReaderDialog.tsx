'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { consentPlainText } from '@/lib/legal/consentText'
import { reachedEnd, type LegalStep } from '@/lib/legal/scrollGate'
import PrivacyPolicy from './PrivacyPolicy'
import TermsContent from './TermsContent'

type Props = {
  initialStep?: LegalStep
  acceptLabel: string
  /** Runs inside the tap, so a Google or Apple popup opened here isn't blocked. */
  onAccept: () => void
  onClose: () => void
}

// The scroll-gated legal reader shown at sign-up (app: landly-mobile/src/components/legal/LegalReaderSheet.tsx): the
// Terms, then the Privacy Policy, each unlocking its button at the end of the text. A modal <dialog>: the browser
// keeps focus inside and leaves the page inert. A bottom sheet on phones, a centred dialog from `sm`. Render it only
// while it should be open.
export default function LegalReaderDialog({ initialStep = 'terms', acceptLabel, onAccept, onClose }: Props) {
  const { t, isRtl } = useLang()
  const ref = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<LegalStep>(initialStep)
  const first = step === 'terms'
  const stepLabel = t('legal_reader_step').replace('{step}', first ? '1' : '2')

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.documentElement.style.overflow = overflow
      // Closing while attached hands focus back to whatever opened it.
      dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      dir={isRtl ? 'rtl' : 'ltr'}
      aria-label={`${t(first ? 'nav_terms_link' : 'nav_privacy_link')}, ${stepLabel}`}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      // A browser that closes it anyway (a repeated Escape) still tells the form.
      onClose={() => {
        if (!ref.current?.open) onClose()
      }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 h-[92dvh] max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-3xl border-0 bg-white p-0 text-start shadow-2xl open:flex backdrop:bg-slate-900/50 sm:inset-0 sm:m-auto sm:h-[min(85dvh,760px)] sm:w-[min(92vw,42rem)] sm:rounded-3xl"
    >
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-slate-100 px-3">
        <div className="w-11">
          {!first && (
            <button type="button" onClick={() => setStep('terms')} aria-label={t('onb_back')} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
              <ArrowLeft aria-hidden="true" className="h-5 w-5 rtl:-scale-x-100" strokeWidth={2} />
            </button>
          )}
        </div>
        <p className="flex-1 text-center text-sm font-bold text-slate-600">{stepLabel}</p>
        <button type="button" onClick={onClose} aria-label={t('settings_close')} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
          <X aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
        </button>
      </div>
      <StepPage key={step} step={step} acceptLabel={acceptLabel} onNext={() => setStep('privacy')} onAccept={onAccept} />
    </dialog>
  )
}

/** One document and its button. */
function StepPage({ step, acceptLabel, onNext, onAccept }: { step: LegalStep; acceptLabel: string; onNext: () => void; onAccept: () => void }) {
  const { t, lang } = useLang()
  const region = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const hintId = useId()
  const [read, setRead] = useState(false)
  const last = step === 'privacy'

  const check = () => {
    const el = region.current
    if (el && reachedEnd(el.clientHeight, el.scrollHeight, el.scrollTop)) setRead(true)
  }

  // Focus on the text, so PageDown, End, space and the arrows scroll it at once. Text that fits unlocks on layout.
  useEffect(() => {
    region.current?.focus({ preventScroll: true })
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    if (region.current) observer.observe(region.current)
    if (content.current) observer.observe(content.current)
    return () => observer.disconnect()
  }, [])

  // Links must not leave the half-filled form: in-text anchors scroll here, everything else opens a new tab.
  const keepHere = (e: MouseEvent) => {
    const anchor = (e.target as Element).closest('a')
    const href = anchor?.getAttribute('href')
    if (!anchor || !href) return
    if (href.startsWith('#')) {
      e.preventDefault()
      region.current?.querySelector(`[id="${href.slice(1)}"]`)?.scrollIntoView({ block: 'start' })
    } else {
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
    }
  }

  return (
    <>
      <div
        ref={region}
        tabIndex={0}
        role="region"
        aria-label={t(last ? 'nav_privacy_link' : 'nav_terms_link')}
        onScroll={check}
        onClickCapture={keepHere}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40 sm:px-8"
      >
        <div ref={content}>{step === 'terms' ? <TermsContent /> : <PrivacyPolicy lang={lang} />}</div>
      </div>
      <div className="shrink-0 space-y-2 border-t border-slate-200 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-4">
        {/* What the last button agrees to, the age confirmation included. */}
        {last && (
          <p className="text-center text-meta text-slate-600">
            {consentPlainText(t('signup_terms_agree'), { terms: t('legal_terms_link'), privacy: t('legal_privacy_link') })}
          </p>
        )}
        <p id={hintId} role="status" className={read ? 'sr-only' : 'text-center text-meta text-slate-600'}>
          {t(read ? 'legal_reader_unlocked' : 'legal_reader_hint')}
        </p>
        {/* aria-disabled, not disabled: it stays focusable, so the hint can be heard. */}
        <button
          type="button"
          aria-disabled={!read}
          aria-describedby={read ? undefined : hintId}
          onClick={() => {
            if (!read) return
            if (last) onAccept()
            else onNext()
          }}
          className={`flex min-h-[52px] w-full items-center justify-center rounded-[14px] px-5 text-title font-extrabold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-2 ${
            read ? 'cursor-pointer bg-brand text-white hover:bg-brandDark' : 'cursor-not-allowed bg-slate-200 text-slate-600'
          }`}
        >
          {last ? acceptLabel : t('legal_reader_next')}
        </button>
      </div>
    </>
  )
}
