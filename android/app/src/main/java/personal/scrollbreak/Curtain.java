package personal.scrollbreak;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.SystemClock;
import android.view.View;

final class Curtain extends View {
    private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float dp;
    private final Actor actor;
    private final String caption;
    private final String warning;
    private final Runnable close;
    private final int walk;
    private static final int HOLD = 2400, PRESS = 480;
    private long start;
    private boolean completed;
    Curtain(Context context, String warning, boolean motion, Runnable close) {
        super(context);
        dp = getResources().getDisplayMetrics().density;
        actor = new Actor(context);
        caption = actor.name + " · Closing this session.";
        this.warning = warning;
        this.close = close;
        walk = motion ? 1650 : 0;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }
    private void box(Canvas c,int color,float x,float y,float w,float h,float radius) {
        pen.setColor(color); c.drawRoundRect(x,y,x+w,y+h,radius,radius,pen);
    }
    @Override protected void onDraw(Canvas c) {
        long now = SystemClock.uptimeMillis();
        if(start == 0) start = now;
        long elapsed = now-start;
        float progress = walk==0 ? 1 : Math.min(1f,(float)elapsed/walk);
        float reach = Math.min(1, Math.max(0,(elapsed-walk-HOLD)/(PRESS/2f)));
        float w=getWidth()/dp, h=getHeight()/dp, target=w*.55f, y=h*.45f;
        c.drawColor(Color.argb(225,16,38,32));
        c.save(); c.scale(dp,dp);
        int dark=0xff152b26;
        c.save(); c.translate(target,y);
        if(reach==1) c.scale(.84f,.84f);
        box(c,reach==1?0xffd78d42:0xffffbf75,-21,-21,42,42,14);
        pen.setColor(dark); pen.setStrokeWidth(3); pen.setStrokeCap(Paint.Cap.ROUND);
        c.drawLine(-6,-6,6,6,pen); c.drawLine(6,-6,-6,6,pen); c.restore();
        float stride=(float)Math.sin(progress*Math.PI*12);
        c.save(); c.translate((w+4)*(1-progress)+(target+14)*progress,y-40-Math.abs(stride)*3);
        actor.draw(c,stride,reach); c.restore();
        if(elapsed>=walk) {
            pen.setColor(Color.WHITE); pen.setTextAlign(Paint.Align.CENTER); pen.setFakeBoldText(true);
            pen.setTextSize(20); float span=pen.measureText(warning);
            if(span>w-20) pen.setTextSize(20*(w-20)/span);
            c.drawText(warning,w/2,y+62,pen);
            pen.setFakeBoldText(false); pen.setTextSize(14); c.drawText(caption,w/2,y+85,pen);
        }
        c.restore();
        if(elapsed>=walk+HOLD+PRESS) {
            if(!completed) { completed=true; post(close); }
        } else if(elapsed>=walk && elapsed<walk+HOLD) postInvalidateDelayed(walk+HOLD-elapsed);
        else postInvalidateOnAnimation();
    }
    @Override protected void onDetachedFromWindow() {
        removeCallbacks(close); super.onDetachedFromWindow();
    }
}
