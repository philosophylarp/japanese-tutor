#!/usr/bin/env python3
"""Download the optional local-AI kit (llama.cpp server + Qwen3.5-4B Q4_K_M) into ai/.

Usage:  python tools/setup_ai.py

Creates:
  ai/llama/llama-server.exe (and DLLs)   - llama.cpp Windows Vulkan build (falls back to CPU fine)
  ai/models/Qwen3.5-4B-Q4_K_M.gguf       - ~2.6 GB quantised model from Hugging Face
The app (exe or serve.py) starts llama-server automatically on 127.0.0.1:8088 when both exist.
"""
import os
import sys
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AI = os.path.join(ROOT, "ai")
LLAMA_DIR = os.path.join(AI, "llama")
MODELS_DIR = os.path.join(AI, "models")

LLAMA_URL = "https://github.com/ggml-org/llama.cpp/releases/download/b13413/llama-b13413-bin-win-vulkan-x64.zip"
MODEL_URL = "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf"
MODEL_NAME = "Qwen3.5-4B-Q4_K_M.gguf"


def download(url, dest_path, label):
    if os.path.exists(dest_path) and os.path.getsize(dest_path) > 1024 * 1024:
        print("  already there:", dest_path)
        return
    tmp = dest_path + ".part"
    print("  downloading", label, "...")
    try:
        with urllib.request.urlopen(url, timeout=60) as r, open(tmp, "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            done = 0
            while True:
                chunk = r.read(1024 * 256)
                if not chunk:
                    break
                f.write(chunk)
                done += len(chunk)
                if total and done % (50 * 1024 * 1024) < 262144:
                    print("   %5.1f / %.1f MB" % (done / 1048576, total / 1048576))
        os.replace(tmp, dest_path)
    except Exception as e:
        print("  download failed:", e)
        sys.exit(1)


def main():
    os.makedirs(LLAMA_DIR, exist_ok=True)
    os.makedirs(MODELS_DIR, exist_ok=True)
    print("1/2 llama.cpp server (Vulkan build, b13413)")
    zip_path = os.path.join(AI, "llama-vulkan.zip")
    download(LLAMA_URL, zip_path, "llama.cpp zip (~30 MB)")
    if os.path.exists(os.path.join(LLAMA_DIR, "llama-server.exe")) is False:
        print("  extracting ...")
        with zipfile.ZipFile(zip_path) as z:
            z.extractall(LLAMA_DIR)
    print("2/2 model:", MODEL_NAME)
    download(MODEL_URL, os.path.join(MODELS_DIR, MODEL_NAME), "Qwen3.5-4B-Q4_K_M.gguf (~2.6 GB)")
    print("Done. Start the app (JapaneseTutor.exe or serve.py); it will launch llama-server on port 8088.")
    print("The 'AI かいわ' mode appears on the start screen once the model is ready.")


if __name__ == "__main__":
    main()
