package br.achebook.tablet;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Uma janela com as telas do acheBook, que vão dentro do aplicativo e por isso abrem sem internet. */
public class MainActivity extends Activity {
  static final String CASA = "achebook.tablet"; // endereço interno, nunca sai do aparelho
  static final int PORTA = 4322;
  static final int ESCOLHER = 1;
  private static final Map<String, String> TIPOS = new HashMap<>();
  static {
    String[] t = {"html", "text/html", "css", "text/css", "js", "text/javascript", "mjs", "text/javascript", "json", "application/json",
      "svg", "image/svg+xml", "png", "image/png", "jpg", "image/jpeg", "ico", "image/x-icon", "woff2", "font/woff2", "woff", "font/woff",
      "wasm", "application/wasm", "ttf", "font/ttf"};
    for (int i = 0; i < t.length; i += 2) TIPOS.put(t[i], t[i + 1]);
  }

  private WebView web;
  private ValueCallback<Uri[]> escolha;

  @Override
  protected void onCreate(Bundle estado) {
    super.onCreate(estado);
    web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.papel));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(true); // só para o arquivo que a pessoa escolher em "Adicionar livro"
    s.setTextZoom(100);
    s.setSupportZoom(false);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.addJavascriptInterface(new Ponte(), "AcheNative");
    web.setWebViewClient(new Telas());
    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (escolha != null) escolha.onReceiveValue(null);
        escolha = cb;
        try {
          startActivityForResult(p.createIntent(), ESCOLHER);
        } catch (ActivityNotFoundException e) {
          escolha = null;
          return false;
        }
        return true;
      }
    });
    FrameLayout raiz = new FrameLayout(this);
    raiz.setBackgroundColor(getColor(R.color.papel));
    raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
    setContentView(raiz);
    // Android 15 em diante desenha por baixo das barras: afasta as telas delas e do teclado
    if (Build.VERSION.SDK_INT >= 30) {
      raiz.setOnApplyWindowInsetsListener((v, i) -> {
        Insets b = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        v.setPadding(b.left, b.top, b.right, b.bottom);
        return WindowInsets.CONSUMED;
      });
    }
    if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::voltar);
    web.loadUrl("http://" + CASA + "/");
  }

  @Override
  public void onBackPressed() { voltar(); }

  private void voltar() {
    web.evaluateJavascript("Boolean(window.acheVoltar && window.acheVoltar())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
  }

  @Override
  protected void onActivityResult(int pedido, int resultado, Intent dados) {
    if (pedido != ESCOLHER || escolha == null) return;
    escolha.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, dados));
    escolha = null;
  }

  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

  /** Entrega as telas que vieram dentro do aplicativo. O resto da conversa é com o computador da casa. */
  private class Telas extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (!CASA.equals(u.getHost())) return null;
      String p = u.getPath();
      if (p == null || p.equals("/") || p.equals("/app")) p = "/app.html";
      if (!p.contains("..")) {
        try {
          String ext = p.substring(p.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
          String tipo = TIPOS.getOrDefault(ext, "application/octet-stream");
          boolean texto = tipo.startsWith("text/") || tipo.endsWith("json") || tipo.endsWith("xml");
          return new WebResourceResponse(tipo, texto ? "utf-8" : null, getAssets().open("www" + p));
        } catch (IOException e) { /* não existe: 404 abaixo */ }
      }
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (CASA.equals(u.getHost())) return false;
      // o aplicativo não navega para outros endereços: link tocado (portfólio, Instagram) abre no navegador ou no aplicativo dele
      if (r.hasGesture() && "https".equals(u.getScheme())) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* tablet sem navegador */ }
      }
      return true;
    }
  }

  /** O que as telas pedem ao Android. */
  private class Ponte {
    @JavascriptInterface
    public String nomeDoAparelho() {
      String nome = android.provider.Settings.Global.getString(getContentResolver(), "device_name");
      return nome != null && !nome.isEmpty() ? nome : Build.MANUFACTURER + " " + Build.MODEL;
    }

    @JavascriptInterface
    public void telaAcesa(boolean sim) {
      runOnUiThread(() -> {
        if (sim) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }

    @JavascriptInterface
    public void procurar(int pedido) {
      new Thread(() -> {
        String achados = procurarNaRede().toString();
        runOnUiThread(() -> web.evaluateJavascript("window.__acheAchou(" + pedido + "," + JSONObject.quote(achados) + ")", null));
      }).start();
    }

    @JavascriptInterface
    public boolean guardarParte(String nome, String b64, boolean primeira) {
      try {
        File pasta = ArquivoProvider.pasta(MainActivity.this);
        if (primeira) {
          pasta.mkdirs();
          File[] velhos = pasta.listFiles();
          if (velhos != null) for (File f : velhos) f.delete(); // só cópias temporárias feitas aqui
        }
        try (FileOutputStream o = new FileOutputStream(ArquivoProvider.arquivo(MainActivity.this, nome), !primeira)) {
          o.write(Base64.decode(b64, Base64.DEFAULT));
        }
        return true;
      } catch (Exception e) { return false; }
    }

    @JavascriptInterface
    public boolean abrirArquivo(String nome) {
      String ext = nome.substring(nome.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
      String tipo = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
      Uri u = new Uri.Builder().scheme("content").authority("br.achebook.tablet.arquivos").appendPath(nome).build();
      Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, tipo == null ? "application/octet-stream" : tipo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      try { startActivity(i); return true; } catch (ActivityNotFoundException e) { return false; }
    }
  }

  /** Pergunta "acheBook?" para a rede de casa e junta quem respondeu. */
  private static JSONArray procurarNaRede() {
    Map<String, JSONObject> achados = new LinkedHashMap<>();
    try (DatagramSocket s = new DatagramSocket()) {
      s.setBroadcast(true);
      Set<InetAddress> destinos = new LinkedHashSet<>();
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!n.isUp() || n.isLoopback()) continue;
        for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) destinos.add(a.getBroadcast());
      }
      destinos.add(InetAddress.getByName("255.255.255.255"));
      byte[] oi = "acheBook?".getBytes(StandardCharsets.UTF_8);
      byte[] buf = new byte[1024];
      for (int vez = 0; vez < 3 && achados.isEmpty(); vez++) {
        for (InetAddress d : destinos) try { s.send(new DatagramPacket(oi, oi.length, d, PORTA)); } catch (IOException e) { /* rede sem broadcast */ }
        long fim = System.currentTimeMillis() + 900;
        while (System.currentTimeMillis() < fim) {
          s.setSoTimeout((int) Math.max(1, fim - System.currentTimeMillis()));
          DatagramPacket r = new DatagramPacket(buf, buf.length);
          try { s.receive(r); } catch (SocketTimeoutException e) { break; }
          try {
            JSONObject j = new JSONObject(new String(r.getData(), 0, r.getLength(), StandardCharsets.UTF_8));
            if (!"acheBook".equals(j.optString("app"))) continue;
            String base = "http://" + r.getAddress().getHostAddress() + ":" + j.getInt("porta");
            achados.put(base, new JSONObject().put("base", base).put("id", j.getString("id")).put("nome", j.optString("nome")));
          } catch (org.json.JSONException e) { /* resposta de outro programa */ }
        }
      }
    } catch (IOException e) { /* sem rede */ }
    return new JSONArray(achados.values());
  }
}
