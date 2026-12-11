package personal.scrollbreak;

import android.app.Activity;
import android.os.Bundle;
import android.provider.Settings;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.*;

public class Main extends Activity {
    private EditText address, key;
    private TextView status;
    private final java.util.concurrent.ExecutorService io = java.util.concurrent.Executors.newSingleThreadExecutor();
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        SharedPreferences p = Sync.prefs(this);
        address = findViewById(R.id.address);
        key = findViewById(R.id.key);
        status = findViewById(R.id.status);
        EditText study = findViewById(R.id.study);
        study.setText(p.getString("handle",""));
        address.setText(p.getString("endpoint",""));
        key.setText(p.getString("key",""));
        Button launchStudy = findViewById(R.id.launch_study);
        launchStudy.setOnClickListener(v -> {
            String handle = study.getText().toString().trim();
            if (!handle.isEmpty() && !handle.startsWith("@")) handle = "@" + handle;
            if (!handle.matches("@[^\\s/?#@]+")) { study.setError("Enter your YouTube @handle."); return; }
            study.setText(handle);
            p.edit().putString("handle", handle).apply();
            if (!Guard.connected) {
                Toast.makeText(this,"Enable ScrollBreak in accessibility settings to switch accounts.",Toast.LENGTH_LONG).show();
                startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
                return;
            }
            Intent launch=getPackageManager().getLaunchIntentForPackage("com.google.android.youtube");
            if (launch==null) { study.setError("Install or enable the YouTube app on this phone."); return; }
            Guard.requestStudySwitch(handle);
            try { startActivity(launch); }
            catch (android.content.ActivityNotFoundException ex) {
                Guard.cancelStudySwitch();
                study.setError("YouTube could not open on this phone.");
            }
        });
        Button save = findViewById(R.id.save);
        Button access = findViewById(R.id.access);
        status.setText("Save your pairing to see shared limits.");
        findViewById(R.id.refresh).setOnClickListener(v -> refresh());
        access.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
        save.setOnClickListener(v -> {
            try {
                String endpoint = Sync.origin(address.getText().toString());
                String token = key.getText().toString().trim();
                if (token.isEmpty()) throw new IllegalArgumentException("Enter the pairing key.");
                p.edit().putString("endpoint",endpoint).putString("key",token).putString("handle",study.getText().toString().trim()).apply();
                refresh();
            } catch (Exception ex) { (key.getText().toString().trim().isEmpty() ? key : address).setError(ex.getMessage()); }
        });
    }
    @Override protected void onResume() {
        super.onResume();
        showProtection();
        if (Sync.prefs(this).contains("key")) refresh();
    }
    private void showProtection() {
        TextView protection=findViewById(R.id.protection);
        protection.setText(Guard.connected ? "Phone timer service connected" :
            "Phone timer service off. Open accessibility settings and enable ScrollBreak.");
    }
    private String summary(String service) throws Exception {
        org.json.JSONObject data = Sync.request(this,service,"status",null,0);
        String mode = data.getString("mode");
        String state;
        switch (mode) {
            case "paused": state = "Paused · " + ((data.getLong("left")+59999)/60000) + " min left"; break;
            case "ready": state = "Ready to start"; break;
            case "active": state = "Session ends"; break;
            case "daily-limit": state = "Daily limit reached · available"; break;
            default: state = "On break until"; break;
        }
        if (data.getLong("until") > 0) {
            state += " " + android.text.format.DateFormat.getTimeFormat(this)
                .format(new java.util.Date(data.getLong("until")));
        }
        return data.getInt("used") + " of 4 used · " + state;
    }
    private void refresh() {
        showProtection();
        status.setText("Checking shared limits…");
        io.execute(() -> {
            try {
                String youtube = summary("youtube");
                String instagram = summary("instagram");
                runOnUiThread(() -> {
                    ((TextView)findViewById(R.id.youtube)).setText(youtube);
                    ((TextView)findViewById(R.id.instagram)).setText(instagram);
                    status.setText("Up to date");
                });
            } catch(Exception e) {
                runOnUiThread(() -> status.setText("Timer sync unavailable. " + e.getMessage()));
            }
        });
    }
    @Override public void onDestroy() { io.shutdownNow(); super.onDestroy(); }
}
