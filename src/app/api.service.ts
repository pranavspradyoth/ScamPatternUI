import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: { code: string; message: string; details?: ApiValidationDetail[] };
}

export interface ApiValidationDetail {
  field: string;
  message: string;
  code: string;
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface User {
  id: string;
  email: string;
  role: 'USER' | 'MODERATOR' | 'ANALYST' | 'ADMIN';
  profile?: { display_name?: string; preferred_language?: string; region?: string };
  notification_preferences?: AlertPreferences;
}

export interface Analysis {
  classification?: { is_scam?: boolean; category?: string; confidence?: number };
  category?: string;
  tactics?: string[];
  entities?: Array<{ type?: string; value?: string; normalized_value?: string }>;
  requested_action?: string | null;
  summary?: string;
  model_metadata?: { provider?: string; model?: string };
}

export interface Report {
  id?: string;
  report_code: string;
  submission_type?: string;
  channel?: string;
  sanitized_content?: string;
  description?: string | null;
  language?: string | null;
  processing_status?: string;
  moderation_status?: string;
  created_at?: string;
  analysis?: Analysis;
}

export interface ScamPattern {
  id?: string;
  pattern_code: string;
  title: string;
  description?: string;
  category?: string;
  tactics?: string[];
  report_count?: number;
  unique_reporter_count?: number;
  confidence_score?: number;
  verification_status?: string;
  activity_status?: string;
  last_seen?: string;
}

export interface Alert {
  id: string;
  title?: string;
  message?: string;
  alert_type?: string;
  created_at?: string;
  read_at?: string | null;
}

export interface AlertPreferences {
  email_enabled: boolean;
  in_app_enabled: boolean;
  categories: string[];
  regions: string[];
}

export interface ModerationItem {
  id?: string;
  report_code: string;
  sanitized_content?: string;
  channel?: string;
  created_at?: string;
  moderation_status?: string;
  analysis?: Analysis;
}

export interface ModerationFeedback {
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  status: string;
  created_at?: string;
}

export interface CheckResult {
  classification: string;
  detection: Analysis;
  matching_patterns: Array<{
    pattern_id: string;
    title: string;
    verification_status: string;
    matched_indicator_type?: string;
  }>;
  recommendations: string[];
  disclaimer: string;
}

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details: ApiValidationDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/v1';
  private accessToken: string | null = null;
  private csrfToken: string | null = null;

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  get hasSession(): boolean {
    return this.accessToken !== null;
  }

  refreshSession(): Observable<{ access_token: string }> {
    return this.send<{ access_token: string }>('POST', '/auth/refresh', {}, false, true).pipe(
      map((data) => {
        this.accessToken = data.access_token;
        return data;
      }),
    );
  }

  register(payload: { email: string; password: string; display_name: string }): Observable<{ email_verification_required: boolean }> {
    return this.send('POST', '/auth/register', payload, false);
  }

  verifyEmail(token: string): Observable<unknown> {
    return this.send('POST', '/auth/verify-email', { token }, false);
  }

  forgotPassword(email: string): Observable<unknown> {
    return this.send('POST', '/auth/forgot-password', { email }, false);
  }

  resetPassword(token: string, password: string): Observable<unknown> {
    return this.send('POST', '/auth/reset-password', { token, password }, false);
  }

  login(email: string, password: string): Observable<{ access_token: string; user: { id: string; role: User['role'] } }> {
    return this.send<{ access_token: string; user: { id: string; role: User['role'] } }>(
      'POST',
      '/auth/login',
      { email, password },
      false,
      true,
    ).pipe(map((data) => {
      this.accessToken = data.access_token;
      this.readCsrfCookie();
      return data;
    }));
  }

  logout(): Observable<unknown> {
    return this.send('POST', '/auth/logout', {}, true, true).pipe(
      map((data) => {
        this.accessToken = null;
        this.csrfToken = null;
        return data;
      }),
    );
  }

  currentUser(): Observable<User> {
    return this.send<User>('GET', '/users/me');
  }

  updateProfile(payload: Record<string, string>): Observable<{ profile: User['profile'] }> {
    return this.send('PATCH', '/users/me', payload);
  }

