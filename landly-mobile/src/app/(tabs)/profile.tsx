import { unregisterPushBeforeSignOut } from '../../lib/push/pushDevice'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { signOut, type User } from 'firebase/auth'
import type { CountryCode } from 'libphonenumber-js'
import { formatPhone, phoneToE164, splitPhone } from '@shared/auth/onboarding'
import { fullName, MAX_NAME_LENGTH, profileNameErrors, splitDisplayName, type NameFieldErrors } from '@shared/auth/names'
import { auth } from '@shared/firebase/config'
import { useAuth } from '@shared/firebase/useAuth'
import { invalidateMemberProfile, useMemberProfile } from '@shared/firebase/useMemberProfile'
import { confirmPhoneVerified, useLiveUserDocument } from '@shared/firebase/useLiveUserDocument'
import { updateUserName, updateUserProfileDetails, type UserDocument } from '@shared/firebase/users'
import { CONTACT_CHANGE_FAILED, cancelPendingChange, contactChangeErrorKey, requestPhoneChange, type ContactChangeResult } from '@shared/account/contactChange'
import type { OtpTarget } from '@shared/auth/otp'
import { otpCopyKeys, resolveOtpChannel } from '@shared/auth/otpChannel'
import { CUSTOMER_TYPES, MAX_PERSONA_NOTE_LENGTH, OTHER_CUSTOMER_TYPE, canonicalCustomerType, customerTypeLabel, isCustomerType } from '@shared/customerTypes'
import { isProfileDraftDirty, type EditDraft } from '@shared/profile/editDraft'
import { ISRAEL_REGIONS, ISRAEL_REGION_KEYS, isIsraelRegion, originLabel } from '@shared/profile/countryOfOrigin'
import AppText from '../../components/AppText'
import AvatarPicker from '../../components/AvatarPicker'
import Button from '../../components/Button'
import ChangeEmailForm from '../../components/ChangeEmailForm'
import Notice from '../../components/Notice'
import LineIcon from '../../components/LineIcon'
import OptionSelect from '../../components/OptionSheet'
import OriginSelectRow from '../../components/OriginSelectRow'
import OtpSheet from '../../components/OtpSheet'
import PendingChangeNotice from '../../components/PendingChangeNotice'
import PinnedFooter from '../../components/PinnedFooter'
import TabScreen from '../../components/TabScreen'
import ScreenTitleRow from '../../components/ScreenTitleRow'
import SegmentBadge from '../../components/SegmentBadge'
import SignOutRow from '../../components/SignOutRow'
import TextField from '../../components/TextField'
import CountryCodePicker from '../../auth/onboarding/CountryCodePicker'
import { useLang } from '../../i18n/LangProvider'
import { API_BASE_URL } from '../../lib/env'
import { PANE_GAP } from '../../lib/layout'
import { useLayout } from '../../lib/useLayout'
import { endDeviceSession } from '../../lib/deviceSession'
import { webOnly } from '../../lib/webStyles'
import { colors, header, radius } from '../../theme'

