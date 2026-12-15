import { useEffect, useState } from 'react'
import { ResourcePage, type ResourceCfg } from '../components/resource'
import { Timeline } from '../components/ui'
import { useAuth } from '../lib/auth'
import { activityFeed, type ActivityEntry } from '../lib/endpoints'
import { GRADE_OPTIONS } from '../lib/format'
const C = (key:string,label:string,kind?:'date'|'money'|'status') => ({key,label,kind})
const F = (key:string,label:string,type?:string,required=true,options?:(string|[string,string])[]) => ({key,label,type,required,options})
const gradeField = (required=true) => F('grade_level','الصف','text',required,GRADE_OPTIONS)
const cfgs: Record<string, ResourceCfg> = {
  students: { nameFallback:'طالب بدون اسم', title:'طلابك كلهم هنا', sub:'ملف كل طالب: حضور وامتحانات ورسوم', endpoint:'/students', heroLabel:'إجمالي الطلاب',
    cols:[C('full_name','الاسم'),C('grade_level','الصف'),C('phone','الهاتف'),C('fee_status','الرسوم','status')],
    canCreate:true, canDelete:true, feeFilter:true, avatar:true,
    fields:[F('full_name','الاسم الكامل'),gradeField(),F('phone','هاتف الطالب','tel',false),F('parent_phone','هاتف ولي الأمر','tel',false),F('code','كود الطالب','text',false)] },
  groups: { nameFallback:'مجموعة بدون اسم', title:'مجموعاتك في مكان واحد', sub:'المواعيد والسعة والطلاب', endpoint:'/groups', heroLabel:'إجمالي المجموعات',
    cols:[C('name','المجموعة'),C('grade_level','الصف'),C('capacity','السعة'),C('monthly_fee_piasters','الرسوم','money')], canCreate:true, canDelete:true,
    fields:[F('name','اسم المجموعة'),gradeField(),F('capacity','السعة','number',false)] },
  exams: { nameFallback:'امتحان بدون عنوان', title:'امتحانات بتتصحح لوحدها', sub:'اختيار من متعدد ونتائج فورية', endpoint:'/exams', heroLabel:'إجمالي الامتحانات',
    cols:[C('title','الامتحان'),C('grade_level','الصف'),C('total_marks','الدرجة'),C('created_at','أُنشئ','date')], canCreate:true,
    fields:[F('title','عنوان الامتحان'),gradeField(false)] },
  homework: { nameFallback:'واجب بدون عنوان', title:'واجب يتراجع بسرعة', sub:'تسليمات الطلاب وتصحيحها', endpoint:'/homework', heroLabel:'واجبات مفتوحة',
    cols:[C('title','الواجب'),C('due_date','التسليم','date'),C('group_name','المجموعة'),C('status','الحالة','status')],
    canCreate:true, canDelete:true, statusFilter:['open','closed'],
    fields:[F('title','عنوان الواجب'),F('due_date','تاريخ التسليم','date',false)] },
  lessons: { nameFallback:'درس بدون عنوان', title:'دروسك محمية ومنظمة', sub:'روابط دروس بعلامة مائية', endpoint:'/learning-materials', heroLabel:'إجمالي الدروس',
    cols:[C('title','الدرس'),C('kind','النوع'),C('grade_level','الصف'),C('created_at','أُنشئ','date')], canDelete:true },
  finance: { nameFallback:'طالب بدون اسم', title:'فلوسك قدامك على طول', sub:'المحصّل والمتبقي والمتأخرين', endpoint:'/fees', heroLabel:'فواتير الشهر',
    cols:[C('student_name','الطالب'),C('amount_piasters','المبلغ','money'),C('due_date','الاستحقاق','date'),C('status','الحالة','status')],
    feeFilter:true, avatar:true },
  reports: { nameFallback:'طالب بدون اسم', title:'تقارير تقول الحقيقة', sub:'مين محتاج انتباهك دلوقتي', endpoint:'/reports/attention', heroLabel:'يحتاج انتباه',
    cols:[C('full_name','الطالب'),C('reason','السبب'),C('grade_level','الصف'),C('score','المؤشر')], avatar:true },
  revision: { nameFallback:'مراجعة بدون عنوان', title:'استوديو مراجعة جاهز', sub:'مسودات وأسئلة ونشر', endpoint:'/revision-quizzes', heroLabel:'مسودات المراجعة',
    cols:[C('title','المراجعة'),C('grade_level','الصف'),C('created_at','أُنشئ','date'),C('status','الحالة','status')],
    canCreate:true, canDelete:true, statusFilter:['draft','published'],
    fields:[F('title','عنوان المراجعة'),gradeField(false)] },
  smart: { nameFallback:'رسالة بدون عنوان', title:'أدوات ذكية توفر وقتك', sub:'رسائل مجدولة وتنبيهات', endpoint:'/scheduled-messages', heroLabel:'رسائل مجدولة',
    cols:[C('title','الرسالة'),C('send_at','الإرسال','date'),C('audience','الجمهور'),C('status','الحالة','status')] },
  organizations: { nameFallback:'منظمة بدون اسم', title:'منظماتك وهويتها', sub:'الأعضاء والفروع والهوية', endpoint:'/organizations', orgParam:false, heroLabel:'منظماتك',
    cols:[C('name','المنظمة'),C('slug','الرابط'),C('phone','الهاتف'),C('subscription_status','الاشتراك','status')], canCreate:true, avatar:true,
    fields:[F('name','اسم المنظمة'),F('phone','الهاتف','tel',false),F('address','العنوان','text',false)] },
  notifications: { nameFallback:'إشعار', title:'إشعاراتك من غير دوشة', sub:'كل جديد يهمك', endpoint:'/notifications', orgParam:false, heroLabel:'إشعارات',
    cols:[C('title','الإشعار'),C('created_at','الوقت','date'),C('kind','النوع'),C('is_read','قُرئ','status')] },
}
export const Students = () => <ResourcePage cfg={cfgs.students}/>
export const Groups = () => <ResourcePage cfg={cfgs.groups}/>
export const Exams = () => <ResourcePage cfg={cfgs.exams}/>
export const Homework = () => <ResourcePage cfg={cfgs.homework}/>
export const Lessons = () => <ResourcePage cfg={cfgs.lessons}/>
export const Finance = () => <ResourcePage cfg={cfgs.finance}/>
export const Reports = () => <ResourcePage cfg={cfgs.reports}/>
export const Revision = () => <ResourcePage cfg={cfgs.revision}/>
export const Organizations = () => <ResourcePage cfg={cfgs.organizations}/>
export const Notifications = () => <ResourcePage cfg={cfgs.notifications}/>
export function Smart() {
  const { orgId } = useAuth()
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  useEffect(() => {
    let live = true
    void activityFeed(orgId).then(a => { if (live) setActivity(a) }).catch(() => {})
    return () => { live = false }
  }, [orgId])
  return <div>
    <ResourcePage cfg={cfgs.smart}/>
    {activity.length > 0 && <section className="mt-8" aria-label="آخر النشاط">
      <h2 className="text-2xl font-extrabold mb-4">آخر النشاط</h2>
      <Timeline entries={activity.map((a, i) => ({ ...a, strong: i === 0 }))}/>
    </section>}
  </div>
}
