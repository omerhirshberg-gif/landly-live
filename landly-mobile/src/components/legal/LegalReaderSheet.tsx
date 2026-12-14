import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { consentPlainText } from '@shared/legal/consentText'
import { reachedEnd, type LegalStep } from '@shared/legal/scrollGate'
import AppText from '../AppText'
import Button from '../Button'
import DirectionalIcon from '../DirectionalIcon'
import LineIcon from '../LineIcon'
import Notice from '../Notice'
import { useModalSidePadding } from '../SheetSlot'
import { useLang } from '../../i18n/LangProvider'
import { colors } from '../../theme'
import PrivacyBody from './PrivacyBody'
import TermsBody from './TermsBody'

/** iOS reports a modal gone through onDismiss; if it ever doesn't, the next screen still opens. */
const DISMISS_FALLBACK_MS = 1200

// The scroll-gated legal reader shown at sign-up (web: components/legal/LegalReaderDialog.tsx): Terms, then the
// Privacy Policy, each unlocking its button at the end of the text. A React Native Modal, not SwipeSheet.
//
// `onAccept` runs on the tap. `onClosed` runs after an accepted sheet has left the screen: iOS silently refuses to
// present Apple's or Google's sheet, or the code sheet, while another modal is still going away.
export default function LegalReaderSheet({
  visible,
  initialStep = 'terms',
  acceptLabel,
  onAccept,
  onClosed,
  onClose,
}: {
  visible: boolean
  initialStep?: LegalStep
  acceptLabel: string
  onAccept: () => void
  onClosed?: () => void
  onClose: () => void
}) {
  const { t, isRtl } = useLang()
  const insets = useSafeAreaInsets()
  const sidePadding = useModalSidePadding()
  const accepted = useRef(false)
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closedRef = useRef(onClosed)
  useEffect(() => {
    closedRef.current = onClosed
  })

  const finishClose = useCallback(() => {
    clearTimeout(fallback.current)
    if (!accepted.current) return
    accepted.current = false
    closedRef.current?.()
  }, [])

  // Android and the web build have no onDismiss: the next tick is after the modal closed.
  useEffect(() => {
    if (visible || !accepted.current) return
    fallback.current = setTimeout(finishClose, Platform.OS === 'ios' ? DISMISS_FALLBACK_MS : 0)
    return () => clearTimeout(fallback.current)
  }, [visible, finishClose])

  const accept = () => {
    accepted.current = true
    onAccept()
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined}
      onRequestClose={onClose}
      onDismiss={finishClose}
    >
      <View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            direction: isRtl ? 'rtl' : 'ltr',
            // An iOS page sheet already sits below the status bar.
            paddingTop: Platform.OS === 'ios' ? 8 : insets.top,
            paddingBottom: insets.bottom,
            paddingLeft: sidePadding + insets.left,
            paddingRight: sidePadding + insets.right,
          },
        ]}
      >
        {/* Mounted per opening, so every reading starts at the first line with its button locked. */}
        {visible && <Reader initialStep={initialStep} acceptLabel={acceptLabel} onAccept={accept} onClose={onClose} t={t} />}
      </View>
    </Modal>
  )
}

function Reader({
  initialStep,
  acceptLabel,
  onAccept,
  onClose,
  t,
}: {
  initialStep: LegalStep
  acceptLabel: string
  onAccept: () => void
  onClose: () => void
  t: ReturnType<typeof useLang>['t']
}) {
  const [step, setStep] = useState<LegalStep>(initialStep)
  const first = step === 'terms'
  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <View style={styles.side}>
          {!first && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('onb_back')} onPress={() => setStep('terms')} hitSlop={8} style={styles.iconButton}>
              <DirectionalIcon name="arrowStart" size={22} color={colors.heading} />
            </Pressable>
          )}
        </View>
        <AppText style={styles.stepLabel}>{t('legal_reader_step').replace('{step}', first ? '1' : '2')}</AppText>
        <View style={[styles.side, styles.sideEnd]}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('settings_close')} onPress={onClose} hitSlop={8} style={styles.iconButton}>
            <LineIcon name="close" size={22} color={colors.heading} />
          </Pressable>
        </View>
      </View>
      <StepPage key={step} step={step} acceptLabel={acceptLabel} onNext={() => setStep('privacy')} onAccept={onAccept} />
    </View>
  )
}

/** One document and its button. */
function StepPage({ step, acceptLabel, onNext, onAccept }: { step: LegalStep; acceptLabel: string; onNext: () => void; onAccept: () => void }) {
  const { t, lang } = useLang()
  const scrollRef = useRef<ScrollView>(null)
  const size = useRef({ view: 0, content: 0, offset: 0 })
  const [read, setRead] = useState(false)
  // A second tap while the sheet is closing does nothing.
  const [done, setDone] = useState(false)
  const last = step === 'privacy'

  const check = () => {
    const { view, content, offset } = size.current
    if (!read && reachedEnd(view, content, offset)) {
      setRead(true)
      AccessibilityInfo.announceForAccessibility?.(t('legal_reader_unlocked'))
    }
  }

  return (
    <View style={styles.flex}>
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}
        scrollEventThrottle={32}
        onLayout={(e) => {
          size.current.view = e.nativeEvent.layout.height
          check()
        }}
        onContentSizeChange={(_, height) => {
          size.current.content = height
          check()
        }}
        onScroll={(e) => {
          size.current.offset = e.nativeEvent.contentOffset.y
          check()
        }}
      >
        {step === 'terms' ? (
          <TermsBody />
        ) : (
          <>
            {lang !== 'en' && (
              <View style={styles.notice}>
                <Notice message={t('legal_translation_notice')} tone="info" />
              </View>
            )}
            <PrivacyBody onJump={(y) => scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: true })} />
          </>
        )}
      </ScrollView>
      <View style={styles.footer}>
        {/* What the last button agrees to, the age confirmation included. */}
        {last && (
          <AppText style={styles.statement} maxFontSizeMultiplier={1.6}>
            {consentPlainText(t('signup_terms_agree'), { terms: t('legal_terms_link'), privacy: t('legal_privacy_link') })}
          </AppText>
        )}
        {!read && (
          <AppText style={styles.hint} maxFontSizeMultiplier={1.6}>{t('legal_reader_hint')}</AppText>
        )}
        <Button
          label={last ? acceptLabel : t('legal_reader_next')}
          disabled={!read || done}
          onPress={() => {
            if (!last) return onNext()
            setDone(true)
            onAccept()
          }}
          large
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.white },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  side: { width: 44, alignItems: 'flex-start' },
  sideEnd: { alignItems: 'flex-end' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepLabel: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '700', color: colors.textMuted },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28 },
  notice: { marginBottom: 16 },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border },
  statement: { fontSize: 13, lineHeight: 19, color: colors.body, textAlign: 'center' },
  hint: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },
})
