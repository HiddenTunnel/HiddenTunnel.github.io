plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val googleServicesFile = file("google-services.json")
val googleServices = if (googleServicesFile.isFile) {
    runCatching {
        groovy.json.JsonSlurper().parse(googleServicesFile) as? Map<*, *>
    }.getOrNull()
} else {
    null
}
val googleServiceClient = (googleServices?.get("client") as? List<*>)
    ?.mapNotNull { it as? Map<*, *> }
    ?.firstOrNull { client ->
        val clientInfo = client["client_info"] as? Map<*, *>
        val androidInfo = clientInfo?.get("android_client_info") as? Map<*, *>
        androidInfo?.get("package_name") == "com.hiddentunnel.app"
    }
val googleWebClientId = ((googleServiceClient?.get("oauth_client") as? List<*>)
    ?.mapNotNull { it as? Map<*, *> }
    ?.firstOrNull { it["client_type"].toString() == "3" }
    ?.get("client_id") as? String).orEmpty()
val hasFirebaseConfig = googleServiceClient != null
val hasGoogleSignIn = hasFirebaseConfig && googleWebClientId.isNotBlank()

if (hasFirebaseConfig) {
    apply(plugin = "com.google.gms.google-services")
}

android {
    namespace = "com.hiddentunnel.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.hiddentunnel.app"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("boolean", "HAS_FIREBASE_CONFIG", hasFirebaseConfig.toString())
        buildConfigField("boolean", "HAS_GOOGLE_SIGN_IN", hasGoogleSignIn.toString())
        buildConfigField(
            "String",
            "GOOGLE_WEB_CLIENT_ID",
            groovy.json.JsonOutput.toJson(googleWebClientId)
        )
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation(platform("com.google.firebase:firebase-bom:33.9.0"))
    implementation("com.google.firebase:firebase-messaging")
}
