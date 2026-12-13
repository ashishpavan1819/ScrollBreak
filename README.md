# ScrollBreak

ScrollBreak gives YouTube and Instagram four 20-minute sessions each per day, with a one-hour break after each session. A timer appears during active use. When you leave the last active tab or app, the clock pauses. Opening the same service on another paired device resumes the balance. Overlapping use counts once. An abrupt exit can give back a few seconds since the last five-second activity signal.

You can exempt one signed-in YouTube Study account. Chrome and Safari identify the viewer locally. On Android the native YouTube app uses the account information it exposes through accessibility. Instagram has its own timer.

For a longer video, choose **Stop timer** for YouTube or Instagram. Viewing that service is unlimited on paired devices until you choose **Start timer**. Stop saves the current session balance. Start resumes normal limits on the next active visit. Existing breaks keep their deadlines and daily resets still apply. Open the toolbar popup in Chrome or the native Safari extension, the [ScrollBreak setup page](https://www.youtube.com/account#scrollbreak-setup) in Safari Userscripts, or **Shared sessions** in the Android app. Deploy the updated Worker and update each client before using these controls.

![ScrollBreak character roster](docs/assets/characters.png)

## Set up sync

Deploy one Worker per person who needs independent limits. Devices paired to the same Worker and key share their balances. You need a Cloudflare account with Workers and SQLite-backed Durable Objects available, and Node.js 22 or newer.

1. From the project directory, run the following commands.

   ```sh
   cd sync
   cp wrangler.example.toml wrangler.toml
   npx wrangler@4 login
   ```

2. In your local `wrangler.toml`, choose an unused Worker name in your Cloudflare account. Set `TIME_ZONE` to the IANA time zone for your daily reset, such as `Europe/London`, or keep UTC. For midnight in India use `Asia/Kolkata`. All paired devices follow this zone. At midnight each service clears its timers and restores four starts. A session active through midnight keeps its remaining time, including if paused afterward. Its reset takes effect after the session finishes and its full one-hour break ends. A break already running at midnight keeps its original deadline. A session paused before midnight is cleared. The next open after a reset uses the first of four fresh 20-minute sessions.

3. Deploy, generate a random pairing key, and enter it at Wrangler’s secret prompt. Save the key in your password manager. Copy the HTTPS `workers.dev` address from the deployment output.

   ```sh
   npx wrangler@4 deploy
   openssl rand -hex 32
   npx wrangler@4 secret put PAIR_KEY
   ```

## Privacy and upgrading to 1.12

All clients POST to the same HTTPS path, `/v3/sync`. Both directions use AES-256-GCM with a fresh nonce, a direction-specific authentication tag context and a padded 720-character envelope. The client binds the response to its request. The Worker accepts requests within two minutes of its clock. Use automatic date and time on each device. A random 32-byte pairing key, entered as 64 hex characters, stays with the paired clients and the Worker. It is never an HTTP header or payload field.

The decrypted request contains the service (YouTube or Instagram), action and timestamp. Activity changes also include a random client ID and sequence number. The Worker needs those fields to deduplicate overlapping activity and return the remaining balance. URLs, titles, Google accounts, Study handles, accessibility text and device serial numbers stay on the device. The browser shows the timer in the page, so the page and its inspector can see that displayed value. The network provider can observe the destination, timing and volume of traffic. Cloudflare receives connection metadata including the client IP. The Worker decrypts the timing data. A person with debugging control over a paired device can inspect the running client.

Chrome and the native Safari extension import a non-exportable Web Crypto key in extension-owned IndexedDB. Android imports the key into Android Keystore. These clients migrate an existing valid saved key when they next sync. The standalone Safari userscript uses the Userscripts manager’s per-script storage and trusts that manager with the key. Keep all devices that share a key under the same person's control. Give independent testers a separate Worker and key.

For an existing installation, deploy to the **same Worker** with its existing Durable Object binding and timezone, then update all paired clients together. Versions through 1.11 use a different protocol and will need the client update to sync. An existing randomly generated 64-hex key works. To replace a weaker or previously exposed key, generate a new one using the command above, set `PAIR_KEY` using Wrangler, and pair each client again. On first upgrade from the personal Safari userscript, open `https://www.youtube.com/account#scrollbreak-setup` and enter your Worker address and key.

## Chrome

Open `chrome://extensions` in the profile you want to use. Enable **Developer mode**, select **Load unpacked**, and choose the `browser` directory. Open the ScrollBreak toolbar button, enter your Worker address and key, and select **Save and check connection**. Repeat in each Chrome profile you want to manage.

For the optional exemption, switch to your Study channel on YouTube, open `https://www.youtube.com/account`, and select **Mark current YouTube profile as Study** in the extension. Use **Clear study exemption** to remove it. Reload any YouTube or Instagram tabs that were open during installation.

## Safari on Mac

Choose one of these installations per Safari profile.

**Persistent installation with the App Store Userscripts extension**

1. Open Userscripts and select its scripts directory. Copy `userscripts/ScrollBreak.user.js` there. For updates, replace the file of the same name in that directory.
2. In Safari → Settings → Profiles, select the profile you use for YouTube and Instagram. Under Extensions, enable **Userscripts**. If you previously loaded ScrollBreak through **Add Temporary Extension**, turn off that temporary copy in the profile. Safari removes temporary extensions after 24 hours or when you quit. With this installation, Safari lists **Userscripts** and its toolbar menu lists **ScrollBreak**.
3. Open YouTube in that profile and click the Userscripts toolbar button. If prompted, choose **Always Allow on This Website**. Repeat on Instagram. A one-day website permission expires even when Userscripts remains installed.
4. Open [ScrollBreak setup](https://www.youtube.com/account#scrollbreak-setup) while signed into your Study channel. Pair with your Worker if needed and approve access to its address if prompted. Click **Exempt this signed-in account as Study** and confirm. The panel displays **Study channel saved.**
5. Quit Safari and reopen the same profile. On YouTube and Instagram, open the Userscripts toolbar menu and confirm ScrollBreak is still listed and enabled. During an active session the countdown should appear on Instagram and on a non-Study YouTube account. Switching to Study on YouTube should hide the countdown and pause YouTube usage.

- **Native Safari web extension.** On macOS 14 or newer with the Apple command-line tools, run `security find-identity -v -p codesigning` to find your own Apple Development or Developer ID Application signing identity. Run `python3 tools/build_mac.py --sign FINGERPRINT`, substituting your identity’s fingerprint. Copy `build/safari/ScrollBreak.app` into Applications, open it once, and enable ScrollBreak under Safari’s extension settings and in each desired profile. Pair and mark Study using the toolbar as in Chrome. Without a signing identity, `python3 tools/build_mac.py` writes the temporary development build to `build/safari-dev/ScrollBreak.app`.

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