// The Profile tab (web: /profile): who the member is and their details, all
// the editable ones behind a single Edit profile button (ProfileDetails).
// The Settings gear sits in the top brand bar (TabScreen action="settings") and pushes the settings stack, where language, Privacy &
// Security, help and the account-deletion request live.
export default function ProfileScreen() {
  const { t } = useLang()
  const { user } = useAuth()
  // Falls back to the Auth record until (or if) users/{uid} is read.
  const { profile, initials, photoURL } = useMemberProfile(user)
  // Read live, so a verified email or phone change shows (and its notice clears) at once.
  const live = useLiveUserDocument(user?.uid ?? null)

  const name = live.profile?.displayName || profile?.displayName || user?.displayName || ''
  const email = live.profile?.email || profile?.email || user?.email || ''
  // From 600pt (an unfolded foldable, a tablet; src/lib/layout.ts) two panes
  // in the reading direction: who the member is (avatar, name, email, member
  // type, Sign out) leading, about 40%, and the details card trailing, 24pt
  // apart so neither runs over the fold. Hebrew puts the identity on the
  // right. A phone keeps the one column: identity, details, Sign out.
  const { panes, paddingLeft, paddingRight } = useLayout()
  const signOutButton = (
    <SignOutRow
      onPress={async () => {
        await unregisterPushBeforeSignOut(user)
        if (user) await endDeviceSession(user.uid)
        await signOut(auth)
      }}
    />
  )

  // Edit profile's Cancel / Save, pinned under the scroll while the form is open (set by ProfileDetails).
  const [editFooter, setEditFooter] = useState<EditFooter | null>(null)

  // Leaving Edit profile returns to the top of its card (identity pane above it on a phone).
  const scrollRef = useRef<ScrollView>(null)
  const panesY = useRef(0)
  const detailsY = useRef(0)
  const showDetailsTop = useCallback(() => {
    scrollRef.current?.scrollTo({ y: Math.max(0, panesY.current + detailsY.current - 8), animated: true })
  }, [])

  return (
    <TabScreen action="settings">
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingLeft, paddingRight }, panes && styles.contentPanes]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        <ScreenTitleRow
          title={t('nav_profile')}
          style={styles.header}
        />

        <View
          style={panes && styles.panes}
          onLayout={(e) => {
            panesY.current = e.nativeEvent.layout.y
          }}
        >
          <View style={panes && styles.leadingPane}>
            <View style={[styles.card, styles.identity]}>
              {user && <AvatarPicker user={user} uri={photoURL} initials={initials} />}
              {!!name && <AppText style={styles.identityName}>{name}</AppText>}
              {!!email && (
                <AppText ltr numberOfLines={1} ellipsizeMode="middle" style={styles.identityEmail}>
                  {email}
                </AppText>
              )}
              {/* Waits for the live read, so the "Member" fallback never flashes first. */}
              {live.loaded && (
                <View style={styles.identityBadge}>
                  <SegmentBadge customerType={live.profile?.customerType} customerTypeOther={live.profile?.customerTypeOther} />
                </View>
              )}
            </View>
            {panes && signOutButton}
          </View>

          <View
            style={panes && styles.trailingPane}
            onLayout={(e) => {
              detailsY.current = e.nativeEvent.layout.y
            }}
          >
            {user && <ProfileDetails user={user} name={name} email={email} profile={live.profile} loaded={live.loaded} onFooter={setEditFooter} onClosed={showDetailsTop} />}
          </View>
        </View>

        {!panes && signOutButton}
      </ScrollView>
      {editFooter && (
        <PinnedFooter>
          <View style={styles.editAction}>
            <Button label={t('profile_cancel_btn')} onPress={editFooter.cancel} disabled={editFooter.busy} variant="secondary" />
          </View>
          <View style={styles.editAction}>
            <Button label={t('profile_save_changes_btn')} onPress={editFooter.save} busy={editFooter.busy} />
          </View>
        </PinnedFooter>
      )}
    </TabScreen>
  )
}

const SAVED_NOTICE_MS = 3000

interface Details {
  phone: string
  customerType: string
  customerTypeOther: string
  countryOfOrigin: string
  israelRegion: string
}

const detailsOf = (profile: UserDocument | null): Details => ({
  phone: profile?.phone ?? '',
  customerType: canonicalCustomerType(profile?.customerType ?? ''),
  customerTypeOther: profile?.customerTypeOther ?? '',
  countryOfOrigin: profile?.countryOfOrigin ?? '',
  israelRegion: profile?.israelRegion ?? '',
})

type Status = { tone: 'info' | 'error'; text: string } | null

// The member's details. One "Edit profile" button at the card header's
// trailing edge (top right, top left in Hebrew) turns the name (first and
// last, both required once there is one; written to users/{uid} and the Auth
// record, updateUserName), the phone (the onboarding's country code picker + number,
// any country), customer type ("Other" with its note), country of origin (the
// searchable list) and region in Israel (each a selector row and a sheet) into
// fields at once; "Save changes" writes them to users/{uid} in one update, the same
// write as the website's /profile, and "Cancel" drops them. users/{uid} is
// read live, so a save shows at once. A member with no name yet (Apple
// sends it on the first authorization only, and never when it's hidden) sees
// "Add your name" in the name row, which opens the editor on the first name.
//
// Email and phone changes are verified before they apply, both with a
// 6-digit code in OtpSheet (web: the same flow). In Edit profile the email
// shows in a field box: its "Change" (email+password members) opens
// ChangeEmailForm, which emails the code to the new address; a Google
// account's address is its Google identity, so its box is locked with a
// note (also when it has a password). A new phone number gets a WhatsApp code when verification is on
// (/api/account/change-phone decides, otherwise it saves as before).
// Meanwhile the amber PendingChangeNotice sits under the row until the
// change is verified, on any device.
type EditFooter = { busy: boolean; cancel: () => void; save: () => void }

