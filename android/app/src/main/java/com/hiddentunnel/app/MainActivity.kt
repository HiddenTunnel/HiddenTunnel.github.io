package com.hiddentunnel.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialException
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var loadingIndicator: ProgressBar
    private lateinit var offlinePanel: LinearLayout
    private lateinit var credentialManager: CredentialManager
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val notificationPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    private val filePicker = registerForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri ->
        fileChooserCallback?.onReceiveValue(uri?.let { arrayOf(it) })
        fileChooserCallback = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, true)
        credentialManager = CredentialManager.create(this)

        loadingIndicator = ProgressBar(this).apply {
            isIndeterminate = true
            visibility = View.VISIBLE
        }
        offlinePanel = createOfflinePanel()
        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.safeBrowsingEnabled = true
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            setBackgroundColor(Color.rgb(5, 5, 5))
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    offlinePanel.visibility = View.GONE
                    loadingIndicator.visibility = View.VISIBLE
                }

                override fun onPageFinished(view: WebView, url: String) {
                    loadingIndicator.visibility = View.GONE
                }

                override fun onReceivedError(
                    view: WebView,
                    request: android.webkit.WebResourceRequest,
                    error: android.webkit.WebResourceError
                ) {
                    if (request.isForMainFrame) showOfflinePanel()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: android.webkit.WebResourceRequest
                ): Boolean {
                    val uri = request.url
                    if (uri.scheme == "https" && uri.host == SITE_HOST) return false
                    if (uri.scheme == "https" || uri.scheme == "mailto" || uri.scheme == "tel") {
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                            .onFailure { android.util.Log.w(TAG, "No app can open $uri", it) }
                    }
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView, newProgress: Int) {
                    loadingIndicator.visibility = if (newProgress < 100) View.VISIBLE else View.GONE
                }

                override fun onShowFileChooser(
                    view: WebView,
                    callback: ValueCallback<Array<Uri>>,
                    params: FileChooserParams
                ): Boolean {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = callback
                    val mimeType = params.acceptTypes.firstOrNull { it.isNotBlank() } ?: "*/*"
                    filePicker.launch(mimeType)
                    return true
                }
            }
            addJavascriptInterface(NativeBridge(), "NativeAuth")
        }

        val content = FrameLayout(this).apply {
            setBackgroundColor(Color.rgb(5, 5, 5))
            addView(webView, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
            addView(loadingIndicator, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            ))
            addView(offlinePanel, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
        }
        setContentView(content)
        webView.loadUrl(SITE_URL)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
        createNotificationChannel()
    }

    private fun createOfflinePanel(): LinearLayout {
        val message = TextView(this).apply {
            text = "You’re offline or the connection was interrupted."
            setTextColor(Color.WHITE)
            textSize = 16f
            gravity = Gravity.CENTER
        }
        val retry = Button(this).apply {
            text = "Try again"
            setOnClickListener {
                offlinePanel.visibility = View.GONE
                loadingIndicator.visibility = View.VISIBLE
                webView.reload()
            }
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 24, 32, 24)
            setBackgroundColor(Color.rgb(5, 5, 5))
            visibility = View.GONE
            addView(message, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ))
            addView(retry, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                gravity = Gravity.CENTER
                topMargin = 16
            })
        }
    }

    private fun showOfflinePanel() {
        loadingIndicator.visibility = View.GONE
        offlinePanel.visibility = View.VISIBLE
    }

    private inner class NativeBridge {
        @JavascriptInterface
        fun signInWithGoogle() {
            runOnUiThread { beginGoogleSignIn() }
        }

        @JavascriptInterface
        fun isGoogleSignInAvailable(): Boolean = BuildConfig.HAS_GOOGLE_SIGN_IN

        @JavascriptInterface
        fun isPushAvailable(): Boolean = BuildConfig.HAS_FIREBASE_CONFIG

        @JavascriptInterface
        fun getFcmToken() {
            if (!BuildConfig.HAS_FIREBASE_CONFIG) {
                android.util.Log.i(TAG, "Push notifications are not configured in this build.")
                return
            }
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token -> dispatchFcmToken(token) }
                .addOnFailureListener { error ->
                    android.util.Log.e(TAG, "Could not get the FCM token", error)
                }
        }

        @JavascriptInterface
        fun requestPushPermission() {
            runOnUiThread {
                if (
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) != PackageManager.PERMISSION_GRANTED
                ) {
                    notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        }
    }

    private fun beginGoogleSignIn() {
        if (!BuildConfig.HAS_GOOGLE_SIGN_IN) {
            dispatchGoogleAuth(error = "Google sign-in is not configured in this app build. Use username and password.")
            return
        }
        lifecycleScope.launch {
            try {
                val googleOption = GetGoogleIdOption.Builder()
                    .setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                    .setFilterByAuthorizedAccounts(false)
                    .setAutoSelectEnabled(false)
                    .build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build()
                val result = credentialManager.getCredential(this@MainActivity, request)
                val credential = result.credential
                if (
                    credential !is CustomCredential ||
                    credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    throw IllegalStateException("Google did not return an ID token.")
                }

                val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
                dispatchGoogleAuth(idToken = googleCredential.idToken)
            } catch (error: GetCredentialException) {
                dispatchGoogleAuth(error = error.message ?: "Google sign-in was cancelled.")
            } catch (error: Exception) {
                dispatchGoogleAuth(error = error.message ?: "Google sign-in failed.")
            }
        }
    }

    private fun dispatchGoogleAuth(idToken: String? = null, error: String? = null) {
        val detail = JSONObject()
        if (idToken != null) detail.put("idToken", idToken)
        if (error != null) detail.put("error", error)
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('native-google-auth',{detail:$detail}))",
                null
            )
        }
    }

    private fun dispatchFcmToken(token: String) {
        val detail = JSONObject().put("token", token)
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('native-fcm-token',{detail:$detail}))",
                null
            )
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = android.app.NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel_name),
                android.app.NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "New messages and connection requests"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 180, 100, 180)
                setSound(
                    android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_NOTIFICATION),
                    android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
            }
            getSystemService(android.app.NotificationManager::class.java)
                .createNotificationChannel(channel)
        }
    }

    companion object {
        const val SITE_HOST = "hiddentunnel.github.io"
        const val SITE_URL = "https://hiddentunnel.github.io/"
        const val CHANNEL_ID = "hidden_tunnel_messages"
        const val TAG = "HiddenTunnel"
    }
}
