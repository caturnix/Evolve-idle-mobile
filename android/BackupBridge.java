package org.local.evolve.beta15;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Installed only on the offline game view. The web UI never receives a filesystem path or URI. */
public final class BackupBridge {
    static final int PICK = 14;
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final ExecutorService copies = Executors.newSingleThreadExecutor();
    private final Activity activity;
    private final SharedPreferences prefs;
    private final BackupStore store;
    private final Runnable refresh;

    BackupBridge(Activity a, Runnable refresh) {
        activity = a;
        this.refresh = refresh;
        prefs = a.getSharedPreferences("backup-folder", Context.MODE_PRIVATE);
        store = new BackupStore(new File(a.getFilesDir(),"backups"));
    }

    private void notice(String text) {
        activity.runOnUiThread(() -> Toast.makeText(activity,text,Toast.LENGTH_LONG).show());
    }

    @JavascriptInterface public String list() {
        try { return store.list(); } catch (Exception e) { return null; }
    }

    @JavascriptInterface public String load(String id) {
        try { return store.read(id); } catch (Exception e) { return null; }
    }

    @JavascriptInterface public boolean remove(String id) {
        try { return store.remove(id); } catch (Exception e) { return false; }
    }

    // Return only after the private snapshot is durable, even if the game immediately reloads.
    @JavascriptInterface public boolean snapshot(String kind, String label, String summary, String data) {
        final String id;
        try { id = store.save(kind,label,summary,data); }
        catch (Exception e) { return false; }
        String target = folder();
        if (target != null && !"auto".equals(kind)) {
            copies.execute(() -> copy(target,id,kind));
        }
        return true;
    }

    private String folder() { return prefs.getString("tree",null); }
    @JavascriptInterface public String status() {
        return folder()==null ? "off" : prefs.getString("status","ready");
    }
    @JavascriptInterface public void choose() {
        activity.runOnUiThread(() -> {
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            pick.addFlags(ACCESS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                          Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
            try { activity.startActivityForResult(pick,PICK); }
            catch (ActivityNotFoundException e) { notice("No folder picker available."); }
        });
    }
    private void release(String old) {
        if (old == null) return;
        try { activity.getContentResolver().releasePersistableUriPermission(Uri.parse(old),ACCESS); }
        catch (RuntimeException ignored) {}
    }
    @JavascriptInterface public void disconnect() {
        String old = folder();
        prefs.edit().clear().apply();
        release(old);
    }

    void selected(Uri uri) {
        if (uri == null) return;
        try {
            String old = folder();
            activity.getContentResolver().takePersistableUriPermission(uri, ACCESS);
            prefs.edit().putString("tree",uri.toString()).remove("status").apply();
            if (!uri.toString().equals(old)) release(old);
            refresh.run();
        } catch (RuntimeException e) {
            notice("Could not keep access. Try another folder.");
        }
    }

    private void copy(String target,String id,String kind) {
        if (!target.equals(folder())) return;
        ContentResolver resolver = activity.getContentResolver();
        Uri doc = null;
        String status;
        try {
            byte[] data = store.read(id).getBytes(StandardCharsets.UTF_8);
            Uri tree = Uri.parse(target);
            Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
            String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss-SSS",java.util.Locale.US)
                .format(new java.util.Date(Long.parseLong(id)));
            doc = DocumentsContract.createDocument(resolver,dir,"text/plain","Evolve-"+stamp+"-"+kind+".txt");
            if (doc == null) throw new IOException();
            try (OutputStream stream = resolver.openOutputStream(doc,"w")) { stream.write(data); }
            status = "ok";
        } catch (Exception e) {
            if (doc != null) {
                try { DocumentsContract.deleteDocument(resolver,doc); } catch (Exception ignored) {}
            }
            status = "failed";
            if (target.equals(folder())) notice("Folder copy failed. Your private backup is saved. Check folder access.");
        }
        if (target.equals(folder())) {
            prefs.edit().putString("status",status).apply();
            activity.runOnUiThread(refresh);
        }
    }
}
