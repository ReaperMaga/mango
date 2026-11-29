# Consumer rules for the app's minified release build (consumerProguardFiles in build.gradle).

# sshj makes BouncyCastle's provider by class name (SecurityUtils), and the provider registers
# every algorithm by class name too: nothing R8 sees as used.
-keep class org.bouncycastle.jce.provider.BouncyCastleProvider { *; }
-keep class org.bouncycastle.jcajce.provider.** { *; }
-keep class org.bouncycastle.jce.provider.** { *; }

# sshj makes its factories directly (a shrunk build passed the tests against sshd without this
# rule), but it is kept whole anyway: its algorithms are chosen by the server at run time, and
# paths a test did not take (another cipher, a rekey) must not be the first to find a gap.
-keep class net.schmizz.sshj.** { *; }
-keep class com.hierynomus.sshj.** { *; }

# Optional parts of sshj that refer to classes Android does not have (GSSAPI/Kerberos sign-in,
# JNDI): never used here. R8 (9.2, API 24) reports no other missing classes for sshj 0.41.2 and
# BouncyCastle 1.84.
-dontwarn org.ietf.jgss.**
-dontwarn javax.naming.**
-dontwarn javax.security.auth.login.**
