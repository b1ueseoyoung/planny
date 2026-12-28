// Expo Config Plugin: Android APK 빌드(prebuild / EAS Build) 시
// 카드·페이 앱 전용 NotificationListenerService와 React Native 브리지 모듈을 주입한다.
// Expo Go나 iOS 빌드에는 영향을 주지 않으며, 문자(SMS)·메신저 앱은 네이티브 계층에서도 필터링한다.

const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod, withMainApplication } = require("@expo/config-plugins");

const SERVICE_CLASS = ".payment.PlannyPaymentNotificationService";

function serviceKotlin(pkg) {
  return `package ${pkg}.payment

import android.app.Notification
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

class PlannyPaymentNotificationService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    val pkg = sbn.packageName ?: return

    val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    if (!prefs.getBoolean(KEY_ENABLED, false)) return

    val allowed = prefs.getStringSet(KEY_ALLOWED_PACKAGES, emptySet()) ?: emptySet()
    if (!allowed.contains(pkg)) return

    val extras = sbn.notification?.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
    val shortText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
    val body = if (bigText.isNotEmpty()) bigText else shortText
    if (title.isEmpty() && body.isEmpty()) return

    val item = JSONObject().apply {
      put("id", "an_\${sbn.postTime}_\${sbn.id}")
      put("packageName", pkg)
      put("title", title)
      put("text", body)
      put("postedAt", sbn.postTime)
    }

    synchronized(LOCK) {
      val existing = try {
        JSONArray(prefs.getString(KEY_QUEUE, "[]") ?: "[]")
      } catch (_: Exception) {
        JSONArray()
      }
      val next = JSONArray()
      next.put(item)
      val maxKeep = 49
      for (i in 0 until minOf(existing.length(), maxKeep)) {
        next.put(existing.get(i))
      }
      prefs.edit().putString(KEY_QUEUE, next.toString()).apply()
    }

    onLiveNotification?.invoke(item.toString())
  }

  companion object {
    const val PREFS_NAME = "planny_payment_listener"
    const val KEY_ENABLED = "enabled"
    const val KEY_ALLOWED_PACKAGES = "allowed_packages"
    const val KEY_QUEUE = "pending_queue"
    val LOCK = Any()

    @Volatile
    var onLiveNotification: ((String) -> Unit)? = null
  }
}
`;
}

function moduleKotlin(pkg) {
  return `package ${pkg}.payment

import android.content.Context
import android.content.Intent
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule

class PlannyPaymentListenerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    PlannyPaymentNotificationService.onLiveNotification = { json ->
      if (reactContext.hasActiveReactInstance()) {
        reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT_NAME, json)
      }
    }
  }

  override fun getName(): String = "PlannyPaymentListener"

  override fun invalidate() {
    super.invalidate()
    PlannyPaymentNotificationService.onLiveNotification = null
  }

  @ReactMethod
  fun isPermissionGranted(promise: Promise) {
    try {
      val flat = Settings.Secure.getString(reactContext.contentResolver, "enabled_notification_listeners") ?: ""
      val granted = flat.split(":").any { it.contains(reactContext.packageName) }
      promise.resolve(granted)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openNotificationAccessSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun configureFilter(enabled: Boolean, allowedPackages: ReadableArray, promise: Promise) {
    try {
      val set = mutableSetOf<String>()
      for (i in 0 until allowedPackages.size()) {
        val value = allowedPackages.getString(i)
        if (!value.isNullOrBlank()) set.add(value)
      }
      val prefs = reactContext.getSharedPreferences(
        PlannyPaymentNotificationService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      prefs.edit()
        .putBoolean(PlannyPaymentNotificationService.KEY_ENABLED, enabled)
        .putStringSet(PlannyPaymentNotificationService.KEY_ALLOWED_PACKAGES, set)
        .apply()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("FILTER_ERROR", e.message)
    }
  }

  @ReactMethod
  fun drainQueuedNotifications(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        PlannyPaymentNotificationService.PREFS_NAME,
        Context.MODE_PRIVATE
      )
      val raw = synchronized(PlannyPaymentNotificationService.LOCK) {
        val current = prefs.getString(PlannyPaymentNotificationService.KEY_QUEUE, "[]") ?: "[]"
        prefs.edit().putString(PlannyPaymentNotificationService.KEY_QUEUE, "[]").apply()
        current
      }
      promise.resolve(raw)
    } catch (e: Exception) {
      promise.resolve("[]")
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // NativeEventEmitter 호환용 스텁
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // NativeEventEmitter 호환용 스텁
  }

  companion object {
    const val EVENT_NAME = "PlannyPaymentNotification"
  }
}
`;
}

function packageKotlin(pkg) {
  return `package ${pkg}.payment

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class PlannyPaymentListenerPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(PlannyPaymentListenerModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function withPaymentManifest(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (!app) return mod;

    if (!Array.isArray(app.service)) {
      app.service = [];
    }

    const exists = app.service.some((s) => s.$?.["android:name"] === SERVICE_CLASS);
    if (!exists) {
      app.service.push({
        $: {
          "android:name": SERVICE_CLASS,
          "android:label": "Planny 결제 알림 기록",
          "android:permission": "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
          "android:exported": "true",
        },
        "intent-filter": [
          {
            action: [
              {
                $: {
                  "android:name": "android.service.notification.NotificationListenerService",
                },
              },
            ],
          },
        ],
      });
    }
    return mod;
  });
}

function withPaymentNativeSources(config) {
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      const pkg = mod.android?.package || "com.planny.app";
      const pkgPath = pkg.replace(/\./g, path.sep);
      const targetDir = path.join(mod.modRequest.platformProjectRoot, "app", "src", "main", "java", pkgPath, "payment");
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, "PlannyPaymentNotificationService.kt"), serviceKotlin(pkg), "utf8");
      fs.writeFileSync(path.join(targetDir, "PlannyPaymentListenerModule.kt"), moduleKotlin(pkg), "utf8");
      fs.writeFileSync(path.join(targetDir, "PlannyPaymentListenerPackage.kt"), packageKotlin(pkg), "utf8");
      return mod;
    },
  ]);
}

function withPaymentMainApplication(config) {
  return withMainApplication(config, (mod) => {
    const pkg = mod.android?.package || "com.planny.app";
    let contents = mod.modResults.contents;
    const importLine = `import ${pkg}.payment.PlannyPaymentListenerPackage`;
    if (!contents.includes(importLine)) {
      contents = contents.replace(/(package\s+[^\n]+\n)/, `$1\n${importLine}\n`);
    }
    if (!contents.includes("PlannyPaymentListenerPackage()")) {
      contents = contents.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)/,
        `$1\n              add(PlannyPaymentListenerPackage())`,
      );
    }
    mod.modResults.contents = contents;
    return mod;
  });
}

module.exports = function withAndroidPaymentListener(config) {
  config = withPaymentManifest(config);
  config = withPaymentNativeSources(config);
  config = withPaymentMainApplication(config);
  return config;
};
