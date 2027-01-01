package com.hiddentunnel.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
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

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.safeBrowsingEnabled = true
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: android.webkit.WebResourceRequest
                ): Boolean {
                    val uri = request.url
                    if (uri.scheme == "https" && uri.host == SITE_HOST) return false
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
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

        setContentView(webView)
        webView.loadUrl(SITE_URL)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
        createNotificationChannel()
    }

    private inner class NativeBridge {
        @JavascriptInterface
        fun signInWithGoogle() {
            runOnUiThread { beginGoogleSignIn() }
        }

        @JavascriptInterface
        fun getFcmToken() {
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
        lifecycleScope.launch {
            try {
                val googleOption = GetGoogleIdOption.Builder()
                    .setServerClientId(getString(R.string.default_web_client_id))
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
            )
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
