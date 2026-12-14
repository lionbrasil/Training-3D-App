import zlib from 'node:zlib';

export interface ZipFileEntry {
  path: string;
  content: string | Buffer;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Pure Node.js deterministic ZIP builder (RFC 1951 deflate + CRC32).
 * Zero external CLI dependencies required; compatible with Android Studio, Gradle & unzip.
 */
export function buildZipArchive(entries: ZipFileEntry[]): Buffer {
  const now = new Date();
  const { dosTime, dosDate } = toDosTimeDate(now);
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanPath = entry.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBuf = Buffer.from(cleanPath, 'utf8');
    const rawData = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content, 'utf8');
    const crc = crc32(rawData);
    const compressed = zlib.deflateRawSync(rawData, { level: 6 });
    const useStore = compressed.length >= rawData.length;
    const payload = useStore ? rawData : compressed;
    const method = useStore ? 0 : 8;

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localChunks.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attrs
    centralHeader.writeUInt32LE(0, 38); // external file attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeModelFileToken(rawLabel: string): string {
  const cleaned = rawLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^lion[\s_-]*/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || 'Equipamento';
}

function toSafeJavaPackageSegment(raw: string): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!clean) return 'equipment';
  return /^[0-9]/.test(clean) ? `eq${clean}` : clean.slice(0, 32);
}

export interface AndroidApkProjectParams {
  app: Record<string, unknown>;
  equipment: Record<string, unknown> | null;
  categories: Record<string, unknown>[];
  contents: Record<string, unknown>[];
  appScopeToken?: string;
  serverOrigin: string;
}

export interface BuiltAndroidApkProject {
  zipBuffer: Buffer;
  zipFileName: string;
  apkFileName: string;
  applicationId: string;
  launchUrl: string;
  modelToken: string;
}

