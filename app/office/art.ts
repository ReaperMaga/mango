import type { OfficeLabels } from '../utils/officeLayout'
import { art } from './shapes'

// All the drawings live on the model, including the view through the glass.
export function skyline(extra: number) {
  return art(1800 + Math.round(extra * 145), 480, (c, w, h) => {
    let seed = 59
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const sky = c.createLinearGradient(0, 0, 0, h)
    ;['#52499d', '#a362ac', '#fb8d92', '#ffbc78', '#fb9777'].forEach((col, i) => sky.addColorStop(i / 4, col))
    c.fillStyle = sky
    c.fillRect(0, 0, w, h)
    const sunX = w - 556
    const sun = c.createRadialGradient(sunX, 208, 40, sunX, 208, 410)
    sun.addColorStop(0, '#ffec91')
    sun.addColorStop(1, '#ff925000')
    c.fillStyle = sun
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#fffade'
    c.beginPath()
    c.arc(sunX, 208, 60, 0, Math.PI * 2)
    c.fill()
    for (let i = 0; i < 60; i++) {
      const x = rand() * w,
        y = rand() * 250
      c.fillStyle = i % 3 ? '#ffddb334' : '#70519633'
      c.beginPath()
      c.ellipse(x, y, rand() * 130 + 24, rand() * 7 + 1, 0, 0, Math.PI * 2)
      c.fill()
    }
    for (const [j, col] of ['#ab6994', '#78528a', '#413b71', '#272e53'].entries()) {
      let x = -25
      while (x < w) {
        const bw = (rand() * 0.65 + 0.55) * (48 + j * 22)
        let y = 246 + 78 * j - rand() * (120 + j * 30)
        if (x > sunX - 324 && x < sunX + 76) y += 95
        c.fillStyle = col
        c.fillRect(x, y, bw, h)
        c.fillRect(x + bw * 0.2, y - 14, bw * 0.65, 24)
        if (rand() < 0.25) {
          c.fillRect(x + bw * 0.4, y - 56, 3, 56)
          c.fillStyle = '#ff9586'
          c.fillRect(x + bw * 0.4 - 1, y - 58, 5, 5)
        }
        for (let a = x + 8; a < x + bw - 11; a += 13)
          for (let b = y + 10; b < h; b += 17) {
            if (rand() < 0.48) continue
            c.fillStyle = rand() < 0.6 ? '#ffc482bf' : '#d49feb70'
            c.fillRect(a, b, 7, 9)
          }
        x += bw + rand() * 9
      }
    }
    c.fillStyle = '#f9acdb19'
    for (const x of [140, 210, 840, 1490, 1520]) {
      c.beginPath()
      c.moveTo(x, 0)
      c.lineTo(x + 45, 0)
      c.lineTo(x - 180, h)
      c.lineTo(x - 225, h)
      c.fill()
    }
  })
}
export function sign() {
  return art(1024, 256, c => {
    c.save()
    c.translate(0, 4)
    c.scale(2, 2)
    c.fillStyle = '#ff9943'
    c.shadowColor = '#ff882a'
    c.shadowBlur = 22
    c.fill(
      new Path2D(
        'M61 30C80 23 99 37 97 59C95 84 77 104 52 106C31 108 15 98 15 83C15 69 29 63 34 49C39 37 48 32 61 30Z',
      ),
    )
    c.fillStyle = '#bbe477'
    c.fill(new Path2D('M63 24C64 11 77 5 94 9C90 22 78 28 63 24Z'))
    c.restore()
    c.font = '650 189px "Geist Variable", sans-serif'
    c.fillStyle = '#fff1cd'
    c.shadowColor = '#ffad67'
    c.shadowBlur = 22
    c.fillText('Mango', 242, 181)
  })
}
export function clock() {
  return art(256, 256, c => {
    c.translate(128, 128)
    c.fillStyle = '#ffebcc'
    c.beginPath()
    c.arc(0, 0, 123, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#473543'
    for (let i = 0; i < 12; i++) {
      c.rotate(Math.PI / 6)
      c.fillRect(-4, -108, 8, 15)
    }
    c.rotate(-Math.PI / 3)
    c.fillRect(-8, -68, 16, 75)
    c.rotate(Math.PI * 0.65)
    c.fillRect(-6, -88, 12, 95)
    c.fillStyle = '#fe7744'
    c.fillRect(-3, -8, 6, 104)
  })
}
export function kanban(labels: OfficeLabels) {
  return art(512, 296, c => {
    c.fillStyle = '#ece4d5'
    c.fillRect(0, 0, 512, 296)
    const columns = [
      [labels.plan, 3],
      [labels.build, 5],
      [labels.review, 2],
    ] as const
    for (const [i, [heading, count]] of columns.entries()) {
      c.fillStyle = '#514356'
      c.font = '600 25px "Geist Variable", sans-serif'
      c.fillText(heading, 32 + 158 * i, 40, 142)
      if (i) {
        c.fillStyle = '#beadad'
        c.fillRect(i * 158 + 16, 20, 3, 256)
      }
      for (let j = 0; j < count; j++) {
        c.save()
        c.translate(i * 158 + 55 + 72 * (j % 2), 92 + 73 * Math.floor(j / 2))
        c.rotate(Math.sin(i * 4 + j) * 0.1)
        c.shadowBlur = 6
        c.shadowOffsetY = 3
        c.shadowColor = '#44212355'
        c.fillStyle = ['#ffaf56', '#8acbc8', '#ffca55', '#fd8480', '#a4a1ed'][(j + i * 2) % 5]!
        c.fillRect(-30, -30, 60, 59)
        c.fillStyle = '#55374188'
        c.fillRect(-23, -13, 43, 4)
        c.fillRect(-23, -3, 26, 4)
        c.restore()
      }
    }
  })
}
export function editor(i: number) {
  return art(384, 214, (c, w, h) => {
    c.fillStyle = '#102239'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#334261'
    c.fillRect(0, 0, w, 22)
    c.fillRect(0, 0, 32, h)
    const colors = ['#ff9b66', '#72e9d2', '#bc99ff', '#70caff', '#ffd49c']
    colors.slice(0, 3).forEach((col, j) => {
      c.fillStyle = col
      c.fillRect(10 + j * 17, 6, 9, 9)
    })
    for (let j = 0; j < 10; j++) {
      const x = 48 + (j % 3) * 15
      c.fillStyle = colors[(i + j) % 5]!
      c.fillRect(x, 36 + j * 17, 36 + 13 * (j % 5), 8)
      c.fillStyle = colors[(i + j * 3 + 1) % 5]!
      c.fillRect(x + 48 + 13 * (j % 5), 36 + j * 17, 54 + 28 * (j % 4), 8)
    }
  })
}
export function grain() {
  return art(2048, 1360, (c, w, h) => {
    let seed = 3
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 24; i++) {
      const y = (i * h) / 24
      for (let x = -rand() * 470; x < w;) {
        const len = 360 + rand() * 195
        c.fillStyle = ['#d4925f', '#d89a68', '#ce875d', '#e1a573', '#d99867'][Math.floor(rand() * 5)]!
        c.fillRect(x, y, len, h / 24)
        c.fillStyle = '#7e494142'
        c.fillRect(x, y, len, 2.4)
        c.fillRect(x, y, 2, h / 24)
        c.fillStyle = '#ffeab638'
        c.fillRect(x, y + 3, len, 2)
        for (let l = 0; l < 25; l++) {
          c.fillStyle = l % 2 ? '#fad49f40' : '#8c463217'
          c.fillRect(x + rand() * len * 0.66, y + (rand() * h) / 24, rand() * len * 0.33, rand() * 2)
        }
        x += len
      }
    }
    // Occlusion at the baseboards, light cast by the tall windows.
    for (const gradient of [c.createLinearGradient(0, 0, 0, 270), c.createLinearGradient(0, 0, 225, 0)]) {
      gradient.addColorStop(0, '#331834ae')
      gradient.addColorStop(1, '#33183400')
      c.fillStyle = gradient
      c.fillRect(0, 0, w, h)
    }
    const sunlight = c.createLinearGradient(0, 0, 0, h * 0.95)
    sunlight.addColorStop(0, '#ffce82ab')
    sunlight.addColorStop(1, '#fff0ab00')
    c.fillStyle = sunlight
    for (let j = 0; j < 5; j++) {
      const x = 762 + j * 245
      c.beginPath()
      c.moveTo(x, 0)
      c.lineTo(x + 218, 0)
      c.lineTo(x - 462, h)
      c.lineTo(x - 680, h)
      c.fill()
    }
  })
}

export function roomSign(review: boolean, labels: OfficeLabels) {
  return art(672, 138, (c, w, h) => {
    c.fillStyle = '#192339'
    c.fillRect(0, 0, w, h)
    c.fillStyle = review ? '#81ffde' : '#a2dbff'
    c.shadowColor = review ? '#20ceac' : '#3685ff'
    c.shadowBlur = 14
    c.fillRect(0, 0, w, 7)
    c.font = '600 88px "Geist Variable", sans-serif'
    c.fillText(review ? labels.reviewers : labels.workers, review ? 165 : 196, 101, review ? 480 : 450)
    c.lineWidth = 10
    c.lineCap = c.lineJoin = 'round'
    c.strokeStyle = c.fillStyle
    if (review) {
      c.beginPath()
      c.arc(87, 70, 42, 0, Math.PI * 2)
      c.stroke()
      c.stroke(new Path2D('M67 71 L80 85 L108 55'))
    } else {
      c.stroke(new Path2D('M93 48 L68 73 L93 98 M147 48 L172 73 L147 98 M130 33 L110 106'))
    }
  })
}