  deleteAccount(): Observable<unknown> {
    return this.send('DELETE', '/users/me');
  }

  checkContent(input_type: string, content: string): Observable<CheckResult> {
    return this.send('POST', '/intelligence/check', { input_type, content });
  }

  searchPatterns(
    q: string,
    category: string,
    cursor?: string | null,
    indicatorType = '',
    indicatorValue = '',
  ): Observable<Page<ScamPattern>> {
    let params = new HttpParams().set('limit', '20');
    if (q.trim()) params = params.set('q', q.trim());
    if (category) params = params.set('category', category);
    if (cursor) params = params.set('cursor', cursor);
    if (indicatorType) params = params.set('indicator_type', indicatorType);
    if (indicatorValue.trim()) params = params.set('indicator_value', indicatorValue.trim());
    return this.send('GET', '/intelligence/search', undefined, false, false, params);
  }

  patternReports(id: string, cursor?: string | null): Observable<Page<Report>> {
    let params = new HttpParams().set('limit', '20');
    if (cursor) params = params.set('cursor', cursor);
    return this.send('GET', `/patterns/${encodeURIComponent(id)}/reports`, undefined, false, false, params);
  }

  flagPattern(id: string, reason: string): Observable<unknown> {
    return this.send('POST', `/patterns/${encodeURIComponent(id)}/feedback`, { reason });
  }

  categories(): Observable<{ items: Array<{ id: string; name: string }> }> {
    return this.send('GET', '/intelligence/categories');
  }

  trendingPatterns(): Observable<Page<ScamPattern>> {
    return this.send('GET', '/patterns/trending?limit=6');
  }

  submitReport(payload: Record<string, unknown>, idempotencyKey: string): Observable<{
    report_id: string;
    processing_status: string;
    moderation_status: string;
    analysis?: Analysis;
  }> {
    return this.send('POST', '/reports', payload, true, false, undefined, {
      'Idempotency-Key': idempotencyKey,
    });
  }

  myReports(cursor?: string | null): Observable<Page<Report>> {
    let params = new HttpParams().set('limit', '20');
    if (cursor) params = params.set('cursor', cursor);
    return this.send('GET', '/reports/mine', undefined, true, false, params);
  }

  reportAnalysis(id: string): Observable<{ report_id: string; analysis: Analysis }> {
    return this.send('GET', `/reports/${encodeURIComponent(id)}/analysis`);
  }

  withdrawReport(id: string): Observable<unknown> {
    return this.send('POST', `/reports/${encodeURIComponent(id)}/withdraw`, {});
  }

  submitReportFeedback(id: string, reason: string): Observable<unknown> {
    return this.send('POST', `/reports/${encodeURIComponent(id)}/feedback`, { reason });
  }

  correctAnalysis(id: string, payload: { category?: string; tactics?: string[]; summary?: string }): Observable<unknown> {
    return this.send('PATCH', `/moderation/reports/${encodeURIComponent(id)}/analysis`, payload);
  }

  alerts(unreadOnly = false): Observable<Page<Alert>> {
    return this.send('GET', `/alerts?unread_only=${unreadOnly}&limit=30`);
  }

  markAlertRead(id: string): Observable<unknown> {
    return this.send('POST', `/alerts/${encodeURIComponent(id)}/read`, {});
  }

  getAlertPreferences(): Observable<AlertPreferences> {
    return this.send('GET', '/alerts/preferences');
  }

  saveAlertPreferences(preferences: AlertPreferences): Observable<AlertPreferences> {
    return this.send('PUT', '/alerts/preferences', preferences);
  }

  moderationQueue(): Observable<Page<ModerationItem>> {
    return this.send('GET', '/moderation/queue?limit=50');
  }

  moderationCandidates(): Observable<Page<ScamPattern>> {
    return this.send('GET', '/moderation/patterns?limit=50');
  }

  moderationFeedback(): Observable<Page<ModerationFeedback>> {
    return this.send('GET', '/moderation/feedback?limit=50');
  }

  moderateReport(id: string, action: 'approve' | 'reject', reason: string): Observable<unknown> {
    return this.send('POST', `/moderation/reports/${encodeURIComponent(id)}/${action}`, { reason });
  }

