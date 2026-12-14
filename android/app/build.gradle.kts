plugins {
    id("com.android.application")
}

android {
    namespace = "io.github.metopq.pocketdesk"
    compileSdk = 34

    defaultConfig {
        applicationId = "io.github.metopq.pocketdesk"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("POCKETDESK_KEYSTORE")
            if (!ksPath.isNullOrBlank()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("POCKETDESK_STORE_PASS") ?: "pocketdesk"
                keyAlias = System.getenv("POCKETDESK_KEY_ALIAS") ?: "pocketdesk"
                keyPassword = System.getenv("POCKETDESK_KEY_PASS") ?: "pocketdesk"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            val ksPath = System.getenv("POCKETDESK_KEYSTORE")
            if (!ksPath.isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
}
