package com.philosophylarp.japanesetutor;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONObject;
import java.util.Calendar;

/** Optional daily practice reminder. Times use the phone's local time. */
public final class StudyReminder extends BroadcastReceiver {
    private static final String PREFS = "study_reminder";
    private static final String CHANNEL = "daily_practice";
    private static final int ALARM = 7301;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
    static boolean allowed(Context c) {
        NotificationManager nm = (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        return (Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && (Build.VERSION.SDK_INT < 24 || nm.areNotificationsEnabled());
    }
    static String state(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        try {
            o.put("enabled", p.getBoolean("enabled", false) && allowed(c));
            o.put("hour", p.getInt("hour", 18));
            o.put("minute", p.getInt("minute", 0));
        } catch (Exception ignored) {}
        return o.toString();
    }
    private static PendingIntent alarmIntent(Context c) {
        return PendingIntent.getBroadcast(c, ALARM, new Intent(c, StudyReminder.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static void configure(Context c, boolean enabled, int hour, int minute) {
        SharedPreferences p = prefs(c);
        p.edit().putBoolean("enabled", enabled && allowed(c))
            .putInt("hour", Math.max(0, Math.min(23, hour)))
            .putInt("minute", Math.max(0, Math.min(59, minute))).apply();
        schedule(c);
    }
    static void schedule(Context c) {
        AlarmManager alarms = (AlarmManager)c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = alarmIntent(c);
        alarms.cancel(pi);
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("enabled", false) || !allowed(c)) return;
        Calendar next = Calendar.getInstance();
        next.set(Calendar.HOUR_OF_DAY, p.getInt("hour", 18));
        next.set(Calendar.MINUTE, p.getInt("minute", 0));
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        if (next.getTimeInMillis() <= System.currentTimeMillis()) next.add(Calendar.DAY_OF_YEAR, 1);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), pi);
    }
    @Override public void onReceive(Context c, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)) {
            schedule(c);
            return;
        }
        if (!prefs(c).getBoolean("enabled", false) || !allowed(c)) return;
        NotificationManager nm = (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Daily Japanese practice", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(c, MainActivity.class).putExtra("daily", true)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, ALARM, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Japanese practice")
            .setContentText("Your daily listening, speaking and word practice is ready.")
            .setContentIntent(tap).setAutoCancel(true);
        nm.notify(ALARM, b.build());
        schedule(c);
    }
}
