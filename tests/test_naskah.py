import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from engine import naskah

ROOT = pathlib.Path(__file__).parent.parent


def test_semua_naskah_valid():
    files = list((ROOT / "stories").glob("*/naskah.md"))
    assert files
    for f in files:
        err, _ = naskah.validate(naskah.parse(f))
        assert not err, (f, err)


def test_beat_kosong_ditolak(tmp_path):
    p = tmp_path / "n.md"
    p.write_text("# x\n## 1. Hook\nhalo\n", encoding="utf-8")
    err, _ = naskah.validate(naskah.parse(p))
    assert any("kosong" in e for e in err)


def test_storyboard_valid_dan_bubble():
    from engine import storyboard as S
    n = naskah.parse(ROOT / "stories/001-minapadi/naskah.md")
    sb = S.build(n)
    err, warn = S.validate(sb)
    assert not err and not warn, (err, warn)
    assert 7 <= len(sb["scenes"]) <= 14
    assert any(s.get("bubble") for s in sb["scenes"])
    assert sb["scenes"][-1]["efek"] == "kilat"
    assert "RATUSAN" in sb["scenes"][0]["narasi"]


def test_kutipan_tidak_terpotong():
    from engine import storyboard as S
    s = S.sentences('Dia tertawa. "Ikan di sawah? Padimu dimakan!" Lalu pergi.')
    assert any(x.startswith('"Ikan di sawah?') or '"Ikan di sawah? Padimu dimakan!"' in x for x in s)


def _salin_cerita(tmp_path):
    import shutil
    d = tmp_path / "c"; d.mkdir()
    for f in ("naskah.md", "storyboard.json"):
        shutil.copy(ROOT / "stories/001-minapadi" / f, d / f)
    return d


def test_suara_tanpa_suara_pakai_estimasi(tmp_path, monkeypatch):
    import json
    from engine import suara
    monkeypatch.setattr(suara.shutil, "which", lambda x: None)  # tidak ada TTS
    d = _salin_cerita(tmp_path)
    m = suara.buat(d)
    assert m["mode"] == "tanpa-suara" and m["total"] > 40
    assert (d / "suara/naskah-rekam.txt").exists()
    sb = json.loads((d / "storyboard.json").read_text(encoding="utf-8"))
    assert all("durasi" in s for s in sb["scenes"]) and "voice" not in sb


def test_suara_per_scene_mengatur_durasi(tmp_path):
    import json, shutil, subprocess
    if not shutil.which("ffmpeg"):
        return
    from engine import suara
    d = _salin_cerita(tmp_path)
    n = len(json.loads((d / "storyboard.json").read_text(encoding="utf-8"))["scenes"])
    (d / "suara").mkdir()
    for i in range(1, n + 1):
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "sine=f=300:d=2",
                        str(d / f"suara/{i:02d}.wav")], check=True)
    m = suara.buat(d)
    assert m["mode"] == "per-scene"
    assert abs(m["total"] - n * (2 + suara.PAD)) < 0.5
    assert abs(suara.dur(d / "suara/narasi.wav") - m["total"]) < 0.3


def test_render_frame_ukuran_dan_set_sawah():
    from engine import render, storyboard as S
    sb = S.build(naskah.parse(ROOT / "stories/001-minapadi/naskah.md"),
                 __import__("json").loads((ROOT / "stories/001-minapadi/tokoh.json").read_text(encoding="utf-8")))
    assert not S.validate(sb)[0]
    for s in sb["scenes"]: s["durasi"] = 3.0
    im = render.frame_at(sb, 3, 1.2)  # scene bubble
    assert im.size == (1080, 1920)
    assert sb["scenes"][0]["set"] == "sawah"


def test_bagi_menutup_semua_scene():
    from pathlib import Path
    from engine import render3d
    story = Path(__file__).resolve().parent.parent / "stories" / "001-minapadi"
    if not (story / "storyboard.json").exists(): return
    m = render3d.bagi(str(story), 12)["include"]
    assert m[0]["dari"] == 0 and all(a["sampai"] == b["dari"] for a, b in zip(m, m[1:]))
    assert m[-1]["sampai"] == len(render3d.render.load_sb(str(story / "storyboard.json"))["scenes"]) and len(m) <= 12
