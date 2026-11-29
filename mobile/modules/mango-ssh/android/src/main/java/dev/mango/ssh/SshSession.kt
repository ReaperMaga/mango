package dev.mango.ssh

import java.io.IOException
import java.io.InputStream
import java.util.ArrayDeque
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import net.schmizz.sshj.common.ErrorNotifiable
import net.schmizz.sshj.connection.ConnectionException
import net.schmizz.sshj.connection.channel.direct.Session
import net.schmizz.sshj.connection.channel.direct.Signal

/**
 * What a session reports. Each stream's callbacks come from that stream's own reader thread,
 * in order; `exit` comes once, after both streams ended. A port of `SessionSink` in
 * `ios/SshSession.swift`.
 */
internal interface SessionSink {
  fun stdout(bytes: ByteArray, count: Int)
  fun stderr(bytes: ByteArray, count: Int)
  /** The server sent EOF on this stream (or the channel closed): no more output will come on it. */
  fun ended(stderr: Boolean) {}
  /**
   * Once, when the channel of a command that ran has closed: the exit status, null when it
   * was killed by a signal or none was sent. A command that never started reports nothing
   * here: its `start` fails instead.
   */
  fun exit(code: Int?)
}

/** Runs tasks one after another on a shared pool: a stream's writes reach the server in the order they were asked. */
private class SerialExecutor(private val pool: Executor) : Executor {
  private val tasks = ArrayDeque<Runnable>()
  private var running = false

  override fun execute(task: Runnable) {
    synchronized(this) {
      tasks.add(task)
      if (running) return
      running = true
    }
    pool.execute(::drain)
  }

  private fun drain() {
    while (true) {
      val next = synchronized(this) {
        tasks.poll() ?: run {
          running = false
          null
        }
      } ?: return
      try {
        next.run()
      } catch (_: Throwable) {
      }
    }
  }
}

