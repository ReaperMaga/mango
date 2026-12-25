import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePrefs } from '@/state/prefs'
import { systemNotifier } from './system.native'

const { set, schedule } = vi.hoisted(() => ({ set: vi.fn(async (_id: string, _channel: { name: string; description: string }) => null), schedule: vi.fn(async () => 'id') }))

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: { currentState: 'background' } }))
vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => {},
  setNotificationChannelAsync: set,
  scheduleNotificationAsync: schedule,
  AndroidImportance: { HIGH: 6 },
}))

const show = () => systemNotifier.show({ title: 'Mango', body: 'x', sound: false })
/** The channels' names by their ids, as they were last set. */
const names = () => Object.fromEntries(set.mock.calls.map(([id, c]) => [id, c.name]))

beforeEach(() => usePrefs.setState({ locale: 'en' }))
afterEach(() => { usePrefs.setState({ locale: 'system' }); set.mockReset(); set.mockResolvedValue(null) })

it('names Android\'s channels in the language shown, again under the same ids when it changes', async () => {
  await show()
  expect(names()).toEqual({ 'chats': 'Chats', 'chats-quiet': 'Chats without sound' })
  const before = set.mock.calls.length
  await show()
  expect(set).toHaveBeenCalledTimes(before)
  usePrefs.setState({ locale: 'ru' })
  await vi.waitFor(() => expect(names()).toEqual({ 'chats': 'Чаты', 'chats-quiet': 'Чаты без звука' }))
  expect(set.mock.lastCall![1].description).toContain('«Воспроизводить звук»')
})

it('tries again after the system refused them', async () => {
  set.mockRejectedValueOnce(new Error('no'))
  usePrefs.setState({ locale: 'de' })
  await expect(show()).rejects.toThrow('no')
  await show()
  expect(names()).toMatchObject({ 'chats-quiet': 'Chats ohne Ton' })
})
