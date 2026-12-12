import { z } from "zod";
import {
  TRIAGE_CATEGORIES,
  TRIAGE_TEAMS,
  TRIAGE_URGENCIES,
} from "@/lib/validations/triage";

/**
 * Immutable, labelled evaluation dataset.
 *
 * Ground truth lives here and nowhere else. Evaluation runs copy these labels
 * into `eval_run_items`; model output is written to `eval_predictions` and is
 * never read back as an expected value.
 *
 * 100 labelled support tickets. Change `EVAL_DATASET_VERSION` whenever the
 * content changes so an older run is never mixed with a newer dataset.
 */
export const EVAL_DATASET_VERSION = "2026-12-12";
export const EVAL_DATASET_SIZE = 100;

export interface EvalDatasetTicket {
  key: string;
  subject: string;
  body: string;
  expectedCategory: (typeof TRIAGE_CATEGORIES)[number];
  expectedUrgency: (typeof TRIAGE_URGENCIES)[number];
  expectedTeam: (typeof TRIAGE_TEAMS)[number];
}

export const EVAL_DATASET: readonly EvalDatasetTicket[] = [
  {
    key: "eval-001",
    subject: "Invoice shows the wrong amount",
    body: "Our latest invoice lists $240 but our plan is $200 per month. Please correct the invoice and confirm the amount due.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-002",
    subject: "Charged twice for one subscription",
    body: "I see two identical charges on my card this month. Please refund the duplicate payment.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-003",
    subject: "Cancel our monthly subscription",
    body: "We are moving to another vendor. Please cancel the subscription at the end of this billing period.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-004",
    subject: "Update the card on file",
    body: "Our credit card expired and the next payment will fail. How do I replace the payment method on the account?",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-005",
    subject: "Add our tax exemption number",
    body: "We are a registered nonprofit. Please add our tax exemption certificate so future invoices do not include sales tax.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-006",
    subject: "Quote for annual billing",
    body: "Could you send a quote for 40 seats billed annually instead of monthly? We need it for budget approval.",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-007",
    subject: "Question about mid-cycle upgrade proration",
    body: "If we upgrade today, will the next invoice include a prorated charge for the remaining days?",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-008",
    subject: "Need a receipt for February",
    body: "Please send the February receipt so I can attach it to our expense report.",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-009",
    subject: "Invoice currency does not match our contract",
    body: "The contract is in euros but the invoice was issued in US dollars. Please reissue it in the agreed currency.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-010",
    subject: "Payment failed but the account is still active",
    body: "Our card was declined yesterday, yet the workspace still shows an active subscription. We need to settle the balance today.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-011",
    subject: "Refund approved two weeks ago has not arrived",
    body: "Support approved a refund on the 12th but nothing has appeared on our statement. Please trace the refund.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-012",
    subject: "Downgrade from Business to Starter",
    body: "We want to move to the Starter plan at renewal. Please explain what data or features we would lose.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-013",
    subject: "Billed for 25 seats but we only use 18",
    body: "The invoice charges for 25 seats, but our workspace has 18 members. Please reduce the seat count and credit the difference.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-014",
    subject: "Add a purchase order number to invoices",
    body: "Our finance team requires PO number 4471 on every invoice. Can you add it to the billing profile?",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-015",
    subject: "Change the billing contact",
    body: "Please send all future invoices to our new finance lead instead of the current contact.",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-016",
    subject: "March invoice was never emailed",
    body: "We received the March charge but not the invoice email. Please resend it to our finance address.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-017",
    subject: "Cancel annual plan and refund the unused months",
    body: "We prepaid for a year but are closing the department. Please cancel and refund the remaining eight months.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-018",
    subject: "Difference between Team and Business plans",
    body: "Can you explain the difference in seats, permissions, and support between the Team and Business plans?",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-019",
    subject: "Turn off automatic renewal",
    body: "Please disable auto-renewal on our account so we can decide manually before the next term.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-020",
    subject: "Bank opened a chargeback by mistake",
    body: "Our bank filed a chargeback for a legitimate charge. Please send the transaction evidence so we can close it.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-021",
    subject: "Nonprofit discount eligibility",
    body: "Do you offer a discount for registered charities? We can provide our registration number.",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-022",
    subject: "Invoice in German for our local entity",
    body: "Our German subsidiary needs invoices issued in German with local VAT details. Is that possible?",
    expectedCategory: "billing",
    expectedUrgency: "low",
    expectedTeam: "billing",
  },
  {
    key: "eval-023",
    subject: "Two invoices share the same number",
    body: "Invoices INV-2081 and INV-2082 both show number 2081. Our accounting system rejected the import.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-024",
    subject: "Card declined and I cannot update it",
    body: "The payment page rejects our new corporate card with a generic error. Access renews tomorrow, so we need help now.",
    expectedCategory: "billing",
    expectedUrgency: "high",
    expectedTeam: "billing",
  },
  {
    key: "eval-025",
    subject: "VAT number missing from the last invoice",
    body: "Our VAT number is absent from the latest invoice, so we cannot reclaim the tax. Please reissue it with the number included.",
    expectedCategory: "billing",
    expectedUrgency: "medium",
    expectedTeam: "billing",
  },
  {
    key: "eval-026",
    subject: "CSV export times out for large reports",
    body: "Exporting the ticket report for the last quarter spins for a minute and then shows a timeout error. Smaller exports work.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-027",
    subject: "Dashboard totals do not match the ticket list",
    body: "The dashboard says 412 tickets this month, but the filtered list shows 389. The numbers should match.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-028",
    subject: "Mobile app crashes for every user on launch",
    body: "Since this morning the iOS app closes immediately after the splash screen. All eight of our agents are affected.",
    expectedCategory: "bug",
    expectedUrgency: "critical",
    expectedTeam: "tech",
  },
  {
    key: "eval-029",
    subject: "Notifications arrive several hours late",
    body: "New ticket notifications reach our Slack channel three to four hours after the ticket is created.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-030",
    subject: "Search returns outdated tickets",
    body: "Searching for a customer still returns tickets that were deleted last week, and misses newly created ones.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-031",
    subject: "Attachments over 5 MB fail to upload",
    body: "Any screenshot larger than 5 MB fails with a generic upload error. Smaller files upload normally.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-032",
    subject: "Webhook stopped delivering events",
    body: "Our endpoint has received no webhook events since Tuesday, although the request log on your side shows attempts.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-033",
    subject: "Ticket timestamps use the wrong timezone",
    body: "Every ticket displays a time six hours ahead of our configured timezone, including new tickets.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-034",
    subject: "Filters reset after opening a ticket",
    body: "When I open a ticket and go back, the urgency and team filters are cleared. This slows down triage.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-035",
    subject: "Duplicate tickets created from one email",
    body: "One customer email created three identical tickets. The duplicates keep appearing after refresh.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-036",
    subject: "Report totals differ from the exported file",
    body: "The on-screen report shows 120 resolved tickets, but the CSV contains 114 rows with the same filters.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-037",
    subject: "API returns 500 on the tickets endpoint",
    body: "Every GET request to /v1/tickets now returns HTTP 500. The same request worked yesterday.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-038",
    subject: "Realtime sync stopped updating the board",
    body: "New tickets no longer appear on the live board until we reload the page. The issue affects the whole team.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-039",
    subject: "Ticket detail page is very slow",
    body: "Opening a ticket with more than 50 messages takes 15 seconds or more. Other pages load normally.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-040",
    subject: "Exported CSV shows garbled characters",
    body: "Accented names in the CSV export appear as question marks when opened in Excel.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-041",
    subject: "Replies are grouped into the wrong conversation",
    body: "Customer replies now appear as brand-new tickets instead of staying in the original thread.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-042",
    subject: "Save button throws an error on long replies",
    body: "Saving a reply longer than about 2,000 characters shows an unexpected error and discards the text.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-043",
    subject: "Bulk delete removed the wrong tickets",
    body: "We selected ten closed tickets but the bulk action deleted an entire queue, including open tickets. We need help recovering the data.",
    expectedCategory: "bug",
    expectedUrgency: "critical",
    expectedTeam: "tech",
  },
  {
    key: "eval-044",
    subject: "Mobile layout overlaps on small screens",
    body: "On an iPhone the queue filters overlap the ticket list, making the page hard to use.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-045",
    subject: "Login page shows a server error after the update",
    body: "Since the last release the login page returns a 500 error for users who are not already signed in.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-046",
    subject: "Dark mode text is unreadable on the settings page",
    body: "In dark mode, the labels on the settings page are dark grey on a dark background.",
    expectedCategory: "bug",
    expectedUrgency: "low",
    expectedTeam: "tech",
  },
  {
    key: "eval-047",
    subject: "Browser back button loses the reply draft",
    body: "If I press back while writing a reply and return, the draft is empty. Autosave should prevent this.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-048",
    subject: "Audit log is missing recent entries",
    body: "Changes made yesterday by two agents do not appear in the audit log, although older changes do.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-049",
    subject: "Scheduled weekly report stopped sending",
    body: "The Monday report has not arrived for three weeks. The schedule still shows as active.",
    expectedCategory: "bug",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-050",
    subject: "Import creates duplicate contacts",
    body: "Importing the same CSV twice created a second copy of every contact instead of updating the existing records.",
    expectedCategory: "bug",
    expectedUrgency: "high",
    expectedTeam: "tech",
  },
  {
    key: "eval-051",
    subject: "Password reset email never arrives",
    body: "I requested a reset link three times and checked spam, but nothing arrives. I cannot access my account.",
    expectedCategory: "account",
    expectedUrgency: "high",
    expectedTeam: "success",
  },
  {
    key: "eval-052",
    subject: "Account locked after failed sign-in attempts",
    body: "I mistyped my password several times and now the account is locked. Please unlock it.",
    expectedCategory: "account",
    expectedUrgency: "high",
    expectedTeam: "success",
  },
  {
    key: "eval-053",
    subject: "Lost the phone used for two-factor authentication",
    body: "My phone was replaced and I no longer have the authenticator app. How can I regain access?",
    expectedCategory: "account",
    expectedUrgency: "high",
    expectedTeam: "success",
  },
  {
    key: "eval-054",
    subject: "SSO redirect loop blocks the whole company",
    body: "After our identity provider certificate changed, every user is stuck in a redirect loop at sign-in. Nobody can access the workspace.",
    expectedCategory: "account",
    expectedUrgency: "critical",
    expectedTeam: "success",
  },
  {
    key: "eval-055",
    subject: "Invited teammate cannot accept the invitation",
    body: "I invited a new agent yesterday but the link says the invitation is no longer valid.",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-056",
    subject: "Remove a former employee from the workspace",
    body: "A former contractor still has access. Please tell me how to remove the account and its sessions.",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-057",
    subject: "Change the email address on my account",
    body: "Our domain changed. I need to move my login from the old address to the new one without losing history.",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-058",
    subject: "Sessions expire after a few minutes",
    body: "Agents are signed out every five minutes even while actively working. Can the session lifetime be extended?",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-059",
    subject: "New agent cannot see the billing queue",
    body: "I assigned the agent role to a teammate, but they cannot open the billing queue or its tickets.",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-060",
    subject: "Workspace invitation expired before onboarding",
    body: "The invitation for our new hire expired while HR was preparing the laptop. Please resend it.",
    expectedCategory: "account",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-061",
    subject: "Verification email does not arrive",
    body: "I created an account but the verification email is not in my inbox or spam folder.",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-062",
    subject: "Give a teammate admin permissions",
    body: "Our operations manager needs permission to manage users and billing. Which role should I assign?",
    expectedCategory: "account",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-063",
    subject: "Deactivate a user who left the team",
    body: "Please explain how to deactivate an account without deleting its historical tickets.",
    expectedCategory: "account",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-064",
    subject: "Require two-factor authentication for everyone",
    body: "We want to enforce MFA for all workspace members. Is that a setting we can turn on?",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-065",
    subject: "Login loop after changing my password",
    body: "I changed my password successfully, but now signing in sends me back to the login page repeatedly.",
    expectedCategory: "account",
    expectedUrgency: "high",
    expectedTeam: "success",
  },
  {
    key: "eval-066",
    subject: "Access a second workspace with one login",
    body: "I support two teams that use separate workspaces. Can I switch between them with the same email?",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-067",
    subject: "Rotate an exposed API key",
    body: "A key was committed to a public repository. Please help me revoke it and issue a replacement.",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-068",
    subject: "Sign out of all devices",
    body: "I used a shared computer and want to end every active session on my account.",
    expectedCategory: "account",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-069",
    subject: "Change the display name on my profile",
    body: "My surname changed and I would like to update the name shown on my comments and assignments.",
    expectedCategory: "account",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-070",
    subject: "Transfer workspace ownership",
    body: "Our founder is leaving. How do we move ownership to another admin without downtime?",
    expectedCategory: "account",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-071",
    subject: "Please add dark mode",
    body: "Our team works late shifts and would like a dark theme for the queue and ticket views.",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-072",
    subject: "Slack integration for new tickets",
    body: "It would help if each new high-urgency ticket posted a message to a Slack channel.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-073",
    subject: "Bulk assign selected tickets",
    body: "We can bulk close tickets but not bulk assign them. Please add an assign action to the bulk menu.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-074",
    subject: "Custom fields for ticket details",
    body: "We need a field for the customer's order number so it appears in the Details panel.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-075",
    subject: "Android app for agents",
    body: "Half our team uses Android. Please release a mobile app so they can triage away from a laptop.",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-076",
    subject: "Export ticket reports as PDF",
    body: "Our leadership prefers PDF summaries. Could the report export include a PDF option?",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-077",
    subject: "Add cursor pagination to the tickets API",
    body: "Offset pagination becomes slow after 10,000 tickets. We would like cursor-based pagination on the list endpoint.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-078",
    subject: "Schedule reports for the first of the month",
    body: "Please allow monthly scheduled reports in addition to weekly ones.",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-079",
    subject: "Reusable tags for tickets",
    body: "We would like a shared tag list so agents label tickets consistently instead of typing free text.",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-080",
    subject: "Export the audit log",
    body: "Compliance needs a downloadable audit log with filters by user and date.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-081",
    subject: "Retry failed webhook deliveries automatically",
    body: "Please add configurable retries with backoff when our webhook endpoint is temporarily unavailable.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "tech",
  },
  {
    key: "eval-082",
    subject: "Support for Spanish and Portuguese",
    body: "Our support team is bilingual. A language switch for the interface would help adoption.",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-083",
    subject: "Import historical tickets from CSV",
    body: "We are migrating from another helpdesk. Please add a CSV import for old tickets and contacts.",
    expectedCategory: "feature_request",
    expectedUrgency: "medium",
    expectedTeam: "success",
  },
  {
    key: "eval-084",
    subject: "Customizable dashboard widgets",
    body: "We would like to choose which metrics appear on the dashboard and reorder the cards.",
    expectedCategory: "feature_request",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-085",
    subject: "SAML SSO for enterprise rollout",
    body: "Our security team requires SAML SSO before we can expand to 200 agents. Is it on the roadmap?",
    expectedCategory: "feature_request",
    expectedUrgency: "high",
    expectedTeam: "success",
  },
  {
    key: "eval-086",
    subject: "How do I merge duplicate tickets?",
    body: "Two agents replied to the same customer email in separate tickets. Is there a merge action?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-087",
    subject: "Training session for our new agents",
    body: "We are onboarding six agents next month. Do you offer a live training session?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-088",
    subject: "Where is the guide for routing rules?",
    body: "I cannot find documentation explaining how routing rules and team assignment interact.",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-089",
    subject: "Partnership inquiry for a support agency",
    body: "We run a managed support agency and would like to discuss a referral partnership.",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-090",
    subject: "Subscribe to status page updates",
    body: "How can our team receive email alerts whenever the status page reports an incident?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-091",
    subject: "Is a mobile roadmap available?",
    body: "Where can I follow planned mobile features and approximate release windows?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-092",
    subject: "Recording of last week's webinar",
    body: "I registered but missed the live session. Can you share the recording?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-093",
    subject: "Best practice for tagging urgent tickets",
    body: "What tagging approach do you recommend so urgent tickets are not lost in the queue?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-094",
    subject: "How long do you retain closed tickets?",
    body: "Our legal team wants to know the retention period for closed tickets and attachments.",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-095",
    subject: "Support hours during the holidays",
    body: "Will support be available between December 24 and January 2?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-096",
    subject: "Feedback on the new queue layout",
    body: "The new layout is much easier to scan. Please pass my thanks to the design team.",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-097",
    subject: "Recommendation for a CRM integration",
    body: "We use a small CRM and want ticket context there. Which integration would you recommend?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-098",
    subject: "Talk to sales about a larger contract",
    body: "We are planning to add 60 seats next quarter and would like to speak with sales.",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-099",
    subject: "Thank you for the fast migration help",
    body: "Your team helped us import 4,000 tickets over the weekend. Everything looks correct — thank you!",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
  {
    key: "eval-100",
    subject: "Can we use our own email domain for replies?",
    body: "We would like replies to come from support@ourcompany.com instead of the default address. Is that supported?",
    expectedCategory: "general",
    expectedUrgency: "low",
    expectedTeam: "success",
  },
];

export const evalDatasetTicketSchema = z
  .object({
    key: z.string().regex(/^eval-\d{3}$/),
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(4_000),
    expectedCategory: z.enum(TRIAGE_CATEGORIES),
    expectedUrgency: z.enum(TRIAGE_URGENCIES),
    expectedTeam: z.enum(TRIAGE_TEAMS),
  })
  .strict();

export interface EvalDatasetValidation {
  ok: boolean;
  errors: string[];
}

/**
 * Validates the canonical dataset: exact size, unique keys, unique subjects,
 * and every label inside the same enums the triage schema accepts.
 */
export function validateEvalDataset(
  rows: ReadonlyArray<unknown> = EVAL_DATASET
): EvalDatasetValidation {
  const errors: string[] = [];

  if (rows.length !== EVAL_DATASET_SIZE) {
    errors.push(
      `Dataset must contain exactly ${EVAL_DATASET_SIZE} tickets (found ${rows.length}).`
    );
  }

  const keys = new Set<string>();
  const subjects = new Set<string>();

  rows.forEach((row, index) => {
    const parsed = evalDatasetTicketSchema.safeParse(row);
    if (!parsed.success) {
      errors.push(
        `Row ${index + 1}: ${parsed.error.issues[0]?.message ?? "invalid dataset row"}.`
      );
      return;
    }

    const ticket = parsed.data;
    if (keys.has(ticket.key)) {
      errors.push(`Duplicate dataset key: ${ticket.key}.`);
    }
    keys.add(ticket.key);

    const subjectKey = ticket.subject.toLowerCase();
    if (subjects.has(subjectKey)) {
      errors.push(`Duplicate dataset subject: ${ticket.subject}.`);
    }
    subjects.add(subjectKey);
  });

  return { ok: errors.length === 0, errors };
}

const DATASET_BY_KEY = new Map(EVAL_DATASET.map((ticket) => [ticket.key, ticket]));

export function getEvalDatasetTicket(key: string): EvalDatasetTicket | null {
  return DATASET_BY_KEY.get(key) ?? null;
}
