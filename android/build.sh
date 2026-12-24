#!/bin/sh
# 사용: sh build.sh  (서명하려면 GAME_KEY=키스토어 경로, GAME_KEY_PASS=비밀번호 파일 경로)
set -eu
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$HOME/android-tools/jdk21/jdk-21.0.13.1+2/Contents/Home}" ANDROID_HOME="${ANDROID_HOME:-$HOME/android-tools/sdk}"
"$HOME/android-tools/gradle/gradle-9.8.2/bin/gradle" assembleRelease bundleRelease lintRelease
