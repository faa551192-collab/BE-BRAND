# Phase G — Performance + PWA (backend part)

> **PWA** = Progressive Web App: the app installs on a phone like a native
> app and can work offline. The full PWA (service worker, offline cache,
> install prompt) is **H5's scope**; this phase covers the backend
> performance work and documents the split at the end.

## ما تم (What was done)

### 1. إصلاح حقيقي: التلخيص كان يحمّل الجدول كله في الذاكرة

`attendance_summary` و `grades_summary` في `backend/app/core.py` كانا
يحمّلان **كل طلاب المنظمة** بـ `.scalars().all()` ثم يقطعان الصفحة في
بايثون (`students[(page-1)*per_page : page*per_page]`). أي أن طلب صفحة
واحدة (20 طالبًا) كان يقرأ كل الطلاب من قاعدة البيانات.

الإصلاح: مساعد جديد `_paginate_students` — يعمل `COUNT` في SQL للإجمالي
و `OFFSET/LIMIT` للصفحة المطلوبة، فلا يعود من قاعدة البيانات إلا صفوف
الصفحة نفسها. فرع المجموعة صار يرتّب أيضًا بـ `created_at DESC` (كان
بلا ترتيب)، وفرع الطالب الواحد يرجعه في الصفحة الأولى فقط (نفس سلوك
"الصفحة الثانية فارغة" القديم).

### 2. تدقيق الفهارس + 4 فهارس جديدة (Alembic migration)

"الفهرس" (index) هو بنية جانبية في قاعدة البيانات تجعل البحث والترتيب
أسرع دون نسخ البيانات. التدقيق وجد أن التغطية جيدة أصلًا (مثلًا
`ix_students_organization_grade` و `ix_audit_logs_organization_created`)،
لكن `EXPLAIN ANALYZE` على بيانات حقيقية (2000 طالب — انظر §3) أظهر
أربع ثغرات، فأضافت migration جديدة `a1b2c3d4e5f6` (تتبع `b3c4d5e6f7a8`):

| الفهرس | الجدول | يخدم |
|---|---|---|
| `ix_students_org_created` | students (organization_id, created_at DESC) | صفحة قائمة الطلاب |
| `ix_students_full_name_trgm` | students full_name (GIN trigram) | البحث بالاسم `ILIKE '%...%'` |
| `ix_payments_org_received` | payments (organization_id, received_at DESC) | سجل التحصيل |
| `ix_fees_org_due_created` | fees (organization_id, due_date, created_at DESC) | صفحة المتأخرات |

الفهرس الثلاثي (trigram) يحتاج إضافة `pg_trgm` في PostgreSQL؛ الـ
migration تنشئها بـ `CREATE EXTENSION IF NOT EXISTS pg_trgm`
(إضافة "موثوقة" — ينشئها مالك قاعدة البيانات دون صلاحيات superuser).
تم تطبيق الـ migration على قاعدة التطوير الحقيقية وتأكيد وجود الفهارس
الأربعة والإضافة.

### 3. قياس حقيقي: EXPLAIN ANALYZE على 2000 طالب

سكربت البذر `workspace/be-brand-platform/seed_load_test.py` أنشأ منظمة
اختبار تحميل (2000 طالب، 20 مجموعة، 2000 سجل حضور، 50 امتحانًا،
2000 رسمًا، 1500 دفعة، 2000 إشعارًا) في قاعدة التطوير، وسكربت
`explain_hot.py` قاس الاستعلامات الساخنة. النتائج قبل الفهارس:

| الاستعلام | الخطة | الوقت |
|---|---|---|
| قائمة الطلاب (صفحة 1) | Seq Scan (مسح كامل) + ترتيب | 2.8ms |
| بحث بالاسم ILIKE | Seq Scan | 3.7ms |
| الطلاب حسب الصف | Index Scan (الفهرس موجود) | 0.9ms |
| المتأخرات (رسوم + دفعات) | Seq Scan + تجميع | 10.9ms |
| سجل التحصيل | Seq Scan + ترتيب | 1.9ms |
| قائمة الإشعارات | Seq Scan + ترتيب | 2.6ms |
| سجل التدقيق | Index Scan | 0.03ms |

كل الأوقات أقل من 11ms عند 2000 صف — لا توجد مشكلة أداء فعلية اليوم؛
الفهارس الجديدة تأمين للنمو (10–100 ضعف البيانات).

### 4. نتيجة صادقة: RLS يمنع مخطط PostgreSQL من استخدام فهرس البحث

