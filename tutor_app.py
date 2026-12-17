#!/usr/bin/env python3
"""Desktop entry point for JapaneseTutor.exe (PyInstaller bundle).

Starts the same local server as serve.py (PC + phone on the LAN) and opens the app in a
chromeless Edge/Chrome app window that uses its own browser profile, so it behaves like a
standalone desktop app: its own taskbar icon, no address bar, its own saved progress.

When the app window is closed, the page's pagehide beacon tells the server to shut down
(see serve.start_close_watchdog). If neither Edge nor Chrome is installed, the default
browser is used instead and a small keep-alive window offers a Quit button.
"""
from __future__ import annotations

import os
import subprocess
import sys
import webbrowser

import serve

TITLE = "日本語 会話"
DEFAULT_URL = "http://127.0.0.1:8770/index.html"


def _fix_stdio() -> None:
    # --windowed PyInstaller builds have no console; make print()/tracebacks harmless.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")


def data_dir() -> str:
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    d = os.path.join(base, "JapaneseTutor")
    os.makedirs(d, exist_ok=True)
    return d


def find_browser():
    pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    local = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        ("edge", [os.path.join(pf86, r"Microsoft\Edge\Application\msedge.exe"),
                  os.path.join(pf, r"Microsoft\Edge\Application\msedge.exe"),
                  os.path.join(local, r"Microsoft\Edge\Application\msedge.exe")]),
        ("chrome", [os.path.join(pf, r"Google\Chrome\Application\chrome.exe"),
                    os.path.join(pf86, r"Google\Chrome\Application\chrome.exe"),
                    os.path.join(local, r"Google\Chrome\Application\chrome.exe")]),
    ]
    for name, paths in candidates:
        for p in paths:
            if os.path.isfile(p):
                return name, p
    return None, None


def launch_app_window(url: str) -> bool:
    """Open `url` as a chromeless app window in its own profile. False if no browser found."""
    name, exe = find_browser()
    if not exe:
        return False
    profile = os.path.join(data_dir(), "profile-" + name)
    args = [
        exe,
        "--app=" + url,
        "--user-data-dir=" + profile,
        "--window-size=1180,920",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-features=Translate",
        "--no-service-autorun",
        "--class=JapaneseTutor",
    ]
    try:
        subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
        return True
    except OSError:
        return False


def keepalive_window(urls: list[str]) -> bool:
    """Fallback when there is no Chromium browser: the default browser opens the app and this
    small window gives the process a visible way to be closed (which stops the server)."""
    try:
        import tkinter as tk
    except Exception:
        return False
    try:
        root = tk.Tk()
        root.title(TITLE)
        root.geometry("520x230")
        root.configure(bg="#fffdf8")
        root.resizable(False, False)
        tk.Label(root, text="日本語 会話 — running", font=("Yu Gothic UI", 15, "bold"),
                 bg="#fffdf8", fg="#241f1a").pack(pady=(16, 4))
        tk.Label(root, text="The app is open in your browser.\nClose this window to stop the server.",
                 bg="#fffdf8", fg="#4a423a", justify="center").pack()
        tk.Label(root, text="\n".join(urls), bg="#fffdf8", fg="#8b8072",
                 font=("Consolas", 9), justify="center").pack(pady=(8, 0))

        def quit_app():
            try:
                root.destroy()
            finally:
                serve.exit_event().set()

        tk.Button(root, text="Quit", command=quit_app, relief="flat", bg="#bf3b2b", fg="#fff",
                  activebackground="#982b1e", activeforeground="#fff", padx=18, pady=4).pack(pady=10)
        root.protocol("WM_DELETE_WINDOW", quit_app)
        root.mainloop()
        return True
    except Exception:
        return False


def main() -> int:
    _fix_stdio()

    try:
        info, servers = serve.start_servers()
    except serve.AlreadyRunning:
        # The console launcher or another copy of the app is already serving: just open a window.
        if not launch_app_window(DEFAULT_URL + "?app=1"):
            webbrowser.open(DEFAULT_URL)
        return 0

    serve.start_close_watchdog()
    ai_proc = serve.start_ai_server()   # optional local AI (llama.cpp) if the ai/ kit is present
    url = f"http://127.0.0.1:{info['http']}/index.html?app=1"

    pages = [f"PC:  http://127.0.0.1:{info['http']}/index.html"]
    if info.get("ips"):
        pages.append(f"Phone: http://{info['ips'][0]}:{info['http']}/index.html")
        if info.get("https"):
            pages.append(f"Phone + mic: https://{info['ips'][0]}:{info['https']}/index.html")

    if launch_app_window(url):
        serve.exit_event().wait()          # ends when the app window closes (or launch times out)
    else:
        webbrowser.open(url)
        if not keepalive_window(pages):
            # last resort: no GUI toolkit at all — keep serving until killed
            try:
                serve.exit_event().wait()
            except KeyboardInterrupt:
                pass

    serve.stop_ai_server(ai_proc)
    serve.stop_servers(servers)
    return 0


if __name__ == "__main__":
    sys.exit(main())
