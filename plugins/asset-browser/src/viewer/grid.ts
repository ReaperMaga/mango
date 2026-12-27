/** The ground under a model: lines every 1, 2 or 5 of the file's own units, fading out. */
import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial } from 'three'

/** The step that puts about ten lines under something `size` large. */
export function gridStep(size: number): number {
  if (!(size > 0) || !Number.isFinite(size)) return 1
  const rough = size / 8
  const power = 10 ** Math.floor(Math.log10(rough))
  const lead = rough / power
  return (lead < 1.5 ? 1 : lead < 3.5 ? 2 : lead < 7.5 ? 5 : 10) * power
}

export type Grid = Mesh<PlaneGeometry, ShaderMaterial>

/** `reach`: how far it is seen, in the scene's units; the uniforms place its lines. */
export function makeGrid(reach: number): Grid {
  const material = new ShaderMaterial({
    uniforms: { step: { value: 1 }, origin: { value: [0, 0] }, reach: { value: reach }, line: { value: new Color(0x808080) } },
    vertexShader: `varying vec2 at;
      void main() { vec4 world = modelMatrix * vec4(position, 1.0); at = world.xz; gl_Position = projectionMatrix * viewMatrix * world; }`,
    fragmentShader: `varying vec2 at; uniform float step; uniform float reach; uniform vec2 origin; uniform vec3 line;
      float lines(vec2 p) {
        vec2 width = max(fwidth(p), 1e-6);
        vec2 near = abs(fract(p - 0.5) - 0.5) / width;
        // Where lines come closer than pixels they would flicker: they fade into nothing instead.
        vec2 seen = (1.0 - min(near, 1.0)) * (1.0 - smoothstep(0.25, 0.6, width));
        return max(seen.x, seen.y);
      }
      void main() {
        vec2 p = (at - origin) / step;
        float alpha = max(lines(p) * 0.45, lines(p / 5.0)) * (1.0 - smoothstep(0.15, 1.0, length(at) / reach));
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(line, alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  })
  material.allowOverride = false
  const grid = new Mesh(new PlaneGeometry(reach * 2, reach * 2), material)
  grid.rotation.x = -Math.PI / 2
  grid.renderOrder = -1
  return grid
}
