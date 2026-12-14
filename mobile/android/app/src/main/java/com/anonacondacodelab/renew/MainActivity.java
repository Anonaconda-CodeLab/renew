// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
package com.anonacondacodelab.renew;

// Adapted from Flatbed's MainActivity.java (1.0.4, commit 1920e0e).

import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RenewPlugin.class);
        super.onCreate(savedInstanceState);
        // Renew holds photos of passports and IDs: its screen is marked secure, so screenshots and screen recordings
        // come out black, the recent-apps preview is blank, and casting shows nothing (owner's decision, 14 Dec 2026;
        // in the official app and "Renew (test)" alike; website screenshots are taken from the web version)
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        // Back goes back inside the app (a card, About, the manual); on the home screen the app moves to the
        // background, so a card being edited is not lost by an accidental Back.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null || bridge.getWebView() == null) { moveTaskToBack(true); return; }
                bridge.getWebView().evaluateJavascript("(window.renewBack && window.renewBack()) ? 1 : 0", r -> {
                    if (!"1".equals(r)) moveTaskToBack(true);
                });
            }
        });
    }
}
