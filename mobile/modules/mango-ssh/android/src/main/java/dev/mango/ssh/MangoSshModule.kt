package dev.mango.ssh

import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap

/**
 * The SSH transport behind `src/ssh/native.ts` (contract: `src/ssh/types.ts`), on sshj. A port of
 * `ios/MangoSshModule.swift`: the same functions, results, events and messages.
 *
 * Every call does its work on `SshThreads.io`, never the main thread or Expo's module queue
 * (a connection can take 15 s). Promises are settled by hand (`reject("ERR_SSH", message)`), so
 * JavaScript gets the plain message.
 */
class MangoSshModule : Module() {
  /** Streams started by `exec`, by the id JavaScript gave them. */
  private val processes = ConcurrentHashMap<String, SshSession>()

  private val keys by lazy {
    SshKeyStore(requireNotNull(appContext.reactContext) { "The app has no context." }.applicationContext)
  }

  override fun definition() = ModuleDefinition {
    Name("MangoSsh")

    // `{ id, stream: "stdout" | "stderr", lines: string[], sizes: number[], partial?: true }`: whole
    // lines, in order, with the bytes each took (`\n` included); `partial`: the stream ended in the
    // middle of this (single) last line.
    // `{ id, code: number | null }`: once, after the last lines.
    Events("onLines", "onExit")

    OnDestroy {
      processes.values.forEach { it.kill() }
      processes.clear()
    }

    AsyncFunction("importKey") { keyId: String, seed: String, promise: Promise ->
      settle(promise) {
        val raw = SshKeyFormat.base64url(seed)
        if (raw == null || raw.size != 32) throw SshFailure("That key is damaged. Copy the whole share link again.")
        try {
          keys.save(keyId, raw, "")
        } finally {
          raw.fill(0)
        }
        null
      }
    }

    AsyncFunction("generateKey") { keyId: String, comment: String, promise: Promise ->
      settle(promise) {
        val seed = ByteArray(32).also { SecureRandom().nextBytes(it) }
        try {
          keys.save(keyId, seed, comment)
          SshKeyFormat.publicLine(SshKeyFormat.publicKey(seed), comment)
        } finally {
          seed.fill(0)
        }
      }
    }

    AsyncFunction("publicKey") { keyId: String, promise: Promise ->
      settle(promise) {
        val stored = keys.load(keyId) ?: return@settle null
        try {
          SshKeyFormat.publicLine(SshKeyFormat.publicKey(stored.seed), stored.comment)
        } finally {
          stored.seed.fill(0)
        }
      }
    }

    AsyncFunction("deleteKey") { keyId: String, promise: Promise ->
      settle(promise) {
        keys.delete(keyId)
        null
      }
    }

    AsyncFunction("probeHostKey") { host: String, port: Int, promise: Promise ->
      settle(promise, host, port) {
        supported()
        val (type, blob) = hostKeyBlob(SshConnection.probeHostKey(host, port))
        mapOf("type" to type, "key" to SshKeyFormat.base64(blob), "fingerprint" to SshKeyFormat.fingerprint(blob))
      }
    }

    AsyncFunction("run") { endpoint: EndpointRecord, command: String, options: RunOptionsRecord, promise: Promise ->
      val target = endpoint.target
      try {
        supported()
        val timeout = options.timeoutMs?.let { maxOf(1.0, it).toLong() } ?: 30_000L
        val maxBytes = options.maxBytes?.let { it.coerceIn(0.0, Int.MAX_VALUE.toDouble()).toInt() } ?: (64 shl 20)
        SshSession.run(target, command, options.stdin, timeout, maxBytes, seedFor(target.keyId))
          .whenComplete { out, error ->
            if (error != null) {
              promise.reject("ERR_SSH", explain(unwrap(error), target.host, target.port).message, null)
            } else {
              promise.resolve(mapOf("code" to out.code, "stdout" to out.stdout, "stderr" to out.stderr))
            }
          }
      } catch (e: Throwable) {
        promise.reject("ERR_SSH", explain(e, target.host, target.port).message, null)
      }
    }

    AsyncFunction("exec") { id: String, endpoint: EndpointRecord, command: String, promise: Promise ->
      val target = endpoint.target
      settle(promise, target.host, target.port) {
        supported()
        val session = SshSession.start(target, command, streamSink(id), seedFor(target.keyId))
        // Forgotten when it closes, which may have happened already for a short command.
        processes[id] = session
        session.closed.thenRun { processes.remove(id, session) }
        null
      }
    }

    AsyncFunction("write") { id: String, data: String, promise: Promise ->
      val session = processes[id]
      if (session == null) finished(promise) else session.write(data) { error -> answer(promise, error) }
    }

    AsyncFunction("closeStdin") { id: String, promise: Promise ->
      val session = processes[id]
      if (session == null) finished(promise) else session.closeStdin { error -> answer(promise, error) }
    }

    AsyncFunction("kill") { id: String, promise: Promise ->
      processes.remove(id)?.kill()
      promise.resolve(null)
    }

    AsyncFunction("disconnect") { endpoint: EndpointRecord, promise: Promise ->
      val target = endpoint.target
      SshThreads.io.execute {
        SshPool.disconnect(target)
        promise.resolve(null)
      }
    }
  }

