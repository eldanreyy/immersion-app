"""Builds android/shadowing.apk from the page files and the code in this folder.

Needs a JDK (17 or newer) and the Android SDK, by default in %LOCALAPPDATA%\\Android.
JAVA_HOME and ANDROID_HOME override that. Uses no Gradle. The libraries in LIBS are
downloaded once from Maven Central into the "libs" folder beside the JDK.

The first build makes signing.jks and keystore.properties, which holds its password.
Keep both: Android only installs an update over the old app when both are signed with
the same key.

--release builds the file for a GitHub release and prints the commands to publish it.
"""
import argparse
import hashlib
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from server import commits, updates  # noqa: E402

PAGES = ["index.html", "style.css", "app.js"]
TOOLS = Path(os.environ.get("LOCALAPPDATA", "")) / "Android"
JDK = Path(os.environ.get("JAVA_HOME") or TOOLS / "jdk-17") / "bin"
SDK = Path(os.environ.get("ANDROID_HOME") or TOOLS / "Sdk")
BUILD = SDK / "build-tools" / "35.0.0"
PLATFORM = SDK / "platforms" / "android-35" / "android.jar"
KEY = HERE / "keystore.properties"

# youtubedl-android (yt-dlp and ffmpeg) and what it needs, with the SHA-256 of each file.
# Its androidx dependencies are left out, because its code never uses them.
MAVEN = "https://repo1.maven.org/maven2/"
YTDL = "io/github/junkfood02/youtubedl-android/"
LIBS = {
    YTDL + "library/0.18.1/library-0.18.1.aar": "579b5fb480892b1abc2b218c2089699d52759cc8d7ba256bf876453f0365faef",
    YTDL + "ffmpeg/0.18.1/ffmpeg-0.18.1.aar": "0a87ffa6cf912b0fe76c1a99b9107f543ee2f247935fae2c71f0822eb7bc5f49",
    YTDL + "common/0.18.1/common-0.18.1.aar": "e0c0530bdbdf203e1598e900085d3582e27360731872872f3a67f23a9b24c0b5",
    "org/jetbrains/kotlin/kotlin-stdlib/1.7.22/kotlin-stdlib-1.7.22.jar": "f98505f50a6a1c1dc002d6102e4b419af93d011d5a10696e75a38935a96ea92f",
    "com/fasterxml/jackson/core/jackson-databind/2.11.1/jackson-databind-2.11.1.jar": "b486be39d9ff4ae8bc7782792f2ea70f3a7bdaee5bd13780d295d7674231afd6",
    "com/fasterxml/jackson/core/jackson-core/2.11.1/jackson-core-2.11.1.jar": "25461dbfb431cb48e30118a0277671de8e8a56a3b1198492e24b2fb605d7575e",
    "com/fasterxml/jackson/core/jackson-annotations/2.11.1/jackson-annotations-2.11.1.jar": "045e61b0b4a347d12b86cf2d0e776dea6a79204ae12095c2b08906d29e594a5a",
    "commons-io/commons-io/2.5/commons-io-2.5.jar": "a10418348d234968600ccb1d988efcbbd08716e1d96936ccc1880e7d22513474",
    "org/apache/commons/commons-compress/1.12/commons-compress-1.12.jar": "2c1542faf343185b7cab9c3d55c8ae5471d6d095d3887a4adefdbdf2984dc0b6",
}


def run(*command):
    done = subprocess.run([str(c) for c in command], capture_output=True, text=True, errors="replace")
    if done.returncode:
        sys.exit(f"{Path(str(command[0])).name} failed:\n{done.stdout}{done.stderr}")


def java(jar, *args):
    return [JDK / "java", "-cp", BUILD / "lib" / jar, *args]


def library(path, checksum):
    """The library's file on this computer, downloaded if needed."""
    file = TOOLS / "libs" / path.rsplit("/", 1)[1]
    if not file.exists():
        print("Downloading", file.name)
        with urllib.request.urlopen(MAVEN + path, timeout=60) as answer:
            data = answer.read()
        if hashlib.sha256(data).hexdigest() != checksum:
            sys.exit(f"{file.name} isn't the expected file, so it wasn't used.")
        file.parent.mkdir(parents=True, exist_ok=True)
        part = file.with_name(file.name + ".part")
        part.write_bytes(data)
        part.replace(file)
    return file


def signing(release):
    """The file with the key, its password and the key's name, from keystore.properties."""
    if not KEY.exists():
        key = HERE / "signing.jks"
        if release or key.exists():
            sys.exit(f"Missing: {KEY}. Restore it from your backup, together with signing.jks.")
        password = secrets.token_urlsafe(24)
        run(JDK / "keytool", "-genkeypair", "-keystore", key, "-storepass", password, "-alias", "app",
            "-keyalg", "RSA", "-keysize", "3072", "-validity", "20000", "-dname", "CN=Shadowing")
        KEY.write_text(f"storeFile={key.name}\nstorePassword={password}\nkeyAlias=app\n", encoding="utf-8")
        print(f"Made a new key. Back up {key} and {KEY}: without them, updates can't be installed.")
    found = dict(line.split("=", 1) for line in KEY.read_text(encoding="utf-8").splitlines() if "=" in line)
    key = HERE / found["storeFile"]
    if not key.exists():
        sys.exit(f"Missing: {key}. Restore it from your backup: a new key can't update the installed app.")
    return key, found["storePassword"], found["keyAlias"]


