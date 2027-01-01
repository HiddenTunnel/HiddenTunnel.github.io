# Hidden Tunnel Android app setup

The Android project wraps `https://hiddentunnel.github.io/` in a WebView. Google sign-in uses Android Credential Manager and passes its Google ID token to the website's Firebase Auth session. Message and connection-request notifications use Firebase Cloud Messaging (FCM).

## Firebase configuration

1. In Firebase project `urbannoir-13ce8`, add an Android app with package name `com.hiddentunnel.app`.
2. Register the app's signing certificate SHA-1 and SHA-256 fingerprints in Firebase. For a debug build, Android Studio can show the debug certificate under **Gradle > app > Tasks > android > signingReport**.
3. Download that Android app's `google-services.json` into `android/app/google-services.json`. Do not commit credentials or signing keys.
4. In Firebase Authentication, enable Google sign-in and add `hiddentunnel.github.io` to **Authorized domains**. Ensure the web OAuth client ID generated for the Firebase project is present in `google-services.json`.
5. Deploy the Firestore rules and message sender functions from the repository root:

   ```sh
   firebase deploy --only firestore:rules,functions
   ```

   Cloud Functions and FCM delivery require a Firebase project with billing and Cloud Messaging enabled.

## Build the APK

Open the `android` directory in Android Studio, allow Gradle sync to finish after adding `google-services.json`, then select **Build > Build Bundle(s) / APK(s) > Build APK(s)**. The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

The website's Settings page controls push opt-in. Android 13 and later also require the user to grant the system notification permission. Push tokens are removed from the signed-in user's Firestore profile when logging out on the app.
