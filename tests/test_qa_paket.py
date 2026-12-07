import sys, pathlib, json
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from engine import qa, paket

ROOT = pathlib.Path(__file__).parent.parent
S = ROOT / "stories/001-minapadi"


def test_fakta_belum_verif_digagalkan(tmp_path):
    (tmp_path / "fakta.md").write_text("| klaim | PERLU 1 SUMBER LAGI | x |\n", encoding="utf-8")
    assert any(t == "GAGAL" for t, _ in qa.cek_fakta(tmp_path))


def test_fakta_ok(tmp_path):
    (tmp_path / "fakta.md").write_text("| klaim | terverifikasi | http://a.b |\n", encoding="utf-8")
    assert qa.cek_fakta(tmp_path) == [("OK", "semua klaim di fakta.md terverifikasi")]


def test_cek_storyboard_dan_naskah():
    assert not [x for x in qa.cek_naskah(S) if x[0] == "GAGAL"]
    assert any("durasi" in m for _, m in qa.cek_storyboard(S))


def test_ide_dan_sumber():
    ide = paket.baca_ide(S)
    assert ide["judul"] and len(paket.judul(ide, "x")) == 3
    assert all(u.startswith("http") for u in paket.sumber(S))


def test_adegan_dan_aksi_baru_valid():
    from engine import storyboard
    sb = json.loads((S / "storyboard.json").read_text(encoding="utf-8"))
    aksi = {x for s in sb["scenes"] for a in s["aktor"] for x in (a.get("aksi"), a.get("aksi_akhir"))}
    assert {"gali", "semprot", "tuang", "angkat", "perut", "melongok"} <= aksi
    assert any(p["jenis"] == "parit" for s in sb["scenes"] for p in s.get("props", []))
    assert isinstance(sb["scenes"][5]["kamera"], dict)           # kamera kunci-frame
    assert all(s["durasi"] > 0 for s in sb["scenes"])
    assert max(len(s["aktor"]) for s in sb["scenes"]) <= 6
