// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
package com.anonacondacodelab.renew;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The daily check's alarm (RenewReminders): not exported, so only Renew's own alarm reaches it. Checks, then sets the
    next alarm. */
public class RenewCheckReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !RenewReminders.ACTION_CHECK.equals(intent.getAction())) return;
        RenewReminders.check(context);
        RenewReminders.schedule(context);
    }
}
