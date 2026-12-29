package org.local.evolve.beta15;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.JSONObject;

public final class GameActivity extends Activity {
    private static final String HOST="appassets.androidplatform.net", HOME="https://"+HOST+"/";
    private static final int SAVE=11, OPEN=12, PACK=13, MAX=4*1024*1024;
    private WebView game, wiki;
    private FrameLayout root;
    private BackupBridge backups;
    private byte[] pending;
    private ValueCallback<Uri[]> pack;
    private static boolean local(Uri u){ return "https".equals(u.getScheme()) && HOST.equals(u.getAuthority()); }
    private static String mime(String name){
        if(name.endsWith(".js")) return "application/javascript";
        if(name.endsWith(".json")) return "application/json";
        if(name.endsWith(".woff2")) return "font/woff2";
        if(name.endsWith(".woff")) return "font/woff";
        String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(MimeTypeMap.getFileExtensionFromUrl(name));
        return type==null?"application/octet-stream":type;
    }
    private void notifyUser(String msg){ Toast.makeText(this,msg,Toast.LENGTH_LONG).show(); }
    // Let Android honor the user's browser and app-link preferences.
    private void openExternal(Uri url) {
        if (!("https".equals(url.getScheme()) || "http".equals(url.getScheme())) ||
                url.getHost()==null || url.getHost().isEmpty() || local(url)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW,url).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException e) {
            notifyUser("No app available to open this link.");
        }
    }

    private WebView view(final boolean isWiki){
        WebView w=new WebView(this);
        w.setBackgroundColor(Color.rgb(30,32,42));
        WebSettings s=w.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false); s.setAllowContentAccess(false);
        s.setBlockNetworkLoads(true); s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUseWideViewPort(true); s.setLoadWithOverviewMode(false);
        s.setBuiltInZoomControls(isWiki); s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(false);
        if(!isWiki) {
            w.addJavascriptInterface(new Documents(),"DeviceSave");
            w.addJavascriptInterface(backups,"DeviceBackups");
        }
        w.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                Uri u=req.getUrl(); String p=u.getPath();
                if(local(u)&&p!=null&&p.startsWith("/")&&!p.contains("..")&&!p.contains("\\")){
                    try {
                        InputStream in=getAssets().open(p.substring(1));
                        return new WebResourceResponse(mime(p),"UTF-8",200,"OK",Collections.singletonMap("Cache-Control","no-store"),in);
                    } catch(IOException ignore){}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Unavailable",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req){
                Uri u=req.getUrl();
                if (!req.isForMainFrame()) return true;
                if(local(u)){
                    // The wiki is an overlay. Its return link must never load a second game.
                    if(isWiki && "/index.html".equals(u.getPath())){
                        v.post(() -> { if (wiki == v) closeWiki(); });
                        return true;
                    }
                    if("/wiki.html".equals(u.getPath())){
                        if(isWiki)return false;
                        showWiki(u.toString()); return true;
                    }
                    return !("/index.html".equals(u.getPath())&&!isWiki);
                }
                // Never let either WebView navigate outside the offline app.
                if (req.hasGesture()) openExternal(u);
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail){
                if(v==wiki){ closeWiki(); }
                else { root.removeView(v); v.destroy(); game=null; recreate(); }
                return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,FileChooserParams params){
                if(isWiki||pack!=null)return false;
                pack=cb;
                try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),PACK); }
                catch(ActivityNotFoundException ex){pack=null;cb.onReceiveValue(null);}
                return true;
            }
        });
        return w;
    }
    private void showWiki(String url){
        if(wiki==null){wiki=view(true);root.addView(wiki);}
        wiki.loadUrl(url);
    }
    private void closeWiki(){
        if(wiki!=null){ root.removeView(wiki);wiki.destroy();wiki=null; }
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        root=new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(21,24,31));
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,i)->{
                android.graphics.Insets z=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(z.left,z.top,z.right,z.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        backups = new BackupBridge(this, () -> {
            if (game!=null) game.evaluateJavascript("window.dispatchEvent(new Event('backupfolder'))",null);
        });
        game=view(false); root.addView(game); game.loadUrl(HOME+"index.html");
    }
    @Override public void onBackPressed(){
        if(wiki!=null) {
            WebView current=wiki;
            current.evaluateJavascript("typeof window.closeWikiMenu==='function' && window.closeWikiMenu()",
                handled -> { if(wiki==current && !"true".equals(handled)) closeWiki(); });
        } else if(game!=null) game.evaluateJavascript(
            "(function(){const d=document.querySelector('#backupManager[open]');if(!d)return false;d.close();return true;})()",
            result -> { if(!"true".equals(result)) moveTaskToBack(true); });
        else moveTaskToBack(true);
    }
    @Override protected void onPause(){if(game!=null)game.onPause();if(wiki!=null)wiki.onPause();super.onPause();}
    @Override protected void onResume(){super.onResume();if(game!=null)game.onResume();if(wiki!=null)wiki.onResume();}
    @Override protected void onDestroy(){
        if(pack!=null){pack.onReceiveValue(null);pack=null;}
        closeWiki(); if(game!=null){root.removeView(game);game.destroy();game=null;}
        super.onDestroy();
    }
    private void choose(int request){
        Intent i=new Intent(request==OPEN?Intent.ACTION_OPEN_DOCUMENT:Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE).setType(request==OPEN?"*/*":"text/plain");
        if(request==SAVE)i.putExtra(Intent.EXTRA_TITLE,"Evolve-1.5-"+new java.text.SimpleDateFormat("yyyyMMdd-HHmmss",Locale.US).format(new Date())+".txt");
        try{startActivityForResult(i,request);}catch(ActivityNotFoundException ex){pending=null;notifyUser("No Android file picker available.");}
    }
    public final class Documents {
        @JavascriptInterface public void open(){runOnUiThread(()->choose(OPEN));}
        @JavascriptInterface public void save(String data){
            if(data==null||data.length()>MAX||!data.startsWith("EvS")){runOnUiThread(()->notifyUser("Cannot export this save. Try copying the export text."));return;}
            runOnUiThread(()->{if(pending==null){pending=data.getBytes(StandardCharsets.UTF_8);choose(SAVE);}});
        }
        @JavascriptInterface public void about(){
            runOnUiThread(()->new AlertDialog.Builder(GameActivity.this).setTitle("Evolve 1.5.0 Beta 58 · Build 9")
                .setMessage("Independent offline Android build. Evolve by Peter Motschmann (Demagorddon). MPL 2.0.\n\nGame source and license are included in the APK under assets/source and assets/LICENSE.\n\nExport a save file before uninstalling or clearing app storage. Google Drive sync is disabled. Use the system file picker to choose a backup location.")
                .setPositiveButton("Close",null).setNeutralButton("Source",(d,id) ->
                    openExternal(Uri.parse("https://github.com/caturnix/Evolve-idle-mobile/tree/android-build"))).show());
        }
    }
    @Override protected void onActivityResult(int code,int result,Intent intent){
        super.onActivityResult(code,result,intent);
        Uri uri=result==RESULT_OK && intent!=null?intent.getData():null;
        if(uri!=null&&!"content".equals(uri.getScheme()))uri=null;
        if(code==BackupBridge.PICK){backups.selected(uri);return;}
        if(code==PACK){if(pack!=null){pack.onReceiveValue(uri==null?null:new Uri[]{uri});pack=null;}return;}
        final Uri doc=uri;
        final byte[] content=pending; pending=null;
        if(doc==null)return;
        new Thread(()->{
            try{
                if(code==SAVE && content!=null){
                    try(OutputStream out=getContentResolver().openOutputStream(doc,"wt")){out.write(content);}
                    runOnUiThread(()->notifyUser("Save exported."));
                }else if(code==OPEN){
                    ByteArrayOutputStream buf=new ByteArrayOutputStream();
                    try(InputStream in=getContentResolver().openInputStream(doc)){
                        byte[] b=new byte[8192];int n;
                        while((n=in.read(b))!=-1){if(buf.size()+n>MAX)throw new IOException();buf.write(b,0,n);}
                    }
                    final String data=buf.toString("UTF-8").trim();
                    if(!data.matches("(EvS[1-3][|])?[A-Za-z0-9+/=\\r\\n]+"))throw new IOException();
                    runOnUiThread(()->{if(game!=null)game.evaluateJavascript("window.readDocument("+JSONObject.quote(data)+")",null);});
                }else runOnUiThread(()->notifyUser("Export interrupted. Please export again."));
            }catch(Exception e){runOnUiThread(()->notifyUser(code==OPEN?"Choose a valid Evolve text save under 4 MB.":"Save failed. Please choose another location."));}
        }).start();
    }
}