  /** Reads the key from the store when a connection needs it, never earlier. */
  private fun seedFor(keyId: String): SeedSource = { keys.seed(keyId) }

  /**
   * Turns a stream's output into `onLines` events (one per read, not per line, to keep the
   * bridge quiet) and its end into one `onExit`. Each event carries the bytes every line took
   * (`sizes`, `\n` included); the unfinished last line of a stream that ended is sent on its
   * own, marked `partial`.
   */
  private fun streamSink(id: String): SessionSink = object : SessionSink {
    private val out = LineSplitter()
    private val err = LineSplitter()

    private fun emit(stream: String, lines: List<String>, sizes: List<Int>, partial: Boolean) {
      if (lines.isEmpty()) return
      val event = mutableMapOf<String, Any?>("id" to id, "stream" to stream, "lines" to lines, "sizes" to sizes)
      if (partial) event["partial"] = true
      sendEvent("onLines", event)
    }

    private fun flush(stderr: Boolean) {
      val last = (if (stderr) err else out).finish() ?: return
      emit(if (stderr) "stderr" else "stdout", listOf(last.first), listOf(last.second), true)
    }

    override fun stdout(bytes: ByteArray, count: Int) {
      val batch = out.push(bytes, 0, count)
      emit("stdout", batch.lines, batch.sizes, false)
    }

    override fun stderr(bytes: ByteArray, count: Int) {
      val batch = err.push(bytes, 0, count)
      emit("stderr", batch.lines, batch.sizes, false)
    }

    override fun ended(stderr: Boolean) = flush(stderr)

    override fun exit(code: Int?) {
      flush(false)
      flush(true)
      sendEvent("onExit", mapOf("id" to id, "code" to code))
    }
  }
}

/** An endpoint as JavaScript passes it (`SshEndpoint`). */
class EndpointRecord : Record {
  @Field val host: String = ""
  @Field val port: Int = 22
  @Field val user: String = ""
  @Field val keyId: String = ""
  @Field val hostKey: String = ""

  internal val target: SshTarget get() = SshTarget(host, port, user, keyId, hostKey)
}

class RunOptionsRecord : Record {
  @Field val stdin: String? = null
  @Field val timeoutMs: Double? = null
  @Field val maxBytes: Double? = null
}

/**
 * sshj parses host keys with `java.util.Base64`, which Android has from 8.0 (API 26) on; below
 * that every connection would crash in the key exchange. The app's minSdkVersion is 26
 * (expo-build-properties in app.json), so this only guards against that being lowered.
 */
private fun supported() {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
    throw SshFailure("SSH needs Android 8.0 or later; this device runs an older version.")
  }
}

private fun unwrap(error: Throwable): Throwable =
  if (error is java.util.concurrent.CompletionException || error is java.util.concurrent.ExecutionException) error.cause ?: error else error

private fun finished(promise: Promise) {
  promise.reject("ERR_SSH", "That command has already finished.", null)
}

private fun answer(promise: Promise, error: Throwable?) {
  if (error == null) promise.resolve(null) else promise.reject("ERR_SSH", explain(error, "", 0).message, null)
}

private fun settle(promise: Promise, host: String = "", port: Int = 0, body: () -> Any?) {
  SshThreads.io.execute {
    val value = try {
      body()
    } catch (e: Throwable) {
      promise.reject("ERR_SSH", explain(unwrap(e), host, port).message, null)
      return@execute
    }
    promise.resolve(value)
  }
}
