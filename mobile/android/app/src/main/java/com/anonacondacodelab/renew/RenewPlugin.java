// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from Flatbed's FlatbedPlugin.java (1.0.4, commit 1920e0e); the reminder, copy and unlock methods at the end are Renew's own.
package com.anonacondacodelab.renew;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import javax.crypto.Cipher;

/** Native stand-ins for what Android's WebView lacks: taking a photo with the phone's own camera app, picking photos
    (and, later, a backup file), saving files, sharing them, and receiving photos shared to the app. Nothing here uses
    the network (the app has no internet permission). File data crosses the bridge as base64 in pieces, because
    Android limits the size of a single call. */
@CapacitorPlugin(name = "Renew", permissions = {
    @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
})
public class RenewPlugin extends Plugin {

    // ---------- photos shared to Renew ("Share -> Renew") ----------
    private final List<Uri> shared = new ArrayList<>();
    private InputStream reading;
    private int readingId = -1;
    private long readingPos = 0;

    @Override
    public void load() {
        // nothing lingers in the private cache from last time: the last shared files, and photos the camera app took
        // (which can carry the place they were taken). Android would clear these only when it runs short of space.
        deleteTree(shareDir());
        tidyCameraDir();
        RenewReminders.schedule(getContext());   // the daily check's alarm, in case Android dropped it
        if (getActivity() != null) takeIntent(getActivity().getIntent());
    }

    /* Only files offered by other apps are taken: content:// addresses that aren't Renew's own files. A file://
       address, or one of Renew's own files (cache/share, cache/camera), could otherwise be "shared" back in by
       another app. Photos from the camera app reach the page by another route (takePhotoResult). */
    private boolean acceptable(Uri u) {
        return u != null && ContentResolver.SCHEME_CONTENT.equals(u.getScheme())
            && !(getContext().getPackageName() + ".fileprovider").equals(u.getAuthority());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (takeIntent(intent)) notifyListeners("shared", new JSObject(), true);
    }

