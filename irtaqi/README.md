# ارتقي

تطبيق ويب لحفظ القرآن الكريم ومراجعته برواية ورش عن نافع. بلا حساب وبلا خادم: التقدّم محفوظ في المتصفح.

- **التشغيل:** `python3 -m http.server 8000` داخل هذا المجلد، ثم افتح `http://localhost:8000`.
- **الاختبارات:** `node --test tests/core.test.mjs`
- **بعد تعديل أي ملف:** غيّر `VERSION` في `sw.js` حتى تصل النسخة الجديدة إلى الهاتف.

## النص

`data/warsh.json` مولَّد بواسطة `tools/build-data.mjs` من ملفَي `data/mushaf/warsh.json` و`data/ayah-map.json` في
[quran-ws/quran-text](https://github.com/quran-ws/quran-text) (CC BY 4.0، ونص مجمع الملك فهد وخطه بشروط المجمع، انظر `data/LICENSE-quran-text.txt`).
لا تعدّل النص يدويًا.

التلاوات من [EveryAyah](https://everyayah.com)، وملفاتها مرقّمة بعدّ حفص، لذلك يحمل كل آية رقم ملفها في الحقل `f`.

## النسخة المستضافة على claude.ai

`node tools/build-hosted.mjs <مجلد ملفات SSSAAA.mp3> <مجلد الإخراج>` يبني نسخة تعمل داخل صفحة Claude خاصة:
التقدّم محفوظ في الحساب، وتلاوات السور الموجودة في المجلد مضمّنة معها.
