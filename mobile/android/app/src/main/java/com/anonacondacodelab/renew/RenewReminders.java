// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
package com.anonacondacodelab.renew;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Renew's own small reminder scheduler (owner's decision, 14 Dec 2026): one daily check, inexact, at the time chosen in
    Settings (9:00 by default). The page sends the schedule whenever a card changes (RenewCards.schedule: the days on
    which reminders fall, each with card numbers only, no names). The check counts the cards with a reminder after the
    day it last ran and up to today, so a check missed while the phone was off is made up the next time (one notice a
    card), and posts one notification: "Renew: 2 reminders", with no names, on the lock screen too.
    Inexact on purpose: no exact-alarm permission is needed, and a reminder days or months ahead doesn't need the
    minute. The alarm is set again after each check, after a restart, an update, and a change of time or time zone
    (RenewBootReceiver). Nothing here uses the network. */
final class RenewReminders {
    private RenewReminders() {}

    static final String PREFS = "renew.reminders";
    static final String CHANNEL = "reminders";
    static final String ACTION_CHECK = "com.anonacondacodelab.renew.CHECK";
    private static final int NOTE_ID = 1;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static String today() { return iso(Calendar.getInstance()); }
    static String yesterday() { Calendar k = Calendar.getInstance(); k.add(Calendar.DAY_OF_MONTH, -1); return iso(k); }
    static String iso(Calendar k) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(k.getTimeZone());
        return f.format(k.getTime());
    }

    /** The schedule from the page; minutes: the time of day for the check. A first schedule counts from yesterday, so
        today's reminders come at today's check but reminders that fell before the app was set up don't all arrive at
        once. (0.2.0 counted from today, so a reminder on the day Renew was set up never came: the owner's test,
        22 Dec 2026.) */
    static void store(Context c, String days, int minutes) {
        SharedPreferences.Editor e = prefs(c).edit().putString("days", days).putInt("time", minutes);
        if (!prefs(c).contains("last")) e.putString("last", yesterday());
        e.apply();
        schedule(c);
    }

    /** The next check: today at the chosen time if that's still ahead, else tomorrow; but soon, if today's check was
        missed (the phone was off at that time). */
    static void schedule(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.contains("days")) return;
        int minutes = p.getInt("time", 9 * 60);
        Calendar now = Calendar.getInstance(), at = (Calendar) now.clone();
        at.set(Calendar.HOUR_OF_DAY, minutes / 60);
        at.set(Calendar.MINUTE, minutes % 60);
        at.set(Calendar.SECOND, 0);
        at.set(Calendar.MILLISECOND, 0);
        long when;
        if (at.after(now)) when = at.getTimeInMillis();
        else if (today().compareTo(p.getString("last", "")) > 0) when = now.getTimeInMillis() + 60_000L;
        else { at.add(Calendar.DAY_OF_MONTH, 1); when = at.getTimeInMillis(); }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = checkIntent(c);
        am.cancel(pi);
        if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
        else am.set(AlarmManager.RTC_WAKEUP, when, pi);
    }

    private static PendingIntent checkIntent(Context c) {
        Intent i = new Intent(c, RenewCheckReceiver.class).setAction(ACTION_CHECK);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The daily check. Returns how many cards it told about. */
    static int check(Context c) {
        SharedPreferences p = prefs(c);
        String today = today(), last = p.getString("last", today);
        Set<Integer> due = new HashSet<>();
        try {
            JSONArray days = new JSONArray(p.getString("days", "[]"));
            for (int i = 0; i < days.length(); i++) {
                JSONObject o = days.getJSONObject(i);
                String d = o.optString("d", "");
                if (d.compareTo(last) <= 0 || d.compareTo(today) > 0) continue;
                JSONArray cards = o.optJSONArray("c");
                if (cards != null) for (int k = 0; k < cards.length(); k++) due.add(cards.optInt(k));
            }
        } catch (Exception e) {
            return 0;   // a schedule that can't be read is ignored; the page sends a new one when it next opens
        }
        // (0.4.3, CodeRabbit R2) a day counts as done only if its notification could be shown: with notifications
        // blocked, what was due stays due and comes once they are allowed again
        if (!due.isEmpty() && !notify(c, due.size())) return 0;
        p.edit().putString("last", today).apply();
        return due.size();
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled())) return false;
        // (0.4.3, CodeRabbit R3) the "Reminders" channel switched off on its own counts as not allowed (a channel that
        // doesn't exist yet is made when the first reminder is shown)
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
            if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return true;
    }

    /** "Renew: 1 reminder", "Open Renew to see what's due." No names anywhere, so the same on the lock screen. */
    static boolean notify(Context c, int n) {
        if (!allowed(c)) return false;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.reminders_channel), NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription(c.getString(R.string.reminders_channel_about));
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_renew)
            .setContentTitle(c.getString(R.string.app_name) + ": " + n + (n == 1 ? " reminder" : " reminders"))
            .setContentText("Open Renew to see what's due.")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_REMINDER);
        nm.notify(NOTE_ID, b.build());
        return true;
    }
}
