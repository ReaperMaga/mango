package dev.mango.ssh

/**
 * Cuts a byte stream into lines: split on `\n`, a trailing `\r` dropped, each line
 * decoded as UTF-8 only once it is whole (so a character split across reads stays intact).
 * A port of `ios/LineSplitter.swift`: keep the two in step.
 *
 * Each line comes with the number of bytes it took in the stream, its `\n` included (before
 * the `\r` is dropped or bad UTF-8 is replaced): a remote run that is reattached after a dropped
 * connection resumes from the byte count of the whole lines it got (`src/remote/sshBackend.ts`).
 *
 * Agents print single JSON lines of several megabytes, so nothing here is capped and a
 * long line is scanned once: `scanned` remembers how far the search for `\n` got.
 * Not thread-safe: one stream's reader uses it.
 */
internal class LineSplitter {
  class Batch(val lines: List<String>, val sizes: List<Int>)

  private var buffer = ByteArray(0)
  private var length = 0
  private var scanned = 0

  /** Bytes waiting for their line to end. */
  val pending: Int get() = length

  /** Adds bytes and returns the lines they complete, with the bytes each took (its `\n` included). */
  fun push(bytes: ByteArray, offset: Int = 0, count: Int = bytes.size - offset): Batch {
    append(bytes, offset, count)
    val lines = ArrayList<String>()
    val sizes = ArrayList<Int>()
    var start = 0
    var i = scanned
    while (i < length) {
      if (buffer[i] == NEWLINE) {
        lines.add(decode(start, i))
        sizes.add(i + 1 - start)
        start = i + 1
      }
      i += 1
    }
    if (start > 0) {
      System.arraycopy(buffer, start, buffer, 0, length - start)
      length -= start
    }
    scanned = length
    return Batch(lines, sizes)
  }

  /** The last line when the stream ended without a `\n`, if any, and its size in bytes. */
  fun finish(): Pair<String, Int>? {
    val last = if (length == 0) null else Pair(decode(0, length), length)
    buffer = ByteArray(0)
    length = 0
    scanned = 0
    return last
  }

  private fun append(bytes: ByteArray, offset: Int, count: Int) {
    if (count <= 0) return
    val needed = length + count
    if (needed > buffer.size) {
      var size = maxOf(buffer.size * 2, 4096)
      while (size < needed) size *= 2
      buffer = buffer.copyOf(size)
    }
    System.arraycopy(bytes, offset, buffer, length, count)
    length = needed
  }

  private fun decode(start: Int, end: Int): String {
    val stop = if (end > start && buffer[end - 1] == RETURN) end - 1 else end
    return String(buffer, start, stop - start, Charsets.UTF_8)
  }

  private companion object {
    const val NEWLINE: Byte = 0x0A
    const val RETURN: Byte = 0x0D
  }
}
