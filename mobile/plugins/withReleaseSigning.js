// Config plugin: release signing and the versionCode for the Android APK.
//
// android/ is generated (`expo prebuild`, never committed), so the release build type is set up
// here instead of by hand:
//
// - Release builds are signed with the upload keystore named by MANGO_ANDROID_KEYSTORE (a path),
//   MANGO_ANDROID_KEYSTORE_PASSWORD, MANGO_ANDROID_KEY_ALIAS and MANGO_ANDROID_KEY_PASSWORD, read
//   from the environment first, then from Gradle properties (~/.gradle/gradle.properties). Without
//   MANGO_ANDROID_KEYSTORE they fall back to the debug key, so a local `assembleRelease` still
//   works; such an APK cannot update one signed with the real key. A keystore named without its
//   passwords or alias fails the build. The values are never printed.
// - versionCode comes from expo.version: major * 1000000 + minor * 1000 + patch (0.2.5 -> 2005),
//   so every release installs over the one before. An explicit expo.android.versionCode wins.
//
// The release workflow is .github/workflows/mobile-android.yml; see
// docs/development/mobile-release.md.
const { withAppBuildGradle } = require('expo/config-plugins')

const MARK = '// mango: release signing (plugins/withReleaseSigning.js)'

/** expo.version as an Android versionCode; throws on a version it cannot count up. */
function versionCodeOf(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(version ?? ''))
  if (!m) throw new Error(`withReleaseSigning: expo.version "${version}" is not major.minor.patch.`)
  const [major, minor, patch] = m.slice(1).map(Number)
  if (minor > 999 || patch > 999 || major > 2099) {
    throw new Error(`withReleaseSigning: expo.version "${version}" is out of range for a versionCode (minor and patch up to 999).`)
  }
  return major * 1000000 + minor * 1000 + patch
}

const HELPERS = `${MARK}
def mangoSigning = { String name ->
    def value = System.getenv(name) ?: project.findProperty(name)
    return value ? value.toString() : null
}
def mangoKeystore = mangoSigning('MANGO_ANDROID_KEYSTORE')
`

const RELEASE_CONFIG = `
        release {
            if (mangoKeystore) {
                def missing = ['MANGO_ANDROID_KEYSTORE_PASSWORD', 'MANGO_ANDROID_KEY_ALIAS', 'MANGO_ANDROID_KEY_PASSWORD'].findAll { !mangoSigning(it) }
                if (missing) throw new GradleException("Release signing: MANGO_ANDROID_KEYSTORE is set but \${missing.join(', ')} is not.")
                if (!file(mangoKeystore).isFile()) throw new GradleException("Release signing: the keystore named by MANGO_ANDROID_KEYSTORE does not exist.")
                storeFile file(mangoKeystore)
                storePassword mangoSigning('MANGO_ANDROID_KEYSTORE_PASSWORD')
                keyAlias mangoSigning('MANGO_ANDROID_KEY_ALIAS')
                keyPassword mangoSigning('MANGO_ANDROID_KEY_PASSWORD')
            }
        }`

function applySigning(gradle) {
  if (gradle.includes(MARK)) return gradle
  let out = gradle

  // The helpers go right before `android {`, so the closures below see them.
  const android = /^android\s*\{/m
  if (!android.test(out)) throw new Error('withReleaseSigning: no `android {` block in app/build.gradle.')
  out = out.replace(android, `${HELPERS}\nandroid {`)

  // A release signing config beside the template's debug one.
  const signing = /(signingConfigs\s*\{\s*\n\s*debug\s*\{[^}]*\})/
  if (!signing.test(out)) throw new Error('withReleaseSigning: no debug signing config in app/build.gradle.')
  out = out.replace(signing, `$1${RELEASE_CONFIG}`)

  // The release build type signs with it when a keystore is given, else with the debug key.
  const release = /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/
  if (!release.test(out)) throw new Error('withReleaseSigning: the release build type has no signingConfig to replace.')
  out = out.replace(release, '$1signingConfig mangoKeystore ? signingConfigs.release : signingConfigs.debug')

  if (!out.includes('mangoKeystore ? signingConfigs.release')) throw new Error('withReleaseSigning: could not set the release signing config.')
  return out
}

function withReleaseSigning(config) {
  config.android = config.android ?? {}
  if (config.android.versionCode == null) config.android.versionCode = versionCodeOf(config.version)
  return withAppBuildGradle(config, cfg => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning: app/build.gradle is not Groovy; update the plugin for Kotlin DSL.')
    }
    cfg.modResults.contents = applySigning(cfg.modResults.contents)
    return cfg
  })
}

module.exports = withReleaseSigning
module.exports.versionCodeOf = versionCodeOf
module.exports.applySigning = applySigning