def git(*command):
    return subprocess.run(["git", *command], cwd=HERE.parent, capture_output=True, text=True, check=True).stdout.strip()


def main():
    options = argparse.ArgumentParser(description="Build the Android app")
    options.add_argument("--debug", action="store_true", help="allow inspecting the page from a computer")
    options.add_argument("--release", action="store_true", help="build the APK for a GitHub release")
    options.add_argument("--out", type=Path)
    options.add_argument("--abi", default="arm64-v8a", choices=["arm64-v8a", "armeabi-v7a", "x86_64", "x86"],
                         help="the phone's processor type; x86_64 is for the emulator")
    args = options.parse_args()
    for needed in (JDK, BUILD, PLATFORM):
        if not needed.exists():
            sys.exit(f"Missing: {needed}")

    version = next((c["version"] for c in commits()), time.strftime("%Y.%m.%d"))
    if args.release:
        if args.debug or args.abi != "arm64-v8a":
            options.error("--release can't be combined with --debug or --abi")
        if git("status", "--porcelain"):
            sys.exit("Commit your changes first: the version number is the number of commits.")
    args.out = args.out or HERE / (f"shadowing-{version}.apk" if args.release else "shadowing.apk")
    key, password, alias = signing(args.release)

    # Built outside the project, so OneDrive doesn't sync or lock the temporary files.
    with tempfile.TemporaryDirectory() as temp:
        temp = Path(temp)
        for folder in ("assets", "classes", "dex", "gen", "libs", "native"):
            (temp / folder).mkdir()
        for page in PAGES:
            shutil.copy(HERE.parent / page, temp / "assets")
        (temp / "assets" / "updates.js").write_bytes(updates())
        jars, resources = [], [temp / "res.zip"]
        run(BUILD / "aapt2", "compile", "--dir", HERE / "res", "-o", temp / "res.zip")
        for path, checksum in LIBS.items():
            file = library(path, checksum)
            if file.suffix == ".jar":
                jars.append(file)
                continue
            folder = temp / "libs" / file.stem
            with zipfile.ZipFile(file) as aar:
                aar.extractall(folder)
            jars.append(folder / "classes.jar")
            if (folder / "res" / "raw").exists():
                shutil.rmtree(folder / "res" / "values")  # an unused app name, different in each library
                resources.append(temp / (file.stem + ".zip"))
                run(BUILD / "aapt2", "compile", "--dir", folder / "res", "-o", resources[-1])
            for program in (folder / "jni" / args.abi).glob("*.so"):
                shutil.copy(program, temp / "native")
        run(BUILD / "aapt2", "link", "-I", PLATFORM, "--manifest", HERE / "AndroidManifest.xml",
            "-A", temp / "assets", "-o", temp / "raw.apk", "--min-sdk-version", "29", "--target-sdk-version", "34",
            "--version-code", int(time.time() // 60), "--version-name", version,
            "--java", temp / "gen", "--extra-packages", "com.yausername.youtubedl_android",
            *(["--debug-mode"] if args.debug else []), *resources)
        run(JDK / "javac", "-encoding", "UTF-8", "-source", "11", "-target", "11", "-Xlint:-options",
            "-cp", os.pathsep.join(map(str, [PLATFORM, *jars])), "-d", temp / "classes",
            *(HERE / "src").rglob("*.java"), *(temp / "gen").rglob("*.java"))
        run(*java("d8.jar", "com.android.tools.r8.D8"), "--release", "--min-api", "29", "--lib", PLATFORM,
            "--output", temp / "dex", *(temp / "classes").rglob("*.class"), *jars)
        with zipfile.ZipFile(temp / "raw.apk", "a", zipfile.ZIP_DEFLATED) as apk:
            for dex in (temp / "dex").glob("*.dex"):
                apk.write(dex, dex.name)
            # Android only runs programs from here, so the library names them like libraries.
            for program in (temp / "native").iterdir():
                apk.write(program, f"lib/{args.abi}/{program.name}")
        run(BUILD / "zipalign", "-f", "4", temp / "raw.apk", temp / "aligned.apk")
        run(*java("apksigner.jar", "com.android.apksigner.ApkSignerTool"), "sign", "--ks", key,
            "--ks-pass", "pass:" + password, "--ks-key-alias", alias, "--v4-signing-enabled", "false", "--out", temp / "signed.apk", temp / "aligned.apk")
        shutil.copy(temp / "signed.apk", args.out)
    print(f"Built {args.out} ({args.out.stat().st_size // 1024} KB)")
    if args.release:
        print(f"To publish it:\n  git push\n  gh release create v{version} \"{args.out}\" --title \"Shadowing {version}\" --target {git('rev-parse', 'HEAD')}")


if __name__ == "__main__":
    main()
