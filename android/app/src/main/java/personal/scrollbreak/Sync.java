package personal.scrollbreak;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.net.URI;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

final class Sync {
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("pairing", Context.MODE_PRIVATE); }
    static String origin(String raw) {
        URI u = URI.create(raw.trim());
        if (!"https".equals(u.getScheme()) || u.getHost() == null || !u.getHost().endsWith(".workers.dev") ||
            u.getPort() != -1 || u.getUserInfo() != null || u.getQuery() != null || u.getFragment() != null ||
            !(u.getPath().isEmpty() || "/".equals(u.getPath()))) throw new IllegalArgumentException("Enter your HTTPS workers.dev address.");
        return "https://" + u.getHost();
    }
    private static java.security.KeyStore vault() throws Exception {
        java.security.KeyStore store=java.security.KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }
    static synchronized void save(SharedPreferences p,String endpoint,String raw,String handle) throws Exception {
        if (!raw.isEmpty()) {
            if (!raw.matches("[a-fA-F0-9]{64}")) throw new IllegalArgumentException("Enter a 64-character hex key.");
            byte[] bytes=new byte[32];
            for (int i=0;i<32;i++) bytes[i]=(byte)Integer.parseInt(raw.substring(i*2,i*2+2),16);
            android.security.keystore.KeyProtection protection=new android.security.keystore.KeyProtection.Builder(
                android.security.keystore.KeyProperties.PURPOSE_ENCRYPT | android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build();
            vault().setEntry(endpoint,new java.security.KeyStore.SecretKeyEntry(
                new javax.crypto.spec.SecretKeySpec(bytes,"AES")),protection);
        } else if (!endpoint.equals(p.getString("endpoint","")) || !vault().containsAlias(endpoint)) {
            throw new IllegalArgumentException("Enter the pairing key for this address.");
        }
        p.edit().putString("endpoint",endpoint).putString("handle",handle).remove("key").apply();
    }
    static JSONObject request(Context c,String service,String action,String client,long seq) throws Exception {
        SharedPreferences p=prefs(c);
        String endpoint;
        javax.crypto.SecretKey key;
        synchronized (Sync.class) {
            endpoint=origin(p.getString("endpoint",""));
            if (p.contains("key")) save(p,endpoint,p.getString("key",""),p.getString("handle",""));
            key=(javax.crypto.SecretKey)vault().getKey(endpoint,null);
        }
        JSONObject activity=new JSONObject().put("action",action).put("service",service).put("time",System.currentTimeMillis());
        if (client!=null) activity.put("client",client).put("seq",seq);
        String packet=SyncPacket.seal(key,"request",activity.toString());
        HttpsURLConnection conn=(HttpsURLConnection)new URL(endpoint+"/v3/sync").openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000); conn.setReadTimeout(25000);
            conn.setUseCaches(false);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","text/plain");
            try (java.io.OutputStream out=conn.getOutputStream()) {
                out.write(packet.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            }
            int code=conn.getResponseCode();
            if (code==401) throw new Exception("Worker rejected the saved key.");
            if (code==400) throw new Exception("Worker rejected the request. Check automatic date and time.");
            if (code!=200) throw new Exception("Worker returned HTTP "+code+". Check your Worker address and version.");
            byte[] reply=new byte[720];
            try (java.io.DataInputStream in=new java.io.DataInputStream(conn.getInputStream())) {
                in.readFully(reply);
                if (in.read()!=-1) throw new Exception("Invalid response.");
            }
            JSONObject result=new JSONObject(SyncPacket.open(key,"response",
                new String(reply,java.nio.charset.StandardCharsets.US_ASCII)));
            if (!packet.substring(0,16).equals(result.getString("ref"))) throw new Exception("Sync response mismatch.");
            return result.getJSONObject("result");
        } finally { conn.disconnect(); }
    }
}
