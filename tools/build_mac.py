"""Build a local Safari extension host with the macOS command-line tools."""
import argparse
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--sign", metavar="IDENTITY", help="Apple Development or Developer ID Application certificate name or SHA-1")
args = parser.parse_args()
identity = "-"
output = root / "build/safari-dev"
if args.sign is not None:
    identities = subprocess.check_output(["security", "find-identity", "-v", "-p", "codesigning"], text=True)
    matches = [
        fingerprint for fingerprint, name in re.findall(r'^\s*\d+\) ([0-9A-Fa-f]{40}) "([^"]+)"', identities, re.MULTILINE)
        if name.startswith(("Apple Development:", "Developer ID Application:"))
        and (args.sign == name or args.sign.upper() == fingerprint.upper())
    ]
    if len(matches) != 1:
        parser.error("Specify one valid Apple signing identity from 'security find-identity -v -p codesigning'.")
    identity = matches[0]
    output = root / "build/safari"

# Sign and verify a fresh bundle before touching an existing build.
output.mkdir(parents=True, exist_ok=True)
staging = tempfile.TemporaryDirectory(dir=output)
app = Path(staging.name) / "ScrollBreak.app"
ext = app / "Contents/PlugIns/ScrollBreak.appex"
for bundle, ident, executable, kind in [
    (app, "personal.scrollbreak.mac", "ScrollBreak", "APPL"),
    (ext, "personal.scrollbreak.mac.extension", "ScrollBreakExtension", "XPC!"),
]:
    info = dict(CFBundleIdentifier=ident, CFBundleName="ScrollBreak", CFBundleDisplayName="ScrollBreak",
                CFBundleExecutable=executable, CFBundlePackageType=kind,
                CFBundleVersion="15", CFBundleShortVersionString="1.13", LSMinimumSystemVersion="14.0",
                CFBundleInfoDictionaryVersion="6.0")
    if bundle == ext:
        info["NSExtension"] = {"NSExtensionPointIdentifier": "com.apple.Safari.web-extension",
                               "NSExtensionPrincipalClass": "ScrollBreakHandler"}
    (bundle / "Contents/MacOS").mkdir(parents=True, exist_ok=True)
    (bundle / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
shutil.copytree(root / "browser", ext / "Contents/Resources", dirs_exist_ok=True)
with tempfile.TemporaryDirectory() as temp:
    temp = Path(temp)
    for bundle, executable, source, flags in [
        (app, "ScrollBreak", "Launcher.m", ["-framework", "Cocoa", "-framework", "SafariServices"]),
        (ext, "ScrollBreakExtension", "Handler.m", ["-framework", "Foundation", "-fapplication-extension", "-Wl,-e,_NSExtensionMain"]),
    ]:
        subprocess.run(["xcrun", "clang", "-mmacosx-version-min=14.0",
                        "-fobjc-arc", "-fblocks", "-fmodules-cache-path=" + str(temp / "modules"),
                        str(root / "mac" / source), *flags, "-o", str(bundle / "Contents/MacOS" / executable)], check=True)
    policy = temp / "entitlements.plist"
    for bundle in [ext, app]:
        entitlements = {"com.apple.security.app-sandbox": True}
        if bundle == ext:
            entitlements["com.apple.security.network.client"] = True
        policy.write_bytes(plistlib.dumps(entitlements))
        subprocess.run(["codesign", "--force", "--sign", identity, "--entitlements", str(policy), str(bundle)], check=True)
subprocess.run(["codesign", "--verify", "--strict", "--deep", str(app)], check=True)
if args.sign is not None:
    for bundle in (ext, app):
        subprocess.run(["codesign", "--verify", "--strict", "-R", "anchor apple generic", str(bundle)], check=True)
destination = output / app.name
previous = Path(staging.name) / "previous.app"
if destination.exists():
    destination.rename(previous)
try:
    app.rename(destination)
except OSError:
    if previous.exists():
        previous.rename(destination)
    raise
staging.cleanup()
print(destination)
