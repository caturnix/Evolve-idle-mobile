# Build Evolve for Android

This branch packages the mobile web UI in an offline Android WebView. It includes the game, the wiki, local save import and export, and the game sources. The Android build uses the source files in this checkout. It does not download a different version of the game.

The default build installs as **Evolve Personal** alongside **Evolve 1.5 Beta**. Each app has separate save storage. Export a backup from Settings before testing a new APK. Keep the old app until you have verified your save in the new one.

Switching between top-level game tabs starts the new tab at the top. A pinned panel keeps its scroll position. In the pinned Queue, drag a building name or count to reorder it. Swipe over a timer or the empty part of a row to scroll. To keep the divider in place when swapping Queue and Resources, turn off **Remember separate heights for pinned panels** in Settings. Turning it back on restores both previous heights. These preferences stay on this device.

## Mobile wiki

Open **Wiki** from the links in Settings or tap the game version for the changelog. Use **Browse** to switch topics and **Search** to look up a term across the bundled wiki. On indexed pages, **On this page** filters the section list and jumps to an entry. Tap the article title in the toolbar to return to the top.

**Back to game** closes the wiki overlay and reveals the same running game. Android Back dismisses an open menu first. The Android build adds its own viewport, stylesheet and navigation script to the packaged wiki page. The original wiki and game bundles are unchanged.

Android handles external web links from the game, wiki and About dialog using your preferred apps or browser. Only the bundled game and wiki open in the app. The APK has no Internet permission.

## Backup Manager

In Settings, open **Backup Manager** below Import save file. Enter a name and press **Save now**. Use the filter to find a backup by type. Each entry shows the local time, species and game year when available. Restore replaces your run after confirmation. Export writes a portable Evolve text save. Delete removes only the selected private copy.

| Trigger | Copies kept privately |
| --- | --- |
| Every 15 minutes with the game visible | 8 |
| First scheduled backup on each local calendar day you play | 7 |
| When Evolve writes its pre-prestige restore point | 10 |
| Before importing or restoring a save | 3 |
| Before a soft or hard reset | 3 combined |
| Save now | Until deleted |

The timer checks every 30 seconds and resumes across launches. A game mode that temporarily disables exports can delay a backup. If a pre-import or pre-reset copy fails, cancel the operation to keep your current run. Evolve still manages its own Restore Backup slot. The manager archives new checkpoints made while this wrapper is installed. A hard reset leaves the private history intact.

Private backups live in Android app files outside WebView storage. Uninstalling the app or clearing its data erases them. For independent copies, expand **Automatic folder copies**, select **Choose folder**, create a dedicated folder in Documents and grant access. Use **Save now** and check the new text file. The app copies future daily, manual, pre-prestige, pre-import and pre-reset saves there. The frequent 15-minute copies stay private. Folder files accumulate until you remove them. Disconnect stops new copies and keeps existing files. Use **Import save file** to recover a folder copy, including after a reinstall.

The Android adapter loads the existing standalone save codec, watches writes to `evolveBak`, and wraps the public import and reset functions at runtime. When updating Evolve, verify these integration points, export a named save, restore it, and confirm a Before import copy appears. Use a disposable game for reset tests.

## 1. Install the tools

