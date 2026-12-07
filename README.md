# cerita-engine

Pipeline berlangganan GitHub untuk membuat Shorts animasi cerita ("kisah nyata dengan twist"),
dari **ide → naskah → storyboard → suara → render MP4 → QA → paket upload**.

## Langkah 1–2 (sudah jadi): ide & naskah
```bash
make validasi                       # cek semua naskah (7 beat, jumlah kata, hook, angka, kutipan)
python -m engine.cli ide "tema"     # 5 kartu ide (butuh ANTHROPIC_API_KEY), atau isi ide.md manual
```
Alur membuat cerita baru:
1. `stories/002-slug/ide.md` — pakai format di `stories/001-minapadi/ide.md`.
2. `stories/002-slug/fakta.md` — tiap klaim punya sumber. Belum terverifikasi → tandai.
3. `stories/002-slug/naskah.md` — 7 beat (`prompts/naskah.md` bisa ditempel ke Claude).
4. `make validasi` sampai hijau. Push → GitHub Actions `ci` memeriksa otomatis.

Contoh lengkap: `stories/001-minapadi/` (144 kata, ±53 detik).

Lihat `docs/ROADMAP.md` untuk langkah 3–7.

## Langkah 3 (sudah jadi): storyboard
```bash
python -m engine.cli storyboard stories/001-minapadi      # buat storyboard.json dari naskah.md
python -m engine.cli cek-storyboard stories/001-minapadi/storyboard.json
```
- Kalimat dipecah jadi scene 1–2 kalimat; kutipan pengejek otomatis jadi bubble + kamera `dekat`.
- `**kata**` di naskah → huruf kapital (caption kuning). Angka berunit (mis. "22 juta") → teks besar di payoff.
- Kustomisasi tokoh/set/suara: buat `stories/NNN/tokoh.json` (lihat `DEFAULT` di `engine/storyboard.py`).
- `storyboard.json` boleh disunting manual; `cek-storyboard` memastikan skemanya tetap valid untuk renderer.

## Langkah 4 (sudah jadi): suara
```bash
python -m engine.cli suara stories/001-minapadi
```
Sumber suara, yang pertama ditemukan dipakai:
1. `suara/01.wav, 02.wav ...` — satu rekaman per scene (paling mudah disunting; teks & target detik ada di `suara/naskah-rekam.txt`)
2. `suara/voice.wav` — satu rekaman penuh (durasi scene dibagi sebanding jumlah kata)
3. TTS otomatis: `edge-tts` (online, `pip install edge-tts`), lalu `espeak-ng` (offline)
4. Tanpa suara — durasi dari jumlah kata

Hasil: `suara/narasi.wav` (tiap scene di-pad ke durasinya), `suara/manifest.json`, dan `durasi` + `voice`
ditulis ke `storyboard.json`. Rekaman suara sendiri paling aman terhadap kebijakan konten berulang YouTube.

## Langkah 5 (sudah jadi): render
```bash
python -m engine.cli sheet  stories/001-minapadi          # contact sheet satu frame per scene -> out/001-minapadi-sheet.png
python -m engine.cli frame  stories/001-minapadi 4 1.2    # satu frame penuh: scene 4, detik 1.2 -> out/001-minapadi-s4.png
python -m engine.cli render stories/001-minapadi          # MP4 1080x1920 30 fps -> out/001-minapadi.mp4
```
Butuh Pillow, numpy, ffmpeg. Video ±1 menit selesai ±70 detik di 2 core. Biasakan jalankan `sheet`/`frame` dulu sebelum `render`.
Set tersedia: kota, desa, **sawah**, istana, laut, gurun, ruangan, malam. Props baru: **ikan**, **padi**
(selain guci, peti, papan, bola, lonceng, meja, pohon, batu, koin, kapal, teks).
Dekor per beat diatur di `stories/NNN/tokoh.json` (kunci `set` dan `dekor`).


## Render 3D (utama)
```
NODE_PATH=/opt/node22/lib/node_modules python -m engine.cli render3d stories/001-minapadi
```
WebGL kustom di Chromium headless (`web/`), 720x1280 MSAA di-scale ke 1080x1920, tanpa GPU: ±0,45 dtk/frame (video 1 menit ±13 menit). Butuh node, playwright, chromium, ffmpeg. Audio dicampur oleh `engine/render.py:mix_audio`.
Debug: `node web/render.js frame <storyboard.json> <scene> <detik> out.png`.

## Langkah 6 (sudah jadi): QA
```
python -m engine.cli qa stories/001-minapadi [out/001-minapadi.mp4]   # -> stories/.../qa.md, kode keluar 1 bila GAGAL
```
Memeriksa naskah, `fakta.md` (klaim bertanda PERLU = GAGAL), storyboard, dan video (resolusi, fps, audio, volume, frame hitam/beku).

## Langkah 7 (sudah jadi): paket upload
```
python -m engine.cli paket stories/001-minapadi [video.mp4] [--paksa]
```
Menghasilkan `out/upload-001-minapadi/`: video, thumbnail, 3 judul, deskripsi (+ catatan dramatisasi & sumber), hashtag, checklist. Ditolak jika QA GAGAL.

## Render di GitHub (Actions)
1. Push repo ini ke GitHub (pastikan `stories/<cerita>/storyboard.json` dan `stories/<cerita>/suara/voice.mp3` ikut ter-commit).
2. Buka tab **Actions → render → Run workflow**, isi folder cerita (mis. `stories/001-minapadi`).
3. Render berjalan paralel (isi `bagian`, default 12 job): ±6–10 menit. Unduh **Artifacts** (`video-<nomor>`): video penuh, folder `upload-<cerita>` (tanpa salinan video), dan `qa.md`.

## Unzip langsung di GitHub
Upload `cerita-engine-final.zip` ke root repo (Add file → Upload files). Workflow **unzip** mengekstraknya, meng-commit isinya, dan menghapus zip. Folder `.github/workflows` hanya ikut terekstrak jika ada secret `PUSH_TOKEN` (PAT dengan izin `repo` + `workflow`); selain itu salin `render.yml` secara manual.
