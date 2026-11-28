# Yumiko Black Sesame Mix Oil Plus: โปรเจกต์วิดีโอโปรโมท

วิดีโอแนวตั้ง 1080×1920 ที่ 30 fps ยาว 37 วินาที สำหรับ TikTok / Reels / Shorts
มีกระปุกหมุนแบบ 3D สมจริง กราฟิกไอคอนสรรพคุณ ส่วนประกอบ โปรโมชั่น และปิดการขาย

ไฟล์ผลลัพธ์: `output/yumiko_black_sesame_promo.mp4` (ภาพปก: `output/cover.jpg`)

---

## 1. วิธีการทำงาน (ภาพรวม)

```
assets/img/jar_front.png ─┐
src/back_label.html ──────┼─► tools/render_jar.py ─► build/jar/f####.webp  (กระปุกหมุน 1 ภาพต่อเฟรม)
tools/timeline.py ────────┘            │
                                       ▼
src/promo.html (กราฟิก + แอนิเมชัน) ─► tools/capture.js ─► build/video_silent.mp4
tools/make_audio.py ─► build/audio.wav ──────────────┐            │
                                                     ▼            ▼
                                  ffmpeg (loudnorm -14 LUFS) ─► output/yumiko_black_sesame_promo.mp4
```

- **กระปุกหมุน 3D** (`tools/render_jar.py`): นำภาพกระปุกด้านหน้ามาห่อรอบทรงกระบอก (surface of revolution)
  แต่ละคอลัมน์พิกเซลคำนวณมุม θ = asin((x−cx)/r) แล้ว sample ภาพที่มุม θ + มุมหมุน
  ด้านหลังฉลากใช้ภาพที่ออกแบบใน `src/back_label.html` แสงสะท้อนถูกตรึงไว้กับกล้อง
  และช่วงที่หมุนเร็วจะมี motion blur
- **Motion graphics** (`src/promo.html`): HTML/CSS/JS ที่มีฟังก์ชัน `renderFrame(f)` แบบ deterministic
  (ไม่มี animation ที่อิงเวลาจริง) จึง render ซ้ำได้ผลเหมือนเดิมทุกครั้ง
- **Timeline** (`tools/timeline.py`): เวลาของแต่ละฉากและกราฟมุมหมุนของกระปุก
  ส่งออกเป็น `build/timeline.json` ให้ HTML อ่าน
- **เสียง** (`tools/make_audio.py`): เพลงและเสียงประกอบสังเคราะห์ด้วย numpy ทั้งหมด
  ไม่มี sample และไม่มีเพลงติดลิขสิทธิ์ จังหวะเสียงตรงกับกราฟิก
- **Render** (`tools/capture.js`): Playwright + Chromium จับภาพทีละเฟรมแล้วส่งเข้า ffmpeg (libx264, CRF 17)

## 2. ลำดับฉาก

| เวลา | ฉาก | ตั้งค่าใน |
|---|---|---|
| 0–3.6s | Hook: "ปวดเข่า? ขึ้นลงบันไดลำบาก? ข้อฝืด เดินไม่คล่อง?" | `#sHook` |
| 3.6–8.4s | แฟลช + กระปุกหมุนเข้า เปิดตัวสินค้า | `#sReveal` |
| 8.4–19.4s | กระปุกหมุน 360° + ไอคอนสรรพคุณ 6 ข้อ | `#sBen`, `BENEFITS` |
| 19.4–25.4s | ส่วนประกอบ 5 ชนิด + 0% น้ำตาล/ไขมันทรานส์/คอเลสเตอรอล | `#sIng`, `INGREDIENTS` |
| 25.4–31.4s | โปรฯ 1 กระปุก 290.- ส่งฟรี เซตทดลอง 90 ซอฟท์เจล | `#sPromo` |
| 31.4–37s | ปิดการขาย: ปุ่มสั่งซื้อ + ข้อความตามกฎหมาย | `#sCta`, `CONFIG` |

## 3. โครงสร้างไฟล์

```
promo-video/
├── README.md
├── render.sh                 สคริปต์ build ทั้งหมดในคำสั่งเดียว
├── package.json              Node dependency (playwright) + npm scripts
├── requirements.txt          Python dependencies
├── src/
│   ├── promo.html            Motion graphics / animation ทุกฉาก + ข้อความที่แก้ได้
│   ├── back_label.html       อาร์ตเวิร์กฉลากด้านหลังกระปุก (2268×1295)
│   └── fonts.css             @font-face ของ Kanit (ไทย + ละติน)
├── tools/
│   ├── timeline.py           เวลาฉาก + มุมหมุนกระปุก
│   ├── render_jar.py         ตัว render กระปุกหมุน 3D
│   ├── shot_back.js          จับภาพ back_label.html → build/back_label.png
│   ├── make_audio.py         สังเคราะห์เพลง + SFX → build/audio.wav
│   └── capture.js            render เฟรม → วิดีโอ หรือภาพนิ่งสำหรับตรวจ
├── assets/
│   ├── img/                  ภาพสินค้าและภาพส่วนประกอบ (ของเจ้าของแบรนด์)
│   └── fonts/                Kanit .woff2 + OFL-LICENSE.txt
├── build/                    ไฟล์ระหว่างทาง (สร้างใหม่ได้)
│   ├── timeline.json
│   ├── back_label.png
│   └── audio.wav             เสียงที่ใช้ในวิดีโอ (ก่อน loudnorm)
└── output/
    ├── yumiko_black_sesame_promo.mp4
    └── cover.jpg
```