export function buildEquipmentAndroidApkProject(
  params: AndroidApkProjectParams
): BuiltAndroidApkProject {
  const { app, equipment, categories, contents, serverOrigin } = params;
  const slug = String(app.slug || 'equipamento').trim() || 'equipamento';
  const appName = String(app.appName || equipment?.name || 'Lion Mining App').trim();
  const shortName = String(app.shortName || appName).trim().slice(0, 24);
  const rawModel = String(
    equipment?.model || app.targetLabel || app.shortName || slug
  ).trim();
  const modelToken = sanitizeModelFileToken(rawModel);
  const apkFileName = `Lion_${modelToken}.apk`;
  const zipFileName = `Lion_${modelToken}_Android_APK_Project.zip`;
  const rootFolder = `Lion_${modelToken}_Android_APK`;
  const packageSeg = toSafeJavaPackageSegment(slug);
  const applicationId = `com.lionmining.app.${packageSeg}`;
  const cleanOrigin = serverOrigin.replace(/\/+$/, '');
  const launchUrl = `${cleanOrigin}/equipment/${encodeURIComponent(slug)}`;
  const versionCode = Math.max(1, Number(app.publishedVersion || app.version || 1));
  const versionName = `1.0.${versionCode}`;
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(app.accentColor || ''))
    ? String(app.accentColor)
    : '#F28C28';
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(String(app.themeColor || ''))
    ? String(app.themeColor)
    : '#101B2D';

  const offlineBundlePayload = {
    generatedAt: new Date().toISOString(),
    apkFileName,
    applicationId,
    launchUrl,
    accessMode: 'public',
    app: {
      ...app,
      accessMode: 'public',
    },
    equipment,
    categories,
    contents,
  };
  const offlineBundleJson = JSON.stringify(offlineBundlePayload, null, 2);

  const eqName = String(equipment?.name || appName);
  const eqManufacturer = String(equipment?.manufacturer || 'Não cadastrado');
  const eqModel = String(equipment?.model || modelToken);
  const eqCategory = String(equipment?.category || 'Mineração');
  const eqDescription = String(equipment?.description || app.description || '');
  const components = Array.isArray(equipment?.components)
    ? (equipment.components as Record<string, unknown>[])
    : [];

  const offlineFallbackHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${escapeHtml(appName)}</title>
  <style>
    :root { --bg: ${themeColor}; --accent: ${accentColor}; }
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0B1422; color: #E9EDF2; line-height: 1.5;
    }
    header {
      background: var(--bg); padding: 18px 16px; border-bottom: 1px solid rgba(255,255,255,0.12);
    }
    .badge {
      display: inline-block; padding: 3px 10px; border-radius: 6px;
      background: rgba(242,140,40,0.18); color: var(--accent); font-size: 11px; font-weight: 700;
    }
    h1 { margin: 8px 0 4px; font-size: 20px; }
    p.sub { margin: 0; font-size: 13px; color: #9FB0C7; }
    main { max-width: 820px; margin: 0 auto; padding: 16px; display: grid; gap: 14px; }
    .card {
      background: #131E2E; border: 1px solid #2A394E; border-radius: 14px; padding: 14px;
    }
    .card h2 { margin: 0 0 8px; font-size: 15px; color: var(--accent); }
    .btn {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 44px; padding: 0 16px; border-radius: 10px; border: 0;
      background: var(--accent); color: #101B2D; font-weight: 700; font-size: 13px;
      text-decoration: none; cursor: pointer;
    }
    ul { margin: 6px 0 0; padding-left: 18px; }
    li { margin-bottom: 6px; font-size: 13px; }
  </style>
</head>
<body>
  <header>
    <span class="badge">MODO OFFLINE LOCAL • ACESSO LIVRE</span>
    <h1>${escapeHtml(appName)}</h1>
    <p class="sub">${escapeHtml(eqManufacturer)} • ${escapeHtml(eqModel)} • ${escapeHtml(eqCategory)}</p>
  </header>
  <main>
    <div class="card">
      <h2>Conexão com o Ambiente 3D Interativo</h2>
      <p style="font-size:13px;color:#9FB0C7;margin-top:0;">
        Este APK abre diretamente o aplicativo exclusivo de <strong>${escapeHtml(eqName)}</strong> sem login ou senha.
        Quando houver conexão de rede, toque abaixo para sincronizar conteúdos e abrir o modelo 3D completo.
      </p>
      <a class="btn" href="${escapeHtml(launchUrl)}">Abrir Aplicativo Online / Sincronizar</a>
    </div>
    ${
      eqDescription
        ? `<div class="card"><h2>Resumo Técnico</h2><p style="font-size:13px;margin:0;">${escapeHtml(eqDescription)}</p></div>`
        : ''
    }
    <div class="card">
      <h2>Componentes Cadastrados (${components.length})</h2>
      ${
        components.length > 0
          ? `<ul>${components
              .slice(0, 60)
              .map(
                (c) =>
                  `<li><strong>${escapeHtml(String(c.name || 'Componente'))}</strong>${
                    c.system ? ` — ${escapeHtml(String(c.system))}` : ''
                  }</li>`
              )
              .join('')}</ul>`
          : '<p style="font-size:13px;color:#9FB0C7;margin:0;">Componentes sincronizados no pacote JSON local.</p>'
      }
    </div>
    <div class="card">
      <h2>Conteúdos Publicados (${contents.length})</h2>
      ${
        contents.length > 0
          ? `<ul>${contents
              .slice(0, 60)
              .map(
                (c) =>
                  `<li><strong>${escapeHtml(String(c.title || 'Conteúdo'))}</strong> (${escapeHtml(
                    String(c.categoryName || c.type || 'Técnico')
                  )})</li>`
              )
              .join('')}</ul>`
          : '<p style="font-size:13px;color:#9FB0C7;margin:0;">Nenhum conteúdo adicional publicado neste pacote.</p>'
      }
    </div>
  </main>
  <script>
    fetch('./offline-bundle.json').catch(function(){});
  </script>
</body>
</html>
`;

  const capacitorConfigJson = JSON.stringify(
    {
      appId: applicationId,
      appName,
      webDir: 'www',
      server: {
        url: launchUrl,
        cleartext: launchUrl.startsWith('http://'),
        allowNavigation: [new URL(launchUrl).host],
      },
      android: {
        allowMixedContent: false,
      },
    },
    null,
    2
  );

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${rootFolder}"
include(":app")
`;

  const rootBuildGradle = `plugins {
    id("com.android.application") version "8.5.2" apply false
}
`;

  const gradleProperties = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.enableJetifier=true
`;

  const appBuildGradle = `plugins {
    id("com.android.application")
}

android {
    namespace = "${applicationId}"
    compileSdk = 34

    defaultConfig {
        applicationId = "${applicationId}"
        minSdk = 24
        targetSdk = 34
        versionCode = ${versionCode}
        versionName = "${versionName}"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    applicationVariants.all {
        outputs.all {
            val output = this as com.android.build.gradle.internal.api.BaseVariantOutputImpl
            output.outputFileName = "${apkFileName}"
        }
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.11.0")
}
`;

  const androidManifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />

    <application
        android:allowBackup="true"
        android:icon="@drawable/ic_lion_launcher"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.LionApp"
        android:usesCleartextTraffic="${launchUrl.startsWith('http://') ? 'true' : 'false'}">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"
            android:launchMode="singleTask">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;

  const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escapeXml(shortName)}</string>
    <string name="app_full_name">${escapeXml(appName)}</string>
    <string name="launch_url">${escapeXml(launchUrl)}</string>
</resources>
`;

  const stylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.LionApp" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="android:statusBarColor">${themeColor}</item>
        <item name="android:navigationBarColor">${themeColor}</item>
        <item name="android:windowBackground">${themeColor}</item>
    </style>
</resources>
`;

  const launcherIconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="${themeColor}"
        android:pathData="M0,0h108v108h-108z" />
    <path
        android:fillColor="${accentColor}"
        android:pathData="M24,26h20v40h40v16H24z" />
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M56,26h28v16H56z" />
</vector>
`;

  const javaPackagePath = applicationId.replace(/\./g, '/');
  const mainActivityJava = `package ${applicationId};

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

public class MainActivity extends AppCompatActivity {
    private static final int PERMISSION_REQUEST_CODE = 4201;
    private static final String LAUNCH_URL = "${launchUrl.replace(/"/g, '\\"')}";
    private static final String OFFLINE_URL = "file:///android_asset/public/index.html";
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        fileChooserLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (filePathCallback == null) return;
                Uri[] results = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[] { data.getData() };
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
        );

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(isOnline() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);

        requestMediaPermissionsIfNeeded();

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }

            @Override
            public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Selecionar modelo 3D"));
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    view.loadUrl(OFFLINE_URL);
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    finish();
                }
            }
        });

        webView.loadUrl(isOnline() ? LAUNCH_URL : OFFLINE_URL);
    }

    private boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        Network network = cm.getActiveNetwork();
        if (network == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(network);
        return caps != null && (
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        );
    }

    private void requestMediaPermissionsIfNeeded() {
        String[] perms = new String[] { Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO };
        boolean missing = false;
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                missing = true;
                break;
            }
        }
        if (missing) {
            ActivityCompat.requestPermissions(this, perms, PERMISSION_REQUEST_CODE);
        }
    }
}
`;

  const githubActionYml = `name: Build ${apkFileName}

on:
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - name: Set up Android SDK
        uses: android-actions/setup-android@v3

      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: "8.7"

      - name: Build ${apkFileName}
        working-directory: android
        run: gradle assembleDebug --no-daemon

      - name: Upload ${apkFileName}
        uses: actions/upload-artifact@v4
        with:
          name: ${apkFileName.replace(/\.apk$/i, '')}
          path: android/app/build/outputs/apk/debug/${apkFileName}
`;

  const readmeMd = `# ${appName} — Pacote Android APK Individual

- **Arquivo APK alvo:** \`${apkFileName}\`
- **Application ID exclusivo:** \`${applicationId}\`
- **Link direto do equipamento (acesso livre, sem login):** ${launchUrl}
- **Versão publicada:** ${versionName}

## O que este pacote faz
1. Abre diretamente o aplicativo exclusivo de **${eqName}** (\`${eqModel}\`), sem login, senha ou autenticação Google.
2. Mantém isolamento total deste equipamento: nenhum dado da plataforma central ou de outros equipamentos é incluído.
3. Embute \`offline-bundle.json\` e página offline local para consulta em campo sem internet, atualizando automaticamente quando houver conexão.

## Como compilar o arquivo \`${apkFileName}\`
### Opção 1 — Android Studio (Desktop)
1. Extraia este ZIP e abra a pasta \`android/\` no Android Studio.
2. Aguarde a sincronização do Gradle.
3. Acesse **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. O APK será gerado em \`android/app/build/outputs/apk/debug/${apkFileName}\`.

### Opção 2 — GitHub Actions (Automático na Nuvem)
1. Envie o conteúdo desta pasta para um repositório GitHub.
2. Abra a aba **Actions > Build ${apkFileName} > Run workflow**.
3. Baixe o artefato \`${apkFileName}\` pronto para instalar nos dispositivos Android.
`;

  const entries: ZipFileEntry[] = [
    { path: `${rootFolder}/README_APK.md`, content: readmeMd },
    { path: `${rootFolder}/capacitor.config.json`, content: capacitorConfigJson },
    { path: `${rootFolder}/www/index.html`, content: offlineFallbackHtml },
    { path: `${rootFolder}/www/offline-bundle.json`, content: offlineBundleJson },
    { path: `${rootFolder}/.github/workflows/build-apk.yml`, content: githubActionYml },
    { path: `${rootFolder}/android/settings.gradle.kts`, content: settingsGradle },
    { path: `${rootFolder}/android/build.gradle.kts`, content: rootBuildGradle },
    { path: `${rootFolder}/android/gradle.properties`, content: gradleProperties },
    { path: `${rootFolder}/android/app/build.gradle.kts`, content: appBuildGradle },
    { path: `${rootFolder}/android/app/src/main/AndroidManifest.xml`, content: androidManifestXml },
    { path: `${rootFolder}/android/app/src/main/res/values/strings.xml`, content: stringsXml },
    { path: `${rootFolder}/android/app/src/main/res/values/styles.xml`, content: stylesXml },
    { path: `${rootFolder}/android/app/src/main/res/drawable/ic_lion_launcher.xml`, content: launcherIconXml },
    {
      path: `${rootFolder}/android/app/src/main/java/${javaPackagePath}/MainActivity.java`,
      content: mainActivityJava,
    },
    {
      path: `${rootFolder}/android/app/src/main/assets/public/index.html`,
      content: offlineFallbackHtml,
    },
    {
      path: `${rootFolder}/android/app/src/main/assets/public/offline-bundle.json`,
      content: offlineBundleJson,
    },
  ];

  return {
    zipBuffer: buildZipArchive(entries),
    zipFileName,
    apkFileName,
    applicationId,
    launchUrl,
    modelToken,
  };
}
