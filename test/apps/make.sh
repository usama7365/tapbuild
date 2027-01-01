#!/usr/bin/env bash
# Makes a new app, as a user would have it: make.sh <expo|bare|workspace|password> <version> <folder>
set -euo pipefail
kind=$1 version=$2 folder=$3
case $kind in
  expo) npx -y create-expo-app@latest "$folder" --template "default@sdk-$version" --yes --no-install ;;
  workspace)
    mkdir -p "$folder/apps"
    (cd "$folder/apps" && npx -y create-expo-app@latest my-app --template "default@sdk-$version" --yes --no-install && rm -rf my-app/.git && mv my-app "my app")
    printf 'packages:\n  - "apps/*"\n' > "$folder/pnpm-workspace.yaml"
    echo '{ "name": "top", "private": true, "packageManager": "pnpm@10.12.1" }' > "$folder/package.json"
    ;;
  bare | password)
    npx -y @react-native-community/cli@latest init Acme --version "$version" --directory "$folder" --skip-install --skip-git-init --pm npm
    if [ "$kind" = password ]; then
      # Like many real projects: the release key and its password exist only on one computer.
      python3 - "$folder/android/app/build.gradle" <<'P'
import sys
file = sys.argv[1]
text = open(file).read()
text = text.replace("signingConfigs {", """signingConfigs {
        release {
            storeFile file('upload.keystore')
            storePassword System.getenv('UPLOAD_PASSWORD')
            keyAlias 'upload'
            keyPassword System.getenv('UPLOAD_PASSWORD')
        }""", 1)
before, after = text.split("buildTypes {", 1)
head, release = after.split("release {", 1)
text = before + "buildTypes {" + head + "release {" + release.replace("signingConfigs.debug", "signingConfigs.release", 1)
assert "signingConfig signingConfigs.release" in text
open(file, "w").write(text)
P
    fi
    ;;
esac
cd "$folder"
if [ "$kind" = workspace ]; then corepack enable && pnpm install --lockfile-only; else npm install --package-lock-only --no-audit --no-fund; fi
git add -A .
