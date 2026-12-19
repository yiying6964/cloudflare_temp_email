// Full synchronous catalogue for translation tools and parity tests.
// The browser loads additional languages only when their route is visited.
import { sourceMessages, expandMessages } from './message-trees'
import { deMessages } from './locales/source/de'
import { esMessages } from './locales/source/es'
import { jaMessages } from './locales/source/ja'
import { ptBRMessages } from './locales/source/ptBR'
import type { SupportedLocale } from './locale-registry'

export const I18N_MESSAGES: Record<SupportedLocale, Record<string, unknown>> = {
  ...sourceMessages,
  es: expandMessages(esMessages),
  'pt-BR': expandMessages(ptBRMessages),
  ja: expandMessages(jaMessages),
  de: expandMessages(deMessages),
}
