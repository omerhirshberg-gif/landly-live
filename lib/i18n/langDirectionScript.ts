import { LANGUAGES } from './languages'
import { RTL_LANGS } from './translations'
import { URL_LANGUAGE_PATH } from './urlLanguage'

// The server always sends English, left to right, and LangProvider picks up a
// saved language after hydration. Inline in <head>, this applies a returning
// reader's language attribute and direction before the first paint, so a Hebrew
// page never lays out left to right first, and a Russian, French or Spanish one
// is announced and hyphenated in its own language from the start; the words
// follow once React runs. First-time visitors stay on English, unless the statement's link names a language
// (urlLanguage.ts).
const STORAGE_KEY = 'landly_lang'

/** Inline in <head>; plain ES5, no imports at runtime, never throws. */
export const LANG_DIRECTION_SCRIPT = `try{(function(){var c=${JSON.stringify(LANGUAGES.map((language) => language.code))},l=null,m=null;try{m=${URL_LANGUAGE_PATH}.test(location.pathname)&&/[?&]lang=([^&]*)/.exec(location.search)}catch(e){}if(m&&c.indexOf(m[1])>-1){l=m[1]}else{l=localStorage.getItem('${STORAGE_KEY}')}if(c.indexOf(l)>-1){var h=document.documentElement;h.lang=l;if(${JSON.stringify([...RTL_LANGS])}.indexOf(l)>-1){h.dir='rtl';h.classList.add('is-rtl')}}})()}catch(e){}`
