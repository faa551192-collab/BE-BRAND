import {
  BarChart3, Bell, BookOpen, Building2, CalendarDays, CircleUserRound,
  ClipboardCheck, CreditCard, Crown, Download, FilePenLine, GraduationCap,
  Home, MapPin, MessageCircle, NotebookPen, Palette, PlayCircle,
  Printer, QrCode, ReceiptText, RefreshCcw, Sparkles, Trophy, Upload,
  Users, Wallet, type LucideIcon,
} from 'lucide-react'
import type { Key } from './i18n'
export interface NavItem { to: string; key: Key; icon: LucideIcon; roles: string[]; dock?: boolean }
const STAFF = ['ORGANIZATION_OWNER','ADMIN','TEACHER','ASSISTANT']
export const NAV: NavItem[] = [
  { to:'/', key:'home', icon:Home, roles:[...STAFF,'STUDENT','PARENT'], dock:true },
  { to:'/students', key:'students', icon:GraduationCap, roles:STAFF, dock:true },
  { to:'/groups', key:'groups', icon:Users, roles:STAFF, dock:true },
  { to:'/attendance', key:'attendance', icon:ClipboardCheck, roles:STAFF, dock:true },
  { to:'/calendar', key:'calendar', icon:CalendarDays, roles:[...STAFF,'STUDENT','PARENT'], dock:true },
  { to:'/exams', key:'exams', icon:FilePenLine, roles:STAFF, dock:true },
  { to:'/homework', key:'homework', icon:NotebookPen, roles:STAFF },
  { to:'/lessons', key:'lessons', icon:PlayCircle, roles:STAFF },
  { to:'/finance', key:'finance', icon:Wallet, roles:['ORGANIZATION_OWNER','ADMIN','ASSISTANT'] },
  { to:'/reports', key:'reports', icon:BarChart3, roles:[...STAFF,'STUDENT','PARENT'] },
  { to:'/revision', key:'revision', icon:RefreshCcw, roles:STAFF },
  { to:'/smart', key:'smart', icon:Sparkles, roles:STAFF },
  { to:'/platform', key:'platform', icon:Crown, roles:['SUPER'] },
  { to:'/subscription', key:'subscription', icon:ReceiptText, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/organizations', key:'organizations', icon:Building2, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/notifications', key:'notifications', icon:Bell, roles:[...STAFF,'STUDENT','PARENT'], dock:true },
  { to:'/attendance/scan', key:'scan', icon:QrCode, roles:STAFF },
  { to:'/exams/editor', key:'mcq', icon:BookOpen, roles:STAFF },
  { to:'/groups/print', key:'print', icon:Printer, roles:STAFF },
  { to:'/students/import', key:'import', icon:Upload, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/whatsapp', key:'whatsapp', icon:MessageCircle, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/leaderboard', key:'leaderboard', icon:Trophy, roles:[...STAFF,'STUDENT','PARENT'], dock:true },
  { to:'/branches', key:'branches', icon:MapPin, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/exports', key:'exports', icon:Download, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/identity', key:'identity', icon:Palette, roles:['ORGANIZATION_OWNER','ADMIN'] },
  { to:'/payment-methods', key:'payments', icon:CreditCard, roles:['ORGANIZATION_OWNER'] },
  { to:'/profile', key:'profile', icon:CircleUserRound, roles:[...STAFF,'STUDENT','PARENT'] },
]
