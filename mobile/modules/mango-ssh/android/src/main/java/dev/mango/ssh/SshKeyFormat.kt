package dev.mango.ssh

import java.security.MessageDigest
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.util.encoders.Base64

/**
 * The OpenSSH text forms of Ed25519 keys, byte for byte what the desktop writes
 * (`src-tauri/src/envs/token.rs`) and what `ssh-keygen -lf` prints. A port of `SshKeyFormat`
 * in `ios/SshKeys.swift`. Plain JVM code (BouncyCastle, no Android API), so it runs on API 24.
 */
internal object SshKeyFormat {
  const val ED25519 = "ssh-ed25519"

  /** The SSH wire blob of an `ssh-ed25519` public key: two length-prefixed strings. */
  fun publicBlob(publicKey: ByteArray): ByteArray {
    val type = ED25519.toByteArray(Charsets.US_ASCII)
    val out = java.io.ByteArrayOutputStream()
    putString(out, type)
    putString(out, publicKey)
    return out.toByteArray()
  }

  /** `ssh-ed25519 AAAA… comment`, for `authorized_keys`. */
  fun publicLine(publicKey: ByteArray, comment: String): String =
    "$ED25519 ${base64(publicBlob(publicKey))} $comment".trimEnd()

  /** `SHA256:…`: the blob's SHA-256 in base64 without padding. */
  fun fingerprint(blob: ByteArray): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(blob)
    return "SHA256:" + base64(digest).replace("=", "")
  }

  /** The 32-byte Ed25519 key inside a blob, null unless the blob is exactly an `ssh-ed25519` key. */
  fun ed25519Key(blob: ByteArray): ByteArray? {
    if (blob.size != 51) return null
    val header = byteArrayOf(0, 0, 0, 11) + ED25519.toByteArray(Charsets.US_ASCII) + byteArrayOf(0, 0, 0, 32)
    for (i in header.indices) if (blob[i] != header[i]) return null
    return blob.copyOfRange(19, 51)
  }

  /** The public half of an Ed25519 seed. */
  fun publicKey(seed: ByteArray): ByteArray = Ed25519PrivateKeyParameters(seed, 0).generatePublicKey().encoded

  fun base64(bytes: ByteArray): String = Base64.toBase64String(bytes)

  /** Strict standard base64 (padding required, nothing else allowed), as Foundation's `Data(base64Encoded:)`. */
  fun decodeBase64(text: String): ByteArray? {
    if (text.length % 4 != 0 || !STRICT.matches(text)) return null
    return try {
      Base64.decode(text)
    } catch (e: Exception) {
      null
    }
  }

  /** base64url without padding (a share link's `k`), forgiving of padding and whitespace around it. */
  fun base64url(text: String): ByteArray? {
    val s = StringBuilder(text.trim().replace('-', '+').replace('_', '/'))
    while (s.length % 4 != 0) s.append('=')
    return decodeBase64(s.toString())
  }

  private val STRICT = Regex("^[A-Za-z0-9+/]*={0,2}$")

  private fun putString(out: java.io.ByteArrayOutputStream, s: ByteArray) {
    val n = s.size
    out.write(n ushr 24 and 0xff)
    out.write(n ushr 16 and 0xff)
    out.write(n ushr 8 and 0xff)
    out.write(n and 0xff)
    out.write(s)
  }
}
