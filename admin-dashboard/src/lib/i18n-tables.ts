/**
 * Both string tables, for tests only (parity + label-helper tests).
 * App code must never import this module: it statically pulls the
 * English table into whatever chunk imports it, undoing the lazy
 * English split in i18n.tsx.
 */
import { arStrings } from './strings-ar'
import { enStrings } from './strings-en'
import type { Lang, Strings } from './i18n'

export const STRING_TABLES: Record<Lang, Strings> = {
  ar: arStrings,
  en: enStrings,
}
