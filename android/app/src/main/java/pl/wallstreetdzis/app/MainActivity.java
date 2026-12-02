package pl.wallstreetdzis.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Wspólna „obudowa” dla aplikacji Wall Street Dziś i Trening: otwiera stronę aplikacji
 * (GitHub Pages) w WebView. Strona ma własny service worker, więc działa także offline.
 * Dodatkowo: wybór zdjęć/plików, zapis kopii zapasowej do pliku i odbiór linków
 * udostępnionych z innych aplikacji (np. rolek z Instagrama).
 */
public class MainActivity extends Activity {

    private static final int REQ_FILE = 1;
    private static final int REQ_SAVE = 2;

    private WebView web;
    private ProgressBar progress;
    private String appHost;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSave;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        appHost = Uri.parse(BuildConfig.APP_URL).getHost();

        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        root.addView(progress, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, 12, Gravity.TOP));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " WallStreetDzisApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // osadzone rolki Instagrama

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (appHost != null && appHost.equalsIgnoreCase(uri.getHost())) {
                    return false; // strony aplikacji zostają w aplikacji
                }
                openExternal(uri);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                progress.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    progress.setVisibility(View.GONE);
                    showOffline();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                boolean image = false;
                for (String t : params.getAcceptTypes()) {
                    if (t != null && t.startsWith("image")) image = true;
                }
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(image ? "image/*" : "*/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(i, image ? "Wybierz zdjęcia" : "Wybierz plik"), REQ_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(urlFor(getIntent()));
        }
    }

    /** Adres startowy; przy „Udostępnij” dokleja udostępniony tekst (np. link do rolki). */
    private String urlFor(Intent intent) {
        if (intent != null && Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.isEmpty()) {
                return BuildConfig.APP_URL + "?text=" + Uri.encode(text) + "#kalendarz";
            }
        }
        return BuildConfig.APP_URL;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            web.loadUrl(urlFor(intent));
        }
    }

    /** Most dla strony: zapis kopii zapasowej do pliku wybranego przez użytkownika. */
    private class Bridge {
        @JavascriptInterface
        public void saveFile(final String name, final String content) {
            runOnUiThread(() -> {
                String current = web.getUrl();
                if (current == null || appHost == null || !appHost.equalsIgnoreCase(Uri.parse(current).getHost())) {
                    return; // tylko strona aplikacji może zapisywać pliki
                }
                pendingSave = content;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("application/json");
                i.putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(i, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    pendingSave = null;
                    Toast.makeText(MainActivity.this, "Brak aplikacji do zapisu plików", Toast.LENGTH_LONG).show();
                }
            });
        }

        /**
         * Tylko dla aplikacji wbudowanych w assets (Radar SanDisk): pobiera notowania z Yahoo Finance
         * poza WebView (strona z file:// nie może tego zrobić przez CORS) i oddaje wynik do
         * window.__nativeResolve(id, ok, tekst).
         */
        @JavascriptInterface
        public void fetchText(final String id, final String address) {
            if (!BuildConfig.APP_URL.startsWith("file:///android_asset/")) return;
            new Thread(() -> {
                boolean ok = false;
                String text;
                HttpURLConnection c = null;
                try {
                    URL u = new URL(address);
                    String host = u.getHost();
                    if (!"https".equals(u.getProtocol())
                            || !("query1.finance.yahoo.com".equals(host) || "query2.finance.yahoo.com".equals(host))) {
                        throw new Exception("Niedozwolony adres");
                    }
                    c = (HttpURLConnection) u.openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) RadarSanDisk/" + BuildConfig.VERSION_NAME);
                    int code = c.getResponseCode();
                    if (code < 200 || code > 299) throw new Exception("HTTP " + code);
                    StringBuilder sb = new StringBuilder();
                    try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = r.readLine()) != null) sb.append(line).append('\n');
                    }
                    text = sb.toString();
                    ok = true;
                } catch (Exception e) {
                    text = e.getMessage() != null ? e.getMessage() : "Błąd sieci";
                } finally {
                    if (c != null) c.disconnect();
                }
                final String js = "window.__nativeResolve && window.__nativeResolve("
                        + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(text) + ");";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    result = new Uri[clip.getItemCount()];
                    for (int k = 0; k < clip.getItemCount(); k++) result[k] = clip.getItemAt(k).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            if (fileCallback != null) fileCallback.onReceiveValue(result);
            fileCallback = null;
            return;
        }
        if (requestCode == REQ_SAVE) {
            String content = pendingSave;
            pendingSave = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    out.write(content.getBytes(StandardCharsets.UTF_8));
                    Toast.makeText(this, "Zapisano kopię", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Nie udało się zapisać pliku", Toast.LENGTH_LONG).show();
                }
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // brak aplikacji do otwarcia linku
        }
    }

    private void showOffline() {
        String html = "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{font-family:sans-serif;background:#121614;color:#ECEFEA;display:flex;"
                + "align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px}"
                + "a{display:inline-block;margin-top:16px;padding:10px 22px;border-radius:99px;background:#E2A84B;"
                + "color:#121614;text-decoration:none;font-weight:bold}</style></head><body><div>"
                + "<h2>Brak połączenia</h2><p>Nie udało się wczytać aplikacji. Sprawdź internet i spróbuj ponownie.</p>"
                + "<a href='" + BuildConfig.APP_URL + "'>Spróbuj ponownie</a></div></body></html>";
        web.loadDataWithBaseURL(BuildConfig.APP_URL, html, "text/html", "utf-8", BuildConfig.APP_URL);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }
}
