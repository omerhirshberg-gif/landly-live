import { useState } from 'react'
import { Keyboard, StyleSheet } from 'react-native'
import { countryName, flagEmoji } from '@shared/auth/onboarding'
import { isCountryCode } from '@shared/profile/countryOfOrigin'
import AppText from './AppText'
import CountryOfOriginSheet from './CountryOfOriginSheet'
import SelectRow from './SelectRow'
import { useLang } from '../i18n/LangProvider'

// Edit profile's "Country of origin": one selector row (SelectRow: flag,
// name, chevron) instead of the open search and list. Tapping it opens
// CountryOfOriginSheet. Nothing is focused until the member taps a field.
export default function OriginSelectRow({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { t, lang } = useLang()
  const [open, setOpen] = useState(false)
  const chosen = isCountryCode(value) ? value : null
  return (
    <>
      <SelectRow
        label={t('profile_origin_label')}
        value={chosen ? countryName(chosen, lang) : null}
        placeholder={t('profile_origin_select')}
        leading={chosen && <AppText style={styles.flag}>{flagEmoji(chosen)}</AppText>}
        open={open}
        onPress={() => {
          Keyboard.dismiss()
          setOpen(true)
        }}
      />
      <CountryOfOriginSheet visible={open} value={value} onChange={onChange} onClose={() => setOpen(false)} />
    </>
  )
}

const styles = StyleSheet.create({
  flag: { fontSize: 22 },
})
