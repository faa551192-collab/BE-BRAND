// registry — كتالوج مكتبة الحركة كامل: كل preset قابل للبحث والاختبار.
import { FadePreset } from './primitives/Fade'
import { SlidePreset } from './primitives/Slide'
import { ScalePreset } from './primitives/Scale'
import { PopPreset } from './primitives/Pop'
import { FlipPreset } from './primitives/Flip'
import { TiltPreset } from './primitives/Tilt'
import { SwingPreset } from './primitives/Swing'
import { ShakePreset } from './primitives/Shake'
import { PulsePreset } from './primitives/Pulse'
import { BreathePreset } from './primitives/Breathe'
import { FloatPreset } from './primitives/Float'
import { SpinPreset } from './primitives/Spin'
import { ShimmerPreset } from './primitives/Shimmer'
import { SkeletonPreset } from './primitives/Skeleton'
import { SweepPreset } from './primitives/Sweep'
import { RipplePreset } from './primitives/Ripple'
import { MagneticPreset } from './primitives/Magnetic'
import { ParallaxPreset } from './primitives/Parallax'
import { MarqueePreset } from './primitives/Marquee'
import { TypewriterPreset } from './primitives/Typewriter'
import { UnderlinePreset } from './highlighters/Underline'
import { MarkerPreset } from './highlighters/Marker'
import { CirclePreset } from './highlighters/Circle'
import { BoxPreset } from './highlighters/Box'
import { BracketPreset } from './highlighters/Bracket'
import { GlowPreset } from './highlighters/Glow'
import { PillPreset } from './highlighters/Pill'
import { DotTrailPreset } from './highlighters/DotTrail'
import { SparklePreset } from './highlighters/Sparkle'
import { CheckDrawPreset } from './highlighters/CheckDraw'
import { CrossDrawPreset } from './highlighters/CrossDraw'
import { ArrowDrawPreset } from './highlighters/ArrowDraw'
import { RingProgressPreset } from './highlighters/RingProgress'
import { BarProgressPreset } from './highlighters/BarProgress'
import { NumberTickerPreset } from './highlighters/NumberTicker'
import { StarBurstPreset } from './highlighters/StarBurst'
import { ConfettiLitePreset } from './highlighters/ConfettiLite'
import { RibbonPreset } from './highlighters/Ribbon'
import { StampInPreset } from './highlighters/StampIn'
import { SealSpinPreset } from './highlighters/SealSpin'
import { PageFadePreset } from './transitions/PageFade'
import { PageSlidePreset } from './transitions/PageSlide'
import { SheetUpPreset } from './transitions/SheetUp'
import { DrawerInPreset } from './transitions/DrawerIn'
import { DialogPopPreset } from './transitions/DialogPop'
import { ToastInPreset } from './transitions/ToastIn'
import { TabSwapPreset } from './transitions/TabSwap'
import { ListReorderPreset } from './transitions/ListReorder'
import { CardExpandPreset } from './transitions/CardExpand'
import { HeroMorphPreset } from './transitions/HeroMorph'
import { HomeEnterPreset } from './domains/home/HomeEnter'
import { HomePressPreset } from './domains/home/HomePress'
import { HomeHighlightPreset } from './domains/home/HomeHighlight'
import { HomeSuccessPreset } from './domains/home/HomeSuccess'
import { HomeErrorPreset } from './domains/home/HomeError'
import { HomeLoadingPreset } from './domains/home/HomeLoading'
import { HomeEmptyPreset } from './domains/home/HomeEmpty'
import { HomeExitPreset } from './domains/home/HomeExit'
import { HomeIdlePreset } from './domains/home/HomeIdle'
import { HomeProgressPreset } from './domains/home/HomeProgress'
import { StudentsEnterPreset } from './domains/students/StudentsEnter'
import { StudentsPressPreset } from './domains/students/StudentsPress'
import { StudentsHighlightPreset } from './domains/students/StudentsHighlight'
import { StudentsSuccessPreset } from './domains/students/StudentsSuccess'
import { StudentsErrorPreset } from './domains/students/StudentsError'
import { StudentsLoadingPreset } from './domains/students/StudentsLoading'
import { StudentsEmptyPreset } from './domains/students/StudentsEmpty'
import { StudentsExitPreset } from './domains/students/StudentsExit'
import { StudentsIdlePreset } from './domains/students/StudentsIdle'
import { StudentsProgressPreset } from './domains/students/StudentsProgress'
import { AttendanceEnterPreset } from './domains/attendance/AttendanceEnter'
import { AttendancePressPreset } from './domains/attendance/AttendancePress'
import { AttendanceHighlightPreset } from './domains/attendance/AttendanceHighlight'
import { AttendanceSuccessPreset } from './domains/attendance/AttendanceSuccess'
import { AttendanceErrorPreset } from './domains/attendance/AttendanceError'
import { AttendanceLoadingPreset } from './domains/attendance/AttendanceLoading'
import { AttendanceEmptyPreset } from './domains/attendance/AttendanceEmpty'
import { AttendanceExitPreset } from './domains/attendance/AttendanceExit'
import { AttendanceIdlePreset } from './domains/attendance/AttendanceIdle'
import { AttendanceProgressPreset } from './domains/attendance/AttendanceProgress'
import { ExamsEnterPreset } from './domains/exams/ExamsEnter'
import { ExamsPressPreset } from './domains/exams/ExamsPress'
import { ExamsHighlightPreset } from './domains/exams/ExamsHighlight'
import { ExamsSuccessPreset } from './domains/exams/ExamsSuccess'
import { ExamsErrorPreset } from './domains/exams/ExamsError'
import { ExamsLoadingPreset } from './domains/exams/ExamsLoading'
import { ExamsEmptyPreset } from './domains/exams/ExamsEmpty'
import { ExamsExitPreset } from './domains/exams/ExamsExit'
import { ExamsIdlePreset } from './domains/exams/ExamsIdle'
import { ExamsProgressPreset } from './domains/exams/ExamsProgress'
import { FinanceEnterPreset } from './domains/finance/FinanceEnter'
import { FinancePressPreset } from './domains/finance/FinancePress'
import { FinanceHighlightPreset } from './domains/finance/FinanceHighlight'
import { FinanceSuccessPreset } from './domains/finance/FinanceSuccess'
import { FinanceErrorPreset } from './domains/finance/FinanceError'
import { FinanceLoadingPreset } from './domains/finance/FinanceLoading'
import { FinanceEmptyPreset } from './domains/finance/FinanceEmpty'
import { FinanceExitPreset } from './domains/finance/FinanceExit'
import { FinanceIdlePreset } from './domains/finance/FinanceIdle'
import { FinanceProgressPreset } from './domains/finance/FinanceProgress'
import { LessonsEnterPreset } from './domains/lessons/LessonsEnter'
import { LessonsPressPreset } from './domains/lessons/LessonsPress'
import { LessonsHighlightPreset } from './domains/lessons/LessonsHighlight'
import { LessonsSuccessPreset } from './domains/lessons/LessonsSuccess'
import { LessonsErrorPreset } from './domains/lessons/LessonsError'
import { LessonsLoadingPreset } from './domains/lessons/LessonsLoading'
import { LessonsEmptyPreset } from './domains/lessons/LessonsEmpty'
import { LessonsExitPreset } from './domains/lessons/LessonsExit'
import { LessonsIdlePreset } from './domains/lessons/LessonsIdle'
import { LessonsProgressPreset } from './domains/lessons/LessonsProgress'
import { GroupsEnterPreset } from './domains/groups/GroupsEnter'
import { GroupsPressPreset } from './domains/groups/GroupsPress'
import { GroupsHighlightPreset } from './domains/groups/GroupsHighlight'
import { GroupsSuccessPreset } from './domains/groups/GroupsSuccess'
import { GroupsErrorPreset } from './domains/groups/GroupsError'
import { GroupsLoadingPreset } from './domains/groups/GroupsLoading'
import { GroupsEmptyPreset } from './domains/groups/GroupsEmpty'
import { GroupsExitPreset } from './domains/groups/GroupsExit'
import { GroupsIdlePreset } from './domains/groups/GroupsIdle'
import { GroupsProgressPreset } from './domains/groups/GroupsProgress'
import { LeaderboardEnterPreset } from './domains/leaderboard/LeaderboardEnter'
import { LeaderboardPressPreset } from './domains/leaderboard/LeaderboardPress'
import { LeaderboardHighlightPreset } from './domains/leaderboard/LeaderboardHighlight'
import { LeaderboardSuccessPreset } from './domains/leaderboard/LeaderboardSuccess'
import { LeaderboardErrorPreset } from './domains/leaderboard/LeaderboardError'
import { LeaderboardLoadingPreset } from './domains/leaderboard/LeaderboardLoading'
import { LeaderboardEmptyPreset } from './domains/leaderboard/LeaderboardEmpty'
import { LeaderboardExitPreset } from './domains/leaderboard/LeaderboardExit'
import { LeaderboardIdlePreset } from './domains/leaderboard/LeaderboardIdle'
import { LeaderboardProgressPreset } from './domains/leaderboard/LeaderboardProgress'
import { HomeworkEnterPreset } from './domains/homework/HomeworkEnter'
import { HomeworkPressPreset } from './domains/homework/HomeworkPress'
import { HomeworkHighlightPreset } from './domains/homework/HomeworkHighlight'
import { HomeworkSuccessPreset } from './domains/homework/HomeworkSuccess'
import { HomeworkErrorPreset } from './domains/homework/HomeworkError'
import { HomeworkLoadingPreset } from './domains/homework/HomeworkLoading'
import { HomeworkEmptyPreset } from './domains/homework/HomeworkEmpty'
import { HomeworkExitPreset } from './domains/homework/HomeworkExit'
import { HomeworkIdlePreset } from './domains/homework/HomeworkIdle'
import { HomeworkProgressPreset } from './domains/homework/HomeworkProgress'
import { CalendarEnterPreset } from './domains/calendar/CalendarEnter'
import { CalendarPressPreset } from './domains/calendar/CalendarPress'
import { CalendarHighlightPreset } from './domains/calendar/CalendarHighlight'
import { CalendarSuccessPreset } from './domains/calendar/CalendarSuccess'
import { CalendarErrorPreset } from './domains/calendar/CalendarError'
import { CalendarLoadingPreset } from './domains/calendar/CalendarLoading'
import { CalendarEmptyPreset } from './domains/calendar/CalendarEmpty'
import { CalendarExitPreset } from './domains/calendar/CalendarExit'
import { CalendarIdlePreset } from './domains/calendar/CalendarIdle'
import { CalendarProgressPreset } from './domains/calendar/CalendarProgress'
import { AuthEnterPreset } from './domains/auth/AuthEnter'
import { AuthPressPreset } from './domains/auth/AuthPress'
import { AuthHighlightPreset } from './domains/auth/AuthHighlight'
import { AuthSuccessPreset } from './domains/auth/AuthSuccess'
import { AuthErrorPreset } from './domains/auth/AuthError'
import { AuthLoadingPreset } from './domains/auth/AuthLoading'
import { AuthEmptyPreset } from './domains/auth/AuthEmpty'
import { AuthExitPreset } from './domains/auth/AuthExit'
import { AuthIdlePreset } from './domains/auth/AuthIdle'
import { AuthProgressPreset } from './domains/auth/AuthProgress'
import { NotificationsEnterPreset } from './domains/notifications/NotificationsEnter'
import { NotificationsPressPreset } from './domains/notifications/NotificationsPress'
import { NotificationsHighlightPreset } from './domains/notifications/NotificationsHighlight'
import { NotificationsSuccessPreset } from './domains/notifications/NotificationsSuccess'
import { NotificationsErrorPreset } from './domains/notifications/NotificationsError'
import { NotificationsLoadingPreset } from './domains/notifications/NotificationsLoading'
import { NotificationsEmptyPreset } from './domains/notifications/NotificationsEmpty'
import { NotificationsExitPreset } from './domains/notifications/NotificationsExit'
import { NotificationsIdlePreset } from './domains/notifications/NotificationsIdle'
import { NotificationsProgressPreset } from './domains/notifications/NotificationsProgress'
import { SearchEnterPreset } from './domains/search/SearchEnter'
import { SearchPressPreset } from './domains/search/SearchPress'
import { SearchHighlightPreset } from './domains/search/SearchHighlight'
import { SearchSuccessPreset } from './domains/search/SearchSuccess'
import { SearchErrorPreset } from './domains/search/SearchError'
import { SearchLoadingPreset } from './domains/search/SearchLoading'
import { SearchEmptyPreset } from './domains/search/SearchEmpty'
import { SearchExitPreset } from './domains/search/SearchExit'
import { SearchIdlePreset } from './domains/search/SearchIdle'
import { SearchProgressPreset } from './domains/search/SearchProgress'
import { FormsEnterPreset } from './domains/forms/FormsEnter'
import { FormsPressPreset } from './domains/forms/FormsPress'
import { FormsHighlightPreset } from './domains/forms/FormsHighlight'
import { FormsSuccessPreset } from './domains/forms/FormsSuccess'
import { FormsErrorPreset } from './domains/forms/FormsError'
import { FormsLoadingPreset } from './domains/forms/FormsLoading'
import { FormsEmptyPreset } from './domains/forms/FormsEmpty'
import { FormsExitPreset } from './domains/forms/FormsExit'
import { FormsIdlePreset } from './domains/forms/FormsIdle'
import { FormsProgressPreset } from './domains/forms/FormsProgress'
import { ListsEnterPreset } from './domains/lists/ListsEnter'
import { ListsPressPreset } from './domains/lists/ListsPress'
import { ListsHighlightPreset } from './domains/lists/ListsHighlight'
import { ListsSuccessPreset } from './domains/lists/ListsSuccess'
import { ListsErrorPreset } from './domains/lists/ListsError'
import { ListsLoadingPreset } from './domains/lists/ListsLoading'
import { ListsEmptyPreset } from './domains/lists/ListsEmpty'
import { ListsExitPreset } from './domains/lists/ListsExit'
import { ListsIdlePreset } from './domains/lists/ListsIdle'
import { ListsProgressPreset } from './domains/lists/ListsProgress'
import { DialogsEnterPreset } from './domains/dialogs/DialogsEnter'
import { DialogsPressPreset } from './domains/dialogs/DialogsPress'
import { DialogsHighlightPreset } from './domains/dialogs/DialogsHighlight'
import { DialogsSuccessPreset } from './domains/dialogs/DialogsSuccess'
import { DialogsErrorPreset } from './domains/dialogs/DialogsError'
import { DialogsLoadingPreset } from './domains/dialogs/DialogsLoading'
import { DialogsEmptyPreset } from './domains/dialogs/DialogsEmpty'
import { DialogsExitPreset } from './domains/dialogs/DialogsExit'
import { DialogsIdlePreset } from './domains/dialogs/DialogsIdle'
import { DialogsProgressPreset } from './domains/dialogs/DialogsProgress'
import { NavigationEnterPreset } from './domains/navigation/NavigationEnter'
import { NavigationPressPreset } from './domains/navigation/NavigationPress'
import { NavigationHighlightPreset } from './domains/navigation/NavigationHighlight'
import { NavigationSuccessPreset } from './domains/navigation/NavigationSuccess'
import { NavigationErrorPreset } from './domains/navigation/NavigationError'
import { NavigationLoadingPreset } from './domains/navigation/NavigationLoading'
import { NavigationEmptyPreset } from './domains/navigation/NavigationEmpty'
import { NavigationExitPreset } from './domains/navigation/NavigationExit'
import { NavigationIdlePreset } from './domains/navigation/NavigationIdle'
import { NavigationProgressPreset } from './domains/navigation/NavigationProgress'
import { FeedbackEnterPreset } from './domains/feedback/FeedbackEnter'
import { FeedbackPressPreset } from './domains/feedback/FeedbackPress'
import { FeedbackHighlightPreset } from './domains/feedback/FeedbackHighlight'
import { FeedbackSuccessPreset } from './domains/feedback/FeedbackSuccess'
import { FeedbackErrorPreset } from './domains/feedback/FeedbackError'
import { FeedbackLoadingPreset } from './domains/feedback/FeedbackLoading'
import { FeedbackEmptyPreset } from './domains/feedback/FeedbackEmpty'
import { FeedbackExitPreset } from './domains/feedback/FeedbackExit'
import { FeedbackIdlePreset } from './domains/feedback/FeedbackIdle'
import { FeedbackProgressPreset } from './domains/feedback/FeedbackProgress'
import { LoadingEnterPreset } from './domains/loading/LoadingEnter'
import { LoadingPressPreset } from './domains/loading/LoadingPress'
import { LoadingHighlightPreset } from './domains/loading/LoadingHighlight'
import { LoadingSuccessPreset } from './domains/loading/LoadingSuccess'
import { LoadingErrorPreset } from './domains/loading/LoadingError'
import { LoadingLoadingPreset } from './domains/loading/LoadingLoading'
import { LoadingEmptyPreset } from './domains/loading/LoadingEmpty'
import { LoadingExitPreset } from './domains/loading/LoadingExit'
import { LoadingIdlePreset } from './domains/loading/LoadingIdle'
import { LoadingProgressPreset } from './domains/loading/LoadingProgress'
import { EmptyEnterPreset } from './domains/empty/EmptyEnter'
import { EmptyPressPreset } from './domains/empty/EmptyPress'
import { EmptyHighlightPreset } from './domains/empty/EmptyHighlight'
import { EmptySuccessPreset } from './domains/empty/EmptySuccess'
import { EmptyErrorPreset } from './domains/empty/EmptyError'
import { EmptyLoadingPreset } from './domains/empty/EmptyLoading'
import { EmptyEmptyPreset } from './domains/empty/EmptyEmpty'
import { EmptyExitPreset } from './domains/empty/EmptyExit'
import { EmptyIdlePreset } from './domains/empty/EmptyIdle'
import { EmptyProgressPreset } from './domains/empty/EmptyProgress'
import { ErrorsEnterPreset } from './domains/errors/ErrorsEnter'
import { ErrorsPressPreset } from './domains/errors/ErrorsPress'
import { ErrorsHighlightPreset } from './domains/errors/ErrorsHighlight'
import { ErrorsSuccessPreset } from './domains/errors/ErrorsSuccess'
import { ErrorsErrorPreset } from './domains/errors/ErrorsError'
import { ErrorsLoadingPreset } from './domains/errors/ErrorsLoading'
import { ErrorsEmptyPreset } from './domains/errors/ErrorsEmpty'
import { ErrorsExitPreset } from './domains/errors/ErrorsExit'
import { ErrorsIdlePreset } from './domains/errors/ErrorsIdle'
import { ErrorsProgressPreset } from './domains/errors/ErrorsProgress'
import { SuccessEnterPreset } from './domains/success/SuccessEnter'
import { SuccessPressPreset } from './domains/success/SuccessPress'
import { SuccessHighlightPreset } from './domains/success/SuccessHighlight'
import { SuccessSuccessPreset } from './domains/success/SuccessSuccess'
import { SuccessErrorPreset } from './domains/success/SuccessError'
import { SuccessLoadingPreset } from './domains/success/SuccessLoading'
import { SuccessEmptyPreset } from './domains/success/SuccessEmpty'
import { SuccessExitPreset } from './domains/success/SuccessExit'
import { SuccessIdlePreset } from './domains/success/SuccessIdle'
import { SuccessProgressPreset } from './domains/success/SuccessProgress'
import { PaymentEnterPreset } from './domains/payment/PaymentEnter'
import { PaymentPressPreset } from './domains/payment/PaymentPress'
import { PaymentHighlightPreset } from './domains/payment/PaymentHighlight'
import { PaymentSuccessPreset } from './domains/payment/PaymentSuccess'
import { PaymentErrorPreset } from './domains/payment/PaymentError'
import { PaymentLoadingPreset } from './domains/payment/PaymentLoading'
import { PaymentEmptyPreset } from './domains/payment/PaymentEmpty'
import { PaymentExitPreset } from './domains/payment/PaymentExit'
import { PaymentIdlePreset } from './domains/payment/PaymentIdle'
import { PaymentProgressPreset } from './domains/payment/PaymentProgress'
import { WhatsAppEnterPreset } from './domains/whatsapp/WhatsAppEnter'
import { WhatsAppPressPreset } from './domains/whatsapp/WhatsAppPress'
import { WhatsAppHighlightPreset } from './domains/whatsapp/WhatsAppHighlight'
import { WhatsAppSuccessPreset } from './domains/whatsapp/WhatsAppSuccess'
import { WhatsAppErrorPreset } from './domains/whatsapp/WhatsAppError'
import { WhatsAppLoadingPreset } from './domains/whatsapp/WhatsAppLoading'
import { WhatsAppEmptyPreset } from './domains/whatsapp/WhatsAppEmpty'
import { WhatsAppExitPreset } from './domains/whatsapp/WhatsAppExit'
import { WhatsAppIdlePreset } from './domains/whatsapp/WhatsAppIdle'
import { WhatsAppProgressPreset } from './domains/whatsapp/WhatsAppProgress'
import { IdentityEnterPreset } from './domains/identity/IdentityEnter'
import { IdentityPressPreset } from './domains/identity/IdentityPress'
import { IdentityHighlightPreset } from './domains/identity/IdentityHighlight'
import { IdentitySuccessPreset } from './domains/identity/IdentitySuccess'
import { IdentityErrorPreset } from './domains/identity/IdentityError'
import { IdentityLoadingPreset } from './domains/identity/IdentityLoading'
import { IdentityEmptyPreset } from './domains/identity/IdentityEmpty'
import { IdentityExitPreset } from './domains/identity/IdentityExit'
import { IdentityIdlePreset } from './domains/identity/IdentityIdle'
import { IdentityProgressPreset } from './domains/identity/IdentityProgress'
import { PlatformEnterPreset } from './domains/platform/PlatformEnter'
import { PlatformPressPreset } from './domains/platform/PlatformPress'
import { PlatformHighlightPreset } from './domains/platform/PlatformHighlight'
import { PlatformSuccessPreset } from './domains/platform/PlatformSuccess'
import { PlatformErrorPreset } from './domains/platform/PlatformError'
import { PlatformLoadingPreset } from './domains/platform/PlatformLoading'
import { PlatformEmptyPreset } from './domains/platform/PlatformEmpty'
import { PlatformExitPreset } from './domains/platform/PlatformExit'
import { PlatformIdlePreset } from './domains/platform/PlatformIdle'
import { PlatformProgressPreset } from './domains/platform/PlatformProgress'
import { ParentEnterPreset } from './domains/parent/ParentEnter'
import { ParentPressPreset } from './domains/parent/ParentPress'
import { ParentHighlightPreset } from './domains/parent/ParentHighlight'
import { ParentSuccessPreset } from './domains/parent/ParentSuccess'
import { ParentErrorPreset } from './domains/parent/ParentError'
import { ParentLoadingPreset } from './domains/parent/ParentLoading'
import { ParentEmptyPreset } from './domains/parent/ParentEmpty'
import { ParentExitPreset } from './domains/parent/ParentExit'
import { ParentIdlePreset } from './domains/parent/ParentIdle'
import { ParentProgressPreset } from './domains/parent/ParentProgress'
import { TeacherEnterPreset } from './domains/teacher/TeacherEnter'
import { TeacherPressPreset } from './domains/teacher/TeacherPress'
import { TeacherHighlightPreset } from './domains/teacher/TeacherHighlight'
import { TeacherSuccessPreset } from './domains/teacher/TeacherSuccess'
import { TeacherErrorPreset } from './domains/teacher/TeacherError'
import { TeacherLoadingPreset } from './domains/teacher/TeacherLoading'
import { TeacherEmptyPreset } from './domains/teacher/TeacherEmpty'
import { TeacherExitPreset } from './domains/teacher/TeacherExit'
import { TeacherIdlePreset } from './domains/teacher/TeacherIdle'
import { TeacherProgressPreset } from './domains/teacher/TeacherProgress'
import { AssistantEnterPreset } from './domains/assistant/AssistantEnter'
import { AssistantPressPreset } from './domains/assistant/AssistantPress'
import { AssistantHighlightPreset } from './domains/assistant/AssistantHighlight'
import { AssistantSuccessPreset } from './domains/assistant/AssistantSuccess'
import { AssistantErrorPreset } from './domains/assistant/AssistantError'
import { AssistantLoadingPreset } from './domains/assistant/AssistantLoading'
import { AssistantEmptyPreset } from './domains/assistant/AssistantEmpty'
import { AssistantExitPreset } from './domains/assistant/AssistantExit'
import { AssistantIdlePreset } from './domains/assistant/AssistantIdle'
import { AssistantProgressPreset } from './domains/assistant/AssistantProgress'
import { AdminEnterPreset } from './domains/admin/AdminEnter'
import { AdminPressPreset } from './domains/admin/AdminPress'
import { AdminHighlightPreset } from './domains/admin/AdminHighlight'
import { AdminSuccessPreset } from './domains/admin/AdminSuccess'
import { AdminErrorPreset } from './domains/admin/AdminError'
import { AdminLoadingPreset } from './domains/admin/AdminLoading'
import { AdminEmptyPreset } from './domains/admin/AdminEmpty'
import { AdminExitPreset } from './domains/admin/AdminExit'
import { AdminIdlePreset } from './domains/admin/AdminIdle'
import { AdminProgressPreset } from './domains/admin/AdminProgress'
import { ProfileEnterPreset } from './domains/profile/ProfileEnter'
import { ProfilePressPreset } from './domains/profile/ProfilePress'
import { ProfileHighlightPreset } from './domains/profile/ProfileHighlight'
import { ProfileSuccessPreset } from './domains/profile/ProfileSuccess'
import { ProfileErrorPreset } from './domains/profile/ProfileError'
import { ProfileLoadingPreset } from './domains/profile/ProfileLoading'
import { ProfileEmptyPreset } from './domains/profile/ProfileEmpty'
import { ProfileExitPreset } from './domains/profile/ProfileExit'
import { ProfileIdlePreset } from './domains/profile/ProfileIdle'
import { ProfileProgressPreset } from './domains/profile/ProfileProgress'
import { SettingsEnterPreset } from './domains/settings/SettingsEnter'
import { SettingsPressPreset } from './domains/settings/SettingsPress'
import { SettingsHighlightPreset } from './domains/settings/SettingsHighlight'
import { SettingsSuccessPreset } from './domains/settings/SettingsSuccess'
import { SettingsErrorPreset } from './domains/settings/SettingsError'
import { SettingsLoadingPreset } from './domains/settings/SettingsLoading'
import { SettingsEmptyPreset } from './domains/settings/SettingsEmpty'
import { SettingsExitPreset } from './domains/settings/SettingsExit'
import { SettingsIdlePreset } from './domains/settings/SettingsIdle'
import { SettingsProgressPreset } from './domains/settings/SettingsProgress'
import { UploadEnterPreset } from './domains/upload/UploadEnter'
import { UploadPressPreset } from './domains/upload/UploadPress'
import { UploadHighlightPreset } from './domains/upload/UploadHighlight'
import { UploadSuccessPreset } from './domains/upload/UploadSuccess'
import { UploadErrorPreset } from './domains/upload/UploadError'
import { UploadLoadingPreset } from './domains/upload/UploadLoading'
import { UploadEmptyPreset } from './domains/upload/UploadEmpty'
import { UploadExitPreset } from './domains/upload/UploadExit'
import { UploadIdlePreset } from './domains/upload/UploadIdle'
import { UploadProgressPreset } from './domains/upload/UploadProgress'
import { QrEnterPreset } from './domains/qr/QrEnter'
import { QrPressPreset } from './domains/qr/QrPress'
import { QrHighlightPreset } from './domains/qr/QrHighlight'
import { QrSuccessPreset } from './domains/qr/QrSuccess'
import { QrErrorPreset } from './domains/qr/QrError'
import { QrLoadingPreset } from './domains/qr/QrLoading'
import { QrEmptyPreset } from './domains/qr/QrEmpty'
import { QrExitPreset } from './domains/qr/QrExit'
import { QrIdlePreset } from './domains/qr/QrIdle'
import { QrProgressPreset } from './domains/qr/QrProgress'
import { ReportsEnterPreset } from './domains/reports/ReportsEnter'
import { ReportsPressPreset } from './domains/reports/ReportsPress'
import { ReportsHighlightPreset } from './domains/reports/ReportsHighlight'
import { ReportsSuccessPreset } from './domains/reports/ReportsSuccess'
import { ReportsErrorPreset } from './domains/reports/ReportsError'
import { ReportsLoadingPreset } from './domains/reports/ReportsLoading'
import { ReportsEmptyPreset } from './domains/reports/ReportsEmpty'
import { ReportsExitPreset } from './domains/reports/ReportsExit'
import { ReportsIdlePreset } from './domains/reports/ReportsIdle'
import { ReportsProgressPreset } from './domains/reports/ReportsProgress'
import { SubscriptionEnterPreset } from './domains/subscription/SubscriptionEnter'
import { SubscriptionPressPreset } from './domains/subscription/SubscriptionPress'
import { SubscriptionHighlightPreset } from './domains/subscription/SubscriptionHighlight'
import { SubscriptionSuccessPreset } from './domains/subscription/SubscriptionSuccess'
import { SubscriptionErrorPreset } from './domains/subscription/SubscriptionError'
import { SubscriptionLoadingPreset } from './domains/subscription/SubscriptionLoading'
import { SubscriptionEmptyPreset } from './domains/subscription/SubscriptionEmpty'
import { SubscriptionExitPreset } from './domains/subscription/SubscriptionExit'
import { SubscriptionIdlePreset } from './domains/subscription/SubscriptionIdle'
import { SubscriptionProgressPreset } from './domains/subscription/SubscriptionProgress'
import type { MotionPreset } from './types'

