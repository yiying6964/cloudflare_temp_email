import { MESSAGE_REGISTRY, getMessageSource } from './message-registry'

import type { MessageKey, MessageNamespace } from './message-registry'

import type { SupportedLocale } from './locale-registry'

type LocaleTree = Record<string, unknown>
type SourceLocale = Extract<SupportedLocale, 'en' | 'zh'>
type AdditionalLocale = Exclude<SupportedLocale, SourceLocale>

const additionalLocales: Record<AdditionalLocale, () => Promise<Record<string, string>>> = {
  es: () => import('./locales/source/es').then(source => source.esMessages),
  'pt-BR': () => import('./locales/source/ptBR').then(source => source.ptBRMessages),
  ja: () => import('./locales/source/ja').then(source => source.jaMessages),
  de: () => import('./locales/source/de').then(source => source.deMessages),
}

const setNestedValue = (target: LocaleTree, path: string, value: unknown) => {
  const segments = path.split('.')
  let current: LocaleTree = target

  for (const segment of segments.slice(0, -1)) {
    const existing = current[segment]
    if (typeof existing === 'object' && existing !== null && !Array.isArray(existing)) {
      current = existing as LocaleTree
      continue
    }

    current[segment] = {}
    current = current[segment] as LocaleTree
  }

  current[segments.at(-1) as string] = value
}

const buildSourceLocaleMessages = (locale: SourceLocale) => {
  const messages: LocaleTree = {}

  for (const namespace of Object.keys(MESSAGE_REGISTRY) as MessageNamespace[]) {
    const keys = Object.keys(MESSAGE_REGISTRY[namespace]) as MessageKey<typeof namespace>[]
    for (const key of keys) {
      const message = getMessageSource(namespace, key, locale)
      if (message === undefined) continue
      setNestedValue(messages, `${namespace}.${key}`, message)
    }
  }

  return messages
}

export const expandMessages = (source: Record<string, string>) => {
  const messages: LocaleTree = {}

  for (const [key, value] of Object.entries(source)) {
    setNestedValue(messages, key, value)
  }

  return messages
}

export const sourceMessages = {
  zh: buildSourceLocaleMessages('zh'),
  en: buildSourceLocaleMessages('en'),
}

export async function loadMessages(locale: AdditionalLocale) {
  return expandMessages(await additionalLocales[locale]())
}

export const getLocalizedMessage = (
  locale: AdditionalLocale,
  namespace: MessageNamespace,
  key: string,
) => {
  return additionalLocaleSources[locale][`${namespace}.${key}`]
}
