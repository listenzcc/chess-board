# -*- coding: utf-8 -*-
"""
make_video.py — 根据 scenes.json 生成旁白音频、时间轴、逐帧捕获并合成视频。

子命令:
  tts      为每个分段生成 edge-tts 旁白 mp3 并测时长
  timeline 计算各分段起止时间，写 output/timeline.json（舞台页与捕获共用）
  audio    合成完整音轨（旁白 + 轻环境垫乐）-> output/audio.wav
  probe    在指定时间点抓几帧 -> output/probe/  （用于快速检查视觉效果）
  frames   逐帧离线捕获 -> output/frames/       （支持断点续跑）
  encode   ffmpeg 合成 -> output/ai-chess-toy-story.mp4
  all      tts -> timeline -> audio -> frames -> encode
"""
import argparse
import asyncio
import base64
import functools
import http.server
import json
import subprocess
import sys
import threading
import time
import urllib.request
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE / "output"
TTS_DIR = OUT / "tts"
FRAMES_DIR = OUT / "frames"
PROBE_DIR = OUT / "probe"
CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]
SR = 48000
CDP_PORT = 9444
HTTP_PORT = 8765


def load_scenes():
    return json.loads((HERE / "scenes.json").read_text(encoding="utf-8"))


def ffmpeg_exe():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def run(cmd, **kw):
    p = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if p.returncode != 0:
        raise RuntimeError(f"cmd failed: {cmd}\n{p.stdout}\n{p.stderr}")
    return p


# ---------------------------------------------------------------- tts
async def _synthesize(text, voice, rate, out_path):
    import edge_tts
    com = edge_tts.Communicate(text, voice, rate=rate)
    await com.save(str(out_path))


