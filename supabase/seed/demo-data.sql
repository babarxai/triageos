-- ===========================================================================
-- TriageOS portfolio demo data
-- ===========================================================================
-- PURPOSE
--   Adds sample tickets and Knowledge Base documents so a fresh deployment has
--   something realistic to show. This file is NOT a migration and is never
--   applied automatically. Review it and run it manually in the Supabase SQL
--   editor with a privileged (service_role / postgres) session.
--
-- SAFETY
--   * Every row uses a fixed, reserved UUID and `on conflict (id) do nothing`,
--     so re-running the file is idempotent and never duplicates rows.
--   * It only ever INSERTs. No UPDATE, DELETE, TRUNCATE or DROP statements.
--   * It targets the existing demo workspace only
--     (00000000-0000-0000-0000-000000000001). Other workspaces are untouched.
--   * It does not call the AI provider, does not write ai_call_logs, and does
--     not modify auth.users, profiles, RLS policies or schema objects.
--   * Do not run this against a database that contains real customer data
--     unless the workspace id is changed and reviewed first.
--
-- NOTE ON WORKSPACES
--   The profile-provisioning trigger assigns every account to the single demo
--   workspace, so a separate demo workspace would require a schema/trigger
--   change. Use a dedicated demo ACCOUNT instead (see docs/demo-data.md).
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Support tickets: 15 synthetic tickets across every category, urgency,
--    team and workflow status.
-- ---------------------------------------------------------------------------
insert into public.tickets (
  id,
  workspace_id,
  subject,
  body,
  sender,
  received_at,
  source,
  status,
  category,
  urgency,
  team,
  confidence,
  triage_reason,
  needs_human_check,
  triaged_at,
  triage_model,
  triage_prompt_version,
  triage_status
)
values
  (
    'd0000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    'Charged twice for the annual Team plan',
    'Hi, our card was charged twice this morning for the annual Team plan. The invoices both show the same renewal date. Please refund the duplicate charge and confirm which invoice is valid.',
    'maya.chen@northwind.example',
    now() - interval '2 hours',
    'email',
    'in_review',
    'billing',
    'critical',
    'billing',
    0.64,
    'Customer reports a duplicate annual charge and requests an immediate refund. Billing-critical and money-related.',
    true,
    now() - interval '1 hour 55 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'needs_human_review'
  ),
  (
    'd0000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'VAT number missing from latest invoice',
    'Our finance team needs the VAT number added to invoice INV-2041 before we can process the payment. Could you reissue it with the correct tax details?',
    'finance@acme.example',
    now() - interval '6 hours',
    'email',
    'triaged',
    'billing',
    'high',
    'billing',
    0.91,
    'Invoice correction request with a direct payment impact. Billing team owns tax and invoicing.',
    false,
    now() - interval '5 hours 50 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000001',
    'Update the card on file before renewal',
    'Our current card expires next month and the renewal is coming up. How can I update the payment method without interrupting the subscription?',
    'ops@brightlane.example',
    now() - interval '1 day',
    'chat',
    'approved',
    'billing',
    'medium',
    'billing',
    0.86,
    'Routine payment-method update ahead of renewal. Billing team handles subscription billing changes.',
    false,
    now() - interval '23 hours',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000004',
    '00000000-0000-0000-0000-000000000001',
    'Checkout returns HTTP 500 for every customer',
    'Since the deploy at 09:10 UTC, every checkout attempt returns a 500 error. Our monitoring shows the failure is server-side and affects all regions. This is blocking revenue.',
    'oncall@shopfront.example',
    now() - interval '45 minutes',
    'email',
    'in_review',
    'bug',
    'critical',
    'tech',
    0.97,
    'Production outage blocking all checkouts with server-side 500 errors. Critical technical incident.',
    false,
    now() - interval '40 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000005',
    '00000000-0000-0000-0000-000000000001',
    'CSV export stops after 1,000 rows',
    'When I export the ticket report as CSV, the file contains only the first 1,000 rows even though the dashboard reports 4,300. The same happens in Chrome and Firefox.',
    'data@ledgerly.example',
    now() - interval '3 days',
    'web_form',
    'triaged',
    'bug',
    'high',
    'tech',
    0.82,
    'Reproducible export truncation at 1,000 rows. Functional defect owned by the technical team.',
    false,
    now() - interval '3 days' + interval '12 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000006',
    '00000000-0000-0000-0000-000000000001',
    'Password reset email never arrives',
    'I requested a password reset three times in the last hour but no email arrives, including in spam. Our mail gateway shows no delivery attempt from your domain.',
    'sam.rivera@example.com',
    now() - interval '9 hours',
    'email',
    'triaged',
    'account',
    'medium',
    'success',
    0.78,
    'Account access problem involving password reset delivery. Success team can verify the account and resend.',
    false,
    now() - interval '8 hours 52 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000007',
    '00000000-0000-0000-0000-000000000001',
    'Transfer workspace ownership to a new email',
    'Our head of operations is leaving. We need to transfer workspace ownership from her email to a shared operations mailbox. What is the safest process?',
    'it@vertex.example',
    now() - interval '8 days',
    'email',
    'closed',
    'account',
    'low',
    'success',
    0.9,
    'Ownership transfer request for an existing workspace. Non-urgent account administration.',
    false,
    now() - interval '8 days' + interval '20 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000008',
    '00000000-0000-0000-0000-000000000001',
    'Add Slack alerts for critical tickets',
    'It would help our on-call rotation if critical tickets posted automatically to a Slack channel. Is a Slack integration on the roadmap?',
    'pmo@floratech.example',
    now() - interval '2 days',
    'chat',
    'triaged',
    'feature_request',
    'low',
    'success',
    0.84,
    'Product suggestion for a Slack notification integration. Low urgency, success team triages roadmap requests.',
    false,
    now() - interval '2 days' + interval '8 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000009',
    '00000000-0000-0000-0000-000000000001',
    'Bulk assign multiple tickets to a teammate',
    'Selecting 40 tickets one at a time to reassign them is slow. Could you add a bulk assign action in the queue?',
    'lead@serviceco.example',
    now() - interval '4 days',
    'web_form',
    'approved',
    'feature_request',
    'medium',
    'success',
    0.88,
    'Workflow improvement request for bulk ticket assignment. Success team owns product feedback.',
    false,
    now() - interval '4 days' + interval '15 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000010',
    '00000000-0000-0000-0000-000000000001',
    'How long do you retain closed ticket data?',
    'Our legal team is reviewing vendor data retention. How long are closed tickets and their messages stored, and can we request earlier deletion?',
    'legal@harbor.example',
    now() - interval '7 days',
    'email',
    'closed',
    'general',
    'low',
    'success',
    0.93,
    'Policy and data-retention question. No incident or account change requested.',
    false,
    now() - interval '7 days' + interval '10 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000011',
    '00000000-0000-0000-0000-000000000001',
    'Invite several teammates at once',
    'We are onboarding a new support pod next week. Is there a way to invite five people at once instead of one email at a time?',
    'admin@quay.example',
    now() - interval '30 hours',
    'chat',
    'triaged',
    'general',
    'medium',
    'success',
    0.8,
    'How-to question about inviting multiple teammates. Success team handles onboarding help.',
    false,
    now() - interval '29 hours 45 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000012',
    '00000000-0000-0000-0000-000000000001',
    'Mobile app crashes when uploading a photo',
    'The mobile app closes immediately when I attach a photo to a ticket. It happens on both Wi-Fi and mobile data. I am on iPhone 15 with the latest app version.',
    'field@greenline.example',
    now() - interval '12 minutes',
    'web_form',
    'awaiting_triage',
    null,
    null,
    null,
    null,
    null,
    false,
    null,
    null,
    null,
    'pending'
  ),
  (
    'd0000000-0000-4000-8000-000000000013',
    '00000000-0000-0000-0000-000000000001',
    'Refund request for a duplicate charge',
    'I cancelled before the renewal date but was charged anyway. Please refund the most recent charge and confirm that the subscription is cancelled.',
    'ana.silva@example.com',
    now() - interval '6 days',
    'email',
    'closed',
    'billing',
    'low',
    'billing',
    0.9,
    'Duplicate charge refund request after cancellation. Routine billing resolution.',
    false,
    now() - interval '6 days' + interval '18 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  ),
  (
    'd0000000-0000-4000-8000-000000000014',
    '00000000-0000-0000-0000-000000000001',
    'Sign-in from an unrecognized device',
    'I received a sign-in alert from a city I have never visited. I have already changed my password. Please check whether the session was revoked and tell me what else to do.',
    'security@northstar.example',
    now() - interval '5 hours',
    'email',
    'in_review',
    'account',
    'high',
    'tech',
    0.61,
    'Possible account compromise with an unknown-device sign-in. Needs immediate human security review.',
    true,
    now() - interval '4 hours 50 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'needs_human_review'
  ),
  (
    'd0000000-0000-4000-8000-000000000015',
    '00000000-0000-0000-0000-000000000001',
    'SAML SSO with Okta',
    'Our security policy requires SAML single sign-on. Do you support Okta as an identity provider, and is there an enterprise plan that includes it?',
    'cio@atlas.example',
    now() - interval '5 days',
    'email',
    'approved',
    'feature_request',
    'high',
    'success',
    0.74,
    'Enterprise SSO integration request. High business value, owned by the success team.',
    false,
    now() - interval '5 days' + interval '25 minutes',
    'gemini-3.5-flash-lite',
    'v1',
    'triaged'
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Knowledge Base: 7 FAQs and policies used to ground reply drafts.
-- ---------------------------------------------------------------------------
insert into public.knowledge_documents (
  id,
  workspace_id,
  title,
  content,
  document_type,
  tags,
  is_active,
  created_at,
  updated_at
)
values
  (
    'd1000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    'Refund Policy for Annual Plans',
    'Annual plans can be refunded in full within 14 days of the initial purchase. After 14 days, refunds are prorated only when a confirmed duplicate charge or a platform-wide outage prevented access for more than 72 hours.

Duplicate charges are always refunded in full once verified against the payment provider. Refunds are returned to the original payment method and usually appear within 5 to 10 business days.

Agents must verify the invoice id and charge date before promising a refund. Never confirm a refund amount that has not been verified.',
    'policy',
    array['billing', 'refunds', 'policy'],
    true,
    now() - interval '30 days',
    now() - interval '30 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'Duplicate Charge Troubleshooting',
    'Start by asking the customer for the invoice id, the last four digits of the card, and the date of the charge. Compare the two charges in the billing provider.

Common causes are a retried renewal after a temporary card decline, two subscriptions owned by the same company, or a plan change that created a prorated invoice. If the duplicate is confirmed, refund the newer charge and keep the original.

Never ask for a full card number or CVV. If the customer sends card details, do not repeat them in a reply.',
    'faq',
    array['billing', 'payments', 'troubleshooting'],
    true,
    now() - interval '24 days',
    now() - interval '24 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000001',
    'Password Reset Troubleshooting',
    'Check that the reset email address matches the account on file. Ask the customer to search for messages from the workspace domain and to check spam and quarantine folders.

If no delivery attempt appears in the mail gateway, resend the reset from the authentication provider and confirm the account is not locked. If the account was created with Google sign-in, a password reset is not required; the customer should use Continue with Google.

Support agents can trigger a reset but can never see or set a customer password.',
    'faq',
    array['account', 'login', 'troubleshooting'],
    true,
    now() - interval '21 days',
    now() - interval '21 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000004',
    '00000000-0000-0000-0000-000000000001',
    'Data Retention and Deletion Policy',
    'Open tickets are retained while the workspace subscription is active. Closed tickets and their messages are retained for 24 months, after which they are deleted during the quarterly cleanup.

AI provider call logs store metadata only (provider, model, prompt version, status, latency and token counts). They never store ticket subject, body, prompt text or credentials.

A workspace owner may request earlier deletion of closed tickets. Legal and security holds override the standard schedule. Deletion requests must be routed to the privacy contact rather than actioned directly by an agent.',
    'policy',
    array['privacy', 'compliance', 'data'],
    true,
    now() - interval '18 days',
    now() - interval '18 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000005',
    '00000000-0000-0000-0000-000000000001',
    'Support Response Targets (SLA)',
    'Critical tickets receive an initial response within 1 hour and updates every 2 hours until resolved. High urgency tickets receive an initial response within 4 business hours.

Medium urgency tickets receive a response within 1 business day. Low urgency tickets receive a response within 3 business days.

The SLA clock starts when the ticket is received and pauses while the customer response is awaited. Agents must not promise a resolution time that is outside these targets.',
    'policy',
    array['support', 'sla', 'operations'],
    true,
    now() - interval '15 days',
    now() - interval '15 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000006',
    '00000000-0000-0000-0000-000000000001',
    'How to Invite and Manage Teammates',
    'Workspace owners and Support Leads can invite teammates from Workspace settings. Enter each teammate email, choose the agent or lead role, and send the invitation.

Invitations expire after 7 days. If an invitation was not received, ask the teammate to check spam and then resend it from the same screen. Bulk invitations are not available yet; invite people one at a time and track pending invitations in the members list.

Removing a teammate revokes access immediately but keeps the tickets and replies they created.',
    'faq',
    array['account', 'teams', 'onboarding'],
    true,
    now() - interval '12 days',
    now() - interval '12 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000007',
    '00000000-0000-0000-0000-000000000001',
    'Reporting a Security Incident',
    'If a customer reports an unrecognized sign-in, a lost device or suspected account takeover, treat it as high urgency even when the reported confidence is low.

Ask the customer to change their password and to revoke active sessions from account settings. Do not request passwords, one-time codes or identity documents over email.

Escalate to the security contact immediately. Support agents must not confirm whether another account exists, and must not promise an investigation outcome.',
    'policy',
    array['security', 'incident', 'compliance'],
    true,
    now() - interval '9 days',
    now() - interval '9 days'
  )
on conflict (id) do nothing;

commit;

-- ---------------------------------------------------------------------------
-- Verification (run manually; read-only)
-- ---------------------------------------------------------------------------
-- select category, urgency, status, count(*)
-- from public.tickets
-- where workspace_id = '00000000-0000-0000-0000-000000000001'
-- group by category, urgency, status
-- order by category, urgency, status;
--
-- select title, document_type, is_active
-- from public.knowledge_documents
-- where workspace_id = '00000000-0000-0000-0000-000000000001'
-- order by title;