| Tool | What to install |
| --- | --- |
| Git | [Git](https://git-scm.com/downloads) to clone and update the branch |
| Python | [Python 3.12](https://www.python.org/downloads/) with the standard library. On Windows include the Python launcher. |
| Node.js | [Node.js 24](https://nodejs.org/en/download) with npm |
| Java | [JDK 21](https://adoptium.net/temurin/releases/?version=21) with java, the Java compiler and keytool on PATH |
| Android SDK | [Android Studio or command-line tools](https://developer.android.com/studio). Install SDK Platform 35 and Build-Tools 35.0.0. Platform-Tools is optional for USB installation. |
| curl | The curl command-line program for fetching five web libraries on the first build |

The build uses esbuild 0.25.0, Less 3.13.0 and csso-cli 4.0.2 from the Android-specific npm lockfile. No Gradle project, Python dependencies, NDK or emulator is required.

In Android Studio, open SDK Manager. Under SDK Platforms select Android 15 (API 35). Under SDK Tools enable Show Package Details, select Android SDK Build-Tools 35.0.0, then apply. Copy the SDK location shown at the top. If you already have [sdkmanager](https://developer.android.com/tools/sdkmanager) on PATH, you can install the same packages from a terminal.

```sh
sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"
```

## 2. Check out the Android branch

Use a new directory for the first checkout. The branch includes the mobile UI from [PR 1662](https://github.com/pmotschmann/Evolve/pull/1662) plus the Android wrapper. The PR branch alone contains only the web changes.

```sh
git clone --branch android-build https://github.com/caturnix/Evolve-idle-mobile.git Evolve-APK
cd Evolve-APK
```

## 3. Install the build dependencies and build

Run the commands from the repository root. Set ANDROID_HOME to your actual SDK directory if it differs from the examples. The Android lockfile lives in the android directory, so use the prefix shown here. A root-level npm install is unnecessary.

### Windows PowerShell

```powershell
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA "Android\Sdk"
py -3.12 --version
node --version
java -version
Get-Command java, keytool, curl.exe, npm.cmd
npm.cmd ci --prefix android --ignore-scripts --no-audit --no-fund
py -3.12 android/build.py
```

### Linux or macOS

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
# On macOS the usual location is "$HOME/Library/Android/sdk".
python3 --version
node --version
java -version
npm ci --prefix android --ignore-scripts --no-audit --no-fund
python3 android/build.py
```

You can also pass `--sdk "path/to/sdk"` to the script. The first build needs network access to npm and unpkg. It checks the downloaded libraries against the SHA-384 values in the game HTML and caches them in `android/out/cache`. The build regenerates the JavaScript and styles in a temporary directory, compiles the Android activity, aligns and signs the APK, then checks the signature, alignment and archive integrity. The APK itself has no Internet permission.

## 4. Find the APK and back up the signing key

A successful build prints the signing certificate fingerprint, APK path and SHA-256 checksum. The default output is `android/out/Evolve-1.5.0-Beta58-Build9-Personal.apk`.

On first use the script creates a signing key in `.evolve-android` under your home folder. Back up **both** `local.p12` and `keypass` in private, encrypted storage. The latter contains the password. Keep them outside the repository and never share them. You can use `--key-dir` to choose a private directory outside the checkout. Reuse the same directory for updates.

The default application ID is `org.local.evolve.beta15.personal`. The optional `--original-id` flag selects `org.local.evolve.beta15`. Only use it for an existing installation if you have its original signing key. The original key is excluded from this repository. Changing the ID alone cannot make a new key compatible with earlier beta builds. See [Android app signing](https://developer.android.com/studio/publish/app-signing).

## 5. Install and verify

1. Transfer the APK to the phone and open it with the system package installer. The minimum Android version is 8.0. Use a current Android System WebView.
2. Open Evolve Personal, select Settings and use Import save file to load the backup. Verify your progress before replacing any old copy.
3. Pin Resources, return to Game and tap the arrows beside Resources. Queue should replace it while the game tab stays open. Tap again to return. Drag the middle handle to resize.
4. Close and reopen the app to confirm your pin, panel sizes and saved progress. Test an export through Save as File.

With USB debugging enabled and an authorized phone, you can alternatively use Platform-Tools on PATH.

```sh
adb install -r android/out/Evolve-1.5.0-Beta58-Build9-Personal.apk
```

## 6. Update or rebuild

On the Android branch, update with `git pull --ff-only`. Repeat the Android npm command if the lockfile changed. Build with a higher number for another Beta 58 revision, for example `py -3.12 android/build.py --number 10` or `python3 android/build.py --number 10`. This changes the filename, version name, version code and About dialog. The script accepts 1 through 99 for this beta. Keep the application ID and key unchanged for in-place updates.

To bring newer web UI commits into this branch, first commit local work, then run `git fetch origin` and `git merge origin/mobile-ui-deadspace` from `android-build`. Review conflicts and test a fresh build before publishing. Keep Android commits on this branch so the upstream UI pull request stays focused.

## Troubleshooting

- **Missing SDK file** - Check that ANDROID_HOME is the directory containing both platforms and build-tools. Install the exact versions in step 1.
- **Missing package or compiler** - Run the npm command with `--prefix android` and check that Java 21 comes from a full JDK. Java 8 source-level warnings from the Android activity are expected on JDK 21.
- **Library integrity error** - Remove only the named cached file and retry. If it fails again, verify the upstream HTML and library version before proceeding.
- **Android reports a package conflict** - Check the package ID and signing certificate with [apksigner](https://developer.android.com/tools/apksigner). Use the personal build and a save export if the keys differ. Uninstalling erases app-local storage.