def cmd_tts(args):
    scenes = load_scenes()
    meta = scenes["meta"]
    TTS_DIR.mkdir(parents=True, exist_ok=True)
    for seg in scenes["segments"]:
        text = seg.get("tts") or seg.get("text")
        if not text:
            print(f"[tts] skip {seg['id']} (no text)")
            continue
        mp3 = TTS_DIR / f"{seg['id']}.mp3"
        if mp3.exists() and not args.force:
            print(f"[tts] exists {mp3.name}")
        else:
            print(f"[tts] synth {seg['id']} ...")
            for attempt in range(4):
                try:
                    asyncio.run(_synthesize(text, meta["voice"], meta.get("rate", "+0%"), mp3))
                    break
                except Exception as e:
                    print(f"    retry {attempt + 1}: {e}")
                    time.sleep(2 + attempt * 2)
            else:
                raise RuntimeError(f"tts failed: {seg['id']}")
        # mp3 -> wav -> duration
        wav = TTS_DIR / f"{seg['id']}.wav"
        run([ffmpeg_exe(), "-y", "-i", str(mp3), "-ac", "1", "-ar", str(SR), str(wav)])
        with wave.open(str(wav), "rb") as w:
            dur = w.getnframes() / w.getframerate()
        print(f"    {seg['id']}: {dur:.2f}s")
        seg["_ttsDur"] = dur
        seg["_ttsPath"] = str(wav)

    (OUT / "tts_durations.json").write_text(
        json.dumps({s["id"]: s.get("_ttsDur", 0) for s in scenes["segments"]}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    # 保存带时长的中间结果供 timeline 使用
    (OUT / "scenes_with_tts.json").write_text(json.dumps(scenes, ensure_ascii=False), encoding="utf-8")
    print("[tts] done")


# ---------------------------------------------------------------- timeline
def cmd_timeline(args):
    if args.fps:
        fps = args.fps
    else:
        fps = load_scenes()["meta"]["fps"]
    scenes = load_scenes()
    meta = scenes["meta"]
    durs = json.loads((OUT / "tts_durations.json").read_text(encoding="utf-8"))

    pre = meta.get("prePad", 0.4)
    post = meta.get("postPad", 0.65)
    lead = meta.get("leadIn", 1.1)
    tail = meta.get("tailOut", 2.2)
    endcard_dur = meta.get("endcardDuration", 5.0)

    t = 0.0
    segs_out = []
    segs = scenes["segments"]
    for i, seg in enumerate(segs):
        tts_dur = durs.get(seg["id"], 0.0)
        has_tts = tts_dur > 0.05
        if seg["kind"] == "endcard":
            dur = endcard_dur
            audio_offset = None
        elif seg["kind"] == "outro":
            dur = pre + tts_dur + 1.4 + tail
            audio_offset = pre
        else:
            dur = max(pre + tts_dur + post, 2.4)
            audio_offset = pre
            if i == 0:
                dur += lead
                audio_offset += lead
        segs_out.append({
            **{k: v for k, v in seg.items() if not k.startswith("_")},
            "start": round(t, 4),
            "end": round(t + dur, 4),
            "ttsStart": round(t + audio_offset, 4) if audio_offset is not None else None,
            "ttsDur": round(tts_dur, 4),
        })
        t += dur

    total = round(t, 4)
    tl = {
        "fps": fps,
        "width": meta["width"],
        "height": meta["height"],
        "total": total,
        "segments": segs_out,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "timeline.json").write_text(json.dumps(tl, ensure_ascii=False, indent=1), encoding="utf-8")
    n_frames = int(round(total * fps))
    print(f"[timeline] total {total:.1f}s = {n_frames} frames @ {fps}fps -> output/timeline.json")


# ---------------------------------------------------------------- audio
def make_bed(total_s):
    n = int(total_s * SR)
    t = np.arange(n) / SR
    chords = [
        [110.00, 164.81, 246.93, 261.63],   # Am add9
        [87.31, 130.81, 164.81, 220.00],    # F maj7
        [130.81, 164.81, 196.00, 246.93],   # C maj7
        [98.00, 146.83, 164.81, 246.93],    # G6
    ]
    chord_len = 14.0
    bed = np.zeros(n)
    k = 0
    t0 = 0.0
    while t0 < total_s:
        freqs = chords[k % len(chords)]
        seg_n = int(min(chord_len + 3.0, total_s - t0 + 3.0) * SR)
        if seg_n <= 0:
            break
        idx0 = int(t0 * SR)
        tt = np.arange(seg_n) / SR
        env = np.ones(seg_n)
        atk = int(3.0 * SR); rel = int(3.0 * SR)
        env[:atk] = np.linspace(0, 1, atk)
        env[-rel:] *= np.linspace(1, 0, rel)
        seg = np.zeros(seg_n)
        for f in freqs:
            for kk, amp in [(1, 1.0), (2, 0.32), (3, 0.10)]:
                seg += amp * np.sin(2 * np.pi * f * kk * tt + 0.7 * k + kk)
        seg /= (len(freqs) * 1.42)
        trem = 0.85 + 0.15 * np.sin(2 * np.pi * 0.09 * tt + k)
        end = min(idx0 + seg_n, n)
        bed[idx0:end] += (seg * env * trem)[: end - idx0]
        t0 += chord_len
        k += 1
    # 空气感：低通噪声
    rng = np.random.default_rng(7)
    noise = rng.standard_normal(n)
    alpha = 0.015
    lp = np.empty(n)
    acc = 0.0
    # 分块一阶低通，避免整段循环过慢
    step = SR
    for s0 in range(0, n, step):
        e0 = min(s0 + step, n)
        seg = noise[s0:e0]
        out = np.empty_like(seg)
        a = acc
        for i, v in enumerate(seg):
            a += alpha * (v - a)
            out[i] = a
        lp[s0:e0] = out
        acc = a
    bed += lp * 2.2
    # 全局包络
    master_env = np.ones(n)
    fi = int(5 * SR); fo = int(6 * SR)
    master_env[:fi] = np.linspace(0, 1, fi)
    master_env[-fo:] *= np.linspace(1, 0, fo)
    bed *= master_env
    bed /= max(1e-9, np.max(np.abs(bed)))
    return bed * 0.055


def cmd_audio(args):
    tl = json.loads((OUT / "timeline.json").read_text(encoding="utf-8"))
    total = tl["total"]
    n = int(total * SR) + SR
    master = np.zeros(n)

    peak = 0.0
    wavs = []
    for seg in tl["segments"]:
        wav = TTS_DIR / f"{seg['id']}.wav"
        if not wav.exists() or seg.get("ttsStart") is None:
            continue
        with wave.open(str(wav), "rb") as w:
            assert w.getframerate() == SR and w.getnchannels() == 1
            data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
        peak = max(peak, np.max(np.abs(data)) if len(data) else 0)
        wavs.append((seg, data))
    if peak == 0:
        peak = 1.0
    gain = 0.82 / peak

    fade = int(0.012 * SR)
    for seg, data in wavs:
        data = data * gain
        data[:fade] *= np.linspace(0, 1, fade)
        data[-fade:] *= np.linspace(1, 0, fade)
        i0 = int(seg["ttsStart"] * SR)
        i1 = min(i0 + len(data), n)
        master[i0:i1] += data[: i1 - i0]

    # 本片只保留清晰旁白，不加环境垫乐，避免长时间低频掩盖专业术语。
    master = np.clip(master, -0.98, 0.98)

    stereo = np.stack([master, master], axis=1)
    pcm = (stereo * 32767).astype(np.int16)
    out_wav = OUT / "audio.wav"
    with wave.open(str(out_wav), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"[audio] {out_wav} ({total:.1f}s)")


# ---------------------------------------------------------------- capture
class CDP:
    def __init__(self, ws_url):
        import websocket
        self.ws = websocket.create_connection(ws_url, timeout=300)
        self.id = 0

    def send(self, method, params=None, await_timeout=120):
        self.id += 1
        mid = self.id
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        deadline = time.time() + await_timeout
        while time.time() < deadline:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error {method}: {msg['error']}")
                return msg.get("result", {})
        raise TimeoutError(f"CDP timeout: {method}")

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass


def find_chrome():
    for c in CHROME_CANDIDATES:
        if Path(c).exists():
            return c
    raise FileNotFoundError("chrome/edge not found")


def start_chrome(args):
    profile = OUT / "_chrome_profile"
    profile.mkdir(parents=True, exist_ok=True)
    exe = find_chrome()
    angle = args.angle or "swiftshader"
    cmd = [
        exe,
        "--headless=new",
        f"--remote-debugging-port={CDP_PORT}",
        f"--user-data-dir={profile}",
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-scrollbars",
        f"--window-size={args.width},{args.height}",
        "--force-device-scale-factor=1",
        "--mute-audio",
        f"--use-gl=angle",
        f"--use-angle={angle}",
        "--enable-unsafe-swiftshader",
        "--disable-component-extensions-with-background-pages",
        "about:blank",
    ]
    print("[chrome]", " ".join(cmd[1:6]), "...")
    proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        time.sleep(0.5)
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json/version", timeout=2)
            return proc
        except Exception:
            continue
    raise RuntimeError("chrome devtools port not reachable")


def connect_page(url, width, height):
    req = urllib.request.Request(
        f"http://127.0.0.1:{CDP_PORT}/json/new?{url}", method="PUT"
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        target = json.loads(r.read().decode())
    cdp = CDP(target["webSocketDebuggerUrl"])
    cdp.send("Page.enable")
    cdp.send("Runtime.enable")
    cdp.send("Emulation.setDeviceMetricsOverride", {
        "width": width, "height": height, "deviceScaleFactor": 1, "mobile": False
    })
    return cdp


def eval_js(cdp, expr, timeout=180):
    res = cdp.send("Runtime.evaluate", {
        "expression": expr,
        "awaitPromise": True,
        "returnByValue": True,
    }, await_timeout=timeout)
    return res.get("result", {})


def start_static_server():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(HERE))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", HTTP_PORT), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def capture_frames(args, times=None, out_dir=None):
    tl = json.loads((OUT / "timeline.json").read_text(encoding="utf-8"))
    fps = tl["fps"]
    width, height = tl["width"], tl["height"]
    total = tl["total"]
    out_dir = out_dir or FRAMES_DIR
    out_dir.mkdir(parents=True, exist_ok=True)

    server = start_static_server()
    proc = start_chrome(args)
    cdp = None
    try:
        page_url = f"http://127.0.0.1:{HTTP_PORT}/stage.html"
        cdp = connect_page(page_url, width, height)
        print("[capture] waiting stage ready ...")
        t0 = time.time()
        while time.time() - t0 < 180:
            v = eval_js(cdp, "window.__stageReady === true", timeout=30).get("value")
            if v:
                break
            time.sleep(1)
        else:
            raise RuntimeError("stage not ready")

        if times is None:
            n_frames = int(round(total * fps))
            times = [i / fps for i in range(n_frames)]
        print(f"[capture] {len(times)} frames -> {out_dir}")
        t0 = time.time()
        done = 0
        for i, ft in enumerate(times):
            name = f"{i:06d}.jpg" if times is not None and len(times) > 9000 else f"{int(round(ft * fps)):06d}.jpg"
            fp = out_dir / name
            if fp.exists() and fp.stat().st_size > 0 and not args.force:
                done += 1
                continue
            eval_js(cdp, f"window.__seek({ft:.5f})", timeout=60)
            shot = cdp.send("Page.captureScreenshot", {"format": "jpeg", "quality": 90})
            fp.write_bytes(base64.b64decode(shot["data"]))
            done += 1
            if done % 100 == 0:
                rate = done / (time.time() - t0)
                eta = (len(times) - done) / max(rate, 1e-6)
                print(f"    {done}/{len(times)}  {rate:.1f} fps  eta {eta/60:.1f} min", flush=True)
        print(f"[capture] done in {(time.time() - t0) / 60:.1f} min")
    finally:
        if cdp:
            cdp.close()
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
        server.shutdown()
        server.server_close()


def cmd_frames(args):
    capture_frames(args)


def cmd_probe(args):
    times = [float(x) for x in args.times.split(",")]
    capture_frames(args, times=times, out_dir=PROBE_DIR)


def cmd_seq(args):
    """连续时间序列抓帧，用于检查闪烁（帧间差脉冲 / 隔帧交替）。"""
    tl = json.loads((OUT / "timeline.json").read_text(encoding="utf-8"))
    fps = tl["fps"]
    seq_dir = OUT / "seq"
    if seq_dir.exists():
        import shutil
        shutil.rmtree(seq_dir, ignore_errors=True)
    times = [args.start + i / fps for i in range(args.count)]
    capture_frames(args, times=times, out_dir=seq_dir)
    # 定量分析
    import glob
    fs = sorted(glob.glob(str(seq_dir / "*.jpg")))
    arrs = [np.asarray(__import__("PIL.Image", fromlist=["Image"]).open(f).convert("L"), dtype=np.float32) for f in fs]
    ds = [float(np.abs(arrs[i] - arrs[i - 1]).mean()) for i in range(1, len(arrs))]
    hi = [float((np.abs(arrs[i] - arrs[i - 1]) > 25).mean() * 100) for i in range(1, len(arrs))]
    d2 = [float(np.abs(arrs[i] - arrs[i - 2]).mean()) for i in range(2, len(arrs))]
    print(f"[seq] frames={len(fs)} mean={np.mean(ds):.3f} max={max(ds):.3f} "
          f"pulse_ratio={max(ds)/np.mean(ds):.2f} hi% avg={np.mean(hi):.2f} max={max(hi):.2f} "
          f"d2/d1={np.mean(d2)/np.mean(ds):.2f}")
    print("[seq] diffs:", " ".join(f"{x:.2f}" for x in ds))


# ---------------------------------------------------------------- encode
def cmd_encode(args):
    tl = json.loads((OUT / "timeline.json").read_text(encoding="utf-8"))
    fps = tl["fps"]
    out_mp4 = OUT / "graph-readme.mp4"
    cmd = [
        ffmpeg_exe(), "-y",
        "-framerate", str(fps),
        "-i", str(FRAMES_DIR / "%06d.jpg"),
        "-i", str(OUT / "audio.wav"),
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        "-shortest",
        str(out_mp4),
    ]
    print("[encode]", " ".join(cmd[:9]), "...")
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        print(p.stderr[-3000:])
        raise RuntimeError("encode failed")
    size_mb = out_mp4.stat().st_size / 1e6
    print(f"[encode] {out_mp4}  {size_mb:.1f} MB")


def cmd_all(args):
    cmd_tts(args)
    cmd_timeline(args)
    cmd_audio(args)
    cmd_frames(args)
    cmd_encode(args)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="重新生成已存在的产物")
    ap.add_argument("--fps", type=float, default=None, help="覆盖 fps")
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=720)
    ap.add_argument("--angle", type=str, default=None, help="swiftshader | d3d11")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("tts")
    sub.add_parser("timeline")
    sub.add_parser("audio")
    sub.add_parser("frames")
    p_probe = sub.add_parser("probe")
    p_probe.add_argument("--times", type=str, default="2,10,20,30")
    p_seq = sub.add_parser("seq")
    p_seq.add_argument("--start", type=float, default=165.0)
    p_seq.add_argument("--count", type=int, default=40)
    sub.add_parser("encode")
    sub.add_parser("all")
    args = ap.parse_args()

    {
        "tts": cmd_tts,
        "timeline": cmd_timeline,
        "audio": cmd_audio,
        "frames": cmd_frames,
        "probe": cmd_probe,
        "seq": cmd_seq,
        "encode": cmd_encode,
        "all": cmd_all,
    }[args.cmd](args)


if __name__ == "__main__":
    main()