function ProfileDetails({
  user,
  name,
  email,
  profile,
  loaded,
  onFooter,
  onClosed,
}: {
  user: User
  name: string
  email: string
  profile: UserDocument | null
  loaded: boolean
  onFooter: (footer: EditFooter | null) => void
  onClosed: () => void
}) {
  const { t, lang } = useLang()
  const current = detailsOf(profile)
  const pendingEmail = profile?.pendingEmail ?? ''
  const pendingPhone = profile?.pendingPhone ?? ''
  const googleAccount = user.providerData.some((p) => p.providerId === 'google.com')
  const appleAccount = user.providerData.some((p) => p.providerId === 'apple.com')
  // Google or Apple linked locks the address, even beside a password (the server refuses it too).
  const canChangeEmail = !googleAccount && !appleAccount && user.providerData.some((p) => p.providerId === 'password')
  const [emailFormOpen, setEmailFormOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Details>(current)
  const [country, setCountry] = useState<CountryCode>('IL')
  const [national, setNational] = useState('')
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<'saved' | 'verified' | 'emailVerified' | null>(null)
  const [otp, setOtp] = useState<{ target: OtpTarget; resendIn: number } | null>(null)
  // Why the sheet closed on a resend that ended the change (the pending notice is gone with it).
  const [endedError, setEndedError] = useState<string | null>(null)
  const [pendingBusy, setPendingBusy] = useState<'cancelEmail' | 'cancelPhone' | null>(null)
  const [emailStatus, setEmailStatus] = useState<Status>(null)
  const [phoneStatus, setPhoneStatus] = useState<Status>(null)
  // The stored parts, else a best split of the display name (Google, older profiles).
  const storedNames = profile?.firstName || profile?.lastName ? { firstName: profile.firstName, lastName: profile.lastName } : splitDisplayName(name)
  const [names, setNames] = useState(storedNames)
  const [nameErrors, setNameErrors] = useState<NameFieldErrors>({})
  const [nameShake, setNameShake] = useState(0)
  const [focusName, setFocusName] = useState(false)
  // What the form opened with, to tell whether Cancel has anything to discard.
  const opened = useRef<EditDraft | null>(null)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), SAVED_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const change = (patch: Partial<Details>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setSaveError(null)
  }

  const changeName = (patch: Partial<typeof names>) => {
    setNames((n) => ({ ...n, ...patch }))
    setNameErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k, undefined])) }))
    setSaveError(null)
  }

  // The phone as a save would store it (else as typed, so a half-typed number counts as a change).
  const draftOf = (details: Details, parts: typeof names, code: CountryCode, typed: string): EditDraft => ({
    ...details,
    ...parts,
    phone: typed.trim() ? (phoneToE164(code, typed.trim()) ?? typed) : '',
  })

  const startEdit = (onName = false) => {
    setNames(storedNames)
    setNameErrors({})
    setFocusName(onName)
    const split = splitPhone(current.phone)
    setCountry(split.country)
    setNational(split.national)
    opened.current = draftOf(current, storedNames, split.country, split.national)
    setDraft(current)
    setPhoneError(null)
    setSaveError(null)
    setNotice(null)
    setEndedError(null)
    setEmailFormOpen(false)
    setEditing(true)
  }

  const closeEditor = () => {
    Keyboard.dismiss()
    setEditing(false)
    setEmailFormOpen(false)
    onClosed()
  }

  // Cancel, from the card header or the footer: asks first only when something changed.
  const cancelEdit = () => {
    if (busy) return
    if (!opened.current || !isProfileDraftDirty(opened.current, draftOf(draft, names, country, national))) {
      closeEditor()
      return
    }
    Keyboard.dismiss()
    // react-native-web's Alert does nothing, so the Expo web build asks with the browser's dialog.
    if (Platform.OS === 'web') {
      if (window.confirm(`${t('profile_discard_title')}\n${t('profile_discard_body')}`)) closeEditor()
      return
    }
    Alert.alert(t('profile_discard_title'), t('profile_discard_body'), [
      { text: t('profile_discard_keep'), style: 'cancel' },
      { text: t('profile_discard_confirm'), style: 'destructive', onPress: closeEditor },
    ])
  }

  const save = async () => {
    const errors = profileNameErrors(names, { hadName: !!name })
    if (errors.firstName || errors.lastName) {
      setNameErrors(errors)
      setNameShake((n) => n + 1)
      return
    }
    const nameChanged = fullName(names.firstName, names.lastName) !== fullName(storedNames.firstName, storedNames.lastName)
    const trimmed = national.trim()
    const phone = trimmed ? phoneToE164(country, trimmed) : ''
    if (phone === null) {
      setPhoneError(t('phone_invalid_error'))
      return
    }
    const customerType = isCustomerType(draft.customerType) ? draft.customerType : ('' as const)
    setBusy(true)
    setSaveError(null)
    try {
      // A new number is verified first when verification is on: the other
      // fields save now and the number waits in pendingPhone for its code.
      let savedPhone = phone
      let verify: { target: OtpTarget; resendIn: number } | null = null
      if (phone && phone !== current.phone) {
        const start = await requestPhoneChange(await user.getIdToken(), { phone, lang }, API_BASE_URL)
        if (start.ok && start.mode === 'otp') {
          verify = { target: { kind: 'phone', phone }, resendIn: start.resendIn }
        } else if (!start.ok && start.reason === 'rateLimited' && start.retryAfter && phone === pendingPhone) {
          // A code for this very number went out moments ago: enter that one.
          verify = { target: { kind: 'phone', phone }, resendIn: start.retryAfter }
        } else if (!start.ok) {
          setPhoneError(t(contactChangeErrorKey(start.reason)))
          return
        }
        if (verify) savedPhone = current.phone
      }
      const next = { ...draft, phone: savedPhone, customerType }
      if (nameChanged) await updateUserName(user, names)
      await updateUserProfileDetails(user.uid, next)
      invalidateMemberProfile(user.uid)
      closeEditor()
      if (verify) {
        setPhoneStatus(null)
        setOtp(verify)
      } else {
        setNotice('saved')
      }
    } catch {
      setSaveError(t('profile_save_error'))
    } finally {
      setBusy(false)
    }
  }

  const unset = loaded ? t('profile_origin_unset') : '…'

  const pendingAction = async (
    kind: NonNullable<typeof pendingBusy>,
    run: (idToken: string) => Promise<ContactChangeResult>,
    setStatus: (status: Status) => void,
    success: Status
  ) => {
    setPendingBusy(kind)
    setStatus(null)
    const result = await user.getIdToken().then(run).catch(() => CONTACT_CHANGE_FAILED)
    setPendingBusy(null)
    setStatus(result.ok ? success : { tone: 'error', text: t(contactChangeErrorKey(result.reason)) })
  }

  const phoneNotice = !!pendingPhone && (
    <PendingChangeNotice
      message={t(otpCopyKeys(resolveOtpChannel(pendingPhone)).pendingBody)}
      placeholder="{phone}"
      value={formatPhone(pendingPhone)}
      icon="chat"
      actionLabel={t('pending_phone_enter')}
      onAction={() => {
        setPhoneStatus(null)
        setOtp({ target: { kind: 'phone', phone: pendingPhone }, resendIn: 0 })
      }}
      onCancel={() => pendingAction('cancelPhone', (idToken) => cancelPendingChange(idToken, 'phone', API_BASE_URL), setPhoneStatus, null)}
      cancelBusy={pendingBusy === 'cancelPhone'}
      status={phoneStatus}
    />
  )

  // The form's Cancel / Save live in ProfileScreen's pinned footer; the ref keeps their handlers current.
  const footerActions = useRef({ save, cancel: cancelEdit })
  useEffect(() => {
    footerActions.current = { save, cancel: cancelEdit }
  })
  useEffect(() => {
    onFooter(editing ? { busy, save: () => void footerActions.current.save(), cancel: () => footerActions.current.cancel() } : null)
    return () => onFooter(null)
  }, [editing, busy, onFooter])

  return (
    <>
    <View style={styles.card}>
      <View style={[styles.cardHeader, styles.rowBorder]}>
        <AppText accessibilityRole="header" style={styles.cardTitle}>{t('dash_tab_profile')}</AppText>
        {/* Edit profile and Cancel share the header's trailing edge. */}
        <Pressable
          accessibilityRole="button"
          onPress={editing ? cancelEdit : () => startEdit()}
          disabled={editing ? busy : !loaded}
          hitSlop={8}
          style={({ pressed }) => [styles.editButton, pressed && styles.editPressed, (editing ? busy : !loaded) && styles.editDisabled]}
        >
          <AppText style={styles.editText}>{t(editing ? 'profile_cancel_btn' : 'profile_edit_profile_btn')}</AppText>
        </Pressable>
      </View>

      {editing ? (
        <View style={[styles.row, styles.rowBorder, styles.nameFields]}>
          <TextField
            label={t('onb_firstNameLabel')}
            icon="user"
            natural
            value={names.firstName}
            onChangeText={(firstName) => changeName({ firstName })}
            error={nameErrors.firstName ? t(nameErrors.firstName) : null}
            shake={nameShake}
            autoCapitalize="words"
            autoComplete="given-name"
            textContentType="givenName"
            returnKeyType="next"
            maxLength={MAX_NAME_LENGTH}
            autoFocus={focusName}
          />
          <TextField
            label={t('onb_lastNameLabel')}
            natural
            value={names.lastName}
            onChangeText={(lastName) => changeName({ lastName })}
            error={nameErrors.lastName ? t(nameErrors.lastName) : null}
            shake={nameShake}
            autoCapitalize="words"
            autoComplete="family-name"
            textContentType="familyName"
            returnKeyType="done"
            maxLength={MAX_NAME_LENGTH}
          />
        </View>
      ) : name || !loaded ? (
        <Row label={t('profile_name_label')} value={name || '…'} />
      ) : (
        <View style={[styles.row, styles.rowBorder]}>
          <AppText style={styles.rowLabel}>{t('profile_name_label')}</AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t('profile_add_name')}: ${t('profile_name_label')}`}
            onPress={() => startEdit(true)}
            hitSlop={8}
            style={({ pressed }) => [styles.addName, pressed && styles.editPressed]}
          >
            <LineIcon name="plus" size={16} color={colors.brand} />
            <AppText style={styles.addNameText}>{t('profile_add_name')}</AppText>
          </Pressable>
        </View>
      )}
      <View style={[styles.row, styles.rowBorder]}>
        <AppText style={editing ? styles.fieldLabel : styles.rowLabel}>{t('profile_email_label')}</AppText>
        {editing ? (
          // A field box: "Change" at its trailing edge for a password account, a lock for a Google one.
          <View style={[styles.emailBox, canChangeEmail && styles.emailBoxAction]}>
            <AppText ltr numberOfLines={1} ellipsizeMode="middle" style={styles.emailBoxValue}>{email}</AppText>
            {canChangeEmail ? (
              !emailFormOpen && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t('profile_change_email_btn')}: ${t('profile_email_label')}`}
                  onPress={() => {
                    setEmailStatus(null)
                    setEmailFormOpen(true)
                  }}
                  hitSlop={4}
                  style={({ pressed }) => [styles.changeButton, pressed && styles.editPressed]}
                >
                  <AppText style={styles.changeText}>{t('profile_change_email_btn')}</AppText>
                </Pressable>
              )
            ) : (
              <LineIcon name="lock" size={16} color={colors.textFaint} />
            )}
          </View>
        ) : (
          <AppText ltr numberOfLines={1} ellipsizeMode="middle" style={styles.rowValue}>{email}</AppText>
        )}
        {editing && !canChangeEmail && (googleAccount || appleAccount) && (
          <AppText style={styles.lockedHint}>{t(googleAccount ? 'profile_email_google_locked' : 'profile_email_apple_locked')}</AppText>
        )}
        {canChangeEmail && emailFormOpen && editing && (
          <ChangeEmailForm
            user={user}
            pendingEmail={pendingEmail}
            onSent={(sentTo, resendIn) => {
              setEmailFormOpen(false)
              setEmailStatus(null)
              setOtp({ target: { kind: 'email', email: sentTo }, resendIn })
            }}
            onCancel={() => setEmailFormOpen(false)}
          />
        )}
        {!!pendingEmail && !emailFormOpen && (
          <PendingChangeNotice
            message={t('pending_email_body')}
            placeholder="{email}"
            value={pendingEmail}
            icon="mail"
            actionLabel={t('pending_email_enter')}
            onAction={() => {
              setEmailStatus(null)
              setOtp({ target: { kind: 'email', email: pendingEmail }, resendIn: 0 })
            }}
            onCancel={() => pendingAction('cancelEmail', (idToken) => cancelPendingChange(idToken, 'email', API_BASE_URL), setEmailStatus, null)}
            cancelBusy={pendingBusy === 'cancelEmail'}
            status={emailStatus}
          />
        )}
      </View>

      {editing ? (
        <>
          <View style={[styles.row, styles.rowBorder]}>
            <TextField
              label={t('onb_phoneLabel')}
              prefix={<CountryCodePicker value={country} onChange={(code) => { setCountry(code); setPhoneError(null) }} />}
              value={national}
              onChangeText={(value) => { setNational(value); setPhoneError(null) }}
              error={phoneError}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              returnKeyType="done"
            />
            {phoneNotice}
          </View>
          <View style={[styles.row, styles.rowBorder]}>
            <AppText style={styles.fieldLabel}>{t('signup_customerTypeLabel')}</AppText>
            <OptionSelect
              label={t('signup_customerTypeLabel')}
              placeholder={t('signup_customerType_placeholder')}
              options={CUSTOMER_TYPES.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
              value={draft.customerType}
              onChange={(customerType) => change({ customerType })}
            />
            {draft.customerType === OTHER_CUSTOMER_TYPE && (
              <View style={styles.otherNote}>
                <TextField
                  label={t('onb_persona_otherLabel')}
                  natural
                  value={draft.customerTypeOther}
                  onChangeText={(customerTypeOther) => change({ customerTypeOther })}
                  placeholder={t('onb_persona_otherPlaceholder')}
                  maxLength={MAX_PERSONA_NOTE_LENGTH}
                  autoComplete="off"
                  returnKeyType="done"
                />
              </View>
            )}
          </View>
          <View style={[styles.row, styles.rowBorder]}>
            <AppText style={styles.fieldLabel}>{t('profile_origin_label')}</AppText>
            <OriginSelectRow value={draft.countryOfOrigin} onChange={(countryOfOrigin) => change({ countryOfOrigin })} />
          </View>
          <View style={styles.row}>
            <AppText style={styles.fieldLabel}>{t('profile_region_label')}</AppText>
            <OptionSelect
              label={t('profile_region_label')}
              placeholder={t('profile_region_select')}
              options={ISRAEL_REGIONS.map((region) => ({ value: region, label: t(ISRAEL_REGION_KEYS[region]) }))}
              value={draft.israelRegion}
              onChange={(israelRegion) => change({ israelRegion })}
            />
          </View>
          {saveError && (
            <View style={styles.saveError}>
              <Notice message={saveError} />
            </View>
          )}
        </>
      ) : (
        <>
          <Row label={t('profile_phone_label')} value={current.phone ? formatPhone(current.phone) : loaded ? t('profile_no_phone') : '…'} ltr={!!current.phone}>
            {phoneNotice}
          </Row>
          {/* "Other" shows what the member typed for it. */}
          <Row label={t('signup_customerTypeLabel')} value={customerTypeLabel(current.customerType, current.customerTypeOther, t) ?? unset} />
          <Row label={t('profile_origin_label')} value={originLabel(current.countryOfOrigin, lang) ?? unset} />
          <Row
            label={t('profile_region_label')}
            value={isIsraelRegion(current.israelRegion) ? t(ISRAEL_REGION_KEYS[current.israelRegion]) : unset}
            last={!notice && !endedError}
          />
          {endedError && (
            <View style={styles.savedNotice}>
              <Notice message={endedError} />
            </View>
          )}
          {notice && (
            <View style={styles.savedNotice}>
              <Notice message={t(notice === 'emailVerified' ? 'otp_email_success' : notice === 'verified' ? 'otp_success' : 'profile_save_success')} tone="success" />
            </View>
          )}
        </>
      )}
      {otp && (
        <OtpSheet
          user={user}
          target={otp.target}
          resendIn={otp.resendIn}
          onClose={() => setOtp(null)}
          onEnded={(message) => {
            setOtp(null)
            setNotice(null)
            setEndedError(message)
          }}
          onVerified={() => {
            const target = otp.target
            const kind = target.kind
            setOtp(null)
            // The Auth record already shows the new address: the sheet
            // signed back in (finishEmailChange) after the server changed it.
            invalidateMemberProfile(user.uid)
            // The confirmed number shows at once: the amber notice clears without waiting for the listener.
            if (target.kind === 'phone') confirmPhoneVerified(user.uid, target.phone)
            setNotice(kind === 'email' ? 'emailVerified' : 'verified')
          }}
        />
      )}
    </View>
    </>
  )
}

