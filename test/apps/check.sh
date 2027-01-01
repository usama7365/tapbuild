#!/usr/bin/env bash
# Checks an APK: check.sh <apk> <architecture> [open]. "open" also starts it in the running emulator.
set -euo pipefail
apk=$1 architecture=$2
tools=$(ls -d "$ANDROID_HOME"/build-tools/3[5-9]* | tail -1)
"$tools/apksigner" verify --print-certs "$apk"
info=$("$tools/aapt2" dump badging "$apk")
grep -E "^package|targetSdk|native-code" <<< "$info"
if grep -q "testOnly" <<< "$info"; then echo "This APK is testOnly: phones refuse it."; exit 1; fi
[ "$(grep native-code <<< "$info")" = "native-code: '$architecture'" ]
[ "${3:-}" = open ] || exit 0
id=$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" <<< "$info")
adb install "$apk"
adb shell monkey -p "$id" -c android.intent.category.LAUNCHER 1
sleep 20
adb exec-out screencap -p > screen.png
adb logcat -d -s ReactNativeJS AndroidRuntime:E | tail -20
adb shell pidof "$id"
