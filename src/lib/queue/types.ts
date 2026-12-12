/**
 * Shape of one `public.ticket_queue_view` row. Client-safe so the table row
 * components can be typed without importing the server Supabase client.
 */
export interface QueueTicketRow {
  id: string;
  workspace_id: string;
  subject: string;
  body: string;
  sender: string;
  received_at: string;
  source: string;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** Immutable AI prediction (Phase 2). */
  ai_category: string | null;
  ai_urgency: string | null;
  team: string | null;
  confidence: number | null;
  triage_reason: string | null;
  needs_human_check: boolean;
  triaged_at: string | null;
  triage_model: string | null;
  triage_prompt_version: string | null;
  triage_status: string;
  /** Latest agent correction, else the AI value. */
  effective_category: string | null;
  effective_urgency: string | null;
  urgency_rank: number;
}
