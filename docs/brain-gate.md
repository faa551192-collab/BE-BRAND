# Brain Gate — بوابة المراجعة الآلية (Supreme Mode، الطريقة B)

بوابة قبل الدمج: تجمع الـdiff والأدلة بعد تنقيحها من الأسرار والبيانات
الشخصية، وتبعتها لـDeepSeek API ببرومبت العقد، وتكتب الحكم JSON صارم
في `HANDS_EVIDENCE_GATE.json`. الخروج `0` عند PASS فقط؛ PARTIAL/FAIL
يبلوك (exit 1)، وأي عطل في البوابة نفسها يبلوك برضه (exit 2) — مفيش
PASS صامت أبدًا.

## الملفات (تتنسخ للريبو بنفس المسارات عند الاعتماد)

| الملف | مكانه في الريبو |
|---|---|
| `scripts/brain-gate.mjs` | `scripts/brain-gate.mjs` |
| `scripts/brain-gate.prompt.txt` | `scripts/brain-gate.prompt.txt` |
| `.github/workflows/brain-gate.yml` | `.github/workflows/brain-gate.yml` |
| `tests/brain-gate.test.mjs` | `tests/brain-gate.test.mjs` (أو أي مكان اختبارات) |

## تفعيل المفتاح (خطوة المالك الوحيدة)

المفتاح **مش** في الكود ولا الشات ولا `.env` متكومت. واحد من:
- GitHub: Settings ← Secrets and variables ← Actions ← `DEEPSEEK_API_KEY`
- محليًا: متغير بيئة من Vault/Doppler/1Password: `DEEPSEEK_API_KEY=... node scripts/brain-gate.mjs --staged`

من غير مفتاح البوابة بتكتب PARTIAL وتخرج بـ2 (مبلوكة، مش معدّية).

## الاستخدام

```bash
node scripts/brain-gate.mjs --staged                 # قبل الكوميت
node scripts/brain-gate.mjs --base origin/main       # فرع كامل
node scripts/brain-gate.mjs --dry-run --staged       # تنقيح ومعاينة، صفر شبكة
node scripts/brain-gate.mjs --mock partial           # اختبار بلا مفتاح/شبكة
node --test tests/brain-gate.test.mjs                # اختبارات المنقّح والحكم
```

الأدلة الاختيارية: حط `commands.log` (مخرجات typecheck/lint/test/build)
و`bundle-report.json` (أحجام قبل/بعد) في مجلد التشغيل أو مرّر
`--evidence-dir`. غيابهم = `NOT_MEASURED` = PARTIAL على الأكثر، بالتصميم.

## حدود صريحة

- الصور مش بتتبعت للـAPI (نص بس)؛ قائمة اللقطات في الأدلة، والحكم البصري
  النهائي يفضل للمراجعة اليدوية (الطريقة A) لحد ما البوابة تثبت نفسها.
- الـdiff بيُقتطع عند 60 ألف حرف وبيتعلّم `diff_truncated` في الحكم.
- ملفات حساسة (`.env`، مفاتيح) جسمها ما بيتبعتش أصلًا وبتتعلّم Blocking.
- النموذج الافتراضي `deepseek-chat` عشان وضع JSON؛ `deepseek-reasoner`
  يتعيّن بـ`BRAIN_GATE_MODEL` بعد التأكد من دعم `response_format`.
- PR من Fork ما بيوصلهاش الـsecret فهتبلوك — تتراجع يدويًا، ما تضعفش البوابة.
