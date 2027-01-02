"""Builds android/shadowing.apk from the page files and the code in this folder.

Needs a JDK (17 or newer) and the Android SDK, by default in %LOCALAPPDATA%\\Android.
JAVA_HOME and ANDROID_HOME override that. Uses no Gradle. The libraries in LIBS and
ROOM_TOOLS are downloaded once from Maven Central and Google into the "libs" folder beside the JDK.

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

PAGES = ["index.html", "style.css", "app.js", "words.js"]
TOOLS = Path(os.environ.get("LOCALAPPDATA", "")) / "Android"
JDK = Path(os.environ.get("JAVA_HOME") or TOOLS / "jdk-17") / "bin"
SDK = Path(os.environ.get("ANDROID_HOME") or TOOLS / "Sdk")
BUILD = SDK / "build-tools" / "35.0.0"
PLATFORM = SDK / "platforms" / "android-35" / "android.jar"
KEY = HERE / "keystore.properties"

# youtubedl-android (yt-dlp and ffmpeg) and what it needs, with the SHA-256 of each file.
# Its androidx dependencies are left out, because its code never uses them.
MAVEN = "https://repo1.maven.org/maven2/"
GOOGLE = "https://dl.google.com/dl/android/maven2/"  # androidx is only here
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
    # Room, the database of the stats (StudyLog.java). 2.5.2 is the newest that fits kotlin-stdlib 1.7.
    "androidx/room/room-runtime/2.5.2/room-runtime-2.5.2.aar": "3520d6f38ebac3f461e587d759a052d98a515f0139cbeb0b68c6791ff7c2de5c",
    "androidx/room/room-common/2.5.2/room-common-2.5.2.jar": "0262e2a0e2a2e9c7267b9f7a405847ce636a06c4c16c52976cb68df77866b87d",
    "androidx/sqlite/sqlite/2.3.1/sqlite-2.3.1.aar": "e4b0c580b676bd3dfbed21bfc15d4780326c545cc14fda46a5a9247e59ec8b8a",
    "androidx/sqlite/sqlite-framework/2.3.1/sqlite-framework-2.3.1.aar": "827875a565704925f922de847e02f752b45f64e155909b1db25b23527ee5c25c",
    "androidx/arch/core/core-runtime/2.0.1/core-runtime-2.0.1.aar": "0527703682f06f3afa8303ca7bfc5804e3d0e5432df425ac62d08c4e93cc05d3",
    "androidx/arch/core/core-common/2.0.1/core-common-2.0.1.jar": "e7316a84b899eb2afb1551784e9807fb64bdfcc105636fe0551cd036801f97c8",
    "androidx/annotation/annotation/1.3.0/annotation-1.3.0.jar": "97dc45afefe3a1e421da42b8b6e9f90491477c45fc6178203e3a5e8a05ee8553",
    # EncryptedSharedPreferences, for the API keys (Subtitler.java), and the encryption it uses.
    "androidx/security/security-crypto/1.0.0/security-crypto-1.0.0.aar": "ceb6fdab1902eba172dc5eacc51a1b3afc70d4f934a0c1ecf83c352fc334e07f",
    "com/google/crypto/tink/tink-android/1.5.0/tink-android-1.5.0.jar": "4024676e73e41bea07988caad223fadbda93776fd40644c2c494ced8d6c236e9",
}
# Room's annotation processor and what it needs. It writes the database code during the build and isn't in the app.
ROOM_TOOLS = {
    "androidx/room/room-compiler/2.5.2/room-compiler-2.5.2.jar": "ecd76a6a6535504d721793c79220a4fdf082e6f8d45ae79dfd453c186d4d7160",
    "androidx/room/room-compiler-processing/2.5.2/room-compiler-processing-2.5.2.jar": "441823b9728a86cc26e492642f03154aaf57dd9a155354589925ef7d9a85cbfe",
    "androidx/room/room-migration/2.5.2/room-migration-2.5.2.jar": "9877e821980c3707c70c409a6853b367ea4f0a8d444bda51019f48f46e3cbd28",
    "com/google/auto/auto-common/0.11/auto-common-0.11.jar": "ec668cd50a3a66a5def17e6ae67423542e514181c0e9ab5b11959c0ac9c4222a",
    "com/google/auto/value/auto-value-annotations/1.6.3/auto-value-annotations-1.6.3.jar": "0e951fee8c31f60270bc46553a8586001b7b93dbb12aec06373aa99a150392c0",
    "com/google/devtools/ksp/symbol-processing-api/1.7.20-1.0.6/symbol-processing-api-1.7.20-1.0.6.jar": "e2651d2751a1584a3f3b8c6a7d9c04c56cdb0a0e9ebf1a4131b8b06b5c834d15",
    "com/google/code/gson/gson/2.9.0/gson-2.9.0.jar": "c96d60551331a196dac54b745aa642cd078ef89b6f267146b705f2c2cbef052d",
    "com/google/guava/guava/31.1-jre/guava-31.1-jre.jar": "a42edc9cab792e39fe39bb94f3fca655ed157ff87a8af78e1d6ba5b07c4a00ab",
    "com/google/guava/failureaccess/1.0.1/failureaccess-1.0.1.jar": "a171ee4c734dd2da837e4b16be9df4661afab72a41adaf31eb84dfdaf936ca26",
    "com/squareup/javapoet/1.13.0/javapoet-1.13.0.jar": "4c7517e848a71b36d069d12bb3bf46a70fd4cda3105d822b0ed2e19c00b69291",
    "com/squareup/kotlinpoet/1.12.0/kotlinpoet-1.12.0.jar": "8e3f7849cdfb5376c87aca4cd40a6b96fbb02ddf060b6211099f5d15211171ce",
    "com/squareup/kotlinpoet-javapoet/1.12.0/kotlinpoet-javapoet-1.12.0.jar": "3afa8c288bcc3a53b66fe422f5b7f0c33b7a1489f3b8e63a8d41eb8ce5c39417",
    "commons-codec/commons-codec/1.15/commons-codec-1.15.jar": "b3e9f6d63a790109bf0d056611fbed1cf69055826defeb9894a71369d246ed63",
    "org/jetbrains/kotlin/kotlin-reflect/1.7.0/kotlin-reflect-1.7.0.jar": "d22146070957a44360006837873c51b6602c96a819576b40fdabcd95b7740771",
    "org/jetbrains/kotlin/kotlin-stdlib-jdk7/1.7.20/kotlin-stdlib-jdk7-1.7.20.jar": "524da3c1a2ad56fd52c4ae2272ef3de421de8d2047ab1c51fc306d351243f2f5",
    "org/jetbrains/kotlin/kotlin-stdlib-jdk8/1.7.20/kotlin-stdlib-jdk8-1.7.20.jar": "1da0d306c995945e1f807240ef64b5cd2dd5ac58612afb1a8596143d10b7ded5",
    "org/jetbrains/kotlinx/kotlinx-metadata-jvm/0.5.0/kotlinx-metadata-jvm-0.5.0.jar": "ca063a96639b08b9eaa0de4d65e899480740a6efbe28ab9a8681a2ced03055a4",
    "org/xerial/sqlite-jdbc/3.36.0/sqlite-jdbc-3.36.0.jar": "c0f13672668ec479dbf685dcadf6c2dd2fb44f266f99a90624dde46eb5524aaf",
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
        with urllib.request.urlopen((GOOGLE if path.startswith("androidx/") else MAVEN) + path, timeout=60) as answer:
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
    options.add_argument("--debug", action="store_true", help="allow inspecting the page from a computer; the code isn't shrunk")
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
        for folder in ("assets", "classes", "dex", "gen", "libs", "native", "room"):
            (temp / folder).mkdir()
        for page in PAGES:
            shutil.copy(HERE.parent / page, temp / "assets")
        shutil.copytree(HERE.parent / "kuromoji", temp / "assets" / "kuromoji")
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
        tools = [library(path, checksum) for path, checksum in ROOM_TOOLS.items()]
        run(JDK / "javac", "-encoding", "UTF-8", "-source", "11", "-target", "11", "-Xlint:-options",
            "-cp", os.pathsep.join(map(str, [PLATFORM, *jars])), "-d", temp / "classes",
            "-processorpath", os.pathsep.join(map(str, [*tools, *jars])), "-s", temp / "room",
            *(HERE / "src").rglob("*.java"), *(temp / "gen").rglob("*.java"))
        # The app's own check, which stops the build when it fails.
        (temp / "test").mkdir()
        path = os.pathsep.join(map(str, [temp / "classes", temp / "test", PLATFORM, *jars]))
        run(JDK / "javac", "-encoding", "UTF-8", "-proc:none", "-cp", path, "-d", temp / "test", HERE / "test" / "SubtitlerTest.java")
        run(JDK / "java", "-cp", path, "app.shadowing.SubtitlerTest")
        shrink = [] if args.debug else ["--pg-conf", HERE / "shrink.pro"]
        run(*java("d8.jar", "com.android.tools.r8." + ("R8" if shrink else "D8")), "--release", *shrink, "--min-api", "29",
            "--lib", PLATFORM, "--output", temp / "dex", *(temp / "classes").rglob("*.class"), *jars)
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
        print(f"To publish it:\n  git push\n  gh release create v{version} \"{args.out}\" --title \"Manabou {version}\" --target {git('rev-parse', 'HEAD')}")


if __name__ == "__main__":
    main()
