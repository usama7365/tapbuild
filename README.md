# TapBuild

[![CI](https://github.com/usama7365/tapbuild/actions/workflows/ci.yml/badge.svg)](https://github.com/usama7365/tapbuild/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/tapbuild)](https://www.npmjs.com/package/tapbuild)
[![GitHub Marketplace](https://img.shields.io/badge/GitHub-Marketplace-2088ff)](https://github.com/marketplace/actions/tapbuild-android-previews)
![No dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![MIT](https://img.shields.io/badge/license-MIT-lightgrey)](https://github.com/usama7365/tapbuild/blob/main/LICENSE)

**Every pull request of your React Native or Expo app gets a link that installs it on an Android phone.**

![Three steps: npx tapbuild init adds two workflow files, a pull request gets a comment with an install link, QR code and app size, and a failed build gets a comment with the lines that explain the error](https://raw.githubusercontent.com/usama7365/tapbuild/main/docs/demo.gif)

It builds in your own GitHub Actions. There is no server, no Expo account, and nothing to pay us for.

**See it live** in [tapbuild-example](https://github.com/usama7365/tapbuild-example), an Expo app that uses TapBuild:
[a build that works](https://github.com/usama7365/tapbuild-example/pull/1) and
[a build that fails](https://github.com/usama7365/tapbuild-example/pull/2).

## Setup

In your project folder, on Windows, macOS or Linux:

```text
$ npx tapbuild init
Found     Expo app "acme", com.acme.app, npm
Created   .github/workflows/tapbuild.yml
Created   .github/workflows/tapbuild-comment.yml

Commit both files to your main branch. The next pull request gets a build.
```

Works with Expo (with or without an `android` folder) and plain React Native, with npm, yarn, pnpm and bun.
The versions of yarn, pnpm and bun come from `packageManager` in your `package.json`.
You do not need Android Studio or the Android SDK on your computer.

Its build was tried, without changes to their code, on [BlueWallet](https://github.com/BlueWallet/BlueWallet) (React Native,
npm), [Obytes' template](https://github.com/obytes/react-native-template-obytes) (Expo, bun) and
[Joplin](https://github.com/laurent22/joplin) (monorepo, yarn) in January 2027. Their makers have nothing to do with TapBuild.

**The files must be on your main branch first.** GitHub only runs the comment workflow from there, so the pull
request that adds them gets a build but no comment.

**App in a subfolder?** `npx tapbuild init --path apps/mobile`

**Something not working?** `npx tapbuild doctor`

## What you get

- **An APK that installs with one tap.** It contains the JavaScript, so it runs without a development server.
- **One comment per pull request**, updated with each commit. It has the link, a QR code, the size compared with
  your main branch, and what Google Play would refuse, found by [willitship](https://github.com/usama7365/willitship).
- **The reason when a build fails**: the lines with the error, not 1,000 lines of Gradle output.
- **Updates in place.** All previews have the same key, so a new one installs over the last one.
  Only if it has a lower `versionCode`, for example from an older branch, remove the last one first.

## Settings

They are in `.github/workflows/tapbuild.yml`. There is no other configuration file.

```yaml
- uses: usama7365/tapbuild@v1
  with:
    path: apps/mobile        # folder of the app
    variant: stagingRelease  # if you have product flavors. Default: release
    node-version: 22         # default: 24
    java-version: 21         # default: 17
    architecture: x86_64     # for an emulator. Default: arm64-v8a, for phones
```

## Is it safe?

The build runs code from pull requests, so it gets nothing worth stealing: it can only read the repository, and no
secrets are passed to it. A second workflow writes the comment. It never checks out or runs code from the pull
request, and treats everything the build left behind as untrusted text. This is the split that
[GitHub recommends](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/).

If a pull request comes from a fork, the comment says so. Look at the code before you install such an app.

Previews are signed with your project's debug key, or with a
[public test key](keys/preview.p12) if there is none. They are for testing and cannot be published.

## What it costs

GitHub Actions is free for public repositories. Private ones have free minutes each month, and after that Linux costs
$0.006 a minute (January 2027).

| | First build | With a filled cache |
| --- | --- | --- |
| Expo's sample app, public repository | 11 to 13 min | 6 min |
| Expo's sample app, private repository | 21 to 25 min | 10 to 13 min |
| New React Native app, private repository | 5 to 7 min | |

GitHub's free machines are smaller for private repositories. Your main branch fills the
cache, which takes about 1.5 GB of the 10 GB that GitHub gives each repository.

## Good to know

- **You must be signed in to GitHub on the phone** to open the link. For a private repository, you also need access to it.
- Android asks you to allow installs from your browser the first time. Play Protect may show a warning.
- **A preview does not install next to the version from Google Play.** It has the same app id but another key, so
  remove the store version first.
- Apps that need a secret to build cannot be previewed.
- The link works for 7 days.
- To make room for large apps, the action deletes .NET, Swift, Haskell, Julia and CodeQL from GitHub's machine before it
  builds. If you need one of them, do that in another job. On your own runners it deletes nothing.
- GitHub builds your pull request merged into the main branch. If there are conflicts, there is no build.

## Or use something else

| | Builds on | Link on pull requests | iOS | Uploads to stores |
| --- | --- | --- | --- | --- |
| **TapBuild** | your GitHub Actions | yes | no | not yet |
| [EAS](https://expo.dev/eas) | Expo's servers | yes, with a [workflow job](https://docs.expo.dev/eas/workflows/pre-packaged-jobs/) | yes | yes |
| [ShipDeck](https://github.com/Khalidabdi1/ShipDeck), [leas](https://github.com/adjah-l/leas) | your computer or GitHub Actions | not in their README (January 2027) | yes | yes |

The others do far more. TapBuild is for when you want this one thing, in your own repository.

Next: signed release builds, then uploads to Google Play.
[Tell me what you need](https://github.com/usama7365/tapbuild/issues).

## License

MIT
