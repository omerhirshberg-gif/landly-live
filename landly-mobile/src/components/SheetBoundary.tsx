import { Component, type ReactNode } from 'react'

// Around the body of a bottom sheet: a render error inside the sheet (a malformed offer, a bad translation) is caught here and the sheet is
// dismissed, instead of reaching React Native's fatal handler, which ends the app in a release build. The page underneath stays usable.
export default class SheetBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    if (__DEV__) console.warn('A sheet failed to render and was closed:', error)
    this.props.onError()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
