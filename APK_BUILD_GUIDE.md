# DubSnap — 100% Original Native Android APK Build Guide (ZERO WebView)

Ab repository root par hi (`app/`, `gradle/libs.versions.toml`, `settings.gradle`, `build.gradle`) **100% pure native Android app** configured hai — **AGP 9.1.1** aur **Gradle 9.3.1** ke saath, aur isme **koi WebView nahi hai**.

## Native Android Features Built In
- **Native UI:** Material 3 (`app/src/main/res/layout/activity_main.xml`, `RecyclerView` script editor, History tab, searchable 22 Languages tab, native `BottomNavigationView`).
- **Native Video Player:** **AndroidX Media3 ExoPlayer** (`PlayerView`) with live caption overlay & **Original Video vs Dubbed MP4** instant switch + Mute/Captions/Speed controls.
- **Native Networking:** Pure Java `HttpURLConnection` REST client (`ApiClient.java`) connecting directly to `https://dubsnap-1.ai.studio` (with automatic fallback to Cloud Run), plus video URL loader & chunked upload.
- **Native Downloads:** Android **`DownloadManager`** for full-size MP4 exports & native **`MediaStore`** for WAV and SRT exports.
- **Native Audio Clip Preview:** Built-in `MediaPlayer` to play individual dubbed lines.
- **Native Persistence:** `SharedPreferences` (`HistoryStore.java`).
- **Real Google AdMob SDK:**
  - App ID: `ca-app-pub-7281786492717514~2778604248` (`app/src/main/AndroidManifest.xml`)
  - Banner Ad (sirf dubbing ke waqt): `ca-app-pub-7281786492717514/9890148369`
  - Interstitial Ad (sirf MP4 download ke waqt): `ca-app-pub-7281786492717514/8385495005`
  - Rewarded Ad ID (ready in `BuildConfig`): `ca-app-pub-7281786492717514/5750121373`

## Option 1: GitHub Actions se APK Build + Direct Release Download
1. Is repository ko GitHub par push karein (`main` branch).
2. GitHub Actions automatically **Java 17**, **Gradle 9.3.1**, aur **AGP 9.1.1** (`gradle/libs.versions.toml`) use karke `gradle :app:assembleDebug --stacktrace --no-daemon` run karega.
3. Build ke baad **`app-debug-apk`** artifact aur **GitHub Releases** ke **Assets** section mein direct `.apk` file phone par download ke liye mil jayegi.

## Option 2: Android Studio se Local / Signed Release APK
1. Android Studio kholein → **Open** → repository ka **root folder** select karein.
2. Gradle sync hone dein (JDK 17, Gradle 9.3.1, AGP 9.1.1).
3. Debug APK: **Build → Build Bundle(s) / APK(s) → Build APK(s)** (`app/build/outputs/apk/debug/app-debug.apk`).

Backend URL change karna ho to `app/build.gradle` mein `DUBSNAP_APP_URL` update karein.
