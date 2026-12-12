package personal.scrollbreak;

import android.accessibilityservice.AccessibilityService;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Toast;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class Guard extends AccessibilityService {
    private static final String YT="com.google.android.youtube", IG="com.instagram.android", CHROME="com.android.chrome";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final HashMap<String,Lease> cache = new HashMap<>();
    private final Runnable inspect = this::inspect;
    private final Runnable wake = this::inspect;
    private final Runnable finish = this::finishBlock;
    private boolean pending, inspecting, destroyed;
    private final ChannelPolicy channelPolicy=new ChannelPolicy();
    private String target="", blockingService="", blockingPackage="";
    private Curtain curtain;
    private android.widget.Chronometer timer;
    static boolean connected;
    private static String requestedStudy="";
    private static long switchDeadline;
    private static int switchStep;

    static void requestStudySwitch(String handle) {
        requestedStudy=handle;
        switchDeadline=SystemClock.elapsedRealtime()+30000;
        switchStep=0;

    }
    static void cancelStudySwitch() { requestedStudy=""; }

    // Follow only native YouTube controls and a uniquely identified signed-in row.
    private AccessibilityNodeInfo clickableParent(AccessibilityNodeInfo node) {
        for (int i=0;node!=null && i<5;i++,node=node.getParent()) {
            if (node.isVisibleToUser() && node.isEnabled() && node.isClickable()) return node;
        }
        return null;
    }
    private final HashMap<AccessibilityNodeInfo,java.util.List<AccessibilityNodeInfo>> trees=new HashMap<>();
    private java.util.List<AccessibilityNodeInfo> matching(AccessibilityNodeInfo root,String text) {
        java.util.List<AccessibilityNodeInfo> nodes=trees.get(root);
        if (nodes==null) {
            nodes=new java.util.ArrayList<>();
            nodes.add(root);
            for (int index=0;index<nodes.size();index++) {
                AccessibilityNodeInfo n=nodes.get(index);
                for(int i=0;i<n.getChildCount();i++) {
                    AccessibilityNodeInfo child=n.getChild(i);
                    if (child!=null) nodes.add(child);
                }
            }
            trees.put(root,nodes);
        }
        java.util.ArrayList<AccessibilityNodeInfo> matches=new java.util.ArrayList<>();
        String term=text.toLowerCase(Locale.ROOT);
        for (AccessibilityNodeInfo n:nodes) {
            if ((String.valueOf(n.getContentDescription())+" "+n.getText()).toLowerCase(Locale.ROOT).contains(term)) matches.add(n);
        }
        return matches;
    }
    private boolean clickLabel(AccessibilityNodeInfo root,String label) {
        for (AccessibilityNodeInfo node:matching(root,label)) {
            String description=String.valueOf(node.getContentDescription());
            if (!label.equalsIgnoreCase(String.valueOf(node.getText())) &&
                !label.equalsIgnoreCase(description.split(",",2)[0].trim())) continue;
            if (label.equals("You")) {
                // A recommendation may also be titled "You". Only use a navigation control.
                android.graphics.Rect bounds=new android.graphics.Rect();
                node.getBoundsInScreen(bounds);
                boolean tab=description.toLowerCase(Locale.ROOT).contains("tab");
                if (!tab && bounds.centerY()<getResources().getDisplayMetrics().heightPixels*0.80) continue;
            }
            AccessibilityNodeInfo button=clickableParent(node);
            if (button!=null && button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
        }
        return false;
    }
    private boolean openYou(AccessibilityNodeInfo root) {
        for (AccessibilityNodeInfo n:root.findAccessibilityNodeInfosByViewId(YT+":id/pivot_bar_thumbnail")) {
            AccessibilityNodeInfo button=clickableParent(n);
            if (button!=null && button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
        }
        return clickLabel(root,"You");
    }
    private boolean accountSheet(AccessibilityNodeInfo root) {
        return !matching(root,"Switch accounts").isEmpty() && !root.findAccessibilityNodeInfosByViewId(
            YT+":id/contextual_sheet_elements_recycler_view").isEmpty();
    }
    private AccessibilityNodeInfo studyRow(AccessibilityNodeInfo root,String handle) {
        AccessibilityNodeInfo match=null;
        for (AccessibilityNodeInfo node:matching(root,handle.substring(1,2))) {
            String desc=String.valueOf(node.getContentDescription());
            String text=String.valueOf(node.getText());
            if (ChannelPolicy.pickerLabel(desc,handle)!=ChannelPolicy.STUDY &&
                ChannelPolicy.pickerLabel(text,handle)!=ChannelPolicy.STUDY) continue;
            AccessibilityNodeInfo row=clickableParent(node);
            if (row==null) continue;
            if (match!=null && !match.equals(row)) return null;
            match=row;
        }
        return match;
    }
    private boolean navigateToStudy(AccessibilityNodeInfo root,String handle) {
        if (requestedStudy.isEmpty()) return false;
        if (!requestedStudy.equalsIgnoreCase(handle) || SystemClock.elapsedRealtime()>=switchDeadline) {
            cancelStudySwitch();
            Toast.makeText(this,"Select your Study account in YouTube’s account switcher.",Toast.LENGTH_LONG).show();
            return false;
        }
        int header=headerChannel(root,handle);
        if (accountSheet(root) || accountPicker(root)) {
            rememberPicker(root,handle);
            AccessibilityNodeInfo match=studyRow(root,handle);
            if (match!=null && match.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                channelPolicy.select(handle,ChannelPolicy.STUDY);
                cancelStudySwitch();
            }
        } else if (header==ChannelPolicy.STUDY || signInMessage(root,handle)==ChannelPolicy.STUDY) {
            channelPolicy.select(handle,ChannelPolicy.STUDY);
            cancelStudySwitch();
        } else if (switchStep<2 && (clickLabel(root,"Accounts") || clickLabel(root,"Switch account"))) {
            switchStep=2;
        } else if (switchStep==0 && openYou(root)) switchStep=1;
        main.postDelayed(wake,400);
        return true;
    }
    private boolean choosingAccount;
    private final Rect studyRowBounds=new Rect();
    private final java.util.ArrayList<Rect> otherAccountRows=new java.util.ArrayList<>();
    private int pickerWindow=-1;
    private long pickerSeen;

    private void rememberPicker(AccessibilityNodeInfo root,String handle) {
        if (!choosingAccount) channelPolicy.reset();
        choosingAccount=true;
        pickerWindow=root.getWindowId();
        pickerSeen=SystemClock.elapsedRealtime();
        studyRowBounds.setEmpty();
        otherAccountRows.clear();
        if (handle.length()>1 && handle.startsWith("@")) {
            AccessibilityNodeInfo row=studyRow(root,handle);
            if (row==null) return;
            row.getBoundsInScreen(studyRowBounds);
            AccessibilityNodeInfo parent=row.getParent();
            if (parent==null) return;
            // A sibling with its own handle or email is an account option.
            // Exclude footer actions such as Manage accounts and Add account.
            for (int i=0;i<parent.getChildCount();i++) {
                AccessibilityNodeInfo sibling=parent.getChild(i);
                if (sibling==null || sibling.equals(row) || !sibling.isClickable() ||
                        !sibling.isVisibleToUser() || matching(sibling,"@").isEmpty()) continue;
                Rect bounds=new Rect();
                sibling.getBoundsInScreen(bounds);
                otherAccountRows.add(bounds);
            }
        }
    }
    private void hideTimer() {
        if (timer == null) return;
        timer.stop();
        ((WindowManager)getSystemService(WINDOW_SERVICE)).removeViewImmediate(timer);
        timer=null;
    }
    private void showTimer(long until) {
        if (timer != null && timer.getBase()==until) return;
        if (timer == null) {
            timer=new android.widget.Chronometer(this);
            timer.setImportantForAccessibility(android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            timer.setCountDown(true);
            timer.setFormat("%s left");
            timer.setTextColor(android.graphics.Color.WHITE);
            timer.setTextSize(14);
            float density=getResources().getDisplayMetrics().density;
            int pad=Math.round(8*density);
            android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();
            bg.setColor(0xff173d32);
            bg.setCornerRadius(pad*2);
            timer.setBackground(bg);
            timer.setPadding(pad,pad/2,pad,pad/2);
            WindowManager.LayoutParams lp=new WindowManager.LayoutParams(-2,-2,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
                PixelFormat.TRANSLUCENT);
            lp.gravity=Gravity.TOP | Gravity.END;
            lp.x=pad; lp.y=pad*5;
            timer.setBase(until);
            ((WindowManager)getSystemService(WINDOW_SERVICE)).addView(timer,lp);
        }
        timer.setBase(until);
        timer.start();
    }

    @Override protected void onServiceConnected() { connected=true; schedule(); }
    private void schedule() {
        if (!inspecting) { inspecting=true; main.postDelayed(inspect,160); }
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        String pkg = String.valueOf(e.getPackageName());
        int type=e.getEventType();
        if (YT.equals(pkg) && type==AccessibilityEvent.TYPE_ANNOUNCEMENT) {
            String handle=Sync.prefs(this).getString("handle","");
            String name=ChannelPolicy.signedInName(android.text.TextUtils.join("\n",e.getText()));
            if (name.isEmpty()) name=ChannelPolicy.signedInName(String.valueOf(e.getContentDescription()));
            if (!handle.isEmpty() && !name.isEmpty()) {
                channelPolicy.signIn(handle,signedInChannel(name,handle));
                if (!channelPolicy.shouldLimit(handle)) suspendYouTube();
            }
        }
        if (YT.equals(pkg) && type==AccessibilityEvent.TYPE_VIEW_CLICKED) {
            trees.clear();
            String label=(String.valueOf(e.getContentDescription())+" "+e.getText()).toLowerCase(Locale.ROOT);
            boolean enteringPicker=label.startsWith("switch account ") || label.startsWith("switch accounts ") || label.equals("null [switch account]") || label.equals("null [switch accounts]") || label.trim().equals("[accounts]") ||
                label.startsWith("accounts ") || label.equals("null [accounts]");
            if (enteringPicker) {
                choosingAccount=true;
                channelPolicy.reset();
                suspendYouTube();
            }
            // YouTube can dismiss the sheet before delivering the row click.
            // Resolve that event against the last visible picker in its own window.
            boolean recentPicker=e.getWindowId()==pickerWindow &&
                (choosingAccount || SystemClock.elapsedRealtime()-pickerSeen<1500);
            if ((choosingAccount || recentPicker) && !enteringPicker) {
                String handle=Sync.prefs(this).getString("handle","");
                if (handle.length()>1 && handle.startsWith("@")) {
                    int identity=ChannelPolicy.pickerLabel(String.valueOf(e.getContentDescription()),handle);
                    for (CharSequence field:e.getText()) {
                        int value=ChannelPolicy.pickerLabel(field.toString(),handle);
                        if (identity!=ChannelPolicy.STUDY && value!=ChannelPolicy.UNKNOWN) identity=value;
                    }
                    AccessibilityNodeInfo source=e.getSource();
                    if (source!=null) {
                        Rect bounds=new Rect();
                        source.getBoundsInScreen(bounds);
                        AccessibilityNodeInfo row=clickableParent(source);
                        if (row==null) row=source;
                        if ((recentPicker && !bounds.isEmpty() && studyRowBounds.contains(bounds)) ||
                                studyRow(row,handle)!=null) identity=ChannelPolicy.STUDY;
                        else if (identity==ChannelPolicy.UNKNOWN) {
                            if (recentPicker && !bounds.isEmpty()) {
                                for (Rect option:otherAccountRows) {
                                    if (option.contains(bounds)) identity=ChannelPolicy.OTHER;
                                }
                            }
                            String selected=accountRowHandle(row);
                            if (!selected.isEmpty()) identity=selected.equalsIgnoreCase(handle) ?
                                ChannelPolicy.STUDY : ChannelPolicy.OTHER;
                        }
                    }
                    if (identity!=ChannelPolicy.UNKNOWN) {
                        channelPolicy.select(handle,identity);
                        pickerWindow=-1;
                        if (identity==ChannelPolicy.STUDY) suspendYouTube();
                    }
                }
            }
            if(label.contains("incognito") || label.contains("sign out")) {
                channelPolicy.reset();
            }
        }
        if(type==AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || type==AccessibilityEvent.TYPE_WINDOWS_CHANGED ||
            YT.equals(pkg) || IG.equals(pkg) || CHROME.equals(pkg)) schedule();
    }
    private boolean accountPicker(AccessibilityNodeInfo root) {
        for (String title : new String[]{"Choose an account","Accounts"}) {
            for (AccessibilityNodeInfo n : matching(root,title)) {
                if (n.isVisibleToUser() && title.equalsIgnoreCase(String.valueOf(n.getText()))
                    && clickableParent(n)==null) return true;
            }
        }
        return false;
    }
    private String accountRowHandle(AccessibilityNodeInfo row) {
        String selected="";
        for (AccessibilityNodeInfo node:matching(row,"@")) {
            if (!node.isVisibleToUser()) continue;
            String[] labels={String.valueOf(node.getText()),String.valueOf(node.getContentDescription())};
            for (String label:labels) {
                java.util.regex.Matcher m=ChannelPolicy.HANDLE.matcher(label);
                while (m.find()) {
                    String candidate=m.group(1);
                    if (!selected.isEmpty() && !selected.equalsIgnoreCase(candidate)) return "";
                    selected=candidate;
                }
            }
        }
        return selected;
    }
    private boolean containsHandle(AccessibilityNodeInfo group,String handle) {
        java.util.regex.Pattern exact=java.util.regex.Pattern.compile(
            "(?:^|[\\s,·(])"+java.util.regex.Pattern.quote(handle)+"(?=$|[\\s,·)])",
            java.util.regex.Pattern.CASE_INSENSITIVE | java.util.regex.Pattern.UNICODE_CASE);
        for (AccessibilityNodeInfo n:matching(group,handle)) {
            if (n.isVisibleToUser() && (exact.matcher(String.valueOf(n.getText())).find()
                || exact.matcher(String.valueOf(n.getContentDescription())).find())) return true;
        }
        return false;
    }
    // Distinguish an unreadable account header from positive evidence of a switch.
    private int headerChannel(AccessibilityNodeInfo root,String handle) {
        if (handle.length()<2 || !handle.startsWith("@")) return ChannelPolicy.UNKNOWN;
        // Only the signed-in You screen can establish a regular channel.
        boolean accountControls=matching(root,"Accounts").stream().anyMatch(n ->
            n.isVisibleToUser() && ("Accounts".equalsIgnoreCase(String.valueOf(n.getContentDescription())) ||
            "Accounts".equalsIgnoreCase(String.valueOf(n.getText()))));
        if (accountControls && !matching(root,"Create a channel").isEmpty()) {
            // An account without a channel has a display name in the signed-in header.
            for (AccessibilityNodeInfo n:matching(root,"Create a channel")) {
                AccessibilityNodeInfo group=n.getParent();
                if (group==null) continue;
                for (int i=0;i<group.getChildCount();i++) {
                    AccessibilityNodeInfo child=group.getChild(i);
                    if (child==null) continue;
                    if (ChannelPolicy.studyName(String.valueOf(child.getContentDescription()),handle) ||
                        ChannelPolicy.studyName(String.valueOf(child.getText()),handle)) return ChannelPolicy.STUDY;
                }
            }
            // Verify the display name aligned with the signed-in avatar, outside the feed.
            for (AccessibilityNodeInfo avatar:matching(root,"Create a channel")) {
                android.graphics.Rect face=new android.graphics.Rect();
                avatar.getBoundsInScreen(face);
                if (face.width()==0 || Math.abs(face.width()-face.height())>face.width()/4) continue;
                for (AccessibilityNodeInfo n:matching(root,handle.substring(1,2))) {
                    android.graphics.Rect box=new android.graphics.Rect();
                    n.getBoundsInScreen(box);
                    if (box.left<face.right || box.centerY()<face.top || box.centerY()>face.bottom) continue;
                    if (n.isVisibleToUser() && (ChannelPolicy.studyName(String.valueOf(n.getContentDescription()),handle) ||
                        ChannelPolicy.studyName(String.valueOf(n.getText()),handle))) return ChannelPolicy.STUDY;
                }
            }
        }
        for (AccessibilityNodeInfo n : matching(root,"Switch account")) {
            if (n.isVisibleToUser()) accountControls=true;
        }
        boolean other=false;
        for (AccessibilityNodeInfo link : matching(root,"View channel")) {
            if (!link.isVisibleToUser() || !accountControls) continue;
            AccessibilityNodeInfo group=link;
            for(int depth=0;depth<4 && group!=null && group.getParent()!=null;depth++,group=group.getParent()) {
                if(containsHandle(group,handle)) return ChannelPolicy.STUDY;
                for (AccessibilityNodeInfo n:matching(group,"@")) {
                    if (!n.isVisibleToUser()) continue;
                    if (ChannelPolicy.HANDLE.matcher(String.valueOf(n.getText())).find() ||
                        ChannelPolicy.HANDLE.matcher(String.valueOf(n.getContentDescription())).find()) other=true;
                }
            }
        }
        return other && accountControls ? ChannelPolicy.OTHER : ChannelPolicy.UNKNOWN;
    }
    private static String chromeService(AccessibilityNodeInfo root) {
        List<AccessibilityNodeInfo> nodes=root.findAccessibilityNodeInfosByViewId(CHROME+":id/url_bar");
        for(AccessibilityNodeInfo n:nodes) {
            if(n.getText()==null || n.isFocused() && n.isEditable()) continue;
            String raw=n.getText().toString().trim();
            if(raw.isEmpty() || raw.contains(" ")) continue;
            Uri uri=Uri.parse(raw.contains("://")?raw:"https://"+raw);
            if(!"http".equals(uri.getScheme()) && !"https".equals(uri.getScheme())) continue;
            String host=uri.getHost();
            if(host==null) continue;
            host=host.toLowerCase(Locale.ROOT);
            if(host.equals("youtu.be") || host.equals("youtube.com") || host.endsWith(".youtube.com")) return "youtube";
            if(host.equals("instagram.com") || host.endsWith(".instagram.com")) return "instagram";
        }
        return "";
    }
    private String classify(AccessibilityNodeInfo root, String pkg) {
        if(YT.equals(pkg)) return "youtube";
        if(IG.equals(pkg)) return "instagram";
        return CHROME.equals(pkg) ? chromeService(root) : "";
    }
    private int signInMessage(AccessibilityNodeInfo root,String handle) {
        for (AccessibilityNodeInfo n:root.findAccessibilityNodeInfosByViewId(YT+":id/message")) {
            String name=ChannelPolicy.signedInName(String.valueOf(n.getText()));
            if (name.isEmpty()) name=ChannelPolicy.signedInName(String.valueOf(n.getContentDescription()));
            if (name.isEmpty()) continue;
            return signedInChannel(name,handle);
        }
        return ChannelPolicy.UNKNOWN;
    }
    private int signedInChannel(String name,String handle) {
        if (ChannelPolicy.HANDLE.matcher(name).matches())
            return name.equalsIgnoreCase(handle) ? ChannelPolicy.STUDY : ChannelPolicy.OTHER;
        if (ChannelPolicy.studyName(name,handle)) return ChannelPolicy.STUDY;
        return ChannelPolicy.UNKNOWN;
    }
    private boolean shouldLimitYouTube(AccessibilityNodeInfo root) {
        String handle=Sync.prefs(this).getString("handle","").trim();
        if (navigateToStudy(root,handle)) return false;
        if (accountSheet(root) || accountPicker(root)) {
            rememberPicker(root,handle);
            return false;
        }
        choosingAccount=false;
        if (handle.isEmpty()) {
            channelPolicy.reset();
            return true;
        }
        int observed=headerChannel(root,handle);
        int signedIn=signInMessage(root,handle);
        if (observed==ChannelPolicy.STUDY) channelPolicy.header(handle,observed);
        else if (signedIn!=ChannelPolicy.UNKNOWN) channelPolicy.signIn(handle,signedIn);
        else channelPolicy.header(handle,observed);
        return channelPolicy.shouldLimit(handle);
    }
    private final String client=java.util.UUID.randomUUID().toString();
    private long sequence, renewAt;
    private String tracking="";
    private void suspendYouTube() {
        if ("youtube".equals(tracking)) pauseUsage();
        if ("youtube".equals(target)) hideTimer();
        if ("youtube".equals(blockingService)) cancelCurtain();
    }
    private void pauseUsage() {
        if(tracking.isEmpty()) return;
        final String service=tracking;
        final long seq=++sequence;
        tracking="";
        cache.remove(service);
        io.execute(() -> {
            try { Sync.request(this,service,"pause",client,seq); }
            catch(Exception ignored) { /* The server expires a disconnected client. */ }
        });
    }
    private AccessibilityNodeInfo foregroundRoot() {
        AccessibilityNodeInfo root=getRootInActiveWindow();
        if (root!=null && !(timer!=null && getPackageName().contentEquals(String.valueOf(root.getPackageName())))) return root;
        for (android.view.accessibility.AccessibilityWindowInfo window:getWindows()) {
            if (window.getType()==android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION &&
                (window.isActive() || window.isFocused())) return window.getRoot();
        }
        return root;
    }
    private void inspect() {
        trees.clear();
        inspecting=false;
        if(destroyed) return;
        main.removeCallbacks(wake);
        AccessibilityNodeInfo root=foregroundRoot();
        if(root==null || !((PowerManager)getSystemService(POWER_SERVICE)).isInteractive()) {
            choosingAccount=false;
            target=""; pauseUsage(); hideTimer(); cancelCurtain();
            if (root==null && ((PowerManager)getSystemService(POWER_SERVICE)).isInteractive()) main.postDelayed(wake,1000);
            return;
        }
        String pkg=String.valueOf(root.getPackageName());
        target=classify(root,pkg);
        long now=SystemClock.elapsedRealtime();
        if (!YT.equals(pkg)) {
            choosingAccount=false;
        } else if (!shouldLimitYouTube(root)) {
            pauseUsage();
            hideTimer();
            cancelCurtain();
            return;
        }
        if (!tracking.equals(target)) pauseUsage();
        if(target.isEmpty()) { hideTimer(); cancelCurtain(); return; }
        if(curtain!=null && (!blockingService.equals(target) || !blockingPackage.equals(pkg))) cancelCurtain();
        if(curtain!=null) return;
        Lease lease=cache.get(target);
        if (lease!=null && now<lease.until) {
            if (!lease.allowed) { block(root,pkg,lease.label); return; }
            if (lease.stopped) hideTimer();
            else showTimer(lease.until);
            main.postDelayed(wake,lease.nextCheckDelay(now,renewAt));
            if (now<renewAt) return;
        } else {
            hideTimer();
        }
        if(pending) return;
        pending=true;
        final String service=target;
        tracking=service;
        final long seq=++sequence;
        io.execute(() -> {
            long start=SystemClock.elapsedRealtime();
            Lease next;
            try {
                JSONObject r=Sync.request(this,service,"open",client,seq);
                String mode = r.getString("mode");
                if ("stopped".equals(mode)) {
                    next = new Lease(SystemClock.elapsedRealtime()+5000,true,"",true);
                } else {
                    boolean active = "active".equals(mode);
                    long duration = Math.max(0,r.getLong("until")-r.getLong("now"));
                    next = new Lease(start+(active ? duration : Math.min(5000,duration)),active,
                        "daily-limit".equals(mode) ? "All four sessions used today." : "Your 20-minute session is over.");
                }
            } catch(Exception e) {
                long failedAt=SystemClock.elapsedRealtime();
                // A failed heartbeat does not revoke time already granted by the Worker.
                next=lease!=null && lease.allowed && failedAt<lease.until ? lease :
                    new Lease(failedAt+5000,false,"Check your sync connection");
            }
            final Lease result=next;
            main.post(() -> { if(!destroyed) { pending=false;
                if (seq==sequence) {
                    cache.put(service,result);
                    renewAt=result==lease ? SystemClock.elapsedRealtime()+5000 : start+5000;
                }
                schedule(); } });
        });
    }
    private void block(AccessibilityNodeInfo root,String pkg,String label) {
        if(curtain!=null) return;
        hideTimer();
        blockingPackage=pkg; blockingService=target;
        boolean animate=ValueAnimator.areAnimatorsEnabled();
        curtain=new Curtain(this,label,animate,finish);
        WindowManager.LayoutParams lp=new WindowManager.LayoutParams(-1,-1,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT);
        lp.gravity=Gravity.TOP | Gravity.START;
        ((WindowManager)getSystemService(WINDOW_SERVICE)).addView(curtain,lp);

    }
    private void finishBlock() {
        AccessibilityNodeInfo root=foregroundRoot();
        trees.clear();
        boolean same=root!=null && blockingPackage.contentEquals(String.valueOf(root.getPackageName())) &&
            blockingService.equals(classify(root,blockingPackage)) &&
            (!YT.equals(blockingPackage) || shouldLimitYouTube(root));
        boolean browser=CHROME.equals(blockingPackage);
        cancelCurtain();
        if(same) performGlobalAction(browser?GLOBAL_ACTION_BACK:GLOBAL_ACTION_HOME);
        main.postDelayed(wake,500);
    }
    private void cancelCurtain() {
        main.removeCallbacks(finish);
        if(curtain!=null) {
            ((WindowManager)getSystemService(WINDOW_SERVICE)).removeViewImmediate(curtain);
            curtain=null;
        }
    }
    @Override public void onInterrupt() { pauseUsage(); hideTimer(); cancelCurtain(); }
    @Override public void onDestroy() {
        connected=false; destroyed=true; pauseUsage(); hideTimer(); cancelCurtain(); main.removeCallbacksAndMessages(null); io.shutdown(); super.onDestroy();
    }
}