/** A running exec channel. */
internal class SshSession private constructor(
  private val lease: SshConnection.Lease,
  private val command: Session.Command,
) {
  /** Completes once the channel has closed and `exit` was reported. */
  val closed = CompletableFuture<Unit>()
  private val writes = SerialExecutor(SshThreads.io)
  private val killed = AtomicBoolean(false)

  private fun pump(sink: SessionSink) {
    val streams = AtomicInteger(2)
    fun reader(input: InputStream, stderr: Boolean) = SshThreads.io.execute {
      val buffer = ByteArray(32 * 1024)
      try {
        while (true) {
          val n = input.read(buffer)
          if (n < 0) break
          if (n > 0) guarded { if (stderr) sink.stderr(buffer, n) else sink.stdout(buffer, n) }
        }
      } catch (_: IOException) {
        // The channel or the connection went: the stream ends here.
      }
      guarded { sink.ended(stderr) }
      if (streams.decrementAndGet() == 0) finish(sink)
    }
    reader(command.inputStream, stderr = false)
    reader(command.errorStream, stderr = true)
  }

  /** Both streams ended: wait for the channel to close, then report how the command ended. */
  private fun finish(sink: SessionSink) {
    try {
      command.join()
    } catch (_: Throwable) {
    }
    val code = if (command.exitSignal != null) null else command.exitStatus
    if (command.isOpen) quietly { command.close() }
    lease.done()
    guarded { sink.exit(code) }
    closed.complete(Unit)
  }

  /** Raw text to stdin, in order with the other writes. */
  fun write(text: String, done: (Throwable?) -> Unit) = writes.execute {
    done(
      try {
        val out = command.outputStream
        out.write(text.toByteArray(Charsets.UTF_8))
        out.flush()
        null
      } catch (e: Throwable) {
        e
      })
  }

  /** Sends EOF: the command sees its stdin end. Nothing to do when the command is gone already. */
  fun closeStdin(done: (Throwable?) -> Unit) = writes.execute {
    done(
      try {
        command.outputStream.close()
        null
      } catch (e: Throwable) {
        if (command.isOpen) e else null
      })
  }

  /** Asks the command to stop, then closes the channel. Returns at once; the work happens off this thread. */
  fun kill() = close(signal = true)

  /** Closes the channel (after a TERM when `signal`). */
  fun close(signal: Boolean) {
    if (!killed.compareAndSet(false, true)) return
    SshThreads.io.execute {
      if (signal) quietly { command.signal(Signal.TERM) }
      try {
        command.close()
      } catch (_: Throwable) {
        // The server did not answer the close (the connection may be dead): end the streams here.
        quietly { (command as? ErrorNotifiable)?.notifyError(ConnectionException("The channel was closed.")) }
      }
    }
  }

  companion object {
    /**
     * Opens a session on the pool's connection for `target` and starts `command` in it.
     * Returns once the server runs it; output waits in the channel's buffers until then.
     */
    fun start(target: SshTarget, command: String, sink: SessionSink, seed: SeedSource): SshSession {
      val lease = SshPool.openSession(target, seed)
      val running = try {
        lease.session.exec(command)
      } catch (e: Throwable) {
        quietly { lease.session.close() }
        lease.done()
        // A failed reply on a live channel is the server saying no ("Request failed").
        if (e is ConnectionException && !isClosed(e) && e.cause == null) throw SshProblem.ExecRefused()
        throw e
      }
      return SshSession(lease, running).also { it.pump(sink) }
    }

    /**
     * Runs a command to its end and captures its output (`run` in the JS API). The timeout
     * covers connecting too; on a timeout or too much output the channel is closed.
     */
    fun run(
      target: SshTarget, command: String, stdin: String?, timeoutMs: Long, maxBytes: Int, seed: SeedSource,
    ): CompletableFuture<RunOutput> {
      val result = CompletableFuture<RunOutput>()
      val stdout = Bytes()
      val stderr = Bytes()
      val sink = object : SessionSink {
        override fun stdout(bytes: ByteArray, count: Int) {
          if (result.isDone) return
          synchronized(stdout) { stdout.add(bytes, count) }
          if (stdout.size > maxBytes) result.completeExceptionally(SshProblem.OutputTooLarge(maxBytes))
        }

        override fun stderr(bytes: ByteArray, count: Int) {
          // stderr only explains failures: keep its last part should it run on and on.
          synchronized(stderr) {
            stderr.add(bytes, count)
            if (stderr.size > 1 shl 20) stderr.keepLast(1 shl 19)
          }
        }

        override fun exit(code: Int?) {
          val out = synchronized(stdout) { stdout.text() }
          val err = synchronized(stderr) { stderr.text() }
          result.complete(RunOutput(code, out, err))
        }
      }
      val deadline = SshThreads.timer.schedule({
        result.completeExceptionally(SshProblem.TimedOut("The command"))
      }, timeoutMs, TimeUnit.MILLISECONDS)
      result.whenComplete { _, _ -> deadline.cancel(false) }

      SshThreads.io.execute {
        try {
          val session = start(target, command, sink, seed)
          result.whenComplete { _, error -> if (error != null) session.close(signal = false) }
          if (!stdin.isNullOrEmpty()) session.writeNow(stdin)
          session.closeStdinNow()
        } catch (e: Throwable) {
          result.completeExceptionally(e)
        }
      }
      return result
    }
  }

  private fun writeNow(text: String) {
    val done = CompletableFuture<Throwable?>()
    write(text) { done.complete(it) }
    done.get()?.let { throw it }
  }

  private fun closeStdinNow() {
    val done = CompletableFuture<Throwable?>()
    closeStdin { done.complete(it) }
    done.get()?.let { throw it }
  }
}

/** What `run` returns. */
internal class RunOutput(val code: Int?, val stdout: String, val stderr: String)

/** A growable byte buffer. */
private class Bytes {
  private var data = ByteArray(0)
  var size = 0
    private set

  fun add(bytes: ByteArray, count: Int) {
    if (size + count > data.size) data = data.copyOf(maxOf(size + count, data.size * 2, 4096))
    System.arraycopy(bytes, 0, data, size, count)
    size += count
  }

  fun keepLast(n: Int) {
    if (size <= n) return
    System.arraycopy(data, size - n, data, 0, n)
    size = n
  }

  fun text() = String(data, 0, size, Charsets.UTF_8)
}

private inline fun guarded(body: () -> Unit) {
  try {
    body()
  } catch (_: Throwable) {
  }
}

private inline fun quietly(body: () -> Unit) {
  try {
    body()
  } catch (_: Throwable) {
  }
}
