// Heights are contours measured from the top of a 1080 x 200 panorama.
const covers = new Map<string, HTMLCanvasElement>()
export function paintCover(canvas: HTMLCanvasElement, version: string) {
  const w = 1080, h = 200
  canvas.width = 2*w
  canvas.height = 2*h
  const g = canvas.getContext('2d')!
  if (covers.has(version)) return g.drawImage(covers.get(version)!,0,0)
  g.scale(2,2)
  let seed = 3926
  function rnd() { seed = seed * 16807 % 2147483647; return seed / 2147483647 }
  function fill(color: string) { g.fillStyle = color; g.fill() }
  function path(color: string, d: string) { g.fillStyle = color; g.fill(new Path2D(d)) }
  const night = version === 'dusk'
  // Pigments for the sky, distant ridges, lake and pine forests in the two prints.
  const ink = night
    ? ['#344769','#b093a1','#ffd2a1','#a08088','#756581','#554f6f','#383753','#22253f','#12162d'] as const
    : ['#ee985d','#fec781','#ffe7ac','#e9a364','#ce7750','#9c5141','#663d38','#382b2d','#1b1b20'] as const
  const sky=g.createLinearGradient(0,0,0,132)
  sky.addColorStop(0,ink[0]); sky.addColorStop(.74,ink[1]); sky.addColorStop(1,ink[2])
  g.fillStyle=sky; g.fillRect(0,0,w,h)
  const xSun=night ? 421 : 712, ySun=73
  const glow=g.createRadialGradient(xSun,ySun,30,xSun,ySun,270)
  glow.addColorStop(0,'#ffecaa88'); glow.addColorStop(1,'#ffd3a000')
  g.fillStyle=glow; g.fillRect(0,0,w,h)
  // Long, fine windswept clouds.
  for(let i=0;i<29;i++){
    const x=rnd()*w-65, y=rnd()*86, len=32+rnd()*173
    g.beginPath(); g.moveTo(x,y)
    g.lineTo(x+len*.6,y-rnd()*1.8);g.lineTo(x+len,y-1.6);g.lineTo(x+len*.3,y+.4)
    fill('#ffe8b858')
  }
  g.beginPath();g.arc(xSun,ySun,42,0,Math.PI*2);fill('#fff5ce')
  function pine(x: number, y: number, height: number, color: string) {
    const half=height*(.085+rnd()*.085)
    g.beginPath();g.moveTo(x,y-height)
    for (let a=1;a<15;a++) {
      const t=a/15, f=half*t
      g.lineTo(x+f*(.65+rnd()*.66),y-height*(1-t))
      g.lineTo(x+f*.42,y-height*(1-t)-rnd()*height*.07)
    }
    g.lineTo(x+.5,y+1);g.lineTo(x-.5,y+1)
    for(let a=14;a>0;a--){
      const t=a/15, f=half*t
      g.lineTo(x-f*(.65+rnd()*.66),y-height*(1-t))
      g.lineTo(x-f*.42,y-height*(1-t)-rnd()*height*.07)
    }
    fill(color)
  }
  function ridge(points: [number, number][], color: string, roughness: number, trees=0) {
    const ys: [number, number][] = []
    function segment(x: number, y: number, u: number, v: number, r: number) {
      if (Math.abs(u-x)<1) {ys.push([x,y]);return}
      const mid=(x+u)/2, slope=(y+v)/2+(rnd()-.5)*r
      segment(x,y,mid,slope,r*.62);segment(mid,slope,u,v,r*.62)
    }
    for (let i=1;i<points.length;i++) segment(...points[i-1]!, ...points[i]!,roughness)
    g.beginPath();g.moveTo(0,h)
    for(const [x,y] of ys) g.lineTo(x,y)
    g.lineTo(w,h);fill(color)
    if(trees) for (const [x,y] of ys) {
      const size=trees*(.12+Math.abs(x-599)/520)**1.85
      if(rnd()<Math.min(1,8/size)) pine(x,y+size*.075,1+size*(.07+rnd()**2*.89),color)
    }
  }
  ridge([[0,28],[123,75],[192,54],[244,73],[291,55],[336,91],[420,60],[485,89],[513,78],[548,93],[610,67],[646,81],[687,95],[720,88],[746,91],[780,80],[845,61],[900,82],[990,43],[1080,25]],ink[3],11)
  ridge([[0,58],[67,34],[125,68],[182,81],[243,48],[289,77],[361,84],[403,101],[446,87],[503,108],[550,92],[604,109],[665,91],[705,114],[771,94],[838,51],[864,46],[889,58],[935,32],[994,69],[1080,45]],ink[4],12)
  ridge([[0,20],[116,72],[192,83],[237,70],[350,99],[410,110],[463,105],[566,127],[653,116],[682,121],[770,108],[802,92],[850,98],[919,73],[968,76],[1050,50],[1080,43]],ink[5],9,5)
  // The pale water sits between the near ridges.
  g.fillStyle=ink[2];g.fillRect(0,132,w,h)
  for(let i=0;i<950;i++){
    g.fillStyle=rnd()>.3?ink[3]:ink[5]
    g.globalAlpha=rnd()*.62;g.fillRect(275+rnd()*560,132+rnd()*68,2+rnd()*48,rnd()*.92)
  }
  g.globalAlpha=1
  ridge([[0,47],[64,52],[113,70],[168,69],[245,100],[327,110],[378,126],[490,139],[623,141],[456,147],[395,151],[224,182],[144,215],[1034,216],[970,157],[729,150],[655,146],[739,137],[800,121],[883,111],[969,87],[1080,68]],ink[6],4,13)
  ridge([[0,85],[87,86],[194,120],[248,124],[345,151],[491,161],[546,164],[412,170],[391,175],[296,182],[162,210],[870,214],[741,185],[612,173],[708,162],[759,161],[781,151],[857,138],[936,102],[1018,86],[1080,80]],ink[7],3,28)
  ridge([[0,112],[86,152],[133,157],[208,162],[308,184],[369,195],[515,208],[637,215],[800,178],[908,165],[990,139],[1080,128]],ink[8],5,57)
  for(const [x,y,s] of [[15,151,121],[42,164,92],[51,160,63],[100,164,70],[106,163,52],[147,166,43],[176,174,55],[1029,160,90],[1076,150,129],[1053,141,60],[1004,160,56],[950,165,49],[971,173,68]] as const) pine(x,y,s,ink[8])
  // Distant swifts above the saddle.
  for(const [x,y,s] of [[438,36,1.08],[463,31,.7],[477,46,.6],[407,48,.68],[785,52,.51]] as const){
    g.save();g.translate(x,y);g.scale(s,s)
    path(ink[7],'M-10 -3 Q-3 -3 0 1 Q4 -4 10 -4 Q4 -2 0 4 Q-4 -1 -10 -3');g.restore()
  }
  const pixels=g.getImageData(0,0,w*2,h*2)
  for(let i=0;i<pixels.data.length;i+=4){
    const n=(rnd()+rnd()-1)*16
    for(let channel=0;channel<3;channel++) pixels.data[i+channel] = pixels.data[i+channel]! + n
  }
  g.putImageData(pixels,0,0)
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  copy.getContext('2d')?.drawImage(canvas, 0, 0)
  covers.set(version, copy)
}
