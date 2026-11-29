package dev.mango.ssh

import java.io.EOFException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeoutException
import net.schmizz.sshj.common.DisconnectReason
import net.schmizz.sshj.common.SSHException
import net.schmizz.sshj.connection.channel.OpenFailException
import net.schmizz.sshj.userauth.UserAuthException

/** An error whose message is meant for a person (it reaches the app's UI as is). */
internal class SshFailure(message: String) : Exception(message)

/** Failures the connection code raises itself, turned into words by `explain`. A port of `ios/SshErrors.swift`. */
internal sealed class SshProblem : Exception() {
  /** The server showed a host key other than the pinned one. */
  class HostKeyMismatch(val shown: String) : SshProblem()
  /** The server turned down the key (or accepts no keys at all). */
  class AuthRejected : SshProblem()
  /** The connection ended before it was usable. */
  class ClosedEarly : SshProblem()
  /** TCP, key exchange and sign-in took longer than `SshTiming.CONNECT_TIMEOUT_MS`. */
  class ConnectTimedOut : SshProblem()
  class TimedOut(val what: String) : SshProblem()
  class OutputTooLarge(val limit: Int) : SshProblem()
  class ExecRefused : SshProblem()
}

private fun Throwable.chain(): Sequence<Throwable> = generateSequence(this) { e -> e.cause?.takeIf { it !== e } }

/**
 * A message a person can act on, for anything thrown while talking to `host:port`. The
 * wording is the iOS module's, word for word: it keeps OpenSSH's key phrases ("connection refused",
 * "host key does not match", "authentication failed"…), which `src/remote/sshBackend.ts` recognises.
 */
internal fun explain(error: Throwable, host: String, port: Int): SshFailure {
  val address = if (host.isEmpty()) "the server" else if (port == 22) host else "$host:$port"
  val chain = error.chain().toList()

  chain.firstOrNull { it is SshFailure }?.let { return it as SshFailure }
  chain.firstOrNull { it is SshProblem }?.let { return explainProblem(it as SshProblem, host, address) }
  if (chain.any { it is UserAuthException }) return explainProblem(SshProblem.AuthRejected(), host, address)
  if (chain.any { it is OpenFailException }) {
    return SshFailure("$address refused to open another session. Close some chats and try again.")
  }

  // The socket's own error, wherever sshj wrapped it.
  for (e in chain) {
    when (e) {
      is UnknownHostException -> return SshFailure("Could not resolve hostname $host. Check the address and your connection.")
      is SocketTimeoutException -> return connectTimedOut(address)
      is NoRouteToHostException -> return unreachable(address)
      is ConnectException, is SocketException, is EOFException -> return explainSocket(e, address)
    }
  }

  if (chain.any { it is TimeoutException }) return SshFailure("The SSH connection to $address timed out. Check your connection and that $address is up.")

  val ssh = chain.firstOrNull { it is SSHException } as SSHException?
  if (ssh != null) {
    val text = ssh.message.orEmpty()
    return when {
      ssh.disconnectReason == DisconnectReason.KEY_EXCHANGE_FAILED || text.contains("Unable to reach a settlement") ->
        SshFailure("$address and this app have no encryption method in common.")
      ssh.disconnectReason == DisconnectReason.HOST_KEY_NOT_VERIFIABLE -> explainProblem(SshProblem.HostKeyMismatch(""), host, address)
      isClosed(ssh) -> SshFailure("The connection was closed by $address.")
      else -> SshFailure("The SSH connection to $address failed (${text.ifEmpty { ssh.disconnectReason.name }}).")
    }
  }
  return SshFailure("The SSH connection to $address failed: ${error.message ?: error.javaClass.simpleName}")
}

/** Whether an error means the connection (or channel) is gone, rather than something going wrong on it. */
internal fun isClosed(error: Throwable): Boolean = error.chain().any { e ->
  val text = e.message.orEmpty()
  e is EOFException || e is SocketException ||
    (e is SSHException && (e.disconnectReason == DisconnectReason.CONNECTION_LOST ||
      e.disconnectReason == DisconnectReason.BY_APPLICATION)) ||
    text.contains("EOF") || text.contains("Broken transport") || text.contains("closed", ignoreCase = true)
}

private fun explainProblem(problem: SshProblem, host: String, address: String): SshFailure = when (problem) {
  is SshProblem.HostKeyMismatch -> SshFailure(
    "The server's identity changed: the host key of $address does not match the one this device trusts. " +
      "The environment may have been rebuilt, or someone is in between. Join it again from a fresh share link.")
  is SshProblem.AuthRejected -> SshFailure(
    "Signing in to $address failed: authentication failed with this device's key. The access may have been revoked or expired: ask for a new share link.")
  is SshProblem.ClosedEarly ->
    SshFailure("The connection was closed by $address before signing in. Check that it is an SSH server and try again.")
  is SshProblem.ConnectTimedOut -> connectTimedOut(address)
  is SshProblem.TimedOut -> SshFailure("${problem.what} timed out. Check your connection and that $address is up.")
  is SshProblem.OutputTooLarge -> {
    val limit = problem.limit
    val size = if (limit >= 1 shl 20) "${limit shr 20} MiB" else "$limit bytes"
    SshFailure("The command printed more than $size, so it was stopped.")
  }
  is SshProblem.ExecRefused -> SshFailure("$address refused to run the command.")
}

private fun connectTimedOut(address: String) =
  SshFailure("Connecting to $address timed out. Check your connection and that the server is up.")

private fun unreachable(address: String) = SshFailure(
  "Could not reach $address: the network is unreachable from here. Check your connection (and VPN, if the server needs one).")

/**
 * Android's socket errors name the errno (`connect failed: ECONNREFUSED (Connection refused)`);
 * the JVM's say it in words. Either is turned into the iOS module's message for that errno.
 */
private fun explainSocket(e: Throwable, address: String): SshFailure {
  val text = e.message.orEmpty()
  val lower = text.lowercase()
  return when {
    text.contains("ECONNREFUSED") || lower.contains("connection refused") ->
      SshFailure("Connection refused by $address: the server may be down, or SSH is not running on that port.")
    text.contains("ETIMEDOUT") || lower.contains("timed out") -> connectTimedOut(address)
    listOf("ENETUNREACH", "EHOSTUNREACH", "ENETDOWN", "EHOSTDOWN").any { text.contains(it) } ||
      lower.contains("unreachable") -> unreachable(address)
    listOf("ECONNRESET", "EPIPE", "ECONNABORTED").any { text.contains(it) } ||
      lower.contains("reset") || lower.contains("broken pipe") || lower.contains("aborted") ->
      SshFailure("The connection to $address was reset.")
    e is EOFException || lower.contains("closed") -> SshFailure("The connection was closed by $address.")
    else -> {
      // `connect failed: EXXX (Words)`: keep the words, as strerror would print them.
      val words = Regex("\\(([^()]+)\\)\\s*$").find(text)?.groupValues?.get(1) ?: text
      SshFailure("Could not connect to $address: $words.")
    }
  }
}
