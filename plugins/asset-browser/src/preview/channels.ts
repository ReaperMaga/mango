import type { strings } from './strings.ts'

export type Channel = keyof typeof strings.channels

const VERTEX = 'attribute vec2 p; varying vec2 uv; void main() { uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }'
const FRAGMENT = `precision highp float; varying vec2 uv; uniform sampler2D t; uniform vec4 m; uniform float color;
void main() { vec4 c = texture2D(t, uv); gl_FragColor = vec4(mix(vec3(dot(c, m)), c.rgb, color), 1.0); }`
const MASKS: Record<string, [number, number, number, number]> = { r: [1, 0, 0, 0], g: [0, 1, 0, 0], b: [0, 0, 1, 0], a: [0, 0, 0, 1], rgb: [0, 0, 0, 0] }

/**
 * One channel of a picture as greyscale, or its colours without the transparency, as a PNG. Through WebGL and not a
 * 2D canvas or a filter: those multiply colours with alpha, and what lies under transparent pixels, where packed
 * textures keep their data, would come out black.
 */
export async function pictureOf(source: Blob, channel: Exclude<Channel, 'all'>, signal: AbortSignal): Promise<Blob> {
  const bitmap = await bitmapOf(source)
  try {
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('no WebGL')
    try {
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
      if (bitmap.width > max || bitmap.height > max) throw new Error('too large')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      paint(gl, bitmap, channel)
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'))
      signal.throwIfAborted()
      if (!blob) throw new Error('no picture')
      return blob
    } finally {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } finally {
    bitmap.close()
  }
}

async function bitmapOf(source: Blob): Promise<ImageBitmap> {
  const opts: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }
  if (source.type !== 'image/svg+xml') return createImageBitmap(source, opts)
  // Only an element draws a vector.
  const url = URL.createObjectURL(source)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return await createImageBitmap(img, opts)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function paint(gl: WebGLRenderingContext, bitmap: ImageBitmap, channel: string) {
  const program = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
  // Any size, not only powers of two; and one pixel stays one pixel.
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
  gl.uniform4f(gl.getUniformLocation(program, 'm'), ...MASKS[channel]!)
  gl.uniform1f(gl.getUniformLocation(program, 'color'), channel === 'rgb' ? 1 : 0)
  gl.viewport(0, 0, bitmap.width, bitmap.height)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
}