export const MOTION_REGISTRY: MotionPreset[] = [
  FadePreset,
  SlidePreset,
  ScalePreset,
  PopPreset,
  FlipPreset,
  TiltPreset,
  SwingPreset,
  ShakePreset,
  PulsePreset,
  BreathePreset,
  FloatPreset,
  SpinPreset,
  ShimmerPreset,
  SkeletonPreset,
  SweepPreset,
  RipplePreset,
  MagneticPreset,
  ParallaxPreset,
  MarqueePreset,
  TypewriterPreset,
  UnderlinePreset,
  MarkerPreset,
  CirclePreset,
  BoxPreset,
  BracketPreset,
  GlowPreset,
  PillPreset,
  DotTrailPreset,
  SparklePreset,
  CheckDrawPreset,
  CrossDrawPreset,
  ArrowDrawPreset,
  RingProgressPreset,
  BarProgressPreset,
  NumberTickerPreset,
  StarBurstPreset,
  ConfettiLitePreset,
  RibbonPreset,
  StampInPreset,
  SealSpinPreset,
  PageFadePreset,
  PageSlidePreset,
  SheetUpPreset,
  DrawerInPreset,
  DialogPopPreset,
  ToastInPreset,
  TabSwapPreset,
  ListReorderPreset,
  CardExpandPreset,
  HeroMorphPreset,
  HomeEnterPreset,
  HomePressPreset,
  HomeHighlightPreset,
  HomeSuccessPreset,
  HomeErrorPreset,
  HomeLoadingPreset,
  HomeEmptyPreset,
  HomeExitPreset,
  HomeIdlePreset,
  HomeProgressPreset,
  StudentsEnterPreset,
  StudentsPressPreset,
  StudentsHighlightPreset,
  StudentsSuccessPreset,
  StudentsErrorPreset,
  StudentsLoadingPreset,
  StudentsEmptyPreset,
  StudentsExitPreset,
  StudentsIdlePreset,
  StudentsProgressPreset,
  AttendanceEnterPreset,
  AttendancePressPreset,
  AttendanceHighlightPreset,
  AttendanceSuccessPreset,
  AttendanceErrorPreset,
  AttendanceLoadingPreset,
  AttendanceEmptyPreset,
  AttendanceExitPreset,
  AttendanceIdlePreset,
  AttendanceProgressPreset,
  ExamsEnterPreset,
  ExamsPressPreset,
  ExamsHighlightPreset,
  ExamsSuccessPreset,
  ExamsErrorPreset,
  ExamsLoadingPreset,
  ExamsEmptyPreset,
  ExamsExitPreset,
  ExamsIdlePreset,
  ExamsProgressPreset,
  FinanceEnterPreset,
  FinancePressPreset,
  FinanceHighlightPreset,
  FinanceSuccessPreset,
  FinanceErrorPreset,
  FinanceLoadingPreset,
  FinanceEmptyPreset,
  FinanceExitPreset,
  FinanceIdlePreset,
  FinanceProgressPreset,
  LessonsEnterPreset,
  LessonsPressPreset,
  LessonsHighlightPreset,
  LessonsSuccessPreset,
  LessonsErrorPreset,
  LessonsLoadingPreset,
  LessonsEmptyPreset,
  LessonsExitPreset,
  LessonsIdlePreset,
  LessonsProgressPreset,
  GroupsEnterPreset,
  GroupsPressPreset,
  GroupsHighlightPreset,
  GroupsSuccessPreset,
  GroupsErrorPreset,
  GroupsLoadingPreset,
  GroupsEmptyPreset,
  GroupsExitPreset,
  GroupsIdlePreset,
  GroupsProgressPreset,
  LeaderboardEnterPreset,
  LeaderboardPressPreset,
  LeaderboardHighlightPreset,
  LeaderboardSuccessPreset,
  LeaderboardErrorPreset,
  LeaderboardLoadingPreset,
  LeaderboardEmptyPreset,
  LeaderboardExitPreset,
  LeaderboardIdlePreset,
  LeaderboardProgressPreset,
  HomeworkEnterPreset,
  HomeworkPressPreset,
  HomeworkHighlightPreset,
  HomeworkSuccessPreset,
  HomeworkErrorPreset,
  HomeworkLoadingPreset,
  HomeworkEmptyPreset,
  HomeworkExitPreset,
  HomeworkIdlePreset,
  HomeworkProgressPreset,
  CalendarEnterPreset,
  CalendarPressPreset,
  CalendarHighlightPreset,
  CalendarSuccessPreset,
  CalendarErrorPreset,
  CalendarLoadingPreset,
  CalendarEmptyPreset,
  CalendarExitPreset,
  CalendarIdlePreset,
  CalendarProgressPreset,
  AuthEnterPreset,
  AuthPressPreset,
  AuthHighlightPreset,
  AuthSuccessPreset,
  AuthErrorPreset,
  AuthLoadingPreset,
  AuthEmptyPreset,
  AuthExitPreset,
  AuthIdlePreset,
  AuthProgressPreset,
  NotificationsEnterPreset,
  NotificationsPressPreset,
  NotificationsHighlightPreset,
  NotificationsSuccessPreset,
  NotificationsErrorPreset,
  NotificationsLoadingPreset,
  NotificationsEmptyPreset,
  NotificationsExitPreset,
  NotificationsIdlePreset,
  NotificationsProgressPreset,
  SearchEnterPreset,
  SearchPressPreset,
  SearchHighlightPreset,
  SearchSuccessPreset,
  SearchErrorPreset,
  SearchLoadingPreset,
  SearchEmptyPreset,
  SearchExitPreset,
  SearchIdlePreset,
  SearchProgressPreset,
  FormsEnterPreset,
  FormsPressPreset,
  FormsHighlightPreset,
  FormsSuccessPreset,
  FormsErrorPreset,
  FormsLoadingPreset,
  FormsEmptyPreset,
  FormsExitPreset,
  FormsIdlePreset,
  FormsProgressPreset,
  ListsEnterPreset,
  ListsPressPreset,
  ListsHighlightPreset,
  ListsSuccessPreset,
  ListsErrorPreset,
  ListsLoadingPreset,
  ListsEmptyPreset,
  ListsExitPreset,
  ListsIdlePreset,
  ListsProgressPreset,
  DialogsEnterPreset,
  DialogsPressPreset,
  DialogsHighlightPreset,
  DialogsSuccessPreset,
  DialogsErrorPreset,
  DialogsLoadingPreset,
  DialogsEmptyPreset,
  DialogsExitPreset,
  DialogsIdlePreset,
  DialogsProgressPreset,
  NavigationEnterPreset,
  NavigationPressPreset,
  NavigationHighlightPreset,
  NavigationSuccessPreset,
  NavigationErrorPreset,
  NavigationLoadingPreset,
  NavigationEmptyPreset,
  NavigationExitPreset,
  NavigationIdlePreset,
  NavigationProgressPreset,
  FeedbackEnterPreset,
  FeedbackPressPreset,
  FeedbackHighlightPreset,
  FeedbackSuccessPreset,
  FeedbackErrorPreset,
  FeedbackLoadingPreset,
  FeedbackEmptyPreset,
  FeedbackExitPreset,
  FeedbackIdlePreset,
  FeedbackProgressPreset,
  LoadingEnterPreset,
  LoadingPressPreset,
  LoadingHighlightPreset,
  LoadingSuccessPreset,
  LoadingErrorPreset,
  LoadingLoadingPreset,
  LoadingEmptyPreset,
  LoadingExitPreset,
  LoadingIdlePreset,
  LoadingProgressPreset,
  EmptyEnterPreset,
  EmptyPressPreset,
  EmptyHighlightPreset,
  EmptySuccessPreset,
  EmptyErrorPreset,
  EmptyLoadingPreset,
  EmptyEmptyPreset,
  EmptyExitPreset,
  EmptyIdlePreset,
  EmptyProgressPreset,
  ErrorsEnterPreset,
  ErrorsPressPreset,
  ErrorsHighlightPreset,
  ErrorsSuccessPreset,
  ErrorsErrorPreset,
  ErrorsLoadingPreset,
  ErrorsEmptyPreset,
  ErrorsExitPreset,
  ErrorsIdlePreset,
  ErrorsProgressPreset,
  SuccessEnterPreset,
  SuccessPressPreset,
  SuccessHighlightPreset,
  SuccessSuccessPreset,
  SuccessErrorPreset,
  SuccessLoadingPreset,
  SuccessEmptyPreset,
  SuccessExitPreset,
  SuccessIdlePreset,
  SuccessProgressPreset,
  PaymentEnterPreset,
  PaymentPressPreset,
  PaymentHighlightPreset,
  PaymentSuccessPreset,
  PaymentErrorPreset,
  PaymentLoadingPreset,
  PaymentEmptyPreset,
  PaymentExitPreset,
  PaymentIdlePreset,
  PaymentProgressPreset,
  WhatsAppEnterPreset,
  WhatsAppPressPreset,
  WhatsAppHighlightPreset,
  WhatsAppSuccessPreset,
  WhatsAppErrorPreset,
  WhatsAppLoadingPreset,
  WhatsAppEmptyPreset,
  WhatsAppExitPreset,
  WhatsAppIdlePreset,
  WhatsAppProgressPreset,
  IdentityEnterPreset,
  IdentityPressPreset,
  IdentityHighlightPreset,
  IdentitySuccessPreset,
  IdentityErrorPreset,
  IdentityLoadingPreset,
  IdentityEmptyPreset,
  IdentityExitPreset,
  IdentityIdlePreset,
  IdentityProgressPreset,
  PlatformEnterPreset,
  PlatformPressPreset,
  PlatformHighlightPreset,
  PlatformSuccessPreset,
  PlatformErrorPreset,
  PlatformLoadingPreset,
  PlatformEmptyPreset,
  PlatformExitPreset,
  PlatformIdlePreset,
  PlatformProgressPreset,
  ParentEnterPreset,
  ParentPressPreset,
  ParentHighlightPreset,
  ParentSuccessPreset,
  ParentErrorPreset,
  ParentLoadingPreset,
  ParentEmptyPreset,
  ParentExitPreset,
  ParentIdlePreset,
  ParentProgressPreset,
  TeacherEnterPreset,
  TeacherPressPreset,
  TeacherHighlightPreset,
  TeacherSuccessPreset,
  TeacherErrorPreset,
  TeacherLoadingPreset,
  TeacherEmptyPreset,
  TeacherExitPreset,
  TeacherIdlePreset,
  TeacherProgressPreset,
  AssistantEnterPreset,
  AssistantPressPreset,
  AssistantHighlightPreset,
  AssistantSuccessPreset,
  AssistantErrorPreset,
  AssistantLoadingPreset,
  AssistantEmptyPreset,
  AssistantExitPreset,
  AssistantIdlePreset,
  AssistantProgressPreset,
  AdminEnterPreset,
  AdminPressPreset,
  AdminHighlightPreset,
  AdminSuccessPreset,
  AdminErrorPreset,
  AdminLoadingPreset,
  AdminEmptyPreset,
  AdminExitPreset,
  AdminIdlePreset,
  AdminProgressPreset,
  ProfileEnterPreset,
  ProfilePressPreset,
  ProfileHighlightPreset,
  ProfileSuccessPreset,
  ProfileErrorPreset,
  ProfileLoadingPreset,
  ProfileEmptyPreset,
  ProfileExitPreset,
  ProfileIdlePreset,
  ProfileProgressPreset,
  SettingsEnterPreset,
  SettingsPressPreset,
  SettingsHighlightPreset,
  SettingsSuccessPreset,
  SettingsErrorPreset,
  SettingsLoadingPreset,
  SettingsEmptyPreset,
  SettingsExitPreset,
  SettingsIdlePreset,
  SettingsProgressPreset,
  UploadEnterPreset,
  UploadPressPreset,
  UploadHighlightPreset,
  UploadSuccessPreset,
  UploadErrorPreset,
  UploadLoadingPreset,
  UploadEmptyPreset,
  UploadExitPreset,
  UploadIdlePreset,
  UploadProgressPreset,
  QrEnterPreset,
  QrPressPreset,
  QrHighlightPreset,
  QrSuccessPreset,
  QrErrorPreset,
  QrLoadingPreset,
  QrEmptyPreset,
  QrExitPreset,
  QrIdlePreset,
  QrProgressPreset,
  ReportsEnterPreset,
  ReportsPressPreset,
  ReportsHighlightPreset,
  ReportsSuccessPreset,
  ReportsErrorPreset,
  ReportsLoadingPreset,
  ReportsEmptyPreset,
  ReportsExitPreset,
  ReportsIdlePreset,
  ReportsProgressPreset,
  SubscriptionEnterPreset,
  SubscriptionPressPreset,
  SubscriptionHighlightPreset,
  SubscriptionSuccessPreset,
  SubscriptionErrorPreset,
  SubscriptionLoadingPreset,
  SubscriptionEmptyPreset,
  SubscriptionExitPreset,
  SubscriptionIdlePreset,
  SubscriptionProgressPreset,
]
export const MOTION_COUNT = MOTION_REGISTRY.length
export function motionByDomain(domain: string){ return MOTION_REGISTRY.filter(p=>p.domain===domain) }
