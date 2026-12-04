import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { catchError, finalize, of, switchMap } from 'rxjs';
import {
  Alert,
  AlertPreferences,
  Analysis,
  ApiFailure,
  ApiService,
  CheckResult,
  ModerationFeedback,
  ModerationItem,
  Report,
  ScamPattern,
  User,
} from './api.service';

type ViewName = 'overview' | 'check' | 'report' | 'patterns' | 'reports' | 'alerts' | 'moderation' | 'admin' | 'profile';
type ReportType = 'TEXT' | 'URL';
type CheckType = 'TEXT' | 'URL' | 'PHONE' | 'UPI';
type AuthMode = 'login' | 'register' | 'forgot' | 'reset';
type AnalysisCorrectionDraft = { category: string; tactics: string; summary: string };
type CandidatePatternDraft = {
  title: string;
  description: string;
  category: string;
  tactics: string;
  reason: string;
  mergeTarget: string;
  mergeReason: string;
  disputeReason: string;
};

@Component({
  selector: 'sp-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  private readonly api = inject(ApiService);

  readonly views: Array<{ id: ViewName; label: string; icon: string }> = [
    { id: 'overview', label: 'Signal desk', icon: '◈' },
    { id: 'check', label: 'Check a message', icon: '⌕' },
    { id: 'report', label: 'Submit a report', icon: '＋' },
    { id: 'patterns', label: 'Intelligence library', icon: '▦' },
    { id: 'reports', label: 'My submissions', icon: '▤' },
    { id: 'alerts', label: 'Alerts & preferences', icon: '◉' },
  ];

  view: ViewName = 'overview';
  user: User | null = null;
  isBooting = true;
  busy = '';
  apiError = '';
  toastMessage = '';
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  categories: Array<{ id: string; name: string }> = [];
  trending: ScamPattern[] = [];
  patterns: ScamPattern[] = [];
  patternQuery = '';
  patternCategory = '';
  indicatorType = '';
  indicatorValue = '';
  nextPatternCursor: string | null = null;
  hasMorePatterns = false;
  expandedPatternId = '';
  patternReports: Record<string, Report[]> = {};

  checkType: CheckType = 'TEXT';
  checkContent = '';
  checkResult: CheckResult | null = null;

  reportType: ReportType = 'TEXT';
  reportChannel = 'SMS';
  reportContent = '';
  reportDescription = '';
  reportLanguage = 'en';
  reportRegion = '';
  reportAnonymous = true;
  submittedReport: { report_id: string; processing_status: string; moderation_status: string; analysis?: Analysis } | null = null;

  reports: Report[] = [];
  nextReportCursor: string | null = null;
  selectedReport: Report | null = null;
  feedbackReason = '';

  alerts: Alert[] = [];
  preferences: AlertPreferences = {
    email_enabled: true,
    in_app_enabled: true,
    categories: [],
    regions: [],
  };
  regionInput = '';

  moderationQueue: ModerationItem[] = [];
  candidatePatterns: ScamPattern[] = [];
  moderationFeedback: ModerationFeedback[] = [];
  moderationReasons: Record<string, string> = {};
  candidateReasons: Record<string, string> = {};
  analysisCorrections: Record<string, AnalysisCorrectionDraft> = {};
  candidateDrafts: Record<string, CandidatePatternDraft> = {};
  indicatorVerificationType = 'URL';
  indicatorVerificationValue = '';
  indicatorVerificationReason = '';

  adminSummary: { report_count: number; pending_report_count: number; pattern_count: number; verified_pattern_count: number } | null = null;
  adminUsers: Array<User & { created_at?: string }> = [];
  adminUserQuery = '';
  selectedRoles: Record<string, User['role']> = {};
  roleChangeReasons: Record<string, string> = {};

  authOpen = false;
  authMode: AuthMode = 'login';
  authEmail = '';
  authPassword = '';
  displayName = '';
  authToken = '';
  authSubmitted = false;
  profileName = '';
  profileRegion = '';

  get isStaff(): boolean {
    return this.user?.role === 'MODERATOR' || this.user?.role === 'ANALYST' || this.user?.role === 'ADMIN';
  }

  get canDecide(): boolean {
    return this.user?.role === 'MODERATOR' || this.user?.role === 'ADMIN';
  }

  get isAdmin(): boolean {
    return this.user?.role === 'ADMIN';
  }

  get pageTitle(): string {
    const titles: Record<ViewName, string> = {
      overview: 'Signal desk',
      check: 'Check a message',
      report: 'Submit a report',
      patterns: 'Intelligence library',
      reports: 'My submissions',
      alerts: 'Alerts & preferences',
      moderation: 'Review workspace',
      admin: 'Platform administration',
      profile: 'Your profile',
    };
    return titles[this.view];
  }

  ngOnInit(): void {
    const url = new URL(window.location.href);
    const linkToken = url.searchParams.get('token') ?? '';
    if (url.pathname.endsWith('/reset-password') && linkToken) {
      this.authMode = 'reset';
      this.authToken = linkToken;
      this.authOpen = true;
      this.isBooting = false;
      this.loadSharedData();
      return;
    }
    if (url.pathname.endsWith('/verify-email') && linkToken) {
      this.authToken = linkToken;
      this.api.verifyEmail(linkToken).pipe(finalize(() => {
        this.isBooting = false;
        this.loadSharedData();
      })).subscribe({
        next: () => {
          window.history.replaceState({}, '', '/');
          this.toast('Email verified. You can now sign in.');
          this.openAuth('login');
        },
        error: (error: unknown) => {
          this.showError(error);
          this.openAuth('login');
        },
      });
      return;
    }
    this.api.refreshSession().pipe(
      switchMap(() => this.api.currentUser()),
      catchError((error: unknown) => {
        if (error instanceof ApiFailure && (error.status === 401 || error.status === 403)) return of(null);
        this.showError(error);
        return of(null);
      }),
      finalize(() => {
        this.isBooting = false;
        this.loadSharedData();
      }),
    ).subscribe((user) => {
      if (user) {
        this.user = user;
        this.profileName = user.profile?.display_name ?? '';
        this.profileRegion = user.profile?.region ?? '';
        this.loadRoleData();
      }
    });
  }

  selectView(view: ViewName): void {
    this.view = view;
    this.clearError();
    if (view === 'patterns') this.loadPatterns();
    if (view === 'reports') this.loadReports();
    if (view === 'alerts') this.loadAlertsAndPreferences();
    if (view === 'moderation') this.loadModeration();
    if (view === 'admin') this.loadAdmin();
    if (view === 'profile' && this.user) {
      this.profileName = this.user.profile?.display_name ?? '';
      this.profileRegion = this.user.profile?.region ?? '';
    }
  }

  openAuth(mode: AuthMode = 'login'): void {
    this.authMode = mode;
    this.authOpen = true;
    this.authSubmitted = false;
    this.clearError();
  }

  setAuthMode(mode: AuthMode): void {
    this.authMode = mode;
    this.authSubmitted = false;
    this.clearError();
  }

  clearAuthError(): void {
    if (this.apiError) this.clearError();
  }

  closeAuth(): void {
    this.authOpen = false;
    this.authPassword = '';
  }

  submitAuth(form: NgForm): void {
    this.clearError();
    this.authSubmitted = true;
    if (form.invalid) {
      form.form.markAllAsTouched();
      this.apiError = 'Please correct the highlighted fields before continuing.';
      return;
    }
    this.busy = 'auth';
    if (this.authMode === 'forgot') {
      this.api.forgotPassword(this.authEmail).pipe(finalize(() => this.busy = '')).subscribe({
        next: () => {
          this.toast('If the account exists, password reset instructions will be sent.');
          this.authMode = 'login';
        },
        error: (error: unknown) => this.showError(error),
      });
      return;
    }
    if (this.authMode === 'reset') {
      this.api.resetPassword(this.authToken, this.authPassword).pipe(finalize(() => this.busy = '')).subscribe({
        next: () => {
          this.authPassword = '';
          this.authMode = 'login';
          this.toast('Password updated. Sign in with your new password.');
          window.history.replaceState({}, '', '/');
        },
        error: (error: unknown) => this.showError(error),
      });
      return;
    }
    if (this.authMode === 'register') {
      this.api.register({
        email: this.authEmail,
        password: this.authPassword,
        display_name: this.displayName,
      }).pipe(finalize(() => this.busy = '')).subscribe({
        next: (result) => {
          this.toast(result.email_verification_required
            ? 'Account created. Check your email to verify it, then sign in.'
            : 'Account created. You can now sign in.');
          this.authMode = 'login';
          this.authPassword = '';
        },
        error: (error: unknown) => this.showError(error),
      });
      return;
    }

    this.api.login(this.authEmail, this.authPassword).pipe(
      switchMap(() => this.api.currentUser()),
      finalize(() => this.busy = ''),
    ).subscribe({
      next: (user) => {
        this.user = user;
        this.profileName = user.profile?.display_name ?? '';
        this.profileRegion = user.profile?.region ?? '';
        this.closeAuth();
        this.loadRoleData();
        if (this.view === 'reports') this.loadReports();
        if (this.view === 'alerts') this.loadAlertsAndPreferences();
        this.toast(`Welcome back${user.profile?.display_name ? `, ${user.profile.display_name}` : ''}.`);
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  logout(): void {
    this.clearError();
    this.busy = 'logout';
    this.api.logout().pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.user = null;
        this.moderationQueue = [];
        this.adminUsers = [];
        this.toast('You have signed out.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  loadSharedData(): void {
    this.api.categories().subscribe({
      next: (response) => this.categories = response.items,
      error: (error: unknown) => this.showError(error),
    });
    this.api.trendingPatterns().subscribe({
      next: (response) => this.trending = response.items,
      error: (error: unknown) => this.showError(error),
    });
  }

  loadRoleData(): void {
    if (this.isStaff) {
      this.api.adminDashboard().subscribe({
        next: (summary) => this.adminSummary = summary,
        error: (error: unknown) => this.showError(error),
      });
    }
  }

  runCheck(): void {
    this.clearError();
    this.checkResult = null;
    if (this.checkContent.trim().length < 2) {
      this.apiError = 'Add a message, URL, phone number or UPI ID to check.';
      return;
    }
    this.busy = 'check';
    this.api.checkContent(this.checkType, this.checkContent.trim()).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: (result) => this.checkResult = result,
      error: (error: unknown) => this.showError(error),
    });
  }

  submitReport(): void {
    this.clearError();
    this.submittedReport = null;
    if (!this.user && !this.reportAnonymous) {
      this.openAuth('login');
      this.apiError = 'Sign in to submit a report linked to your account, or choose anonymous reporting.';
      return;
    }
    const payload: Record<string, unknown> = {
      submission_type: this.reportType,
      channel: this.reportChannel,
      content: this.reportContent.trim(),
      description: this.reportDescription.trim() || null,
      language: this.reportLanguage.trim() || null,
      anonymous: this.reportAnonymous,
      location: this.reportRegion.trim() ? { country_code: 'IN', region: this.reportRegion.trim() } : null,
    };
    this.busy = 'report';
    this.api.submitReport(payload, crypto.randomUUID()).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: (result) => {
        this.submittedReport = result;
        this.reportContent = '';
        this.reportDescription = '';
        this.toast('Report received. Its analysis is informational, not a finding of criminality.');
        if (this.user) this.loadReports();
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  searchPatterns(): void {
    this.clearError();
    this.busy = 'patterns';
    this.api.searchPatterns(this.patternQuery, this.patternCategory, null, this.indicatorType, this.indicatorValue).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: (page) => {
        this.patterns = page.items;
        this.nextPatternCursor = page.next_cursor;
        this.hasMorePatterns = !!page.next_cursor;
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  searchIndicators(): void {
    this.patternQuery = '';
    this.patternCategory = '';
    this.clearError();
    this.searchPatterns();
  }

  loadPatterns(): void {
    if (this.patterns.length) return;
    this.searchPatterns();
  }

  loadMorePatterns(): void {
    if (!this.nextPatternCursor) return;
    this.busy = 'patterns';
    this.api.searchPatterns(this.patternQuery, this.patternCategory, this.nextPatternCursor, this.indicatorType, this.indicatorValue).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: (page) => {
        this.patterns = [...this.patterns, ...page.items];
        this.nextPatternCursor = page.next_cursor;
        this.hasMorePatterns = !!page.next_cursor;
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  togglePatternReports(pattern: ScamPattern): void {
    if (this.expandedPatternId === pattern.pattern_code) {
      this.expandedPatternId = '';
      return;
    }
    this.expandedPatternId = pattern.pattern_code;
    if (this.patternReports[pattern.pattern_code]) return;
    this.busy = `pattern-reports-${pattern.pattern_code}`;
    this.api.patternReports(pattern.pattern_code).pipe(finalize(() => this.busy = '')).subscribe({
      next: (page) => this.patternReports = { ...this.patternReports, [pattern.pattern_code]: page.items },
      error: (error: unknown) => this.showError(error),
    });
  }

  flagPattern(pattern: ScamPattern): void {
    if (!this.user) {
      this.openAuth();
      return;
    }
    const reason = prompt(`Why should ${pattern.pattern_code} be reviewed? (5–2,000 characters)`);
    if (!reason?.trim()) return;
    this.api.flagPattern(pattern.pattern_code, reason.trim()).subscribe({
      next: () => this.toast('Pattern feedback sent to the review team.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  loadReports(cursor?: string | null): void {
    if (!this.user) {
      this.openAuth();
      return;
    }
    this.busy = 'reports';
    this.api.myReports(cursor).pipe(finalize(() => this.busy = '')).subscribe({
      next: (page) => {
        this.reports = cursor ? [...this.reports, ...page.items] : page.items;
        this.nextReportCursor = page.next_cursor;
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  openReport(report: Report): void {
    this.selectedReport = report;
    this.feedbackReason = '';
    if (!report.analysis) {
      this.api.reportAnalysis(report.report_code).subscribe({
        next: ({ analysis }) => {
          if (this.selectedReport?.report_code === report.report_code) {
            this.selectedReport = { ...report, analysis };
          }
        },
        error: (error: unknown) => this.showError(error),
      });
    }
  }

  closeReport(): void {
    this.selectedReport = null;
  }

  withdrawReport(report: Report): void {
    if (!confirm(`Withdraw ${report.report_code}? It will remain private and be removed from candidate pattern matching.`)) return;
    this.busy = `withdraw-${report.report_code}`;
    this.api.withdrawReport(report.report_code).pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.reports = this.reports.map((item) => item.report_code === report.report_code
          ? { ...item, moderation_status: 'WITHDRAWN', processing_status: 'WITHDRAWN' }
          : item);
        this.toast('Report withdrawn and kept private.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  sendFeedback(report: Report): void {
    this.clearError();
    this.busy = 'feedback';
    this.api.submitReportFeedback(report.report_code, this.feedbackReason).pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.toast('Correction sent to the review team.');
        this.feedbackReason = '';
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  loadAlertsAndPreferences(): void {
    if (!this.user) {
      this.openAuth();
      return;
    }
    this.busy = 'alerts';
    this.api.alerts().pipe(finalize(() => this.busy = '')).subscribe({
      next: (response) => this.alerts = response.items,
      error: (error: unknown) => this.showError(error),
    });
    this.api.getAlertPreferences().subscribe({
      next: (preferences) => this.preferences = {
        email_enabled: preferences.email_enabled ?? true,
        in_app_enabled: preferences.in_app_enabled ?? true,
        categories: preferences.categories ?? [],
        regions: preferences.regions ?? [],
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  markAlertRead(alert: Alert): void {
    if (!alert.id || alert.read_at) return;
    this.api.markAlertRead(alert.id).subscribe({
      next: () => this.alerts = this.alerts.map((item) => item.id === alert.id ? { ...item, read_at: new Date().toISOString() } : item),
      error: (error: unknown) => this.showError(error),
    });
  }

  toggleCategory(category: string): void {
    const chosen = new Set(this.preferences.categories);
    if (chosen.has(category)) chosen.delete(category);
    else chosen.add(category);
    this.preferences = { ...this.preferences, categories: [...chosen] };
  }

  addRegion(): void {
    const region = this.regionInput.trim();
    if (region && !this.preferences.regions.some((item) => item.toLowerCase() === region.toLowerCase())) {
      this.preferences = { ...this.preferences, regions: [...this.preferences.regions, region] };
    }
    this.regionInput = '';
  }

  removeRegion(region: string): void {
    this.preferences = { ...this.preferences, regions: this.preferences.regions.filter((item) => item !== region) };
  }

  savePreferences(): void {
    this.busy = 'preferences';
    this.api.saveAlertPreferences(this.preferences).pipe(finalize(() => this.busy = '')).subscribe({
      next: (preferences) => {
        this.preferences = preferences;
        this.toast('Alert preferences saved.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  loadModeration(): void {
    if (!this.isStaff) {
      this.openAuth();
      this.view = 'overview';
      return;
    }
    this.busy = 'moderation';
    this.api.moderationQueue().pipe(finalize(() => this.busy = '')).subscribe({
      next: (response) => this.moderationQueue = response.items,
      error: (error: unknown) => this.showError(error),
    });
    this.api.moderationCandidates().subscribe({
      next: (response) => this.candidatePatterns = response.items,
      error: (error: unknown) => this.showError(error),
    });
    this.api.moderationFeedback().subscribe({
      next: (response) => this.moderationFeedback = response.items,
      error: (error: unknown) => this.showError(error),
    });
  }

  decideReport(item: ModerationItem, action: 'approve' | 'reject'): void {
    this.clearError();
    const reason = this.moderationReasons[item.report_code]?.trim() ?? '';
    this.busy = `moderate-${item.report_code}`;
    this.api.moderateReport(item.report_code, action, reason).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: () => {
        this.moderationQueue = this.moderationQueue.filter((report) => report.report_code !== item.report_code);
        const { [item.report_code]: _removed, ...remainingReasons } = this.moderationReasons;
        this.moderationReasons = remainingReasons;
        this.toast(`Report ${action === 'approve' ? 'approved' : 'rejected'}. The decision has been recorded.`);
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  correctionDraft(item: ModerationItem): AnalysisCorrectionDraft {
    const existing = this.analysisCorrections[item.report_code];
    if (existing) return existing;
    const draft: AnalysisCorrectionDraft = {
      category: this.analysisCategory(item.analysis) === 'UNCLASSIFIED' ? '' : this.analysisCategory(item.analysis),
      tactics: item.analysis?.tactics?.join(', ') ?? '',
      summary: item.analysis?.summary ?? '',
    };
    this.analysisCorrections = { ...this.analysisCorrections, [item.report_code]: draft };
    return draft;
  }

  saveAnalysisCorrection(item: ModerationItem): void {
    const draft = this.correctionDraft(item);
    const payload: { category?: string; tactics?: string[]; summary?: string } = {};
    if (draft.category) payload.category = draft.category;
    if (draft.tactics.trim()) payload.tactics = draft.tactics.split(',').map((tactic) => tactic.trim()).filter(Boolean);
    if (draft.summary.trim()) payload.summary = draft.summary.trim();
    if (!Object.keys(payload).length) {
      this.apiError = 'Change at least one extracted field before saving a correction.';
      return;
    }
    this.busy = `correct-${item.report_code}`;
    this.api.correctAnalysis(item.report_code, payload).pipe(finalize(() => this.busy = '')).subscribe({
      next: () => this.toast('Human correction recorded. The original model output remains in the audit history.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  candidateDraft(pattern: ScamPattern): CandidatePatternDraft {
    const existing = this.candidateDrafts[pattern.pattern_code];
    if (existing) return existing;
    const draft: CandidatePatternDraft = {
      title: pattern.title,
      description: pattern.description ?? '',
      category: pattern.category ?? '',
      tactics: pattern.tactics?.join(', ') ?? '',
      reason: '',
      mergeTarget: '',
      mergeReason: '',
      disputeReason: '',
    };
    this.candidateDrafts = { ...this.candidateDrafts, [pattern.pattern_code]: draft };
    return draft;
  }

  saveCandidateEdit(pattern: ScamPattern): void {
    const draft = this.candidateDraft(pattern);
    const payload = {
      title: draft.title.trim(),
      description: draft.description.trim(),
      category: draft.category,
      tactics: draft.tactics.split(',').map((tactic) => tactic.trim()).filter(Boolean),
      reason: draft.reason.trim(),
    };
    if (payload.title.length < 3 || payload.description.length < 10 || payload.reason.length < 5) {
      this.apiError = 'Pattern title, description and edit rationale are required.';
      return;
    }
    this.busy = `edit-${pattern.pattern_code}`;
    this.api.editPattern(pattern.pattern_code, payload).pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.toast('Candidate pattern updated. Its public status is unchanged.');
        this.loadModeration();
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  mergeCandidate(pattern: ScamPattern): void {
    const draft = this.candidateDraft(pattern);
    if (!draft.mergeTarget || draft.mergeReason.trim().length < 5) {
      this.apiError = 'Choose a different candidate and provide a merge rationale.';
      return;
    }
    this.busy = `merge-${pattern.pattern_code}`;
    this.api.mergePatterns(pattern.pattern_code, draft.mergeTarget, draft.mergeReason.trim()).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: () => {
        this.toast('Candidate patterns merged. The merge has been recorded.');
        this.loadModeration();
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  disputeCandidate(pattern: ScamPattern): void {
    const reason = this.candidateDraft(pattern).disputeReason.trim();
    if (reason.length < 5) {
      this.apiError = 'Provide a reason of at least five characters to dispute this pattern.';
      return;
    }
    this.busy = `dispute-${pattern.pattern_code}`;
    this.api.disputePattern(pattern.pattern_code, reason).pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.toast('Pattern marked as disputed for further review.');
        this.loadModeration();
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  verifyCandidate(pattern: ScamPattern): void {
    this.clearError();
    const reason = this.candidateReasons[pattern.pattern_code]?.trim() ?? '';
    this.busy = `verify-${pattern.pattern_code}`;
    this.api.verifyPattern(pattern.pattern_code, reason).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: () => {
        this.candidatePatterns = this.candidatePatterns.filter((item) => item.pattern_code !== pattern.pattern_code);
        const { [pattern.pattern_code]: _removed, ...remainingReasons } = this.candidateReasons;
        this.candidateReasons = remainingReasons;
        this.toast('Pattern verified and now available in the public intelligence library.');
        this.loadRoleData();
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  verifyIndicator(): void {
    const indicator = this.indicatorVerificationValue.trim();
    const reason = this.indicatorVerificationReason.trim();
    if (!indicator || reason.length < 5) {
      this.apiError = 'Provide an indicator and a verification reason of at least five characters.';
      return;
    }
    this.busy = 'verify-indicator';
    this.api.verifyIndicator(this.indicatorVerificationType, indicator, reason).pipe(
      finalize(() => this.busy = ''),
    ).subscribe({
      next: () => {
        this.indicatorVerificationValue = '';
        this.indicatorVerificationReason = '';
        this.toast('Indicator verified based on approved public report evidence.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  loadAdmin(): void {
    if (!this.isAdmin) {
      this.view = 'overview';
      this.showError(new ApiFailure('Administrator access is required for this area.', 403));
      return;
    }
    this.busy = 'admin';
    this.api.adminDashboard().subscribe({
      next: (summary) => this.adminSummary = summary,
      error: (error: unknown) => this.showError(error),
    });
    this.api.adminUsers(this.adminUserQuery).pipe(finalize(() => this.busy = '')).subscribe({
      next: (response) => {
        this.adminUsers = response.items;
        this.selectedRoles = Object.fromEntries(response.items.map((user) => [user.id, user.role]));
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  saveUserRole(user: User): void {
    if (!this.selectedRoles[user.id] || this.selectedRoles[user.id] === user.role) return;
    this.busy = `role-${user.id}`;
    this.api.updateUserRole(user.id, this.selectedRoles[user.id], this.roleChangeReasons[user.id] ?? '').pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.adminUsers = this.adminUsers.map((item) => item.id === user.id ? { ...item, role: this.selectedRoles[user.id] } : item);
        const { [user.id]: _removed, ...remainingReasons } = this.roleChangeReasons;
        this.roleChangeReasons = remainingReasons;
        this.toast(`Role updated for ${user.email}.`);
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  saveProfile(): void {
    const payload: Record<string, string> = { display_name: this.profileName.trim() };
    if (this.profileRegion.trim()) payload['region'] = this.profileRegion.trim();
    this.busy = 'profile';
    this.api.updateProfile(payload).pipe(finalize(() => this.busy = '')).subscribe({
      next: ({ profile }) => {
        if (this.user) this.user = { ...this.user, profile };
        this.toast('Profile updated.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  deleteAccount(): void {
    if (!confirm('Request account deletion? Your active sessions will be revoked and your profile will be anonymized.')) return;
    this.busy = 'delete-account';
    this.api.deleteAccount().pipe(finalize(() => this.busy = '')).subscribe({
      next: () => {
        this.api.setAccessToken(null);
        this.user = null;
        this.toast('Account deletion requested.');
        this.view = 'overview';
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  analysisCategory(analysis?: Analysis): string {
    return analysis?.classification?.category ?? analysis?.category ?? 'UNCLASSIFIED';
  }

  confidence(analysis?: Analysis): number {
    const score = analysis?.classification?.confidence;
    return typeof score === 'number' ? Math.round(score * 100) : 0;
  }

  formatDate(date?: string): string {
    if (!date) return '—';
    const parsed = new Date(date);
    return Number.isNaN(parsed.valueOf()) ? '—' : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed);
  }

  statusClass(status?: string): string {
    return (status ?? 'unknown').toLowerCase().replaceAll('_', '-');
  }

  private showError(error: unknown): void {
    this.apiError = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
  }

  private clearError(): void {
    this.apiError = '';
  }

  private toast(message: string): void {
    this.toastMessage = message;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastMessage = '', 4200);
  }
}
