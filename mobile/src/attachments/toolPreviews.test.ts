import { expect, it, vi } from 'vitest'
import { backend } from '@/remote'
import { toolPreviews } from './index'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))
vi.mock('expo-file-system', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: () => ({
    resize() { return this },
    renderAsync: async () => ({ width: 1920, height: 1080, saveAsync: async () => ({ base64: 'preview' }) }),
  }) },
  SaveFormat: { JPEG: 'jpeg' },
}))
vi.mock('@/remote', () => ({ backend: {
  chatImage: vi.fn(async () => ({ mime: 'image/gif', data: 'original', size: 6 })),
  attachmentPut: vi.fn(async () => '/home/agent/shot.png'),
} }))

const base = 'env://host/unity/work'

it('resolves Codex paths in the chat environment and keeps the original Claude image outside history', async () => {
  const images = await toolPreviews([{ mime: '', path: '/tmp/shop.gif' }, { mime: 'image/png', data: 'original' }], base)
  expect(backend.chatImage).toHaveBeenCalledWith(base, '/tmp/shop.gif')
  expect(backend.attachmentPut).toHaveBeenCalledTimes(1)
  expect(backend.attachmentPut).toHaveBeenCalledWith(expect.objectContaining({ hostId: 'host', instance: 'unity' }), expect.any(String), expect.any(String), 'original')
  expect(images).toMatchObject([
    { mime: 'image/gif', environmentImage: '/tmp/shop.gif' },
    { mime: 'image/png', environmentImage: '/home/agent/shot.png' },
  ])
  expect(JSON.stringify(images)).not.toContain('original')
})

it('a missing file leaves other previews intact even when saving their originals fails', async () => {
  vi.mocked(backend.chatImage).mockRejectedValueOnce(new Error('gone'))
  vi.mocked(backend.attachmentPut).mockRejectedValueOnce(new Error('offline'))
  const images = await toolPreviews([{ mime: '', path: '/tmp/gone' }, { mime: 'image/png', data: 'original' }], base)
  expect(images).toMatchObject([{ thumb: 'data:image/jpeg;base64,preview' }])
})
