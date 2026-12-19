import type { Attachment } from '~/types/chat'

/** Per message. */
export const MAX_ATTACHMENTS = 10
/** Same limit as the backend. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

/** The paragraph that tells the agent where the attached files are. */
export function attachmentNote(files: Pick<Attachment, 'name' | 'path'>[]): string {
  if (!files.length) return ''
  const one = files.length === 1
  return `The user attached ${one ? 'a file' : `${files.length} files`}. Read ${one ? 'it' : 'them'} from disk:\n${files.map(f => `- ${f.name}: ${f.path}`).join('\n')}`
}
