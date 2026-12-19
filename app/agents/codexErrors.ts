/** Match the specific provider refusal, including older chats where Mango cut off the access link. */
export function isDaybreakError(message?: string): boolean {
  return /^(?:Codex error:\s*)?This content was flagged for possible cybersecurity risk\b/i.test(message?.trim() ?? '')
}
