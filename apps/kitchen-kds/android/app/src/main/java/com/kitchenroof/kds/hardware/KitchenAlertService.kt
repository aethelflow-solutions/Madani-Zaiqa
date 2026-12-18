package com.kitchenroof.kds.hardware

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat

/**
 * Sticky Foreground Service delivering loud persistent kitchen chimes & vibration alerts
 * even when the kitchen tablet screen is dimmed or backgrounded during rush hour.
 */
class KitchenAlertService : Service() {

  private var mediaPlayer: MediaPlayer? = null
  private var wakeLock: PowerManager.WakeLock? = null

  companion object {
    const val CHANNEL_ID = "kds_critical_alerts"
    const val NOTIFICATION_ID = 4109
    const val EXTRA_TITLE = "title"
    const val EXTRA_MESSAGE = "message"
    const val EXTRA_PLAY_CHIME = "playChime"
    const val EXTRA_REPEAT_CHIME = "repeatChime"
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "KitchenRoof Critical KDS Alert"
    val message = intent?.getStringExtra(EXTRA_MESSAGE) ?: "New rush ticket awaiting station prep."
    val playChime = intent?.getBooleanExtra(EXTRA_PLAY_CHIME, true) ?: true
    val repeatChime = intent?.getBooleanExtra(EXTRA_REPEAT_CHIME, false) ?: false

    val notification = buildNotification(title, message)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Exception) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.notify(NOTIFICATION_ID, notification)
    }

    acquireBriefWakeLock()
    triggerVibrationBurst()
    if (playChime) {
      playAlarmChime(repeatChime)
    }
    return START_STICKY
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Critical Kitchen Orders & SLA Alerts",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Persistent audible chime for incoming KDS orders and SLA breaches"
        enableVibration(true)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      manager.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(title: String, message: String): Notification {
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(message)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setOngoing(true)
      .setColor(0xFFEA580C.toInt())
      .build()
  }

  private fun acquireBriefWakeLock() {
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    if (wakeLock?.isHeld == true) {
      return
    }
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KitchenRoof::KdsAlertLock").apply {
      setReferenceCounted(false)
      acquire(60_000L) // Capped at 60s per alert burst for battery/thermal safety
    }
  }

  private fun playAlarmChime(repeat: Boolean) {
    try {
      mediaPlayer?.release()
      val rawResId = resources.getIdentifier("kds_chime", "raw", packageName)
      val soundUri = if (rawResId != 0) {
        android.net.Uri.parse("android.resource://$packageName/$rawResId")
      } else {
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
          ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
      }
      mediaPlayer = MediaPlayer().apply {
        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        setDataSource(applicationContext, soundUri)
        isLooping = repeat
        prepare()
        start()
      }
    } catch (_: Exception) {
      // Safe fallback: vibration and notification remain active even without audio device
    }
  }

  @Suppress("DEPRECATION")
  private fun triggerVibrationBurst() {
    val pattern = longArrayOf(0, 220, 120, 220, 120, 350)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
      vm.defaultVibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
    } else {
      val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
      } else {
        vibrator.vibrate(pattern, -1)
      }
    }
  }

  override fun onDestroy() {
    mediaPlayer?.release()
    mediaPlayer = null
    if (wakeLock?.isHeld == true) {
      wakeLock?.release()
    }
    wakeLock = null
    super.onDestroy()
  }
}
