package personal.scrollbreak;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import java.util.concurrent.ThreadLocalRandom;

final class Actor {
    private static final String[] NAMES = {"Naruto", "Luffy", "Ichigo", "Deku", "Asta"};
    private static final int[][] PARTS = {
        {R.drawable.naruto_farleg, R.drawable.naruto_leg, R.drawable.naruto_body, R.drawable.naruto_arm},
        {R.drawable.luffy_farleg, R.drawable.luffy_leg, R.drawable.luffy_body, R.drawable.luffy_arm},
        {R.drawable.ichigo_farleg, R.drawable.ichigo_leg, R.drawable.ichigo_body, R.drawable.ichigo_arm},
        {R.drawable.deku_farleg, R.drawable.deku_leg, R.drawable.deku_body, R.drawable.deku_arm},
        {R.drawable.asta_farleg, R.drawable.asta_leg, R.drawable.asta_body, R.drawable.asta_arm}
    };
    private final Drawable[] layers = new Drawable[4];
    final String name;

    Actor(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("roster", Context.MODE_PRIVATE);
        int all = (1 << NAMES.length) - 1;
        int remaining = prefs.getInt("remaining", 0) & all;
        if (remaining == 0) remaining = all;
        int eligible = remaining;
        if (remaining == all) eligible &= ~prefs.getInt("lastBit", 0);
        int skip = ThreadLocalRandom.current().nextInt(Integer.bitCount(eligible));
        while (skip-- > 0) eligible &= eligible - 1;
        int bit = Integer.lowestOneBit(eligible);
        int id = Integer.numberOfTrailingZeros(bit);
        prefs.edit().putInt("remaining", remaining ^ bit).putInt("lastBit", bit).apply();
        name = NAMES[id];
        for (int i = 0; i < layers.length; i++) {
            layers[i] = context.getDrawable(PARTS[id][i]).mutate();
            layers[i].setBounds(0, 0, 80, 80);
        }
    }
    void draw(Canvas canvas, float step, float reach) {
        for (int i = 0; i < layers.length; i++) {
            canvas.save();
            if (i == 0) canvas.translate(-step * 4, 0);
            if (i == 1) canvas.translate(step * 4, 0);
            if (i == 3) canvas.translate(-reach * 12, 0);
            layers[i].draw(canvas);
            canvas.restore();
        }
    }
}