    @SuppressWarnings("deprecation")
    private boolean takeIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return false;
        List<Uri> got = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND.equals(action)) {
                Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (acceptable(u)) got.add(u);
            } else {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) for (Uri u : list) if (acceptable(u)) got.add(u);
            }
        } catch (Exception ignored) { }
        ClipData clip = intent.getClipData();
        if (got.isEmpty() && clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) { Uri u = clip.getItemAt(i).getUri(); if (acceptable(u)) got.add(u); }
        }
        intent.setAction(Intent.ACTION_MAIN);   // handled: don't take the same files again if the screen is rebuilt
        synchronized (shared) { shared.addAll(got); }
        return !got.isEmpty();
    }

    @PluginMethod
    public void getShared(PluginCall call) {
        JSArray files = new JSArray();
        synchronized (shared) { for (int i = 0; i < shared.size(); i++) files.put(describe(i, shared.get(i))); }
        JSObject r = new JSObject();
        r.put("files", files);
        call.resolve(r);
    }

    private JSObject describe(int i, Uri u) {
        ContentResolver cr = getContext().getContentResolver();
        JSObject f = new JSObject();
        f.put("id", i);
        String name = null; long size = -1;
        try (Cursor c = cr.query(u, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME), s = c.getColumnIndex(OpenableColumns.SIZE);
                if (n >= 0) name = c.getString(n);
                if (s >= 0 && !c.isNull(s)) size = c.getLong(s);
            }
        } catch (Exception ignored) { }
        if (name == null) name = u.getLastPathSegment();
        f.put("name", name != null ? name : "shared-file");
        f.put("size", size);
        String mime = null;
        try { mime = cr.getType(u); } catch (Exception ignored) { }
        f.put("mime", mime != null ? mime : "");
        f.put("uri", u.toString());   // where it came from: lets the save screen open in the same folder
        return f;
    }

    /* Android's own file picker. Unlike the WebView's upload box it reports where each file is. It grants read access
       to the chosen files only, for as long as the app is open; no storage permission is needed. "kind": "photos"
       (the default; several at once) or "any" (one file of any type, such as a backup). */
    @PluginMethod
    public void pickFiles(PluginCall call) {
        boolean any = "any".equals(call.getString("kind", "photos"));
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(any ? "*/*" : "image/*");
        if (!any) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*" });
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, !any);
        startActivityForResult(call, i, "pickFilesResult");
    }

    @ActivityCallback
    private void pickFilesResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSArray files = new JSArray();
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            List<Uri> got = new ArrayList<>();
            ClipData clip = data.getClipData();
            if (clip != null) { for (int k = 0; k < clip.getItemCount(); k++) { Uri u = clip.getItemAt(k).getUri(); if (u != null) got.add(u); } }
            else if (data.getData() != null) got.add(data.getData());
            synchronized (shared) {
                for (Uri u : got) { shared.add(u); files.put(describe(shared.size() - 1, u)); }
            }
        }
        JSObject r = new JSObject();
        r.put("files", files);
        call.resolve(r);
    }

    @PluginMethod
    public void readShared(PluginCall call) {
        int id = call.getInt("id", -1);
        long offset = call.getData().optLong("offset", 0L);   // getLong() ignores values that arrive as Integer
        int length = Math.max(1, Math.min(call.getInt("length", 393216), 4 * 1024 * 1024));
        Uri u;
        synchronized (shared) { u = id >= 0 && id < shared.size() ? shared.get(id) : null; }
        if (u == null) { call.reject("no such file"); return; }
        try {
            if (reading == null || readingId != id || readingPos != offset) {
                closeReading();
                reading = getContext().getContentResolver().openInputStream(u);
                if (reading == null) throw new Exception("could not open the file");
                readingId = id; readingPos = 0;
                while (readingPos < offset) { long k = reading.skip(offset - readingPos); if (k <= 0) break; readingPos += k; }
            }
            byte[] buf = new byte[length];
            int n = 0;
            while (n < length) { int k = reading.read(buf, n, length - n); if (k < 0) break; n += k; }
            readingPos += n;
            boolean eof = n < length;
            if (eof) closeReading();
            JSObject r = new JSObject();
            r.put("data", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP));
            r.put("eof", eof);
            call.resolve(r);
        } catch (Exception e) {
            closeReading();
            call.reject(e.getMessage() != null ? e.getMessage() : "read failed");
        }
    }

    @PluginMethod
    public void clearShared(PluginCall call) {
        closeReading();
        synchronized (shared) { shared.clear(); }
        deleteTree(cameraDir());   // a photo taken for a card is not kept here once the page has it
        call.resolve();
    }

    // ---------- taking a photo: the phone's own camera app ----------
    /* Renew has no camera permission. It asks the phone's camera app for one photo, written into Renew's private
       cache folder through a temporary grant, and deletes it once the page has read it. */
    private File cameraDir() { return new File(getContext().getCacheDir(), "camera"); }

    /* At start: empty the camera folder. The one exception is a photo the camera app is handing back right now: if
       Android closed Renew while the camera app was open, Renew starts again and then receives the result, so the
       pending photo is kept (for up to an hour, in case that result never comes). */
    private void tidyCameraDir() {
        String path = prefs().getString("pendingPhoto", null);
        File keep = path != null ? new File(path) : null;
        if (keep != null && keep.exists() && System.currentTimeMillis() - keep.lastModified() > 3600_000L) keep = null;
        if (keep == null) {
            prefs().edit().remove("pendingPhoto").apply();
            deleteTree(cameraDir());
            return;
        }
        File[] kids = cameraDir().listFiles();
        if (kids != null) for (File k : kids) if (!k.getAbsolutePath().equals(keep.getAbsolutePath())) deleteTree(k);
    }

    @PluginMethod
    public void takePhoto(PluginCall call) {
        try {
            File d = cameraDir();
            deleteTree(d);
            //noinspection ResultOfMethodCallIgnored
            d.mkdirs();
            File f = new File(d, "photo-" + System.currentTimeMillis() + ".jpg");
            Uri out = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, out);
            i.setClipData(ClipData.newRawUri("", out));
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            prefs().edit().putString("pendingPhoto", f.getAbsolutePath()).apply();
            startActivityForResult(call, i, "takePhotoResult");
        } catch (android.content.ActivityNotFoundException e) {
            call.reject("No camera app was found on this phone. Use Import photos instead.");
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "could not open the camera");
        }
    }

    @ActivityCallback
    private void takePhotoResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSArray files = new JSArray();
        String path = prefs().getString("pendingPhoto", null);
        prefs().edit().remove("pendingPhoto").apply();
        File f = path != null ? new File(path) : null;
        if (result.getResultCode() == Activity.RESULT_OK && f != null && f.length() > 0) {
            Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            synchronized (shared) {
                shared.add(u);
                JSObject o = describe(shared.size() - 1, u);
                o.put("name", "photo.jpg");
                o.put("mime", "image/jpeg");
                files.put(o);
            }
        } else if (f != null) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
        JSObject r = new JSObject();
        r.put("files", files);
        call.resolve(r);
    }

    private void closeReading() {
        if (reading != null) { try { reading.close(); } catch (Exception ignored) { } }
        reading = null; readingId = -1; readingPos = 0;
    }

    // ---------- saving: Android's "save as" screen, then the data in pieces ----------
    /* pickSaveLocation passes only the file name: Capacitor keeps the pending call in the app's saved state while the
       screen is open, and Android limits that state to about 1 MB. */
    @PluginMethod
    public void pickSaveLocation(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "application/octet-stream"));
        i.putExtra(Intent.EXTRA_TITLE, call.getString("name", "renew-file"));
        // open in the original file's folder, else the folder used last time (Android 8+; only a hint: the screen falls
        // back to its own default if the place is gone or can't be shown)
        Uri start = documentUri(call.getString("startIn", ""));
        if (start == null) { String last = prefs().getString("lastSaveUri", null); if (last != null) start = Uri.parse(last); }
        if (start != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, start);
        startActivityForResult(call, i, "pickSaveLocationResult");
    }

    @ActivityCallback
    private void pickSaveLocationResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        Uri uri = result.getData() != null ? result.getData().getData() : null;
        boolean ok = result.getResultCode() == Activity.RESULT_OK && uri != null;
        if (ok) prefs().edit().putString("lastSaveUri", uri.toString()).apply();   // remembered on this phone only
        saveTarget = ok && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) ? uri : null;   // the only place writeChunk may write
        r.put("uri", ok ? uri.toString() : "");
        call.resolve(r);
    }

    /* The save screen understands document addresses. Files from the file picker already have one; photos shared from the
       gallery have a media address, which Android 10+ can translate. Anything else: no hint. */
    private Uri documentUri(String s) {
        if (s == null || s.isEmpty()) return null;
        try {
            Uri u = Uri.parse(s);
            if (DocumentsContract.isDocumentUri(getContext(), u)) return u;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && MediaStore.AUTHORITY.equals(u.getAuthority())) return MediaStore.getDocumentUri(getContext(), u);
        } catch (Exception ignored) { }
        return null;
    }

    private SharedPreferences prefs() { return getContext().getSharedPreferences("renew", Context.MODE_PRIVATE); }

    private OutputStream openFile;   // stays open from the first piece to the last, so every storage provider works
    /* The place the person just chose in the save screen. writeChunk writes there and nowhere else, once: even code
       injected into the page (no file content can become code, but just in case) couldn't write over other files. */
    private Uri saveTarget;

    @PluginMethod
    public void writeChunk(PluginCall call) {
        String u = call.getString("uri", "");
        boolean first = Boolean.TRUE.equals(call.getBoolean("first", false)), last = Boolean.TRUE.equals(call.getBoolean("last", false));
        try {
            if (first) {
                if (openFile != null) { try { openFile.close(); } catch (Exception ignored) { } openFile = null; }
                Uri target = saveTarget;
                saveTarget = null;   // one file per choice
                if (target == null || !target.toString().equals(u)) throw new Exception("not the place chosen in the save screen");
                openFile = getContext().getContentResolver().openOutputStream(target, "wt");
            }
            if (openFile == null) throw new Exception("could not open the file");
            openFile.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            if (last) { openFile.close(); openFile = null; }
            call.resolve();
        } catch (Exception e) {
            if (openFile != null) { try { openFile.close(); } catch (Exception ignored) { } openFile = null; }
            call.reject(e.getMessage() != null ? e.getMessage() : "write failed");
        }
    }

    // ---------- sharing: copy into the private share folder, then open the share sheet ----------
    private File shareDir() { return new File(getContext().getCacheDir(), "share"); }
    // (0.4.3, CodeRabbit S10) each share in its own randomly named folder, so an app given an earlier share can't read
    // a later one through the same address
    private String shareRun = "none";
    private File shareRunDir() { return new File(shareDir(), shareRun); }

    private static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static String safeName(String n) {
        String s = (n == null ? "" : n).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (s.isEmpty() || s.equals(".") || s.equals("..")) s = "file";
        return s.length() > 120 ? s.substring(s.length() - 120) : s;
    }

    @PluginMethod
    public void shareBegin(PluginCall call) {
        File d = shareDir();
        deleteTree(d);   // nothing from an earlier share is kept
        shareRun = java.util.UUID.randomUUID().toString();
        //noinspection ResultOfMethodCallIgnored
        shareRunDir().mkdirs();
        call.resolve();
    }

    @PluginMethod
    public void shareChunk(PluginCall call) {
        int index = call.getInt("index", 0);
        boolean first = Boolean.TRUE.equals(call.getBoolean("first", false));
        try {
            File dir = new File(shareRunDir(), String.valueOf(index));
            if (first) { deleteTree(dir); }
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            File f = new File(dir, safeName(call.getString("name", "file")));
            try (FileOutputStream out = new FileOutputStream(f, !first)) {
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "write failed");
        }
    }

    @PluginMethod
    public void shareSend(PluginCall call) {
        int count = call.getInt("count", 0);
        JSArray mimes = call.getArray("mimes", new JSArray());
        try {
            ArrayList<Uri> uris = new ArrayList<>();
            String type = null;
            for (int i = 0; i < count; i++) {
                File[] files = new File(shareRunDir(), String.valueOf(i)).listFiles();
                if (files == null || files.length == 0) continue;
                uris.add(FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", files[0]));
                String m = i < mimes.length() ? mimes.getString(i) : "application/octet-stream";
                type = type == null ? m : type.equals(m) ? type : (type.startsWith("image/") && m.startsWith("image/")) ? "image/*" : "*/*";
            }
            if (uris.isEmpty()) { call.reject("nothing to share"); return; }
            Intent send;
            if (uris.size() == 1) {
                send = new Intent(Intent.ACTION_SEND);
                send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            } else {
                send = new Intent(Intent.ACTION_SEND_MULTIPLE);
                send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            }
            send.setType(type != null ? type : "*/*");
            ClipData clip = ClipData.newRawUri("", uris.get(0));
            for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, null);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "share failed");
        }
    }

    /* Open a web or email link in the phone's browser or mail app. Only https: and mailto: links are accepted. */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String u = call.getString("url", "");
        if (!(u.startsWith("https://") || u.startsWith("mailto:"))) { call.reject("unsupported link"); return; }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "no app can open this link");
        }
    }

    // ---------- reminders (RenewReminders) ----------
    /** The schedule from the page (RenewCards.schedule, as JSON: days with card numbers, no names) and the check's
        time of day in minutes. */
    @PluginMethod
    public void setReminders(PluginCall call) {
        String days = call.getString("days", "[]");
        int minutes = call.getInt("time", 9 * 60);
        if (days.length() > 400_000 || minutes < 0 || minutes >= 24 * 60) { call.reject("bad schedule"); return; }
        RenewReminders.store(getContext(), days, minutes);
        call.resolve();
    }

    @PluginMethod
    public void notifyStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", RenewReminders.allowed(getContext()));
        r.put("asked", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") != PermissionState.PROMPT);
        call.resolve(r);
    }

    /** Android 13 and later ask the person before an app may show notifications; earlier ones allow them. */
    @PluginMethod
    public void requestNotify(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) { notifyStatus(call); return; }
        requestPermissionForAlias("notifications", call, "notifyAnswered");
    }

    @PermissionCallback
    private void notifyAnswered(PluginCall call) { notifyStatus(call); }

    /** "Send a test reminder" in Settings: the notification as the daily check would show it, now. */
    @PluginMethod
    public void testReminder(PluginCall call) {
        RenewReminders.notify(getContext(), 1);
        JSObject r = new JSObject();
        r.put("allowed", RenewReminders.allowed(getContext()));
        call.resolve(r);
    }

    /** Android 11 and later take permissions away from apps not opened for a few months and may put them to sleep
        ("Pause app activity if unused"), which would stop the reminders without a word. paused: whether that is on
        for Renew (false where Android has no such setting). */
    @PluginMethod
    public void pauseStatus(PluginCall call) {
        JSObject r = new JSObject();
        boolean on = false;
        if (Build.VERSION.SDK_INT >= 30) {
            try { on = !getContext().getPackageManager().isAutoRevokeWhitelisted(); } catch (Exception e) { on = false; }
        }
        r.put("paused", on);
        call.resolve(r);
    }

    /** Opens the page in Android's settings where "Pause app activity if unused" is switched off for Renew. */
    @PluginMethod
    public void openPauseSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < 30) { call.resolve(); return; }
        try {
            Intent i = new Intent(Intent.ACTION_AUTO_REVOKE_PERMISSIONS, Uri.fromParts("package", getContext().getPackageName(), null));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            Intent i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    // ---------- copying a passphrase (0.3.1) ----------
    private ClipboardManager.OnPrimaryClipChangedListener clipWatch;
    private boolean clipOurs;
    // (0.4.3, CodeRabbit C1) one timer at a time: copying again restarts the minute
    private final Handler clipMain = new Handler(Looper.getMainLooper());
    private Runnable clipClear;

    /** Copies a passphrase for pasting into a password manager: marked sensitive, so Android 13 and later don't show
        it in the "copied" preview (and well-behaved keyboards don't keep it), and emptied from the clipboard after a
        minute unless something else was copied since. A keyboard's own clipboard history is out of Renew's reach. */
    @PluginMethod
    public void copySecret(PluginCall call) {
        String text = call.getString("text", "");
        if (text.isEmpty() || text.length() > 1000) { call.reject("nothing to copy"); return; }
        ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm == null) { call.reject("no clipboard"); return; }
        ClipData clip = ClipData.newPlainText("Renew passphrase", text);
        PersistableBundle extras = new PersistableBundle();
        extras.putBoolean(Build.VERSION.SDK_INT >= 33 ? ClipDescription.EXTRA_IS_SENSITIVE : "android.content.extra.IS_SENSITIVE", true);
        clip.getDescription().setExtras(extras);
        if (clipWatch != null) cm.removePrimaryClipChangedListener(clipWatch);
        if (clipClear != null) clipMain.removeCallbacks(clipClear);
        clipOurs = true;
        cm.setPrimaryClip(clip);
        // anything copied after this is someone else's: it isn't cleared
        clipWatch = () -> clipOurs = false;
        final ClipboardManager.OnPrimaryClipChangedListener watch = clipWatch;
        clipMain.post(() -> { if (clipWatch == watch) cm.addPrimaryClipChangedListener(watch); });
        clipClear = () -> {
            clipClear = null;
            if (clipWatch != null) { cm.removePrimaryClipChangedListener(clipWatch); clipWatch = null; }
            if (!clipOurs) return;
            clipOurs = false;
            if (Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip();
            else cm.setPrimaryClip(ClipData.newPlainText("", ""));
        };
        clipMain.postDelayed(clipClear, 60_000L);
        call.resolve();
    }

    // ---------- fingerprint / phone-PIN unlock (0.4.0; RenewKeystore.java, src/quick.js) ----------
    // Answers never carry key material or Android's error text; only the unlock's own answer carries the data key.

    /** available: the phone can do it now; mode: "both" (fingerprint or phone PIN, Android 11+) or "fingerprint"
        (Android 7-10); enabled: it is turned on. */
    @PluginMethod
    public void unlockStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", RenewKeystore.available(getContext()));
        r.put("mode", Build.VERSION.SDK_INT >= 30 ? "both" : "fingerprint");
        r.put("enabled", RenewKeystore.enabled(getContext()));
        // (0.4.1) whether Android offers a strong fingerprint to apps now (a Pixel 6 Pro went straight to the PIN)
        r.put("fingerprint", RenewKeystore.strongFingerprint(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void unlockDisable(PluginCall call) {
        RenewKeystore.disable(getContext());
        call.resolve();
    }

    /** Turning it on: the page sends the data key (base64), once, after asking for the passphrase. The prompt asks
        for the fingerprint or the phone's PIN; on yes the key is wrapped and kept. Answers: ok | cancelled | passphrase
        | lockout | error (anything but ok leaves it off). */
    @PluginMethod
    public void unlockEnable(PluginCall call) {
        final String raw = call.getString("key", "");
        if (raw.isEmpty() || raw.length() > 100) { answer(call, "error"); return; }
        final Cipher c;
        try { c = RenewKeystore.startEnable(getContext()); }
        catch (Exception e) { RenewKeystore.disable(getContext()); answer(call, "error"); return; }
        prompt(call, c, "Unlock with fingerprint", Build.VERSION.SDK_INT >= 30
                ? "To turn it on, use your fingerprint or your phone's PIN, pattern or password."
                : "To turn it on, use your fingerprint.", "Not now", authorised -> {
            try { RenewKeystore.finishEnable(getContext(), authorised, raw); answer(call, "ok"); }
            catch (Exception e) { RenewKeystore.disable(getContext()); answer(call, "error"); }
        });
    }

    /** Unlocking: the prompt, then the data key (base64) for the page, which checks it before using it. Answers:
        key | off (not turned on) | invalidated (Android threw the key away: turned off here) | passphrase | cancelled
        | lockout | error. */
    @PluginMethod
    public void unlockOpen(PluginCall call) {
        final Cipher c;
        try { c = RenewKeystore.startOpen(getContext()); }
        catch (RenewKeystore.Invalidated e) { RenewKeystore.disable(getContext()); answer(call, "invalidated"); return; }
        catch (Exception e) { answer(call, "error"); return; }
        if (c == null) { answer(call, "off"); return; }
        prompt(call, c, "Open Renew", Build.VERSION.SDK_INT >= 30
                ? "Use your fingerprint or your phone's PIN, pattern or password."
                : "Use your fingerprint.", "Use passphrase instead", authorised -> {
            try {
                JSObject r = new JSObject();
                r.put("key", RenewKeystore.finishOpen(getContext(), authorised));
                call.resolve(r);
            } catch (RenewKeystore.Invalidated e) { RenewKeystore.disable(getContext()); answer(call, "invalidated"); }
            catch (Exception e) { answer(call, "error"); }
        });
    }

    private interface Authorised { void run(Cipher c); }

    private static void answer(PluginCall call, String what) {
        JSObject r = new JSObject();
        r.put(what, true);
        call.resolve(r);
    }

    /** Android's own prompt with the Cipher as its CryptoObject, so the key is usable only after this check. Android 11
        and later also take the phone's PIN, pattern or password; there Android doesn't allow a button of Renew's own,
        so cancelling (Back, or tapping outside) goes back to the passphrase on the page. Android 7-10 show
        `negative` as the button. */
    private void prompt(PluginCall call, Cipher c, String title, String subtitle, String negative, Authorised then) {
        final FragmentActivity act = getActivity();
        if (act == null) { answer(call, "error"); return; }
        act.runOnUiThread(() -> {
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title).setSubtitle(subtitle)
                .setAllowedAuthenticators(RenewKeystore.authenticators())
                .setConfirmationRequired(false);
            if (Build.VERSION.SDK_INT < 30) info.setNegativeButtonText(negative);
            final boolean[] done = { false };
            BiometricPrompt bp = new BiometricPrompt(act, ContextCompat.getMainExecutor(act), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    if (done[0]) return;
                    done[0] = true;
                    BiometricPrompt.CryptoObject co = result.getCryptoObject();
                    Cipher ok = co == null ? null : co.getCipher();
                    if (ok == null) { answer(call, "error"); return; }
                    then.run(ok);
                }
                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence ignored) {
                    if (done[0]) return;
                    done[0] = true;
                    switch (code) {
                        case BiometricPrompt.ERROR_NEGATIVE_BUTTON: answer(call, "passphrase"); break;
                        case BiometricPrompt.ERROR_USER_CANCELED:
                        case BiometricPrompt.ERROR_CANCELED: answer(call, "cancelled"); break;
                        case BiometricPrompt.ERROR_LOCKOUT:
                        case BiometricPrompt.ERROR_LOCKOUT_PERMANENT: answer(call, "lockout"); break;
                        case BiometricPrompt.ERROR_NO_BIOMETRICS:
                        case BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL:
                        case BiometricPrompt.ERROR_HW_NOT_PRESENT:
                        case BiometricPrompt.ERROR_HW_UNAVAILABLE: answer(call, "passphrase"); break;
                        default: answer(call, "error");
                    }
                }
                // a finger that didn't match: Android's prompt says so and keeps waiting
                @Override
                public void onAuthenticationFailed() {}
            });
            try { bp.authenticate(info.build(), new BiometricPrompt.CryptoObject(c)); }
            catch (Exception e) { if (!done[0]) { done[0] = true; answer(call, "error"); } }
        });
    }
}
