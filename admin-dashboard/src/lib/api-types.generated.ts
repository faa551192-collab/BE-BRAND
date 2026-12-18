/**
 * GENERATED FILE — DO NOT EDIT BY HAND.
 *
 * Source: backend FastAPI OpenAPI schema (235 paths, 298 schemas),
 * generated offline by scripts/generate-api-types.mjs.
 * Regenerate after any backend contract change:
 *   cd admin-dashboard && npm run generate:api-types
 * CI enforces freshness via: npm run check:api-types
 *
 * Manual types in ./types.ts remain the app's working types; this
 * file is the contract of record they must not drift from. New code
 * should prefer types from here (components['schemas'][...]).
 */

export interface paths {
    "/api/v1/announcements/active": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Active Announcements */
        get: operations["active_announcements_api_v1_announcements_active_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attendance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Attendance */
        get: operations["list_attendance_api_v1_attendance_get"];
        put?: never;
        /** Record Attendance */
        post: operations["record_attendance_api_v1_attendance_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attendance/roster": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Attendance Roster
         * @description Mono identity: one session's roster in one call — enrolled
         *     students, each one's status that day (null = unmarked),
         *     present/absent/late/remaining counters, and the session time.
         *     Staff who may record attendance for the group only;
         *     session_date defaults to today (Africa/Cairo).
         */
        get: operations["attendance_roster_api_v1_attendance_roster_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attendance/scan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Scan Attendance
         * @description Phase 19: record attendance from one QR scan. The scanned
         *     student is marked present for the session; scanning an already
         *     present student returns the existing row with
         *     ``already_recorded`` true. Same write scope as recording
         *     attendance (OWNER/ADMIN, the group's own teacher, or an
         *     attendance-job assistant).
         */
        post: operations["scan_attendance_api_v1_attendance_scan_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attendance/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Attendance Summary */
        get: operations["attendance_summary_api_v1_attendance_summary_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attendance/{record_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Attendance */
        get: operations["get_attendance_api_v1_attendance__record_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Attendance */
        patch: operations["update_attendance_api_v1_attendance__record_id__patch"];
        trace?: never;
    };
    "/api/v1/audit-logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Audit Logs */
        get: operations["audit_logs_api_v1_audit_logs_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/2fa/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Totp Confirm */
        post: operations["totp_confirm_api_v1_auth_2fa_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/2fa/disable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Totp Disable */
        post: operations["totp_disable_api_v1_auth_2fa_disable_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/2fa/enroll": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Totp Enroll
         * @description Start 2FA enrollment (owner/admin/super-admin). Requires the
         *     current password. The secret and recovery codes are returned
         *     ONCE.
         */
        post: operations["totp_enroll_api_v1_auth_2fa_enroll_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/2fa/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Totp Status */
        get: operations["totp_status_api_v1_auth_2fa_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/change-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Change Password
         * @description Change your own password (gap-audit fix). Rate-limited like
         *     login (5 failures/account, 20/IP per lockout window): a stolen
         *     access token must not become a password-guessing oracle.
         *     Revokes every other session; this session survives when its
         *     refresh token is presented (body or cookie).
         */
        post: operations["change_password_api_v1_auth_change_password_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/csrf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Csrf Token
         * @description Mint (or re-issue) the CSRF token: the frontend reads it from
         *     the readable CSRF cookie and sends it back in the X-CSRF-Token
         *     header on writes. A GET needs no CSRF token itself. The value is
         *     also returned in the body so a client that cannot read cookies
         *     (e.g. a test) can still use it.
         */
        get: operations["csrf_token_api_v1_auth_csrf_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Login */
        post: operations["login_api_v1_auth_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Login Totp
         * @description Second login step for 2FA accounts: challenge token (from
         *     POST /auth/login) + TOTP or recovery code -> session cookies.
         *     Rate-limited per account and IP like login.
         */
        post: operations["login_totp_api_v1_auth_login_totp_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Logout */
        post: operations["logout_api_v1_auth_logout_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Me */
        get: operations["me_api_v1_auth_me_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me/avatar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get My Avatar
         * @description Serve your own avatar (authenticated; no user id is accepted,
         *     so nobody can read another user's avatar here). 404 = none set.
         */
        get: operations["get_my_avatar_api_v1_auth_me_avatar_get"];
        put?: never;
        /**
         * Upload My Avatar
         * @description Upload/replace your own avatar (JPEG/PNG/WebP, max 2 MB).
         *     organization_id selects whose stored-files row holds the bytes;
         *     membership in it is verified (any role — it is your own photo).
         */
        post: operations["upload_my_avatar_api_v1_auth_me_avatar_post"];
        /**
         * Delete My Avatar
         * @description Remove your own avatar. No avatar is a no-op.
         */
        delete: operations["delete_my_avatar_api_v1_auth_me_avatar_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/otp/account-activation/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Otp Account Activation Confirm */
        post: operations["otp_account_activation_confirm_api_v1_auth_otp_account_activation_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/otp/account-activation/request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Otp Account Activation Request */
        post: operations["otp_account_activation_request_api_v1_auth_otp_account_activation_request_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/otp/password-reset/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Otp Password Reset Confirm */
        post: operations["otp_password_reset_confirm_api_v1_auth_otp_password_reset_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/otp/password-reset/request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Otp Password Reset Request */
        post: operations["otp_password_reset_request_api_v1_auth_otp_password_reset_request_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password-reset/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Password Reset Confirm */
        post: operations["password_reset_confirm_api_v1_auth_password_reset_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password-reset/request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Password Reset Request */
        post: operations["password_reset_request_api_v1_auth_password_reset_request_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Refresh */
        post: operations["refresh_api_v1_auth_refresh_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Register */
        post: operations["register_api_v1_auth_register_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/support/grant": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Support Grant */
        post: operations["support_grant_api_v1_auth_support_grant_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/support/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Support Revoke */
        post: operations["support_revoke_api_v1_auth_support_revoke_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/support/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Support Status */
        get: operations["support_status_api_v1_auth_support_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/whatsapp-otp/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Whatsapp Otp Status
         * @description Honest platform-level WhatsApp state for the UI: there is
         *     no platform sender — each organization sends from its own
         *     connected number (owner/admin state at
         *     GET /organizations/{id}/whatsapp), otherwise the manual wa.me
         *     fallback is what staff have. No keys, no approval claims.
         */
        get: operations["whatsapp_otp_status_api_v1_auth_whatsapp_otp_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Exams */
        get: operations["list_exams_api_v1_exams_get"];
        put?: never;
        /** Create Exam */
        post: operations["create_exam_api_v1_exams_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Grades Summary */
        get: operations["grades_summary_api_v1_exams_summary_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams/{exam_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Exam */
        get: operations["get_exam_api_v1_exams__exam_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Exam
         * @description Phase 3.5 Batch C: edit exam fields. Only fields present in
         *     the request change (model_fields_set), so exam_date/group can
         *     be cleared explicitly without touching the rest.
         */
        patch: operations["update_exam_api_v1_exams__exam_id__patch"];
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/cheating-flags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Cheating Flags */
        get: operations["cheating_flags_api_v1_exams__exam_id__cheating_flags_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/questions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Exam Questions
         * @description Teacher view of a built-in MCQ exam's questions WITH the
         *     correct answers, for review. Students must never call this —
         *     they take the exam through GET /{exam_id}/take.
         */
        get: operations["get_exam_questions_api_v1_exams__exam_id__questions_get"];
        /**
         * Replace Exam Questions
         * @description Replace all questions of a built-in MCQ exam. Locked once any
         *     student has submitted an answer or any result exists.
         */
        put: operations["replace_exam_questions_api_v1_exams__exam_id__questions_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/results": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Results */
        get: operations["list_results_api_v1_exams__exam_id__results_get"];
        put?: never;
        /** Record Results */
        post: operations["record_results_api_v1_exams__exam_id__results_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/results/{student_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Result */
        patch: operations["update_result_api_v1_exams__exam_id__results__student_id__patch"];
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Set Exam Status
         * @description Lifecycle transition: draft / published / scheduled.
         */
        patch: operations["set_exam_status_api_v1_exams__exam_id__status_patch"];
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Exam
         * @description A student submits their answers to a built-in MCQ exam. The
         *     exam is auto-graded immediately and the marks land in the
         *     student's file. Every question must be answered.
         */
        post: operations["submit_exam_api_v1_exams__exam_id__submit_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exams/{exam_id}/take": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Exam Take
         * @description Student view of a built-in MCQ exam: questions WITHOUT the
         *     correct answers, plus their own submission state.
         */
        get: operations["get_exam_take_api_v1_exams__exam_id__take_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Fees */
        get: operations["list_fees_api_v1_fees_get"];
        put?: never;
        /** Create Fee */
        post: operations["create_fee_api_v1_fees_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/bulk": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Bulk Create Fees */
        post: operations["bulk_create_fees_api_v1_fees_bulk_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Fee */
        get: operations["get_fee_api_v1_fees__fee_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Fee
         * @description Phase 3.5 Batch C: edit an invoice (amount/due/description).
         *     Payment rows are append-only and never edited; the amount can
         *     never drop below the settled sum (422 in core).
         */
        patch: operations["update_fee_api_v1_fees__fee_id__patch"];
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/checkout-online": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Checkout Online */
        post: operations["checkout_online_api_v1_fees__fee_id__checkout_online_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/payment-claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Payment Claim
         * @description Student/parent submits a Vodafone Cash or InstaPay
         *     transfer reference (+ optional screenshot). The claim is
         *     pending_confirmation — NOT paid.
         */
        post: operations["submit_payment_claim_api_v1_fees__fee_id__payment_claims_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/payment-methods": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Fee Payment Methods
         * @description «ادفع»: Vodafone Cash + InstaPay destinations/steps for
         *     one fee (nulls for supervision).
         */
        get: operations["fee_payment_methods_api_v1_fees__fee_id__payment_methods_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Payments */
        get: operations["list_payments_api_v1_fees__fee_id__payments_get"];
        put?: never;
        /** Record Payment */
        post: operations["record_payment_api_v1_fees__fee_id__payments_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/receipt": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Fee Receipt
         * @description The data for a payment receipt (printable in the UI, or sent
         *     to the parent on WhatsApp as text).
         */
        get: operations["fee_receipt_api_v1_fees__fee_id__receipt_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/vodafone-cash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Vodafone Cash Pay View
         * @description «ادفع فودافون كاش»: number, amount due, steps, pending state.
         */
        get: operations["vodafone_cash_pay_view_api_v1_fees__fee_id__vodafone_cash_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/vodafone-cash-claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Vodafone Cash Claim
         * @description Student/parent submits the transfer reference (+ optional
         *     screenshot). The claim is pending_confirmation — NOT paid.
         */
        post: operations["submit_vodafone_cash_claim_api_v1_fees__fee_id__vodafone_cash_claims_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fees/{fee_id}/waive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Waive Fee
         * @description Discount / waive a fee (e.g. a free month). Append-only: the
         *     waiver is a negative payment row (method='waiver') — the fee is
         *     never edited or deleted. Omit amount to waive the whole
         *     remaining balance; reason is required and kept in the audit log.
         */
        post: operations["waive_fee_api_v1_fees__fee_id__waive_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/arrears": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Arrears */
        get: operations["arrears_api_v1_finance_arrears_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/collection-history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Collection History */
        get: operations["collection_history_api_v1_finance_collection_history_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/monthly-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Monthly Summary
         * @description Income this month (net payments received in the month) +
         *     per-group money. Owner only. year/month are optional and
         *     default to the current UTC year/month (Fix Round 3 item 08);
         *     invalid values still 422.
         */
        get: operations["monthly_summary_api_v1_finance_monthly_summary_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payment-claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Payment Claims */
        get: operations["list_payment_claims_api_v1_finance_payment_claims_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payment-claims/{claim_id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm Payment Claim
         * @description OWNER only: money arrived — fee becomes paid/partial.
         */
        post: operations["confirm_payment_claim_api_v1_finance_payment_claims__claim_id__confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payment-claims/{claim_id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reject Payment Claim
         * @description OWNER only: reject with a reason; fee stays unpaid.
         */
        post: operations["reject_payment_claim_api_v1_finance_payment_claims__claim_id__reject_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payment-claims/{claim_id}/screenshot": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Payment Claim Screenshot */
        get: operations["payment_claim_screenshot_api_v1_finance_payment_claims__claim_id__screenshot_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/groups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Groups */
        get: operations["list_groups_api_v1_groups_get"];
        put?: never;
        /** Create Group */
        post: operations["create_group_api_v1_groups_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/groups/{group_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Group */
        get: operations["get_group_api_v1_groups__group_id__get"];
        put?: never;
        post?: never;
        /** Delete Group */
        delete: operations["delete_group_api_v1_groups__group_id__delete"];
        options?: never;
        head?: never;
        /** Update Group */
        patch: operations["update_group_api_v1_groups__group_id__patch"];
        trace?: never;
    };
    "/api/v1/groups/{group_id}/enrollments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Enrollments */
        get: operations["list_enrollments_api_v1_groups__group_id__enrollments_get"];
        put?: never;
        /** Add Enrollment */
        post: operations["add_enrollment_api_v1_groups__group_id__enrollments_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/groups/{group_id}/enrollments/bulk": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Bulk Add Enrollments
         * @description Add many students to a group in one call. Partial success is
         *     normal — see the skipped list (already_enrolled, archived,
         *     group_full, ...). Capacity is a hard block.
         */
        post: operations["bulk_add_enrollments_api_v1_groups__group_id__enrollments_bulk_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/groups/{group_id}/enrollments/{student_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove Enrollment */
        delete: operations["remove_enrollment_api_v1_groups__group_id__enrollments__student_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/groups/{group_id}/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Group Summary
         * @description The group on one click: attendance rate, average grade, and
         *     money for this group only (who paid / who did not). The money
         *     section is null for teachers (Phase 13 — no financial data).
         */
        get: operations["group_summary_api_v1_groups__group_id__summary_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Homework */
        get: operations["list_homework_api_v1_homework_get"];
        put?: never;
        /** Create Homework */
        post: operations["create_homework_api_v1_homework_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/months": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Homework Months
         * @description Retention (Dec 12): browse a group's homework by month —
         *     every month with homework, newest first, open/closed/archived.
         */
        get: operations["list_homework_months_api_v1_homework_months_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/months/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Close Homework Month
         * @description Retention (Dec 12): manual close of one group+month
         *     (OWNER/ADMIN or the group's teacher).
         */
        post: operations["close_homework_month_api_v1_homework_months_close_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Homework */
        get: operations["get_homework_api_v1_homework__homework_id__get"];
        put?: never;
        post?: never;
        /** Delete Homework */
        delete: operations["delete_homework_api_v1_homework__homework_id__delete"];
        options?: never;
        head?: never;
        /** Update Homework */
        patch: operations["update_homework_api_v1_homework__homework_id__patch"];
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/roster": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Homework Roster
         * @description Teacher file-system view: whole group, student -> files,
         *     derived states + glance counts. Staff only.
         */
        get: operations["homework_roster_api_v1_homework__homework_id__roster_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Submissions */
        get: operations["list_submissions_api_v1_homework__homework_id__submissions_get"];
        put?: never;
        /** Submit Homework */
        post: operations["submit_homework_api_v1_homework__homework_id__submissions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Homework File
         * @description Phase 20C: submit a homework FILE (photo of handwritten
         *     homework or PDF). Same rules as the text submit — STUDENT only,
         *     graded submissions are final. The file ADDS to the submission;
         *     a text answer already submitted is kept.
         */
        post: operations["submit_homework_file_api_v1_homework__homework_id__submissions_file_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/files/{file_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Submission File
         * @description Student removes one of their own files before marking.
         */
        delete: operations["delete_submission_file_api_v1_homework__homework_id__submissions_files__file_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/{student_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Grade Submission */
        patch: operations["grade_submission_api_v1_homework__homework_id__submissions__student_id__patch"];
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/{student_id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download Submission File
         * @description Phase 20C: download one submission's uploaded file (inline,
         *     so the teacher opens the image/PDF in the browser and grades
         *     it). Auth-checked on every call; the file is never served from
         *     a public path. Bytes live in Postgres and survive redeploys.
         */
        get: operations["download_submission_file_api_v1_homework__homework_id__submissions__student_id__file_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/{student_id}/files/{file_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download Submission File By Id
         * @description One submitted photo/PDF: inline by default (teacher views it
         *     in the page), ?download=true saves it. Auth-checked per call.
         */
        get: operations["download_submission_file_by_id_api_v1_homework__homework_id__submissions__student_id__files__file_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/{student_id}/mark": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Mark Submission
         * @description Mark one student pass (ناجح ويعدي) or fail (فاشل) — the only
         *     two states. Works for a non-submitter too (fail = not solved).
         */
        patch: operations["mark_submission_api_v1_homework__homework_id__submissions__student_id__mark_patch"];
        trace?: never;
    };
    "/api/v1/homework/{homework_id}/submissions/{student_id}/notify-parent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Notify Parent
         * @description One-tap «بلّغ ولي الأمر» (fail/missing only): in-app parent
         *     notification + wa.me link with homework name and result.
         */
        post: operations["notify_parent_api_v1_homework__homework_id__submissions__student_id__notify_parent_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invites/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Public Invite
         * @description What the invite link shows before registration (no auth).
         */
        get: operations["public_invite_api_v1_invites__token__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invites/{token}/redeem": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Redeem Invite
         * @description The student registers their data and joins the group (no auth;
         *     one-shot — a replayed token is a 410).
         */
        post: operations["redeem_invite_api_v1_invites__token__redeem_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Jobs
         * @description List this org's jobs, newest first — ``?status=failed`` is
         *     the dead-letter list (Phase 17 Step 5).
         *
         *     Security gate (IDOR): a job's ``result`` can carry a full group
         *     report (roster + finance) or import outcome, so membership alone
         *     is not enough — OWNER/ADMIN see every job, anyone else only jobs
         *     they requested themselves.
         */
        get: operations["list_jobs_api_v1_jobs_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/reap": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reap Jobs
         * @description Manually recover this org's stuck jobs (OWNER/ADMIN only).
         *     Same recovery as the worker's 5-minute reaper cron, but runnable
         *     from the API — the path that works when the worker process
         *     itself is dead. Returns one entry per recovered job
         *     (``requeued`` / ``already_applied`` / ``dead_lettered`` /
         *     ``queue_unavailable``); an empty list means nothing was stuck.
         */
        post: operations["reap_jobs_api_v1_jobs_reap_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{job_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Job */
        get: operations["get_job_api_v1_jobs__job_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/leaderboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Leaderboard */
        get: operations["get_leaderboard_api_v1_leaderboard_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/leaderboard/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Settings */
        get: operations["get_settings_api_v1_leaderboard_settings_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Settings */
        patch: operations["update_settings_api_v1_leaderboard_settings_patch"];
        trace?: never;
    };
    "/api/v1/learning-materials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Materials */
        get: operations["list_materials_api_v1_learning_materials_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-materials/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Material Link
         * @description Phase 20C: add a lesson from a Google Drive or YouTube link
         *     (sources 2 and 3) — the active path while direct upload is
         *     flag-disabled. The external_url is strictly validated
         *     (app/video_links.py: https, exact youtube/drive host, real
         *     video/file id, source_type must match the provider) and the
         *     in-app embed URL is derived server-side. HONEST LIMIT: a
         *     YouTube/Drive embed cannot fully block click-through to the
         *     provider, and screenshots/screen recording cannot be fully
         *     blocked on the web; the Drive sharing setting is the teacher's
         *     responsibility.
         */
        post: operations["create_material_link_api_v1_learning_materials_link_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-materials/upload": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Material */
        post: operations["upload_material_api_v1_learning_materials_upload_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-materials/{material_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Material */
        get: operations["get_material_api_v1_learning_materials__material_id__get"];
        put?: never;
        post?: never;
        /** Delete Material */
        delete: operations["delete_material_api_v1_learning_materials__material_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Material
         * @description Phase 3.5 Batch C: edit a lesson (title/group/link).
         */
        patch: operations["update_material_api_v1_learning_materials__material_id__patch"];
        trace?: never;
    };
    "/api/v1/learning-materials/{material_id}/watch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Watch Material */
        get: operations["watch_material_api_v1_learning_materials__material_id__watch_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-materials/{material_id}/watch-progress": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Watch Progress
         * @description Phase 20C: one student's watch progress on one lesson.
         *     Students see only their own; parents only a linked child's;
         *     staff see any student (pass student_id).
         */
        get: operations["get_watch_progress_api_v1_learning_materials__material_id__watch_progress_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-materials/{material_id}/watch-segments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Report Watch Segments
         * @description Phase 20C: report actually-played intervals for the caller's
         *     own student record. STUDENT only. Watch % is computed
         *     server-side from the union of segments — skips never count,
         *     playback above 1.5x is flagged high speed. Works for uploaded
         *     and Drive/YouTube link lessons alike; for links the duration is
         *     unknown so watch_pct stays null and watched_seconds is the real
         *     number. HONEST LIMIT: segments are client-reported — the server
         *     validates ranges/rates and computes the union, but a modified
         *     client can fabricate segments.
         */
        post: operations["report_watch_segments_api_v1_learning_materials__material_id__watch_segments_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/children": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** My Children */
        get: operations["my_children_api_v1_me_children_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/consents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * My Consents
         * @description Consent status for each of the caller's linked children,
         *     plus the current consent text/version to agree to.
         */
        get: operations["my_consents_api_v1_me_consents_get"];
        put?: never;
        /** Grant My Consent */
        post: operations["grant_my_consent_api_v1_me_consents_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/consents/{consent_id}/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Withdraw My Consent */
        post: operations["withdraw_my_consent_api_v1_me_consents__consent_id__withdraw_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notification-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get My Notification Preference */
        get: operations["get_my_notification_preference_api_v1_me_notification_preferences_get"];
        /** Set My Notification Preference */
        put: operations["set_my_notification_preference_api_v1_me_notification_preferences_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/student": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** My Student */
        get: operations["my_student_api_v1_me_student_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Notifications */
        get: operations["list_notifications_api_v1_notifications_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/read-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mark All Read */
        post: operations["mark_all_read_api_v1_notifications_read_all_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/unread-count": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Unread Count */
        get: operations["unread_count_api_v1_notifications_unread_count_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/{notification_id}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Mark Read */
        patch: operations["mark_read_api_v1_notifications__notification_id__read_patch"];
        trace?: never;
    };
    "/api/v1/org-export.xlsx": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Org Export */
        get: operations["org_export_api_v1_org_export_xlsx_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create Organization */
        post: operations["create_organization_api_v1_organizations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Organization */
        get: operations["get_organization_api_v1_organizations__organization_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Organization */
        patch: operations["update_organization_api_v1_organizations__organization_id__patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/branches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Branches */
        get: operations["list_branches_api_v1_organizations__organization_id__branches_get"];
        put?: never;
        /** Create Branch */
        post: operations["create_branch_api_v1_organizations__organization_id__branches_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/branches/{branch_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Branch */
        get: operations["get_branch_api_v1_organizations__organization_id__branches__branch_id__get"];
        put?: never;
        post?: never;
        /** Deactivate Branch */
        delete: operations["deactivate_branch_api_v1_organizations__organization_id__branches__branch_id__delete"];
        options?: never;
        head?: never;
        /** Update Branch */
        patch: operations["update_branch_api_v1_organizations__organization_id__branches__branch_id__patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/identity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Identity */
        patch: operations["update_identity_api_v1_organizations__organization_id__identity_patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/logo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Logo */
        post: operations["upload_logo_api_v1_organizations__organization_id__logo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Members */
        get: operations["list_members_api_v1_organizations__organization_id__members_get"];
        put?: never;
        /** Add Member */
        post: operations["add_member_api_v1_organizations__organization_id__members_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/members/{user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove Member */
        delete: operations["remove_member_api_v1_organizations__organization_id__members__user_id__delete"];
        options?: never;
        head?: never;
        /** Change Member Role */
        patch: operations["change_member_role_api_v1_organizations__organization_id__members__user_id__patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/members/{user_id}/job": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change Member Job
         * @description Phase 18: change an assistant's ONE job (OWNER/ADMIN only).
         */
        patch: operations["change_member_job_api_v1_organizations__organization_id__members__user_id__job_patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/members/{user_id}/password-reset-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Issue Member Password Reset Link
         * @description Owner/admin/teacher issues a one-time reset link for a
         *     student/parent member (phone-first recovery fallback when the
         *     WhatsApp OTP cannot reach them). Staff never set or see the new
         *     password. See organizations.issue_member_password_reset for the
         *     privilege rules (no support-grant minting, no staff targets,
         *     no cross-org staff accounts).
         */
        post: operations["issue_member_password_reset_link_api_v1_organizations__organization_id__members__user_id__password_reset_link_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/payment-methods": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Payment Methods Settings
         * @description Both rails' settings. Owner sees destinations;
         *     supervision only configured flags + nulls.
         */
        get: operations["get_payment_methods_settings_api_v1_organizations__organization_id__payment_methods_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Set Payment Methods Settings
         * @description OWNER only: set/clear his Vodafone Cash number and/or
         *     InstaPay handle/link. Absent field = unchanged.
         */
        patch: operations["set_payment_methods_settings_api_v1_organizations__organization_id__payment_methods_patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/pricing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Org Pricing */
        get: operations["get_org_pricing_api_v1_organizations__organization_id__pricing_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Org Pricing */
        patch: operations["update_org_pricing_api_v1_organizations__organization_id__pricing_patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/signature": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Signature */
        post: operations["upload_signature_api_v1_organizations__organization_id__signature_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Org Subscription */
        get: operations["get_org_subscription_api_v1_organizations__organization_id__subscription_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Org Subscription */
        post: operations["cancel_org_subscription_api_v1_organizations__organization_id__subscription_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/invoices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Org Invoices */
        get: operations["list_org_invoices_api_v1_organizations__organization_id__subscription_invoices_get"];
        put?: never;
        /**
         * Create Org Invoice
         * @description Issue a renewal invoice at the configured plan price. A
         *     caller-chosen amount is rejected (422) — pricing is the
         *     platform's, and an unconfigured price is an honest 422 from the
         *     service, never a guessed charge.
         */
        post: operations["create_org_invoice_api_v1_organizations__organization_id__subscription_invoices_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/invoices/{invoice_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Org Invoice
         * @description One invoice; once paid this is the receipt (receipt_number,
         *     paid_at, provider, gateway transaction id).
         */
        get: operations["get_org_invoice_api_v1_organizations__organization_id__subscription_invoices__invoice_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/invoices/{invoice_id}/checkout-online": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Checkout Org Invoice
         * @description Paymob checkout for the invoice (503 until owner keys are
         *     set; replay returns the same payment URL). Owner decision
         *     Dec 13: card payments are disabled — 503 before any gateway
         *     call; pay by Vodafone Cash / InstaPay claim instead.
         */
        post: operations["checkout_org_invoice_api_v1_organizations__organization_id__subscription_invoices__invoice_id__checkout_online_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/invoices/{invoice_id}/payment-claim": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Invoice Payment Claim
         * @description Submit a Vodafone Cash / InstaPay transfer reference for
         *     this invoice. Pending confirmation — NOT paid until a
         *     platform admin confirms.
         */
        post: operations["submit_invoice_payment_claim_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/invoices/{invoice_id}/payment-methods": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Invoice Payment Methods
         * @description How to pay this invoice: the platform's Vodafone Cash /
         *     InstaPay destinations (env-configured), amount, steps, and
         *     the current claim state.
         */
        get: operations["invoice_payment_methods_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_methods_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/subscription/plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Org Plan Catalogue
         * @description Priced plans the org can buy (Silver/Gold/Platinum) with
         *     monthly/term/school-year prices. Read-only; buying = creating
         *     an invoice for a plan+cycle, paid by Vodafone Cash/InstaPay
         *     claim like every subscription invoice.
         */
        get: operations["list_org_plan_catalogue_api_v1_organizations__organization_id__subscription_plans_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/vodafone-cash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Vodafone Cash Settings */
        get: operations["get_vodafone_cash_settings_api_v1_organizations__organization_id__vodafone_cash_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Set Vodafone Cash Number
         * @description OWNER only: set/clear his Vodafone Cash number.
         */
        patch: operations["set_vodafone_cash_number_api_v1_organizations__organization_id__vodafone_cash_patch"];
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Whatsapp Config
         * @description This org's WhatsApp state: status, display number, per-WABA
         *     template status, Embedded Signup availability. No token.
         */
        get: operations["get_whatsapp_config_api_v1_organizations__organization_id__whatsapp_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/addon": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Whatsapp Addon
         * @description Manual wa.me is included free; this is the OPTIONAL paid
         *     automation add-on state for this org (active / pending
         *     confirmation / expired / inactive + configured price).
         */
        get: operations["get_whatsapp_addon_api_v1_organizations__organization_id__whatsapp_addon_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/addon/purchase": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Purchase Whatsapp Addon
         * @description Buy/renew automation: creates (or reuses) the open add-on
         *     invoice at the platform-configured price. Pay it by Vodafone
         *     Cash / InstaPay claim on the subscription-invoices endpoints;
         *     automation activates ONLY after a platform admin confirms.
         */
        post: operations["purchase_whatsapp_addon_api_v1_organizations__organization_id__whatsapp_addon_purchase_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/connect/embedded-signup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Connect Whatsapp Embedded Signup
         * @description Embedded Signup ready endpoint: exchange the teacher's Meta
         *     signup code for a token to their own WABA. Honest 501 when the
         *     platform Meta app credentials are not configured yet.
         */
        post: operations["connect_whatsapp_embedded_signup_api_v1_organizations__organization_id__whatsapp_connect_embedded_signup_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/connect/manual": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Connect Whatsapp Manual
         * @description Connect the org's own number by pasting Meta ids + token.
         *     Lands as ``pending`` until test-status verifies with Meta.
         */
        post: operations["connect_whatsapp_manual_api_v1_organizations__organization_id__whatsapp_connect_manual_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/disconnect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Disconnect Whatsapp
         * @description Wipe the org's WhatsApp credentials. Sending stops until
         *     the org reconnects; the manual wa.me fallback remains.
         */
        post: operations["disconnect_whatsapp_api_v1_organizations__organization_id__whatsapp_disconnect_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Whatsapp Templates
         * @description Catalog templates with THIS org's WABA approval status
         *     (unknown until test-status reads it from Meta).
         */
        get: operations["get_whatsapp_templates_api_v1_organizations__organization_id__whatsapp_templates_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations/{organization_id}/whatsapp/test-status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Test Whatsapp Status
         * @description Verify the stored connection with Meta (read-only) and
         *     refresh per-WABA template status. Disconnected stays
         *     disconnected; a Meta refusal lands as ``error`` with the
         *     reason — never fake-connected.
         */
        post: operations["test_whatsapp_status_api_v1_organizations__organization_id__whatsapp_test_status_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payments/webhooks/paymob": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Paymob Webhook */
        post: operations["paymob_webhook_api_v1_payments_webhooks_paymob_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/abuse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Abuse Flags */
        get: operations["abuse_flags_api_v1_platform_abuse_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/announcements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Announcements */
        get: operations["list_announcements_api_v1_platform_announcements_get"];
        put?: never;
        /** Create Announcement */
        post: operations["create_announcement_api_v1_platform_announcements_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/announcements/{announcement_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Announcement */
        patch: operations["update_announcement_api_v1_platform_announcements__announcement_id__patch"];
        trace?: never;
    };
    "/api/v1/platform/audit-logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Platform Audit Logs */
        get: operations["platform_audit_logs_api_v1_platform_audit_logs_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/billing/sweep": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Billing Sweep
         * @description Sync stored subscription statuses with live effective status
         *     (grace expiry -> suspended, cancel-at-period-end -> cancelled).
         *     Idempotent; enforcement never waits for it.
         */
        post: operations["billing_sweep_api_v1_platform_billing_sweep_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/churn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Churn Prediction */
        get: operations["churn_prediction_api_v1_platform_churn_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/money": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Money Overview */
        get: operations["money_overview_api_v1_platform_money_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/onboarding": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Onboarding Funnel */
        get: operations["onboarding_funnel_api_v1_platform_onboarding_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/org-health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Org Health */
        get: operations["org_health_api_v1_platform_org_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Platform Organizations */
        get: operations["list_platform_organizations_api_v1_platform_organizations_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/pricing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Org Pricing
         * @description SUPER_ADMIN reads an org's per-grade price overrides (prefills
         *     the command-center pricing form).
         */
        get: operations["get_org_pricing_api_v1_platform_organizations__organization_id__pricing_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Set Org Pricing */
        patch: operations["set_org_pricing_api_v1_platform_organizations__organization_id__pricing_patch"];
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Platform Subscription */
        get: operations["get_platform_subscription_api_v1_platform_organizations__organization_id__subscription_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change Platform Subscription */
        patch: operations["change_platform_subscription_api_v1_platform_organizations__organization_id__subscription_patch"];
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription/invoices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Platform Invoices */
        get: operations["list_platform_invoices_api_v1_platform_organizations__organization_id__subscription_invoices_get"];
        put?: never;
        /** Create Platform Invoice */
        post: operations["create_platform_invoice_api_v1_platform_organizations__organization_id__subscription_invoices_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription/invoices/{invoice_id}/pay-manual": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Pay Invoice Manual */
        post: operations["pay_invoice_manual_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__pay_manual_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription/invoices/{invoice_id}/payment-claim/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm Invoice Payment Claim
         * @description SUPER_ADMIN: platform received the money — settle +
         *     renew (provider = the claim's rail).
         */
        post: operations["confirm_invoice_payment_claim_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_confirm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription/invoices/{invoice_id}/payment-claim/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reject Invoice Payment Claim
         * @description SUPER_ADMIN: reject with a reason; invoice stays open,
         *     reference freed.
         */
        post: operations["reject_invoice_payment_claim_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_reject_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription/invoices/{invoice_id}/payment-claim/screenshot": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Invoice Payment Claim Screenshot */
        get: operations["invoice_payment_claim_screenshot_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_screenshot_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/subscription/invoices/{invoice_id}/void": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Void Platform Invoice */
        post: operations["void_platform_invoice_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__void_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Suspend Organization */
        post: operations["suspend_organization_api_v1_platform_organizations__organization_id__suspend_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/organizations/{organization_id}/warn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Warn Organization */
        post: operations["warn_organization_api_v1_platform_organizations__organization_id__warn_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/payment-config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Platform Payment Config
         * @description Money-config readiness (masked destinations only): lets the
         *     owner verify the Railway env values + plan price in minutes
         *     instead of discovering a typo from a teacher.
         */
        get: operations["platform_payment_config_api_v1_platform_payment_config_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Plans */
        get: operations["list_plans_api_v1_platform_plans_get"];
        put?: never;
        /** Create Plan */
        post: operations["create_plan_api_v1_platform_plans_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/plans/{plan_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Plan */
        patch: operations["update_plan_api_v1_platform_plans__plan_id__patch"];
        trace?: never;
    };
    "/api/v1/platform/star-teachers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Star Teachers */
        get: operations["star_teachers_api_v1_platform_star_teachers_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Platform Stats */
        get: operations["platform_stats_api_v1_platform_stats_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/subscription-invoice-claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Pending Subscription Invoice Claims
         * @description Review queue for manual-rail subscription claims.
         */
        get: operations["pending_subscription_invoice_claims_api_v1_platform_subscription_invoice_claims_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/support/grants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Support Grants */
        get: operations["list_support_grants_api_v1_platform_support_grants_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/support/tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Support Tickets */
        get: operations["list_support_tickets_api_v1_platform_support_tickets_get"];
        put?: never;
        /** Create Support Ticket */
        post: operations["create_support_ticket_api_v1_platform_support_tickets_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/support/tickets/{ticket_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update Support Ticket */
        patch: operations["update_support_ticket_api_v1_platform_support_tickets__ticket_id__patch"];
        trace?: never;
    };
    "/api/v1/platform/system-health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** System Health */
        get: operations["system_health_api_v1_platform_system_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/trial-applications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Applications */
        get: operations["list_applications_api_v1_platform_trial_applications_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/trial-applications/{application_id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Approve Application */
        post: operations["approve_application_api_v1_platform_trial_applications__application_id__approve_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/trial-applications/{application_id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reject Application */
        post: operations["reject_application_api_v1_platform_trial_applications__application_id__reject_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/orgs/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public Org */
        get: operations["public_org_api_v1_public_orgs__slug__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/orgs/{slug}/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Login Identity */
        get: operations["login_identity_api_v1_public_orgs__slug__login_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/orgs/{slug}/logo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Org Logo */
        get: operations["org_logo_api_v1_public_orgs__slug__logo_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/orgs/{slug}/signature": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Org Signature */
        get: operations["org_signature_api_v1_public_orgs__slug__signature_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/at-risk": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * At Risk
         * @description Phase 21B: students flagged by the at-risk thresholds
         *     (attendance < 75% and/or average < 50%). Advanced report:
         *     Gold+ entitlement (Dec 14 pricing); Silver keeps the basic
         *     student/group reports + export.
         */
        get: operations["at_risk_api_v1_reports_at_risk_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/attention": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Attention
         * @description Phase 21B: groups with no video, students with no fee
         *     recorded, exams with ungraded students. Advanced report
         *     (Gold+).
         */
        get: operations["attention_api_v1_reports_attention_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/groups/compare": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Compare Groups
         * @description Phase 21B: attendance / grades / money side by side for the
         *     org's groups. Advanced report (Gold+).
         */
        get: operations["compare_groups_api_v1_reports_groups_compare_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/groups/{group_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Group Report */
        get: operations["group_report_api_v1_reports_groups__group_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/groups/{group_id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export Group Report
         * @description Phase D: generate a group report in the background instead of
         *     building it in the request. Creates a ``background_jobs`` row and
         *     enqueues it; poll ``GET /api/v1/jobs/{job_id}`` — the finished
         *     report (JSON) is in the job's ``result``. If the queue (Redis) is
         *     unreachable the request fails with 503. The synchronous
         *     GET /reports/groups/{id} endpoint is unchanged.
         */
        post: operations["export_group_report_api_v1_reports_groups__group_id__export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/students/{student_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Student Report */
        get: operations["student_report_api_v1_reports_students__student_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/weekly-trend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Weekly Trend
         * @description Phase 21B: attendance rate + income over the last 4 Egyptian
         *     weeks, plus the top 3 students of the current week. Advanced
         *     report (Gold+).
         */
        get: operations["weekly_trend_api_v1_reports_weekly_trend_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/revision-quizzes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Drafts */
        get: operations["list_drafts_api_v1_revision_quizzes_get"];
        put?: never;
        /** Create Draft */
        post: operations["create_draft_api_v1_revision_quizzes_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/revision-quizzes/{draft_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Draft */
        get: operations["get_draft_api_v1_revision_quizzes__draft_id__get"];
        put?: never;
        post?: never;
        /** Delete Draft */
        delete: operations["delete_draft_api_v1_revision_quizzes__draft_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Draft
         * @description Phase 3.5 Batch C: edit a revision draft before publishing.
         */
        patch: operations["update_draft_api_v1_revision_quizzes__draft_id__patch"];
        trace?: never;
    };
    "/api/v1/revision-quizzes/{draft_id}/generate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Generate Draft
         * @description Ask the AI to generate questions from the draft's lesson
         *     text. Without an LLM provider key this returns 501
         *     (ai_generation_unavailable) — an honest unavailable state, not
         *     faked questions. The draft is left in 'awaiting_generation' so
         *     the teacher can write the questions by hand and publish.
         */
        post: operations["generate_draft_api_v1_revision_quizzes__draft_id__generate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/revision-quizzes/{draft_id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Publish Draft
         * @description Publish the draft as a real revision quiz (a 'revision'/'mcq'
         *     exam). Explicit teacher action only — nothing auto-publishes.
         */
        post: operations["publish_draft_api_v1_revision_quizzes__draft_id__publish_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/revision-quizzes/{draft_id}/questions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Replace Draft Questions */
        put: operations["replace_draft_questions_api_v1_revision_quizzes__draft_id__questions_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduled-messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Scheduled Messages */
        get: operations["list_scheduled_messages_api_v1_scheduled_messages_get"];
        put?: never;
        /** Create Scheduled Message */
        post: operations["create_scheduled_message_api_v1_scheduled_messages_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduled-messages/{message_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Scheduled Message
         * @description Phase 3.5 Batch C: edit a scheduled message before due.
         */
        patch: operations["update_scheduled_message_api_v1_scheduled_messages__message_id__patch"];
        trace?: never;
    };
    "/api/v1/scheduled-messages/{message_id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Scheduled Message */
        post: operations["cancel_scheduled_message_api_v1_scheduled_messages__message_id__cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduled-messages/{message_id}/mark-sent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mark Scheduled Message Sent */
        post: operations["mark_scheduled_message_sent_api_v1_scheduled_messages__message_id__mark_sent_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Global Search
         * @description Search students (name or code, Arabic-variant-insensitive)
         *     and groups (name) together. ``limit`` caps each list. An empty
         *     ``q`` returns empty lists.
         */
        get: operations["global_search_api_v1_search_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Activity
         * @description Mono identity: readable recent activity (payments, attendance
         *     sessions, exam/homework grading) for the home timeline. Staff
         *     only; payment amounts are owner-only (None for supervision);
         *     a teacher sees only their own groups/students.
         */
        get: operations["activity_api_v1_smart_activity_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/calendar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Calendar */
        get: operations["calendar_api_v1_smart_calendar_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/delegations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Delegations */
        get: operations["list_delegations_api_v1_smart_delegations_get"];
        put?: never;
        /** Create Delegation */
        post: operations["create_delegation_api_v1_smart_delegations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/delegations/{delegation_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke Delegation */
        delete: operations["revoke_delegation_api_v1_smart_delegations__delegation_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/push/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Push Status */
        get: operations["push_status_api_v1_smart_push_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/push/subscribe": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Push Subscribe */
        post: operations["push_subscribe_api_v1_smart_push_subscribe_post"];
        /** Push Unsubscribe */
        delete: operations["push_unsubscribe_api_v1_smart_push_subscribe_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/support": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** My Support */
        get: operations["my_support_api_v1_smart_support_get"];
        put?: never;
        /** Create Support */
        post: operations["create_support_api_v1_smart_support_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/today": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Today */
        get: operations["today_api_v1_smart_today_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/voice-feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Voice */
        get: operations["list_voice_api_v1_smart_voice_feedback_get"];
        put?: never;
        /** Create Voice */
        post: operations["create_voice_api_v1_smart_voice_feedback_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/smart/voice-feedback/{voice_id}/audio": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Voice Audio */
        get: operations["voice_audio_api_v1_smart_voice_feedback__voice_id__audio_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/speaking-tasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Tasks */
        get: operations["list_tasks_api_v1_speaking_tasks_get"];
        put?: never;
        /** Create Task */
        post: operations["create_task_api_v1_speaking_tasks_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/speaking-tasks/{task_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Task */
        get: operations["get_task_api_v1_speaking_tasks__task_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/speaking-tasks/{task_id}/submissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Submissions */
        get: operations["list_submissions_api_v1_speaking_tasks__task_id__submissions_get"];
        put?: never;
        /** Submit Task */
        post: operations["submit_task_api_v1_speaking_tasks__task_id__submissions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/speaking-tasks/{task_id}/submissions/{student_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Review Submission */
        patch: operations["review_submission_api_v1_speaking_tasks__task_id__submissions__student_id__patch"];
        trace?: never;
    };
    "/api/v1/stream/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Stream Video */
        get: operations["stream_video_api_v1_stream__token__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Students */
        get: operations["list_students_api_v1_students_get"];
        put?: never;
        /** Create Student */
        post: operations["create_student_api_v1_students_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/bulk": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Bulk Students
         * @description One action over many students: move_group (needs group_id)
         *     or archive. Partial success is normal — see the skipped list.
         */
        post: operations["bulk_students_api_v1_students_bulk_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/contacts/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Import Contacts */
        post: operations["import_contacts_api_v1_students_contacts_import_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/contacts/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Preview Contacts */
        post: operations["preview_contacts_api_v1_students_contacts_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Export Students */
        get: operations["export_students_api_v1_students_export_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Import Students */
        post: operations["import_students_api_v1_students_import_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/import-async": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import Students Async
         * @description Phase D: enqueue a student import instead of running it in the
         *     request. The file is staged under storage/jobs/<job_id>/, a
         *     ``background_jobs`` row is created (status ``queued``), and the
         *     worker runs the same import logic. Returns 202 + the job id —
         *     poll ``GET /api/v1/jobs/{job_id}`` for the outcome. If the queue
         *     (Redis) is unreachable the request fails with 503 and nothing is
         *     staged. The synchronous POST /import endpoint is unchanged.
         */
        post: operations["import_students_async_api_v1_students_import_async_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Student */
        get: operations["get_student_api_v1_students__student_id__get"];
        put?: never;
        post?: never;
        /** Delete Student */
        delete: operations["delete_student_api_v1_students__student_id__delete"];
        options?: never;
        head?: never;
        /** Update Student */
        patch: operations["update_student_api_v1_students__student_id__patch"];
        trace?: never;
    };
    "/api/v1/students/{student_id}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Archive Student
         * @description Archive instead of delete: hidden from the active list, all
         *     data kept, unarchive restores. OWNER/ADMIN only.
         */
        post: operations["archive_student_api_v1_students__student_id__archive_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/consents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Student Consents
         * @description Staff view: status + full grant/withdrawal history.
         */
        get: operations["student_consents_api_v1_students__student_id__consents_get"];
        put?: never;
        /** Record Student Consent */
        post: operations["record_student_consent_api_v1_students__student_id__consents_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/consents/{consent_id}/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Withdraw Student Consent */
        post: operations["withdraw_student_consent_api_v1_students__student_id__consents__consent_id__withdraw_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/guardians": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Guardians */
        get: operations["list_guardians_api_v1_students__student_id__guardians_get"];
        put?: never;
        /** Link Guardian */
        post: operations["link_guardian_api_v1_students__student_id__guardians_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/guardians/{parent_user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Unlink Guardian */
        delete: operations["unlink_guardian_api_v1_students__student_id__guardians__parent_user_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/photo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Student Photo
         * @description Serve a student's photo (authenticated; same read scope as
         *     the student record). A missing file is a 404.
         */
        get: operations["get_student_photo_api_v1_students__student_id__photo_get"];
        put?: never;
        /**
         * Upload Student Photo
         * @description Upload a student's photo from the phone gallery or camera
         *     (JPEG/PNG/WebP, max 2 MB). OWNER/ADMIN, the student's own
         *     teacher, or the linked student themself. Bytes live in
         *     Postgres and survive redeploys.
         */
        post: operations["upload_student_photo_api_v1_students__student_id__photo_post"];
        /**
         * Delete Student Photo
         * @description Remove a student's photo. Same writers as the upload.
         */
        delete: operations["delete_student_photo_api_v1_students__student_id__photo_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/qr": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Student Qr
         * @description The student's QR attendance card: payload + printable SVG.
         *     Step 5: a legacy codeless student is backfilled an auto code
         *     on this request instead of a dead-end 422.
         */
        get: operations["get_student_qr_api_v1_students__student_id__qr_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/results": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Student Results */
        get: operations["list_student_results_api_v1_students__student_id__results_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/student-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Student Link */
        get: operations["get_student_link_api_v1_students__student_id__student_link_get"];
        put?: never;
        /** Link Student User */
        post: operations["link_student_user_api_v1_students__student_id__student_link_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/student-link/{linked_user_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Unlink Student User */
        delete: operations["unlink_student_user_api_v1_students__student_id__student_link__linked_user_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/transfer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Transfer Student
         * @description Move a student to another group in one action. The code, QR
         *     card and file stay the same; old attendance stays under the old
         *     group. ``from_group_id`` may be omitted when the student has
         *     exactly one active enrollment.
         */
        post: operations["transfer_student_api_v1_students__student_id__transfer_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/students/{student_id}/unarchive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Unarchive Student
         * @description Restore an archived student to the active list. OWNER/ADMIN only.
         */
        post: operations["unarchive_student_api_v1_students__student_id__unarchive_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/exams/{exam_id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Duplicate Exam */
        post: operations["duplicate_exam_api_v1_teacher_exams__exam_id__duplicate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/groups/{group_id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Duplicate Group */
        post: operations["duplicate_group_api_v1_teacher_groups__group_id__duplicate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/groups/{group_id}/print-sheet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Print Sheet */
        get: operations["print_sheet_api_v1_teacher_groups__group_id__print_sheet_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/hub": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Teacher Hub
         * @description The whole TeacherHome payload in one call (Phase 18).
         */
        get: operations["teacher_hub_api_v1_teacher_hub_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/invites": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Invites */
        get: operations["list_invites_api_v1_teacher_invites_get"];
        put?: never;
        /** Create Invite */
        post: operations["create_invite_api_v1_teacher_invites_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/invites/{invite_id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke Invite */
        post: operations["revoke_invite_api_v1_teacher_invites__invite_id__revoke_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/notes/{note_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete Note */
        delete: operations["delete_note_api_v1_teacher_notes__note_id__delete"];
        options?: never;
        head?: never;
        /** Update Note */
        patch: operations["update_note_api_v1_teacher_notes__note_id__patch"];
        trace?: never;
    };
    "/api/v1/teacher/students/{student_id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Student File
         * @description The full student file in one click (Phase 18, plan §5).
         *     Phase 21B: `attendance_limit` raises the cap on the recent
         *     attendance list (default 30) — the parent home asks for 200 so
         *     it shows the full history from day one.
         */
        get: operations["student_file_api_v1_teacher_students__student_id__file_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/students/{student_id}/notes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Notes */
        get: operations["list_notes_api_v1_teacher_students__student_id__notes_get"];
        put?: never;
        /** Create Note */
        post: operations["create_note_api_v1_teacher_students__student_id__notes_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trial-applications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Submit Application */
        post: operations["submit_application_api_v1_trial_applications_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trial-applications/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Check Status */
        post: operations["check_status_api_v1_trial_applications_status_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/whatsapp/webhook": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Whatsapp Webhook Verify
         * @description Meta's one-time webhook verification handshake. Echoes the
         *     challenge only when the verify token matches
         *     META_WEBHOOK_VERIFY_TOKEN; otherwise 403 and nothing is set up.
         */
        get: operations["whatsapp_webhook_verify_api_v1_whatsapp_webhook_get"];
        put?: never;
        /**
         * Whatsapp Webhook Callback
         * @description Meta delivery/template status callbacks. Unsigned or
         *     wrongly-signed callbacks are a 401 and change nothing; a valid
         *     callback is applied idempotently (app/whatsapp_webhook.py) and
         *     acknowledged fast so Meta does not retry.
         */
        post: operations["whatsapp_webhook_callback_api_v1_whatsapp_webhook_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Health */
        get: operations["health_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/db": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Health Db */
        get: operations["health_db_health_db_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** AbuseOut */
        AbuseOut: {
            /** Flagged Organizations */
            flagged_organizations: {
                [key: string]: unknown;
            }[];
            /** Login Lockouts 24H */
            login_lockouts_24h: number;
        };
        /** AddMemberRequest */
        AddMemberRequest: {
            /** Assistant Job */
            assistant_job?: string | null;
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name?: string | null;
            /** Password */
            password?: string | null;
            /** Phone */
            phone?: string | null;
            /** Role */
            role: string;
        };
        /** AnnouncementCreateRequest */
        AnnouncementCreateRequest: {
            /** Body */
            body: string;
            /** Title */
            title: string;
        };
        /** AnnouncementOut */
        AnnouncementOut: {
            /** Audience */
            audience: string;
            /** Body */
            body: string;
            /** Created At */
            created_at: unknown;
            /** Created By */
            created_by: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Active */
            is_active: boolean;
            /** Title */
            title: string;
            /** Updated At */
            updated_at: unknown;
        };
        /** AnnouncementUpdateRequest */
        AnnouncementUpdateRequest: {
            /** Body */
            body?: string | null;
            /** Is Active */
            is_active?: boolean | null;
            /** Title */
            title?: string | null;
        };
        /** AnswerSubmitRequest */
        AnswerSubmitRequest: {
            /**
             * Question Id
             * Format: uuid
             */
            question_id: string;
            /** Selected Option */
            selected_option: number;
        };
        /**
         * ApplicationOut
         * @description Queue row for the owner. Never carries password_hash or the
         *     status-token hash.
         */
        ApplicationOut: {
            /** Area */
            area: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name: string;
            /** Grades */
            grades: unknown[];
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Identity Note */
            identity_note: string;
            /** Org Name */
            org_name: string | null;
            /** Organization Id */
            organization_id: string | null;
            /** Phone */
            phone: string;
            /** Rejection Reason */
            rejection_reason: string | null;
            /** Reviewed At */
            reviewed_at: string | null;
            /** Status */
            status: string;
            /** Student Count */
            student_count: number;
            /** Subject */
            subject: string;
        };
        /** ApplicationsPage */
        ApplicationsPage: {
            /** Items */
            items: components["schemas"]["ApplicationOut"][];
            /** Page */
            page: number;
            /** Pending Count */
            pending_count: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** ApproveRequest */
        ApproveRequest: {
            /** Org Name */
            org_name?: string | null;
            /** Slug */
            slug?: string | null;
        };
        /** ArrearsOut */
        ArrearsOut: {
            /** Items */
            items: components["schemas"]["ArrearsRow"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
            /** Total Outstanding */
            total_outstanding: number | null;
        };
        /** ArrearsRow */
        ArrearsRow: {
            /** Amount */
            amount: number | null;
            /** Balance */
            balance: number | null;
            /** Days Overdue */
            days_overdue: number | null;
            /** Due Date */
            due_date: string | null;
            /**
             * Fee Id
             * Format: uuid
             */
            fee_id: string;
            /** Paid */
            paid: number | null;
            /** Parent Phone */
            parent_phone?: string | null;
            /**
             * Parent Whatsapp Opted In
             * @default false
             */
            parent_whatsapp_opted_in: boolean;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /**
             * Waived
             * @default 0
             */
            waived: number | null;
        };
        /** AtRiskStudentOut */
        AtRiskStudentOut: {
            /** Absent */
            absent: number;
            /** Attendance Rate */
            attendance_rate: number | null;
            /** Attendance Total */
            attendance_total: number;
            /** Average Percentage */
            average_percentage: number | null;
            /** Exams Taken */
            exams_taken: number;
            /** Full Name */
            full_name: string | null;
            /** Grade Level */
            grade_level: string;
            /** Present */
            present: number;
            /** Reasons */
            reasons: string[];
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** AttendanceItemRequest */
        AttendanceItemRequest: {
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** AttendanceOut */
        AttendanceOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Recorded By
             * Format: uuid
             */
            recorded_by: string;
            /**
             * Session Date
             * Format: date
             */
            session_date: string;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** AttendancePage */
        AttendancePage: {
            /** Items */
            items: components["schemas"]["AttendanceOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** AttendanceRecordRequest */
        AttendanceRecordRequest: {
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Records */
            records: components["schemas"]["AttendanceItemRequest"][];
            /**
             * Session Date
             * Format: date
             */
            session_date: string;
        };
        /** AttendanceRosterOut */
        AttendanceRosterOut: {
            counts: components["schemas"]["app__routers__attendance__RosterCountsOut"];
            /** End Time */
            end_time: string | null;
            /** Grade Level */
            grade_level: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string;
            /** Schedules */
            schedules: components["schemas"]["RosterScheduleOut"][];
            /**
             * Session Date
             * Format: date
             */
            session_date: string;
            /** Start Time */
            start_time: string | null;
            /** Students */
            students: components["schemas"]["app__routers__attendance__RosterStudentOut"][];
            /** Weekday */
            weekday: number;
        };
        /** AttendanceScanOut */
        AttendanceScanOut: {
            /** Already Recorded */
            already_recorded: boolean;
            /** Code */
            code: string | null;
            /** Full Name */
            full_name: string;
            record: components["schemas"]["AttendanceOut"];
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /**
         * AttendanceScanRequest
         * @description Phase 19: one QR scan — the teacher/assistant points the phone
         *     camera at a student's card. ``qr_payload`` is the full
         *     ``BE-BRAND:ATTEND:<org>:<code>`` payload or a bare code.
         */
        AttendanceScanRequest: {
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Qr Payload */
            qr_payload: string;
            /** Session Date */
            session_date?: string | null;
        };
        /** AttendanceSummaryPage */
        AttendanceSummaryPage: {
            /** Items */
            items: components["schemas"]["AttendanceSummaryRow"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** AttendanceSummaryRow */
        AttendanceSummaryRow: {
            /** Absent */
            absent: number;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /** Late */
            late: number;
            /** Present */
            present: number;
            /** Rate */
            rate: number | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Total */
            total: number;
        };
        /** AttendanceUpdateRequest */
        AttendanceUpdateRequest: {
            /** Status */
            status: string;
        };
        /** AttentionExamOut */
        AttentionExamOut: {
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string | null;
            /** Missing Count */
            missing_count: number;
            /** Title */
            title: string;
        };
        /** AttentionGroupOut */
        AttentionGroupOut: {
            /** Grade Level */
            grade_level: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string;
        };
        /** AttentionOut */
        AttentionOut: {
            /** Groups Without Video */
            groups_without_video: components["schemas"]["AttentionGroupOut"][];
            /** Students Without Fees */
            students_without_fees: components["schemas"]["AttentionStudentOut"][];
            /** Ungraded Exams */
            ungraded_exams: components["schemas"]["AttentionExamOut"][];
        };
        /** AttentionStudentOut */
        AttentionStudentOut: {
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** AuditLogOut */
        AuditLogOut: {
            /** Action */
            action: string;
            /** Actor Name */
            actor_name?: string | null;
            /** Actor User Id */
            actor_user_id: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Details */
            details: {
                [key: string]: unknown;
            };
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Organization Id */
            organization_id: string | null;
            /** Target Id */
            target_id: string | null;
            /** Target Type */
            target_type: string | null;
        };
        /** AuditLogRow */
        AuditLogRow: {
            /** Action */
            action: string;
            /** Actor Email */
            actor_email: string | null;
            /** Actor Name */
            actor_name: string | null;
            /** Actor User Id */
            actor_user_id: string | null;
            /** Created At */
            created_at: unknown;
            /** Details */
            details: {
                [key: string]: unknown;
            };
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Organization Id */
            organization_id: string | null;
            /** Organization Name */
            organization_name: string;
            /** Target Id */
            target_id: string | null;
            /** Target Type */
            target_type: string | null;
        };
        /** Body_create_voice_api_v1_smart_voice_feedback_post */
        Body_create_voice_api_v1_smart_voice_feedback_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_import_students_api_v1_students_import_post */
        Body_import_students_api_v1_students_import_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_import_students_async_api_v1_students_import_async_post */
        Body_import_students_async_api_v1_students_import_async_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_submit_homework_file_api_v1_homework__homework_id__submissions_file_post */
        Body_submit_homework_file_api_v1_homework__homework_id__submissions_file_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_submit_invoice_payment_claim_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_post */
        Body_submit_invoice_payment_claim_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_post: {
            /** Method */
            method: string;
            /** Screenshot */
            screenshot?: string | null;
            /** Transaction Reference */
            transaction_reference: string;
        };
        /** Body_submit_payment_claim_api_v1_fees__fee_id__payment_claims_post */
        Body_submit_payment_claim_api_v1_fees__fee_id__payment_claims_post: {
            /** Amount Piasters */
            amount_piasters?: number | null;
            /**
             * Method
             * @default vodafone_cash
             */
            method: string;
            /** Screenshot */
            screenshot?: string | null;
            /** Transaction Reference */
            transaction_reference: string;
        };
        /** Body_submit_vodafone_cash_claim_api_v1_fees__fee_id__vodafone_cash_claims_post */
        Body_submit_vodafone_cash_claim_api_v1_fees__fee_id__vodafone_cash_claims_post: {
            /** Amount Piasters */
            amount_piasters?: number | null;
            /** Screenshot */
            screenshot?: string | null;
            /** Transaction Reference */
            transaction_reference: string;
        };
        /** Body_upload_logo_api_v1_organizations__organization_id__logo_post */
        Body_upload_logo_api_v1_organizations__organization_id__logo_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_upload_material_api_v1_learning_materials_upload_post */
        Body_upload_material_api_v1_learning_materials_upload_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
            /** Group Id */
            group_id?: string | null;
            /** Title */
            title: string;
        };
        /** Body_upload_my_avatar_api_v1_auth_me_avatar_post */
        Body_upload_my_avatar_api_v1_auth_me_avatar_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_upload_signature_api_v1_organizations__organization_id__signature_post */
        Body_upload_signature_api_v1_organizations__organization_id__signature_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_upload_student_photo_api_v1_students__student_id__photo_post */
        Body_upload_student_photo_api_v1_students__student_id__photo_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** BranchCreateRequest */
        BranchCreateRequest: {
            /** Address */
            address?: string | null;
            /** Name */
            name: string;
            /** Phone */
            phone?: string | null;
        };
        /** BranchOut */
        BranchOut: {
            /** Address */
            address: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Active */
            is_active: boolean;
            /** Is Default */
            is_default: boolean;
            /** Name */
            name: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Phone */
            phone: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** BranchUpdateRequest */
        BranchUpdateRequest: {
            /** Address */
            address?: string | null;
            /** Is Active */
            is_active?: boolean | null;
            /** Is Default */
            is_default?: boolean | null;
            /** Name */
            name?: string | null;
            /** Phone */
            phone?: string | null;
        };
        /** BranchesPage */
        BranchesPage: {
            /** Items */
            items: components["schemas"]["BranchOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** BulkEnrollSkipped */
        BulkEnrollSkipped: {
            /** Reason */
            reason: string;
            /** Student Id */
            student_id: string;
        };
        /** BulkEnrollmentsOut */
        BulkEnrollmentsOut: {
            /**
             * Added
             * @default []
             */
            added: string[];
            /**
             * Skipped
             * @default []
             */
            skipped: components["schemas"]["BulkEnrollSkipped"][];
        };
        /** BulkEnrollmentsRequest */
        BulkEnrollmentsRequest: {
            /** Student Ids */
            student_ids: string[];
        };
        /** BulkFeeRequest */
        BulkFeeRequest: {
            /** Description */
            description: string;
            /** Due Date */
            due_date?: string | null;
            /** Group Id */
            group_id?: string | null;
        };
        /** BulkResultsRequest */
        BulkResultsRequest: {
            /** Results */
            results: components["schemas"]["GradeItemRequest"][];
        };
        /** BulkSkipped */
        BulkSkipped: {
            /** Reason */
            reason: string;
            /** Student Id */
            student_id: string;
        };
        /** BulkStudentsOut */
        BulkStudentsOut: {
            /** Action */
            action: string;
            /** Archived */
            archived?: string[] | null;
            /** Moved */
            moved?: string[] | null;
            /**
             * Skipped
             * @default []
             */
            skipped: components["schemas"]["BulkSkipped"][];
        };
        /** BulkStudentsRequest */
        BulkStudentsRequest: {
            /** Action */
            action: string;
            /** Group Id */
            group_id?: string | null;
            /** Student Ids */
            student_ids: string[];
        };
        /** CancelSubscriptionRequest */
        CancelSubscriptionRequest: {
            /**
             * At Period End
             * @default true
             */
            at_period_end: boolean;
        };
        /** CataloguePlanOut */
        CataloguePlanOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Currency */
            currency: string;
            /**
             * Custom Domain Enabled
             * @default false
             */
            custom_domain_enabled: boolean;
            /** Cycles */
            cycles: {
                [key: string]: components["schemas"]["CyclePriceOut"];
            };
            /** Description */
            description: string | null;
            /** Extra Student Price Piasters */
            extra_student_price_piasters?: number | null;
            /** Grade Level */
            grade_level: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Identity Level
             * @default full
             */
            identity_level: string;
            /** Included Whatsapp Messages */
            included_whatsapp_messages?: number | null;
            /** Is Active */
            is_active: boolean;
            /** Is Default */
            is_default: boolean;
            /** Max Assistants */
            max_assistants?: number | null;
            /** Max Groups */
            max_groups: number | null;
            /** Max Storage Mb */
            max_storage_mb?: number | null;
            /** Max Students */
            max_students: number | null;
            /** Max Teachers */
            max_teachers: number | null;
            /** Max Video Lessons */
            max_video_lessons: number | null;
            /** Name */
            name: string;
            /** Price Monthly Piasters */
            price_monthly_piasters: number;
            /**
             * Priority Support
             * @default false
             */
            priority_support: boolean;
            /**
             * Reports Enabled
             * @default true
             */
            reports_enabled: boolean;
            /** Slug */
            slug: string;
            /** Trial Days */
            trial_days: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** ChangeJobRequest */
        ChangeJobRequest: {
            /** Assistant Job */
            assistant_job: string;
        };
        /** ChangePasswordRequest */
        ChangePasswordRequest: {
            /** Current Password */
            current_password: string;
            /** New Password */
            new_password: string;
            /** Refresh Token */
            refresh_token?: string | null;
        };
        /** ChangeRoleRequest */
        ChangeRoleRequest: {
            /** Role */
            role: string;
        };
        /** ChangeSubscriptionRequest */
        ChangeSubscriptionRequest: {
            /** Plan Id */
            plan_id?: string | null;
            /** Provider */
            provider?: string | null;
            /** Provider Customer Id */
            provider_customer_id?: string | null;
            /** Provider Subscription Id */
            provider_subscription_id?: string | null;
            /** Status */
            status?: string | null;
        };
        /** CheckoutOut */
        CheckoutOut: {
            /** Amount */
            amount: number;
            /** Currency */
            currency: string;
            /**
             * Fee Id
             * Format: uuid
             */
            fee_id: string;
            /** Gateway */
            gateway: string;
            /** Gateway Order Id */
            gateway_order_id: string;
            /**
             * Payment Intent Id
             * Format: uuid
             */
            payment_intent_id: string;
            /** Payment Url */
            payment_url: string;
        };
        /** ChurnRow */
        ChurnRow: {
            /** Health Score */
            health_score: number;
            /** Last Activity At */
            last_activity_at?: unknown | null;
            /** Name */
            name: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Reason */
            reason: string;
            /** Subscription Status */
            subscription_status: string;
            /** Suggested Action */
            suggested_action: string;
            /** Trial Ends At */
            trial_ends_at?: unknown | null;
        };
        /** CollectionHistoryOut */
        CollectionHistoryOut: {
            /** Items */
            items: components["schemas"]["PaymentOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
            /** Total Collected */
            total_collected: number | null;
        };
        /** ContactRow */
        ContactRow: {
            /** Code */
            code?: string | null;
            /**
             * Full Name
             * @default
             */
            full_name: string;
            /** Grade Level */
            grade_level?: string | null;
            /** Notes */
            notes?: string | null;
            /** Parent Phone */
            parent_phone?: string | null;
            /** Phone */
            phone?: string | null;
        };
        /** ContactsImportRequest */
        ContactsImportRequest: {
            /** Default Grade Level */
            default_grade_level?: string | null;
            /** Group Id */
            group_id?: string | null;
            /** Rows */
            rows: components["schemas"]["ContactRow"][];
        };
        /** ContactsPreviewRequest */
        ContactsPreviewRequest: {
            /** Default Grade Level */
            default_grade_level?: string | null;
            /** Rows */
            rows: components["schemas"]["ContactRow"][];
        };
        /** CreateInvoiceRequest */
        CreateInvoiceRequest: {
            /** Amount Piasters */
            amount_piasters?: number | null;
            /**
             * Billing Cycle
             * @default monthly
             */
            billing_cycle: string;
            /** Description */
            description?: string | null;
            /** Plan Id */
            plan_id?: string | null;
        };
        /** CreateOrganizationRequest */
        CreateOrganizationRequest: {
            /** Address */
            address?: string | null;
            /** Name */
            name: string;
            /** Owner Email */
            owner_email?: string | null;
            /** Owner Full Name */
            owner_full_name: string;
            /** Owner Password */
            owner_password: string;
            /** Owner Phone */
            owner_phone?: string | null;
            /** Phone */
            phone?: string | null;
            /** Slug */
            slug: string;
        };
        /** CyclePriceOut */
        CyclePriceOut: {
            /** Amount Piasters */
            amount_piasters: number;
            /** Multiplier */
            multiplier: number;
            /** Period Days */
            period_days: number;
        };
        /** DelegationRequest */
        DelegationRequest: {
            /**
             * Ends At
             * Format: date-time
             */
            ends_at: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /**
             * Starts At
             * Format: date-time
             */
            starts_at: string;
            /**
             * Substitute User Id
             * Format: uuid
             */
            substitute_user_id: string;
        };
        /** DraftCreateRequest */
        DraftCreateRequest: {
            /** Group Id */
            group_id?: string | null;
            /** Lesson Text */
            lesson_text: string;
            /** Title */
            title: string;
            /**
             * Total Marks
             * @default 10
             */
            total_marks: number | string;
        };
        /** DraftDetailOut */
        DraftDetailOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Created By
             * Format: uuid
             */
            created_by: string;
            /** Group Id */
            group_id: string | null;
            /** Group Name */
            group_name: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Lesson Text */
            lesson_text: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Published Exam Id */
            published_exam_id: string | null;
            /**
             * Question Count
             * @default 0
             */
            question_count: number;
            /**
             * Questions
             * @default []
             */
            questions: components["schemas"]["DraftQuestionOut"][];
            /** Status */
            status: string;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** DraftOut */
        DraftOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Created By
             * Format: uuid
             */
            created_by: string;
            /** Group Id */
            group_id: string | null;
            /** Group Name */
            group_name: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Lesson Text */
            lesson_text: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Published Exam Id */
            published_exam_id: string | null;
            /**
             * Question Count
             * @default 0
             */
            question_count: number;
            /** Status */
            status: string;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** DraftPage */
        DraftPage: {
            /** Items */
            items: components["schemas"]["DraftOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** DraftQuestionOut */
        DraftQuestionOut: {
            /** Correct Option */
            correct_option: number;
            /**
             * Draft Id
             * Format: uuid
             */
            draft_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Options */
            options: string[];
            /** Position */
            position: number;
            /** Question Text */
            question_text: string;
        };
        /** DraftUpdateRequest */
        DraftUpdateRequest: {
            /** Group Id */
            group_id?: string | null;
            /** Lesson Text */
            lesson_text?: string | null;
            /** Title */
            title?: string | null;
            /** Total Marks */
            total_marks?: number | string | null;
        };
        /** DuplicateExamRequest */
        DuplicateExamRequest: {
            /** Exam Date */
            exam_date?: string | null;
            /** Title */
            title?: string | null;
        };
        /** DuplicateGroupRequest */
        DuplicateGroupRequest: {
            /** Name */
            name?: string | null;
        };
        /** EmbeddedSignupRequest */
        EmbeddedSignupRequest: {
            /** Code */
            code: string;
            /** Display Number */
            display_number?: string | null;
            /** Phone Number Id */
            phone_number_id: string;
            /** Waba Id */
            waba_id: string;
        };
        /** EnrollmentCreateRequest */
        EnrollmentCreateRequest: {
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** EnrollmentOut */
        EnrollmentOut: {
            /**
             * Enrolled At
             * Format: date-time
             */
            enrolled_at: string;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** EntitlementsOut */
        EntitlementsOut: {
            /**
             * Custom Domain Enabled
             * @default false
             */
            custom_domain_enabled: boolean;
            /** Extra Student Price Piasters */
            extra_student_price_piasters?: number | null;
            /**
             * Identity Level
             * @default full
             */
            identity_level: string;
            /** Included Whatsapp Messages */
            included_whatsapp_messages?: number | null;
            /** Max Assistants */
            max_assistants?: number | null;
            /**
             * Priority Support
             * @default false
             */
            priority_support: boolean;
            /**
             * Reports Enabled
             * @default true
             */
            reports_enabled: boolean;
        };
        /** ExamCreateRequest */
        ExamCreateRequest: {
            /** Exam Date */
            exam_date?: string | null;
            /** Forms Url */
            forms_url?: string | null;
            /** Group Id */
            group_id?: string | null;
            /**
             * Kind
             * @default exam
             */
            kind: string;
            /**
             * Mode
             * @default manual
             */
            mode: string;
            /** Questions */
            questions?: components["schemas"]["QuestionCreateRequest"][] | null;
            /**
             * Status
             * @default published
             */
            status: string;
            /** Time Limit Minutes */
            time_limit_minutes?: number | null;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number | string;
        };
        /** ExamOut */
        ExamOut: {
            /**
             * Available
             * @default true
             */
            available: boolean;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Exam Date */
            exam_date: string | null;
            /** Forms Url */
            forms_url?: string | null;
            /** Group Id */
            group_id: string | null;
            /** Group Name */
            group_name: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Kind
             * @default exam
             */
            kind: string;
            /**
             * Mode
             * @default manual
             */
            mode: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Question Count
             * @default 0
             */
            question_count: number;
            /**
             * Status
             * @default published
             * @enum {string}
             */
            status: "draft" | "published" | "scheduled";
            /** Time Limit Minutes */
            time_limit_minutes?: number | null;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** ExamPage */
        ExamPage: {
            /** Items */
            items: components["schemas"]["ExamOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** ExamResultOut */
        ExamResultOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Exam Date */
            exam_date: string | null;
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Marks */
            marks: number;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Percentage */
            percentage: number | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /** Total Marks */
            total_marks: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** ExamResultPage */
        ExamResultPage: {
            /** Items */
            items: components["schemas"]["ExamResultOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** ExamStatusRequest */
        ExamStatusRequest: {
            /** Exam Date */
            exam_date?: string | null;
            /** Status */
            status: string;
        };
        /** ExamUpdateRequest */
        ExamUpdateRequest: {
            /** Exam Date */
            exam_date?: string | null;
            /** Forms Url */
            forms_url?: string | null;
            /** Group Id */
            group_id?: string | null;
            /** Mode */
            mode?: string | null;
            /** Time Limit Minutes */
            time_limit_minutes?: number | null;
            /** Title */
            title?: string | null;
            /** Total Marks */
            total_marks?: number | string | null;
        };
        /** FeeCreateRequest */
        FeeCreateRequest: {
            /** Amount */
            amount?: number | null;
            /** Currency */
            currency?: string | null;
            /** Description */
            description?: string | null;
            /** Due Date */
            due_date?: string | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** FeeOut */
        FeeOut: {
            /** Amount */
            amount: number | null;
            /** Balance */
            balance: number | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Currency */
            currency: string;
            /** Description */
            description: string | null;
            /** Due Date */
            due_date: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Paid */
            paid: number | null;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
            /**
             * Waived
             * @default 0
             */
            waived: number | null;
        };
        /** FeePage */
        FeePage: {
            /** Items */
            items: components["schemas"]["FeeOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** FeePaymentMethodsOut */
        FeePaymentMethodsOut: {
            /** Amount Due Piasters */
            amount_due_piasters: number | null;
            /** Due Date */
            due_date: string | null;
            /**
             * Fee Id
             * Format: uuid
             */
            fee_id: string;
            /** Methods */
            methods: components["schemas"]["PaymentMethodOut"][];
            pending_claim: components["schemas"]["PaymentClaimOut"] | null;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** FeeReceiptOut */
        FeeReceiptOut: {
            fee: components["schemas"]["FeeOut"];
            /**
             * Issued At
             * Format: date-time
             */
            issued_at: string;
            /** Organization Name */
            organization_name: string | null;
            /** Organization Phone */
            organization_phone: string | null;
            /** Parent Phone */
            parent_phone: string | null;
            /** Parent Whatsapp Opted In */
            parent_whatsapp_opted_in: boolean;
            /** Payments */
            payments: components["schemas"]["PaymentOut"][];
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
        };
        /** FeeUpdateRequest */
        FeeUpdateRequest: {
            /** Amount */
            amount?: number | null;
            /** Description */
            description?: string | null;
            /** Due Date */
            due_date?: string | null;
        };
        /** FunnelOut */
        FunnelOut: {
            /** Furthest Stages */
            furthest_stages: {
                [key: string]: number;
            };
            /** Organizations */
            organizations: {
                [key: string]: unknown;
            }[];
            /** Stages */
            stages: {
                [key: string]: number;
            };
            /** Total */
            total: number;
        };
        /** GradeItemRequest */
        GradeItemRequest: {
            /** Marks */
            marks: number | string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** GradeSummaryExamRow */
        GradeSummaryExamRow: {
            /** Exam Date */
            exam_date: string | null;
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /** Marks */
            marks: number;
            /** Percentage */
            percentage: number | null;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number;
        };
        /** GradeSummaryPage */
        GradeSummaryPage: {
            /** Items */
            items: components["schemas"]["GradeSummaryRow"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** GradeSummaryRow */
        GradeSummaryRow: {
            /** Average Percentage */
            average_percentage: number | null;
            /** Exams */
            exams: components["schemas"]["GradeSummaryExamRow"][];
            /** Exams Taken */
            exams_taken: number;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Total Marks */
            total_marks: number;
            /** Total Obtained */
            total_obtained: number;
        };
        /** GroupCompareFinanceOut */
        GroupCompareFinanceOut: {
            /** Total Fees */
            total_fees: number;
            /** Total Outstanding */
            total_outstanding: number;
            /** Total Paid */
            total_paid: number;
        };
        /** GroupCompareRowOut */
        GroupCompareRowOut: {
            /** Attendance Rate Pct */
            attendance_rate_pct: number | null;
            /** Average Percentage */
            average_percentage: number | null;
            /** Exams Taken */
            exams_taken: number;
            finance: components["schemas"]["GroupCompareFinanceOut"] | null;
            /** Grade Level */
            grade_level: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string;
            /** Student Count */
            student_count: number;
        };
        /** GroupCreateRequest */
        GroupCreateRequest: {
            /** Branch Id */
            branch_id?: string | null;
            /** Capacity */
            capacity?: number | null;
            /** Grade Level */
            grade_level: string;
            /** Name */
            name: string;
            /** Price Piasters */
            price_piasters?: number | null;
            /** Schedule Note */
            schedule_note?: string | null;
            /** Schedules */
            schedules?: components["schemas"]["ScheduleIn"][] | null;
            /** Teacher User Id */
            teacher_user_id?: string | null;
        };
        /** GroupDeleteRequest */
        GroupDeleteRequest: {
            /** Confirm Name */
            confirm_name?: string | null;
        };
        /** GroupFinanceSection */
        GroupFinanceSection: {
            /** Total Fees */
            total_fees: number;
            /** Total Outstanding */
            total_outstanding: number;
            /** Total Paid */
            total_paid: number;
        };
        /** GroupOut */
        GroupOut: {
            /**
             * Branch Id
             * Format: uuid
             */
            branch_id: string;
            /** Capacity */
            capacity?: number | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Effective Price Piasters */
            effective_price_piasters?: number | null;
            /** Grade Level */
            grade_level: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Price Piasters */
            price_piasters?: number | null;
            /** Schedule Note */
            schedule_note: string | null;
            /**
             * Schedules
             * @default []
             */
            schedules: components["schemas"]["ScheduleOut"][];
            /**
             * Student Count
             * @default 0
             */
            student_count: number;
            /** Teacher User Id */
            teacher_user_id: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** GroupReportOut */
        GroupReportOut: {
            /** Exams */
            exams: components["schemas"]["ExamOut"][];
            finance: components["schemas"]["GroupFinanceSection"] | null;
            /** Group */
            group: {
                [key: string]: unknown;
            };
            /** Roster */
            roster: components["schemas"]["RosterRow"][];
        };
        /** GroupSummaryMoney */
        GroupSummaryMoney: {
            /** Collected Piasters */
            collected_piasters: number | null;
            /** Expected Piasters */
            expected_piasters: number | null;
            /** Paid Students */
            paid_students: number;
            /** Remaining Piasters */
            remaining_piasters: number | null;
            /** Students */
            students: components["schemas"]["GroupSummaryStudent"][];
            /** Unpaid Students */
            unpaid_students: number;
        };
        /** GroupSummaryOut */
        GroupSummaryOut: {
            /** Absent */
            absent: number;
            /** Attendance Rate Pct */
            attendance_rate_pct: number | null;
            /** Attendance Total */
            attendance_total: number;
            /** Average Percentage */
            average_percentage: number | null;
            /** Exams Taken */
            exams_taken: number;
            group: components["schemas"]["GroupOut"];
            /** Late */
            late: number;
            money: components["schemas"]["GroupSummaryMoney"] | null;
            /** Present */
            present: number;
            /** Student Count */
            student_count: number;
        };
        /** GroupSummaryStudent */
        GroupSummaryStudent: {
            /** Full Name */
            full_name: string | null;
            /** Paid */
            paid: number | null;
            /** Remaining */
            remaining: number | null;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Total Fees */
            total_fees: number | null;
            /** Waived */
            waived?: number | null;
        };
        /** GroupUpdateRequest */
        GroupUpdateRequest: {
            /** Branch Id */
            branch_id?: string | null;
            /** Capacity */
            capacity?: number | null;
            /** Grade Level */
            grade_level?: string | null;
            /** Name */
            name?: string | null;
            /** Price Piasters */
            price_piasters?: number | null;
            /** Schedule Note */
            schedule_note?: string | null;
            /** Schedules */
            schedules?: components["schemas"]["ScheduleIn"][] | null;
            /** Teacher User Id */
            teacher_user_id?: string | null;
        };
        /** GroupsPage */
        GroupsPage: {
            /** Items */
            items: components["schemas"]["GroupOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** GuardianOut */
        GuardianOut: {
            /** Parent Email */
            parent_email?: string | null;
            /** Parent Full Name */
            parent_full_name?: string | null;
            /**
             * Parent User Id
             * Format: uuid
             */
            parent_user_id: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /** HomeworkCreateRequest */
        HomeworkCreateRequest: {
            /** Description */
            description?: string | null;
            /** Due Date */
            due_date?: string | null;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Model Answer */
            model_answer?: string | null;
            /** Model Answer Visible At */
            model_answer_visible_at?: string | null;
            /** Title */
            title: string;
            /**
             * Total Marks
             * @default 10
             */
            total_marks: number | string;
        };
        /** HomeworkMonthCloseRequest */
        HomeworkMonthCloseRequest: {
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Month */
            month: string;
        };
        /** HomeworkMonthOut */
        HomeworkMonthOut: {
            /** Archived At */
            archived_at?: string | null;
            /** Closed At */
            closed_at?: string | null;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /**
             * Homework Count
             * @default 0
             */
            homework_count: number;
            /** Month */
            month: string;
            /** State */
            state: string;
        };
        /** HomeworkOut */
        HomeworkOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Created By
             * Format: uuid
             */
            created_by: string;
            /** Description */
            description: string | null;
            /** Due Date */
            due_date: string | null;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string | null;
            /**
             * Has Model Answer
             * @default false
             */
            has_model_answer: boolean;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Model Answer */
            model_answer?: string | null;
            /**
             * Model Answer Available
             * @default false
             */
            model_answer_available: boolean;
            /** Model Answer Visible At */
            model_answer_visible_at?: string | null;
            /** Month */
            month?: string | null;
            /**
             * Month State
             * @default open
             */
            month_state: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** HomeworkPage */
        HomeworkPage: {
            /** Items */
            items: components["schemas"]["HomeworkOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** HomeworkUpdateRequest */
        HomeworkUpdateRequest: {
            /** Description */
            description?: string | null;
            /** Due Date */
            due_date?: string | null;
            /** Model Answer */
            model_answer?: string | null;
            /** Model Answer Visible At */
            model_answer_visible_at?: string | null;
            /** Title */
            title?: string | null;
            /** Total Marks */
            total_marks?: number | string | null;
        };
        /** ImportJobOut */
        ImportJobOut: {
            /**
             * Job Id
             * Format: uuid
             */
            job_id: string;
            /** Status */
            status: string;
        };
        /** ImportResult */
        ImportResult: {
            /** Created */
            created: number;
            /** Student Ids */
            student_ids: string[];
        };
        /** InviteCreateRequest */
        InviteCreateRequest: {
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Student Id */
            student_id?: string | null;
        };
        /** InvoiceCheckoutOut */
        InvoiceCheckoutOut: {
            /** Already Created */
            already_created: boolean;
            /** Amount Piasters */
            amount_piasters: number;
            /** Currency */
            currency: string;
            /** Gateway */
            gateway: string | null;
            /** Gateway Order Id */
            gateway_order_id: string;
            /**
             * Invoice Id
             * Format: uuid
             */
            invoice_id: string;
            /** Payment Url */
            payment_url: string;
        };
        /** InvoiceOut */
        InvoiceOut: {
            /** Addon Period Days */
            addon_period_days?: number | null;
            /** Amount Piasters */
            amount_piasters: number;
            /**
             * Billing Cycle
             * @default monthly
             */
            billing_cycle: string;
            /** Claim Method */
            claim_method?: string | null;
            /** Claim Reference */
            claim_reference?: string | null;
            /** Claim Rejection Reason */
            claim_rejection_reason?: string | null;
            /** Claim Status */
            claim_status?: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Currency */
            currency: string;
            /** Description */
            description: string | null;
            /** Due At */
            due_at: string | null;
            /**
             * Extra Amount Piasters
             * @default 0
             */
            extra_amount_piasters: number;
            /**
             * Extra Students
             * @default 0
             */
            extra_students: number;
            /** Gateway */
            gateway: string | null;
            /** Gateway Order Id */
            gateway_order_id: string | null;
            /** Gateway Transaction Id */
            gateway_transaction_id: string | null;
            /**
             * Has Claim Screenshot
             * @default false
             */
            has_claim_screenshot: boolean;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Invoice Number */
            invoice_number: string;
            /**
             * Kind
             * @default subscription
             */
            kind: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Paid At */
            paid_at: string | null;
            /** Payment Url */
            payment_url: string | null;
            /** Period Days */
            period_days?: number | null;
            /** Period End */
            period_end: string | null;
            /** Period Start */
            period_start: string | null;
            /** Plan Id */
            plan_id: string | null;
            /** Plan Name */
            plan_name: string | null;
            /** Provider */
            provider: string | null;
            /** Receipt Number */
            receipt_number: string | null;
            /** Status */
            status: string;
            /**
             * Subscription Id
             * Format: uuid
             */
            subscription_id: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** InvoicePage */
        InvoicePage: {
            /** Items */
            items: components["schemas"]["InvoiceOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** InvoicePaymentMethodsOut */
        InvoicePaymentMethodsOut: {
            /** Amount Piasters */
            amount_piasters: number;
            /** Claim Method */
            claim_method?: string | null;
            /** Claim Reference */
            claim_reference?: string | null;
            /** Claim Rejection Reason */
            claim_rejection_reason?: string | null;
            /** Claim Status */
            claim_status?: string | null;
            /** Currency */
            currency: string;
            /**
             * Has Claim Screenshot
             * @default false
             */
            has_claim_screenshot: boolean;
            /**
             * Invoice Id
             * Format: uuid
             */
            invoice_id: string;
            /** Methods */
            methods: components["schemas"]["PlatformPaymentMethodOut"][];
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Status */
            status: string;
        };
        /** JobOut */
        JobOut: {
            /** Attempts */
            attempts: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Error */
            error: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Job Name */
            job_name: string;
            /** Last Heartbeat At */
            last_heartbeat_at?: string | null;
            /** Lease Expires At */
            lease_expires_at?: string | null;
            /** Organization Id */
            organization_id: string | null;
            /** Result */
            result: {
                [key: string]: unknown;
            } | null;
            /** Status */
            status: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** LeaderboardEntryOut */
        LeaderboardEntryOut: {
            /** Attendance Points */
            attendance_points: number;
            /** Exam Points */
            exam_points: number;
            /** Full Name */
            full_name: string;
            /** Homework Points */
            homework_points: number;
            /** Points */
            points: number;
            /** Rank */
            rank: number;
            /** Speaking Points */
            speaking_points: number;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** LeaderboardMeOut */
        LeaderboardMeOut: {
            /** Points */
            points: number;
            /** Rank */
            rank: number | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** LeaderboardOut */
        LeaderboardOut: {
            /** Days */
            days: number;
            /** Entries */
            entries: components["schemas"]["LeaderboardEntryOut"][];
            /** Group Id */
            group_id: string | null;
            /** Group Name */
            group_name: string | null;
            me: components["schemas"]["LeaderboardMeOut"] | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Top Only */
            top_only: boolean;
            /** Visible */
            visible: boolean;
        };
        /** LeaderboardSettingsOut */
        LeaderboardSettingsOut: {
            /** Leaderboard Top Only */
            leaderboard_top_only: boolean;
            /** Leaderboard Visible */
            leaderboard_visible: boolean;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
        };
        /** LeaderboardSettingsUpdate */
        LeaderboardSettingsUpdate: {
            /** Leaderboard Top Only */
            leaderboard_top_only?: boolean | null;
            /** Leaderboard Visible */
            leaderboard_visible?: boolean | null;
        };
        /** LinkGuardianRequest */
        LinkGuardianRequest: {
            /**
             * Parent User Id
             * Format: uuid
             */
            parent_user_id: string;
        };
        /** LinkStudentUserRequest */
        LinkStudentUserRequest: {
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
        };
        /** LoginIdentityOut */
        LoginIdentityOut: {
            organization: components["schemas"]["PublicIdentity"];
            /** Theme */
            theme: string;
        };
        /** LoginRequest */
        LoginRequest: {
            /** Email */
            email?: string | null;
            /** Identifier */
            identifier?: string | null;
            /** Password */
            password: string;
            /** Phone */
            phone?: string | null;
        };
        /** LogoUploadOut */
        LogoUploadOut: {
            /** Ephemeral */
            ephemeral: boolean;
            /** Logo Url */
            logo_url?: string | null;
            /** Signature Url */
            signature_url?: string | null;
        };
        /** ManualConnectRequest */
        ManualConnectRequest: {
            /** Access Token */
            access_token: string;
            /** Display Number */
            display_number?: string | null;
            /** Phone Number Id */
            phone_number_id: string;
            /** Waba Id */
            waba_id?: string | null;
        };
        /** ManualPayRequest */
        ManualPayRequest: {
            /** Idempotency Key */
            idempotency_key?: string | null;
        };
        /** MaterialLinkCreate */
        MaterialLinkCreate: {
            /** External Url */
            external_url?: string | null;
            /** Group Id */
            group_id?: string | null;
            /** Source Type */
            source_type?: string | null;
            /** Source Url */
            source_url?: string | null;
            /** Title */
            title: string;
        };
        /** MaterialOut */
        MaterialOut: {
            /** Created At */
            created_at: unknown;
            /**
             * Created By
             * Format: uuid
             */
            created_by: string;
            /** Duration Seconds */
            duration_seconds: number | null;
            /** Embed Provider */
            embed_provider?: string | null;
            /** Embed Url */
            embed_url?: string | null;
            /** External Url */
            external_url?: string | null;
            /** File Size Bytes */
            file_size_bytes: number | null;
            /** Group Id */
            group_id: string | null;
            /** Group Name */
            group_name: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Mime Type */
            mime_type: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Source Type
             * @default upload
             */
            source_type: string;
            /** Source Url */
            source_url?: string | null;
            /** Title */
            title: string;
            /** Updated At */
            updated_at: unknown;
        };
        /** MaterialUpdateRequest */
        MaterialUpdateRequest: {
            /** External Url */
            external_url?: string | null;
            /** Group Id */
            group_id?: string | null;
            /** Title */
            title?: string | null;
        };
        /** MaterialsPage */
        MaterialsPage: {
            /** Items */
            items: components["schemas"]["MaterialOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** MeOut */
        MeOut: {
            /** Avatar Url */
            avatar_url?: string | null;
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Super Admin */
            is_super_admin: boolean;
            /** Memberships */
            memberships: components["schemas"]["MembershipOut"][];
            /** Phone */
            phone?: string | null;
        };
        /** MemberOut */
        MemberOut: {
            /** Assistant Job */
            assistant_job?: string | null;
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name: string;
            /**
             * Is Active
             * @default true
             */
            is_active: boolean;
            /** Joined At */
            joined_at?: string | null;
            /** Phone */
            phone?: string | null;
            /** Role */
            role: string;
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
        };
        /** MemberPasswordResetOut */
        MemberPasswordResetOut: {
            /** Expires At */
            expires_at: string;
            /** Reset Path */
            reset_path: string;
            /** Reset Token */
            reset_token: string;
            /** Role */
            role: string;
        };
        /** MembersPage */
        MembersPage: {
            /** Items */
            items: components["schemas"]["MemberOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** MembershipOut */
        MembershipOut: {
            /** Assistant Job */
            assistant_job?: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Organization Name */
            organization_name?: string | null;
            /** Organization Slug */
            organization_slug?: string | null;
            /** Role */
            role: string;
        };
        /** MoneyOverviewOut */
        MoneyOverviewOut: {
            /** Churn Rate 30D */
            churn_rate_30d: number | null;
            /** Churned Last 30D */
            churned_last_30d: number;
            /** Converted Organizations */
            converted_organizations: number;
            /** Mrr Piasters */
            mrr_piasters: number;
            /** Paid Organizations */
            paid_organizations: number;
            /** Platform Saas Mrr Piasters */
            platform_saas_mrr_piasters: number;
            /** Student Fees Collected Piasters */
            student_fees_collected_piasters: number;
            /** Top Paying Organizations */
            top_paying_organizations: {
                [key: string]: unknown;
            }[];
            /** Total Organizations */
            total_organizations: number;
            /** Trial Ended Organizations */
            trial_ended_organizations: number;
            /** Trial Organizations */
            trial_organizations: number;
            /** Trial To Paid Conversion Rate */
            trial_to_paid_conversion_rate: number | null;
            /** Trial To Paid Conversion Status */
            trial_to_paid_conversion_status: string;
        };
        /** MonthlySummaryGroup */
        MonthlySummaryGroup: {
            /** Collected Piasters */
            collected_piasters: number;
            /** Collected This Month Piasters */
            collected_this_month_piasters: number;
            /** Expected Piasters */
            expected_piasters: number;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string;
            /** Remaining Piasters */
            remaining_piasters: number;
        };
        /** MonthlySummaryOut */
        MonthlySummaryOut: {
            /** Income Piasters */
            income_piasters: number;
            /** Month */
            month: number;
            /** Per Group */
            per_group: components["schemas"]["MonthlySummaryGroup"][];
            /** Total Collected Piasters */
            total_collected_piasters: number;
            /** Total Expected Piasters */
            total_expected_piasters: number;
            /** Total Remaining Piasters */
            total_remaining_piasters: number;
            /** Year */
            year: number;
        };
        /** NoteCreateRequest */
        NoteCreateRequest: {
            /** Note */
            note: string;
        };
        /** NoteUpdateRequest */
        NoteUpdateRequest: {
            /** Note */
            note: string;
        };
        /** NotificationOut */
        NotificationOut: {
            /** Body */
            body: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Entity Id */
            entity_id: string | null;
            /** Entity Type */
            entity_type: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Read */
            is_read: boolean;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Read At */
            read_at: string | null;
            /** Title */
            title: string;
            /** Type */
            type: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
        };
        /** NotificationPage */
        NotificationPage: {
            /** Items */
            items: components["schemas"]["NotificationOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** NotifyParentOut */
        NotifyParentOut: {
            /** In App Recipients */
            in_app_recipients: number;
            /** Message */
            message: string;
            /** Parent Phone Present */
            parent_phone_present: boolean;
            /** State */
            state: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /**
             * Whatsapp Opted In
             * @default false
             */
            whatsapp_opted_in: boolean;
            /** Whatsapp Url */
            whatsapp_url: string | null;
        };
        /** OrgGradePrice */
        OrgGradePrice: {
            /** Effective Piasters */
            effective_piasters: number;
            /** Override Piasters */
            override_piasters: number | null;
            /** Source */
            source: string;
        };
        /** OrgHealthRow */
        OrgHealthRow: {
            /** Created At */
            created_at: unknown;
            /** Groups Count */
            groups_count: number;
            /** Health Score */
            health_score: number;
            /** Last Activity At */
            last_activity_at?: unknown | null;
            /** Name */
            name: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Slug */
            slug: string;
            /** Status */
            status: string;
            /** Students Count */
            students_count: number;
            /** Subscription Status */
            subscription_status: string;
            /** Trial Ends At */
            trial_ends_at?: unknown | null;
        };
        /** OrgPricingOut */
        OrgPricingOut: {
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Prices */
            prices: {
                [key: string]: components["schemas"]["OrgGradePrice"];
            };
        };
        /** OrgPricingSetRequest */
        OrgPricingSetRequest: {
            /** Prep1 Piasters */
            prep1_piasters?: number | null;
            /** Prep2 Piasters */
            prep2_piasters?: number | null;
            /** Prep3 Piasters */
            prep3_piasters?: number | null;
        };
        /** OrganizationOut */
        OrganizationOut: {
            /** Accent Color */
            accent_color?: string | null;
            /** Address */
            address: string | null;
            /** Custom Domain */
            custom_domain?: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Is Brand Org
             * @default false
             */
            is_brand_org: boolean;
            /**
             * Landing Public
             * @default true
             */
            landing_public: boolean;
            /**
             * Login Theme
             * @default branded
             */
            login_theme: string;
            /** Logo Upload Path */
            logo_upload_path?: string | null;
            /** Logo Url */
            logo_url?: string | null;
            /** Name */
            name: string;
            /** Phone */
            phone: string | null;
            /** Primary Color */
            primary_color?: string | null;
            /**
             * Public Links
             * @default {}
             */
            public_links: {
                [key: string]: unknown;
            };
            /** Settings */
            settings: {
                [key: string]: unknown;
            };
            /** Signature Name */
            signature_name?: string | null;
            /** Signature Upload Path */
            signature_upload_path?: string | null;
            /** Signature Url */
            signature_url?: string | null;
            /** Slug */
            slug: string;
            /** Subscription Status */
            subscription_status: string;
            /** Theme Preset */
            theme_preset?: string | null;
            /** Welcome Line */
            welcome_line?: string | null;
        };
        /** OtpActivationConfirm */
        OtpActivationConfirm: {
            /** Code */
            code: string;
            /** Phone */
            phone: string;
        };
        /** OtpPasswordResetConfirm */
        OtpPasswordResetConfirm: {
            /** Code */
            code: string;
            /** New Password */
            new_password: string;
            /** Phone */
            phone: string;
        };
        /** OtpRequest */
        OtpRequest: {
            /** Phone */
            phone: string;
        };
        /** ParentGrantRequest */
        ParentGrantRequest: {
            /**
             * Consent Accepted
             * @default false
             */
            consent_accepted: boolean;
            /** Consent Version */
            consent_version?: string | null;
            /** Guardian Phone */
            guardian_phone?: string | null;
            /** Relationship */
            relationship?: string | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /**
             * Whatsapp Opt In
             * @default false
             */
            whatsapp_opt_in: boolean;
        };
        /** PasswordResetConfirm */
        PasswordResetConfirm: {
            /** New Password */
            new_password: string;
            /** Token */
            token: string;
        };
        /** PasswordResetRequest */
        PasswordResetRequest: {
            /** Email */
            email?: string | null;
            /** Identifier */
            identifier?: string | null;
        };
        /** PaymentClaimOut */
        PaymentClaimOut: {
            /** Amount Piasters */
            amount_piasters: number | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Fee Balance Piasters */
            fee_balance_piasters?: number | null;
            /**
             * Fee Id
             * Format: uuid
             */
            fee_id: string;
            /** Fee Status */
            fee_status?: string | null;
            /** Has Screenshot */
            has_screenshot: boolean;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Method
             * @default vodafone_cash
             */
            method: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Payment Id */
            payment_id: string | null;
            /** Rejection Reason */
            rejection_reason: string | null;
            /** Reviewed At */
            reviewed_at: string | null;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /** Transaction Reference */
            transaction_reference: string | null;
        };
        /** PaymentConfigOut */
        PaymentConfigOut: {
            /** Any Configured */
            any_configured: boolean;
            /** Any Invalid */
            any_invalid: boolean;
            /** Card Payments Enabled */
            card_payments_enabled: boolean;
            /** Priced Org Wide Plans */
            priced_org_wide_plans: components["schemas"]["PricedPlanOut"][];
            /** Rails */
            rails: components["schemas"]["PaymentRailConfigOut"][];
            /** Ready To Collect */
            ready_to_collect: boolean;
            /** Subscription Price Configured */
            subscription_price_configured: boolean;
            /**
             * Whatsapp Addon Period Days
             * @default 30
             */
            whatsapp_addon_period_days: number;
            /**
             * Whatsapp Addon Price Configured
             * @default false
             */
            whatsapp_addon_price_configured: boolean;
            /** Whatsapp Addon Price Piasters */
            whatsapp_addon_price_piasters?: number | null;
        };
        /** PaymentCreateRequest */
        PaymentCreateRequest: {
            /** Amount */
            amount: number;
            /** Currency */
            currency?: string | null;
            /** Method */
            method: string;
            /** Reversal Of */
            reversal_of?: string | null;
        };
        /** PaymentMethodOut */
        PaymentMethodOut: {
            /** Configured */
            configured: boolean;
            /** Destination */
            destination: string | null;
            /** Link */
            link: string | null;
            /** Method */
            method: string;
            /** Steps */
            steps: string[];
        };
        /** PaymentMethodSettingsOut */
        PaymentMethodSettingsOut: {
            /** Configured */
            configured: boolean;
            /** Destination */
            destination: string | null;
            /** Link */
            link: string | null;
            /** Method */
            method: string;
        };
        /** PaymentMethodsSettingsIn */
        PaymentMethodsSettingsIn: {
            /** Instapay Handle */
            instapay_handle?: string | null;
            /** Instapay Link */
            instapay_link?: string | null;
            /** Vodafone Cash Number */
            vodafone_cash_number?: string | null;
        };
        /** PaymentMethodsSettingsOut */
        PaymentMethodsSettingsOut: {
            instapay: components["schemas"]["PaymentMethodSettingsOut"];
            /** Instapay Configured */
            instapay_configured: boolean;
            /** Instapay Handle */
            instapay_handle: string | null;
            /** Instapay Link */
            instapay_link: string | null;
            vodafone_cash: components["schemas"]["PaymentMethodSettingsOut"];
            /** Vodafone Cash Configured */
            vodafone_cash_configured: boolean;
            /** Vodafone Cash Number */
            vodafone_cash_number: string | null;
        };
        /** PaymentOut */
        PaymentOut: {
            /** Amount */
            amount: number | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Currency */
            currency: string;
            /**
             * Fee Id
             * Format: uuid
             */
            fee_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Idempotency Key */
            idempotency_key: string | null;
            /** Method */
            method: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * Received At
             * Format: date-time
             */
            received_at: string;
            /**
             * Received By
             * Format: uuid
             */
            received_by: string;
            /** Reversal Of */
            reversal_of: string | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** PaymentPage */
        PaymentPage: {
            /** Items */
            items: components["schemas"]["PaymentOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** PaymentRailConfigOut */
        PaymentRailConfigOut: {
            /** Configured */
            configured: boolean;
            /** Env Vars */
            env_vars: string[];
            /** Invalid */
            invalid: boolean;
            /**
             * Link Configured
             * @default false
             */
            link_configured: boolean;
            /** Masked Tail */
            masked_tail: string | null;
            /** Method */
            method: string;
        };
        /** PendingInvoiceClaimOut */
        PendingInvoiceClaimOut: {
            /** Addon Period Days */
            addon_period_days?: number | null;
            /** Amount Piasters */
            amount_piasters: number;
            /**
             * Billing Cycle
             * @default monthly
             */
            billing_cycle: string;
            /** Claim Method */
            claim_method?: string | null;
            /** Claim Reference */
            claim_reference?: string | null;
            /** Claim Rejection Reason */
            claim_rejection_reason?: string | null;
            /** Claim Status */
            claim_status?: string | null;
            /** Claim Submitted At */
            claim_submitted_at?: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Currency */
            currency: string;
            /** Description */
            description: string | null;
            /** Due At */
            due_at: string | null;
            /**
             * Extra Amount Piasters
             * @default 0
             */
            extra_amount_piasters: number;
            /**
             * Extra Students
             * @default 0
             */
            extra_students: number;
            /** Gateway */
            gateway: string | null;
            /** Gateway Order Id */
            gateway_order_id: string | null;
            /** Gateway Transaction Id */
            gateway_transaction_id: string | null;
            /**
             * Has Claim Screenshot
             * @default false
             */
            has_claim_screenshot: boolean;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Invoice Number */
            invoice_number: string;
            /**
             * Kind
             * @default subscription
             */
            kind: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Organization Name */
            organization_name: string;
            /** Paid At */
            paid_at: string | null;
            /** Payment Url */
            payment_url: string | null;
            /** Period Days */
            period_days?: number | null;
            /** Period End */
            period_end: string | null;
            /** Period Start */
            period_start: string | null;
            /** Plan Id */
            plan_id: string | null;
            /** Plan Name */
            plan_name: string | null;
            /** Provider */
            provider: string | null;
            /** Receipt Number */
            receipt_number: string | null;
            /** Status */
            status: string;
            /**
             * Subscription Id
             * Format: uuid
             */
            subscription_id: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** PlanCreateRequest */
        PlanCreateRequest: {
            /**
             * Currency
             * @default EGP
             */
            currency: string;
            /**
             * Custom Domain Enabled
             * @default false
             */
            custom_domain_enabled: boolean;
            /** Description */
            description?: string | null;
            /** Extra Student Price Piasters */
            extra_student_price_piasters?: number | null;
            /** Grade Level */
            grade_level?: string | null;
            /**
             * Identity Level
             * @default full
             */
            identity_level: string;
            /** Included Whatsapp Messages */
            included_whatsapp_messages?: number | null;
            /**
             * Is Default
             * @default false
             */
            is_default: boolean;
            /** Max Assistants */
            max_assistants?: number | null;
            /** Max Groups */
            max_groups?: number | null;
            /** Max Storage Mb */
            max_storage_mb?: number | null;
            /** Max Students */
            max_students?: number | null;
            /** Max Teachers */
            max_teachers?: number | null;
            /** Max Video Lessons */
            max_video_lessons?: number | null;
            /** Name */
            name: string;
            /**
             * Price Monthly Piasters
             * @default 0
             */
            price_monthly_piasters: number;
            /**
             * Priority Support
             * @default false
             */
            priority_support: boolean;
            /**
             * Reports Enabled
             * @default true
             */
            reports_enabled: boolean;
            /** Slug */
            slug: string;
            /**
             * Trial Days
             * @default 30
             */
            trial_days: number;
        };
        /** PlanOut */
        PlanOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Currency */
            currency: string;
            /**
             * Custom Domain Enabled
             * @default false
             */
            custom_domain_enabled: boolean;
            /** Description */
            description: string | null;
            /** Extra Student Price Piasters */
            extra_student_price_piasters?: number | null;
            /** Grade Level */
            grade_level: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Identity Level
             * @default full
             */
            identity_level: string;
            /** Included Whatsapp Messages */
            included_whatsapp_messages?: number | null;
            /** Is Active */
            is_active: boolean;
            /** Is Default */
            is_default: boolean;
            /** Max Assistants */
            max_assistants?: number | null;
            /** Max Groups */
            max_groups: number | null;
            /** Max Storage Mb */
            max_storage_mb?: number | null;
            /** Max Students */
            max_students: number | null;
            /** Max Teachers */
            max_teachers: number | null;
            /** Max Video Lessons */
            max_video_lessons: number | null;
            /** Name */
            name: string;
            /** Price Monthly Piasters */
            price_monthly_piasters: number;
            /**
             * Priority Support
             * @default false
             */
            priority_support: boolean;
            /**
             * Reports Enabled
             * @default true
             */
            reports_enabled: boolean;
            /** Slug */
            slug: string;
            /** Trial Days */
            trial_days: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** PlanUpdateRequest */
        PlanUpdateRequest: {
            /** Currency */
            currency?: string | null;
            /** Custom Domain Enabled */
            custom_domain_enabled?: boolean | null;
            /** Description */
            description?: string | null;
            /** Extra Student Price Piasters */
            extra_student_price_piasters?: number | null;
            /** Grade Level */
            grade_level?: string | null;
            /** Identity Level */
            identity_level?: string | null;
            /** Included Whatsapp Messages */
            included_whatsapp_messages?: number | null;
            /** Is Active */
            is_active?: boolean | null;
            /** Is Default */
            is_default?: boolean | null;
            /** Max Assistants */
            max_assistants?: number | null;
            /** Max Groups */
            max_groups?: number | null;
            /** Max Storage Mb */
            max_storage_mb?: number | null;
            /** Max Students */
            max_students?: number | null;
            /** Max Teachers */
            max_teachers?: number | null;
            /** Max Video Lessons */
            max_video_lessons?: number | null;
            /** Name */
            name?: string | null;
            /** Price Monthly Piasters */
            price_monthly_piasters?: number | null;
            /** Priority Support */
            priority_support?: boolean | null;
            /** Reports Enabled */
            reports_enabled?: boolean | null;
            /** Trial Days */
            trial_days?: number | null;
        };
        /** PlatformOrgRow */
        PlatformOrgRow: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Landing Public */
            landing_public: boolean;
            /** Name */
            name: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Plan Name */
            plan_name: string;
            /** Plan Slug */
            plan_slug: string;
            /** Slug */
            slug: string;
            /** Stored Status */
            stored_status: string;
            /** Students Count */
            students_count: number;
            /** Subscription Status */
            subscription_status: string;
            /** Trial Ends At */
            trial_ends_at: string | null;
        };
        /** PlatformOrgsPage */
        PlatformOrgsPage: {
            /** Items */
            items: components["schemas"]["PlatformOrgRow"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** PlatformPaymentMethodOut */
        PlatformPaymentMethodOut: {
            /** Configured */
            configured: boolean;
            /** Destination */
            destination: string | null;
            /** Link */
            link: string | null;
            /** Method */
            method: string;
            /** Steps */
            steps: string[];
        };
        /** PlatformStatsOut */
        PlatformStatsOut: {
            /** Organizations By Status */
            organizations_by_status: {
                [key: string]: number;
            };
            /** Student Fees Collected Piasters */
            student_fees_collected_piasters: number;
            /** Total Groups */
            total_groups: number;
            /** Total Organizations */
            total_organizations: number;
            /** Total Payments Received Piasters */
            total_payments_received_piasters: number;
            /** Total Plans */
            total_plans: number;
            /** Total Students */
            total_students: number;
            /** Total Teachers */
            total_teachers: number;
            /** Total Users */
            total_users: number;
        };
        /** PreferenceIn */
        PreferenceIn: {
            /**
             * Channel
             * @default whatsapp
             */
            channel: string;
            /** Opted In */
            opted_in: boolean;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
        };
        /** PreferenceOut */
        PreferenceOut: {
            /** Channel */
            channel: string;
            /** Opted In */
            opted_in: boolean;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
        };
        /** PricedPlanOut */
        PricedPlanOut: {
            /** Currency */
            currency: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Default */
            is_default: boolean;
            /** Name */
            name: string;
            /** Price Monthly Piasters */
            price_monthly_piasters: number;
            /** Slug */
            slug: string;
        };
        /** PublicIdentity */
        PublicIdentity: {
            /** Accent Color */
            accent_color: string | null;
            /** Address */
            address: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Brand Org */
            is_brand_org: boolean;
            /** Landing Public */
            landing_public: boolean;
            /** Login Theme */
            login_theme: string;
            /** Logo Url */
            logo_url: string | null;
            /** Name */
            name: string;
            /** Phone */
            phone: string | null;
            /** Primary Color */
            primary_color: string | null;
            /** Public Links */
            public_links: {
                [key: string]: unknown;
            };
            /** Slug */
            slug: string;
            /** Theme Preset */
            theme_preset: string | null;
            /** Welcome Line */
            welcome_line: string | null;
        };
        /** PublicOrgGroup */
        PublicOrgGroup: {
            /** Grade Level */
            grade_level: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /** Price Piasters */
            price_piasters: number | null;
        };
        /** PublicOrgOut */
        PublicOrgOut: {
            /** Groups */
            groups: components["schemas"]["PublicOrgGroup"][];
            organization: components["schemas"]["PublicIdentity"];
        };
        /** PushSubscribeRequest */
        PushSubscribeRequest: {
            /** Auth */
            auth: string;
            /** Endpoint */
            endpoint: string;
            /** P256Dh */
            p256dh: string;
        };
        /** QuestionCreateRequest */
        QuestionCreateRequest: {
            /** Correct Option */
            correct_option: number;
            /** Options */
            options: string[];
            /** Question Text */
            question_text: string;
        };
        /** QuestionOut */
        QuestionOut: {
            /** Correct Option */
            correct_option?: number | null;
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Options */
            options: string[];
            /** Position */
            position: number;
            /** Question Text */
            question_text: string;
        };
        /** QuestionsPage */
        QuestionsPage: {
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /** Questions */
            questions: components["schemas"]["QuestionOut"][];
            /** Title */
            title: string;
        };
        /** ReadAllOut */
        ReadAllOut: {
            /** Marked Read */
            marked_read: number;
        };
        /** ReapOut */
        ReapOut: {
            /** Recovered */
            recovered: {
                [key: string]: unknown;
            }[];
        };
        /** RedeemRequest */
        RedeemRequest: {
            /**
             * Consent Accepted
             * @default false
             */
            consent_accepted: boolean;
            /** Consent Version */
            consent_version?: string | null;
            /** Full Name */
            full_name: string;
            /** Guardian Name */
            guardian_name?: string | null;
            /** Guardian Phone */
            guardian_phone?: string | null;
            /** Parent Phone */
            parent_phone?: string | null;
            /** Phone */
            phone?: string | null;
            /** Relationship */
            relationship?: string | null;
            /**
             * Whatsapp Opt In
             * @default false
             */
            whatsapp_opt_in: boolean;
        };
        /** RefreshRequest */
        RefreshRequest: {
            /** Refresh Token */
            refresh_token?: string | null;
        };
        /** RegisterRequest */
        RegisterRequest: {
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name: string;
            /**
             * Is Super Admin
             * @default false
             */
            is_super_admin: boolean;
            /** Organization Id */
            organization_id?: string | null;
            /** Password */
            password: string;
            /** Phone */
            phone?: string | null;
            /** Role */
            role?: string | null;
        };
        /** RejectClaimIn */
        RejectClaimIn: {
            /** Reason */
            reason: string;
        };
        /** RejectInvoiceClaimRequest */
        RejectInvoiceClaimRequest: {
            /** Reason */
            reason: string;
        };
        /** RejectRequest */
        RejectRequest: {
            /** Reason */
            reason: string;
        };
        /** ReplaceDraftQuestionsRequest */
        ReplaceDraftQuestionsRequest: {
            /** Questions */
            questions: components["schemas"]["QuestionCreateRequest"][];
        };
        /** ReplaceQuestionsRequest */
        ReplaceQuestionsRequest: {
            /** Questions */
            questions: components["schemas"]["QuestionCreateRequest"][];
        };
        /** ReportExportJobOut */
        ReportExportJobOut: {
            /**
             * Job Id
             * Format: uuid
             */
            job_id: string;
            /** Status */
            status: string;
        };
        /** ReportGroupRow */
        ReportGroupRow: {
            /** Grade Level */
            grade_level: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
        };
        /** ResultUpdateRequest */
        ResultUpdateRequest: {
            /** Marks */
            marks: number | string;
        };
        /** RosterOut */
        RosterOut: {
            counts: components["schemas"]["app__routers__homework__RosterCountsOut"];
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string | null;
            /**
             * Homework Id
             * Format: uuid
             */
            homework_id: string;
            /** Students */
            students: components["schemas"]["app__routers__homework__RosterStudentOut"][];
        };
        /** RosterRow */
        RosterRow: {
            /** Absent */
            absent: number;
            /** Attendance Rate */
            attendance_rate: number | null;
            /** Attendance Total */
            attendance_total: number;
            /** Average Percentage */
            average_percentage: number | null;
            /** Exams Taken */
            exams_taken: number;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /** Late */
            late: number;
            /** Present */
            present: number;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** RosterScheduleOut */
        RosterScheduleOut: {
            /** End Time */
            end_time: string | null;
            /** Start Time */
            start_time: string;
            /** Weekday */
            weekday: number;
        };
        /** ScheduleIn */
        ScheduleIn: {
            /** End Time */
            end_time?: string | null;
            /** Start Time */
            start_time: string;
            /** Weekday */
            weekday: number;
        };
        /** ScheduleOut */
        ScheduleOut: {
            /** End Time */
            end_time: string | null;
            /** Start Time */
            start_time: string;
            /** Weekday */
            weekday: number;
        };
        /** ScheduledMessageCreateRequest */
        ScheduledMessageCreateRequest: {
            /** Body */
            body: string;
            /** Group Id */
            group_id?: string | null;
            /** Recipient Phone */
            recipient_phone?: string | null;
            /**
             * Send At
             * Format: date-time
             */
            send_at: string;
            /** Student Id */
            student_id?: string | null;
            /** Title */
            title: string;
        };
        /** ScheduledMessageOut */
        ScheduledMessageOut: {
            /** Body */
            body: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Created By
             * Format: uuid
             */
            created_by: string;
            /** Group Id */
            group_id: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Recipient Phone */
            recipient_phone: string | null;
            /**
             * Send At
             * Format: date-time
             */
            send_at: string;
            /** Sent At */
            sent_at: string | null;
            /** Status */
            status: string;
            /** Student Id */
            student_id: string | null;
            /** Surfaced At */
            surfaced_at: string | null;
            /** Title */
            title: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
            /** Wa Link */
            wa_link: string | null;
        };
        /** ScheduledMessageUpdateRequest */
        ScheduledMessageUpdateRequest: {
            /** Body */
            body?: string | null;
            /** Group Id */
            group_id?: string | null;
            /** Recipient Phone */
            recipient_phone?: string | null;
            /** Send At */
            send_at?: string | null;
            /** Title */
            title?: string | null;
        };
        /** SearchGroupOut */
        SearchGroupOut: {
            /** Grade Level */
            grade_level: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /** Schedules */
            schedules: components["schemas"]["SearchGroupScheduleOut"][];
            /** Student Count */
            student_count: number;
        };
        /** SearchGroupScheduleOut */
        SearchGroupScheduleOut: {
            /** End Time */
            end_time: string | null;
            /** Start Time */
            start_time: string;
            /** Weekday */
            weekday: number;
        };
        /** SearchOut */
        SearchOut: {
            /** Groups */
            groups: components["schemas"]["SearchGroupOut"][];
            /** Q */
            q: string;
            /** Students */
            students: components["schemas"]["SearchStudentOut"][];
        };
        /** SearchStudentOut */
        SearchStudentOut: {
            /** Code */
            code: string | null;
            /** Fee Status */
            fee_status: string;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Photo Url */
            photo_url: string | null;
        };
        /**
         * SessionOut
         * @description What login/refresh return now (Phase 17 Step 8, D-03): the
         *     tokens themselves travel ONLY in httpOnly cookies and NEVER
         *     appear in a JSON body — a response body is readable by any
         *     JavaScript on the page, a httpOnly cookie is not.
         */
        SessionOut: {
            /** Challenge Token */
            challenge_token?: string | null;
            /** Expires In */
            expires_in: number;
            /**
             * Status
             * @default ok
             */
            status: string;
        };
        /** SpeakingReviewRequest */
        SpeakingReviewRequest: {
            /** Feedback */
            feedback?: string | null;
        };
        /** SpeakingSubmissionOut */
        SpeakingSubmissionOut: {
            /** Content */
            content: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Feedback */
            feedback: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Reviewed At */
            reviewed_at: string | null;
            /** Reviewed By */
            reviewed_by: string | null;
            /**
             * Speaking Task Id
             * Format: uuid
             */
            speaking_task_id: string;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /** Task Title */
            task_title: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** SpeakingSubmissionPage */
        SpeakingSubmissionPage: {
            /** Items */
            items: components["schemas"]["SpeakingSubmissionOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** SpeakingSubmitRequest */
        SpeakingSubmitRequest: {
            /** Content */
            content: string;
        };
        /** SpeakingTaskCreateRequest */
        SpeakingTaskCreateRequest: {
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Instructions */
            instructions?: string | null;
            /** Time Limit Minutes */
            time_limit_minutes?: number | null;
            /** Title */
            title: string;
        };
        /** SpeakingTaskOut */
        SpeakingTaskOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Created By
             * Format: uuid
             */
            created_by: string;
            /**
             * Group Id
             * Format: uuid
             */
            group_id: string;
            /** Group Name */
            group_name: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Instructions */
            instructions: string | null;
            /** Is Active */
            is_active: boolean;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Time Limit Minutes */
            time_limit_minutes: number | null;
            /** Title */
            title: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** SpeakingTaskPage */
        SpeakingTaskPage: {
            /** Items */
            items: components["schemas"]["SpeakingTaskOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** StaffRecordRequest */
        StaffRecordRequest: {
            /**
             * Attested
             * @default false
             */
            attested: boolean;
            /** Consent Version */
            consent_version?: string | null;
            /** Guardian Name */
            guardian_name?: string | null;
            /** Guardian Phone */
            guardian_phone?: string | null;
            /** Relationship */
            relationship?: string | null;
            /**
             * Whatsapp Opt In
             * @default false
             */
            whatsapp_opt_in: boolean;
        };
        /** StarTeacherRow */
        StarTeacherRow: {
            /** Activity Score */
            activity_score: number;
            /** Attendance Marks */
            attendance_marks: number;
            /** Exams Created */
            exams_created: number;
            /** Homework Created */
            homework_created: number;
            /** Lessons Uploaded */
            lessons_uploaded: number;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Organization Name */
            organization_name: string;
            /** Teacher Name */
            teacher_name: string;
        };
        /** StatusCheckRequest */
        StatusCheckRequest: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Status Token */
            status_token: string;
        };
        /** StatusOut */
        StatusOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Login Email */
            login_email: string | null;
            /** Login Phone */
            login_phone?: string | null;
            /** Organization Name */
            organization_name: string | null;
            /** Organization Slug */
            organization_slug: string | null;
            /** Rejection Reason */
            rejection_reason: string | null;
            /** Reviewed At */
            reviewed_at: string | null;
            /** Status */
            status: string;
            /**
             * Submitted At
             * Format: date-time
             */
            submitted_at: string;
        };
        /** StudentCreateRequest */
        StudentCreateRequest: {
            /** Branch Id */
            branch_id?: string | null;
            /** Code */
            code?: string | null;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /** Group Id */
            group_id?: string | null;
            /** Notes */
            notes?: string | null;
            /** Parent Phone */
            parent_phone?: string | null;
            /**
             * Parent Whatsapp Opted In
             * @default false
             */
            parent_whatsapp_opted_in: boolean;
            /** Phone */
            phone?: string | null;
        };
        /** StudentFinanceSection */
        StudentFinanceSection: {
            /** Fees */
            fees: components["schemas"]["FeeOut"][];
            /** Total Fees */
            total_fees: number | null;
            /** Total Outstanding */
            total_outstanding: number | null;
            /** Total Paid */
            total_paid: number | null;
        };
        /** StudentLinkOut */
        StudentLinkOut: {
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** User Email */
            user_email?: string | null;
            /** User Full Name */
            user_full_name?: string | null;
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
        };
        /** StudentOut */
        StudentOut: {
            /** Archived At */
            archived_at?: string | null;
            /**
             * Branch Id
             * Format: uuid
             */
            branch_id: string;
            /** Code */
            code: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Fee Paid Piasters */
            fee_paid_piasters?: number | null;
            /** Fee Remaining Piasters */
            fee_remaining_piasters?: number | null;
            /** Fee Status */
            fee_status?: string | null;
            /** Fee Total Piasters */
            fee_total_piasters?: number | null;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Notes */
            notes: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Parent Phone */
            parent_phone: string | null;
            /** Parent Whatsapp Opted In */
            parent_whatsapp_opted_in: boolean;
            /** Phone */
            phone: string | null;
            /** Photo Url */
            photo_url?: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** StudentQrOut */
        StudentQrOut: {
            /** Code */
            code: string;
            /** Full Name */
            full_name: string;
            /** Payload */
            payload: string;
            /** Qr Svg */
            qr_svg: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** StudentReportOut */
        StudentReportOut: {
            attendance: components["schemas"]["AttendanceSummaryRow"];
            finance: components["schemas"]["StudentFinanceSection"] | null;
            grades: components["schemas"]["GradeSummaryRow"];
            /** Groups */
            groups: components["schemas"]["ReportGroupRow"][];
            /** Recent Attendance */
            recent_attendance: {
                [key: string]: unknown;
            }[];
            student: components["schemas"]["StudentOut"];
        };
        /** StudentResultOut */
        StudentResultOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Exam Date */
            exam_date: string | null;
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /** Exam Title */
            exam_title: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Marks */
            marks: number;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Percentage */
            percentage: number | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /** Total Marks */
            total_marks: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** StudentResultPage */
        StudentResultPage: {
            /** Items */
            items: components["schemas"]["StudentResultOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** StudentUpdateRequest */
        StudentUpdateRequest: {
            /** Branch Id */
            branch_id?: string | null;
            /** Code */
            code?: string | null;
            /** Full Name */
            full_name?: string | null;
            /** Grade Level */
            grade_level?: string | null;
            /** Notes */
            notes?: string | null;
            /** Parent Phone */
            parent_phone?: string | null;
            /** Parent Whatsapp Opted In */
            parent_whatsapp_opted_in?: boolean | null;
            /** Phone */
            phone?: string | null;
        };
        /** StudentsPage */
        StudentsPage: {
            /** Items */
            items: components["schemas"]["StudentOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** SubmissionCreateRequest */
        SubmissionCreateRequest: {
            /** Content */
            content: string;
        };
        /** SubmissionFileOut */
        SubmissionFileOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Mime Type */
            mime_type: string;
            /** Original Name */
            original_name: string | null;
            /** Size Bytes */
            size_bytes: number;
        };
        /** SubmissionGradeRequest */
        SubmissionGradeRequest: {
            /** Feedback */
            feedback?: string | null;
            /** Grade */
            grade: number | string;
        };
        /** SubmissionMarkRequest */
        SubmissionMarkRequest: {
            /** Feedback */
            feedback?: string | null;
            /** Mark */
            mark: string;
        };
        /** SubmissionOut */
        SubmissionOut: {
            /** Content */
            content: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Feedback */
            feedback: string | null;
            /**
             * File Available
             * @default false
             */
            file_available: boolean;
            /** File Mime Type */
            file_mime_type?: string | null;
            /** File Original Name */
            file_original_name?: string | null;
            /** File Size Bytes */
            file_size_bytes?: number | null;
            /**
             * Files
             * @default []
             */
            files: components["schemas"]["SubmissionFileOut"][];
            /** Grade */
            grade: number | null;
            /** Graded At */
            graded_at: string | null;
            /** Graded By */
            graded_by: string | null;
            /**
             * Homework Id
             * Format: uuid
             */
            homework_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Mark */
            mark?: string | null;
            /** Marked At */
            marked_at?: string | null;
            /** Marked By */
            marked_by?: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /**
             * State
             * @default missing
             */
            state: string;
            /** Status */
            status: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** SubmissionPage */
        SubmissionPage: {
            /** Items */
            items: components["schemas"]["SubmissionOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** SubmitApplicationOut */
        SubmitApplicationOut: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Status */
            status: string;
            /** Status Token */
            status_token: string;
        };
        /** SubmitApplicationRequest */
        SubmitApplicationRequest: {
            /** Area */
            area: string;
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name: string;
            /** Grades */
            grades: string[];
            /** Identity Note */
            identity_note: string;
            /** Org Name */
            org_name?: string | null;
            /** Password */
            password: string;
            /** Phone */
            phone: string;
            /**
             * Student Count
             * @default 0
             */
            student_count: number;
            /** Subject */
            subject: string;
            /** Website */
            website?: string | null;
        };
        /** SubmitOut */
        SubmitOut: {
            /** Correct Count */
            correct_count: number;
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /** Marks */
            marks: number;
            /** Percentage */
            percentage: number | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Total Marks */
            total_marks: number;
            /** Total Questions */
            total_questions: number;
        };
        /** SubmitRequest */
        SubmitRequest: {
            /** Answers */
            answers: components["schemas"]["AnswerSubmitRequest"][];
            /** Device Fingerprint */
            device_fingerprint?: string | null;
        };
        /** SubscriptionOut */
        SubscriptionOut: {
            /**
             * Cancel At Period End
             * @default false
             */
            cancel_at_period_end: boolean;
            /** Cancelled At */
            cancelled_at: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Current Period End */
            current_period_end: string | null;
            /** Current Period Start */
            current_period_start: string | null;
            /** Effective Status */
            effective_status: string;
            /**
             * @default {
             *       "custom_domain_enabled": false,
             *       "identity_level": "full",
             *       "priority_support": false,
             *       "reports_enabled": true
             *     }
             */
            entitlements: components["schemas"]["EntitlementsOut"];
            /** Grace Ends At */
            grace_ends_at?: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Plan Grade Level */
            plan_grade_level: string | null;
            /**
             * Plan Id
             * Format: uuid
             */
            plan_id: string;
            /** Plan Name */
            plan_name: string;
            /** Plan Slug */
            plan_slug: string;
            /** Provider */
            provider: string;
            /** Status */
            status: string;
            /** Trial Days Left */
            trial_days_left: number | null;
            /** Trial Ends At */
            trial_ends_at: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
            /** Usage */
            usage: {
                [key: string]: components["schemas"]["UsageOut"];
            };
        };
        /** SupportGrantRequest */
        SupportGrantRequest: {
            /** Duration Minutes */
            duration_minutes: number;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Reason */
            reason: string;
        };
        /** SupportRequest */
        SupportRequest: {
            /** Message */
            message: string;
            /** Subject */
            subject: string;
        };
        /** SupportRevokeRequest */
        SupportRevokeRequest: {
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Reason */
            reason?: string | null;
        };
        /** SupportStatusOut */
        SupportStatusOut: {
            /** Ends At */
            ends_at: string | null;
            /** Granted By */
            granted_by: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Support Active */
            support_active: boolean;
        };
        /** SuspendRequest */
        SuspendRequest: {
            /** Reason */
            reason: string;
        };
        /** SystemHealthOut */
        SystemHealthOut: {
            /** Database Ok */
            database_ok: boolean;
            /** Jobs */
            jobs: {
                [key: string]: unknown;
            };
            /** Recent Errors */
            recent_errors: {
                [key: string]: unknown;
            }[];
            /** Storage */
            storage: {
                [key: string]: unknown;
            };
        };
        /** TakeOut */
        TakeOut: {
            /**
             * Attempt Status
             * @default not_started
             */
            attempt_status: string;
            /** Deadline At */
            deadline_at?: string | null;
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /** Group Id */
            group_id: string | null;
            /** Group Name */
            group_name: string | null;
            /** Marks */
            marks: number | null;
            /** Percentage */
            percentage: number | null;
            /** Previous Answers */
            previous_answers: {
                [key: string]: number;
            };
            /** Questions */
            questions: components["schemas"]["TakeQuestionOut"][];
            /** Submitted */
            submitted: boolean;
            /** Submitted At */
            submitted_at?: string | null;
            /** Time Limit Minutes */
            time_limit_minutes?: number | null;
            /** Title */
            title: string;
            /** Total Marks */
            total_marks: number;
        };
        /**
         * TakeQuestionOut
         * @description One question on the student take view — no ``correct_option``
         *     field at all, so the answer can never leak through a null.
         */
        TakeQuestionOut: {
            /**
             * Exam Id
             * Format: uuid
             */
            exam_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Options */
            options: string[];
            /** Position */
            position: number;
            /** Question Text */
            question_text: string;
        };
        /** TicketCreateRequest */
        TicketCreateRequest: {
            /** Note */
            note?: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Subject */
            subject: string;
        };
        /** TicketOut */
        TicketOut: {
            /** Created At */
            created_at: unknown;
            /** Created By */
            created_by: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Message */
            message?: string | null;
            /** Note */
            note: string | null;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Organization Name */
            organization_name: string;
            /** Reply */
            reply?: string | null;
            /** Status */
            status: string;
            /** Subject */
            subject: string;
            /** Updated At */
            updated_at: unknown;
        };
        /** TicketUpdateRequest */
        TicketUpdateRequest: {
            /** Note */
            note?: string | null;
            /** Reply */
            reply?: string | null;
            /** Status */
            status?: string | null;
            /** Subject */
            subject?: string | null;
        };
        /** TicketsPage */
        TicketsPage: {
            /** Items */
            items: components["schemas"]["TicketOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** TotpCodeRequest */
        TotpCodeRequest: {
            /** Code */
            code: string;
        };
        /** TotpDisableRequest */
        TotpDisableRequest: {
            /** Code */
            code: string;
            /** Password */
            password: string;
        };
        /** TotpEnrollRequest */
        TotpEnrollRequest: {
            /** Password */
            password: string;
        };
        /** TotpLoginRequest */
        TotpLoginRequest: {
            /** Challenge Token */
            challenge_token: string;
            /** Code */
            code: string;
        };
        /** TransferOut */
        TransferOut: {
            /** Code */
            code: string | null;
            /**
             * Ended At
             * Format: date-time
             */
            ended_at: string;
            /**
             * Enrolled At
             * Format: date-time
             */
            enrolled_at: string;
            /**
             * From Group Id
             * Format: uuid
             */
            from_group_id: string;
            /** Full Name */
            full_name: string;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /**
             * To Group Id
             * Format: uuid
             */
            to_group_id: string;
        };
        /** TransferRequest */
        TransferRequest: {
            /** From Group Id */
            from_group_id?: string | null;
            /**
             * To Group Id
             * Format: uuid
             */
            to_group_id: string;
        };
        /** UnreadCountOut */
        UnreadCountOut: {
            /** Unread Count */
            unread_count: number;
        };
        /** UpdateIdentityRequest */
        UpdateIdentityRequest: {
            /** Accent Color */
            accent_color?: string | null;
            /** Custom Domain */
            custom_domain?: string | null;
            /** Is Brand Org */
            is_brand_org?: boolean | null;
            /** Landing Public */
            landing_public?: boolean | null;
            /** Login Theme */
            login_theme?: string | null;
            /** Logo Url */
            logo_url?: string | null;
            /** Primary Color */
            primary_color?: string | null;
            /** Public Links */
            public_links?: {
                [key: string]: unknown;
            } | null;
            /** Signature Name */
            signature_name?: string | null;
            /** Signature Url */
            signature_url?: string | null;
            /** Theme Preset */
            theme_preset?: string | null;
            /** Vodafone Cash Number */
            vodafone_cash_number?: string | null;
            /** Welcome Line */
            welcome_line?: string | null;
        };
        /** UpdateOrgPricingRequest */
        UpdateOrgPricingRequest: {
            /** Price Prep1 Piasters */
            price_prep1_piasters?: number | null;
            /** Price Prep2 Piasters */
            price_prep2_piasters?: number | null;
            /** Price Prep3 Piasters */
            price_prep3_piasters?: number | null;
        };
        /** UpdateOrganizationRequest */
        UpdateOrganizationRequest: {
            /** Address */
            address?: string | null;
            /** Name */
            name?: string | null;
            /** Phone */
            phone?: string | null;
            /** Settings */
            settings?: {
                [key: string]: unknown;
            } | null;
        };
        /** UsageOut */
        UsageOut: {
            /** Limit */
            limit: number | null;
            /** Used */
            used: number;
        };
        /** UserOut */
        UserOut: {
            /** Avatar Url */
            avatar_url?: string | null;
            /** Email */
            email?: string | null;
            /** Full Name */
            full_name: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Is Super Admin */
            is_super_admin: boolean;
            /** Phone */
            phone?: string | null;
        };
        /** ValidationError */
        ValidationError: {
            /** Context */
            ctx?: Record<string, never>;
            /** Input */
            input?: unknown;
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
        };
        /** VodafoneCashPayViewOut */
        VodafoneCashPayViewOut: {
            /** Amount Due Piasters */
            amount_due_piasters: number | null;
            /** Configured */
            configured: boolean;
            /** Due Date */
            due_date: string | null;
            /**
             * Fee Id
             * Format: uuid
             */
            fee_id: string;
            /**
             * Instapay Configured
             * @default false
             */
            instapay_configured: boolean;
            /** Instapay Handle */
            instapay_handle?: string | null;
            /** Instapay Link */
            instapay_link?: string | null;
            /**
             * Methods
             * @default []
             */
            methods: components["schemas"]["PaymentMethodOut"][];
            pending_claim: components["schemas"]["PaymentClaimOut"] | null;
            /** Status */
            status: string;
            /** Steps */
            steps: string[];
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Vodafone Cash Number */
            vodafone_cash_number: string | null;
        };
        /** VodafoneCashSettingsIn */
        VodafoneCashSettingsIn: {
            /** Vodafone Cash Number */
            vodafone_cash_number?: string | null;
        };
        /** VodafoneCashSettingsOut */
        VodafoneCashSettingsOut: {
            /** Configured */
            configured: boolean;
            /** Vodafone Cash Number */
            vodafone_cash_number: string | null;
        };
        /** WaiveFeeRequest */
        WaiveFeeRequest: {
            /** Amount */
            amount?: number | null;
            /** Reason */
            reason: string;
        };
        /** WarnOut */
        WarnOut: {
            /** Name */
            name: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Reason */
            reason: string;
            /** Warned At */
            warned_at: unknown;
        };
        /** WarnRequest */
        WarnRequest: {
            /** Reason */
            reason: string;
        };
        /** WatchProgressOut */
        WatchProgressOut: {
            /** Duration Seconds */
            duration_seconds: number | null;
            /** High Speed */
            high_speed: boolean;
            /**
             * Material Id
             * Format: uuid
             */
            material_id: string;
            /** Segments Count */
            segments_count: number;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string | null;
            /** Watch Pct */
            watch_pct: number | null;
            /** Watched Seconds */
            watched_seconds: number;
        };
        /** WatchSegmentIn */
        WatchSegmentIn: {
            /** End */
            end: number;
            /**
             * Playback Rate
             * @default 1
             */
            playback_rate: number;
            /** Start */
            start: number;
        };
        /** WatchSegmentsIn */
        WatchSegmentsIn: {
            /** Segments */
            segments: components["schemas"]["WatchSegmentIn"][];
        };
        /** WatchUrlOut */
        WatchUrlOut: {
            /** Expires In Seconds */
            expires_in_seconds: number;
            /** Mime Type */
            mime_type: string;
            /** Title */
            title: string;
            /** Watch Url */
            watch_url: string;
        };
        /** WeeklyTopStudentOut */
        WeeklyTopStudentOut: {
            /** Attendance Rate Pct */
            attendance_rate_pct: number;
            /** Average Percentage */
            average_percentage: number | null;
            /** Full Name */
            full_name: string | null;
            /** Sessions */
            sessions: number;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** WeeklyTrendOut */
        WeeklyTrendOut: {
            /** Top Students */
            top_students: components["schemas"]["WeeklyTopStudentOut"][];
            /** Weeks */
            weeks: components["schemas"]["WeeklyTrendWeekOut"][];
        };
        /** WeeklyTrendWeekOut */
        WeeklyTrendWeekOut: {
            /** Attendance Rate Pct */
            attendance_rate_pct: number | null;
            /** Collected Piasters */
            collected_piasters: number | null;
            /** Sessions */
            sessions: number;
            /**
             * Week End
             * Format: date
             */
            week_end: string;
            /**
             * Week Start
             * Format: date
             */
            week_start: string;
        };
        /** RosterCountsOut */
        app__routers__attendance__RosterCountsOut: {
            /** Absent */
            absent: number;
            /** Late */
            late: number;
            /** Marked */
            marked: number;
            /** Present */
            present: number;
            /** Remaining */
            remaining: number;
            /** Total */
            total: number;
        };
        /** RosterStudentOut */
        app__routers__attendance__RosterStudentOut: {
            /** Attendance Record Id */
            attendance_record_id: string | null;
            /** Code */
            code: string | null;
            /** Full Name */
            full_name: string;
            /** Grade Level */
            grade_level: string;
            /** Photo Url */
            photo_url: string | null;
            /** Status */
            status: string | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
        };
        /** SupportGrantOut */
        app__routers__auth__SupportGrantOut: {
            /** Ends At */
            ends_at: string;
            /**
             * Granted By
             * Format: uuid
             */
            granted_by: string;
            /**
             * Organization Id
             * Format: uuid
             */
            organization_id: string;
            /** Starts At */
            starts_at: string;
        };
        /** RosterCountsOut */
        app__routers__homework__RosterCountsOut: {
            /** Fail */
            fail: number;
            /** Missing */
            missing: number;
            /** Pass */
            pass: number;
            /** Submitted Pending */
            submitted_pending: number;
            /** Total */
            total: number;
        };
        /** RosterStudentOut */
        app__routers__homework__RosterStudentOut: {
            /** Parent Phone */
            parent_phone: string | null;
            /** State */
            state: string;
            /** Student Code */
            student_code: string | null;
            /**
             * Student Id
             * Format: uuid
             */
            student_id: string;
            /** Student Name */
            student_name: string;
            submission: components["schemas"]["SubmissionOut"] | null;
        };
        /** AuditLogPage */
        app__routers__platform_admin__AuditLogPage: {
            /** Items */
            items: components["schemas"]["AuditLogRow"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
        /** SupportGrantOut */
        app__routers__platform_admin__SupportGrantOut: {
            /** Ends At */
            ends_at: string | null;
            /** Granted By */
            granted_by: string | null;
            /** Granted By Name */
            granted_by_name: string;
            /** Organization Id */
            organization_id: string | null;
            /** Organization Name */
            organization_name: string;
            /** Reason */
            reason: string;
            /** Starts At */
            starts_at: string | null;
        };
        /** AuditLogPage */
        app__routers__reports__AuditLogPage: {
            /** Items */
            items: components["schemas"]["AuditLogOut"][];
            /** Page */
            page: number;
            /** Per Page */
            per_page: number;
            /** Total */
            total: number;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    active_announcements_api_v1_announcements_active_get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnouncementOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_attendance_api_v1_attendance_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                student_id?: string | null;
                session_date?: string | null;
                date_from?: string | null;
                date_to?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendancePage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    record_attendance_api_v1_attendance_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttendanceRecordRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendanceOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    attendance_roster_api_v1_attendance_roster_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id: string;
                session_date?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendanceRosterOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    scan_attendance_api_v1_attendance_scan_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttendanceScanRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendanceScanOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    attendance_summary_api_v1_attendance_summary_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                student_id?: string | null;
                date_from?: string | null;
                date_to?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendanceSummaryPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_attendance_api_v1_attendance__record_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                record_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendanceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_attendance_api_v1_attendance__record_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                record_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttendanceUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttendanceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    audit_logs_api_v1_audit_logs_get: {
        parameters: {
            query: {
                organization_id: string;
                action?: string | null;
                actor_user_id?: string | null;
                target_type?: string | null;
                date_from?: string | null;
                date_to?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["app__routers__reports__AuditLogPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    totp_confirm_api_v1_auth_2fa_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TotpCodeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    totp_disable_api_v1_auth_2fa_disable_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TotpDisableRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    totp_enroll_api_v1_auth_2fa_enroll_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TotpEnrollRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    totp_status_api_v1_auth_2fa_status_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    change_password_api_v1_auth_change_password_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePasswordRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    csrf_token_api_v1_auth_csrf_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    login_api_v1_auth_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    login_totp_api_v1_auth_login_totp_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TotpLoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    logout_api_v1_auth_logout_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["RefreshRequest"] | null;
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    me_api_v1_auth_me_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeOut"];
                };
            };
        };
    };
    get_my_avatar_api_v1_auth_me_avatar_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    upload_my_avatar_api_v1_auth_me_avatar_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_my_avatar_api_v1_auth_me_avatar_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_my_avatar_api_v1_auth_me_avatar_delete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    otp_account_activation_confirm_api_v1_auth_otp_account_activation_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OtpActivationConfirm"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    otp_account_activation_request_api_v1_auth_otp_account_activation_request_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OtpRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    otp_password_reset_confirm_api_v1_auth_otp_password_reset_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OtpPasswordResetConfirm"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    otp_password_reset_request_api_v1_auth_otp_password_reset_request_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OtpRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    password_reset_confirm_api_v1_auth_password_reset_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordResetConfirm"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    password_reset_request_api_v1_auth_password_reset_request_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordResetRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    refresh_api_v1_auth_refresh_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["RefreshRequest"] | null;
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    register_api_v1_auth_register_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    support_grant_api_v1_auth_support_grant_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupportGrantRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["app__routers__auth__SupportGrantOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    support_revoke_api_v1_auth_support_revoke_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupportRevokeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    support_status_api_v1_auth_support_status_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportStatusOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    whatsapp_otp_status_api_v1_auth_whatsapp_otp_status_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    list_exams_api_v1_exams_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                kind?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_exam_api_v1_exams_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExamCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    grades_summary_api_v1_exams_summary_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                student_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GradeSummaryPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_exam_api_v1_exams__exam_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_exam_api_v1_exams__exam_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExamUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cheating_flags_api_v1_exams__exam_id__cheating_flags_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_exam_questions_api_v1_exams__exam_id__questions_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuestionsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    replace_exam_questions_api_v1_exams__exam_id__questions_put: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceQuestionsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuestionsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_results_api_v1_exams__exam_id__results_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamResultPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    record_results_api_v1_exams__exam_id__results_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BulkResultsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamResultOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_result_api_v1_exams__exam_id__results__student_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResultUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamResultOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_exam_status_api_v1_exams__exam_id__status_patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExamStatusRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_exam_api_v1_exams__exam_id__submit_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmitOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_exam_take_api_v1_exams__exam_id__take_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TakeOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_fees_api_v1_fees_get: {
        parameters: {
            query: {
                organization_id: string;
                student_id?: string | null;
                status?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeePage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_fee_api_v1_fees_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeeCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeeOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    bulk_create_fees_api_v1_fees_bulk_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BulkFeeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_fee_api_v1_fees__fee_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeeOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_fee_api_v1_fees__fee_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeeUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeeOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    checkout_online_api_v1_fees__fee_id__checkout_online_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CheckoutOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_payment_claim_api_v1_fees__fee_id__payment_claims_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_submit_payment_claim_api_v1_fees__fee_id__payment_claims_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentClaimOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    fee_payment_methods_api_v1_fees__fee_id__payment_methods_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeePaymentMethodsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_payments_api_v1_fees__fee_id__payments_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    record_payment_api_v1_fees__fee_id__payments_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PaymentCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    fee_receipt_api_v1_fees__fee_id__receipt_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeeReceiptOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    vodafone_cash_pay_view_api_v1_fees__fee_id__vodafone_cash_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VodafoneCashPayViewOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_vodafone_cash_claim_api_v1_fees__fee_id__vodafone_cash_claims_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_submit_vodafone_cash_claim_api_v1_fees__fee_id__vodafone_cash_claims_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentClaimOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    waive_fee_api_v1_fees__fee_id__waive_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                fee_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WaiveFeeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    arrears_api_v1_finance_arrears_get: {
        parameters: {
            query: {
                organization_id: string;
                sort?: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArrearsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    collection_history_api_v1_finance_collection_history_get: {
        parameters: {
            query: {
                organization_id: string;
                student_id?: string | null;
                group_id?: string | null;
                method?: string | null;
                status?: string | null;
                date_from?: string | null;
                date_to?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CollectionHistoryOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    monthly_summary_api_v1_finance_monthly_summary_get: {
        parameters: {
            query: {
                organization_id: string;
                year?: number | null;
                month?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MonthlySummaryOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_payment_claims_api_v1_finance_payment_claims_get: {
        parameters: {
            query: {
                organization_id: string;
                status?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentClaimOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    confirm_payment_claim_api_v1_finance_payment_claims__claim_id__confirm_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                claim_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentClaimOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    reject_payment_claim_api_v1_finance_payment_claims__claim_id__reject_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                claim_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RejectClaimIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentClaimOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    payment_claim_screenshot_api_v1_finance_payment_claims__claim_id__screenshot_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                claim_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_groups_api_v1_groups_get: {
        parameters: {
            query: {
                organization_id: string;
                q?: string | null;
                grade_level?: string | null;
                teacher_user_id?: string | null;
                branch_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_group_api_v1_groups_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GroupCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_group_api_v1_groups__group_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_group_api_v1_groups__group_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["GroupDeleteRequest"] | null;
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_group_api_v1_groups__group_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GroupUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_enrollments_api_v1_groups__group_id__enrollments_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrollmentOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    add_enrollment_api_v1_groups__group_id__enrollments_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EnrollmentCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrollmentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    bulk_add_enrollments_api_v1_groups__group_id__enrollments_bulk_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BulkEnrollmentsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BulkEnrollmentsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_enrollment_api_v1_groups__group_id__enrollments__student_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    group_summary_api_v1_groups__group_id__summary_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupSummaryOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_homework_api_v1_homework_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                month?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeworkPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_homework_api_v1_homework_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["HomeworkCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeworkOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_homework_months_api_v1_homework_months_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeworkMonthOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    close_homework_month_api_v1_homework_months_close_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["HomeworkMonthCloseRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeworkMonthOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_homework_api_v1_homework__homework_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeworkOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_homework_api_v1_homework__homework_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_homework_api_v1_homework__homework_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["HomeworkUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeworkOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    homework_roster_api_v1_homework__homework_id__roster_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RosterOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_submissions_api_v1_homework__homework_id__submissions_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_homework_api_v1_homework__homework_id__submissions_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmissionCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_homework_file_api_v1_homework__homework_id__submissions_file_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_submit_homework_file_api_v1_homework__homework_id__submissions_file_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_submission_file_api_v1_homework__homework_id__submissions_files__file_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
                file_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    grade_submission_api_v1_homework__homework_id__submissions__student_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmissionGradeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    download_submission_file_api_v1_homework__homework_id__submissions__student_id__file_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    download_submission_file_by_id_api_v1_homework__homework_id__submissions__student_id__files__file_id__get: {
        parameters: {
            query: {
                download?: boolean;
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
                student_id: string;
                file_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mark_submission_api_v1_homework__homework_id__submissions__student_id__mark_patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmissionMarkRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    notify_parent_api_v1_homework__homework_id__submissions__student_id__notify_parent_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                homework_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotifyParentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    public_invite_api_v1_invites__token__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    redeem_invite_api_v1_invites__token__redeem_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RedeemRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_jobs_api_v1_jobs_get: {
        parameters: {
            query: {
                organization_id: string;
                /** @description Filter by status: queued, running, succeeded, failed. */
                status?: string | null;
                page?: number;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    reap_jobs_api_v1_jobs_reap_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReapOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_job_api_v1_jobs__job_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                job_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_leaderboard_api_v1_leaderboard_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                days?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LeaderboardOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_settings_api_v1_leaderboard_settings_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LeaderboardSettingsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_settings_api_v1_leaderboard_settings_patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LeaderboardSettingsUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LeaderboardSettingsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_materials_api_v1_learning_materials_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MaterialsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_material_link_api_v1_learning_materials_link_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MaterialLinkCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MaterialOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_material_api_v1_learning_materials_upload_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_material_api_v1_learning_materials_upload_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MaterialOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_material_api_v1_learning_materials__material_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                material_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MaterialOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_material_api_v1_learning_materials__material_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                material_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_material_api_v1_learning_materials__material_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                material_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MaterialUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MaterialOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    watch_material_api_v1_learning_materials__material_id__watch_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                material_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WatchUrlOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_watch_progress_api_v1_learning_materials__material_id__watch_progress_get: {
        parameters: {
            query: {
                organization_id: string;
                student_id?: string | null;
            };
            header?: never;
            path: {
                material_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WatchProgressOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    report_watch_segments_api_v1_learning_materials__material_id__watch_segments_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                material_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WatchSegmentsIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WatchProgressOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    my_children_api_v1_me_children_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    my_consents_api_v1_me_consents_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    grant_my_consent_api_v1_me_consents_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ParentGrantRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    withdraw_my_consent_api_v1_me_consents__consent_id__withdraw_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                consent_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_my_notification_preference_api_v1_me_notification_preferences_get: {
        parameters: {
            query: {
                organization_id: string;
                channel?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PreferenceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_my_notification_preference_api_v1_me_notification_preferences_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PreferenceIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PreferenceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    my_student_api_v1_me_student_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_notifications_api_v1_notifications_get: {
        parameters: {
            query: {
                organization_id: string;
                unread_only?: boolean;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mark_all_read_api_v1_notifications_read_all_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadAllOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    unread_count_api_v1_notifications_unread_count_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnreadCountOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mark_read_api_v1_notifications__notification_id__read_patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                notification_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    org_export_api_v1_org_export_xlsx_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_organization_api_v1_organizations_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrganizationRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_organization_api_v1_organizations__organization_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_organization_api_v1_organizations__organization_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateOrganizationRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_branches_api_v1_organizations__organization_id__branches_get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchesPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_branch_api_v1_organizations__organization_id__branches_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BranchCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_branch_api_v1_organizations__organization_id__branches__branch_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                branch_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    deactivate_branch_api_v1_organizations__organization_id__branches__branch_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                branch_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_branch_api_v1_organizations__organization_id__branches__branch_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                branch_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BranchUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_identity_api_v1_organizations__organization_id__identity_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateIdentityRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrganizationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_logo_api_v1_organizations__organization_id__logo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_logo_api_v1_organizations__organization_id__logo_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LogoUploadOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_members_api_v1_organizations__organization_id__members_get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MembersPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    add_member_api_v1_organizations__organization_id__members_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddMemberRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_member_api_v1_organizations__organization_id__members__user_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    change_member_role_api_v1_organizations__organization_id__members__user_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangeRoleRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    change_member_job_api_v1_organizations__organization_id__members__user_id__job_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                user_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangeJobRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    issue_member_password_reset_link_api_v1_organizations__organization_id__members__user_id__password_reset_link_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberPasswordResetOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_payment_methods_settings_api_v1_organizations__organization_id__payment_methods_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentMethodsSettingsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_payment_methods_settings_api_v1_organizations__organization_id__payment_methods_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PaymentMethodsSettingsIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentMethodsSettingsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_org_pricing_api_v1_organizations__organization_id__pricing_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrgPricingOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_org_pricing_api_v1_organizations__organization_id__pricing_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateOrgPricingRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrgPricingOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_signature_api_v1_organizations__organization_id__signature_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_signature_api_v1_organizations__organization_id__signature_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LogoUploadOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_org_subscription_api_v1_organizations__organization_id__subscription_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubscriptionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_org_subscription_api_v1_organizations__organization_id__subscription_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelSubscriptionRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubscriptionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_org_invoices_api_v1_organizations__organization_id__subscription_invoices_get: {
        parameters: {
            query?: {
                status?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoicePage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_org_invoice_api_v1_organizations__organization_id__subscription_invoices_post: {
        parameters: {
            query?: never;
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvoiceRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_org_invoice_api_v1_organizations__organization_id__subscription_invoices__invoice_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    checkout_org_invoice_api_v1_organizations__organization_id__subscription_invoices__invoice_id__checkout_online_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceCheckoutOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_invoice_payment_claim_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_submit_invoice_payment_claim_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    invoice_payment_methods_api_v1_organizations__organization_id__subscription_invoices__invoice_id__payment_methods_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoicePaymentMethodsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_org_plan_catalogue_api_v1_organizations__organization_id__subscription_plans_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CataloguePlanOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_vodafone_cash_settings_api_v1_organizations__organization_id__vodafone_cash_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VodafoneCashSettingsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_vodafone_cash_number_api_v1_organizations__organization_id__vodafone_cash_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VodafoneCashSettingsIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VodafoneCashSettingsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_whatsapp_config_api_v1_organizations__organization_id__whatsapp_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_whatsapp_addon_api_v1_organizations__organization_id__whatsapp_addon_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    purchase_whatsapp_addon_api_v1_organizations__organization_id__whatsapp_addon_purchase_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    connect_whatsapp_embedded_signup_api_v1_organizations__organization_id__whatsapp_connect_embedded_signup_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EmbeddedSignupRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    connect_whatsapp_manual_api_v1_organizations__organization_id__whatsapp_connect_manual_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ManualConnectRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    disconnect_whatsapp_api_v1_organizations__organization_id__whatsapp_disconnect_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_whatsapp_templates_api_v1_organizations__organization_id__whatsapp_templates_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    test_whatsapp_status_api_v1_organizations__organization_id__whatsapp_test_status_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    paymob_webhook_api_v1_payments_webhooks_paymob_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    abuse_flags_api_v1_platform_abuse_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AbuseOut"];
                };
            };
        };
    };
    list_announcements_api_v1_platform_announcements_get: {
        parameters: {
            query?: {
                include_inactive?: boolean;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnouncementOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_announcement_api_v1_platform_announcements_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnnouncementCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnouncementOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_announcement_api_v1_platform_announcements__announcement_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                announcement_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnnouncementUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnouncementOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    platform_audit_logs_api_v1_platform_audit_logs_get: {
        parameters: {
            query?: {
                organization_id?: string | null;
                action?: string | null;
                actor_user_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["app__routers__platform_admin__AuditLogPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    billing_sweep_api_v1_platform_billing_sweep_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    churn_prediction_api_v1_platform_churn_get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ChurnRow"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    money_overview_api_v1_platform_money_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MoneyOverviewOut"];
                };
            };
        };
    };
    onboarding_funnel_api_v1_platform_onboarding_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FunnelOut"];
                };
            };
        };
    };
    org_health_api_v1_platform_org_health_get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrgHealthRow"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_platform_organizations_api_v1_platform_organizations_get: {
        parameters: {
            query?: {
                status?: string | null;
                q?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformOrgsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_org_pricing_api_v1_platform_organizations__organization_id__pricing_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_org_pricing_api_v1_platform_organizations__organization_id__pricing_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrgPricingSetRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_platform_subscription_api_v1_platform_organizations__organization_id__subscription_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubscriptionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    change_platform_subscription_api_v1_platform_organizations__organization_id__subscription_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangeSubscriptionRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubscriptionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_platform_invoices_api_v1_platform_organizations__organization_id__subscription_invoices_get: {
        parameters: {
            query?: {
                status?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoicePage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_platform_invoice_api_v1_platform_organizations__organization_id__subscription_invoices_post: {
        parameters: {
            query?: never;
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvoiceRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    pay_invoice_manual_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__pay_manual_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ManualPayRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    confirm_invoice_payment_claim_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_confirm_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    reject_invoice_payment_claim_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_reject_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RejectInvoiceClaimRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    invoice_payment_claim_screenshot_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__payment_claim_screenshot_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    void_platform_invoice_api_v1_platform_organizations__organization_id__subscription_invoices__invoice_id__void_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
                invoice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvoiceOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    suspend_organization_api_v1_platform_organizations__organization_id__suspend_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SuspendRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    warn_organization_api_v1_platform_organizations__organization_id__warn_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                organization_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WarnRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WarnOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    platform_payment_config_api_v1_platform_payment_config_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentConfigOut"];
                };
            };
        };
    };
    list_plans_api_v1_platform_plans_get: {
        parameters: {
            query?: {
                include_inactive?: boolean;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_plan_api_v1_platform_plans_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlanCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_plan_api_v1_platform_plans__plan_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                plan_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlanUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlanOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    star_teachers_api_v1_platform_star_teachers_get: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StarTeacherRow"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    platform_stats_api_v1_platform_stats_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformStatsOut"];
                };
            };
        };
    };
    pending_subscription_invoice_claims_api_v1_platform_subscription_invoice_claims_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingInvoiceClaimOut"][];
                };
            };
        };
    };
    list_support_grants_api_v1_platform_support_grants_get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["app__routers__platform_admin__SupportGrantOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_support_tickets_api_v1_platform_support_tickets_get: {
        parameters: {
            query?: {
                status?: string | null;
                organization_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TicketsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_support_ticket_api_v1_platform_support_tickets_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TicketCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TicketOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_support_ticket_api_v1_platform_support_tickets__ticket_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                ticket_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TicketUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TicketOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    system_health_api_v1_platform_system_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SystemHealthOut"];
                };
            };
        };
    };
    list_applications_api_v1_platform_trial_applications_get: {
        parameters: {
            query?: {
                status?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApplicationsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    approve_application_api_v1_platform_trial_applications__application_id__approve_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                application_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ApproveRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApplicationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    reject_application_api_v1_platform_trial_applications__application_id__reject_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                application_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RejectRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApplicationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    public_org_api_v1_public_orgs__slug__get: {
        parameters: {
            query?: {
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicOrgOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    login_identity_api_v1_public_orgs__slug__login_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginIdentityOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    org_logo_api_v1_public_orgs__slug__logo_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    org_signature_api_v1_public_orgs__slug__signature_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    at_risk_api_v1_reports_at_risk_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AtRiskStudentOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    attention_api_v1_reports_attention_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttentionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    compare_groups_api_v1_reports_groups_compare_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupCompareRowOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    group_report_api_v1_reports_groups__group_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GroupReportOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_group_report_api_v1_reports_groups__group_id__export_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportExportJobOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    student_report_api_v1_reports_students__student_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentReportOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    weekly_trend_api_v1_reports_weekly_trend_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WeeklyTrendOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_drafts_api_v1_revision_quizzes_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_draft_api_v1_revision_quizzes_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DraftCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_draft_api_v1_revision_quizzes__draft_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                draft_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftDetailOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_draft_api_v1_revision_quizzes__draft_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                draft_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_draft_api_v1_revision_quizzes__draft_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                draft_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DraftUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    generate_draft_api_v1_revision_quizzes__draft_id__generate_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                draft_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    publish_draft_api_v1_revision_quizzes__draft_id__publish_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                draft_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExamOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    replace_draft_questions_api_v1_revision_quizzes__draft_id__questions_put: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                draft_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceDraftQuestionsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftDetailOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_scheduled_messages_api_v1_scheduled_messages_get: {
        parameters: {
            query: {
                organization_id: string;
                status?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScheduledMessageOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_scheduled_message_api_v1_scheduled_messages_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScheduledMessageCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScheduledMessageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_scheduled_message_api_v1_scheduled_messages__message_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                message_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScheduledMessageUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScheduledMessageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_scheduled_message_api_v1_scheduled_messages__message_id__cancel_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                message_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScheduledMessageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mark_scheduled_message_sent_api_v1_scheduled_messages__message_id__mark_sent_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                message_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScheduledMessageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    global_search_api_v1_search_get: {
        parameters: {
            query: {
                organization_id: string;
                q?: string | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    activity_api_v1_smart_activity_get: {
        parameters: {
            query: {
                organization_id: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    calendar_api_v1_smart_calendar_get: {
        parameters: {
            query: {
                year: number;
                month: number;
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_delegations_api_v1_smart_delegations_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_delegation_api_v1_smart_delegations_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DelegationRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    revoke_delegation_api_v1_smart_delegations__delegation_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                delegation_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    push_status_api_v1_smart_push_status_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    push_subscribe_api_v1_smart_push_subscribe_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PushSubscribeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    push_unsubscribe_api_v1_smart_push_subscribe_delete: {
        parameters: {
            query: {
                endpoint: string;
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    my_support_api_v1_smart_support_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_support_api_v1_smart_support_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupportRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    today_api_v1_smart_today_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_voice_api_v1_smart_voice_feedback_get: {
        parameters: {
            query: {
                organization_id: string;
                homework_submission_id?: string | null;
                speaking_submission_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_voice_api_v1_smart_voice_feedback_post: {
        parameters: {
            query: {
                organization_id: string;
                homework_submission_id?: string | null;
                speaking_submission_id?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_create_voice_api_v1_smart_voice_feedback_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    voice_audio_api_v1_smart_voice_feedback__voice_id__audio_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                voice_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_tasks_api_v1_speaking_tasks_get: {
        parameters: {
            query: {
                organization_id: string;
                group_id?: string | null;
                active_only?: boolean;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeakingTaskPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_task_api_v1_speaking_tasks_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SpeakingTaskCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeakingTaskOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_task_api_v1_speaking_tasks__task_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                task_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeakingTaskOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_submissions_api_v1_speaking_tasks__task_id__submissions_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                task_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeakingSubmissionPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_task_api_v1_speaking_tasks__task_id__submissions_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                task_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SpeakingSubmitRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeakingSubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    review_submission_api_v1_speaking_tasks__task_id__submissions__student_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                task_id: string;
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SpeakingReviewRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeakingSubmissionOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    stream_video_api_v1_stream__token__get: {
        parameters: {
            query?: never;
            header?: {
                Range?: string | null;
            };
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_students_api_v1_students_get: {
        parameters: {
            query: {
                organization_id: string;
                q?: string | null;
                grade_level?: string | null;
                group_id?: string | null;
                branch_id?: string | null;
                fee_status?: string | null;
                include_archived?: boolean;
                archived_only?: boolean;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentsPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_student_api_v1_students_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StudentCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    bulk_students_api_v1_students_bulk_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BulkStudentsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BulkStudentsOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    import_contacts_api_v1_students_contacts_import_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ContactsImportRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    preview_contacts_api_v1_students_contacts_preview_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ContactsPreviewRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_students_api_v1_students_export_get: {
        parameters: {
            query: {
                organization_id: string;
                q?: string | null;
                grade_level?: string | null;
                group_id?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    import_students_api_v1_students_import_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_import_students_api_v1_students_import_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ImportResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    import_students_async_api_v1_students_import_async_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_import_students_async_api_v1_students_import_async_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ImportJobOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_student_api_v1_students__student_id__get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_student_api_v1_students__student_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_student_api_v1_students__student_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StudentUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    archive_student_api_v1_students__student_id__archive_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    student_consents_api_v1_students__student_id__consents_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    record_student_consent_api_v1_students__student_id__consents_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StaffRecordRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    withdraw_student_consent_api_v1_students__student_id__consents__consent_id__withdraw_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
                consent_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_guardians_api_v1_students__student_id__guardians_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GuardianOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    link_guardian_api_v1_students__student_id__guardians_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkGuardianRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GuardianOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    unlink_guardian_api_v1_students__student_id__guardians__parent_user_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
                parent_user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_student_photo_api_v1_students__student_id__photo_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_student_photo_api_v1_students__student_id__photo_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_student_photo_api_v1_students__student_id__photo_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_student_photo_api_v1_students__student_id__photo_delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_student_qr_api_v1_students__student_id__qr_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentQrOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_student_results_api_v1_students__student_id__results_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentResultPage"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_student_link_api_v1_students__student_id__student_link_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentLinkOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    link_student_user_api_v1_students__student_id__student_link_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkStudentUserRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentLinkOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    unlink_student_user_api_v1_students__student_id__student_link__linked_user_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
                linked_user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    transfer_student_api_v1_students__student_id__transfer_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TransferRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    unarchive_student_api_v1_students__student_id__unarchive_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StudentOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    duplicate_exam_api_v1_teacher_exams__exam_id__duplicate_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                exam_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DuplicateExamRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    duplicate_group_api_v1_teacher_groups__group_id__duplicate_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DuplicateGroupRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    print_sheet_api_v1_teacher_groups__group_id__print_sheet_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                group_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    teacher_hub_api_v1_teacher_hub_get: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_invites_api_v1_teacher_invites_get: {
        parameters: {
            query: {
                organization_id: string;
                student_id?: string | null;
                group_id?: string | null;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_invite_api_v1_teacher_invites_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InviteCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    revoke_invite_api_v1_teacher_invites__invite_id__revoke_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                invite_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_note_api_v1_teacher_notes__note_id__delete: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_note_api_v1_teacher_notes__note_id__patch: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoteUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    student_file_api_v1_teacher_students__student_id__file_get: {
        parameters: {
            query: {
                organization_id: string;
                attendance_limit?: number;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_notes_api_v1_teacher_students__student_id__notes_get: {
        parameters: {
            query: {
                organization_id: string;
                page?: number;
                per_page?: number;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_note_api_v1_teacher_students__student_id__notes_post: {
        parameters: {
            query: {
                organization_id: string;
            };
            header?: never;
            path: {
                student_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoteCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    submit_application_api_v1_trial_applications_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitApplicationRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmitApplicationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    check_status_api_v1_trial_applications_status_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StatusCheckRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StatusOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    whatsapp_webhook_verify_api_v1_whatsapp_webhook_get: {
        parameters: {
            query?: {
                "hub.mode"?: string | null;
                "hub.verify_token"?: string | null;
                "hub.challenge"?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    whatsapp_webhook_callback_api_v1_whatsapp_webhook_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    health_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    health_db_health_db_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
}
