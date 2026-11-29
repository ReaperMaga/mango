package dev.mango.ssh

import java.net.InetAddress
import java.net.Socket
import java.security.KeyFactory
import java.security.PrivateKey
import java.security.Provider
import java.security.PublicKey
import java.security.Security
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.ThreadFactory
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.net.SocketFactory
import net.schmizz.keepalive.KeepAliveProvider
import net.schmizz.keepalive.KeepAliveRunner
import net.schmizz.sshj.DefaultConfig
import net.schmizz.sshj.SSHClient
import net.schmizz.sshj.common.Buffer
import net.schmizz.sshj.common.KeyType
import net.schmizz.sshj.common.SecurityUtils
import net.schmizz.sshj.connection.channel.OpenFailException
import net.schmizz.sshj.connection.channel.direct.Session
import net.schmizz.sshj.transport.verification.HostKeyVerifier
import net.schmizz.sshj.userauth.keyprovider.KeyProvider
import net.schmizz.sshj.userauth.UserAuthException
import net.schmizz.sshj.userauth.method.AuthPublickey
import com.hierynomus.sshj.key.KeyAlgorithms
import org.bouncycastle.jce.provider.BouncyCastleProvider

/**
 * Where to connect and as whom. Everything is part of the key, so a different key or a
 * re-pinned host never reuses a connection made under the old one.
 */
internal data class SshTarget(
  val host: String,
  val port: Int,
  val user: String,
  val keyId: String,
  /** The pinned host key: base64 of the `ssh-ed25519` blob. */
  val hostKey: String,
)

/** Reads a key's 32-byte seed when a connection needs it, never earlier. */
internal typealias SeedSource = () -> ByteArray

internal object SshTiming {
  const val CONNECT_TIMEOUT_MS = 15_000L
  const val SESSION_TIMEOUT_MS = 10_000L
  /** keepalive@openssh.com every 10 s, three unanswered end the connection: a connection that died
   *  silently (the phone changed networks or slept) is found within about half a minute, much like the
   *  desktop's ServerAliveInterval and the iOS module's TCP keepalives. */
  const val KEEPALIVE_INTERVAL_S = 10
  const val KEEPALIVE_COUNT = 3
}

/** Threads for the blocking I/O (sshj is stream based), never the main thread. */
internal object SshThreads {
  private fun named(prefix: String) = object : ThreadFactory {
    private val n = AtomicInteger()
    override fun newThread(r: Runnable) = Thread(r, "$prefix-${n.incrementAndGet()}").apply { isDaemon = true }
  }

  val io = Executors.newCachedThreadPool(named("mango-ssh"))
  val timer = ScheduledThreadPoolExecutor(1, named("mango-ssh-timer")).apply { removeOnCancelPolicy = true }
}

/**
 * sshj takes its crypto from a JCA provider named "BC". Android ships a cut-down BouncyCastle
 * under that name (no Ed25519, no X25519), so the full one from the app replaces it. It is
 * added last: nothing that asks for an algorithm without naming a provider sees a change.
 */
internal object SshSecurity {
  @Volatile private var installed = false

  @Synchronized
  fun install() {
    if (installed) return
    val current: Provider? = Security.getProvider(BouncyCastleProvider.PROVIDER_NAME)
    if (current !is BouncyCastleProvider) {
      Security.removeProvider(BouncyCastleProvider.PROVIDER_NAME)
      Security.addProvider(BouncyCastleProvider())
    }
    SecurityUtils.setSecurityProvider(BouncyCastleProvider.PROVIDER_NAME)
    installed = true
  }

  /** An Ed25519 key pair from its seed, as JCA keys sshj signs with. */
  fun keyPair(seed: ByteArray): Pair<PrivateKey, PublicKey> {
    install()
    val factory = KeyFactory.getInstance("Ed25519", BouncyCastleProvider.PROVIDER_NAME)
    val private = factory.generatePrivate(PKCS8EncodedKeySpec(PKCS8_ED25519 + seed))
    val public = factory.generatePublic(X509EncodedKeySpec(X509_ED25519 + SshKeyFormat.publicKey(seed)))
    return private to public
  }

  private val PKCS8_ED25519 = hex("302e020100300506032b657004220420")
  private val X509_ED25519 = hex("302a300506032b6570032100")

