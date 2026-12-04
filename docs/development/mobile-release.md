# Shipping the mobile apps

One `mobile-vX.Y.Z` tag ships both phone apps from `mobile/`:

- **iOS** goes to TestFlight from `.github/workflows/mobile.yml` (below).
- **Android** is a signed APK attached to the GitHub release `mobile-vX.Y.Z`, from `.github/workflows/mobile-android.yml` ([Android](#android)). There is no Google Play listing: people download the APK.

## iOS

The iOS app ships to TestFlight from `.github/workflows/mobile.yml`. It builds with [EAS Build](https://docs.expo.dev/build/introduction/) in Expo's cloud, so the workflow runs on an ordinary Linux runner and needs no Mac, and uploads the build with [EAS Submit](https://docs.expo.dev/submit/ios/).

The app has its own version, separate from the desktop's: `expo.version` in `mobile/app.json` is the version the App Store shows. EAS counts the build number up for every production build (`appVersionSource: remote` and `autoIncrement` in `mobile/eas.json`), so several builds of one version can go to TestFlight.

### One-time setup

You need a seat on the `averix-enterprise` Expo account, the Apple Developer Program team that owns `info.averix.mango.ios`, and the app in App Store Connect (its id is `submit.production.ios.ascAppId` in `eas.json`).

1. **Signing credentials in EAS.** In `mobile/`, run `npx eas-cli@latest credentials --platform ios`, pick the `production` profile, then **Build Credentials**: let EAS create (or upload) the distribution certificate and the App Store provisioning profile. It signs in to your Apple account for this; the workflow never does.
2. **The App Store Connect API key in EAS.** In the same menu, **App Store Connect: Manage your API Key**, then **Set up your project to use an API Key for EAS Submit**: pick a stored key, or add a `.p8` key (App Store Connect > Users and Access > Integrations > Team Keys, Admin or App Manager role). Declining the Apple sign-in is fine here. The menu says "App Store Connect API Key already set up" once the key is assigned to `info.averix.mango.ios`; the build checks exactly that, and without it `--auto-submit` fails with "App Store Connect API Keys cannot be set up in --non-interactive mode".
3. **The `EXPO_TOKEN` secret.** Create an access token on expo.dev (organisation settings > Access tokens) for a robot user with the **Developer** role or higher; a Runner robot may not read the stored credentials ("Entity not authorized: AppleAppIdentifierEntity"). Store it in the repository:

   ```bash
   gh secret set EXPO_TOKEN
   ```

4. **The `APPLE_TEAM_ID` secret** (the 10-character team id from developer.apple.com > Membership; the macOS release uses the same one). With it, the build signs in to Apple with the key from step 2, so EAS can turn on capabilities the app gained (Push Notifications for `expo-notifications`, say) and make a new provisioning profile by itself. Without it a new capability fails the Xcode build with "Provisioning profile … doesn't include the … capability".

The Apple credentials stay in EAS. Without `EXPO_TOKEN` the run stops at its first step. A first `eas build --platform ios --profile production` run by hand also walks you through steps 1 and 2.

### What the iOS run does

1. Typechecks and tests `mobile/` (`pnpm typecheck`, `pnpm test`).
2. Starts a `production` build on EAS (`eas build --platform ios --profile production --non-interactive --auto-submit`). EAS uploads the whole repository, since the app imports the desktop's `app/agents` and `app/types`, and signs the build with the credentials stored there.
3. When the build finishes, EAS submits it to App Store Connect with the stored API key. The job waits for both and fails if either does (it times out after two hours; a build already running in EAS carries on regardless).

Each run spends EAS build minutes, which is why nothing builds on a plain push to `main`.

### Where to watch

- The run in GitHub Actions: its log links to the build and the submission on expo.dev.
- All builds: [expo.dev](https://expo.dev) > averix-enterprise > mango > Builds, or `npx eas-cli@latest build:list --platform ios` in `mobile/`.
- App Store Connect > the app > TestFlight. Apple processes an uploaded build for a few minutes to half an hour before testers get it. The app declares no non-exempt encryption (`ITSAppUsesNonExemptEncryption` in `app.json`), so TestFlight asks no export compliance question.

## Android

`.github/workflows/mobile-android.yml` builds on an ordinary Linux runner, without EAS, so it costs no build minutes. It typechecks and tests `mobile/`, generates `android/` with `npx expo prebuild --platform android --no-install` (Continuous Native Generation: `android/` is never committed), runs `./gradlew assembleRelease` for phones (arm64-v8a and armeabi-v7a), checks the signature and version with `apksigner` and `aapt2`, and keeps `Mango-X.Y.Z.apk` and `Mango-X.Y.Z.apk.sha256` as a workflow artifact. On a tag it then creates the GitHub release `mobile-vX.Y.Z`, titled "Mango mobile X.Y.Z", with both files attached (a re-run replaces them).

A mobile release is never marked **Latest** (`--latest=false`). The desktop's self-updater downloads `latest.json` from whichever release GitHub calls Latest, and `release.yml` marks each desktop release Latest; a mobile release that took the mark would stop desktop updates.

### Signing and versions

`mobile/plugins/withReleaseSigning.js`, a config plugin registered in `app.json`, sets up the generated project:

- The release build signs with the keystore named by `MANGO_ANDROID_KEYSTORE` (a path), with `MANGO_ANDROID_KEYSTORE_PASSWORD`, `MANGO_ANDROID_KEY_ALIAS` and `MANGO_ANDROID_KEY_PASSWORD`, read from the environment or from Gradle properties (`~/.gradle/gradle.properties`). Without `MANGO_ANDROID_KEYSTORE` it signs with the debug key, so a local release build still works; that APK cannot update one from a release. A keystore without its passwords or alias fails the build.
- `versionCode` is `major * 1000000 + minor * 1000 + patch` of `expo.version` (0.2.5 is 2005, 1.0.0 is 1000000), so each new version installs over the last one; minor and patch go up to 999. Android refuses to install a lower `versionCode` over a higher one, so never lower `expo.version`. An explicit `expo.android.versionCode` in `app.json` would take precedence; leave it unset.

### One-time setup

1. **Create the upload keystore** on your own computer (Java's `keytool`; it asks for the store password and the key password):

   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore mango-upload.jks -alias mango-upload \
     -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Mango, O=Averix"
   ```

2. **Store it in the repository secrets** (each `gh secret set` without `--body` asks for the value, so nothing lands in your shell history):

   ```bash
   base64 -w0 mango-upload.jks | gh secret set ANDROID_KEYSTORE_BASE64   # macOS: base64 -i mango-upload.jks
   gh secret set ANDROID_KEYSTORE_PASSWORD
   gh secret set ANDROID_KEY_ALIAS          # mango-upload
   gh secret set ANDROID_KEY_PASSWORD       # with PKCS12, the same as the store password
   ```

3. **Back the keystore and its passwords up** somewhere safe, outside the repository (`*.jks` is ignored in `mobile/`).

::: danger Keep the keystore
Android installs an update only when it is signed with the same key as the installed app. If the keystore or its password is lost, no later APK can update existing installs: everyone has to uninstall Mango (losing the phone's keys and settings) and install the new one. There is no Play App Signing to recover the key.
:::

The workflow decodes the keystore into the runner's temporary folder, passes the values to Gradle in its environment (never on a command line, never printed) and deletes the file at the end. A tag run without all four secrets stops at its first step; a manual run without them builds with the debug key, names the file `Mango-X.Y.Z-debug-signed.apk` and warns.

### Manual run

Run **Mobile (Android)** by hand in GitHub Actions, or:

```bash
gh workflow run mobile-android.yml --ref <branch>                          # build only: the APK is a workflow artifact
gh workflow run mobile-android.yml --ref mobile-vX.Y.Z -f publish=true      # (re)publish a tag's release
```

Publishing needs a run of a `mobile-v…` tag; from a branch the run builds but never publishes.

### Build locally

With JDK 17 and the Android SDK (`ANDROID_HOME`):

```bash
cd mobile
npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
# signed with the debug key unless MANGO_ANDROID_KEYSTORE and the rest are set
```

Delete `mobile/android/` afterwards, or keep it out of commits (it is in `.gitignore`).

## Ship a build

1. Write the release notes: in `mobile/src/whatsNew.ts`, move what stands in `UNRELEASED` into a new entry at the top of `RELEASES`, under the new version (one plain sentence per change, `new` or `fix`; the phone shows only the latest entry, in Settings > About and once on Home after the update). `pnpm test` in `mobile/` fails until the version in `app.json` has an entry.
2. Set the version in `mobile/app.json` (`expo.version`) and keep `mobile/package.json` in step. Skip this to send another iOS build of the same version (re-run **Mobile (iOS)** by hand); an Android release needs a new version, since each tag has one release.
3. Commit, tag and push:

   ```bash
   git commit -am "chore(release): mobile-vX.Y.Z"
   git tag mobile-vX.Y.Z
   git push
   git push origin mobile-vX.Y.Z
   ```

The tag must match `expo.version`, or both runs stop. It starts **Mobile (iOS)** and **Mobile (Android)** side by side; each succeeds or fails on its own, and either can be re-run alone. Desktop `vX.Y.Z` tags do not start them, and a `mobile-v…` tag does not start the desktop release.

To ship or try a build without a tag, run **Mobile (iOS)** by hand in GitHub Actions (or `gh workflow run mobile.yml --ref <branch>`). Untick **submit** (`-f submit=false`) to build without uploading to TestFlight. For Android, see [Manual run](#manual-run).
