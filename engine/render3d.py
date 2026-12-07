"""Langkah 5b — render 3D (WebGL di Chromium headless) + campur audio.

Pakai:  python -m engine.cli render3d stories/NNN-slug [dari] [sampai]
Alur:   storyboard.json -> (durasi/suara) -> web/render.js (video senyap) -> mux dengan audio -> out/NNN-slug.mp4
Butuh: node + playwright (NODE_PATH), chromium, ffmpeg.
"""
import json, os, shutil, subprocess, sys, tempfile
from pathlib import Path
from . import render

ROOT = Path(__file__).resolve().parent.parent


def node_env():
    env = dict(os.environ)
    if not env.get("NODE_PATH"):
        for c in ("/opt/node22/lib/node_modules", "/usr/lib/node_modules", "/usr/local/lib/node_modules"):
            if os.path.isdir(c + "/playwright"): env["NODE_PATH"] = c; break
    return env


def envelope(path, hz=60):
    """Amplitudo suara per 1/60 dtk (0..1) untuk lip-sync."""
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    a = np.abs(np.frombuffer(raw, dtype=np.int16).astype(np.float32)); n = 8000 // hz
    a = a[: len(a) // n * n].reshape(-1, n).max(axis=1)
    k = np.ones(3) / 3; a = np.convolve(a, k, mode="same"); ref = np.percentile(a, 92) or 1.0
    return [round(float(min(1.0, v / ref)), 3) for v in a]


def render_3d(story, out=None, dari=None, sampai=None):
    story = Path(story); sbp = story / "storyboard.json"
    out = Path(out or Path("out") / (story.name + ".mp4")); out.parent.mkdir(parents=True, exist_ok=True)
    sb = render.load_sb(str(sbp)); tmp = tempfile.mkdtemp()
    try:
        voice, clips = render.ensure_durations(sb, tmp)
        wav, total = render.mix_audio(sb, tmp, voice, clips)
        sb2 = {k: v for k, v in sb.items() if k != "_dir"}
        if voice: sb2["env"] = envelope(voice)
        sbtmp = os.path.join(tmp, "sb.json"); json.dump(sb2, open(sbtmp, "w", encoding="utf-8"), ensure_ascii=False)
        silent = os.path.join(tmp, "silent.mp4")
        cmd = ["node", str(ROOT / "web" / "render.js"), "video", sbtmp, silent] + ([str(dari)] if dari else []) + ([str(sampai)] if sampai else [])
        subprocess.run(cmd, check=True, env=node_env())
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", silent, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                        "-shortest", "-movflags", "+faststart", str(out)], check=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"Selesai: {out} ({total:.1f} dtk)")
    return str(out)


def main(argv):
    if not argv: print(__doc__); return 2
    render_3d(argv[0], None, *(argv[1:3]))
    return 0


# ----------------------------------------------------------------------------- render paralel (GitHub Actions matrix)
def _frames(sb):
    out = []
    for sc in sb["scenes"]:
        d = sc.get("durasi") or max(len(sc["narasi"].split()) / 2.7 + .4, 2.0)
        out.append(round(d * 30))
    return out


def bagi(story, n):
    """Bagi scene jadi n potongan berurutan dengan jumlah frame seimbang -> {"include":[{n,dari,sampai}]} (dari 0-based, sampai eksklusif)."""
    fr = _frames(render.load_sb(str(Path(story) / "storyboard.json"))); n = max(1, min(int(n), len(fr)))
    def groups(cap):   # tamak: isi tiap potongan sampai batas cap
        cuts, acc = [0], 0
        for i, f in enumerate(fr):
            if acc + f > cap and acc > 0: cuts.append(i); acc = 0
            acc += f
        cuts.append(len(fr)); return cuts
    lo, hi = max(fr), sum(fr)
    while lo < hi:   # beban terbesar sekecil mungkin dengan <= n potongan
        mid = (lo + hi) // 2
        if len(groups(mid)) - 1 <= n: hi = mid
        else: lo = mid + 1
    cuts = groups(lo)
    return {"include": [{"n": j + 1, "dari": cuts[j], "sampai": cuts[j + 1]} for j in range(len(cuts) - 1)]}


def render_bagian(story, dari, sampai, out):
    """Render scene [dari, sampai) jadi video SENYAP (tanpa audio). Dipakai per-job paralel."""
    story = Path(story); out = Path(out); out.parent.mkdir(parents=True, exist_ok=True)
    sb = render.load_sb(str(story / "storyboard.json")); tmp = tempfile.mkdtemp()
    try:
        voice, clips = render.ensure_durations(sb, tmp)
        sb2 = {k: v for k, v in sb.items() if k != "_dir"}
        if voice: sb2["env"] = envelope(voice)
        sbtmp = os.path.join(tmp, "sb.json"); json.dump(sb2, open(sbtmp, "w", encoding="utf-8"), ensure_ascii=False)
        subprocess.run(["node", str(ROOT / "web" / "render.js"), "video", sbtmp, str(out), str(dari), str(sampai)], check=True, env=node_env())
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"Bagian selesai: {out}")


def gabung(story, parts_dir, out=None):
    """Sambung potongan senyap (bagian-*.mp4, urut nama) + campur audio -> video akhir."""
    story = Path(story); out = Path(out or Path("out") / (story.name + ".mp4")); out.parent.mkdir(parents=True, exist_ok=True)
    parts = sorted(Path(parts_dir).rglob("bagian-*.mp4"))
    if not parts: raise SystemExit("tidak ada bagian-*.mp4 di " + str(parts_dir))
    sb = render.load_sb(str(story / "storyboard.json")); tmp = tempfile.mkdtemp()
    try:
        voice, clips = render.ensure_durations(sb, tmp)
        wav, total = render.mix_audio(sb, tmp, voice, clips)
        lst = os.path.join(tmp, "list.txt"); open(lst, "w").write("".join(f"file '{p.resolve()}'\n" for p in parts))
        silent = os.path.join(tmp, "silent.mp4")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", silent], check=True)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", silent, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                        "-shortest", "-movflags", "+faststart", str(out)], check=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"Selesai: {out} ({total:.1f} dtk, {len(parts)} bagian)")


def main_bagi(argv):
    print(json.dumps(bagi(argv[0], argv[1] if len(argv) > 1 else 8), separators=(",", ":"))); return 0


def main_bagian(argv):
    render_bagian(argv[0], argv[1], argv[2], argv[3]); return 0


def main_gabung(argv):
    gabung(argv[0], argv[1]); return 0