  private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}

/** The SSH wire blob of a host key, and its `ssh-…` type. */
internal fun hostKeyBlob(key: PublicKey): Pair<String, ByteArray> =
  KeyType.fromKey(key).toString() to Buffer.PlainBuffer().putPublicKey(key).compactData

/**
 * One authenticated connection. Sessions (exec channels) are opened on it; OpenSSH allows
 * ten per connection (`MaxSessions`), so the pool opens another one past `capacity`.
 */
internal class SshConnection(private val client: SSHClient) {
  // `sessions` counts slots taken (opening or open), `open` the sessions the server accepted.
  private var sessions = 0
  private var open = 0
  private var capacity = 8

  val isActive: Boolean get() = client.isConnected && client.isAuthenticated

  /** Takes a session slot, false when there is none left. */
  @Synchronized
  fun reserve(): Boolean {
    if (sessions >= capacity) return false
    sessions += 1
    return true
  }

  @Synchronized
  fun release() {
    sessions = maxOf(0, sessions - 1)
  }

  val sessionCount: Int @Synchronized get() = sessions

  /** The server turned a session down while the connection is fine: it takes no more than it has open now. */
  @Synchronized
  fun markFull() {
    capacity = maxOf(1, open)
  }

  /** A session on this connection, holding one slot until `done`. */
  inner class Lease(val session: Session) {
    private val finished = AtomicBoolean(false)

    /** The session's channel is closed: its slot is free again. Idempotent. */
    fun done() {
      if (!finished.compareAndSet(false, true)) return
      synchronized(this@SshConnection) { open -= 1 }
      release()
    }
  }

  /**
   * Opens a session channel. The caller must hold a slot (`reserve`), which is given back when
   * the lease is done, or right away when opening fails. A connection that died silently never
   * answers: the open gives up after `SshTiming.SESSION_TIMEOUT_MS` (sshj's channel timeout).
   */
  fun openSession(): Lease {
    val session = try {
      client.startSession()
    } catch (e: Throwable) {
      release()
      if (e !is OpenFailException && generateSequence(e) { it.cause }.any { it is TimeoutException }) {
        throw SshProblem.TimedOut("Opening a session")
      }
      throw e
    }
    synchronized(this) { open += 1 }
    return Lease(session)
  }

  fun close() {
    try {
      client.disconnect()
    } catch (_: Throwable) {
    }
  }