`build/jar/` (ภาพกระปุก 1,003 เฟรม ~100 MB) และ `build/video_silent.mp4` ไม่ได้ใส่ไว้ใน ZIP
เพราะสร้างใหม่ได้ด้วย `python3 tools/render_jar.py` (ประมาณ 10 นาที) และ `node tools/capture.js video`

## 4. สิ่งที่ต้องติดตั้ง

| โปรแกรม | เวอร์ชันที่ใช้ทดสอบ |
|---|---|
| Python | 3.10 ขึ้นไป (ใช้ numpy, Pillow, opencv-python-headless; scipy ไม่บังคับ) |
| Node.js | 18 ขึ้นไป (ทดสอบบน 22) |
| Playwright | 1.63.0 + Chromium |
| ffmpeg | 6.x (ต้องมี libx264 และ aac) |

```bash
cd promo-video
python3 -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
npm install
npx playwright install chromium
```

ffmpeg: macOS `brew install ffmpeg` · Ubuntu `sudo apt install ffmpeg` · Windows `winget install ffmpeg`

## 5. วิธีรัน

**Build ทั้งหมด** (ใช้เวลาประมาณ 15–20 นาที ขึ้นกับเครื่อง)

```bash
./render.sh            # Windows: รันผ่าน Git Bash หรือ WSL
```

**รันทีละขั้น**

```bash
python3 tools/timeline.py          # 1. build/timeline.json
node tools/shot_back.js            # 2. build/back_label.png
python3 tools/render_jar.py        # 3. build/jar/f####.webp
python3 tools/make_audio.py        # 4. build/audio.wav
node tools/capture.js video        # 5. build/video_silent.mp4
ffmpeg -y -i build/video_silent.mp4 -i build/audio.wav \
  -af "loudnorm=I=-14:TP=-1.0:LRA=11" -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest \
  -movflags +faststart output/yumiko_black_sesame_promo.mp4   # 6. รวมภาพ+เสียง
```

**ตรวจภาพนิ่งเร็ว ๆ** (หมายเลขเฟรม = วินาที × 30):

```bash
node tools/capture.js stills 30,150,400,700,860,1050     # → build/stills/f####.png
python3 tools/render_jar.py --only 400                   # render กระปุกเฉพาะเฟรม 400
```

**เปิดดูแบบ interactive**: เปิด `src/promo.html` ผ่าน local server (เช่น `python3 -m http.server`
ที่โฟลเดอร์ `promo-video` แล้วเข้า `http://localhost:8000/src/promo.html`)
จากนั้นเรียก `renderFrame(300)` ใน DevTools console (ต้อง render กระปุกและ timeline ไว้ก่อน)

## 6. การแก้ไขที่ใช้บ่อย

| ต้องการแก้ | ไฟล์ / ตำแหน่ง | ต้อง render ใหม่ขั้นไหน |
|---|---|---|
| ข้อความปุ่มสั่งซื้อ (LINE, เพจ, ร้านค้า) | `CONFIG` ใน `src/promo.html` | 5–6 |
| สรรพคุณ / ไอคอน | `BENEFITS`, `ICONS` ใน `src/promo.html` | 5–6 |
| ส่วนประกอบ | `INGREDIENTS` ใน `src/promo.html` | 5–6 |
| ราคา / โปรโมชั่น | `#priceBanner`, `#stamp`, `#promoBar` ใน `src/promo.html` | 5–6 |
| ตำแหน่ง / ขนาดกระปุกแต่ละฉาก | `JAR_KEYS` ใน `src/promo.html` | 5–6 |
| เวลาฉาก / การหมุน | `SCENES`, `jar_angle()` ใน `tools/timeline.py` | 1, 3, 4, 5, 6 (และปรับเวลา animation ใน `promo.html`) |
| ฉลากด้านหลังกระปุก | `src/back_label.html` | 2, 3, 5, 6 |
| เพลง / เสียงประกอบ | `tools/make_audio.py` | 4, 6 |

> ถ้าเปลี่ยนความยาวฉาก เวลาเริ่มของแต่ละ animation ใน `promo.html` (เช่น `prog(t, 26.6, .35)`)
> และเวลาของ SFX ใน `make_audio.py` ต้องเลื่อนตามด้วย

## 7. ข้อควรระวังด้านเนื้อหาโฆษณา

- ข้อความสรรพคุณใช้คำว่า "บำรุง…" แทน "ป้องกัน/รักษา/ลดปวด" ตามแนวทางโฆษณาผลิตภัณฑ์เสริมอาหารของ อย.
- ฉากสุดท้ายมีข้อความ "ผลิตภัณฑ์เสริมอาหาร ไม่มีผลในการป้องกันหรือรักษาโรค" และ
  "ควรกินอาหารหลากหลาย ครบ 5 หมู่ ในสัดส่วนที่เหมาะสมเป็นประจำ" ควรเก็บไว้
- ฉลากด้านหลังกระปุกเป็นงานออกแบบประกอบวิดีโอ ควรตรวจให้ตรงกับฉลากจริง

## 8. สิทธิ์การใช้งาน

- ฟอนต์ Kanit: SIL Open Font License 1.1 (`assets/fonts/OFL-LICENSE.txt`)
- เพลงและเสียงประกอบ: สังเคราะห์ขึ้นใหม่ในโปรเจกต์นี้ ใช้ได้โดยไม่ติดลิขสิทธิ์
- ภาพสินค้าใน `assets/img/`: เป็นของเจ้าของแบรนด์ Yumiko
- โปรเจกต์นี้ไม่ใช้ API key, token หรือบริการภายนอกใด ๆ
