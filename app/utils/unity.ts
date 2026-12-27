/**
 * The Unity Editor a Unity environment installs (`env_install`'s `unity`): the values checked as the
 * backend checks them (`valid_unity_version`, `valid_unity_changeset`, `UNITY_MODULES` in
 * crates/mango-envs/src/lib.rs), for messages while typing, and what a project or a link says. Plain
 * Node, no imports but types.
 */

/** Unity Hub's module ids Mango offers, in the order shown. Android comes with its SDK, NDK and JDK. */
export const UNITY_MODULES = ['linux-il2cpp', 'linux-server', 'windows-mono', 'mac-mono', 'android', 'ios', 'webgl', 'documentation'] as const
export type UnityModule = typeof UNITY_MODULES[number]

/** `6000.0.23f1`, `2022.3.50f1`: year or major, minor, patch, then an alpha, beta, final or patch release. */
export const validUnityVersion = (s: string) => /^\d{4}\.\d{1,3}\.\d{1,3}[abfp]\d{1,3}$/.test(s)

/** The 12 lower-case hex digits after a version: `1c4764c07fb4`. */
export const validUnityChangeset = (s: string) => /^[0-9a-f]{12}$/.test(s)

export const validUnityModule = (s: string): s is UnityModule => (UNITY_MODULES as readonly string[]).includes(s)

export interface UnityBuild {
  version: string
  /** null when only the version was given. */
  changeset: string | null
}

/**
 * A version as people paste it: `6000.0.23f1`, `6000.0.23f1 (1c4764c07fb4)` (ProjectVersion.txt, the
 * Editor's About box), or a `unityhub://6000.0.23f1/1c4764c07fb4` link from Unity's download archive.
 * null when it is none of these.
 */
export function parseUnityBuild(raw: string): UnityBuild | null {
  const s = raw.trim()
  const link = /^unityhub:\/\/([^/\s]+)\/([0-9a-f]{12})\/?$/i.exec(s)
  const withRevision = /^(\S+)\s*\(([0-9a-fA-F]{12})\)$/.exec(s)
  const [version, changeset] = link ? [link[1]!, link[2]!] : withRevision ? [withRevision[1]!, withRevision[2]!] : [s, null]
  if (!validUnityVersion(version)) return null
  return { version, changeset: changeset?.toLowerCase() ?? null }
}

/**
 * The Editor a project was last saved with, from its `ProjectSettings/ProjectVersion.txt`:
 * `m_EditorVersionWithRevision: 6000.0.23f1 (1c4764c07fb4)` gives both, `m_EditorVersion` (older
 * files have only that line) the version alone. null when the file says neither.
 */
export function projectUnityBuild(text: string): UnityBuild | null {
  const line = (key: string) => new RegExp(`^${key}:[ \\t]*(.+?)[ \\t]*$`, 'm').exec(text)?.[1]
  const full = line('m_EditorVersionWithRevision')
  const withRevision = full ? parseUnityBuild(full) : null
  if (withRevision?.changeset) return withRevision
  const plain = line('m_EditorVersion')
  return plain ? parseUnityBuild(plain) : withRevision
}
