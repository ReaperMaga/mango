/** Which project files open in a media viewer (pictures, SVG, video, sound) and with what MIME type. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base64Text, imageKind, imageMime, isBinaryMedia, mediaKind, mediaMime, mediaObjectUrl, revokeMediaUrl } from '../app/utils/imageFiles.ts'

test('pictures, SVG, video and sound are told apart by extension', () => {
  assert.equal(mediaKind('src/logo.png'), 'raster')
  assert.equal(mediaKind('icons/App.ICO'), 'raster')
  assert.equal(mediaKind('images/mark.svg'), 'svg')
  assert.equal(mediaKind('clips/intro.mp4'), 'video')
  assert.equal(mediaKind('clips\\intro.WEBM'), 'video')
  assert.equal(mediaKind('sound/tone.wav'), 'audio')
  assert.equal(mediaKind('sound/voice.mp3'), 'audio')
  assert.equal(mediaKind('src/main.rs'), null)
  assert.equal(mediaKind('Makefile'), null)
  assert.equal(mediaKind('notes.svg.txt'), null)
})

test('the image-only helpers leave video and sound to the media viewer', () => {
  assert.equal(imageKind('logo.png'), 'raster')
  assert.equal(imageKind('mark.svg'), 'svg')
  assert.equal(imageKind('intro.mp4'), null)
  assert.equal(imageKind('tone.wav'), null)
})

test('each media type has its MIME type', () => {
  assert.equal(mediaMime('logo.png'), 'image/png')
  assert.equal(mediaMime('mark.svg'), 'image/svg+xml')
  assert.equal(mediaMime('intro.webm'), 'video/webm')
  assert.equal(mediaMime('voice.ogg'), 'audio/ogg')
  assert.equal(mediaMime('track.flac'), 'audio/flac')
  assert.equal(imageMime('logo.png'), 'image/png')
  assert.equal(mediaMime('notes.txt'), 'application/octet-stream')
})

test('SVG is shown as text by the editor, the rest of media as bytes', () => {
  assert.equal(isBinaryMedia('logo.png'), true)
  assert.equal(isBinaryMedia('intro.mp4'), true)
  assert.equal(isBinaryMedia('tone.wav'), true)
  assert.equal(isBinaryMedia('mark.svg'), false)
  assert.equal(isBinaryMedia('main.ts'), false)
})

test('bytes become an object URL that can be released again', async () => {
  const url = mediaObjectUrl(btoa('hello'), 'audio/wav')
  assert.ok(url.startsWith('blob:'))
  const blob = await (await fetch(url)).blob()
  assert.equal(blob.type, 'audio/wav')
  assert.equal(await blob.text(), 'hello')
  revokeMediaUrl(url)
  revokeMediaUrl(null)
  revokeMediaUrl('data:image/png;base64,AAAA')
  assert.equal(base64Text(btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')), '<svg xmlns="http://www.w3.org/2000/svg"/>')
})
