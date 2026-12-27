/** The package that was looked into last: importing from its preview does not read it a second time. */

import type { Transfer } from '../data/source.ts'
import { listPackage, type PackageInput, type PackageListing } from './package.ts'

let last: { id: string; listing: PackageListing } | null = null

export async function listingOf(input: PackageInput, t: Transfer = {}): Promise<PackageListing> {
  if (input.id && last?.id === input.id) return last.listing
  const listing = await listPackage(input, t)
  if (input.id) last = { id: input.id, listing }
  return listing
}
