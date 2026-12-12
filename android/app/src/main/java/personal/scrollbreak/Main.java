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
        key.setSaveEnabled(false);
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
                Sync.save(p,endpoint,token,study.getText().toString().trim());
                key.setText("");
                refresh();
            } catch (Exception ex) { (key.getText().toString().trim().isEmpty() ? key : address).setError(ex.getMessage()); }
        });
    }
    @Override protected void onResume() {
        super.onResume();
        showProtection();
        if (Sync.prefs(this).contains("endpoint")) refresh();
    }
    private void showProtection() {
        TextView protection=findViewById(R.id.protection);
        protection.setText(Guard.connected ? "Phone timer service connected" :
            "Phone timer service off. Open accessibility settings and enable ScrollBreak.");
    }
    private String summary(org.json.JSONObject data) throws Exception {
        String mode = data.getString("mode");
        String state;
        switch (mode) {
            case "stopped": state = "Timer stopped"; break;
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
    private void loadService(String service, String action, int labelId, int buttonId) {
        Button button = findViewById(buttonId);
        button.setEnabled(false);
        io.execute(() -> {
            try {
                org.json.JSONObject result = Sync.request(this,service,action,null,0);
                String label = summary(result);
                boolean stopped = "stopped".equals(result.getString("mode"));
                runOnUiThread(() -> {
                    ((TextView)findViewById(labelId)).setText(label);
                    button.setText(stopped ? "Start timer" : "Stop timer");
                    button.setEnabled(true);
                    button.setOnClickListener(v -> loadService(service,stopped ? "start" : "stop",labelId,buttonId));
                });
            } catch(Exception e) {
                runOnUiThread(() -> {
                    ((TextView)findViewById(labelId)).setText("Sync unavailable. " + e.getMessage());
                    button.setText("Retry");
                    button.setEnabled(true);
                    button.setOnClickListener(v -> loadService(service,"status",labelId,buttonId));
                });
            }
        });
    }
    private void refresh() {
        showProtection();
        status.setText("");
        loadService("youtube","status",R.id.youtube,R.id.youtube_timer);
        loadService("instagram","status",R.id.instagram,R.id.instagram_timer);
    }
    @Override public void onDestroy() { io.shutdownNow(); super.onDestroy(); }
}
