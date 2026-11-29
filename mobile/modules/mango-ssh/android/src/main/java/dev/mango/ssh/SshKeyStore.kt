package dev.mango.ssh

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Ed25519 seeds on this device only: each sealed with AES-256-GCM under one key that lives in
 * the Android Keystore (never exportable, so a copy of the files is useless elsewhere), in the
 * app's `no_backup` folder, which neither backups nor device-to-device transfers take. The key
 * needs no user authentication, so a chat keeps streaming with the screen locked (as the iOS
 * Keychain's "after first unlock"). The seed never goes back to JavaScript: only public lines do.
 *
 * File: version (1), IV length, IV, then the sealed `seed (32 bytes) + comment (UTF-8)`, with the
 * key id as additional data so a file cannot be passed off as another id's.
 */
internal class SshKeyStore(context: Context) {
  class Stored(val seed: ByteArray, val comment: String)

  private val folder = File(context.noBackupFilesDir, "mango-ssh-keys")

  /** Stores a seed, replacing any key under the same id. `comment` ends its public line. */
  fun save(keyId: String, seed: ByteArray, comment: String) {
    if (seed.size != 32) throw SshFailure("That key is damaged (an Ed25519 key is 32 bytes).")
    keystore {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, wrappingKey())
      cipher.updateAAD(keyId.toByteArray(Charsets.UTF_8))
      val plain = seed + comment.toByteArray(Charsets.UTF_8)
      val sealed = try {
        cipher.doFinal(plain)
      } finally {
        plain.fill(0)
      }
      val iv = cipher.iv
      synchronized(LOCK) {
        if (!folder.isDirectory && !folder.mkdirs()) throw SshFailure("Could not make the folder for this device's keys.")
        val target = file(keyId)
        val temp = File(folder, target.name + ".tmp")
        FileOutputStream(temp).use { out ->
          out.write(VERSION)
          out.write(iv.size)
          out.write(iv)
          out.write(sealed)
          out.fd.sync()
        }
        if (!temp.renameTo(target)) {
          temp.delete()
          throw SshFailure("Could not save the key on this device.")
        }
      }
    }
  }

  fun load(keyId: String): Stored? {
    val bytes = synchronized(LOCK) {
      val f = file(keyId)
      if (!f.isFile) return null
      f.readBytes()
    }
    return keystore {
      if (bytes.size < 2 || bytes[0].toInt() != VERSION) throw IllegalStateException("unknown key file format")
      val ivLength = bytes[1].toInt() and 0xff
      if (bytes.size < 2 + ivLength + 16 + 32) throw IllegalStateException("the key file is truncated")
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, wrappingKey(), GCMParameterSpec(128, bytes, 2, ivLength))
      cipher.updateAAD(keyId.toByteArray(Charsets.UTF_8))
      val plain = cipher.doFinal(bytes, 2 + ivLength, bytes.size - 2 - ivLength)
      try {
        Stored(plain.copyOfRange(0, 32), String(plain, 32, plain.size - 32, Charsets.UTF_8))
      } finally {
        plain.fill(0)
      }
    }
  }

  fun delete(keyId: String) {
    synchronized(LOCK) {
      val f = file(keyId)
      if (f.exists() && !f.delete()) throw SshFailure("Could not delete the key on this device.")
    }
  }

  /** The seed for a stored key, for signing in. */
  fun seed(keyId: String): ByteArray = load(keyId)?.seed
    ?: throw SshFailure("This device has no key for that environment any more. Join it again from its share link.")

  /** Ids can hold any character: the file is named by a hash of it. */
  private fun file(keyId: String): File {
    val digest = MessageDigest.getInstance("SHA-256").digest("$SERVICE\u0000$keyId".toByteArray(Charsets.UTF_8))
    return File(folder, digest.joinToString("") { "%02x".format(it) } + ".key")
  }

  private fun <T> keystore(body: () -> T): T = try {
    body()
  } catch (e: SshFailure) {
    throw e
  } catch (e: Exception) {
    throw SshFailure("The Android Keystore refused to store or read the key (${e.message ?: e.javaClass.simpleName}).")
  }

  private companion object {
    const val SERVICE = "dev.mango.mobile.ssh"
    const val ALIAS = "dev.mango.mobile.ssh.seeds"
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val VERSION = 1
    val LOCK = Any()

    @Synchronized
    fun wrappingKey(): SecretKey {
      val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
      val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
      generator.init(
        KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .build())
      return generator.generateKey()
    }
  }
}