  companion object {
    /** Connects and signs in with the key, accepting only the pinned host key. */
    fun connect(target: SshTarget, seed: SeedSource): SshConnection {
      val blob = SshKeyFormat.decodeBase64(target.hostKey.trim(' ', '\t'))
      if (blob == null || SshKeyFormat.ed25519Key(blob) == null) {
        throw SshFailure("The saved host key for ${target.host} is not an ssh-ed25519 key. Join the environment again.")
      }
      val pinned = PinnedHostKey(SshKeyFormat.base64(blob))
      val client = handshake(target.host, target.port, pinned) { client ->
        val raw = seed()
        val keys = try {
          SshSecurity.keyPair(raw)
        } finally {
          raw.fill(0)
        }
        client.auth(target.user, AuthPublickey(Ed25519Key(keys.first, keys.second)))
      }
      return SshConnection(client)
    }

    /** Connects only to read the server's host key, trusting and authenticating nothing. */
    fun probeHostKey(host: String, port: Int): PublicKey {
      val probe = HostKeyProbe()
      try {
        handshake(host, port, probe) {}.disconnect()
      } catch (e: Throwable) {
        probe.key?.let { return it }
        throw e
      }
      probe.key?.let { return it }
      throw SshProblem.ClosedEarly()
    }

    /** TCP, key exchange and sign-in, within `SshTiming.CONNECT_TIMEOUT_MS` all together. */
    private fun handshake(host: String, port: Int, verifier: HostKeyVerifier, signIn: (SSHClient) -> Unit): SSHClient {
      if (port !in 1..65535) throw SshFailure("$port is not a valid SSH port.")
      SshSecurity.install()
      val client = SSHClient(config())
      client.socketFactory = TunedSockets
      client.connectTimeout = SshTiming.CONNECT_TIMEOUT_MS.toInt()
      client.transport.timeoutMs = SshTiming.CONNECT_TIMEOUT_MS.toInt()
      client.connection.timeoutMs = SshTiming.SESSION_TIMEOUT_MS.toInt()
      client.connection.keepAlive.keepAliveInterval = SshTiming.KEEPALIVE_INTERVAL_S
      (client.connection.keepAlive as? KeepAliveRunner)?.maxAliveCount = SshTiming.KEEPALIVE_COUNT
      client.addHostKeyVerifier(verifier)

      // 0: connecting, 1: signed in, 2: timed out. Whichever comes first wins.
      val state = AtomicInteger(0)
      val deadline = SshThreads.timer.schedule({
        if (state.compareAndSet(0, 2)) quietly { client.disconnect() }
      }, SshTiming.CONNECT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
      try {
        client.connect(host, port)
        if (verifier is PinnedHostKey) verifier.mismatch?.let { throw SshProblem.HostKeyMismatch(it) }
        signIn(client)
        if (!state.compareAndSet(0, 1)) throw SshProblem.ConnectTimedOut()
        return client
      } catch (e: Throwable) {
        quietly { client.disconnect() }
        if (verifier is PinnedHostKey) verifier.mismatch?.let { throw SshProblem.HostKeyMismatch(it) }
        if (state.get() == 2) throw SshProblem.ConnectTimedOut()
        if (e is SshFailure || e is SshProblem) throw e
        // Turned down: also when the server hangs up after the refusal ("too many authentication failures").
        if (generateSequence(e) { it.cause }.any { it is UserAuthException }) throw SshProblem.AuthRejected()
        if (!client.isAuthenticated && isClosed(e) && !isSocketLevel(e)) throw SshProblem.ClosedEarly()
        throw e
      } finally {
        deadline.cancel(false)
      }
    }

    /** What NIO SSH offers on iOS: Ed25519 first, so a server that has it shows that key. */
    private fun config() = DefaultConfig().apply {
      keyAlgorithms = listOf(
        KeyAlgorithms.EdDSA25519(),
        KeyAlgorithms.ECDSASHANistp384(),
        KeyAlgorithms.ECDSASHANistp256(),
        KeyAlgorithms.ECDSASHANistp521(),
      )
      keepAliveProvider = KeepAliveProvider.KEEP_ALIVE
    }

    private fun isSocketLevel(e: Throwable) = generateSequence(e) { it.cause }.any {
      it is java.net.ConnectException || it is java.net.UnknownHostException || it is java.net.NoRouteToHostException ||
        it is java.net.SocketTimeoutException || (it is java.net.SocketException && it.message.orEmpty().let { m ->
          m.contains("reset", ignoreCase = true) || m.contains("ECONN") || m.contains("EPIPE") || m.contains("pipe")
        })
    }
  }
}

private inline fun quietly(body: () -> Unit) {
  try {
    body()
  } catch (_: Throwable) {
  }
}

/** Sockets with no Nagle delay and TCP keepalives on. */
private object TunedSockets : SocketFactory() {
  private fun tune(s: Socket) = s.apply {
    tcpNoDelay = true
    keepAlive = true
  }

  override fun createSocket(): Socket = tune(Socket())
  override fun createSocket(host: String, port: Int): Socket = tune(Socket(host, port))
  override fun createSocket(host: String, port: Int, localHost: InetAddress, localPort: Int): Socket =
    tune(Socket(host, port, localHost, localPort))
  override fun createSocket(host: InetAddress, port: Int): Socket = tune(Socket(host, port))
  override fun createSocket(address: InetAddress, port: Int, localAddress: InetAddress, localPort: Int): Socket =
    tune(Socket(address, port, localAddress, localPort))
}

/** The device's key, for public key sign-in. */
private class Ed25519Key(private val private: PrivateKey, private val public: PublicKey) : KeyProvider {
  override fun getPrivate() = private
  override fun getPublic() = public
  override fun getType() = KeyType.ED25519
}

/**
 * Accepts exactly the pinned `ssh-ed25519` key and nothing else, like the desktop's
 * `StrictHostKeyChecking=yes` with a one-line known_hosts.
 */
private class PinnedHostKey(private val blob: String) : HostKeyVerifier {
  @Volatile var mismatch: String? = null

