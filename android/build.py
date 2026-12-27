"""Builds android/shadowing.apk from the page files and the code in this folder.

Needs a JDK (17 or newer) and the Android SDK, by default in %LOCALAPPDATA%\\Android.
JAVA_HOME and ANDROID_HOME override that. Uses no Gradle and no libraries.

signing.jks is made on the first build. Keep it: Android only installs an update
over the old app when both are signed with the same key.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAGES = ["index.html", "style.css", "app.js"]
TOOLS = Path(os.environ.get("LOCALAPPDATA", "")) / "Android"
JDK = Path(os.environ.get("JAVA_HOME") or TOOLS / "jdk-17") / "bin"
SDK = Path(os.environ.get("ANDROID_HOME") or TOOLS / "Sdk")
BUILD = SDK / "build-tools" / "35.0.0"
PLATFORM = SDK / "platforms" / "android-35" / "android.jar"
PASSWORD = "shadowing"


def run(*command):
    done = subprocess.run([str(c) for c in command], capture_output=True, text=True, errors="replace")
    if done.returncode:
        sys.exit(f"{Path(str(command[0])).name} failed:\n{done.stdout}{done.stderr}")


def java(jar, *args):
    return [JDK / "java", "-cp", BUILD / "lib" / jar, *args]


def main():
    options = argparse.ArgumentParser(description="Build the Android app")
    options.add_argument("--debug", action="store_true", help="allow inspecting the page from a computer")
    options.add_argument("--out", type=Path, default=HERE / "shadowing.apk")
    args = options.parse_args()
    for needed in (JDK, BUILD, PLATFORM):
        if not needed.exists():
            sys.exit(f"Missing: {needed}")

    key = HERE / "signing.jks"
    if not key.exists():
        run(JDK / "keytool", "-genkeypair", "-keystore", key, "-storepass", PASSWORD, "-alias", "app",
            "-keyalg", "RSA", "-keysize", "3072", "-validity", "20000", "-dname", "CN=Shadowing")

    # Built outside the project, so OneDrive doesn't sync or lock the temporary files.
    with tempfile.TemporaryDirectory() as temp:
        temp = Path(temp)
        for folder in ("assets", "classes", "dex"):
            (temp / folder).mkdir()
        for page in PAGES:
            shutil.copy(HERE.parent / page, temp / "assets")
        shutil.copytree(HERE.parent / "builtin", temp / "assets" / "builtin")
        run(BUILD / "aapt2", "compile", "--dir", HERE / "res", "-o", temp / "res.zip")
        run(BUILD / "aapt2", "link", "-I", PLATFORM, "--manifest", HERE / "AndroidManifest.xml",
            "-A", temp / "assets", "-o", temp / "raw.apk", "--min-sdk-version", "29", "--target-sdk-version", "34",
            "--version-code", int(time.time() // 60), "--version-name", time.strftime("%Y.%m.%d"),
            *(["--debug-mode"] if args.debug else []), temp / "res.zip")
        run(JDK / "javac", "-encoding", "UTF-8", "-source", "11", "-target", "11", "-Xlint:-options", "-cp", PLATFORM,
            "-d", temp / "classes", *(HERE / "src").rglob("*.java"))
        run(*java("d8.jar", "com.android.tools.r8.D8"), "--release", "--min-api", "29", "--lib", PLATFORM,
            "--output", temp / "dex", *(temp / "classes").rglob("*.class"))
        with zipfile.ZipFile(temp / "raw.apk", "a", zipfile.ZIP_DEFLATED) as apk:
            apk.write(temp / "dex" / "classes.dex", "classes.dex")
        run(BUILD / "zipalign", "-f", "4", temp / "raw.apk", temp / "aligned.apk")
        run(*java("apksigner.jar", "com.android.apksigner.ApkSignerTool"), "sign", "--ks", key,
            "--ks-pass", "pass:" + PASSWORD, "--v4-signing-enabled", "false", "--out", temp / "signed.apk", temp / "aligned.apk")
        shutil.copy(temp / "signed.apk", args.out)
    print(f"Built {args.out} ({args.out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
