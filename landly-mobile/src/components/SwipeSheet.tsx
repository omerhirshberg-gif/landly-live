import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  FlatList as RNFlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  type FlatListProps,
  type LayoutChangeEvent,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView, ScrollView as GestureScrollView, type GestureType } from 'react-native-gesture-handler'
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SCRIM_COLOR, useSheetBounds } from './SheetSlot'
import { useLang } from '../i18n/LangProvider'

// One bottom sheet for every search / browse / filter list in the app (chains, stores, categories, areas, filters,
// branch details, "Find your business" on a pass). It rises over a fading scrim and leaves the way iOS and Android
// system sheets do, so a member can drop it with a downward swipe as well as with the close button:
//
//  - The drag follows the finger one to one. Letting go past a third of the sheet, or with a quick flick, carries it
//    off the screen on the finger's own velocity; letting go earlier springs it back.
//  - The whole sheet is the grip, not only the handle. Over a scrolling list the sheet moves only while the list
//    sits at its top edge and the finger travels down, so a long list still scrolls with no fight; the top 56pt
//    (handle and title) always drags. Use SheetScrollView / SheetFlatList for the list so the sheet can see its offset.
//  - Tapping the scrim, the system back gesture (onRequestClose) and the close buttons all run the same exit.
//  - The sheet's `visible` going false plays the exit too and only then unmounts the Modal, so every closing path
//    looks the same. Reanimated snaps instead of animating under the OS's Reduce Motion setting.
//  - A Modal is its own layout root, so the language's direction is set again on the sheet, and the gesture root
//    that Android needs inside a Modal lives here.

const SPRING = { damping: 30, stiffness: 380, mass: 0.9 } as const
const EXIT_EASE = Easing.bezier(0.32, 0.72, 0, 1)
const GRIP_ZONE = 56
const SLOP = 8
const DISMISS_FRACTION = 0.3
const DISMISS_VELOCITY = 850

// A plain JS function for scheduleOnRN: passing `Keyboard.dismiss` itself makes Worklets try to copy the Keyboard object (a KeyboardImpl),
// which throws "Cannot copy value of type `KeyboardImpl`" -- a fatal that closed the app the moment a sheet was touched.
function dismissKeyboard() {
  Keyboard.dismiss()
}

interface SheetContextValue {
  scrollY: SharedValue<number>
  panRef: React.MutableRefObject<GestureType | undefined>
}
const SheetContext = createContext<SheetContextValue | null>(null)

export interface SwipeSheetProps {
  visible: boolean
  /** Ask the owner to hide the sheet: it should flip `visible` to false. */
  onClose: () => void
  /** Runs once the exit has played and the Modal is gone (for an owner that unmounts the sheet itself). */
  onExited?: () => void
  /** The system back gesture; defaults to onClose (a sheet with an inner step goes back one step instead). */
  onRequestClose?: () => void
  /** Accessible name of the scrim button. */
  scrimLabel: string
  /** The sheet's own look: colour, corners, maxHeight / height. The bottom inset and direction are added here. */
  style: StyleProp<ViewStyle>
  /** Extra bottom padding over the safe-area inset (8 by default). */
  bottomPadding?: number
  /** Lift the sheet over the keyboard (a sheet with a search field and a fixed height). */
  keyboardAvoiding?: boolean
  children: ReactNode
}

