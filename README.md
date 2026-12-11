# ScrollBreak

ScrollBreak gives YouTube and Instagram four 20-minute sessions each per day, with a one-hour break after each session. A timer appears during active use. When you leave the last active tab or app, the clock pauses. Opening the same service on another paired device resumes the balance. Overlapping use counts once. An abrupt exit can give back a few seconds since the last five-second activity signal.

You can exempt one signed-in YouTube Study account. Chrome and Safari identify the viewer locally. On Android the native YouTube app uses the account information it exposes through accessibility. Instagram has its own timer.

## Set up sync

Deploy one Worker per person who needs independent limits. Devices paired to the same Worker and key share their balances. You need a Cloudflare account with Workers and SQLite-backed Durable Objects available, and Node.js 22 or newer.

1. From the project directory, run the following commands.

   ```sh
   cd sync
   cp wrangler.example.toml wrangler.toml
   npx wrangler@4 login
   ```

2. In your local `wrangler.toml`, choose an unused Worker name in your Cloudflare account. Set `TIME_ZONE` to the IANA time zone for your daily reset, such as `Europe/London`, or keep UTC. All paired devices follow this zone. An active session or break carries across midnight.

3. Deploy, generate a random pairing key, and enter it at Wrangler’s secret prompt. Save the key in your password manager. Copy the HTTPS `workers.dev` address from the deployment output.

   ```sh
   npx wrangler@4 deploy
   openssl rand -hex 32
   npx wrangler@4 secret put PAIR_KEY
   ```

The Worker stores service names, timing, counts, and temporary activity IDs. The browser stores its pairing and a hash of the Study channel locally. The Android app stores its pairing and Study handle in private app preferences. The client sends service activity to the Worker you enter. Treat the pairing key as a secret because it grants access to that Worker’s session balances.

## Chrome

Open `chrome://extensions` in the profile you want to use. Enable **Developer mode**, select **Load unpacked**, and choose the `browser` directory. Open the ScrollBreak toolbar button, enter your Worker address and key, and select **Save and check connection**. Repeat in each Chrome profile you want to manage.

For the optional exemption, switch to your Study channel on YouTube, open `https://www.youtube.com/account`, and select **Mark current YouTube profile as Study** in the extension. Use **Clear study exemption** to remove it. Reload any YouTube or Instagram tabs that were open during installation.

## Safari on Mac

Choose one of these installations per Safari profile.

- **Userscripts extension.** Enable Userscripts in Safari, choose its scripts directory, and copy `userscripts/ScrollBreak.user.js` into it. Grant Userscripts access to YouTube and Instagram in your chosen Safari profile. Open `https://www.youtube.com/account#scrollbreak-setup` and enter your own Worker address and key. Approve access to your Worker if prompted. While signed into your Study channel, choose the option to mark it as Study. Reopen the same setup page to change pairing or register another Study channel.
- **Native Safari web extension.** On macOS 14 or newer with the Apple command-line tools, run `security find-identity -v -p codesigning` to find your own Apple Development or Developer ID Application signing identity. Run `python3 tools/build_mac.py --sign FINGERPRINT`, substituting your identity’s fingerprint. Copy `build/safari/ScrollBreak.app` into Applications, open it once, and enable ScrollBreak under Safari’s extension settings and in each desired profile. Pair and mark Study using the toolbar as in Chrome. Without a signing identity, `python3 tools/build_mac.py` creates an ad hoc build for temporary development use.

## Android phone

Use Android 9 or newer. Open `android/` in Android Studio, install SDK Platform 35 and the requested Build Tools, select your connected phone, and click **Run**. Alternatively, on macOS, run `./tools/build_phone.command` to build a debug APK. The helper supports `ANDROID_HOME` and `JAVA_HOME`. With USB debugging enabled and a single authorized device connected, install the local build with:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

1. Open ScrollBreak. Enter your Worker address and pairing key and select **Save pairing**. Select **Refresh limits** to check the connection.
2. Select **Open accessibility settings** and enable ScrollBreak. Android may ask you to allow restricted settings for a sideloaded build. The service uses accessibility to recognize the foreground app, read YouTube account controls and show the timer.
3. To exempt a native YouTube account, sign into it in YouTube first. In ScrollBreak, enter its **YouTube handle**, save it, and choose **Switch to Study account**. The button opens the installed YouTube app. Account recognition uses English controls and depends on the YouTube version. If the picker cannot identify the channel, select the account manually. Study and unidentified channels stay open without a countdown. A confirmed different account resumes its timer. Android Chrome uses site-level limits.

## Check your installation

Open Instagram in a paired browser, close it, wait ten seconds and reopen it on the phone. The remaining time should resume near the value before closing. In native YouTube, switch to Study, visit Home and Shorts, then manually select your regular account. Check that only the regular account has a timer during an active session.

Run the browser and Worker tests with Node.js 24 or newer:

```sh
node --test tests/*.test.mjs
```