وجدنا سلوكًا مهمًا ووثقناه بدل إخفائه: فهرس trigram موجود وصحيح
(الاستعلام عليه بلا RLS يستخدمه وينفذ في **0.154ms** بدل 3.3ms —
أسرع 20 مرة)، لكن مع `FORCE ROW LEVEL SECURITY` مفعّلًا (حماية
المرحلة 15) مخطط PostgreSQL لا يختاره أبدًا ويعود للمسح الكامل،
حتى مع `enable_seqscan = off`. السبب: قاعدة سياسة RLS يجب أن تُقيَّم
قبل أي شرط فهرس من المستخدم، ومسح GIN لا يتوافق مع ذلك، بينما فهارس
btree (مثل `ix_students_organization_grade`) تُستخدم مع RLS بلا
مشكلة. الفهرس يبقى في مكانه (صحيح ومُثبت فعّالًا) للاستخدام المستقبلي
— مثلًا مهام تقارير تعمل بصلاحية تجاوز RLS — والبحث اليوم سريع بما
يكفي (3.3ms عند 2000 طالب). تغيير سياسة RLS لحل هذا خارج نطاق
المرحلة G ومخاطرة أمنية لا تستحقها 3ms.

### 5. اختبار تحميل عبر HTTP حقيقي

سكربت `workspace/be-brand-platform/load_test.py` سجّل دخول مالك منظمة
الاختبار (بكلمة مرور اختبار موثقة للبيانات المحلية فقط) وضرب كل نقطة
نهاية 5 مرات على الخادم الحقيقي (المنفذ 8001). النتائج (الوسيط):

| نقطة النهاية | الوسيط | p95 | الأقصى |
|---|---|---|---|
| قائمة الطلاب صفحة 1 | 15.3ms | 16.0ms | 20.6ms |
| قائمة الطلاب صفحة 50 (عميقة) | 13.7ms | 14.2ms | 15.6ms |
| بحث الطلاب ILIKE | 14.0ms | 14.6ms | 18.2ms |
| ملخص الحضور (مجموعة 100 طالب) | 17.7ms | 17.9ms | 25.6ms |
| ملخص الدرجات (مجموعة 100 طالب) | 18.9ms | 20.4ms | 23.0ms |
| المتأخرات | 25.9ms | 35.8ms | 58.2ms |
| سجل التحصيل | 31.4ms | 49.4ms | 60.5ms |
| الإشعارات | 10.4ms | 12.9ms | 15.8ms |
| 10 طلبات متوازية لقائمة الطلاب | جدار 308.6ms — كلها 200 | | |

ملاحظة: أوقات HTTP تشمل المصادقة وRLS وتسلسل JSON، لذلك هي أعلى من
أوقات SQL الخام (1–4ms) — وهذا طبيعي. كل شيء تحت 61ms.

ملاحظة تقنية جانبية: عميل httpx 0.29 في بيئة العمل يتعطل على متغير
`NO_PROXY` (يحتوي `[::1]`)؛ سكربت التحميل يستخدم `trust_env=False`
لأنه يخاطب localhost فقط.

## ما تم اختباره (What was tested)

- اختبارات جديدة `backend/tests/test_performance_phase_g.py` — **4/4
  ناجحة** (10.17s): سقف `per_page` (قيمة فوق 100 تُرفض بـ 422، و100
  ترجع 100 صف كحد أقصى)، ترقيم `attendance_summary` في SQL (صفحتان
  مختلفتان بلا تداخل والإجمالي صحيح)، نفس الشيء لـ `grades_summary`،
  ووجود الفهارس الأربعة وإضافة `pg_trgm` على قاعدة حقيقية.
- أثناء كتابة الاختبارات وُجد خطآن في الاختبارات نفسها وأُصلحا: إدخال
  الطالب والتسجيل في المجموعة في نفس الـ flush يخرق المفتاح الخارجي
  المركب (يلزم flush للطالب أولًا — نفس نمط اختبارات العزل)، وأن
  `per_page=200` يُرفض بـ 422 لا يُقصّ إلى 100.
- المجموعة الكاملة للباكند: **281 ناجحًا + 7 تخطٍّ مسبق + 0 فاشل**
  (288 إجمالي: 284 أساس + 4 جديدة) في 480.86s على PostgreSQL حقيقية.
  اختبار الفيديو المتقطع من المرحلة F
  (`test_video_protection.py::test_student_watch_and_stream`) نجح في
  هذا التشغيل الكامل — كان تذبذبًا تحت الحمل، لا تراجعًا.
- الفرونت: **40/40 Vitest**، و`tsc` نظيف، و`npm run build` ينجح
  (315.99 kB JS / 85.83 kB gzip — بلا تغيير، المرحلة G لم تمس الفرونت).

## تقسيم PWA

الـ PWA الكامل (مكوّن `vite-plugin-pwa`، عامل الخدمة service worker،
التخزين المؤقت دون اتصال، تثبيت التطبيق) هو نطاق **H5**، لا G.
هذه المرحلة لم تضف أي كود PWA.

## ملفات Phase G

- `backend/app/core.py` — `_paginate_students` + إصلاح التلخيصين.
- `backend/alembic/versions/a1b2c3d4e5f6_phase_g_performance_indexes.py`
  — migration الفهارس الأربعة + `pg_trgm`.
- `backend/tests/test_performance_phase_g.py` — 4 اختبارات جديدة.
- `docs/PHASE_G_PERFORMANCE.md` — هذا الملف.
- سكربتات محلية (ليست في المستودع): `seed_load_test.py`،
  `explain_hot.py`، `load_test.py` في `workspace/be-brand-platform/`.
