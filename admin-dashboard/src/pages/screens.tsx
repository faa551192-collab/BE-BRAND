import { useEffect, useState } from 'react'
import { ResourcePage, type ResourceCfg } from '../components/resource'
import { Timeline } from '../components/ui'
import { FeedbackEnter } from '../motion/domains/feedback/FeedbackEnter'
import { WhatsAppHighlight } from '../motion/domains/whatsapp/WhatsAppHighlight'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/i18n'
import { activityFeed, type ActivityEntry } from '../lib/endpoints'
import { GRADE_OPTIONS } from '../lib/format'
const C = (key:string,label:string,kind?:'date'|'money'|'status') => ({key,label,kind})
const F = (key:string,label:string,type?:string,required=true,options?:(string|[string,string])[]) => ({key,label,type,required,options})
const gradeField = (required=true) => F('grade_level','الصف','text',required,GRADE_OPTIONS)
const groupField = (required=true) => ({ key:'group_id', label:'المجموعة', required, optionsEndpoint:'/groups', optionLabel:'name' })
const cfgs: Record<string, ResourceCfg> = {
  students: { domain:'students', nameFallback:'طالب بدون اسم', title:'قائمة الطلاب', sub:'ملف كل طالب: الحضور والامتحانات والرسوم', endpoint:'/students', heroLabel:'إجمالي الطلاب',
    cols:[C('full_name','الاسم'),C('grade_level','الصف'),C('phone','الهاتف'),C('fee_status','الرسوم','status')],
    canCreate:true, canDelete:true, canEdit:true, feeFilter:true, avatar:true,
    fields:[F('full_name','الاسم الكامل'),gradeField(),F('phone','هاتف الطالب','tel',false),F('parent_phone','هاتف ولي الأمر','tel',false),F('code','رمز الطالب','text',false),F('notes','ملحوظات','textarea',false)] },
  groups: { domain:'groups', nameFallback:'مجموعة بدون اسم', title:'قائمة المجموعات', sub:'المواعيد والسعة وطلاب كل مجموعة', endpoint:'/groups', heroLabel:'إجمالي المجموعات',
    cols:[C('name','المجموعة'),C('grade_level','الصف'),C('capacity','السعة'),C('monthly_fee_piasters','الرسوم','money')], canCreate:true, canDelete:true, canEdit:true,
    fields:[F('name','اسم المجموعة'),gradeField(),F('capacity','السعة','number',false),
      { key:'price_piasters', label:'السعر الشهري بالجنيه', kind:'money', required:false, min:'0' },
      F('schedule_note','ملحوظة المواعيد','text',false)] },
  exams: { domain:'exams', nameFallback:'امتحان بدون عنوان', title:'قائمة الامتحانات', sub:'اختيار من متعدد وتصحيح تلقائي ونتائج فورية', endpoint:'/exams', heroLabel:'إجمالي الامتحانات',
    cols:[C('title','الامتحان'),C('status','الحالة','status'),C('exam_date','تاريخ الامتحان','date'),C('total_marks','الدرجة')],
    createHref:'/exams/editor', statusFilter:['draft','published','scheduled'],
    rowHref:(r:Record<string,unknown>)=>`/exams/${String(r.id)}/results`, rowHrefLabel:'النتائج',
    editHref:(r:Record<string,unknown>)=>`/exams/editor?edit=${String(r.id)}` },
  homework: { domain:'homework', nameFallback:'واجب بدون عنوان', title:'الواجبات المنزلية', sub:'تسليمات الطلاب ومراجعتها', endpoint:'/homework', heroLabel:'الواجبات المفتوحة',
    cols:[C('title','الواجب'),C('due_date','التسليم','date'),C('group_name','المجموعة'),C('status','الحالة','status')],
    canCreate:true, canDelete:true, canEdit:true, statusFilter:['open','closed'],
    editNote:'مجموعة الواجب لا تتغير بعد إنشائه حتى تبقى تسليمات الطلاب مرتبطة بها.',
    fields:[F('title','عنوان الواجب'),groupField(),F('description','وصف الواجب','textarea',false),
      F('due_date','تاريخ التسليم','date',false),F('total_marks','الدرجة الكلية','number',false)],
    editFields:[F('title','عنوان الواجب'),F('description','وصف الواجب','textarea',false),
      F('due_date','تاريخ التسليم','date',false),F('total_marks','الدرجة الكلية','number',false)] },
  lessons: { domain:'lessons', nameFallback:'درس بدون عنوان', title:'الدروس المسجلة', sub:'روابط دروس محمية بعلامة مائية', endpoint:'/learning-materials', heroLabel:'إجمالي الدروس',
    cols:[C('title','الدرس'),C('type','النوع'),C('grade_level','الصف'),C('created_at','أُنشئ','date')],
    canCreate:true, canDelete:true, canEdit:true, createEndpoint:'/learning-materials/link',
    rowHref:(r:Record<string,unknown>)=>`/watch/${String(r.id)}`, rowHrefLabel:'مشاهدة الدرس',
    fields:[F('title','عنوان الدرس'),F('external_url','رابط YouTube أو Google Drive','url'),groupField(false)] },
  finance: { domain:'finance', nameFallback:'طالب بدون اسم', title:'مالية الشهر', sub:'المُحصَّل والمتبقي والمتأخرون عن السداد', endpoint:'/fees', heroLabel:'فواتير الشهر',
    cols:[C('student_name','الطالب'),C('amount_piasters','المبلغ','money'),C('due_date','الاستحقاق','date'),C('status','الحالة','status')],
    feeFilter:true, avatar:true, recordPayment:true, canEdit:true,
    editNote:'الدفعات المسجلة لا تُعدَّل؛ الخطأ فيها يُصحَّح بسجل عكسي. يمكن تعديل مبلغ الفاتورة وتاريخ استحقاقها ووصفها، ولا يقل المبلغ عن المسدد بالفعل.',
    editFields:[{ key:'amount', label:'مبلغ الفاتورة بالجنيه', kind:'money', required:true, min:'0' },
      F('due_date','تاريخ الاستحقاق','date',false),F('description','وصف الفاتورة','text',false)] },
  reports: { domain:'reports', nameFallback:'عنصر متابعة', title:'تقارير المتابعة', sub:'الطلاب المحتاجون إلى متابعة الآن', endpoint:'/reports/attention', heroLabel:'يحتاجون إلى متابعة',
    cols:[C('full_name','العنصر'),C('reason','السبب'),C('grade_level','الصف'),C('group_name','المجموعة')], avatar:true,
    editNote:'التقارير عرض محسوب من بيانات الطلاب والمجموعات والامتحانات، وليست سجلات تُحرَّر. صحّح البيانات الأصلية وسيتحدث التقرير تلقائيًا.',
    // Attention returns three lists, not a Page: flatten with reasons.
    rowsOf:(data:unknown) => {
      const d = (data ?? {}) as Record<string, Record<string,unknown>[]>
      const rows: Record<string,unknown>[] = []
      for (const g of d.groups_without_video ?? [])
        rows.push({ id:`g-${String(g.group_id)}`, full_name:g.group_name, grade_level:g.grade_level, reason:'مجموعة بلا درس فيديو' })
      for (const st of d.students_without_fees ?? [])
        rows.push({ id:`s-${String(st.student_id)}`, full_name:st.full_name, grade_level:st.grade_level, reason:'طالب بلا رسوم مسجلة' })
      for (const ex of d.ungraded_exams ?? [])
        rows.push({ id:`e-${String(ex.exam_id)}`, full_name:ex.title, group_name:ex.group_name,
          reason:`امتحان بلا تصحيح (${String(ex.missing_count ?? 0)} طالب)` })
      return rows
    } },
  revision: { domain:'exams', nameFallback:'مراجعة بدون عنوان', title:'استوديو المراجعة', sub:'المسودات والأسئلة والنشر', endpoint:'/revision-quizzes', heroLabel:'مسودات المراجعة',
    cols:[C('title','المراجعة'),C('grade_level','الصف'),C('created_at','أُنشئ','date'),C('status','الحالة','status')],
    canCreate:true, canDelete:true, canEdit:true, statusFilter:['draft','published'],
    fields:[F('title','عنوان المراجعة'),F('lesson_text','نص الدرس','textarea'),groupField(false),
      F('total_marks','الدرجة الكلية','number',false)],
    detailActions:[
      { label:'توليد الأسئلة', path:(r:Record<string,unknown>)=>`/revision-quizzes/${String(r.id)}/generate` },
      { label:'نشر المراجعة', path:(r:Record<string,unknown>)=>`/revision-quizzes/${String(r.id)}/publish` },
    ] },
  smart: { domain:'whatsapp', nameFallback:'رسالة بدون عنوان', title:'الأدوات الذكية', sub:'رسائل مجدولة وتنبيهات للطلاب وأولياء الأمور', endpoint:'/scheduled-messages', heroLabel:'الرسائل المجدولة',
    cols:[C('title','الرسالة'),C('send_at','الإرسال','date'),C('recipient_phone','الهاتف'),C('status','الحالة','status')],
    canCreate:true, canEdit:true, statusFilter:['scheduled','due','sent','cancelled'],
    editNote:'يمكن تعديل الرسالة قبل موعدها فقط؛ الرسالة التي حان موعدها أو أُرسلت أو أُلغيت سجل ثابت.',
    fields:[F('title','عنوان الرسالة'),F('body','نص الرسالة','textarea'),
      F('send_at','موعد الإرسال','datetime-local'),groupField(false),
      F('recipient_phone','هاتف المستلم','tel',false)],
    detailActions:[{ label:'إلغاء الرسالة',
      path:(r:Record<string,unknown>)=>`/scheduled-messages/${String(r.id)}/cancel` }] },
  notifications: { domain:'notifications', nameFallback:'إشعار', title:'الإشعارات الواردة', sub:'آخر المستجدات المهمة', endpoint:'/notifications', heroLabel:'إجمالي الإشعارات',
    cols:[C('title','الإشعار'),C('created_at','الوقت','date'),C('type','النوع'),C('is_read','قُرئ','status')],
    editNote:'الإشعارات تُنشأ تلقائيًا من أحداث النظام ولا يُحرَّر نصها؛ الإجراء المتاح هو تعليمها كمقروءة.',
    rowAction:{ label:'تعليم كمقروء', doneText:'تم تعليم الإشعار كمقروء',
      path:(r:Record<string,unknown>)=>`/notifications/${String(r.id)}/read`,
      show:(r:Record<string,unknown>)=>!r.is_read } },
}
export const Students = () => <ResourcePage cfg={cfgs.students}/>
export const Groups = () => <ResourcePage cfg={cfgs.groups}/>
export const Exams = () => <ResourcePage cfg={cfgs.exams}/>
export const Homework = () => <ResourcePage cfg={cfgs.homework}/>
export const Lessons = () => <ResourcePage cfg={cfgs.lessons}/>
export const Finance = () => <ResourcePage cfg={cfgs.finance}/>
export const Reports = () => <ResourcePage cfg={cfgs.reports}/>
export const Revision = () => <ResourcePage cfg={cfgs.revision}/>
export const Notifications = () => <ResourcePage cfg={cfgs.notifications}/>
export function Smart() {
  const { orgId, isOwner } = useAuth(); const { tx } = useLang()
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  useEffect(() => {
    let live = true
    void activityFeed(orgId, true, isOwner).then(a => { if (live) setActivity(a) }).catch(() => {})
    return () => { live = false }
  }, [orgId, isOwner])
  return <div>
    <ResourcePage cfg={cfgs.smart}/>
    {activity.length > 0 && <FeedbackEnter><section className="mt-8" aria-label={tx('آخر النشاط')}>
      <WhatsAppHighlight className="inline-block"><h2 className="text-2xl font-extrabold mb-4">{tx('آخر النشاط')}</h2></WhatsAppHighlight>
      <Timeline entries={activity.map((a, i) => ({ ...a, strong: i === 0 }))}/>
    </section></FeedbackEnter>}
  </div>
}