  verifyPattern(id: string, reason: string): Observable<unknown> {
    return this.send('POST', `/moderation/patterns/${encodeURIComponent(id)}/verify`, { reason });
  }

  editPattern(id: string, payload: {
    title?: string;
    description?: string;
    category?: string;
    tactics?: string[];
    reason: string;
  }): Observable<unknown> {
    return this.send('PATCH', `/moderation/patterns/${encodeURIComponent(id)}`, payload);
  }

  disputePattern(id: string, reason: string): Observable<unknown> {
    return this.send('POST', `/moderation/patterns/${encodeURIComponent(id)}/dispute`, { reason });
  }

  mergePatterns(sourceId: string, targetId: string, reason: string): Observable<unknown> {
    return this.send('POST', `/moderation/patterns/${encodeURIComponent(sourceId)}/merge`, {
      target_pattern_id: targetId,
      reason,
    });
  }

  verifyIndicator(type: string, value: string, reason: string): Observable<unknown> {
    return this.send(
      'POST',
      `/moderation/indicators/${encodeURIComponent(type)}/${encodeURIComponent(value)}/verify`,
      { reason },
    );
  }

  adminDashboard(): Observable<{
    report_count: number;
    pending_report_count: number;
    pattern_count: number;
    verified_pattern_count: number;
  }> {
    return this.send('GET', '/admin/dashboard');
  }

  adminUsers(q = ''): Observable<Page<User & { created_at?: string }>> {
    let params = new HttpParams().set('limit', '50');
    if (q.trim()) params = params.set('q', q.trim());
    return this.send('GET', '/admin/users', undefined, false, false, params);
  }

  updateUserRole(id: string, role: User['role'], reason: string): Observable<unknown> {
    return this.send('PATCH', `/admin/users/${encodeURIComponent(id)}/role`, { role, reason });
  }

  private send<T>(
    method: string,
    path: string,
    body?: unknown,
    authenticated = true,
    includeCookies = false,
    params?: HttpParams,
    extraHeaders?: Record<string, string>,
  ): Observable<T> {
    let headers = new HttpHeaders(extraHeaders ?? {});
    if (authenticated && this.accessToken) {
      headers = headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    if ((path === '/auth/logout' || path === '/auth/refresh') && includeCookies) {
      this.readCsrfCookie();
      if (this.csrfToken) headers = headers.set('X-CSRF-Token', this.csrfToken);
    }
    return this.http.request<ApiEnvelope<T>>(method, `${this.base}${path}`, {
      body,
      headers,
      params,
      withCredentials: includeCookies,
    }).pipe(
      map((response) => {
        if (!response.success) {
          throw new ApiFailure(response.error?.message ?? 'The API could not complete this request.', 500);
        }
        return response.data;
      }),
      catchError((error: unknown) => throwError(() => this.toFailure(error))),
    );
  }

  private readCsrfCookie(): void {
    const cookie = document.cookie.split('; ').find((item) => item.startsWith('csrf_token='));
    this.csrfToken = cookie ? decodeURIComponent(cookie.slice('csrf_token='.length)) : null;
  }

  private toFailure(error: unknown): ApiFailure {
    if (error instanceof ApiFailure) return error;
    if (error instanceof HttpErrorResponse) {
      const body = error.error as {
        error?: { message?: string; details?: ApiValidationDetail[] };
        detail?: string;
      } | null;
      const details = Array.isArray(body?.error?.details) ? body.error.details : [];
      const validationMessage = details
        .map((detail) => `${this.fieldLabel(detail.field)}: ${detail.message}`)
        .join('; ');
      const message = validationMessage
        ? `Please check the following: ${validationMessage}`
        : body?.error?.message ?? body?.detail ?? error.message ?? 'The API request failed.';
      return new ApiFailure(message, error.status, details);
    }
    return new ApiFailure('An unexpected error occurred. Please try again.', 0);
  }

  private fieldLabel(field: string): string {
    const name = field.split('.').pop() ?? field;
    const labels: Record<string, string> = {
      email: 'Email',
      password: 'Password',
      display_name: 'Display name',
    };
    return labels[name] ?? name;
  }
}
