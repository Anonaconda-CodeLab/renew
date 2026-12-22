// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
package com.anonacondacodelab.renew;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Sets the daily check's alarm again after a restart, an update of the app, and a change of the time or time zone:
    Android forgets alarms then. Only these system broadcasts are acted on (only the system can send them), and all it
    does is set the alarm; the check itself runs at its time. */
public class RenewBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
            || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) {
            RenewReminders.schedule(context);
        }
    }
}
