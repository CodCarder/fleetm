package com.fleet.permittracker;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.database.Cursor;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

/**
 * Bridge between the tracker web page and Android.
 *  - storage*: the same key/value store the MOI browser uses (replaces chrome.storage.local)
 *  - openMoi: opens the in-app MOI browser
 *  - saveFile / shareFile / pickFile: backup and restore through the Android file picker and share sheet
 */
@CapacitorPlugin(name = "Fleet")
public class FleetPlugin extends Plugin {

    static final String PREFS = "fleet_store";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Serialise any JSON value to the string we keep on disk. */
    static String ser(Object v) {
        if (v == null || v == JSONObject.NULL) return "null";
        if (v instanceof String) return JSONObject.quote((String) v);
        return v.toString();
    }

    static Object de(String s) {
        if (s == null) return null;
        try {
            return new JSONTokener(s).nextValue();
        } catch (JSONException e) {
            return null;
        }
    }

    /* ---------------- storage ---------------- */

    @PluginMethod
    public void storageGet(PluginCall call) {
        JSObject out = new JSObject();
        SharedPreferences p = prefs(getContext());
        JSArray keys = call.getArray("keys");
        try {
            if (keys != null) {
                for (int i = 0; i < keys.length(); i++) {
                    String k = keys.getString(i);
                    Object v = de(p.getString(k, null));
                    if (v != null && v != JSONObject.NULL) out.put(k, v);
                }
            }
        } catch (JSONException ignored) {
        }
        call.resolve(out);
    }

    @PluginMethod
    public void storageSet(PluginCall call) {
        JSObject values = call.getObject("values");
        if (values != null) {
            SharedPreferences.Editor e = prefs(getContext()).edit();
            Iterator<String> it = values.keys();
            while (it.hasNext()) {
                String k = it.next();
                e.putString(k, ser(values.opt(k)));
            }
            e.apply();
        }
        call.resolve();
    }

    @PluginMethod
    public void storageRemove(PluginCall call) {
        JSArray keys = call.getArray("keys");
        SharedPreferences.Editor e = prefs(getContext()).edit();
        try {
            if (keys != null) for (int i = 0; i < keys.length(); i++) e.remove(keys.getString(i));
        } catch (JSONException ignored) {
        }
        e.apply();
        call.resolve();
    }

    /* ---------------- MOI browser ---------------- */

    @PluginMethod
    public void openMoi(PluginCall call) {
        Intent i = new Intent(getContext(), MoiActivity.class);
        String url = call.getString("url");
        if (url != null) i.putExtra("url", url);
        getActivity().startActivity(i);
        call.resolve();
    }

    /** Tell the web page when the user comes back from the MOI browser, so it can pick up new checks. */
    @Override
    protected void handleOnResume() {
        notifyListeners("resumed", new JSObject());
    }

    /* ---------------- backup: save ---------------- */

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "tracker-database.json");
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "application/json"));
        i.putExtra(Intent.EXTRA_TITLE, name);
        // keep the text until the picker returns
        call.getData().put("_text", call.getString("text", ""));
        startActivityForResult(call, i, "saveFileResult");
    }

    @ActivityCallback
    private void saveFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject o = new JSObject();
            o.put("saved", false);
            call.resolve(o);
            return;
        }
        Uri uri = result.getData().getData();
        try (OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (os == null) throw new Exception("Could not open the file for writing");
            os.write(call.getString("_text", "").getBytes(StandardCharsets.UTF_8));
            os.flush();
            JSObject o = new JSObject();
            o.put("saved", true);
            o.put("name", displayName(uri));
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Could not save: " + e.getMessage());
        }
    }

    /* ---------------- backup: share sheet ---------------- */

    @PluginMethod
    public void shareFile(PluginCall call) {
        try {
            String name = call.getString("name", "tracker-database.json");
            File dir = new File(getContext().getCacheDir(), "share");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]+", "-"));
            try (FileOutputStream fo = new FileOutputStream(f)) {
                fo.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent s = new Intent(Intent.ACTION_SEND);
            s.setType(call.getString("mime", "application/json"));
            s.putExtra(Intent.EXTRA_STREAM, uri);
            s.putExtra(Intent.EXTRA_SUBJECT, name);
            s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            s.setClipData(ClipData.newRawUri(name, uri));
            Intent chooser = Intent.createChooser(s, "Share " + name);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not share: " + e.getMessage());
        }
    }

    /* ---------------- restore: pick a file ---------------- */

    @PluginMethod
    public void pickFile(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "text/csv", "text/comma-separated-values", "application/octet-stream"});
        startActivityForResult(call, i, "pickFileResult");
    }

    @ActivityCallback
    private void pickFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject o = new JSObject();
            o.put("picked", false);
            call.resolve(o);
            return;
        }
        Uri uri = result.getData().getData();
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) throw new Exception("Could not open the file");
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) {
                bo.write(buf, 0, n);
                if (bo.size() > 20 * 1024 * 1024) throw new Exception("File is too large");
            }
            JSObject o = new JSObject();
            o.put("picked", true);
            o.put("name", displayName(uri));
            o.put("text", new String(bo.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Could not read the file: " + e.getMessage());
        }
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int ix = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (ix >= 0) return c.getString(ix);
            }
        } catch (Exception ignored) {
        }
        return "file";
    }
}
