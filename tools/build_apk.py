#!/usr/bin/env python3
"""Build JapaneseTutor.apk without Gradle: aapt2 -> javac -> d8 -> zipalign -> apksigner.

Needs the Android SDK (platforms;android-34 + build-tools;34.0.0, installed via sdkmanager)
and a JDK (JAVA_HOME). Set ANDROID_HOME or rely on %LOCALAPPDATA%\\Android\\Sdk.

Usage:  python tools/build_apk.py
Output: JapaneseTutor.apk in the project root (debug-signed with android/debug.keystore).
"""
import os
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANDROID_DIR = os.path.join(ROOT, "android")
OUT = os.path.join(ROOT, "build", "apk")
BT_VERSION = "34.0.0"
PLATFORM = "android-34"

# web app files copied into the APK's assets/
WEB_FILES = [
    "index.html", "styles.css", "app.js", "engine.js", "data.js",
    "manifest.json", "icon-192.png", "icon-512.png",
]


def find_sdk():
    for env in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        p = os.environ.get(env)
        if p and os.path.isdir(p):
            return p
    p = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "Android", "Sdk")
    if os.path.isdir(p):
        return p
    sys.exit("Android SDK not found. Install cmdline-tools + platform android-34 + build-tools 34.0.0, or set ANDROID_HOME.")


def find_jdk_tool(name):
    jh = os.environ.get("JAVA_HOME")
    if jh:
        p = os.path.join(jh, "bin", name)
        if os.path.exists(p):
            return p
    w = shutil.which(name)
    if w:
        return w
    sys.exit("JDK tool not found: " + name)


def run(cmd):
    print(">", os.path.basename(cmd[0]), " ".join(cmd[1:3]), "...")
    r = subprocess.run(cmd)
    if r.returncode != 0:
        sys.exit("FAILED (%s): %s" % (r.returncode, " ".join(cmd[:2])))


def main():
    sdk = find_sdk()
    bt = os.path.join(sdk, "build-tools", BT_VERSION)
    android_jar = os.path.join(sdk, "platforms", PLATFORM, "android.jar")
    java = find_jdk_tool("java.exe" if os.name == "nt" else "java")
    javac = find_jdk_tool("javac.exe" if os.name == "nt" else "javac")
    keytool = find_jdk_tool("keytool.exe" if os.name == "nt" else "keytool")
    aapt2 = os.path.join(bt, "aapt2.exe" if os.name == "nt" else "aapt2")
    zipalign = os.path.join(bt, "zipalign.exe" if os.name == "nt" else "zipalign")
    d8_jar = os.path.join(bt, "lib", "d8.jar")
    apksigner_jar = os.path.join(bt, "lib", "apksigner.jar")
    for p in (android_jar, aapt2, zipalign, d8_jar, apksigner_jar):
        if not os.path.exists(p):
            sys.exit("missing SDK file: " + p)

    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    for sub in ("assets", "gen", "classes", "dex"):
        os.makedirs(os.path.join(OUT, sub))

    for f in WEB_FILES:
        shutil.copy2(os.path.join(ROOT, f), os.path.join(OUT, "assets", f))

    # 1) resources
    run([aapt2, "compile", "--dir", os.path.join(ANDROID_DIR, "res"), "-o", os.path.join(OUT, "res.zip")])
    # 2) link -> base.apk (includes assets/) and generate R.java
    run([aapt2, "link", "-o", os.path.join(OUT, "base.apk"), "-I", android_jar,
         "--manifest", os.path.join(ANDROID_DIR, "AndroidManifest.xml"),
         "-R", os.path.join(OUT, "res.zip"),
         "-A", os.path.join(OUT, "assets"),
         "--java", os.path.join(OUT, "gen"),
         "--min-sdk-version", "24", "--target-sdk-version", "34",
         "--version-code", "1", "--version-name", "1.0", "--auto-add-overlay"])
    # 3) compile Java
    sources = []
    for base in (os.path.join(OUT, "gen"), os.path.join(ANDROID_DIR, "src")):
        for dirpath, _, files in os.walk(base):
            sources += [os.path.join(dirpath, f) for f in files if f.endswith(".java")]
    run([javac, "-encoding", "UTF-8", "-source", "11", "-target", "11", "-classpath", android_jar,
         "-d", os.path.join(OUT, "classes")] + sources)
    # 4) dex
    classes = []
    for dirpath, _, files in os.walk(os.path.join(OUT, "classes")):
        classes += [os.path.join(dirpath, f) for f in files if f.endswith(".class")]
    run([java, "-cp", d8_jar, "com.android.tools.r8.D8", "--lib", android_jar,
         "--min-api", "24", "--output", os.path.join(OUT, "dex")] + classes)
    # 5) put classes.dex into the APK
    unsigned = os.path.join(OUT, "unsigned.apk")
    shutil.copy2(os.path.join(OUT, "base.apk"), unsigned)
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(os.path.join(OUT, "dex", "classes.dex"), "classes.dex")
    # 6) align
    aligned = os.path.join(OUT, "aligned.apk")
    run([zipalign, "-f", "4", unsigned, aligned])
    # 7) debug key + sign
    ks = os.path.join(ANDROID_DIR, "debug.keystore")
    if not os.path.exists(ks):
        run([keytool, "-genkeypair", "-keystore", ks, "-storepass", "android", "-keypass", "android",
             "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
             "-dname", "CN=Android Debug,O=Android,C=US"])
    out_apk = os.path.join(ROOT, "JapaneseTutor.apk")
    run([java, "-jar", apksigner_jar, "sign", "--ks", ks, "--ks-pass", "pass:android",
         "--key-pass", "pass:android", "--ks-key-alias", "androiddebugkey", "--out", out_apk, aligned])
    run([java, "-jar", apksigner_jar, "verify", "--print-certs", out_apk])

    r = subprocess.run([aapt2, "dump", "badging", out_apk], capture_output=True, text=True)
    for line in (r.stdout or "").splitlines()[:4]:
        print(" ", line)
    print("OK: %s (%d bytes)" % (out_apk, os.path.getsize(out_apk)))


if __name__ == "__main__":
    main()
