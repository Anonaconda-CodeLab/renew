// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
package com.anonacondacodelab.renew;

// Adapted from Flatbed's MainActivity.java (1.0.4, commit 1920e0e).

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private View cover;   // a plain screen laid over Renew while it isn't the app in use

    /* FLAG_SECURE blanks the pictures Android keeps (screenshots, the recent-apps snapshot), but some launchers show the
       app's live window in recent apps when you go there straight from the app (seen on Evolution X, 14 Dec 2026). So
       when Renew loses focus it covers itself with a plain screen, and the cover lifts when it has focus again. Side
       effect: pulling down the notification shade or a system dialog over Renew also shows the cover. */
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        ViewGroup root = (ViewGroup) getWindow().getDecorView();
        if (!hasFocus) {
            if (cover == null) {
                cover = new View(this);
                cover.setBackgroundColor(Color.parseColor("#5B3F99"));
                cover.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            }
            if (cover.getParent() == null) root.addView(cover, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        } else if (cover != null && cover.getParent() != null) {
            root.removeView(cover);
        }
    }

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
