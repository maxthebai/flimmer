plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "de.inframax.flimmer"
    compileSdk = 34

    defaultConfig {
        applicationId = "de.inframax.flimmer.tv"
        minSdk = 22
        targetSdk = 34
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    signingConfigs {
        create("release") {
            // Fester Schlüssel, damit Updates sich ohne Deinstallation installieren lassen.
            storeFile = rootProject.file("flimmer-tv.jks")
            storePassword = System.getenv("FLIMMER_KEYSTORE_PASSWORD") ?: "flimmer-tv"
            keyAlias = "flimmer"
            keyPassword = System.getenv("FLIMMER_KEYSTORE_PASSWORD") ?: "flimmer-tv"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
        debug {
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}
