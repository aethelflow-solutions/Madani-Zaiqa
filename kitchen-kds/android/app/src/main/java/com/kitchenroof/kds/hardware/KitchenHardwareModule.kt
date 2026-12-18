package com.kitchenroof.kds.hardware

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.admin.DevicePolicyManager
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import android.view.WindowManager
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.SocketTimeoutException
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Collections
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@ReactModule(name = KitchenHardwareModule.NAME)
class KitchenHardwareModule(private val reactContext: ReactApplicationContext) :
  NativeKitchenHardwareSpec(reactContext),
  LifecycleEventListener {

  companion object {
    const val NAME = "KitchenHardware"
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private const val REQUEST_CODE_CAPTURE = 49102
    private const val MAX_PRINT_PAYLOAD_BYTES = 1_048_576
    private const val KEYSTORE_ALIAS = "KitchenRoofKdsAesMaster_v1"
    private const val SECURE_PREFS_NAME = "kr_kds_keystore_prefs"
    private const val MASTER_SECRET_PREF_KEY = "__mmkv_wrapped_master_key__"
  }

  private val ioExecutor = Executors.newFixedThreadPool(8)
  private val scheduler = Executors.newSingleThreadScheduledExecutor()
  private val completedPrintKeys: MutableMap<String, Boolean> = Collections.synchronizedMap(
    object : LinkedHashMap<String, Boolean>(128, 0.75f, true) {
      override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Boolean>?): Boolean = size > 500
    }
  )
  private val printerLocks = ConcurrentHashMap<String, Any>()
  private var speechRecognizer: SpeechRecognizer? = null
  private var continuousVoice = false
  private var voiceLocale = "en-IN"
  private var pendingCapturePromise: Promise? = null
  private var pendingCaptureFile: File? = null
  private var pendingCaptureOptions: ReadableMap? = null

  private val activityListener: ActivityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?
    ) {
      if (requestCode != REQUEST_CODE_CAPTURE) return
      val promise = pendingCapturePromise ?: return
      val file = pendingCaptureFile
      val opts = pendingCaptureOptions
      pendingCapturePromise = null
      pendingCaptureFile = null
      pendingCaptureOptions = null

      if (resultCode != Activity.RESULT_OK || file == null || !file.exists()) {
        try { file?.delete() } catch (_: Exception) {}
        val cancelled = Arguments.createMap().apply {
          putBoolean("cancelled", true)
          putString("mode", opts?.getString("mode") ?: "SEAL_PHOTO")
          putNull("barcodeValue")
          putNull("localFileUri")
          putNull("base64Jpeg")
          putInt("width", 0)
          putInt("height", 0)
          putInt("byteSize", 0)
        }
        promise.resolve(cancelled)
        return
      }

      ioExecutor.execute {
        try {
          val maxDim = if (opts?.hasKey("maxDimensionPx") == true) opts.getInt("maxDimensionPx") else 1080
          val maxBytes = if (opts?.hasKey("maxBytes") == true) opts.getInt("maxBytes") else 307_200
          val decoded = BitmapFactory.decodeFile(file.absolutePath)
            ?: throw IllegalStateException("Unable to decode captured seal image")

          val scaled = scaleBitmapIfNeeded(decoded, maxDim)
          // Re-encoding bitmap strips EXIF metadata (location/device serial) cleanly
          val compressed = compressWithinBudget(scaled, maxBytes)
          val outFile = File(reactContext.cacheDir, "seal_clean_${System.currentTimeMillis()}.jpg")
          outFile.writeBytes(compressed)

          val map = Arguments.createMap().apply {
            putBoolean("cancelled", false)
            putString("mode", opts?.getString("mode") ?: "SEAL_PHOTO")
            putNull("barcodeValue")
            putString("localFileUri", Uri.fromFile(outFile).toString())
            putString("base64Jpeg", Base64.encodeToString(compressed, Base64.NO_WRAP))
            putInt("width", scaled.width)
            putInt("height", scaled.height)
            putInt("byteSize", compressed.size)
          }
          promise.resolve(map)
        } catch (err: Exception) {
          promise.reject("CAPTURE_ENCODE_FAILED", err.message, err)
        } finally {
          try { file.delete() } catch (_: Exception) {}
        }
      }
    }
  }

  init {
    reactContext.addLifecycleEventListener(this)
    reactContext.addActivityEventListener(activityListener)
  }

  override fun getName(): String = NAME

  override fun invalidate() {
    super.invalidate()
    UiThreadUtil.runOnUiThread {
      speechRecognizer?.destroy()
      speechRecognizer = null
    }
    ioExecutor.shutdownNow()
    scheduler.shutdownNow()
  }

  override fun onHostResume() {}
  override fun onHostPause() {}
  override fun onHostDestroy() {
    UiThreadUtil.runOnUiThread {
      speechRecognizer?.destroy()
      speechRecognizer = null
    }
  }

  override fun printEscPosTcp(options: ReadableMap, promise: Promise) {
    val ip = (options.getString("ip") ?: "").trim()
    val port = if (options.hasKey("port")) options.getInt("port") else 9100
    val payloadB64 = options.getString("payloadBase64") ?: ""
    val timeoutMs = if (options.hasKey("timeoutMs")) options.getInt("timeoutMs") else 3000
    val printJobKey = options.getString("printJobKey") ?: ""

    if (printJobKey.isNotEmpty() && completedPrintKeys.containsKey(printJobKey)) {
      promise.resolve(buildPrintResult(true, printJobKey, "ONLINE", null, null, 0))
      return
    }

    val validatedAddr = parsePrivateLanIpv4(ip)
    if (validatedAddr == null || port !in 9100..9102) {
      promise.resolve(
        buildPrintResult(
          false,
          printJobKey,
          "OFFLINE",
          "INVALID_PRINTER_TARGET",
          "Printer target must be a private LAN IPv4 address on port 9100-9102.",
          0
        )
      )
      return
    }

    ioExecutor.execute {
      val started = System.currentTimeMillis()
      val lock = printerLocks.computeIfAbsent("tcp:$ip:$port") { Any() }
      synchronized(lock) {
        val socket = Socket()
        try {
          val rawBytes = Base64.decode(payloadB64, Base64.DEFAULT)
          if (rawBytes.size > MAX_PRINT_PAYLOAD_BYTES) {
            throw IllegalArgumentException("Print payload exceeds 1 MiB limit")
          }
          socket.connect(InetSocketAddress(validatedAddr, port), timeoutMs.coerceIn(500, 10_000))
          socket.soTimeout = 400
          val out = socket.getOutputStream()
          val input = socket.getInputStream()

          // Probe ESC/POS real-time printer status (`DLE EOT 1`) cleanly
          var probeStatus = "ONLINE"
          try {
            out.write(byteArrayOf(0x10, 0x04, 0x01))
            out.flush()
            val statusByte = input.read()
            if (statusByte >= 0 && (statusByte and 0x08) != 0) {
              probeStatus = "OFFLINE"
            }
            out.write(byteArrayOf(0x10, 0x04, 0x02))
            out.flush()
            val errByte = input.read()
            if (errByte >= 0) {
              if ((errByte and 0x04) != 0) probeStatus = "COVER_OPEN"
              if ((errByte and 0x20) != 0) probeStatus = "PAPER_OUT"
            }
          } catch (_: SocketTimeoutException) {
            // Some budget ESC/POS ethernet bridges omit status reply while accepting print stream
          }

          if (probeStatus == "PAPER_OUT" || probeStatus == "COVER_OPEN" || probeStatus == "OFFLINE") {
            val dur = (System.currentTimeMillis() - started).toInt()
            promise.resolve(
              buildPrintResult(false, printJobKey, probeStatus, "PRINTER_$probeStatus", "Printer reported $probeStatus", dur)
            )
            return@synchronized
          }

          socket.soTimeout = timeoutMs.coerceIn(1000, 10_000)
          out.write(rawBytes)
          out.flush()
          if (printJobKey.isNotEmpty()) {
            completedPrintKeys[printJobKey] = true
          }
          val dur = (System.currentTimeMillis() - started).toInt()
          promise.resolve(buildPrintResult(true, printJobKey, "ONLINE", null, null, dur))
        } catch (err: Exception) {
          val dur = (System.currentTimeMillis() - started).toInt()
          promise.resolve(
            buildPrintResult(false, printJobKey, "OFFLINE", "TCP_PRINT_ERROR", err.message ?: "TCP socket error", dur)
          )
        } finally {
          try {
            socket.close()
          } catch (_: Exception) {}
        }
      }
    }
  }

  @SuppressLint("MissingPermission")
  override fun printEscPosBluetooth(options: ReadableMap, promise: Promise) {
    val mac = (options.getString("macAddress") ?: "").trim().uppercase()
    val transport = options.getString("transport") ?: "BT_SPP"
    val payloadB64 = options.getString("payloadBase64") ?: ""
    val printJobKey = options.getString("printJobKey") ?: ""

    if (!hasBluetoothConnectPermission()) {
      promise.resolve(
        buildPrintResult(false, printJobKey, "OFFLINE", "PERMISSION_DENIED", "BLUETOOTH_CONNECT permission is required.", 0)
      )
      return
    }
    if (printJobKey.isNotEmpty() && completedPrintKeys.containsKey(printJobKey)) {
      promise.resolve(buildPrintResult(true, printJobKey, "ONLINE", null, null, 0))
      return
    }

    ioExecutor.execute {
      val started = System.currentTimeMillis()
      val lock = printerLocks.computeIfAbsent("bt:$mac") { Any() }
      synchronized(lock) {
        try {
          val btManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
          val adapter = btManager?.adapter
            ?: throw IllegalStateException("Bluetooth adapter unavailable on device")
          val bonded = adapter.bondedDevices?.firstOrNull { it.address.equals(mac, ignoreCase = true) }
            ?: throw IllegalArgumentException("Bluetooth MAC $mac is not paired in system bondedDevices")
          val rawBytes = Base64.decode(payloadB64, Base64.DEFAULT)
          if (rawBytes.size > MAX_PRINT_PAYLOAD_BYTES) {
            throw IllegalArgumentException("Print payload exceeds 1 MiB limit")
          }

          if (transport == "BT_BLE") {
            writeBleChunked(bonded, rawBytes)
          } else {
            if (adapter.isDiscovering) {
              adapter.cancelDiscovery()
            }
            val rfcomm = bonded.createRfcommSocketToServiceRecord(SPP_UUID)
            val watchdog = scheduler.schedule({
              try { rfcomm.close() } catch (_: Exception) {}
            }, 5, TimeUnit.SECONDS)
            try {
              rfcomm.connect()
              watchdog.cancel(false)
              val out = rfcomm.outputStream
              out.write(rawBytes)
              out.flush()
            } finally {
              watchdog.cancel(false)
              try { rfcomm.close() } catch (_: Exception) {}
            }
          }

          if (printJobKey.isNotEmpty()) {
            completedPrintKeys[printJobKey] = true
          }
          val dur = (System.currentTimeMillis() - started).toInt()
          promise.resolve(buildPrintResult(true, printJobKey, "ONLINE", null, null, dur))
        } catch (err: Exception) {
          val dur = (System.currentTimeMillis() - started).toInt()
          promise.resolve(
            buildPrintResult(false, printJobKey, "OFFLINE", "BT_PRINT_ERROR", err.message ?: "Bluetooth write failed", dur)
          )
        }
      }
    }
  }

  @SuppressLint("MissingPermission")
  override fun discoverPrinters(mode: String, promise: Promise) {
    ioExecutor.execute {
      val results = Arguments.createArray()
      try {
        if ((mode == "ALL" || mode == "BLUETOOTH") && hasBluetoothConnectPermission()) {
          val btManager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
          val bonded = btManager?.adapter?.bondedDevices ?: emptySet()
          for (dev in bonded) {
            results.pushMap(Arguments.createMap().apply {
              putString("id", "bt_${dev.address.replace(":", "")}")
              putString("name", dev.name ?: "Bluetooth Printer ${dev.address}")
              putString("transport", if (dev.type == BluetoothDevice.DEVICE_TYPE_LE) "BT_BLE" else "BT_SPP")
              putNull("ipAddress")
              putInt("port", 9100)
              putString("bluetoothMac", dev.address)
              putBoolean("isPaired", true)
            })
          }
        }

        if (mode == "ALL" || mode == "LAN") {
          val subnetPrefix = detectLocalIpv4SubnetPrefix()
          if (subnetPrefix != null) {
            val scanPool = Executors.newFixedThreadPool(24)
            try {
              val deadlineMs = System.currentTimeMillis() + 3_500L
              val futures = mutableListOf<Future<String?>>()
              for (host in 1..254) {
                val candidateIp = "$subnetPrefix.$host"
                futures.add(scanPool.submit<String?> {
                  Socket().use { s ->
                    try {
                      s.connect(InetSocketAddress(candidateIp, 9100), 220)
                      candidateIp
                    } catch (_: Exception) {
                      null
                    }
                  }
                })
              }
              for (f in futures) {
                val remaining = (deadlineMs - System.currentTimeMillis()).coerceAtLeast(15L)
                val liveIp = try { f.get(remaining, TimeUnit.MILLISECONDS) } catch (_: Exception) { null }
                if (liveIp != null) {
                  results.pushMap(Arguments.createMap().apply {
                    putString("id", "lan_${liveIp.replace(".", "_")}")
                    putString("name", "LAN ESC/POS ($liveIp:9100)")
                    putString("transport", "LAN_TCP_9100")
                    putString("ipAddress", liveIp)
                    putInt("port", 9100)
                    putNull("bluetoothMac")
                    putBoolean("isPaired", false)
                  })
                }
              }
            } finally {
              scanPool.shutdownNow()
            }
          }
        }
        promise.resolve(results)
      } catch (err: Exception) {
        promise.reject("DISCOVERY_ERROR", err.message, err)
      }
    }
  }

  override fun keepScreenOn(enabled: Boolean, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      if (activity == null) {
        promise.resolve(false)
        return@runOnUiThread
      }
      if (enabled) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      } else {
        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
      promise.resolve(enabled)
    }
  }

  override fun startAlertService(options: ReadableMap, promise: Promise) {
    try {
      val intent = Intent(reactContext, KitchenAlertService::class.java).apply {
        putExtra(KitchenAlertService.EXTRA_TITLE, options.getString("title") ?: "Critical KDS Alert")
        putExtra(KitchenAlertService.EXTRA_MESSAGE, options.getString("message") ?: "Order waiting")
        putExtra(KitchenAlertService.EXTRA_PLAY_CHIME, !options.hasKey("playChime") || options.getBoolean("playChime"))
        putExtra(KitchenAlertService.EXTRA_REPEAT_CHIME, options.hasKey("repeatChime") && options.getBoolean("repeatChime"))
      }
      try {
        ContextCompat.startForegroundService(reactContext, intent)
        promise.resolve(true)
      } catch (_: Exception) {
        // Android 12+ background FGS restrictions fall back safely without crashing UI
        promise.resolve(false)
      }
    } catch (err: Exception) {
      promise.reject("ALERT_SERVICE_ERROR", err.message, err)
    }
  }

  override fun stopAlertService(promise: Promise) {
    try {
      reactContext.stopService(Intent(reactContext, KitchenAlertService::class.java))
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("ALERT_SERVICE_STOP_ERROR", err.message, err)
    }
  }

  override fun setLockTaskMode(enabled: Boolean, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      val dpm = reactContext.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
      val am = reactContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      val isDeviceOwner = dpm?.isDeviceOwnerApp(reactContext.packageName) == true
      val isPermitted = dpm?.isLockTaskPermitted(reactContext.packageName) == true
      if (activity == null) {
        promise.resolve(Arguments.createMap().apply {
          putBoolean("supported", isPermitted || isDeviceOwner)
          putBoolean("active", false)
          putBoolean("isDeviceOwner", isDeviceOwner)
        })
        return@runOnUiThread
      }
      try {
        if (enabled) {
          activity.startLockTask()
        } else {
          activity.stopLockTask()
        }
        val activeState = (am?.lockTaskModeState ?: ActivityManager.LOCK_TASK_MODE_NONE) !=
          ActivityManager.LOCK_TASK_MODE_NONE
        promise.resolve(Arguments.createMap().apply {
          putBoolean("supported", isPermitted || isDeviceOwner || activeState)
          putBoolean("active", activeState)
          putBoolean("isDeviceOwner", isDeviceOwner)
        })
      } catch (_: Exception) {
        val activeState = (am?.lockTaskModeState ?: ActivityManager.LOCK_TASK_MODE_NONE) !=
          ActivityManager.LOCK_TASK_MODE_NONE
        promise.resolve(Arguments.createMap().apply {
          putBoolean("supported", isPermitted || isDeviceOwner)
          putBoolean("active", activeState)
          putBoolean("isDeviceOwner", isDeviceOwner)
        })
      }
    }
  }

  override fun startVoiceListening(options: ReadableMap, promise: Promise) {
    val hasMic = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.RECORD_AUDIO) ==
      PackageManager.PERMISSION_GRANTED
    if (!hasMic) {
      promise.reject("RECORD_AUDIO_DENIED", "Microphone permission is required for hands-free KDS voice.")
      return
    }
    voiceLocale = options.getString("locale") ?: "en-IN"
    continuousVoice = options.hasKey("continuous") && options.getBoolean("continuous")
    val partial = !options.hasKey("partialResults") || options.getBoolean("partialResults")

    UiThreadUtil.runOnUiThread {
      if (!SpeechRecognizer.isRecognitionAvailable(reactContext)) {
        promise.resolve(false)
        return@runOnUiThread
      }
      speechRecognizer?.destroy()
      speechRecognizer = SpeechRecognizer.createSpeechRecognizer(reactContext).apply {
        setRecognitionListener(object : RecognitionListener {
          override fun onReadyForSpeech(params: Bundle?) {
            emitEvent("onVoiceStateChanged", Arguments.createMap().apply { putString("state", "LISTENING") })
          }
          override fun onBeginningOfSpeech() {}
          override fun onRmsChanged(rmsdB: Float) {}
          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}
          override fun onError(error: Int) {
            emitEvent("onVoiceError", Arguments.createMap().apply { putInt("code", error) })
            if (continuousVoice) restartSpeechIntent(partial)
          }
          override fun onResults(results: Bundle?) {
            val top = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
            emitEvent("onVoiceFinalResult", Arguments.createMap().apply { putString("transcript", top) })
            if (continuousVoice) restartSpeechIntent(partial)
          }
          override fun onPartialResults(partialResults: Bundle?) {
            val top = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
            if (top.isNotEmpty()) {
              emitEvent("onVoicePartialResult", Arguments.createMap().apply { putString("transcript", top) })
            }
          }
          override fun onEvent(eventType: Int, params: Bundle?) {}
        })
      }
      restartSpeechIntent(partial)
      promise.resolve(true)
    }
  }

  override fun stopVoiceListening(promise: Promise) {
    continuousVoice = false
    UiThreadUtil.runOnUiThread {
      speechRecognizer?.stopListening()
      speechRecognizer?.destroy()
      speechRecognizer = null
      emitEvent("onVoiceStateChanged", Arguments.createMap().apply { putString("state", "IDLE") })
      promise.resolve(true)
    }
  }

  override fun scanBarcodeOrCapturePhoto(options: ReadableMap, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Cannot launch camera without an active foreground Activity.")
      return
    }
    if (pendingCapturePromise != null) {
      promise.reject("CAPTURE_BUSY", "Another camera capture operation is currently open.")
      return
    }
    try {
      val imageFile = File(reactContext.cacheDir, "raw_capture_${System.currentTimeMillis()}.jpg")
      val uri = FileProvider.getUriForFile(reactContext, "${reactContext.packageName}.fileprovider", imageFile)
      val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
        putExtra(MediaStore.EXTRA_OUTPUT, uri)
        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
      }
      pendingCapturePromise = promise
      pendingCaptureFile = imageFile
      pendingCaptureOptions = options
      activity.startActivityForResult(intent, REQUEST_CODE_CAPTURE)
    } catch (err: Exception) {
      pendingCapturePromise = null
      pendingCaptureFile = null
      pendingCaptureOptions = null
      promise.reject("CAMERA_LAUNCH_FAILED", err.message, err)
    }
  }

  private fun restartSpeechIntent(partial: Boolean) {
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, voiceLocale)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, partial)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
    }
    speechRecognizer?.startListening(intent)
  }

  private fun emitEvent(eventName: String, payload: ReadableMap) {
    if (reactContext.hasActiveReactInstance()) {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(eventName, payload)
    }
  }

  private fun hasBluetoothConnectPermission(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      ContextCompat.checkSelfPermission(reactContext, Manifest.permission.BLUETOOTH_CONNECT) ==
        PackageManager.PERMISSION_GRANTED
    } else {
      true
    }
  }

  override fun getOrCreateMasterKey(promise: Promise) {
    ioExecutor.execute {
      try {
        val existing = readEncryptedPref(MASTER_SECRET_PREF_KEY)
        if (existing != null) {
          promise.resolve(existing)
          return@execute
        }
        val randomBytes = ByteArray(16)
        SecureRandom().nextBytes(randomBytes)
        val hexKey = randomBytes.joinToString("") { "%02x".format(it) }
        writeEncryptedPref(MASTER_SECRET_PREF_KEY, hexKey)
        promise.resolve(hexKey)
      } catch (err: Exception) {
        promise.reject("KEYSTORE_ERROR", err.message, err)
      }
    }
  }

  override fun saveSecureItem(key: String, value: String, promise: Promise) {
    ioExecutor.execute {
      try {
        writeEncryptedPref("sec_$key", value)
        promise.resolve(true)
      } catch (err: Exception) {
        promise.reject("SECURE_SAVE_FAILED", err.message, err)
      }
    }
  }

  override fun getSecureItem(key: String, promise: Promise) {
    ioExecutor.execute {
      try {
        promise.resolve(readEncryptedPref("sec_$key"))
      } catch (err: Exception) {
        promise.reject("SECURE_READ_FAILED", err.message, err)
      }
    }
  }

  override fun deleteSecureItem(key: String, promise: Promise) {
    ioExecutor.execute {
      try {
        reactContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .remove("sec_$key")
          .apply()
        promise.resolve(true)
      } catch (err: Exception) {
        promise.reject("SECURE_DELETE_FAILED", err.message, err)
      }
    }
  }

  private fun getOrCreateKeyStoreKey(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = ks.getKey(KEYSTORE_ALIAS, null) as? SecretKey
    if (existing != null) return existing
    val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(
      KEYSTORE_ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    keyGen.init(spec)
    return keyGen.generateKey()
  }

  private fun writeEncryptedPref(prefKey: String, plaintext: String) {
    val key = getOrCreateKeyStoreKey()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key)
    val iv = cipher.iv
    val sealed = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
    val payload = Base64.encodeToString(iv, Base64.NO_WRAP) + ":" +
      Base64.encodeToString(sealed, Base64.NO_WRAP)
    reactContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(prefKey, payload)
      .apply()
  }

  private fun readEncryptedPref(prefKey: String): String? {
    val raw = reactContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
      .getString(prefKey, null) ?: return null
    val parts = raw.split(':')
    if (parts.size != 2) return null
    val iv = Base64.decode(parts[0], Base64.NO_WRAP)
    val sealed = Base64.decode(parts[1], Base64.NO_WRAP)
    val key = getOrCreateKeyStoreKey()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
    return String(cipher.doFinal(sealed), StandardCharsets.UTF_8)
  }

  @SuppressLint("MissingPermission")
  private fun writeBleChunked(device: BluetoothDevice, payload: ByteArray) {
    val completeLatch = CountDownLatch(1)
    val writeAckLatch = AtomicReference<CountDownLatch?>(null)
    val writeAckStatus = AtomicInteger(BluetoothGatt.GATT_FAILURE)
    val failure = AtomicReference<Exception?>(null)
    val mtuChunkSize = AtomicInteger(20)

    val gatt = device.connectGatt(reactContext, false, object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (status != BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_DISCONNECTED) {
          failure.compareAndSet(null, IllegalStateException("BLE GATT connection failed (status=$status)"))
          completeLatch.countDown()
          return
        }
        if (newState == BluetoothProfile.STATE_CONNECTED) {
          if (!gatt.requestMtu(247)) {
            gatt.discoverServices()
          }
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
          completeLatch.countDown()
        }
      }

      override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS && mtu > 23) {
          mtuChunkSize.set((mtu - 3).coerceIn(20, 244))
        }
        gatt.discoverServices()
      }

      override fun onCharacteristicWrite(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        status: Int
      ) {
        writeAckStatus.set(status)
        writeAckLatch.get()?.countDown()
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        if (status != BluetoothGatt.GATT_SUCCESS) {
          failure.compareAndSet(null, IllegalStateException("BLE service discovery failed (status=$status)"))
          completeLatch.countDown()
          gatt.disconnect()
          return
        }
        val writable = gatt.services.flatMap { it.characteristics }.firstOrNull { char ->
          (char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE) != 0 ||
            (char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0
        }
        if (writable == null) {
          failure.compareAndSet(null, IllegalStateException("No writable GATT characteristic found for BLE printer"))
          completeLatch.countDown()
          gatt.disconnect()
          return
        }
        val useReliableWrite = (writable.properties and BluetoothGattCharacteristic.PROPERTY_WRITE) != 0
        ioExecutor.execute {
          try {
            var offset = 0
            val chunkLen = mtuChunkSize.get()
            while (offset < payload.size) {
              val end = (offset + chunkLen).coerceAtMost(payload.size)
              val slice = payload.copyOfRange(offset, end)
              val latch = CountDownLatch(1)
              writeAckLatch.set(latch)
              writeAckStatus.set(BluetoothGatt.GATT_FAILURE)

              val writeType = if (useReliableWrite) {
                BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
              } else {
                BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
              }
              val queued = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                gatt.writeCharacteristic(writable, slice, writeType) == android.bluetooth.BluetoothStatusCodes.SUCCESS
              } else {
                @Suppress("DEPRECATION")
                writable.writeType = writeType
                @Suppress("DEPRECATION")
                writable.value = slice
                @Suppress("DEPRECATION")
                gatt.writeCharacteristic(writable)
              }
              if (!queued) {
                throw IllegalStateException("BLE writeCharacteristic rejected at offset $offset")
              }
              if (!latch.await(2, TimeUnit.SECONDS)) {
                throw SocketTimeoutException("Timed out waiting for BLE GATT write acknowledgement")
              }
              val ackStatus = writeAckStatus.get()
              if (ackStatus != BluetoothGatt.GATT_SUCCESS) {
                throw IllegalStateException("BLE GATT write status $ackStatus at offset $offset")
              }
              offset = end
            }
          } catch (ex: Exception) {
            failure.compareAndSet(null, ex)
          } finally {
            completeLatch.countDown()
            gatt.disconnect()
          }
        }
      }
    })

    val finished = completeLatch.await(15, TimeUnit.SECONDS)
    try { gatt?.close() } catch (_: Exception) {}
    if (!finished) {
      throw SocketTimeoutException("Timed out waiting for BLE print completion")
    }
    failure.get()?.let { throw it }
  }

  private fun parsePrivateLanIpv4(ip: String): InetAddress? {
    val parts = ip.split('.')
    if (parts.size != 4) return null
    val nums = parts.map { p ->
      if (p.isEmpty() || p.any { !it.isDigit() }) return null
      val v = p.toIntOrNull() ?: return null
      if (v !in 0..255) return null
      v
    }
    val b0 = nums[0]
    val b1 = nums[1]
    val isPrivate = (b0 == 10) ||
      (b0 == 172 && b1 in 16..31) ||
      (b0 == 192 && b1 == 168)
    if (!isPrivate) return null
    return InetAddress.getByAddress(byteArrayOf(nums[0].toByte(), nums[1].toByte(), nums[2].toByte(), nums[3].toByte()))
  }

  private fun detectLocalIpv4SubnetPrefix(): String? {
    val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
    for (intf in interfaces) {
      if (!intf.isUp || intf.isLoopback || intf.isVirtual) continue
      for (addr in intf.inetAddresses) {
        if (addr is Inet4Address && !addr.isLoopbackAddress) {
          val host = addr.hostAddress ?: continue
          if (parsePrivateLanIpv4(host) != null) {
            val parts = host.split('.')
            if (parts.size == 4) return "${parts[0]}.${parts[1]}.${parts[2]}"
          }
        }
      }
    }
    return null
  }

  private fun scaleBitmapIfNeeded(bmp: Bitmap, maxDim: Int): Bitmap {
    val maxSide = maxOf(bmp.width, bmp.height)
    if (maxSide <= maxDim) return bmp
    val scale = maxDim.toFloat() / maxSide.toFloat()
    val w = (bmp.width * scale).toInt().coerceAtLeast(1)
    val h = (bmp.height * scale).toInt().coerceAtLeast(1)
    return Bitmap.createScaledBitmap(bmp, w, h, true)
  }

  private fun compressWithinBudget(bmp: Bitmap, maxBytes: Int): ByteArray {
    for (quality in intArrayOf(85, 70, 55, 42)) {
      val out = ByteArrayOutputStream()
      bmp.compress(Bitmap.CompressFormat.JPEG, quality, out)
      val bytes = out.toByteArray()
      if (bytes.size <= maxBytes || quality == 42) return bytes
    }
    return ByteArray(0)
  }

  private fun buildPrintResult(
    success: Boolean,
    printJobKey: String,
    probeStatus: String,
    errorCode: String?,
    errorMessage: String?,
    durationMs: Int
  ) = Arguments.createMap().apply {
    putBoolean("success", success)
    putString("printJobKey", printJobKey)
    putString("probeStatus", probeStatus)
    if (errorCode != null) putString("errorCode", errorCode) else putNull("errorCode")
    if (errorMessage != null) putString("errorMessage", errorMessage) else putNull("errorMessage")
    putInt("durationMs", durationMs)
  }
}