export default function SwipeSheet({
  visible,
  onClose,
  onExited,
  onRequestClose,
  scrimLabel,
  style,
  bottomPadding = 8,
  keyboardAvoiding,
  children,
}: SwipeSheetProps) {
  const { isRtl } = useLang()
  const insets = useSafeAreaInsets()
  const bounds = useSheetBounds()
  const { height: windowHeight } = useWindowDimensions()
  const [mounted, setMounted] = useState(visible)
  if (visible && !mounted) setMounted(true)

  const ty = useSharedValue(windowHeight)
  const sheetHeight = useSharedValue(windowHeight)
  const scrollY = useSharedValue(0)
  const panRef = useRef<GestureType | undefined>(undefined)
  const startX = useSharedValue(0)
  const startY = useSharedValue(0)
  const decided = useSharedValue(false)
  const fromGrip = useSharedValue(false)
  const dragging = useSharedValue(false)

  const finish = useCallback(() => {
    setMounted(false)
    onExited?.()
  }, [onExited])

  // Rise on show, leave on hide.
  useEffect(() => {
    if (!mounted) return
    if (visible) {
      scrollY.set(0)
      ty.set(withSpring(0, SPRING))
    } else {
      ty.set(withTiming(sheetHeight.get(), { duration: 240, easing: EXIT_EASE }, (done) => done && scheduleOnRN(finish)))
    }
  }, [visible, mounted, ty, sheetHeight, scrollY, finish])

  const onLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height
    if (h > 0) sheetHeight.set(h)
  }

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((e) => {
        const t = e.allTouches[0]
        if (!t) return
        startX.set(t.absoluteX)
        startY.set(t.absoluteY)
        fromGrip.set(t.y < GRIP_ZONE)
        decided.set(false)
      })
      .onTouchesMove((e, manager) => {
        const t = e.allTouches[0]
        if (!t || decided.get() || e.numberOfTouches > 1) return
        const dx = t.absoluteX - startX.get()
        const dy = t.absoluteY - startY.get()
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return
        decided.set(true)
        // Down and mostly vertical, with any list at its top edge (or the finger on the grip): the sheet takes the drag.
        if (dy > 0 && Math.abs(dy) > Math.abs(dx) && (fromGrip.get() || scrollY.get() <= 1)) manager.activate()
        else manager.fail()
      })
      .onStart(() => {
        dragging.set(true)
        scheduleOnRN(dismissKeyboard)
      })
      .onUpdate((e) => {
        const y = e.translationY
        // Up past the resting place the sheet resists, like a system sheet; down it follows the finger.
        ty.set(y >= 0 ? y : y / 6)
      })
      .onEnd((e) => {
        const h = sheetHeight.get()
        if (ty.get() > h * DISMISS_FRACTION || e.velocityY > DISMISS_VELOCITY) {
          const remaining = Math.max(0, h - ty.get())
          const speed = Math.max(e.velocityY, 900)
          const duration = Math.min(300, Math.max(140, (remaining / speed) * 1000))
          ty.set(withTiming(h, { duration, easing: Easing.out(Easing.cubic) }, (done) => done && scheduleOnRN(onClose)))
        } else {
          ty.set(withSpring(0, { ...SPRING, velocity: e.velocityY }))
        }
      })
      .onFinalize(() => {
        dragging.set(false)
      })
    // withRef only records the gesture for the lists' simultaneousHandlers; nothing reads it while rendering.
    // eslint-disable-next-line react-hooks/refs
    return pan.withRef(panRef)
  }, [ty, sheetHeight, scrollY, startX, startY, decided, fromGrip, dragging, onClose])

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: ty.get() }] }))
  const scrimStyle = useAnimatedStyle(() => ({ opacity: interpolate(ty.get(), [0, sheetHeight.get()], [1, 0], 'clamp') }))
  const ctx = useMemo(() => ({ scrollY, panRef }), [scrollY])

  if (!mounted) return null

  const sheet = (
    <GestureDetector gesture={gesture}>
      <Animated.View
        onLayout={onLayout}
        accessibilityViewIsModal
        style={[style, bounds, { paddingBottom: insets.bottom + bottomPadding, direction: isRtl ? 'rtl' : 'ltr' }, sheetStyle]}
      >
        <SheetContext.Provider value={ctx}>{children}</SheetContext.Provider>
      </Animated.View>
    </GestureDetector>
  )

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onRequestClose ?? onClose}>
      {/* A Modal is its own native root: gestures inside it need their own root view (Android). */}
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={scrimLabel} />
        </Animated.View>
        {keyboardAvoiding ? (
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.avoid} pointerEvents="box-none">
            {sheet}
          </KeyboardAvoidingView>
        ) : (
          sheet
        )}
      </GestureHandlerRootView>
    </Modal>
  )
}

// The vertical list inside a SwipeSheet: reports its offset so the sheet only takes a downward drag at the top edge,
// and runs beside the sheet's pan instead of against it. The bounce is off because the sheet is the elastic part.
export function SheetScrollView(props: ScrollViewProps) {
  const sheet = useContext(SheetContext)
  const { onScroll, ...rest } = props
  return (
    <GestureScrollView
      {...(sheet ? { bounces: false, overScrollMode: 'never' as const } : null)}
      scrollEventThrottle={16}
      {...rest}
      simultaneousHandlers={sheet?.panRef}
      onScroll={(e) => {
        sheet?.scrollY.set(e.nativeEvent.contentOffset.y)
        onScroll?.(e)
      }}
    />
  )
}

export function SheetFlatList<T>(props: FlatListProps<T>) {
  return <RNFlatList {...props} renderScrollComponent={(p) => <SheetScrollView {...p} />} />
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  avoid: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: SCRIM_COLOR },
})
