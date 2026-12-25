import { expect, it } from 'vitest'
import { translate, type Translate } from '@/i18n/translate'
import { memberName } from './memberName'

const de: Translate = (key, params, count) => translate('de', key, params, count)
const ru: Translate = (key, params, count) => translate('ru', key, params, count)

it('names a worker nobody named in the language shown, and keeps a name someone gave', () => {
  expect(memberName({ name: 'Worker 2' }, de)).toBe('Mitarbeiter 2')
  expect(memberName({ name: ' Worker 12 ' }, ru)).toBe('Исполнитель 12')
  expect(memberName({ name: 'Worker 2 for the API' }, de)).toBe('Worker 2 for the API')
  expect(memberName({ name: 'Lead', template: 'lead' }, de)).toBe('Leitung')
})
