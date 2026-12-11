#!/bin/zsh
# Build using the Android SDK installed by Android Studio.
set -eu
cd "${0:A:h}/../android"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [[ -z "${JAVA_HOME:-}" ]]; then
  if [[ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]]; then
    export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
  else
    export JAVA_HOME="$(/usr/libexec/java_home -v 17 2>/dev/null || /usr/libexec/java_home -v 21)"
  fi
fi
if [[ ! -f "$ANDROID_HOME/platforms/android-35/android.jar" ]]; then
  print -u2 'Install Android Studio, then select Android SDK Platform 35 and Build-Tools 35 in SDK Manager. Run this file again.'
  exit 1
fi
export PATH="$JAVA_HOME/bin:$PATH"
cache_dir="${XDG_CACHE_HOME:-$HOME/Library/Caches}/ScrollBreak"
mkdir -p "$cache_dir"
if [[ ! -x "$cache_dir/gradle-8.9/bin/gradle" ]]; then
  build_temp=$(mktemp -d)
  trap 'rm -rf "$build_temp"' EXIT
  base_url=https://services.gradle.org/distributions/gradle-8.9-bin.zip
  curl --fail --location "$base_url" -o "$build_temp/gradle.zip"
  checksum=$(curl --fail --silent --show-error --location "$base_url.sha256")
  echo "$checksum  $build_temp/gradle.zip" | shasum -a 256 -c -
  unzip -q "$build_temp/gradle.zip" -d "$cache_dir"
fi
"$cache_dir/gradle-8.9/bin/gradle" --no-daemon :app:assembleDebug
open -R app/build/outputs/apk/debug/app-debug.apk
