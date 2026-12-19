import { describe, expect, it } from 'vitest'
import { I18N_MESSAGES } from '../messages'
import { loadMessages } from '../message-trees'
import { MESSAGE_REGISTRY } from '../message-registry'

describe('inbox translations', () => {
  it.each(['de', 'es', 'ja', 'pt-BR'] as const)('loads the full %s catalogue on demand', async locale => {
    expect(await loadMessages(locale)).toEqual(I18N_MESSAGES[locale])
  })

  it.each(Object.entries(I18N_MESSAGES))('includes each label and placeholder in %s', (_, locale) => {
    const tree = locale as { views: { admin: { Inbox: Record<string, string> } } }
    const placeholders = (text: string) => (text.match(/{\w+}/g) ?? []).sort()
    for (const [key, source] of Object.entries(MESSAGE_REGISTRY['views.admin.Inbox'])) {
      const value = tree.views.admin.Inbox[key]
      expect(value, key).toBeTruthy()
      expect(placeholders(value), key).toEqual(placeholders(source.en))
    }
  })
})
