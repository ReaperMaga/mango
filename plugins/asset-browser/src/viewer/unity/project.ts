/**
 * The other files of the project a Unity file is from, by the ids their `.meta` files have. Asked for through the same door as a
 * model's textures, by paths of their own that no file of a collection can have:
 *
 *   unity:meta              the `.meta` of the file that is read
 *   unity:<guid>            the file with this id, as a `File` with its name
 *   unity:<guid>/meta       and its `.meta`
 *   unity:<guid>/at/<path>  what that file means by a path
 */
import { LIMITS, tooLarge } from '../formats.ts'
import type { Ask } from '../parse.ts'
import { asMap, readYaml, type YamlMap } from './yaml.ts'

export const byGuid = (guid: string) => `unity:${guid}`
const NAMED = /^unity:([0-9a-f]{32})(?:\/(meta)|\/at\/(.+))?$/s

export interface Named { guid: string; meta: boolean; path: string | null }
/** What one of the paths above asks for; null for any other path. */
export function unityPath(path: string): Named | null {
  const found = NAMED.exec(path)
  return found && { guid: found[1]!, meta: !!found[2], path: found[3] ?? null }
}

/** The ids among paths. */
export const guidsOf = (paths: Iterable<string>): string[] => [...new Set([...paths].map(p => unityPath(p)).filter(n => n !== null && !n.meta && n.path === null).map(n => n!.guid))]

/** Unity's own things (`…e…`, `…f…`) and those of its packages, which are in no project. */
const UNITYS = /^0{15,}|^31321ba15b8f8eb4c954353edc038b1d$/
export const isUnitys = (guid: string) => UNITYS.test(guid)

const AT_ONCE = 8
const MOST = 5000
const META_BYTES = 8e6

export class Project {
  /** What was asked for and is nowhere, by its paths. */
  readonly missing = new Set<string>()
  private readonly files = new Map<string, Promise<File | null>>()
  private readonly metas = new Map<string, Promise<YamlMap>>()
  private readonly waiting: (() => void)[] = []
  private readonly ask: Ask
  private asking = 0
  private bytes = 0

  constructor(ask: Ask) { this.ask = ask }

  file(guid: string): Promise<File | null> {
    let found = this.files.get(guid)
    if (!found) {
      if (this.files.size >= MOST) throw tooLarge()
      this.files.set(guid, found = this.fetch(guid))
    }
    return found
  }

  private async fetch(guid: string): Promise<File | null> {
    if (isUnitys(guid)) return null
    const blob = await this.get(byGuid(guid))
    if (!blob) {
      this.missing.add(byGuid(guid))
      return null
    }
    this.bytes += blob.size
    if (this.bytes > LIMITS.unpacked) throw tooLarge()
    return blob instanceof File ? blob : new File([blob], '')
  }

  /** How Unity was told to import a file (none: the one that is read): what is in its `.meta` below the id. */
  importer(guid?: string): Promise<YamlMap> {
    const path = guid ? `${byGuid(guid)}/meta` : 'unity:meta'
    let found = this.metas.get(path)
    if (!found) this.metas.set(path, found = this.settings(path))
    return found
  }

  private async settings(path: string): Promise<YamlMap> {
    const blob = await this.get(path)
    if (!blob || blob.size > META_BYTES) return asMap(undefined)
    try {
      const whole = readYaml(await blob.text())
      return asMap(Object.entries(whole).find(([key]) => /Importer$/.test(key))?.[1])
    } catch {
      return asMap(undefined)
    }
  }

  async get(path: string): Promise<Blob | null> {
    if (this.asking >= AT_ONCE) await new Promise<void>(go => this.waiting.push(go))
    else this.asking++
    try {
      return await this.ask(path)
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.asking--
    }
  }
}
