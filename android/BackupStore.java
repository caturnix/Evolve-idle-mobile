package org.local.evolve.beta15;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

/** One self-contained private file per snapshot. No index to rebuild after a crash. */
final class BackupStore {
    private static final Object LOCK = new Object();
    private static final int MAX = 4 * 1024 * 1024;
    private final File dir;

    BackupStore(File dir) { this.dir = dir; }

    private static int limit(String kind) {
        switch (kind) {
            case "auto": return 8;
            case "daily": return 7;
            case "prestige": return 10;
            case "import": case "reset": return 3;
            case "manual": return Integer.MAX_VALUE;
            default: throw new IllegalArgumentException();
        }
    }

    private File file(String id) throws IOException {
        if (id == null || !id.matches("[0-9]{1,19}")) throw new IOException();
        return new File(dir, id + ".sav");
    }

    private static String digest(byte[] bytes) throws Exception {
        return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    private List<JSONObject> entries() throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
        File[] files = dir.listFiles((d, name) -> name.endsWith(".sav"));
        if (files == null) throw new IOException();
        List<JSONObject> rows = new ArrayList<>();
        for (File f : files) {
            String id = f.getName().replaceFirst("\\.sav$", "");
            try (DataInputStream in = new DataInputStream(new FileInputStream(f))) {
                JSONObject row = new JSONObject(in.readUTF());
                if (!id.equals(row.getString("id"))) throw new IOException();
                rows.add(row);
            } catch (Exception ex) {
                // A damaged header must not hide the rest of the history.
                try { rows.add(new JSONObject().put("id",id).put("kind","damaged").put("time",f.lastModified())); }
                catch (Exception ignored) {}
            }
        }
        rows.sort((a,b) -> Long.compare(b.optLong("id"),a.optLong("id")));
        return rows;
    }

    String list() throws IOException {
        synchronized (LOCK) { return new JSONArray(entries()).toString(); }
    }

    String save(String kind, String label, String summary, String data) throws Exception {
        synchronized (LOCK) {
            int keep = limit(kind);
            if (data == null || data.length() > MAX || !data.startsWith("EvS") ||
                label.length() > 80 || summary.length() > 160) throw new IOException();
            List<JSONObject> prior = entries();
            long time = System.currentTimeMillis();
            String id = Long.toString(prior.isEmpty() ? time : Math.max(time, prior.get(0).getLong("id")+1));
            byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX) throw new IOException();
            JSONObject meta = new JSONObject().put("id",id).put("time",time).put("kind",kind)
                .put("label",label).put("summary",summary).put("length",bytes.length).put("hash",digest(bytes));
            File tmp = new File(dir,"pending.tmp");
            try {
                try (FileOutputStream stream = new FileOutputStream(tmp);
                     DataOutputStream out = new DataOutputStream(stream)) {
                    out.writeUTF(meta.toString());
                    out.write(bytes);
                    out.flush();
                    stream.getFD().sync();
                }
                Files.move(tmp.toPath(), file(id).toPath(), StandardCopyOption.ATOMIC_MOVE);
            } finally { tmp.delete(); }
            // Only prune AFTER committing the new file. Manual saves never expire.
            for (JSONObject row : prior) {
                if (kind.equals(row.optString("kind")) && --keep <= 0) file(row.getString("id")).delete();
            }
            return id;
        }
    }

    String read(String id) throws Exception {
        synchronized (LOCK) {
            try (DataInputStream in = new DataInputStream(new FileInputStream(file(id)))) {
                JSONObject meta = new JSONObject(in.readUTF());
                int length = meta.getInt("length");
                if (!id.equals(meta.getString("id")) || length <= 0 || length > MAX) throw new IOException();
                byte[] bytes = new byte[length];
                in.readFully(bytes);
                if (in.read() != -1 || !digest(bytes).equals(meta.getString("hash"))) throw new IOException();
                return new String(bytes,StandardCharsets.UTF_8);
            }
        }
    }

    boolean remove(String id) throws IOException {
        synchronized (LOCK) { return file(id).delete(); }
    }
}
