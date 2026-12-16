import { LANGUAGES } from './languages'
import type { Lang } from './translations'

// A link can name the statement's language (/accessibility?lang=he): the app's sign-in screen opens it in an
// in-app browser that has no saved language. It applies to that visit only and never replaces the saved one.
// LANG_DIRECTION_SCRIPT (langDirectionScript.ts) repeats this rule before the first paint.
export const URL_LANGUAGE_PATH = /^\/accessibility\/?$/

export function urlLanguage(pathname: string, search: string): Lang | null {
  if (!URL_LANGUAGE_PATH.test(pathname)) return null
  const value = new URLSearchParams(search).get('lang')
  return LANGUAGES.find((language) => language.code === value)?.code ?? null
}
