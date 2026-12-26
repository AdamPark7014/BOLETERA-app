plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "mx.boletera.mobile"
    compileSdk = 36

    defaultConfig {
        applicationId = "mx.boletera.mobile"
        minSdk = 24
        targetSdk = 36
        versionCode = (project.findProperty("VERSION_CODE") as String?)?.toInt() ?: 6
        versionName = (project.findProperty("VERSION_NAME") as String?) ?: "1.1.0"

        // La URL del API se inyecta en compilación: un APK de desarrollo no debe
        // poder apuntar a producción por descuido, ni al revés.
        buildConfigField(
            "String",
            "API_BASE_URL",
            "\"${project.findProperty("API_BASE_URL") ?: "http://10.0.2.2:4001/api/v1"}\"",
        )
        // Ayuda del Perfil: WhatsApp (solo dígitos con lada de país; vacío = sin fila de WhatsApp) y correo de
        // soporte. Se cambian con -PSOPORTE_WHATSAPP=52… y -PSOPORTE_EMAIL=… sin tocar código.
        buildConfigField(
            "String",
            "SOPORTE_WHATSAPP",
            "\"${project.findProperty("SOPORTE_WHATSAPP") ?: ""}\"",
        )
        buildConfigField(
            "String",
            "SOPORTE_EMAIL",
            "\"${project.findProperty("SOPORTE_EMAIL") ?: "soporte@dominio.mx"}\"",
        )
        // Origen de la web pública: el botón «Compartir» manda la ficha del evento.
        buildConfigField(
            "String",
            "WEB_BASE_URL",
            "\"${project.findProperty("WEB_BASE_URL") ?: "http://10.0.2.2:3000"}\"",
        )
        // Entrar con Google: ID de cliente de TIPO WEB (el `serverClientId` del SDK, el mismo que va en
        // GOOGLE_CLIENT_IDS del API). Se pasa con -PGOOGLE_WEB_CLIENT_ID=… y NO se versiona. Vacío = el botón
        // «Continuar con Google» no aparece. No es un secreto, pero tampoco lleva valor de producción en el repo.
        buildConfigField(
            "String",
            "GOOGLE_WEB_CLIENT_ID",
            "\"${project.findProperty("GOOGLE_WEB_CLIENT_ID") ?: ""}\"",
        )
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }

    // «Acerca de → Licencias» lee los textos de las licencias de apps/mobile-native/licencias (la misma fuente que iOS):
    // se copian a un directorio generado y de ahí entran al APK como assets, sin duplicarlos en el repo.
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/licencias/assets"))

    testOptions {
        unitTests.isReturnDefaultValues = true
        // Las pruebas de pantalla (Robolectric + Compose) leen los recursos de la app.
        unitTests.isIncludeAndroidResources = true
    }
}

// Compose pide coroutines-test 1.10.1; las pruebas usan la misma 1.9.0 que la app.
configurations.matching { it.name.contains("UnitTest") }.configureEach {
    resolutionStrategy.dependencySubstitution {
        val prueba = "org.jetbrains.kotlinx:kotlinx-coroutines-test-jvm:1.9.0"
        substitute(module("org.jetbrains.kotlinx:kotlinx-coroutines-test")).using(module(prueba))
        substitute(module("org.jetbrains.kotlinx:kotlinx-coroutines-test-jvm")).using(module(prueba))
    }
}

val copiarLicencias by tasks.registering(Copy::class) {
    from(rootProject.projectDir.resolve("../licencias")) { include("*.txt") }
    into(layout.buildDirectory.dir("generated/licencias/assets/licencias"))
}
// Toda tarea de lint (también «generateReleaseLintVitalReportModel», que bundleRelease corre) lee ese directorio:
// con el filtro anterior la build de release de tienda fallaba por dependencia implícita (20-12-2026).
tasks.matching { it.name.matches(Regex("merge.*Assets")) || it.name.matches(Regex(".*[Ll]int.*")) }
    .configureEach { dependsOn(copiarLicencias) }

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.02.00")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.core:core-ktx:1.17.0")
    // Arranque: fondo negro y la «B» dorada (Android 12+ nativo, y la misma pantalla en versiones viejas).
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.0")
    implementation("androidx.navigation:navigation-compose:2.9.0")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3:1.3.2")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")

    // La clave de firma de cada boleto ES la credencial de entrada: se guarda
    // cifrada, nunca en SharedPreferences a secas.
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("androidx.datastore:datastore-preferences:1.1.7")

    // Generación del QR en el dispositivo. Sin esto habría que pedirle la imagen
    // al servidor, que es justo lo que impide funcionar sin cobertura.
    implementation("com.google.zxing:core:3.5.3")

    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Carteles de los eventos (Inicio, Buscar, Boletos): descarga, caché en disco y recorte.
    implementation("io.coil-kt.coil3:coil-compose:3.1.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.1.0")

    // Tarjeta: abre la URL del banco en Custom Tab (Chrome Custom Tabs).
    implementation("androidx.browser:browser:1.8.0")

    // Entrar con Google (y reconfirmar la identidad al eliminar la cuenta): Credential Manager con el
    // botón «Sign in with Google». En Android 13 o menos lo atiende Google Play Services.
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    // 1.1.1 y no la 1.2.x: las 1.2.x se compilaron con Kotlin 2.4 y este proyecto usa 2.1 (no las puede leer).
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")

    // Puerta: cámara a pantalla completa y lectura del QR en el propio teléfono.
    // El modelo de ML Kit va dentro del APK (no el de Play Services): la puerta
    // debe leer aunque el teléfono no tenga Google Play o esté sin señal.
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-lifecycle:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")

    testImplementation("junit:junit:4.13.2")
    // org.json real en pruebas locales: el de Android es un stub que devuelve vacío.
    testImplementation("org.json:json:20240303")
    // Pantallas en la JVM, sin emulador: que un aviso no quede tapado.
    testImplementation(composeBom)
    testImplementation("androidx.compose.ui:ui-test-junit4")
    testImplementation("org.robolectric:robolectric:4.14.1")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
