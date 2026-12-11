package personal.scrollbreak;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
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
    static JSONObject request(Context c,String service,String action,String client,long seq) throws Exception {
        SharedPreferences p = prefs(c);
        URL url = new URL(origin(p.getString("endpoint", "")) + "/v2/" + action + "/" + service);
        HttpsURLConnection conn = (HttpsURLConnection) url.openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(4500); conn.setReadTimeout(4500);
            conn.setRequestProperty("Authorization", "Bearer " + p.getString("key", ""));
            if(client!=null) {
                conn.setRequestProperty("X-ScrollBreak-Client",client);
                conn.setRequestProperty("X-ScrollBreak-Seq",Long.toString(seq));
            }
            conn.setRequestMethod(action.equals("status")?"GET":"POST");
            int code=conn.getResponseCode();
            if (code==401) throw new Exception("Check your saved pairing key.");
            if (code==404) throw new Exception("Check the sync address and deploy the Worker with v2 timer support.");
            if (code!=200) throw new Exception("Sync returned HTTP " + code + ".");
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"))) {
                StringBuilder body = new StringBuilder(); String line;
                while ((line = reader.readLine()) != null) body.append(line);
                return new JSONObject(body.toString());
            }
        } finally { conn.disconnect(); }
    }
}