  override fun verify(hostname: String?, port: Int, key: PublicKey): Boolean {
    val (type, shown) = try {
      hostKeyBlob(key)
    } catch (e: Throwable) {
      mismatch = "unknown"
      return false
    }
    val text = SshKeyFormat.base64(shown)
    if (type == SshKeyFormat.ED25519 && text == blob) return true
    mismatch = "$type $text"
    return false
  }

  override fun findExistingAlgorithms(hostname: String?, port: Int): List<String> = listOf(SshKeyFormat.ED25519)
}

/** Records the host key and stops the handshake right there. */
private class HostKeyProbe : HostKeyVerifier {
  @Volatile var key: PublicKey? = null

  override fun verify(hostname: String?, port: Int, key: PublicKey): Boolean {
    this.key = key
    return false
  }

  override fun findExistingAlgorithms(hostname: String?, port: Int): List<String> = emptyList()
}

/**
 * Keeps one connection per endpoint (more only when one runs out of sessions), shared by
 * every command and stream, and replaces a dead one on the next use.
 */
internal object SshPool {
  private val lock = Any()
  private val connections = HashMap<SshTarget, MutableList<SshConnection>>()
  private val connecting = HashMap<SshTarget, CompletableFuture<SshConnection>>()

  /**
   * Opens a session for `target`. A failure on a reused connection (it may have died since
   * its last use) is retried once on a fresh one; a server that refuses more sessions on a
   * connection gets another connection.
   */
  fun openSession(target: SshTarget, seed: SeedSource): SshConnection.Lease {
    var (connection, reused) = slot(target, seed)
    var attempts = 1
    while (true) {
      try {
        return connection.openSession()
      } catch (e: Throwable) {
        val refused = connection.isActive && e is OpenFailException
        if (refused) connection.markFull() else drop(connection, target)
        if (if (refused) attempts >= 5 else !reused) throw e
        attempts += 1
        val next = slot(target, seed)
        connection = next.first
        reused = next.second
      }
    }
  }

  /** Closes every connection to `target`. */
  fun disconnect(target: SshTarget) {
    val gone = synchronized(lock) { connections.remove(target) }
    gone?.forEach { it.close() }
  }

  /** A connection with a free session slot (reserved for the caller), and whether it was already open. */
  private fun slot(target: SshTarget, seed: SeedSource): Pair<SshConnection, Boolean> {
    while (true) {
      var wait: CompletableFuture<SshConnection>? = null
      val mine = CompletableFuture<SshConnection>()
      val idle = ArrayList<SshConnection>()
      val open = synchronized(lock) {
        prune(target, idle)
        connections[target]?.firstOrNull { it.reserve() }.also { found ->
          if (found == null) {
            val running = connecting[target]
            if (running != null) wait = running else connecting[target] = mine
          }
        }
      }
      idle.forEach { it.close() }
      if (open != null) return open to true
      val running = wait
      if (running != null) {
        // Someone is connecting already: wait for it, then look again.
        try {
          running.get()
        } catch (e: ExecutionException) {
          throw e.cause ?: e
        }
        continue
      }
      try {
        val connection = SshConnection.connect(target, seed)
        connection.reserve() // the first slot is the caller's
        synchronized(lock) {
          connections.getOrPut(target) { ArrayList() }.add(connection)
          connecting.remove(target)
        }
        mine.complete(connection)
        return connection to false
      } catch (e: Throwable) {
        synchronized(lock) { connecting.remove(target) }
        mine.completeExceptionally(e)
        throw e
      }
    }
  }

  /** Forgets closed connections, and extra ones nobody uses any more (handed back in `closing`). */
  private fun prune(target: SshTarget, closing: MutableList<SshConnection>) {
    val list = connections[target] ?: return
    list.removeAll { !it.isActive }
    while (list.size > 1) {
      val idle = list.indexOfLast { it.sessionCount == 0 }
      if (idle <= 0) break
      closing.add(list.removeAt(idle))
    }
    if (list.isEmpty()) connections.remove(target)
  }

  private fun drop(connection: SshConnection, target: SshTarget) {
    synchronized(lock) { connections[target]?.remove(connection) }
    connection.close()
  }
}
