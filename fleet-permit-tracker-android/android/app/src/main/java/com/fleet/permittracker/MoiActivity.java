package com.fleet.permittracker;

import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * In-app browser for the Qatar MOI traffic violation site.
 * It runs the same scripts as the Chrome extension (content.js, violation.js). A small shim
 * (moi/shim.js) gives them chrome.storage.local, backed by the same store the tracker uses.
 * Only https://fees2.moi.gov.qa can talk to the app, and only its top-level page.
 */
public class MoiActivity extends AppCompatActivity {

    static final String HOST = "fees2.moi.gov.qa";
    static final String ORIGIN = "https://" + HOST;

    private WebView web;
    private ProgressBar bar;
    private TextView title;
    private String script = "";

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private Button tool(String label, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextColor(Color.WHITE);
        b.setBackgroundColor(Color.TRANSPARENT);
        b.setTextSize(20);
        b.setAllCaps(false);
        b.setMinWidth(dp(44));
        b.setMinimumWidth(dp(44));
        b.setPadding(dp(6), 0, dp(6), 0);
        b.setOnClickListener(l);
        return b;
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(Color.parseColor("#0b6e6a"));

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setBackgroundColor(Color.parseColor("#0b6e6a"));
        top.setPadding(dp(4), dp(2), dp(4), dp(2));
        top.addView(tool("\u2715", v -> finish()));
        title = new TextView(this);
        title.setText("MOI site");
        title.setTextColor(Color.WHITE);
        title.setTextSize(15);
        title.setSingleLine(true);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        top.addView(tool("\u2039", v -> { if (web.canGoBack()) web.goBack(); }));
        top.addView(tool("\u21BB", v -> web.reload()));
        root.addView(top, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)));

        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));

        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        script = loadScript();

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "FleetNative", Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (!isMainFrame) return; // frames inside the page get nothing
                        handle(message, replyProxy);
                    });
        } else {
            Toast.makeText(this, "Please update \"Android System WebView\" in Google Play to use the helper panel.", Toast.LENGTH_LONG).show();
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String h = u.getHost() == null ? "" : u.getHost().toLowerCase();
                boolean ok = "https".equals(u.getScheme()) && (h.equals("moi.gov.qa") || h.endsWith(".moi.gov.qa"));
                if (ok) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // anything else opens in the normal browser
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                bar.setVisibility(View.GONE);
                Uri u = Uri.parse(url == null ? "" : url);
                if (HOST.equalsIgnoreCase(u.getHost())) {
                    getSharedPreferences("fleet_moi", MODE_PRIVATE).edit().putString("last", url).apply();
                    view.evaluateJavascript(script, null);
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                bar.setVisibility(View.VISIBLE);
            }
        });
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int p) {
                bar.setProgress(p);
            }

            @Override
            public void onReceivedTitle(WebView view, String t) {
                if (t != null && !t.isEmpty()) title.setText(t);
            }
        });
        web.setDownloadListener((url, ua, cd, mime, len) -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web.canGoBack()) web.goBack();
                else finish();
            }
        });

        String start = getIntent().getStringExtra("url");
        if (start == null) start = getSharedPreferences("fleet_moi", MODE_PRIVATE).getString("last", null);
        if (start == null || !start.startsWith(ORIGIN)) start = ORIGIN + "/";
        web.loadUrl(start);
    }

    private String loadScript() {
        StringBuilder sb = new StringBuilder();
        for (String f : new String[]{"moi/shim.js", "moi/content.js", "moi/violation.js"}) {
            try (InputStream is = getAssets().open(f)) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                sb.append(new String(bo.toByteArray(), StandardCharsets.UTF_8)).append("\n;\n");
            } catch (Exception e) {
                Toast.makeText(this, "Missing " + f, Toast.LENGTH_LONG).show();
            }
        }
        return sb.toString();
    }

    /** Messages from the page: {id, op, keys|values|text}. Replies {id, result}. */
    private void handle(WebMessageCompat message, JavaScriptReplyProxy reply) {
        try {
            String data = message.getData();
            if (data == null) return;
            JSONObject m = new JSONObject(data);
            String op = m.optString("op");
            SharedPreferences p = FleetPlugin.prefs(this);
            JSONObject result = new JSONObject();

            if ("get".equals(op)) {
                JSONArray keys = m.optJSONArray("keys");
                if (keys != null) for (int i = 0; i < keys.length(); i++) {
                    String k = keys.getString(i);
                    Object v = FleetPlugin.de(p.getString(k, null));
                    if (v != null && v != JSONObject.NULL) result.put(k, v);
                }
            } else if ("set".equals(op)) {
                JSONObject values = m.optJSONObject("values");
                JSONObject changes = new JSONObject();
                if (values != null) {
                    SharedPreferences.Editor e = p.edit();
                    java.util.Iterator<String> it = values.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        JSONObject c = new JSONObject();
                        Object old = FleetPlugin.de(p.getString(k, null));
                        if (old != null && old != JSONObject.NULL) c.put("oldValue", old);
                        c.put("newValue", values.get(k));
                        changes.put(k, c);
                        e.putString(k, FleetPlugin.ser(values.get(k)));
                    }
                    e.apply();
                }
                result.put("changes", changes);
            } else if ("remove".equals(op)) {
                JSONArray keys = m.optJSONArray("keys");
                JSONObject changes = new JSONObject();
                SharedPreferences.Editor e = p.edit();
                if (keys != null) for (int i = 0; i < keys.length(); i++) {
                    String k = keys.getString(i);
                    Object old = FleetPlugin.de(p.getString(k, null));
                    JSONObject c = new JSONObject();
                    if (old != null && old != JSONObject.NULL) c.put("oldValue", old);
                    changes.put(k, c);
                    e.remove(k);
                }
                e.apply();
                result.put("changes", changes);
            } else if ("copy".equals(op)) {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("text", m.optString("text")));
            }

            JSONObject out = new JSONObject();
            out.put("id", m.optInt("id"));
            out.put("result", result);
            reply.postMessage(out.toString());
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