function Row({ label, value, ltr, last, muted, children }: { label: string; value: string; ltr?: boolean; last?: boolean; muted?: boolean; children?: ReactNode }) {
  return (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <AppText style={styles.rowLabel}>{label}</AppText>
      <AppText ltr={ltr} style={[styles.rowValue, muted && styles.rowValueMuted]}>{value}</AppText>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: header.top, paddingBottom: 24 },
  header: { marginBottom: header.gap },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  identity: { alignItems: 'center', paddingVertical: 20 },
  identityName: { marginTop: 12, fontSize: 18, fontWeight: '700', color: colors.heading, textAlign: 'center' },
  // One line, the middle elided, so a long address keeps its name and its domain; it never wraps or overflows.
  identityEmail: { marginTop: 2, maxWidth: '100%', fontSize: 14, color: colors.body, textAlign: 'center' },
  identityBadge: { marginTop: 12, maxWidth: '100%' },
  // Two panes: the column capped and centred, then a row (it follows the
  // root view's direction) split about 40 / 60 with PANE_GAP between.
  contentPanes: { width: '100%', alignSelf: 'center' },
  panes: { flexDirection: 'row', alignItems: 'flex-start', gap: PANE_GAP },
  leadingPane: { flex: 2, minWidth: 0 },
  trailingPane: { flex: 3, minWidth: 0 },
  row: { paddingVertical: 14 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  rowLabel: { fontSize: 12, color: colors.textFaint, marginBottom: 2 },
  rowValue: { flexShrink: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: colors.heading },
  rowValueMuted: { color: colors.body },
  // The title at the start, Edit profile at the trailing edge; the root view's direction mirrors it in Hebrew.
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.heading },
  fieldLabel: { fontSize: 14, fontWeight: '700', color: colors.heading, marginBottom: 10 },
  pressed: { opacity: 0.8 },
  editDisabled: { opacity: 0.6 },
  saveError: { marginBottom: 12 },
  otherNote: { marginTop: 12, marginBottom: -16 },
  editButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.brandLight,
    justifyContent: 'center',
    ...webOnly({ cursor: 'pointer' }),
  },
  editPressed: { backgroundColor: colors.brandTint },
  editText: { fontSize: 15, fontWeight: '600', color: colors.brand },
  // Edit profile's email box: the address takes the free width (wrapping if
  // long); "Change" or the lock sits at its trailing edge.
  emailBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingStart: 14,
    paddingEnd: 14,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  emailBoxAction: { paddingEnd: 2 },
  emailBoxValue: { flex: 1, minWidth: 0, paddingVertical: 10, fontSize: 16, color: colors.body },
  lockedHint: { marginTop: 6, fontSize: 12, color: colors.textFaint },
  changeButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    justifyContent: 'center',
    ...webOnly({ cursor: 'pointer' }),
  },
  changeText: { fontSize: 15, fontWeight: '600', color: colors.brand },
  editAction: { flex: 1 },
  savedNotice: { paddingBottom: 16 },
  nameFields: { gap: 12 },
  // At the row's leading edge (left, right in Hebrew), a 44pt target with the hitSlop.
  addName: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 44,
    marginStart: -8,
    paddingHorizontal: 8,
    borderRadius: 8,
    ...webOnly({ cursor: 'pointer' }),
  },
  addNameText: { fontSize: 16, fontWeight: '600', color: colors.brand },
})
