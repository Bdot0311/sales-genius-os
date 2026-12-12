export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          completed: boolean | null
          created_at: string
          deal_id: string | null
          demo_seed: boolean
          description: string | null
          due_date: string | null
          id: string
          lead_id: string | null
          subject: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean | null
          created_at?: string
          deal_id?: string | null
          demo_seed?: boolean
          description?: string | null
          due_date?: string | null
          id?: string
          lead_id?: string | null
          subject: string
          type: string
          user_id: string
        }
        Update: {
          completed?: boolean | null
          created_at?: string
          deal_id?: string | null
          demo_seed?: boolean
          description?: string | null
          due_date?: string | null
          id?: string
          lead_id?: string | null
          subject?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_settings: {
        Row: {
          category: string
          created_at: string
          description: string | null
          id: string
          setting_key: string
          setting_value: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          setting_key: string
          setting_value?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          setting_key?: string
          setting_value?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      agency_clients: {
        Row: {
          agency_earnings_cents: number
          agency_id: string
          archived: boolean
          assigned_member_id: string | null
          client_name: string | null
          client_user_id: string | null
          company_domain: string | null
          created_at: string
          id: string
          invite_email: string | null
          invite_token: string
          joined_at: string | null
          monthly_value_cents: number
          notes: string | null
          plan: string | null
          status: string
          total_earnings_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agency_earnings_cents?: number
          agency_id: string
          archived?: boolean
          assigned_member_id?: string | null
          client_name?: string | null
          client_user_id?: string | null
          company_domain?: string | null
          created_at?: string
          id?: string
          invite_email?: string | null
          invite_token?: string
          joined_at?: string | null
          monthly_value_cents?: number
          notes?: string | null
          plan?: string | null
          status?: string
          total_earnings_cents?: number
          updated_at?: string
        }
        Update: {
          agency_earnings_cents?: number
          agency_id?: string
          archived?: boolean
          assigned_member_id?: string | null
          client_name?: string | null
          client_user_id?: string | null
          company_domain?: string | null
          created_at?: string
          id?: string
          invite_email?: string | null
          invite_token?: string
          joined_at?: string | null
          monthly_value_cents?: number
          notes?: string | null
          plan?: string | null
          status?: string
          total_earnings_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agency_clients_assigned_member_id_fkey"
            columns: ["assigned_member_id"]
            isOneToOne: false
            referencedRelation: "team_members"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_actions: {
        Row: {
          action_type: string
          agent_config_id: string | null
          classification: string | null
          created_at: string | null
          demo_seed: boolean
          description: string | null
          error_message: string | null
          id: string
          metadata: Json | null
          prospect_email: string | null
          reply_content: string | null
          run_id: string | null
          sent_email_id: string | null
          status: string | null
          subject: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          agent_config_id?: string | null
          classification?: string | null
          created_at?: string | null
          demo_seed?: boolean
          description?: string | null
          error_message?: string | null
          id?: string
          metadata?: Json | null
          prospect_email?: string | null
          reply_content?: string | null
          run_id?: string | null
          sent_email_id?: string | null
          status?: string | null
          subject?: string | null
          user_id: string
        }
        Update: {
          action_type?: string
          agent_config_id?: string | null
          classification?: string | null
          created_at?: string | null
          demo_seed?: boolean
          description?: string | null
          error_message?: string | null
          id?: string
          metadata?: Json | null
          prospect_email?: string | null
          reply_content?: string | null
          run_id?: string | null
          sent_email_id?: string | null
          status?: string | null
          subject?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_actions_agent_config_id_fkey"
            columns: ["agent_config_id"]
            isOneToOne: false
            referencedRelation: "agent_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_actions_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "sent_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_actions_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "training_examples"
            referencedColumns: ["send_id"]
          },
        ]
      }
      agent_approvals: {
        Row: {
          body: string | null
          classification: string | null
          company_name: string | null
          created_at: string
          id: string
          integration_row_id: string | null
          kind: string
          lead_id: string | null
          metadata: Json | null
          prospect_email: string | null
          prospect_name: string | null
          reasoning: string | null
          review_note: string | null
          reviewed_at: string | null
          sent_email_id: string | null
          status: string
          subject: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          classification?: string | null
          company_name?: string | null
          created_at?: string
          id?: string
          integration_row_id?: string | null
          kind: string
          lead_id?: string | null
          metadata?: Json | null
          prospect_email?: string | null
          prospect_name?: string | null
          reasoning?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          sent_email_id?: string | null
          status?: string
          subject?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string | null
          classification?: string | null
          company_name?: string | null
          created_at?: string
          id?: string
          integration_row_id?: string | null
          kind?: string
          lead_id?: string | null
          metadata?: Json | null
          prospect_email?: string | null
          prospect_name?: string | null
          reasoning?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          sent_email_id?: string | null
          status?: string
          subject?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
          thread_id: string
          tool_events: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          role: string
          thread_id: string
          tool_events?: NonNullable<Json>
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
          thread_id?: string
          tool_events?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_chat_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_chat_threads: {
        Row: {
          agent_config_id: string | null
          autonomy: string
          cancel_requested_at: string | null
          created_at: string
          id: string
          run_mutation_keys: string[]
          run_pass: number
          run_request: string | null
          run_started_at: string | null
          run_status: string
          team_parent_thread_id: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id?: string | null
          autonomy?: string
          cancel_requested_at?: string | null
          created_at?: string
          id?: string
          run_mutation_keys?: string[]
          run_pass?: number
          run_request?: string | null
          run_started_at?: string | null
          run_status?: string
          team_parent_thread_id?: string | null
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_config_id?: string | null
          autonomy?: string
          cancel_requested_at?: string | null
          created_at?: string
          id?: string
          run_mutation_keys?: string[]
          run_pass?: number
          run_request?: string | null
          run_started_at?: string | null
          run_status?: string
          team_parent_thread_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_chat_threads_agent_config_id_fkey"
            columns: ["agent_config_id"]
            isOneToOne: false
            referencedRelation: "agent_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_chat_threads_team_parent_thread_id_fkey"
            columns: ["team_parent_thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_configs: {
        Row: {
          agent_name: string | null
          allowed_tools: string[] | null
          approval_mode: boolean
          calendly_url: string | null
          can_book_meetings: boolean | null
          can_find_leads: boolean
          can_handle_objections: boolean | null
          can_reply_interested: boolean | null
          can_send_outreach: boolean
          company_context: string | null
          created_at: string | null
          daily_lead_target: number
          demo_seed: boolean
          enabled: boolean | null
          icp_profile_id: string | null
          icp_snapshot: Json | null
          id: string
          is_primary: boolean
          max_daily_auto_replies: number | null
          max_daily_new_emails: number
          objection_responses: Json | null
          persona: string | null
          prospecting_company_size: string | null
          prospecting_country: string | null
          prospecting_industry: string | null
          prospecting_job_title: string | null
          reply_delay_minutes: number | null
          reports_to: string | null
          role: string
          role_instructions: string | null
          signature: string | null
          tone: string | null
          updated_at: string | null
          user_id: string
          value_props: Json | null
        }
        ComputedFields: never
        Insert: {
          agent_name?: string | null
          allowed_tools?: string[] | null
          approval_mode?: boolean
          calendly_url?: string | null
          can_book_meetings?: boolean | null
          can_find_leads?: boolean
          can_handle_objections?: boolean | null
          can_reply_interested?: boolean | null
          can_send_outreach?: boolean
          company_context?: string | null
          created_at?: string | null
          daily_lead_target?: number
          demo_seed?: boolean
          enabled?: boolean | null
          icp_profile_id?: string | null
          icp_snapshot?: Json | null
          id?: string
          is_primary?: boolean
          max_daily_auto_replies?: number | null
          max_daily_new_emails?: number
          objection_responses?: Json | null
          persona?: string | null
          prospecting_company_size?: string | null
          prospecting_country?: string | null
          prospecting_industry?: string | null
          prospecting_job_title?: string | null
          reply_delay_minutes?: number | null
          reports_to?: string | null
          role?: string
          role_instructions?: string | null
          signature?: string | null
          tone?: string | null
          updated_at?: string | null
          user_id: string
          value_props?: Json | null
        }
        Update: {
          agent_name?: string | null
          allowed_tools?: string[] | null
          approval_mode?: boolean
          calendly_url?: string | null
          can_book_meetings?: boolean | null
          can_find_leads?: boolean
          can_handle_objections?: boolean | null
          can_reply_interested?: boolean | null
          can_send_outreach?: boolean
          company_context?: string | null
          created_at?: string | null
          daily_lead_target?: number
          demo_seed?: boolean
          enabled?: boolean | null
          icp_profile_id?: string | null
          icp_snapshot?: Json | null
          id?: string
          is_primary?: boolean
          max_daily_auto_replies?: number | null
          max_daily_new_emails?: number
          objection_responses?: Json | null
          persona?: string | null
          prospecting_company_size?: string | null
          prospecting_country?: string | null
          prospecting_industry?: string | null
          prospecting_job_title?: string | null
          reply_delay_minutes?: number | null
          reports_to?: string | null
          role?: string
          role_instructions?: string | null
          signature?: string | null
          tone?: string | null
          updated_at?: string | null
          user_id?: string
          value_props?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_configs_icp_profile_id_fkey"
            columns: ["icp_profile_id"]
            isOneToOne: false
            referencedRelation: "icp_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_configs_reports_to_fkey"
            columns: ["reports_to"]
            isOneToOne: false
            referencedRelation: "agent_configs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_events: {
        Row: {
          agent_config_id: string | null
          attempts: number
          claimed_at: string | null
          created_at: string
          id: string
          kind: string
          not_before: string
          payload: NonNullable<Json>
          processed_at: string | null
          ref_id: string
          result: Json | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id?: string | null
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          id?: string
          kind: string
          not_before?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          ref_id: string
          result?: Json | null
          status?: string
          user_id: string
        }
        Update: {
          agent_config_id?: string | null
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          id?: string
          kind?: string
          not_before?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          ref_id?: string
          result?: Json | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_job_items: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          draft_id: string | null
          error: string | null
          finished_at: string | null
          id: string
          job_id: string
          lead_id: string | null
          not_before: string | null
          payload: Json | null
          scheduled_at: string | null
          scheduled_email_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          draft_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          job_id: string
          lead_id?: string | null
          not_before?: string | null
          payload?: Json | null
          scheduled_at?: string | null
          scheduled_email_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          draft_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          job_id?: string
          lead_id?: string | null
          not_before?: string | null
          payload?: Json | null
          scheduled_at?: string | null
          scheduled_email_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_job_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "agent_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_job_items_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_jobs: {
        Row: {
          agent_config_id: string | null
          autonomy: string
          created_at: string
          done: number
          failed: number
          feedback: string | null
          finished_at: string | null
          goal: string
          id: string
          kind: string
          reported_at: string | null
          request_text: string | null
          status: string
          thread_id: string | null
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id?: string | null
          autonomy?: string
          created_at?: string
          done?: number
          failed?: number
          feedback?: string | null
          finished_at?: string | null
          goal?: string
          id?: string
          kind?: string
          reported_at?: string | null
          request_text?: string | null
          status?: string
          thread_id?: string | null
          total?: number
          user_id: string
        }
        Update: {
          agent_config_id?: string | null
          autonomy?: string
          created_at?: string
          done?: number
          failed?: number
          feedback?: string | null
          finished_at?: string | null
          goal?: string
          id?: string
          kind?: string
          reported_at?: string | null
          request_text?: string | null
          status?: string
          thread_id?: string | null
          total?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_jobs_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_mission_digests: {
        Row: {
          channel: string
          created_at: string
          id: string
          mission_id: string
          payload: NonNullable<Json>
          run_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          created_at?: string
          id?: string
          mission_id: string
          payload?: NonNullable<Json>
          run_id: string
          user_id: string
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          mission_id?: string
          payload?: NonNullable<Json>
          run_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_mission_digests_mission_fkey"
            columns: ["user_id", "mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "agent_mission_digests_run_fkey"
            columns: ["user_id", "run_id"]
            isOneToOne: false
            referencedRelation: "agent_mission_runs"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      agent_mission_grants: {
        Row: {
          created_at: string
          enabled: boolean
          enabled_by: string | null
          note: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          enabled_by?: string | null
          note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          enabled_by?: string | null
          note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_mission_runs: {
        Row: {
          claimed_at: string | null
          created_at: string
          cursor: NonNullable<Json>
          drafts_written: number
          finished_at: string | null
          id: string
          job_id: string | null
          leads_found: number
          mission_id: string
          phase: string
          report: NonNullable<Json>
          sends_queued: number
          skip_reason: string | null
          status: string
          user_id: string
          window_key: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          created_at?: string
          cursor?: NonNullable<Json>
          drafts_written?: number
          finished_at?: string | null
          id?: string
          job_id?: string | null
          leads_found?: number
          mission_id: string
          phase?: string
          report?: NonNullable<Json>
          sends_queued?: number
          skip_reason?: string | null
          status?: string
          user_id: string
          window_key: string
        }
        Update: {
          claimed_at?: string | null
          created_at?: string
          cursor?: NonNullable<Json>
          drafts_written?: number
          finished_at?: string | null
          id?: string
          job_id?: string | null
          leads_found?: number
          mission_id?: string
          phase?: string
          report?: NonNullable<Json>
          sends_queued?: number
          skip_reason?: string | null
          status?: string
          user_id?: string
          window_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_mission_runs_mission_fkey"
            columns: ["user_id", "mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      agent_missions: {
        Row: {
          agent_config_id: string
          bounce_pause_rate: number
          created_at: string
          daily_lead_cap: number
          daily_send_cap: number
          daily_spend_cap_usd: number
          days_of_week: number[]
          goal: string
          icp_profile_id: string | null
          id: string
          last_run_at: string | null
          max_runs: number | null
          mode: string
          name: string
          negative_reply_pause_rate: number
          next_run_at: string | null
          pause_reason: string | null
          run_hour: number
          run_minute: number
          send_window_end: string
          send_window_start: string
          sequence_id: string | null
          status: string
          stop_on: string | null
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id: string
          bounce_pause_rate?: number
          created_at?: string
          daily_lead_cap?: number
          daily_send_cap?: number
          daily_spend_cap_usd?: number
          days_of_week?: number[]
          goal: string
          icp_profile_id?: string | null
          id?: string
          last_run_at?: string | null
          max_runs?: number | null
          mode?: string
          name: string
          negative_reply_pause_rate?: number
          next_run_at?: string | null
          pause_reason?: string | null
          run_hour?: number
          run_minute?: number
          send_window_end?: string
          send_window_start?: string
          sequence_id?: string | null
          status?: string
          stop_on?: string | null
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_config_id?: string
          bounce_pause_rate?: number
          created_at?: string
          daily_lead_cap?: number
          daily_send_cap?: number
          daily_spend_cap_usd?: number
          days_of_week?: number[]
          goal?: string
          icp_profile_id?: string | null
          id?: string
          last_run_at?: string | null
          max_runs?: number | null
          mode?: string
          name?: string
          negative_reply_pause_rate?: number
          next_run_at?: string | null
          pause_reason?: string | null
          run_hour?: number
          run_minute?: number
          send_window_end?: string
          send_window_start?: string
          sequence_id?: string | null
          status?: string
          stop_on?: string | null
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_missions_agent_fkey"
            columns: ["user_id", "agent_config_id"]
            isOneToOne: false
            referencedRelation: "agent_configs"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "agent_missions_icp_fkey"
            columns: ["user_id", "icp_profile_id"]
            isOneToOne: false
            referencedRelation: "icp_profiles"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "agent_missions_sequence_fkey"
            columns: ["user_id", "sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      agent_reply_cutoff: {
        Row: {
          id: number
          shipped_at: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          shipped_at: string
        }
        Update: {
          id?: number
          shipped_at?: string
        }
        Relationships: []
      }
      agent_run_mutations: {
        Row: {
          created_at: string
          mutation_key: string
          status: string
          thread_id: string
          tool_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          mutation_key: string
          status?: string
          thread_id: string
          tool_name?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          mutation_key?: string
          status?: string
          thread_id?: string
          tool_name?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_run_mutations_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_run_steps: {
        Row: {
          error: string | null
          finished_at: string | null
          id: string
          messages: NonNullable<Json>
          run_pass: number
          started_at: string
          status: string
          step_index: number
          thread_id: string
          tool_calls: NonNullable<Json>
          tool_results: NonNullable<Json>
          usage: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: string
          messages: NonNullable<Json>
          run_pass?: number
          started_at?: string
          status?: string
          step_index: number
          thread_id: string
          tool_calls?: NonNullable<Json>
          tool_results?: NonNullable<Json>
          usage?: Json | null
          user_id: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: string
          messages?: NonNullable<Json>
          run_pass?: number
          started_at?: string
          status?: string
          step_index?: number
          thread_id?: string
          tool_calls?: NonNullable<Json>
          tool_results?: NonNullable<Json>
          usage?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_run_steps_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skills: {
        Row: {
          body: string
          created_at: string
          description: string | null
          enabled: boolean
          id: string
          name: string
          slug: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          name: string
          slug: string
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          name?: string
          slug?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_step_metrics: {
        Row: {
          agent_config_id: string | null
          created_at: string
          detail: string | null
          duration_ms: number
          id: string
          status: string
          step_type: string
          thread_id: string | null
          tool_name: string
          turn_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id?: string | null
          created_at?: string
          detail?: string | null
          duration_ms: number
          id?: string
          status?: string
          step_type?: string
          thread_id?: string | null
          tool_name: string
          turn_id: string
          user_id: string
        }
        Update: {
          agent_config_id?: string | null
          created_at?: string
          detail?: string | null
          duration_ms?: number
          id?: string
          status?: string
          step_type?: string
          thread_id?: string | null
          tool_name?: string
          turn_id?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_team_handoffs: {
        Row: {
          chain_depth: number
          completed_at: string | null
          context: string | null
          created_at: string
          employee_agent_id: string | null
          employee_thread_id: string | null
          id: string
          lead_agent_id: string | null
          lead_thread_id: string | null
          result: string | null
          status: string
          task: string
          user_id: string
          wake_claimed_at: string | null
        }
        ComputedFields: never
        Insert: {
          chain_depth?: number
          completed_at?: string | null
          context?: string | null
          created_at?: string
          employee_agent_id?: string | null
          employee_thread_id?: string | null
          id?: string
          lead_agent_id?: string | null
          lead_thread_id?: string | null
          result?: string | null
          status?: string
          task: string
          user_id: string
          wake_claimed_at?: string | null
        }
        Update: {
          chain_depth?: number
          completed_at?: string | null
          context?: string | null
          created_at?: string
          employee_agent_id?: string | null
          employee_thread_id?: string | null
          id?: string
          lead_agent_id?: string | null
          lead_thread_id?: string | null
          result?: string | null
          status?: string
          task?: string
          user_id?: string
          wake_claimed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_team_handoffs_employee_agent_id_fkey"
            columns: ["employee_agent_id"]
            isOneToOne: false
            referencedRelation: "agent_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_team_handoffs_employee_thread_id_fkey"
            columns: ["employee_thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_team_handoffs_lead_agent_id_fkey"
            columns: ["lead_agent_id"]
            isOneToOne: false
            referencedRelation: "agent_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_team_handoffs_lead_thread_id_fkey"
            columns: ["lead_thread_id"]
            isOneToOne: false
            referencedRelation: "agent_chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_tool_receipts: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          run_id: string | null
          status: string
          tool_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          run_id?: string | null
          status: string
          tool_name: string
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          run_id?: string | null
          status?: string
          tool_name?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_coach_quota: {
        Row: {
          created_at: string
          id: string
          message_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_gateway_usage_tracking: {
        Row: {
          calls_count: number
          created_at: string
          credits_used: number
          id: string
          limit_sent_at: string | null
          period_end: string
          period_start: string
          updated_at: string
          warning_sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          calls_count?: number
          created_at?: string
          credits_used?: number
          id?: string
          limit_sent_at?: string | null
          period_end?: string
          period_start?: string
          updated_at?: string
          warning_sent_at?: string | null
        }
        Update: {
          calls_count?: number
          created_at?: string
          credits_used?: number
          id?: string
          limit_sent_at?: string | null
          period_end?: string
          period_start?: string
          updated_at?: string
          warning_sent_at?: string | null
        }
        Relationships: []
      }
      ai_usage_events: {
        Row: {
          completion_tokens: number
          cost_usd: number
          created_at: string
          credits_charged: number
          fn: string
          id: string
          model: string
          prompt_tokens: number
          provider: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completion_tokens?: number
          cost_usd?: number
          created_at?: string
          credits_charged?: number
          fn: string
          id?: string
          model: string
          prompt_tokens?: number
          provider: string
          user_id?: string | null
        }
        Update: {
          completion_tokens?: number
          cost_usd?: number
          created_at?: string
          credits_charged?: number
          fn?: string
          id?: string
          model?: string
          prompt_tokens?: number
          provider?: string
          user_id?: string | null
        }
        Relationships: []
      }
      alert_rules: {
        Row: {
          comparison_operator: string
          created_at: string
          id: string
          is_active: boolean
          last_triggered_at: string | null
          metric_type: string
          name: string
          notification_channels: string[]
          notification_webhook_url: string | null
          threshold_value: number
          time_window_minutes: number
          trigger_count: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comparison_operator: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_triggered_at?: string | null
          metric_type: string
          name: string
          notification_channels?: string[]
          notification_webhook_url?: string | null
          threshold_value: number
          time_window_minutes?: number
          trigger_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          comparison_operator?: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_triggered_at?: string | null
          metric_type?: string
          name?: string
          notification_channels?: string[]
          notification_webhook_url?: string | null
          threshold_value?: number
          time_window_minutes?: number
          trigger_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      api_cache: {
        Row: {
          cache_key: string
          cache_value: NonNullable<Json>
          created_at: string
          expires_at: string
          id: string
          ttl_seconds: number
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          cache_value: NonNullable<Json>
          created_at?: string
          expires_at: string
          id?: string
          ttl_seconds?: number
        }
        Update: {
          cache_key?: string
          cache_value?: NonNullable<Json>
          created_at?: string
          expires_at?: string
          id?: string
          ttl_seconds?: number
        }
        Relationships: []
      }
      api_key_rotations: {
        Row: {
          id: string
          new_key_id: string
          old_key_id: string
          rotated_at: string
          rotated_by: string
          rotation_reason: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          new_key_id: string
          old_key_id: string
          rotated_at?: string
          rotated_by: string
          rotation_reason?: string | null
        }
        Update: {
          id?: string
          new_key_id?: string
          old_key_id?: string
          rotated_at?: string
          rotated_by?: string
          rotation_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "api_key_rotations_new_key_id_fkey"
            columns: ["new_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      api_keys: {
        Row: {
          cache_ttl_seconds: number | null
          created_at: string
          enable_caching: boolean
          endpoint_rate_limits: Json | null
          expires_at: string | null
          id: string
          is_active: boolean
          key: string
          last_request_at: string | null
          last_used_at: string | null
          name: string
          prefix: string
          rate_limit_per_day: number
          rate_limit_per_minute: number
          rotation_policy_days: number | null
          rotation_reminder_sent: boolean
          total_requests: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cache_ttl_seconds?: number | null
          created_at?: string
          enable_caching?: boolean
          endpoint_rate_limits?: Json | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key: string
          last_request_at?: string | null
          last_used_at?: string | null
          name: string
          prefix: string
          rate_limit_per_day?: number
          rate_limit_per_minute?: number
          rotation_policy_days?: number | null
          rotation_reminder_sent?: boolean
          total_requests?: number
          user_id: string
        }
        Update: {
          cache_ttl_seconds?: number | null
          created_at?: string
          enable_caching?: boolean
          endpoint_rate_limits?: Json | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key?: string
          last_request_at?: string | null
          last_used_at?: string | null
          name?: string
          prefix?: string
          rate_limit_per_day?: number
          rate_limit_per_minute?: number
          rotation_policy_days?: number | null
          rotation_reminder_sent?: boolean
          total_requests?: number
          user_id?: string
        }
        Relationships: []
      }
      api_usage_log: {
        Row: {
          api_key_id: string
          created_at: string
          endpoint: string
          id: string
          method: string
          response_time_ms: number | null
          status_code: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          api_key_id: string
          created_at?: string
          endpoint: string
          id?: string
          method: string
          response_time_ms?: number | null
          status_code?: number | null
          user_id?: string | null
        }
        Update: {
          api_key_id?: string
          created_at?: string
          endpoint?: string
          id?: string
          method?: string
          response_time_ms?: number | null
          status_code?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "api_usage_log_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      api_versions: {
        Row: {
          changelog: string | null
          created_at: string
          deprecation_date: string | null
          id: string
          status: string
          sunset_date: string | null
          updated_at: string
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          changelog?: string | null
          created_at?: string
          deprecation_date?: string | null
          id?: string
          status?: string
          sunset_date?: string | null
          updated_at?: string
          user_id: string
          version: string
        }
        Update: {
          changelog?: string | null
          created_at?: string
          deprecation_date?: string | null
          id?: string
          status?: string
          sunset_date?: string | null
          updated_at?: string
          user_id?: string
          version?: string
        }
        Relationships: []
      }
      appsumo_license_events: {
        Row: {
          event: string
          event_timestamp: number
          is_test: boolean
          license_key: string
          payload: NonNullable<Json>
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event: string
          event_timestamp: number
          is_test: boolean
          license_key: string
          payload: NonNullable<Json>
          received_at?: string
        }
        Update: {
          event?: string
          event_timestamp?: number
          is_test?: boolean
          license_key?: string
          payload?: NonNullable<Json>
          received_at?: string
        }
        Relationships: []
      }
      appsumo_licenses: {
        Row: {
          created_at: string
          credits_granted: boolean
          event_timestamp: number
          is_test: boolean
          license_key: string
          license_status: string
          parent_license_key: string | null
          partner_plan_name: string | null
          prev_license_key: string | null
          raw_payload: NonNullable<Json>
          revoked_balance: number
          tier: number
          unit_quantity: number | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits_granted?: boolean
          event_timestamp?: number
          is_test?: boolean
          license_key: string
          license_status?: string
          parent_license_key?: string | null
          partner_plan_name?: string | null
          prev_license_key?: string | null
          raw_payload?: NonNullable<Json>
          revoked_balance?: number
          tier?: number
          unit_quantity?: number | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          credits_granted?: boolean
          event_timestamp?: number
          is_test?: boolean
          license_key?: string
          license_status?: string
          parent_license_key?: string | null
          partner_plan_name?: string | null
          prev_license_key?: string | null
          raw_payload?: NonNullable<Json>
          revoked_balance?: number
          tier?: number
          unit_quantity?: number | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "appsumo_licenses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      appsumo_plan_config: {
        Row: {
          credits: number
          daily_email_limit: number
          plan: Database["public"]["Enums"]["subscription_plan"]
          renewal: string
          tier: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          credits: number
          daily_email_limit: number
          plan: Database["public"]["Enums"]["subscription_plan"]
          renewal: string
          tier: number
          updated_at?: string
        }
        Update: {
          credits?: number
          daily_email_limit?: number
          plan?: Database["public"]["Enums"]["subscription_plan"]
          renewal?: string
          tier?: number
          updated_at?: string
        }
        Relationships: []
      }
      appsumo_redemption_claims: {
        Row: {
          consumed_at: string | null
          consumed_by: string | null
          created_at: string
          expires_at: string
          license_key: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          consumed_by?: string | null
          created_at?: string
          expires_at: string
          license_key: string
          token_hash: string
        }
        Update: {
          consumed_at?: string | null
          consumed_by?: string | null
          created_at?: string
          expires_at?: string
          license_key?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "appsumo_redemption_claims_license_key_fkey"
            columns: ["license_key"]
            isOneToOne: false
            referencedRelation: "appsumo_licenses"
            referencedColumns: ["license_key"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          ip_address: string | null
          metadata: Json | null
          new_values: Json | null
          old_values: Json | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_values?: Json | null
          old_values?: Json | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_values?: Json | null
          old_values?: Json | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      blacklist_checks: {
        Row: {
          checked_at: string
          detail: string | null
          id: string
          listed: boolean
          rbl_name: string
          target: string
          target_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          detail?: string | null
          id?: string
          listed?: boolean
          rbl_name: string
          target: string
          target_type?: string
          user_id: string
        }
        Update: {
          checked_at?: string
          detail?: string | null
          id?: string
          listed?: boolean
          rbl_name?: string
          target?: string
          target_type?: string
          user_id?: string
        }
        Relationships: []
      }
      blocked_ips: {
        Row: {
          blocked_at: string
          blocked_by: string | null
          expires_at: string | null
          id: string
          ip_address: string
          is_active: boolean
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_at?: string
          blocked_by?: string | null
          expires_at?: string | null
          id?: string
          ip_address: string
          is_active?: boolean
          reason?: string | null
        }
        Update: {
          blocked_at?: string
          blocked_by?: string | null
          expires_at?: string | null
          id?: string
          ip_address?: string
          is_active?: boolean
          reason?: string | null
        }
        Relationships: []
      }
      blocked_signup_domains: {
        Row: {
          created_at: string
          domain: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          reason?: string | null
        }
        Update: {
          created_at?: string
          domain?: string
          reason?: string | null
        }
        Relationships: []
      }
      blog_mailchimp_deliveries: {
        Row: {
          article: NonNullable<Json>
          available_at: string
          campaign_id: string | null
          created_at: string
          error: string | null
          id: string
          post_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          article: NonNullable<Json>
          available_at: string
          campaign_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          post_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          article?: NonNullable<Json>
          available_at?: string
          campaign_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          post_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_mailchimp_deliveries_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: true
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_posts: {
        Row: {
          category: string
          content: string
          created_at: string
          description: string
          id: string
          keywords: string[]
          published_at: string
          reading_time: string
          slug: string
          source: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          content: string
          created_at?: string
          description: string
          id?: string
          keywords?: string[]
          published_at?: string
          reading_time?: string
          slug: string
          source?: string
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          content?: string
          created_at?: string
          description?: string
          id?: string
          keywords?: string[]
          published_at?: string
          reading_time?: string
          slug?: string
          source?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      blog_topic_queue: {
        Row: {
          category: string
          created_at: string
          id: string
          keywords: string[]
          priority: number
          target_keyword: string
          topic_brief: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          keywords?: string[]
          priority?: number
          target_keyword: string
          topic_brief: string
          used_at?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          keywords?: string[]
          priority?: number
          target_keyword?: string
          topic_brief?: string
          used_at?: string | null
        }
        Relationships: []
      }
      bounce_events: {
        Row: {
          bounce_type: string
          created_at: string
          detected_at: string
          id: string
          reason: string | null
          reverification_attempted_at: string | null
          reverified_at: string | null
          sending_account_id: string | null
          sent_email_id: string | null
          smtp_code: string | null
          to_email: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bounce_type?: string
          created_at?: string
          detected_at?: string
          id?: string
          reason?: string | null
          reverification_attempted_at?: string | null
          reverified_at?: string | null
          sending_account_id?: string | null
          sent_email_id?: string | null
          smtp_code?: string | null
          to_email: string
          user_id: string
        }
        Update: {
          bounce_type?: string
          created_at?: string
          detected_at?: string
          id?: string
          reason?: string | null
          reverification_attempted_at?: string | null
          reverified_at?: string | null
          sending_account_id?: string | null
          sent_email_id?: string | null
          smtp_code?: string | null
          to_email?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bounce_events_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounce_events_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "sent_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounce_events_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "training_examples"
            referencedColumns: ["send_id"]
          },
        ]
      }
      bulk_run_items: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          draft_id: string | null
          error: string | null
          finished_at: string | null
          id: string
          lead_id: string
          next_attempt_at: string
          research_done: boolean
          run_id: string
          stage: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          draft_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          lead_id: string
          next_attempt_at?: string
          research_done?: boolean
          run_id: string
          stage?: string
          user_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          draft_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          lead_id?: string
          next_attempt_at?: string
          research_done?: boolean
          run_id?: string
          stage?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_run_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "bulk_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_runs: {
        Row: {
          agent_config_id: string | null
          approved_at: string | null
          consecutive_rate_limits: number
          created_at: string
          cursor_created_at: string | null
          cursor_id: string | null
          do_draft: boolean
          do_research: boolean
          drafted: number
          enqueued: number
          estimate: NonNullable<Json>
          failed: number
          feed_exhausted: boolean
          feedback: string | null
          filters: NonNullable<Json>
          finished_at: string | null
          goal: string
          id: string
          last_error: string | null
          lease_token: string | null
          lease_until: string | null
          matched_count: number
          max_leads: number | null
          name: string
          pause_reason: string | null
          rate_limited_until: string | null
          researched: number
          skipped: number
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id?: string | null
          approved_at?: string | null
          consecutive_rate_limits?: number
          created_at?: string
          cursor_created_at?: string | null
          cursor_id?: string | null
          do_draft?: boolean
          do_research?: boolean
          drafted?: number
          enqueued?: number
          estimate?: NonNullable<Json>
          failed?: number
          feed_exhausted?: boolean
          feedback?: string | null
          filters?: NonNullable<Json>
          finished_at?: string | null
          goal?: string
          id?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          matched_count?: number
          max_leads?: number | null
          name?: string
          pause_reason?: string | null
          rate_limited_until?: string | null
          researched?: number
          skipped?: number
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_config_id?: string | null
          approved_at?: string | null
          consecutive_rate_limits?: number
          created_at?: string
          cursor_created_at?: string | null
          cursor_id?: string | null
          do_draft?: boolean
          do_research?: boolean
          drafted?: number
          enqueued?: number
          estimate?: NonNullable<Json>
          failed?: number
          feed_exhausted?: boolean
          feedback?: string | null
          filters?: NonNullable<Json>
          finished_at?: string | null
          goal?: string
          id?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          matched_count?: number
          max_leads?: number | null
          name?: string
          pause_reason?: string | null
          rate_limited_until?: string | null
          researched?: number
          skipped?: number
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      calendar_sync_logs: {
        Row: {
          action: string
          activity_id: string | null
          attempt: number
          created_at: string
          details: Json | null
          direction: string
          error_code: string | null
          error_message: string | null
          google_event_id: string | null
          http_status: number | null
          id: string
          integration_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          activity_id?: string | null
          attempt?: number
          created_at?: string
          details?: Json | null
          direction: string
          error_code?: string | null
          error_message?: string | null
          google_event_id?: string | null
          http_status?: number | null
          id?: string
          integration_id?: string | null
          status: string
          user_id: string
        }
        Update: {
          action?: string
          activity_id?: string | null
          attempt?: number
          created_at?: string
          details?: Json | null
          direction?: string
          error_code?: string | null
          error_message?: string | null
          google_event_id?: string | null
          http_status?: number | null
          id?: string
          integration_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      campaign_briefs: {
        Row: {
          created_at: string
          forbidden_claims: string[]
          id: string
          name: string
          offer: string | null
          pain_by_persona: NonNullable<Json>
          proof: NonNullable<Json>
          replaces: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          forbidden_claims?: string[]
          id?: string
          name: string
          offer?: string | null
          pain_by_persona?: NonNullable<Json>
          proof?: NonNullable<Json>
          replaces?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          forbidden_claims?: string[]
          id?: string
          name?: string
          offer?: string | null
          pain_by_persona?: NonNullable<Json>
          proof?: NonNullable<Json>
          replaces?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      campaign_setup_requests: {
        Row: {
          access_request_count: number
          access_requested_at: string | null
          booked_at: string | null
          contact_email: string | null
          contact_name: string | null
          created_at: string
          direction: string
          id: string
          metadata: NonNullable<Json>
          notes: string | null
          plan: string | null
          source: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          access_request_count?: number
          access_requested_at?: string | null
          booked_at?: string | null
          contact_email?: string | null
          contact_name?: string | null
          created_at?: string
          direction?: string
          id?: string
          metadata?: NonNullable<Json>
          notes?: string | null
          plan?: string | null
          source?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          access_request_count?: number
          access_requested_at?: string | null
          booked_at?: string | null
          contact_email?: string | null
          contact_name?: string | null
          created_at?: string
          direction?: string
          id?: string
          metadata?: NonNullable<Json>
          notes?: string | null
          plan?: string | null
          source?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      changelog_entries: {
        Row: {
          created_at: string
          entry_date: string
          id: string
          items: NonNullable<Json>
          published_at: string | null
          source: NonNullable<Json>
          status: string
          summary: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_date: string
          id?: string
          items?: NonNullable<Json>
          published_at?: string | null
          source?: NonNullable<Json>
          status?: string
          summary?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          entry_date?: string
          id?: string
          items?: NonNullable<Json>
          published_at?: string | null
          source?: NonNullable<Json>
          status?: string
          summary?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      changelog_roadmap: {
        Row: {
          created_at: string
          description: string
          id: string
          position: number
          status: string
          title: string
          updated_at: string
          visible: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          id?: string
          position?: number
          status?: string
          title: string
          updated_at?: string
          visible?: boolean
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          position?: number
          status?: string
          title?: string
          updated_at?: string
          visible?: boolean
        }
        Relationships: []
      }
      channel_actions: {
        Row: {
          approval_id: string | null
          attempts: number
          body_text: string | null
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          connection_id: string
          created_at: string
          demo_seed: boolean
          enrollment_id: string | null
          error_message: string | null
          external_message_id: string | null
          id: string
          idempotency_key: string | null
          kind: string
          lead_id: string
          run_after: string
          sequence_id: string | null
          sequence_step: number | null
          source: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approval_id?: string | null
          attempts?: number
          body_text?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          connection_id: string
          created_at?: string
          demo_seed?: boolean
          enrollment_id?: string | null
          error_message?: string | null
          external_message_id?: string | null
          id?: string
          idempotency_key?: string | null
          kind: string
          lead_id: string
          run_after?: string
          sequence_id?: string | null
          sequence_step?: number | null
          source: string
          status?: string
          user_id: string
        }
        Update: {
          approval_id?: string | null
          attempts?: number
          body_text?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          connection_id?: string
          created_at?: string
          demo_seed?: boolean
          enrollment_id?: string | null
          error_message?: string | null
          external_message_id?: string | null
          id?: string
          idempotency_key?: string | null
          kind?: string
          lead_id?: string
          run_after?: string
          sequence_id?: string | null
          sequence_step?: number | null
          source?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_actions_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_actions_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "sequence_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_actions_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_actions_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connections: {
        Row: {
          channel: string
          connected_by: string | null
          counters: NonNullable<Json>
          counters_date: string | null
          created_at: string
          daily_limits: NonNullable<Json>
          demo_seed: boolean
          display_name: string | null
          external_account_id: string | null
          id: string
          last_heartbeat_at: string | null
          lease_expires_at: string | null
          provider: string
          proxy_id: string | null
          proxy_source: string | null
          qr_expires_at: string | null
          qr_payload: string | null
          risk_accepted_at: string | null
          risk_terms_version: string | null
          sign_in_method: string | null
          status: string
          status_detail: string | null
          timezone: string
          updated_at: string
          user_id: string
          verification_expires_at: string | null
          verification_kind: string | null
          warmup_started_at: string | null
          weekly_invites: number
          weekly_invites_week: string | null
          worker_id: string | null
          worker_pool: string
          working_hours: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          channel: string
          connected_by?: string | null
          counters?: NonNullable<Json>
          counters_date?: string | null
          created_at?: string
          daily_limits?: NonNullable<Json>
          demo_seed?: boolean
          display_name?: string | null
          external_account_id?: string | null
          id?: string
          last_heartbeat_at?: string | null
          lease_expires_at?: string | null
          provider: string
          proxy_id?: string | null
          proxy_source?: string | null
          qr_expires_at?: string | null
          qr_payload?: string | null
          risk_accepted_at?: string | null
          risk_terms_version?: string | null
          sign_in_method?: string | null
          status?: string
          status_detail?: string | null
          timezone?: string
          updated_at?: string
          user_id: string
          verification_expires_at?: string | null
          verification_kind?: string | null
          warmup_started_at?: string | null
          weekly_invites?: number
          weekly_invites_week?: string | null
          worker_id?: string | null
          worker_pool?: string
          working_hours?: NonNullable<Json>
        }
        Update: {
          channel?: string
          connected_by?: string | null
          counters?: NonNullable<Json>
          counters_date?: string | null
          created_at?: string
          daily_limits?: NonNullable<Json>
          demo_seed?: boolean
          display_name?: string | null
          external_account_id?: string | null
          id?: string
          last_heartbeat_at?: string | null
          lease_expires_at?: string | null
          provider?: string
          proxy_id?: string | null
          proxy_source?: string | null
          qr_expires_at?: string | null
          qr_payload?: string | null
          risk_accepted_at?: string | null
          risk_terms_version?: string | null
          sign_in_method?: string | null
          status?: string
          status_detail?: string | null
          timezone?: string
          updated_at?: string
          user_id?: string
          verification_expires_at?: string | null
          verification_kind?: string | null
          warmup_started_at?: string | null
          weekly_invites?: number
          weekly_invites_week?: string | null
          worker_id?: string | null
          worker_pool?: string
          working_hours?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_proxy_id_fkey"
            columns: ["proxy_id"]
            isOneToOne: false
            referencedRelation: "channel_proxies"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_messages: {
        Row: {
          action_id: string | null
          attachments: NonNullable<Json>
          body_text: string | null
          channel: string
          classification: string | null
          connection_id: string
          created_at: string
          delivered_at: string | null
          demo_seed: boolean
          direction: string
          external_message_id: string
          external_thread_id: string | null
          id: string
          identity_id: string | null
          kind: string
          lead_id: string
          occurred_at: string
          read: boolean
          read_by_lead_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          attachments?: NonNullable<Json>
          body_text?: string | null
          channel: string
          classification?: string | null
          connection_id: string
          created_at?: string
          delivered_at?: string | null
          demo_seed?: boolean
          direction: string
          external_message_id: string
          external_thread_id?: string | null
          id?: string
          identity_id?: string | null
          kind?: string
          lead_id: string
          occurred_at: string
          read?: boolean
          read_by_lead_at?: string | null
          user_id: string
        }
        Update: {
          action_id?: string | null
          attachments?: NonNullable<Json>
          body_text?: string | null
          channel?: string
          classification?: string | null
          connection_id?: string
          created_at?: string
          delivered_at?: string | null
          demo_seed?: boolean
          direction?: string
          external_message_id?: string
          external_thread_id?: string | null
          id?: string
          identity_id?: string | null
          kind?: string
          lead_id?: string
          occurred_at?: string
          read?: boolean
          read_by_lead_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_messages_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "channel_actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_messages_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_messages_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "lead_channel_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_proxies: {
        Row: {
          assigned_connection_id: string | null
          auth_tag: string
          ciphertext: string
          country_code: string
          created_at: string
          expires_at: string | null
          healthy: boolean
          host_hint: string | null
          id: string
          iv: string
          key_version: number
          label: string | null
          last_checked_at: string | null
          last_exit_ip: unknown
          protocol: string
          provider: string | null
          provider_order_id: string | null
          source: string
          sticky_session: string | null
          user_id: string | null
          wrapped_dek: string
        }
        ComputedFields: never
        Insert: {
          assigned_connection_id?: string | null
          auth_tag: string
          ciphertext: string
          country_code: string
          created_at?: string
          expires_at?: string | null
          healthy?: boolean
          host_hint?: string | null
          id?: string
          iv: string
          key_version: number
          label?: string | null
          last_checked_at?: string | null
          last_exit_ip?: unknown
          protocol: string
          provider?: string | null
          provider_order_id?: string | null
          source: string
          sticky_session?: string | null
          user_id?: string | null
          wrapped_dek: string
        }
        Update: {
          assigned_connection_id?: string | null
          auth_tag?: string
          ciphertext?: string
          country_code?: string
          created_at?: string
          expires_at?: string | null
          healthy?: boolean
          host_hint?: string | null
          id?: string
          iv?: string
          key_version?: number
          label?: string | null
          last_checked_at?: string | null
          last_exit_ip?: unknown
          protocol?: string
          provider?: string | null
          provider_order_id?: string | null
          source?: string
          sticky_session?: string | null
          user_id?: string | null
          wrapped_dek?: string
        }
        Relationships: []
      }
      channel_sessions: {
        Row: {
          auth_tag: string
          ciphertext: string
          connection_id: string
          iv: string
          key_version: number
          updated_at: string
          wrapped_dek: string
        }
        ComputedFields: never
        Insert: {
          auth_tag: string
          ciphertext: string
          connection_id: string
          iv: string
          key_version: number
          updated_at?: string
          wrapped_dek: string
        }
        Update: {
          auth_tag?: string
          ciphertext?: string
          connection_id?: string
          iv?: string
          key_version?: number
          updated_at?: string
          wrapped_dek?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_sessions_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: true
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_worker_pools: {
        Row: {
          note: string | null
          pool: string
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          note?: string | null
          pool: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          note?: string | null
          pool?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      coaching_conversations: {
        Row: {
          created_at: string
          id: string
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      coaching_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "coaching_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          city: string | null
          country: string | null
          created_at: string
          demo_seed: boolean
          domain: string | null
          employee_count: number | null
          id: string
          industry: string | null
          linkedin_url: string | null
          name: string
          revenue_range: string | null
          tech_stack: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string | null
          created_at?: string
          demo_seed?: boolean
          domain?: string | null
          employee_count?: number | null
          id?: string
          industry?: string | null
          linkedin_url?: string | null
          name: string
          revenue_range?: string | null
          tech_stack?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          city?: string | null
          country?: string | null
          created_at?: string
          demo_seed?: boolean
          domain?: string | null
          employee_count?: number | null
          id?: string
          industry?: string | null
          linkedin_url?: string | null
          name?: string
          revenue_range?: string | null
          tech_stack?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          city: string | null
          company_id: string | null
          country: string | null
          created_at: string
          department: string | null
          email: string | null
          first_name: string | null
          id: string
          job_title: string | null
          last_name: string | null
          lead_status: string
          linkedin_url: string | null
          phone: string | null
          phone_type: string | null
          seniority: string | null
          source: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          company_id?: string | null
          country?: string | null
          created_at?: string
          department?: string | null
          email?: string | null
          first_name?: string | null
          id?: string
          job_title?: string | null
          last_name?: string | null
          lead_status?: string
          linkedin_url?: string | null
          phone?: string | null
          phone_type?: string | null
          seniority?: string | null
          source?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          city?: string | null
          company_id?: string | null
          country?: string | null
          created_at?: string
          department?: string | null
          email?: string | null
          first_name?: string | null
          id?: string
          job_title?: string | null
          last_name?: string | null
          lead_status?: string
          linkedin_url?: string | null
          phone?: string | null
          phone_type?: string | null
          seniority?: string | null
          source?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      data_provider_events: {
        Row: {
          cost_units: number
          created_at: string
          id: string
          provider_name: string
          query_hash: string
          results_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cost_units?: number
          created_at?: string
          id?: string
          provider_name?: string
          query_hash: string
          results_count?: number
          user_id: string
        }
        Update: {
          cost_units?: number
          created_at?: string
          id?: string
          provider_name?: string
          query_hash?: string
          results_count?: number
          user_id?: string
        }
        Relationships: []
      }
      dataset_stats: {
        Row: {
          as_of: string
          bounced: number
          claude_labels: number
          created_at: string
          finalized: number
          human_labels: number
          id: string
          negative_reply: number
          no_reply: number
          pending: number
          positive_rate: number | null
          positives: number
          unsubscribed: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          as_of?: string
          bounced?: number
          claude_labels?: number
          created_at?: string
          finalized?: number
          human_labels?: number
          id?: string
          negative_reply?: number
          no_reply?: number
          pending?: number
          positive_rate?: number | null
          positives?: number
          unsubscribed?: number
          user_id?: string | null
        }
        Update: {
          as_of?: string
          bounced?: number
          claude_labels?: number
          created_at?: string
          finalized?: number
          human_labels?: number
          id?: string
          negative_reply?: number
          no_reply?: number
          pending?: number
          positive_rate?: number | null
          positives?: number
          unsubscribed?: number
          user_id?: string | null
        }
        Relationships: []
      }
      deals: {
        Row: {
          company_name: string
          contact_name: string | null
          created_at: string
          demo_seed: boolean
          expected_close_date: string | null
          id: string
          lead_id: string | null
          notes: string | null
          probability: number | null
          stage: string
          title: string
          updated_at: string
          user_id: string
          value: number | null
        }
        ComputedFields: never
        Insert: {
          company_name: string
          contact_name?: string | null
          created_at?: string
          demo_seed?: boolean
          expected_close_date?: string | null
          id?: string
          lead_id?: string | null
          notes?: string | null
          probability?: number | null
          stage?: string
          title: string
          updated_at?: string
          user_id: string
          value?: number | null
        }
        Update: {
          company_name?: string
          contact_name?: string | null
          created_at?: string
          demo_seed?: boolean
          expected_close_date?: string | null
          id?: string
          lead_id?: string | null
          notes?: string | null
          probability?: number | null
          stage?: string
          title?: string
          updated_at?: string
          user_id?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      deliverability_alerts: {
        Row: {
          alert_type: string
          created_at: string
          domain: string | null
          id: string
          message: string
          notified_at: string | null
          resolved_at: string | null
          sending_account_id: string | null
          severity: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_type: string
          created_at?: string
          domain?: string | null
          id?: string
          message: string
          notified_at?: string | null
          resolved_at?: string | null
          sending_account_id?: string | null
          severity?: string
          status?: string
          user_id: string
        }
        Update: {
          alert_type?: string
          created_at?: string
          domain?: string | null
          id?: string
          message?: string
          notified_at?: string | null
          resolved_at?: string | null
          sending_account_id?: string | null
          severity?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deliverability_alerts_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      deliverability_events: {
        Row: {
          created_at: string
          detail: string | null
          domain: string | null
          event_type: string
          id: string
          metadata: NonNullable<Json>
          occurred_at: string
          sending_account_id: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          domain?: string | null
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          occurred_at?: string
          sending_account_id?: string | null
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          domain?: string | null
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          occurred_at?: string
          sending_account_id?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deliverability_events_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      deliverability_preferences: {
        Row: {
          auto_quarantine_enabled: boolean
          auto_quarantine_threshold: number
          created_at: string
          open_tracking_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_quarantine_enabled?: boolean
          auto_quarantine_threshold?: number
          created_at?: string
          open_tracking_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_quarantine_enabled?: boolean
          auto_quarantine_threshold?: number
          created_at?: string
          open_tracking_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      deliverability_settings: {
        Row: {
          created_at: string
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          created_at?: string
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      demo_email_domains: {
        Row: {
          created_at: string
          domain: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
        }
        Update: {
          created_at?: string
          domain?: string
        }
        Relationships: []
      }
      dmarc_report_records: {
        Row: {
          created_at: string
          disposition: string | null
          dkim_domain: string | null
          dkim_result: string | null
          dkim_selector: string | null
          envelope_from: string | null
          header_from: string | null
          id: string
          message_count: number
          report_id: string
          source_ip: unknown
          spf_domain: string | null
          spf_result: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          disposition?: string | null
          dkim_domain?: string | null
          dkim_result?: string | null
          dkim_selector?: string | null
          envelope_from?: string | null
          header_from?: string | null
          id?: string
          message_count?: number
          report_id: string
          source_ip: unknown
          spf_domain?: string | null
          spf_result?: string | null
        }
        Update: {
          created_at?: string
          disposition?: string | null
          dkim_domain?: string | null
          dkim_result?: string | null
          dkim_selector?: string | null
          envelope_from?: string | null
          header_from?: string | null
          id?: string
          message_count?: number
          report_id?: string
          source_ip?: unknown
          spf_domain?: string | null
          spf_result?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dmarc_report_records_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "dmarc_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      dmarc_reports: {
        Row: {
          created_at: string
          date_range_begin: string
          date_range_end: string
          domain: string
          external_report_id: string
          id: string
          org_email: string | null
          org_name: string | null
          passing_messages: number
          policy_adkim: string | null
          policy_aspf: string | null
          policy_p: string | null
          policy_pct: number | null
          policy_sp: string | null
          received_at: string
          sending_domain_id: string | null
          total_messages: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_range_begin: string
          date_range_end: string
          domain: string
          external_report_id: string
          id?: string
          org_email?: string | null
          org_name?: string | null
          passing_messages?: number
          policy_adkim?: string | null
          policy_aspf?: string | null
          policy_p?: string | null
          policy_pct?: number | null
          policy_sp?: string | null
          received_at?: string
          sending_domain_id?: string | null
          total_messages?: number
          user_id: string
        }
        Update: {
          created_at?: string
          date_range_begin?: string
          date_range_end?: string
          domain?: string
          external_report_id?: string
          id?: string
          org_email?: string | null
          org_name?: string | null
          passing_messages?: number
          policy_adkim?: string | null
          policy_aspf?: string | null
          policy_p?: string | null
          policy_pct?: number | null
          policy_sp?: string | null
          received_at?: string
          sending_domain_id?: string | null
          total_messages?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dmarc_reports_sending_domain_id_fkey"
            columns: ["sending_domain_id"]
            isOneToOne: false
            referencedRelation: "sending_domains"
            referencedColumns: ["id"]
          },
        ]
      }
      email_drafts: {
        Row: {
          body: string | null
          created_at: string | null
          id: string
          lead_id: string | null
          opener_word: string | null
          subject: string | null
          tone: string | null
          trigger_context: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string | null
          id?: string
          lead_id?: string | null
          opener_word?: string | null
          subject?: string | null
          tone?: string | null
          trigger_context?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string | null
          id?: string
          lead_id?: string | null
          opener_word?: string | null
          subject?: string | null
          tone?: string | null
          trigger_context?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_drafts_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      email_open_events: {
        Row: {
          counted: boolean
          created_at: string
          id: string
          occurred_at: string
          seconds_since_send: number | null
          sent_email_id: string | null
          skip_reason: string | null
          tracking_pixel_id: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          counted?: boolean
          created_at?: string
          id?: string
          occurred_at?: string
          seconds_since_send?: number | null
          sent_email_id?: string | null
          skip_reason?: string | null
          tracking_pixel_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          counted?: boolean
          created_at?: string
          id?: string
          occurred_at?: string
          seconds_since_send?: number | null
          sent_email_id?: string | null
          skip_reason?: string | null
          tracking_pixel_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_open_events_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "sent_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_open_events_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "training_examples"
            referencedColumns: ["send_id"]
          },
        ]
      }
      email_optouts: {
        Row: {
          created_at: string | null
          email: string
          id: string
          opted_out_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email: string
          id?: string
          opted_out_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string
          id?: string
          opted_out_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          dedupe_key: string | null
          error_message: string | null
          id: string
          last_opened_at: string | null
          message_id: string | null
          metadata: Json | null
          open_count: number
          opened_at: string | null
          pixel_id: string | null
          recipient_email: string
          reply_to: string | null
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key?: string | null
          error_message?: string | null
          id?: string
          last_opened_at?: string | null
          message_id?: string | null
          metadata?: Json | null
          open_count?: number
          opened_at?: string | null
          pixel_id?: string | null
          recipient_email: string
          reply_to?: string | null
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string | null
          error_message?: string | null
          id?: string
          last_opened_at?: string | null
          message_id?: string | null
          metadata?: Json | null
          open_count?: number
          opened_at?: string | null
          pixel_id?: string | null
          recipient_email?: string
          reply_to?: string | null
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_sequences: {
        Row: {
          ab_test_enabled: boolean | null
          ab_test_split: number | null
          auto_followup: boolean
          brief_id: string | null
          build_id: string | null
          created_at: string
          demo_seed: boolean
          description: string | null
          id: string
          is_agent_followup: boolean
          name: string
          status: string
          total_completed: number | null
          total_enrollments: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ab_test_enabled?: boolean | null
          ab_test_split?: number | null
          auto_followup?: boolean
          brief_id?: string | null
          build_id?: string | null
          created_at?: string
          demo_seed?: boolean
          description?: string | null
          id?: string
          is_agent_followup?: boolean
          name: string
          status?: string
          total_completed?: number | null
          total_enrollments?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ab_test_enabled?: boolean | null
          ab_test_split?: number | null
          auto_followup?: boolean
          brief_id?: string | null
          build_id?: string | null
          created_at?: string
          demo_seed?: boolean
          description?: string | null
          id?: string
          is_agent_followup?: boolean
          name?: string
          status?: string
          total_completed?: number | null
          total_enrollments?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_sequences_brief_id_fkey"
            columns: ["brief_id"]
            isOneToOne: false
            referencedRelation: "campaign_briefs"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          body_html: string
          body_text: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          subject: string
          updated_at: string
          variables: string[] | null
        }
        ComputedFields: never
        Insert: {
          body_html: string
          body_text?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          subject: string
          updated_at?: string
          variables?: string[] | null
        }
        Update: {
          body_html?: string
          body_text?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          subject?: string
          updated_at?: string
          variables?: string[] | null
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      enrichment_history: {
        Row: {
          enriched_at: string
          error_message: string | null
          fields_enriched: string[]
          id: string
          lead_id: string
          source: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          enriched_at?: string
          error_message?: string | null
          fields_enriched?: string[]
          id?: string
          lead_id: string
          source?: string
          status?: string
          user_id: string
        }
        Update: {
          enriched_at?: string
          error_message?: string | null
          fields_enriched?: string[]
          id?: string
          lead_id?: string
          source?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrichment_history_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      fcm_tokens: {
        Row: {
          created_at: string
          id: string
          last_seen_at: string
          platform: string
          token: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_seen_at?: string
          platform?: string
          token: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_seen_at?: string
          platform?: string
          token?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      feature_flags: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_enabled: boolean
          name: string
          rollout_percentage: number | null
          target_plans: string[] | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_enabled?: boolean
          name: string
          rollout_percentage?: number | null
          target_plans?: string[] | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_enabled?: boolean
          name?: string
          rollout_percentage?: number | null
          target_plans?: string[] | null
          updated_at?: string
        }
        Relationships: []
      }
      icp_profiles: {
        Row: {
          budget_authority: string[] | null
          business_model: string[] | null
          buying_signals: Json | null
          company_age_range: string[] | null
          company_size_max: number | null
          company_size_min: number | null
          competitor_tools: Json | null
          created_at: string
          customer_examples: string | null
          deal_size_range: string[] | null
          demo_seed: boolean
          departments: Json | null
          disqualifiers: string | null
          event_triggers: Json | null
          exclude_b2c: boolean
          exclude_company_sizes: Json | null
          exclude_domains: Json | null
          exclude_geographies: Json | null
          exclude_headcount_ceiling: number | null
          exclude_industries: Json | null
          exclude_keywords: Json | null
          exclude_non_english: boolean
          exclude_regulated: NonNullable<Json>
          exclude_tech_stack: Json | null
          exclude_titles: Json | null
          funding_stages: Json | null
          geographies: Json | null
          growth_stage: string[] | null
          hiring_signals: Json | null
          id: string
          industries: Json | null
          intent_keywords: Json | null
          name: string
          notes: string | null
          objections: Json | null
          pain_points: Json | null
          preferred_channels: Json | null
          revenue_range: string[] | null
          sales_cycle: string[] | null
          scoring_weights: Json | null
          seniority_levels: Json | null
          success_metrics: Json | null
          target_titles: Json | null
          tech_stack: Json | null
          updated_at: string
          use_cases: Json | null
          user_id: string
          value_proposition: string | null
        }
        ComputedFields: never
        Insert: {
          budget_authority?: string[] | null
          business_model?: string[] | null
          buying_signals?: Json | null
          company_age_range?: string[] | null
          company_size_max?: number | null
          company_size_min?: number | null
          competitor_tools?: Json | null
          created_at?: string
          customer_examples?: string | null
          deal_size_range?: string[] | null
          demo_seed?: boolean
          departments?: Json | null
          disqualifiers?: string | null
          event_triggers?: Json | null
          exclude_b2c?: boolean
          exclude_company_sizes?: Json | null
          exclude_domains?: Json | null
          exclude_geographies?: Json | null
          exclude_headcount_ceiling?: number | null
          exclude_industries?: Json | null
          exclude_keywords?: Json | null
          exclude_non_english?: boolean
          exclude_regulated?: NonNullable<Json>
          exclude_tech_stack?: Json | null
          exclude_titles?: Json | null
          funding_stages?: Json | null
          geographies?: Json | null
          growth_stage?: string[] | null
          hiring_signals?: Json | null
          id?: string
          industries?: Json | null
          intent_keywords?: Json | null
          name: string
          notes?: string | null
          objections?: Json | null
          pain_points?: Json | null
          preferred_channels?: Json | null
          revenue_range?: string[] | null
          sales_cycle?: string[] | null
          scoring_weights?: Json | null
          seniority_levels?: Json | null
          success_metrics?: Json | null
          target_titles?: Json | null
          tech_stack?: Json | null
          updated_at?: string
          use_cases?: Json | null
          user_id: string
          value_proposition?: string | null
        }
        Update: {
          budget_authority?: string[] | null
          business_model?: string[] | null
          buying_signals?: Json | null
          company_age_range?: string[] | null
          company_size_max?: number | null
          company_size_min?: number | null
          competitor_tools?: Json | null
          created_at?: string
          customer_examples?: string | null
          deal_size_range?: string[] | null
          demo_seed?: boolean
          departments?: Json | null
          disqualifiers?: string | null
          event_triggers?: Json | null
          exclude_b2c?: boolean
          exclude_company_sizes?: Json | null
          exclude_domains?: Json | null
          exclude_geographies?: Json | null
          exclude_headcount_ceiling?: number | null
          exclude_industries?: Json | null
          exclude_keywords?: Json | null
          exclude_non_english?: boolean
          exclude_regulated?: NonNullable<Json>
          exclude_tech_stack?: Json | null
          exclude_titles?: Json | null
          funding_stages?: Json | null
          geographies?: Json | null
          growth_stage?: string[] | null
          hiring_signals?: Json | null
          id?: string
          industries?: Json | null
          intent_keywords?: Json | null
          name?: string
          notes?: string | null
          objections?: Json | null
          pain_points?: Json | null
          preferred_channels?: Json | null
          revenue_range?: string[] | null
          sales_cycle?: string[] | null
          scoring_weights?: Json | null
          seniority_levels?: Json | null
          success_metrics?: Json | null
          target_titles?: Json | null
          tech_stack?: Json | null
          updated_at?: string
          use_cases?: Json | null
          user_id?: string
          value_proposition?: string | null
        }
        Relationships: []
      }
      icp_versions: {
        Row: {
          changed_by: string | null
          created_at: string
          icp_profile_id: string
          id: string
          snapshot: NonNullable<Json>
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          icp_profile_id: string
          id?: string
          snapshot: NonNullable<Json>
          user_id: string
          version: number
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          icp_profile_id?: string
          id?: string
          snapshot?: NonNullable<Json>
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "icp_versions_icp_profile_id_fkey"
            columns: ["icp_profile_id"]
            isOneToOne: false
            referencedRelation: "icp_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      import_history: {
        Row: {
          failed_count: number
          field_mappings: Json | null
          id: string
          import_type: string
          imported_at: string
          leads_count: number
          search_query: string | null
          source: string
          success_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          failed_count?: number
          field_mappings?: Json | null
          id?: string
          import_type?: string
          imported_at?: string
          leads_count?: number
          search_query?: string | null
          source: string
          success_count?: number
          user_id: string
        }
        Update: {
          failed_count?: number
          field_mappings?: Json | null
          id?: string
          import_type?: string
          imported_at?: string
          leads_count?: number
          search_query?: string | null
          source?: string
          success_count?: number
          user_id?: string
        }
        Relationships: []
      }
      inbox_sync_cursors: {
        Row: {
          consecutive_failures: number
          last_attempt_at: string | null
          last_error: string | null
          last_success_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          user_id: string
        }
        Update: {
          consecutive_failures?: number
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_sync_cursors_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_sync_lock: {
        Row: {
          id: number
          locked_until: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          locked_until?: string | null
        }
        Update: {
          id?: number
          locked_until?: string | null
        }
        Relationships: []
      }
      integrations: {
        Row: {
          config: NonNullable<Json>
          connected_email: string | null
          created_at: string
          id: string
          integration_id: string
          integration_name: string
          is_active: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          connected_email?: string | null
          created_at?: string
          id?: string
          integration_id: string
          integration_name: string
          is_active?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          config?: NonNullable<Json>
          connected_email?: string | null
          created_at?: string
          id?: string
          integration_id?: string
          integration_name?: string
          is_active?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      lead_channel_identities: {
        Row: {
          channel: string
          connection_degree: number | null
          consent_evidence: string | null
          consent_recorded_at: string | null
          consent_recorded_by: string | null
          consent_source: string | null
          created_at: string
          external_id: string
          id: string
          lead_id: string
          linkedin_slug: string | null
          match_method: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          connection_degree?: number | null
          consent_evidence?: string | null
          consent_recorded_at?: string | null
          consent_recorded_by?: string | null
          consent_source?: string | null
          created_at?: string
          external_id: string
          id?: string
          lead_id: string
          linkedin_slug?: string | null
          match_method: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          channel?: string
          connection_degree?: number | null
          consent_evidence?: string | null
          consent_recorded_at?: string | null
          consent_recorded_by?: string | null
          consent_source?: string | null
          created_at?: string
          external_id?: string
          id?: string
          lead_id?: string
          linkedin_slug?: string | null
          match_method?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_channel_identities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_decision_events: {
        Row: {
          automation_review: string | null
          avg_confidence: number | null
          created_at: string
          email_priority: string | null
          error_kind: string | null
          id: string
          latency_ms: number | null
          lead_id: string | null
          provider: string
          provider_model: string | null
          send_recommendation: string | null
          status: string
          trigger_source: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          automation_review?: string | null
          avg_confidence?: number | null
          created_at?: string
          email_priority?: string | null
          error_kind?: string | null
          id?: string
          latency_ms?: number | null
          lead_id?: string | null
          provider?: string
          provider_model?: string | null
          send_recommendation?: string | null
          status: string
          trigger_source?: string | null
          user_id?: string | null
        }
        Update: {
          automation_review?: string | null
          avg_confidence?: number | null
          created_at?: string
          email_priority?: string | null
          error_kind?: string | null
          id?: string
          latency_ms?: number | null
          lead_id?: string | null
          provider?: string
          provider_model?: string | null
          send_recommendation?: string | null
          status?: string
          trigger_source?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      lead_decisions: {
        Row: {
          automation_review: string | null
          automation_review_confidence: number | null
          buying_intent: string | null
          buying_intent_confidence: number | null
          campaign_id: string | null
          created_at: string
          cta_strategy: string | null
          cta_strategy_confidence: number | null
          email_priority: string | null
          email_priority_confidence: number | null
          error_message: string | null
          evaluated_at: string
          follow_up_timing: string | null
          follow_up_timing_confidence: number | null
          icp_fit: string | null
          icp_fit_confidence: number | null
          id: string
          input_fingerprint: string | null
          input_snapshot: Json | null
          latency_ms: number | null
          lead_id: string
          personalization_depth: string | null
          personalization_depth_confidence: number | null
          provider: string
          provider_model: string | null
          raw_response: Json | null
          send_recommendation: string | null
          send_recommendation_confidence: number | null
          sequence_length: string | null
          sequence_length_confidence: number | null
          status: string
          subject_strategy: string | null
          subject_strategy_confidence: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          automation_review?: string | null
          automation_review_confidence?: number | null
          buying_intent?: string | null
          buying_intent_confidence?: number | null
          campaign_id?: string | null
          created_at?: string
          cta_strategy?: string | null
          cta_strategy_confidence?: number | null
          email_priority?: string | null
          email_priority_confidence?: number | null
          error_message?: string | null
          evaluated_at?: string
          follow_up_timing?: string | null
          follow_up_timing_confidence?: number | null
          icp_fit?: string | null
          icp_fit_confidence?: number | null
          id?: string
          input_fingerprint?: string | null
          input_snapshot?: Json | null
          latency_ms?: number | null
          lead_id: string
          personalization_depth?: string | null
          personalization_depth_confidence?: number | null
          provider?: string
          provider_model?: string | null
          raw_response?: Json | null
          send_recommendation?: string | null
          send_recommendation_confidence?: number | null
          sequence_length?: string | null
          sequence_length_confidence?: number | null
          status?: string
          subject_strategy?: string | null
          subject_strategy_confidence?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          automation_review?: string | null
          automation_review_confidence?: number | null
          buying_intent?: string | null
          buying_intent_confidence?: number | null
          campaign_id?: string | null
          created_at?: string
          cta_strategy?: string | null
          cta_strategy_confidence?: number | null
          email_priority?: string | null
          email_priority_confidence?: number | null
          error_message?: string | null
          evaluated_at?: string
          follow_up_timing?: string | null
          follow_up_timing_confidence?: number | null
          icp_fit?: string | null
          icp_fit_confidence?: number | null
          id?: string
          input_fingerprint?: string | null
          input_snapshot?: Json | null
          latency_ms?: number | null
          lead_id?: string
          personalization_depth?: string | null
          personalization_depth_confidence?: number | null
          provider?: string
          provider_model?: string | null
          raw_response?: Json | null
          send_recommendation?: string | null
          send_recommendation_confidence?: number | null
          sequence_length?: string | null
          sequence_length_confidence?: number | null
          status?: string
          subject_strategy?: string | null
          subject_strategy_confidence?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_decisions_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_feature_snapshots: {
        Row: {
          buying_intent: string | null
          buying_intent_confidence: number | null
          campaign_id: string | null
          captured_at: string
          company_size_band: string | null
          country: string | null
          department: string | null
          email_priority: string | null
          email_priority_confidence: number | null
          email_verification_status: string | null
          features_raw: Json | null
          fit_score: number | null
          icp_fit: string | null
          icp_fit_confidence: number | null
          icp_profile_id: string | null
          id: string
          industry: string | null
          intent_score: number | null
          lead_id: string | null
          scorer: string | null
          scorer_version: string | null
          send_recommendation: string | null
          send_recommendation_confidence: number | null
          seniority: string | null
          signal_count: number | null
          signal_recency_days: number | null
          signal_score: number | null
          signal_types: string[] | null
          source: string | null
          strongest_signal_type: string | null
          tier: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          buying_intent?: string | null
          buying_intent_confidence?: number | null
          campaign_id?: string | null
          captured_at?: string
          company_size_band?: string | null
          country?: string | null
          department?: string | null
          email_priority?: string | null
          email_priority_confidence?: number | null
          email_verification_status?: string | null
          features_raw?: Json | null
          fit_score?: number | null
          icp_fit?: string | null
          icp_fit_confidence?: number | null
          icp_profile_id?: string | null
          id?: string
          industry?: string | null
          intent_score?: number | null
          lead_id?: string | null
          scorer?: string | null
          scorer_version?: string | null
          send_recommendation?: string | null
          send_recommendation_confidence?: number | null
          seniority?: string | null
          signal_count?: number | null
          signal_recency_days?: number | null
          signal_score?: number | null
          signal_types?: string[] | null
          source?: string | null
          strongest_signal_type?: string | null
          tier?: string | null
          user_id: string
        }
        Update: {
          buying_intent?: string | null
          buying_intent_confidence?: number | null
          campaign_id?: string | null
          captured_at?: string
          company_size_band?: string | null
          country?: string | null
          department?: string | null
          email_priority?: string | null
          email_priority_confidence?: number | null
          email_verification_status?: string | null
          features_raw?: Json | null
          fit_score?: number | null
          icp_fit?: string | null
          icp_fit_confidence?: number | null
          icp_profile_id?: string | null
          id?: string
          industry?: string | null
          intent_score?: number | null
          lead_id?: string | null
          scorer?: string | null
          scorer_version?: string | null
          send_recommendation?: string | null
          send_recommendation_confidence?: number | null
          seniority?: string | null
          signal_count?: number | null
          signal_recency_days?: number | null
          signal_score?: number | null
          signal_types?: string[] | null
          source?: string | null
          strongest_signal_type?: string | null
          tier?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_feature_snapshots_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_index: {
        Row: {
          canonical_domain: string | null
          canonical_industry: string | null
          canonical_title: string | null
          city: string | null
          company_id: string | null
          contact_id: string | null
          country: string | null
          created_at: string
          data_quality_score: number | null
          employee_bucket: string | null
          id: string
          is_active: boolean
          last_refreshed_at: string | null
          last_verified_at: string | null
          region: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          canonical_domain?: string | null
          canonical_industry?: string | null
          canonical_title?: string | null
          city?: string | null
          company_id?: string | null
          contact_id?: string | null
          country?: string | null
          created_at?: string
          data_quality_score?: number | null
          employee_bucket?: string | null
          id?: string
          is_active?: boolean
          last_refreshed_at?: string | null
          last_verified_at?: string | null
          region?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          canonical_domain?: string | null
          canonical_industry?: string | null
          canonical_title?: string | null
          city?: string | null
          company_id?: string | null
          contact_id?: string | null
          country?: string | null
          created_at?: string
          data_quality_score?: number | null
          employee_bucket?: string | null
          id?: string
          is_active?: boolean
          last_refreshed_at?: string | null
          last_verified_at?: string | null
          region?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_index_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_index_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_scores: {
        Row: {
          contact_id: string
          created_at: string
          enrichment_score: number | null
          explanation: string | null
          icp_score: number | null
          id: string
          intent_score: number | null
          overall_score: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          enrichment_score?: number | null
          explanation?: string | null
          icp_score?: number | null
          id?: string
          intent_score?: number | null
          overall_score?: number | null
          user_id: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          enrichment_score?: number | null
          explanation?: string | null
          icp_score?: number | null
          id?: string
          intent_score?: number | null
          overall_score?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_scores_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_search_presets: {
        Row: {
          created_at: string
          filters: NonNullable<Json>
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          filters?: NonNullable<Json>
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          filters?: NonNullable<Json>
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          annual_revenue: string | null
          company_description: string | null
          company_id: string | null
          company_linkedin: string | null
          company_name: string
          company_size: string | null
          company_website: string | null
          contact_email: string | null
          contact_name: string
          contact_phone: string | null
          contact_phone_type: string | null
          country: string | null
          created_at: string
          demo_seed: boolean
          department: string | null
          email_verification_status: string | null
          email_verified: boolean | null
          email_verified_at: string | null
          employee_count: string | null
          engagement_state: string | null
          enriched_at: string | null
          enrichment_status: string | null
          fit_score: number | null
          icp_score: number | null
          id: string
          industry: string | null
          intent_label: string | null
          intent_reasons: string[] | null
          intent_score: number | null
          job_title: string | null
          last_contacted_at: string | null
          lead_status: string
          linkedin_url: string | null
          notes: string | null
          pipeline_stage: string
          recommended_angle: string | null
          research_brief: Json | null
          research_confidence: string | null
          research_inputs: string | null
          research_sources: string[] | null
          researched_at: string | null
          score_breakdown: Json | null
          score_changed_at: string | null
          score_reason: string | null
          scored_at: string | null
          seniority: string | null
          signal_date: string | null
          signal_layers: Json | null
          signal_score: number | null
          signal_type: string | null
          signals: string[] | null
          source: string | null
          technologies: string[] | null
          tier: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          annual_revenue?: string | null
          company_description?: string | null
          company_id?: string | null
          company_linkedin?: string | null
          company_name: string
          company_size?: string | null
          company_website?: string | null
          contact_email?: string | null
          contact_name: string
          contact_phone?: string | null
          contact_phone_type?: string | null
          country?: string | null
          created_at?: string
          demo_seed?: boolean
          department?: string | null
          email_verification_status?: string | null
          email_verified?: boolean | null
          email_verified_at?: string | null
          employee_count?: string | null
          engagement_state?: string | null
          enriched_at?: string | null
          enrichment_status?: string | null
          fit_score?: number | null
          icp_score?: number | null
          id?: string
          industry?: string | null
          intent_label?: string | null
          intent_reasons?: string[] | null
          intent_score?: number | null
          job_title?: string | null
          last_contacted_at?: string | null
          lead_status?: string
          linkedin_url?: string | null
          notes?: string | null
          pipeline_stage?: string
          recommended_angle?: string | null
          research_brief?: Json | null
          research_confidence?: string | null
          research_inputs?: string | null
          research_sources?: string[] | null
          researched_at?: string | null
          score_breakdown?: Json | null
          score_changed_at?: string | null
          score_reason?: string | null
          scored_at?: string | null
          seniority?: string | null
          signal_date?: string | null
          signal_layers?: Json | null
          signal_score?: number | null
          signal_type?: string | null
          signals?: string[] | null
          source?: string | null
          technologies?: string[] | null
          tier?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          annual_revenue?: string | null
          company_description?: string | null
          company_id?: string | null
          company_linkedin?: string | null
          company_name?: string
          company_size?: string | null
          company_website?: string | null
          contact_email?: string | null
          contact_name?: string
          contact_phone?: string | null
          contact_phone_type?: string | null
          country?: string | null
          created_at?: string
          demo_seed?: boolean
          department?: string | null
          email_verification_status?: string | null
          email_verified?: boolean | null
          email_verified_at?: string | null
          employee_count?: string | null
          engagement_state?: string | null
          enriched_at?: string | null
          enrichment_status?: string | null
          fit_score?: number | null
          icp_score?: number | null
          id?: string
          industry?: string | null
          intent_label?: string | null
          intent_reasons?: string[] | null
          intent_score?: number | null
          job_title?: string | null
          last_contacted_at?: string | null
          lead_status?: string
          linkedin_url?: string | null
          notes?: string | null
          pipeline_stage?: string
          recommended_angle?: string | null
          research_brief?: Json | null
          research_confidence?: string | null
          research_inputs?: string | null
          research_sources?: string[] | null
          researched_at?: string | null
          score_breakdown?: Json | null
          score_changed_at?: string | null
          score_reason?: string | null
          scored_at?: string | null
          seniority?: string | null
          signal_date?: string | null
          signal_layers?: Json | null
          signal_score?: number | null
          signal_type?: string | null
          signals?: string[] | null
          source?: string | null
          technologies?: string[] | null
          tier?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      login_history: {
        Row: {
          created_at: string
          id: string
          ip_address: string | null
          login_method: string
          status: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_address?: string | null
          login_method?: string
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          ip_address?: string | null
          login_method?: string
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      mailbox_quarantine_log: {
        Row: {
          action: string
          automatic: boolean
          created_at: string
          id: string
          mailbox_email: string
          reason: string
          redistributed_to: NonNullable<Json>
          reputation_score: number | null
          sending_account_id: string | null
          threshold: number | null
          user_id: string
          volume_redistributed: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          automatic?: boolean
          created_at?: string
          id?: string
          mailbox_email: string
          reason: string
          redistributed_to?: NonNullable<Json>
          reputation_score?: number | null
          sending_account_id?: string | null
          threshold?: number | null
          user_id: string
          volume_redistributed?: number | null
        }
        Update: {
          action?: string
          automatic?: boolean
          created_at?: string
          id?: string
          mailbox_email?: string
          reason?: string
          redistributed_to?: NonNullable<Json>
          reputation_score?: number | null
          sending_account_id?: string | null
          threshold?: number | null
          user_id?: string
          volume_redistributed?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mailbox_quarantine_log_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      mailbox_warmup: {
        Row: {
          created_at: string
          current_week: number | null
          email: string
          id: string
          start_date: string | null
          user_id: string
          warmup_active: boolean | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_week?: number | null
          email: string
          id?: string
          start_date?: string | null
          user_id: string
          warmup_active?: boolean | null
        }
        Update: {
          created_at?: string
          current_week?: number | null
          email?: string
          id?: string
          start_date?: string | null
          user_id?: string
          warmup_active?: boolean | null
        }
        Relationships: []
      }
      mailchimp_signup_imports: {
        Row: {
          attempts: number
          consent_source: string
          consent_version: string
          created_at: string
          error: string | null
          member_status: string | null
          opted_in: boolean
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          consent_source?: string
          consent_version?: string
          created_at?: string
          error?: string | null
          member_status?: string | null
          opted_in: boolean
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attempts?: number
          consent_source?: string
          consent_version?: string
          created_at?: string
          error?: string | null
          member_status?: string | null
          opted_in?: boolean
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mailchimp_signup_imports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_call_log: {
        Row: {
          created_at: string
          id: number
          tool: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          tool: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: never
          tool?: string
          user_id?: string
        }
        Relationships: []
      }
      message_blocks: {
        Row: {
          category: string
          content: string
          created_at: string
          id: string
          is_shared: boolean
          name: string
          updated_at: string
          use_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          content: string
          created_at?: string
          id?: string
          is_shared?: boolean
          name: string
          updated_at?: string
          use_count?: number
          user_id: string
        }
        Update: {
          category?: string
          content?: string
          created_at?: string
          id?: string
          is_shared?: boolean
          name?: string
          updated_at?: string
          use_count?: number
          user_id?: string
        }
        Relationships: []
      }
      objection_entries: {
        Row: {
          competitor_name: string | null
          created_at: string
          do_not_say: string[]
          id: string
          label: string | null
          positioning: string | null
          proof_points: NonNullable<Json>
          strengths: string | null
          talk_track: string | null
          trigger_terms: string[]
          type: string
          updated_at: string
          user_id: string
          weaknesses: string | null
        }
        ComputedFields: never
        Insert: {
          competitor_name?: string | null
          created_at?: string
          do_not_say?: string[]
          id?: string
          label?: string | null
          positioning?: string | null
          proof_points?: NonNullable<Json>
          strengths?: string | null
          talk_track?: string | null
          trigger_terms?: string[]
          type: string
          updated_at?: string
          user_id: string
          weaknesses?: string | null
        }
        Update: {
          competitor_name?: string | null
          created_at?: string
          do_not_say?: string[]
          id?: string
          label?: string | null
          positioning?: string | null
          proof_points?: NonNullable<Json>
          strengths?: string | null
          talk_track?: string | null
          trigger_terms?: string[]
          type?: string
          updated_at?: string
          user_id?: string
          weaknesses?: string | null
        }
        Relationships: []
      }
      onboarding_progress: {
        Row: {
          added_first_lead: boolean
          completed_profile: boolean
          completed_tour: boolean
          created_at: string
          created_first_deal: boolean
          id: string
          onboarding_completed: boolean
          set_up_integration: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_first_lead?: boolean
          completed_profile?: boolean
          completed_tour?: boolean
          created_at?: string
          created_first_deal?: boolean
          id?: string
          onboarding_completed?: boolean
          set_up_integration?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          added_first_lead?: boolean
          completed_profile?: boolean
          completed_tour?: boolean
          created_at?: string
          created_first_deal?: boolean
          id?: string
          onboarding_completed?: boolean
          set_up_integration?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      onboarding_responses: {
        Row: {
          company_type: string | null
          completed_at: string | null
          created_at: string
          current_tooling: string | null
          discovery_channel: string | null
          discovery_channel_other: string | null
          goals: NonNullable<Json>
          id: string
          monthly_prospect_volume: string | null
          role: string | null
          team_size: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_type?: string | null
          completed_at?: string | null
          created_at?: string
          current_tooling?: string | null
          discovery_channel?: string | null
          discovery_channel_other?: string | null
          goals?: NonNullable<Json>
          id?: string
          monthly_prospect_volume?: string | null
          role?: string | null
          team_size?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          company_type?: string | null
          completed_at?: string | null
          created_at?: string
          current_tooling?: string | null
          discovery_channel?: string | null
          discovery_channel_other?: string | null
          goals?: NonNullable<Json>
          id?: string
          monthly_prospect_volume?: string | null
          role?: string | null
          team_size?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outbound_durable_runs: {
        Row: {
          enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outbound_gate_canary: {
        Row: {
          enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outbound_run_steps: {
        Row: {
          attempt_count: number
          created_at: string
          id: string
          lead_id: string
          lease_expires_at: string | null
          lease_owner: string | null
          payload: Json | null
          phase: string
          run_id: string
          status: string
          subject_key: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          created_at?: string
          id?: string
          lead_id: string
          lease_expires_at?: string | null
          lease_owner?: string | null
          payload?: Json | null
          phase: string
          run_id: string
          status?: string
          subject_key: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attempt_count?: number
          created_at?: string
          id?: string
          lead_id?: string
          lease_expires_at?: string | null
          lease_owner?: string | null
          payload?: Json | null
          phase?: string
          run_id?: string
          status?: string
          subject_key?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outbound_runs: {
        Row: {
          created_at: string
          id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outbound_verdicts: {
        Row: {
          body: string
          content_hash: string
          created_at: string
          findings: NonNullable<Json>
          gate_status: string
          id: string
          lead_id: string | null
          prompt_hash: string
          rubric: Json | null
          rubric_availability: string
          rubric_prompt_hash: string
          sent_email_id: string | null
          shadow: boolean
          shadow_mismatch: boolean
          subject: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          content_hash: string
          created_at?: string
          findings?: NonNullable<Json>
          gate_status: string
          id?: string
          lead_id?: string | null
          prompt_hash: string
          rubric?: Json | null
          rubric_availability: string
          rubric_prompt_hash: string
          sent_email_id?: string | null
          shadow?: boolean
          shadow_mismatch?: boolean
          subject: string
          user_id: string
        }
        Update: {
          body?: string
          content_hash?: string
          created_at?: string
          findings?: NonNullable<Json>
          gate_status?: string
          id?: string
          lead_id?: string | null
          prompt_hash?: string
          rubric?: Json | null
          rubric_availability?: string
          rubric_prompt_hash?: string
          sent_email_id?: string | null
          shadow?: boolean
          shadow_mismatch?: boolean
          subject?: string
          user_id?: string
        }
        Relationships: []
      }
      outcome_consent_log: {
        Row: {
          consent: boolean
          decided_at: string
          id: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consent: boolean
          decided_at?: string
          id?: string
          source?: string
          user_id: string
        }
        Update: {
          consent?: boolean
          decided_at?: string
          id?: string
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      payoff_bank: {
        Row: {
          asserts_stat: boolean
          content: string
          created_at: string
          id: string
          source_of_truth: string | null
          source_url: string | null
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asserts_stat?: boolean
          content: string
          created_at?: string
          id?: string
          source_of_truth?: string | null
          source_url?: string | null
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          asserts_stat?: boolean
          content?: string
          created_at?: string
          id?: string
          source_of_truth?: string | null
          source_url?: string | null
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      personas: {
        Row: {
          created_at: string
          demo_seed: boolean
          function: string | null
          id: string
          label: string
          required: boolean
          seniority_band: string | null
          sort_order: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          demo_seed?: boolean
          function?: string | null
          id?: string
          label: string
          required?: boolean
          seniority_band?: string | null
          sort_order?: number
          user_id: string
        }
        Update: {
          created_at?: string
          demo_seed?: boolean
          function?: string | null
          id?: string
          label?: string
          required?: boolean
          seniority_band?: string | null
          sort_order?: number
          user_id?: string
        }
        Relationships: []
      }
      placement_results: {
        Row: {
          created_at: string
          detail: string | null
          dkim_result: string | null
          dmarc_result: string | null
          id: string
          observed_at: string | null
          placement: string
          provider: string
          seed_mailbox: string | null
          spf_result: string | null
          tab: string | null
          test_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          dkim_result?: string | null
          dmarc_result?: string | null
          id?: string
          observed_at?: string | null
          placement?: string
          provider: string
          seed_mailbox?: string | null
          spf_result?: string | null
          tab?: string | null
          test_id: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          dkim_result?: string | null
          dmarc_result?: string | null
          id?: string
          observed_at?: string | null
          placement?: string
          provider?: string
          seed_mailbox?: string | null
          spf_result?: string | null
          tab?: string | null
          test_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "placement_results_test_id_fkey"
            columns: ["test_id"]
            isOneToOne: false
            referencedRelation: "placement_tests"
            referencedColumns: ["id"]
          },
        ]
      }
      placement_tests: {
        Row: {
          completed_at: string | null
          created_at: string
          id: string
          seed_email: string | null
          sending_account_id: string | null
          status: string
          subject: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          id?: string
          seed_email?: string | null
          sending_account_id?: string | null
          status?: string
          subject?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          id?: string
          seed_email?: string | null
          sending_account_id?: string | null
          status?: string
          subject?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "placement_tests_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          agent_autonomy: string
          avatar_path: string | null
          business_description: string | null
          company_name: string | null
          created_at: string
          display_name: string | null
          email: string
          email_signature: string | null
          full_name: string | null
          id: string
          include_compliance_footer: boolean | null
          include_unsubscribe: boolean | null
          job_title: string | null
          last_sign_in_at: string | null
          outcome_consent: boolean | null
          outcome_consent_decided_at: string | null
          physical_address: string | null
          signature_source: string | null
          signup_source: string | null
          social_proof: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_autonomy?: string
          avatar_path?: string | null
          business_description?: string | null
          company_name?: string | null
          created_at?: string
          display_name?: string | null
          email: string
          email_signature?: string | null
          full_name?: string | null
          id: string
          include_compliance_footer?: boolean | null
          include_unsubscribe?: boolean | null
          job_title?: string | null
          last_sign_in_at?: string | null
          outcome_consent?: boolean | null
          outcome_consent_decided_at?: string | null
          physical_address?: string | null
          signature_source?: string | null
          signup_source?: string | null
          social_proof?: string | null
          updated_at?: string
        }
        Update: {
          agent_autonomy?: string
          avatar_path?: string | null
          business_description?: string | null
          company_name?: string | null
          created_at?: string
          display_name?: string | null
          email?: string
          email_signature?: string | null
          full_name?: string | null
          id?: string
          include_compliance_footer?: boolean | null
          include_unsubscribe?: boolean | null
          job_title?: string | null
          last_sign_in_at?: string | null
          outcome_consent?: boolean | null
          outcome_consent_decided_at?: string | null
          physical_address?: string | null
          signature_source?: string | null
          signup_source?: string | null
          social_proof?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          endpoint: string
          id: string
          p256dh_key: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_key: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh_key: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh_key?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      queue_tenant_turn: {
        Row: {
          last_served_at: string
          queue: string
          served_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_served_at?: string
          queue: string
          served_count?: number
          user_id: string
        }
        Update: {
          last_served_at?: string
          queue?: string
          served_count?: number
          user_id?: string
        }
        Relationships: []
      }
      rate_limit_buckets: {
        Row: {
          api_key_id: string
          created_at: string
          endpoint: string
          id: string
          last_refill_at: string
          tokens: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_key_id: string
          created_at?: string
          endpoint: string
          id?: string
          last_refill_at?: string
          tokens?: number
          updated_at?: string
        }
        Update: {
          api_key_id?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_refill_at?: string
          tokens?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_limit_buckets_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      re_engagement_log: {
        Row: {
          attempted_at: string
          created_at: string
          days_inactive: number | null
          eligibility_reason: string
          error_message: string | null
          id: string
          last_sign_in_at: string | null
          recipient_email: string
          status: string
          triggered_by: string | null
          triggered_manually: boolean
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          created_at?: string
          days_inactive?: number | null
          eligibility_reason: string
          error_message?: string | null
          id?: string
          last_sign_in_at?: string | null
          recipient_email: string
          status: string
          triggered_by?: string | null
          triggered_manually?: boolean
          user_id?: string | null
        }
        Update: {
          attempted_at?: string
          created_at?: string
          days_inactive?: number | null
          eligibility_reason?: string
          error_message?: string | null
          id?: string
          last_sign_in_at?: string | null
          recipient_email?: string
          status?: string
          triggered_by?: string | null
          triggered_manually?: boolean
          user_id?: string | null
        }
        Relationships: []
      }
      reply_analysis: {
        Row: {
          agent_claimed_at: string | null
          agent_reply_sent_at: string | null
          analyzed_at: string
          check_back_at: string | null
          classifier_version: string | null
          created_at: string
          detected_signals: Json | null
          id: string
          intent_classification: string | null
          intent_score: number | null
          label_confidence: number | null
          lead_id: string | null
          objection_type: string | null
          outcome_label: string | null
          processed_by_agent: boolean | null
          reply_content: string | null
          requires_human_action: boolean
          sent_email_id: string | null
          suggested_reply: string | null
          triage_category: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_claimed_at?: string | null
          agent_reply_sent_at?: string | null
          analyzed_at?: string
          check_back_at?: string | null
          classifier_version?: string | null
          created_at?: string
          detected_signals?: Json | null
          id?: string
          intent_classification?: string | null
          intent_score?: number | null
          label_confidence?: number | null
          lead_id?: string | null
          objection_type?: string | null
          outcome_label?: string | null
          processed_by_agent?: boolean | null
          reply_content?: string | null
          requires_human_action?: boolean
          sent_email_id?: string | null
          suggested_reply?: string | null
          triage_category?: string | null
          user_id: string
        }
        Update: {
          agent_claimed_at?: string | null
          agent_reply_sent_at?: string | null
          analyzed_at?: string
          check_back_at?: string | null
          classifier_version?: string | null
          created_at?: string
          detected_signals?: Json | null
          id?: string
          intent_classification?: string | null
          intent_score?: number | null
          label_confidence?: number | null
          lead_id?: string | null
          objection_type?: string | null
          outcome_label?: string | null
          processed_by_agent?: boolean | null
          reply_content?: string | null
          requires_human_action?: boolean
          sent_email_id?: string | null
          suggested_reply?: string | null
          triage_category?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_analysis_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_analysis_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "sent_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_analysis_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "training_examples"
            referencedColumns: ["send_id"]
          },
        ]
      }
      reply_label_overrides: {
        Row: {
          created_at: string
          id: string
          note: string | null
          objection_type: string | null
          outcome_label: string
          reply_analysis_id: string
          sent_email_id: string | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          note?: string | null
          objection_type?: string | null
          outcome_label: string
          reply_analysis_id: string
          sent_email_id?: string | null
          source?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          note?: string | null
          objection_type?: string | null
          outcome_label?: string
          reply_analysis_id?: string
          sent_email_id?: string | null
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_label_overrides_reply_analysis_id_fkey"
            columns: ["reply_analysis_id"]
            isOneToOne: false
            referencedRelation: "reply_analysis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_label_overrides_reply_analysis_id_fkey"
            columns: ["reply_analysis_id"]
            isOneToOne: false
            referencedRelation: "reply_labels_resolved"
            referencedColumns: ["reply_analysis_id"]
          },
          {
            foreignKeyName: "reply_label_overrides_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "sent_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_label_overrides_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "training_examples"
            referencedColumns: ["send_id"]
          },
        ]
      }
      reply_push_claims: {
        Row: {
          claimed_at: string
          gmail_message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          gmail_message_id: string
          user_id: string
        }
        Update: {
          claimed_at?: string
          gmail_message_id?: string
          user_id?: string
        }
        Relationships: []
      }
      reply_threads: {
        Row: {
          classification: string | null
          created_at: string
          demo_seed: boolean
          id: string
          lead_id: string | null
          original_email_body: string | null
          read: boolean | null
          replied_at: string | null
          reply_body: string | null
          sender_email: string
          subject: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          classification?: string | null
          created_at?: string
          demo_seed?: boolean
          id?: string
          lead_id?: string | null
          original_email_body?: string | null
          read?: boolean | null
          replied_at?: string | null
          reply_body?: string | null
          sender_email: string
          subject: string
          user_id: string
        }
        Update: {
          classification?: string | null
          created_at?: string
          demo_seed?: boolean
          id?: string
          lead_id?: string | null
          original_email_body?: string | null
          read?: boolean | null
          replied_at?: string | null
          reply_body?: string | null
          sender_email?: string
          subject?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_threads_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      reputation_snapshots: {
        Row: {
          bounce_rate: number
          complaint_rate: number
          created_at: string
          demo_seed: boolean
          id: string
          open_rate: number
          placement_inbox_rate: number | null
          placement_sample_size: number | null
          placement_spam_rate: number | null
          quarantined: boolean
          reputation_score: number | null
          sending_account_id: string
          snapshot_date: string
          user_id: string
          volume: number
          warmup_volume: number
        }
        ComputedFields: never
        Insert: {
          bounce_rate?: number
          complaint_rate?: number
          created_at?: string
          demo_seed?: boolean
          id?: string
          open_rate?: number
          placement_inbox_rate?: number | null
          placement_sample_size?: number | null
          placement_spam_rate?: number | null
          quarantined?: boolean
          reputation_score?: number | null
          sending_account_id: string
          snapshot_date?: string
          user_id: string
          volume?: number
          warmup_volume?: number
        }
        Update: {
          bounce_rate?: number
          complaint_rate?: number
          created_at?: string
          demo_seed?: boolean
          id?: string
          open_rate?: number
          placement_inbox_rate?: number | null
          placement_sample_size?: number | null
          placement_spam_rate?: number | null
          quarantined?: boolean
          reputation_score?: number | null
          sending_account_id?: string
          snapshot_date?: string
          user_id?: string
          volume?: number
          warmup_volume?: number
        }
        Relationships: [
          {
            foreignKeyName: "reputation_snapshots_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      rescore_queue: {
        Row: {
          attempts: number
          claimed_at: string | null
          enqueued_at: string
          id: string
          lead_id: string
          processed_at: string | null
          reason: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          enqueued_at?: string
          id?: string
          lead_id: string
          processed_at?: string | null
          reason?: string
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          enqueued_at?: string
          id?: string
          lead_id?: string
          processed_at?: string | null
          reason?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rescore_queue_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      research_runs: {
        Row: {
          attempted_at: string
          id: string
          lead_id: string
          receipt: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          id?: string
          lead_id: string
          receipt?: NonNullable<Json>
          user_id: string
        }
        Update: {
          attempted_at?: string
          id?: string
          lead_id?: string
          receipt?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      research_snapshots: {
        Row: {
          created_at: string
          id: string
          lead_id: string
          payload: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          lead_id: string
          payload: NonNullable<Json>
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          lead_id?: string
          payload?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      research_usage: {
        Row: {
          count: number
          day: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          day?: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          user_id?: string
        }
        Relationships: []
      }
      rl_buckets: {
        Row: {
          bucket_key: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket_key: string
          hits?: number
          window_start: string
        }
        Update: {
          bucket_key?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      scan_gate_leads: {
        Row: {
          created_at: string
          email: string
          id: string
          posthog_distinct_id: string | null
          scan_context: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          posthog_distinct_id?: string | null
          scan_context?: Json | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          posthog_distinct_id?: string | null
          scan_context?: Json | null
        }
        Relationships: []
      }
      scheduled_imports: {
        Row: {
          created_at: string
          field_mappings: Json | null
          id: string
          integration_id: string
          is_active: boolean
          last_run_at: string | null
          next_run_at: string
          schedule_frequency: string
          search_query: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          field_mappings?: Json | null
          id?: string
          integration_id: string
          is_active?: boolean
          last_run_at?: string | null
          next_run_at: string
          schedule_frequency: string
          search_query: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          field_mappings?: Json | null
          id?: string
          integration_id?: string
          is_active?: boolean
          last_run_at?: string | null
          next_run_at?: string
          schedule_frequency?: string
          search_query?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      schema_contract: {
        Row: {
          column_name: string
          created_at: string
          id: string
          note: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          column_name: string
          created_at?: string
          id?: string
          note?: string | null
          table_name: string
        }
        Update: {
          column_name?: string
          created_at?: string
          id?: string
          note?: string | null
          table_name?: string
        }
        Relationships: []
      }
      scoring_rubric: {
        Row: {
          created_at: string
          id: string
          updated_at: string
          user_id: string
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
          weights?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
          weights?: NonNullable<Json>
        }
        Relationships: []
      }
      search_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          description: string | null
          id: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          description?: string | null
          id?: string
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          description?: string | null
          id?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      search_usage_events: {
        Row: {
          created_at: string
          credit_balance_after: number | null
          credits_charged: number
          error_code: string | null
          filters: NonNullable<Json>
          id: string
          is_admin: boolean
          plan: string
          provider: string
          provider_source: string | null
          provider_total: number | null
          results_count: number
          search_type: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_balance_after?: number | null
          credits_charged?: number
          error_code?: string | null
          filters?: NonNullable<Json>
          id?: string
          is_admin?: boolean
          plan?: string
          provider?: string
          provider_source?: string | null
          provider_total?: number | null
          results_count?: number
          search_type?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          credit_balance_after?: number | null
          credits_charged?: number
          error_code?: string | null
          filters?: NonNullable<Json>
          id?: string
          is_admin?: boolean
          plan?: string
          provider?: string
          provider_source?: string | null
          provider_total?: number | null
          results_count?: number
          search_type?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          created_at: string
          details: Json | null
          event_type: string
          id: string
          ip_address: string | null
          severity: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: Json | null
          event_type: string
          id?: string
          ip_address?: string | null
          severity?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: Json | null
          event_type?: string
          id?: string
          ip_address?: string | null
          severity?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      send_allowance_usage: {
        Row: {
          credited_at: string | null
          id: number
          sent_at: string
          sent_email_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          credited_at?: string | null
          id?: number
          sent_at?: string
          sent_email_id?: string | null
          user_id: string
        }
        Update: {
          credited_at?: string | null
          id?: number
          sent_at?: string
          sent_email_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      sending_accounts: {
        Row: {
          auto_pause_threshold: number
          created_at: string
          daily_limit: number
          demo_seed: boolean
          email: string
          id: string
          integration_id: string | null
          last_sent_at: string | null
          max_send_delay_seconds: number
          min_send_delay_seconds: number
          paused_reason: string | null
          provider: string | null
          reputation_score: number | null
          sent_today: number
          sent_today_date: string
          status: string
          updated_at: string
          user_id: string
          warmup_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          auto_pause_threshold?: number
          created_at?: string
          daily_limit?: number
          demo_seed?: boolean
          email: string
          id?: string
          integration_id?: string | null
          last_sent_at?: string | null
          max_send_delay_seconds?: number
          min_send_delay_seconds?: number
          paused_reason?: string | null
          provider?: string | null
          reputation_score?: number | null
          sent_today?: number
          sent_today_date?: string
          status?: string
          updated_at?: string
          user_id: string
          warmup_enabled?: boolean
        }
        Update: {
          auto_pause_threshold?: number
          created_at?: string
          daily_limit?: number
          demo_seed?: boolean
          email?: string
          id?: string
          integration_id?: string | null
          last_sent_at?: string | null
          max_send_delay_seconds?: number
          min_send_delay_seconds?: number
          paused_reason?: string | null
          provider?: string | null
          reputation_score?: number | null
          sent_today?: number
          sent_today_date?: string
          status?: string
          updated_at?: string
          user_id?: string
          warmup_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "sending_accounts_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: false
            referencedRelation: "integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      sending_domains: {
        Row: {
          created_at: string
          demo_seed: boolean
          dkim_selector: string | null
          dkim_status: string
          dmarc_rua_token: string
          dmarc_status: string
          domain: string
          id: string
          last_checked_at: string | null
          recommended_records: NonNullable<Json>
          spf_status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          demo_seed?: boolean
          dkim_selector?: string | null
          dkim_status?: string
          dmarc_rua_token?: string
          dmarc_status?: string
          domain: string
          id?: string
          last_checked_at?: string | null
          recommended_records?: NonNullable<Json>
          spf_status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          demo_seed?: boolean
          dkim_selector?: string | null
          dkim_status?: string
          dmarc_rua_token?: string
          dmarc_status?: string
          domain?: string
          id?: string
          last_checked_at?: string | null
          recommended_records?: NonNullable<Json>
          spf_status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sent_emails: {
        Row: {
          agent_last_synced_at: string | null
          agent_thread_status: string | null
          agent_tier: string | null
          ai_generated: boolean | null
          body_html: string | null
          body_text: string | null
          body_word_count: number | null
          clicked_at: string | null
          created_at: string | null
          demo_seed: boolean
          edit_ratio: number | null
          enrollment_id: string | null
          error_message: string | null
          failed_at: string | null
          gmail_message_id: string | null
          gmail_thread_id: string | null
          has_link: boolean | null
          has_question_cta: boolean | null
          id: string
          last_opened_at: string | null
          lead_id: string | null
          open_count: number
          opened_at: string | null
          personalization_type: string | null
          quality_checker_score: number | null
          replied_at: string | null
          reply_to_gmail_thread_id: string | null
          scheduled_at: string | null
          send_attempted_at: string | null
          send_claimed_at: string | null
          send_hour_local: number | null
          send_weekday: number | null
          sending_account_id: string | null
          sent_at: string | null
          sent_by: string | null
          sequence_id: string | null
          sequence_step: number | null
          snapshot_id: string | null
          status: string | null
          subject: string
          subject_word_count: number | null
          template_id: string | null
          to_email: string
          tracking_pixel_id: string | null
          user_edited: boolean | null
          user_id: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_last_synced_at?: string | null
          agent_thread_status?: string | null
          agent_tier?: string | null
          ai_generated?: boolean | null
          body_html?: string | null
          body_text?: string | null
          body_word_count?: number | null
          clicked_at?: string | null
          created_at?: string | null
          demo_seed?: boolean
          edit_ratio?: number | null
          enrollment_id?: string | null
          error_message?: string | null
          failed_at?: string | null
          gmail_message_id?: string | null
          gmail_thread_id?: string | null
          has_link?: boolean | null
          has_question_cta?: boolean | null
          id?: string
          last_opened_at?: string | null
          lead_id?: string | null
          open_count?: number
          opened_at?: string | null
          personalization_type?: string | null
          quality_checker_score?: number | null
          replied_at?: string | null
          reply_to_gmail_thread_id?: string | null
          scheduled_at?: string | null
          send_attempted_at?: string | null
          send_claimed_at?: string | null
          send_hour_local?: number | null
          send_weekday?: number | null
          sending_account_id?: string | null
          sent_at?: string | null
          sent_by?: string | null
          sequence_id?: string | null
          sequence_step?: number | null
          snapshot_id?: string | null
          status?: string | null
          subject: string
          subject_word_count?: number | null
          template_id?: string | null
          to_email: string
          tracking_pixel_id?: string | null
          user_edited?: boolean | null
          user_id: string
          variant_id?: string | null
        }
        Update: {
          agent_last_synced_at?: string | null
          agent_thread_status?: string | null
          agent_tier?: string | null
          ai_generated?: boolean | null
          body_html?: string | null
          body_text?: string | null
          body_word_count?: number | null
          clicked_at?: string | null
          created_at?: string | null
          demo_seed?: boolean
          edit_ratio?: number | null
          enrollment_id?: string | null
          error_message?: string | null
          failed_at?: string | null
          gmail_message_id?: string | null
          gmail_thread_id?: string | null
          has_link?: boolean | null
          has_question_cta?: boolean | null
          id?: string
          last_opened_at?: string | null
          lead_id?: string | null
          open_count?: number
          opened_at?: string | null
          personalization_type?: string | null
          quality_checker_score?: number | null
          replied_at?: string | null
          reply_to_gmail_thread_id?: string | null
          scheduled_at?: string | null
          send_attempted_at?: string | null
          send_claimed_at?: string | null
          send_hour_local?: number | null
          send_weekday?: number | null
          sending_account_id?: string | null
          sent_at?: string | null
          sent_by?: string | null
          sequence_id?: string | null
          sequence_step?: number | null
          snapshot_id?: string | null
          status?: string | null
          subject?: string
          subject_word_count?: number | null
          template_id?: string | null
          to_email?: string
          tracking_pixel_id?: string | null
          user_edited?: boolean | null
          user_id?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sent_emails_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "sequence_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "lead_feature_snapshots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "template_performance"
            referencedColumns: ["template_id"]
          },
          {
            foreignKeyName: "sent_emails_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "user_email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      sent_mail_capture_cursors: {
        Row: {
          integration_id: string
          last_internal_date: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          integration_id: string
          last_internal_date: number
          updated_at?: string
          user_id: string
        }
        Update: {
          integration_id?: string
          last_internal_date?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sent_mail_capture_cursors_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: true
            referencedRelation: "integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_audit_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: string
          issues_found: number | null
          kind: string
          new_issues: number | null
          pages_checked: number | null
          resolved_issues: number | null
          started_at: string
          status: string
          summary: Json | null
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: string
          issues_found?: number | null
          kind: string
          new_issues?: number | null
          pages_checked?: number | null
          resolved_issues?: number | null
          started_at?: string
          status?: string
          summary?: Json | null
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: string
          issues_found?: number | null
          kind?: string
          new_issues?: number | null
          pages_checked?: number | null
          resolved_issues?: number | null
          started_at?: string
          status?: string
          summary?: Json | null
        }
        Relationships: []
      }
      seo_issues: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          category: string
          description: string | null
          details: Json | null
          fingerprint: string
          first_seen_at: string
          id: string
          last_run_id: string | null
          last_seen_at: string
          notified_at: string | null
          resolved_at: string | null
          severity: string
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          category: string
          description?: string | null
          details?: Json | null
          fingerprint: string
          first_seen_at?: string
          id?: string
          last_run_id?: string | null
          last_seen_at?: string
          notified_at?: string | null
          resolved_at?: string | null
          severity?: string
          title: string
          url?: string | null
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          category?: string
          description?: string | null
          details?: Json | null
          fingerprint?: string
          first_seen_at?: string
          id?: string
          last_run_id?: string | null
          last_seen_at?: string
          notified_at?: string | null
          resolved_at?: string | null
          severity?: string
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_issues_last_run_id_fkey"
            columns: ["last_run_id"]
            isOneToOne: false
            referencedRelation: "seo_audit_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      sequence_enrollments: {
        Row: {
          completed_at: string | null
          created_at: string
          current_step: number
          demo_seed: boolean
          engagement_state: string
          enrolled_at: string
          id: string
          last_activity_at: string | null
          lead_id: string
          next_action_at: string | null
          paused_reason: string | null
          paused_until: string | null
          sequence_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          current_step?: number
          demo_seed?: boolean
          engagement_state?: string
          enrolled_at?: string
          id?: string
          last_activity_at?: string | null
          lead_id: string
          next_action_at?: string | null
          paused_reason?: string | null
          paused_until?: string | null
          sequence_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          current_step?: number
          demo_seed?: boolean
          engagement_state?: string
          enrolled_at?: string
          id?: string
          last_activity_at?: string | null
          lead_id?: string
          next_action_at?: string | null
          paused_reason?: string | null
          paused_until?: string | null
          sequence_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sequence_enrollments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_enrollments_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      sequence_steps: {
        Row: {
          body_template: string
          branch_config: Json | null
          channel: string
          channel_config: NonNullable<Json>
          created_at: string
          delay_days: number
          delay_hours: number
          demo_seed: boolean
          id: string
          is_active: boolean
          sequence_id: string
          step_number: number
          step_type: string
          subject_template: string
          trigger_condition: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body_template: string
          branch_config?: Json | null
          channel?: string
          channel_config?: NonNullable<Json>
          created_at?: string
          delay_days?: number
          delay_hours?: number
          demo_seed?: boolean
          id?: string
          is_active?: boolean
          sequence_id: string
          step_number: number
          step_type?: string
          subject_template: string
          trigger_condition?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          body_template?: string
          branch_config?: Json | null
          channel?: string
          channel_config?: NonNullable<Json>
          created_at?: string
          delay_days?: number
          delay_hours?: number
          demo_seed?: boolean
          id?: string
          is_active?: boolean
          sequence_id?: string
          step_number?: number
          step_type?: string
          subject_template?: string
          trigger_condition?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sequence_steps_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_events: {
        Row: {
          created_at: string
          id: string
          lead_id: string
          metadata: NonNullable<Json>
          occurred_at: string
          signal_type: string
          source: string | null
          user_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          lead_id: string
          metadata?: NonNullable<Json>
          occurred_at?: string
          signal_type: string
          source?: string | null
          user_id: string
          weight?: number
        }
        Update: {
          created_at?: string
          id?: string
          lead_id?: string
          metadata?: NonNullable<Json>
          occurred_at?: string
          signal_type?: string
          source?: string | null
          user_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "signal_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_finder_seen: {
        Row: {
          checked_at: string
          domain: string
          lead_id: string | null
          outcome: string
          post_title: string | null
          post_url: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          domain: string
          lead_id?: string | null
          outcome: string
          post_title?: string | null
          post_url?: string | null
          user_id: string
        }
        Update: {
          checked_at?: string
          domain?: string
          lead_id?: string | null
          outcome?: string
          post_title?: string | null
          post_url?: string | null
          user_id?: string
        }
        Relationships: []
      }
      signal_finder_settings: {
        Row: {
          claimed_at: string | null
          enabled: boolean
          last_result: Json | null
          last_run_at: string | null
          leads_day: string | null
          leads_per_day: number
          leads_today: number
          next_run_at: string
          scan_cursor: number
          updated_at: string
          user_id: string
          window_days: number
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          enabled?: boolean
          last_result?: Json | null
          last_run_at?: string | null
          leads_day?: string | null
          leads_per_day?: number
          leads_today?: number
          next_run_at?: string
          scan_cursor?: number
          updated_at?: string
          user_id: string
          window_days?: number
        }
        Update: {
          claimed_at?: string | null
          enabled?: boolean
          last_result?: Json | null
          last_run_at?: string | null
          leads_day?: string | null
          leads_per_day?: number
          leads_today?: number
          next_run_at?: string
          scan_cursor?: number
          updated_at?: string
          user_id?: string
          window_days?: number
        }
        Relationships: []
      }
      signal_plans: {
        Row: {
          error: string | null
          offer_hash: string | null
          plan: Json | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          offer_hash?: string | null
          plan?: Json | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          error?: string | null
          offer_hash?: string | null
          plan?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      signup_blocklist: {
        Row: {
          created_at: string
          id: string
          kind: string
          note: string | null
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          value: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          value?: string
        }
        Relationships: []
      }
      signup_diagnostics: {
        Row: {
          created_at: string
          details: Json | null
          id: string
          message: string | null
          source: string
          sqlstate: string | null
          stage: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: Json | null
          id?: string
          message?: string | null
          source?: string
          sqlstate?: string | null
          stage: string
          status?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: Json | null
          id?: string
          message?: string | null
          source?: string
          sqlstate?: string | null
          stage?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      signup_human_passes: {
        Row: {
          created_at: string
          email: string
          expires_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          expires_at: string
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
        }
        Relationships: []
      }
      site_visits: {
        Row: {
          created_at: string
          first_touch_campaign: string | null
          first_touch_medium: string | null
          first_touch_source: string | null
          id: string
          is_first_visit: boolean
          landing_path: string | null
          landing_url: string | null
          language: string | null
          posthog_distinct_id: string | null
          referrer: string | null
          screen_width: number | null
          session_id: string
          timezone: string | null
          traffic_channel: string | null
          user_agent: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
          visitor_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          first_touch_campaign?: string | null
          first_touch_medium?: string | null
          first_touch_source?: string | null
          id?: string
          is_first_visit?: boolean
          landing_path?: string | null
          landing_url?: string | null
          language?: string | null
          posthog_distinct_id?: string | null
          referrer?: string | null
          screen_width?: number | null
          session_id: string
          timezone?: string | null
          traffic_channel?: string | null
          user_agent?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          visitor_id: string
        }
        Update: {
          created_at?: string
          first_touch_campaign?: string | null
          first_touch_medium?: string | null
          first_touch_source?: string | null
          id?: string
          is_first_visit?: boolean
          landing_path?: string | null
          landing_url?: string | null
          language?: string | null
          posthog_distinct_id?: string | null
          referrer?: string | null
          screen_width?: number | null
          session_id?: string
          timezone?: string | null
          traffic_channel?: string | null
          user_agent?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          visitor_id?: string
        }
        Relationships: []
      }
      stripe_credit_grants: {
        Row: {
          created_at: string
          delta: number
          event_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          event_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          delta?: number
          event_id?: string
          user_id?: string
        }
        Relationships: []
      }
      stripe_webhook_events: {
        Row: {
          attempts: number
          created_at: string
          event_id: string
          event_type: string
          id: string
          idempotency_key: string
          last_error: string | null
          max_attempts: number
          next_retry_at: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          event_id: string
          event_type: string
          id?: string
          idempotency_key: string
          last_error?: string | null
          max_attempts?: number
          next_retry_at?: string | null
          payload: NonNullable<Json>
          processed_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          event_id?: string
          event_type?: string
          id?: string
          idempotency_key?: string
          last_error?: string | null
          max_attempts?: number
          next_retry_at?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          account_status: string | null
          addon_price_id: string | null
          appsumo_license_key: string | null
          auto_pause_reason: string | null
          auto_paused_at: string | null
          auto_resume_reason: string | null
          auto_resumed_at: string | null
          billing_exempt: boolean
          cancel_at_period_end: boolean
          canceled_at: string | null
          created_at: string
          credits_reset_at: string | null
          current_period_end: string
          current_period_start: string
          daily_email_limit: number
          daily_emails_reset_at: string | null
          daily_emails_sent: number
          daily_searches_reset_at: string | null
          daily_searches_used: number
          failed_invoice_count: number
          grace_period_ends_at: string | null
          grace_started_at: string | null
          id: string
          last_payment_error: string | null
          last_stripe_event_at: string | null
          last_stripe_event_id: string | null
          leads_limit: number
          payment_failed_at: string | null
          plan: Database["public"]["Enums"]["subscription_plan"]
          previous_plan: Database["public"]["Enums"]["subscription_plan"] | null
          search_credits_addon: number
          search_credits_base: number
          search_credits_remaining: number
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          trial_end_date: string | null
          trial_warning_1d_sent: boolean | null
          trial_warning_3d_sent: boolean | null
          trial_warning_7d_sent: boolean | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_status?: string | null
          addon_price_id?: string | null
          appsumo_license_key?: string | null
          auto_pause_reason?: string | null
          auto_paused_at?: string | null
          auto_resume_reason?: string | null
          auto_resumed_at?: string | null
          billing_exempt?: boolean
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          created_at?: string
          credits_reset_at?: string | null
          current_period_end?: string
          current_period_start?: string
          daily_email_limit?: number
          daily_emails_reset_at?: string | null
          daily_emails_sent?: number
          daily_searches_reset_at?: string | null
          daily_searches_used?: number
          failed_invoice_count?: number
          grace_period_ends_at?: string | null
          grace_started_at?: string | null
          id?: string
          last_payment_error?: string | null
          last_stripe_event_at?: string | null
          last_stripe_event_id?: string | null
          leads_limit?: number
          payment_failed_at?: string | null
          plan?: Database["public"]["Enums"]["subscription_plan"]
          previous_plan?:
            | Database["public"]["Enums"]["subscription_plan"]
            | null
          search_credits_addon?: number
          search_credits_base?: number
          search_credits_remaining?: number
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_end_date?: string | null
          trial_warning_1d_sent?: boolean | null
          trial_warning_3d_sent?: boolean | null
          trial_warning_7d_sent?: boolean | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_status?: string | null
          addon_price_id?: string | null
          appsumo_license_key?: string | null
          auto_pause_reason?: string | null
          auto_paused_at?: string | null
          auto_resume_reason?: string | null
          auto_resumed_at?: string | null
          billing_exempt?: boolean
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          created_at?: string
          credits_reset_at?: string | null
          current_period_end?: string
          current_period_start?: string
          daily_email_limit?: number
          daily_emails_reset_at?: string | null
          daily_emails_sent?: number
          daily_searches_reset_at?: string | null
          daily_searches_used?: number
          failed_invoice_count?: number
          grace_period_ends_at?: string | null
          grace_started_at?: string | null
          id?: string
          last_payment_error?: string | null
          last_stripe_event_at?: string | null
          last_stripe_event_id?: string | null
          leads_limit?: number
          payment_failed_at?: string | null
          plan?: Database["public"]["Enums"]["subscription_plan"]
          previous_plan?:
            | Database["public"]["Enums"]["subscription_plan"]
            | null
          search_credits_addon?: number
          search_credits_base?: number
          search_credits_remaining?: number
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_end_date?: string | null
          trial_warning_1d_sent?: boolean | null
          trial_warning_3d_sent?: boolean | null
          trial_warning_7d_sent?: boolean | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      support_access_events: {
        Row: {
          action: string
          admin_id: string
          auth_session_id: string | null
          created_at: string
          details: NonNullable<Json>
          entity_id: string | null
          entity_type: string | null
          grant_id: string | null
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          auth_session_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string | null
          grant_id?: string | null
          id?: string
          user_id: string
        }
        Update: {
          action?: string
          admin_id?: string
          auth_session_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string | null
          grant_id?: string | null
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_access_events_grant_id_fkey"
            columns: ["grant_id"]
            isOneToOne: false
            referencedRelation: "support_access_grants"
            referencedColumns: ["id"]
          },
        ]
      }
      support_access_grants: {
        Row: {
          completed_at: string | null
          created_at: string
          expires_at: string
          granted_at: string
          id: string
          request_id: string | null
          revoked_at: string | null
          revoked_by: string | null
          scopes: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          granted_at?: string
          id?: string
          request_id?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          scopes?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          granted_at?: string
          id?: string
          request_id?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          scopes?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_access_grants_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "campaign_setup_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      system_alerts: {
        Row: {
          category: string
          created_at: string
          details: Json | null
          id: string
          message: string
          related_entity: string | null
          resolved: boolean
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          details?: Json | null
          id?: string
          message: string
          related_entity?: string | null
          resolved?: boolean
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          details?: Json | null
          id?: string
          message?: string
          related_entity?: string | null
          resolved?: boolean
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          user_id?: string | null
        }
        Relationships: []
      }
      system_events: {
        Row: {
          created_at: string
          description: string
          event_type: string
          id: string
          metadata: Json | null
          severity: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          event_type: string
          id?: string
          metadata?: Json | null
          severity?: string
        }
        Update: {
          created_at?: string
          description?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          severity?: string
        }
        Relationships: []
      }
      team_activity_log: {
        Row: {
          action_type: string
          created_at: string
          details: Json | null
          entity_id: string | null
          entity_type: string
          id: string
          team_owner_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          created_at?: string
          details?: Json | null
          entity_id?: string | null
          entity_type: string
          id?: string
          team_owner_id: string
          user_id: string
        }
        Update: {
          action_type?: string
          created_at?: string
          details?: Json | null
          entity_id?: string | null
          entity_type?: string
          id?: string
          team_owner_id?: string
          user_id?: string
        }
        Relationships: []
      }
      team_members: {
        Row: {
          created_at: string
          id: string
          member_email: string
          member_user_id: string | null
          role: string
          status: string
          team_owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          member_email: string
          member_user_id?: string | null
          role?: string
          status?: string
          team_owner_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          member_email?: string
          member_user_id?: string | null
          role?: string
          status?: string
          team_owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      topup_payments: {
        Row: {
          amount_paid: number
          created_at: string
          id: string
          prospects_added: number
          stripe_session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paid: number
          created_at?: string
          id?: string
          prospects_added: number
          stripe_session_id: string
          user_id: string
        }
        Update: {
          amount_paid?: number
          created_at?: string
          id?: string
          prospects_added?: number
          stripe_session_id?: string
          user_id?: string
        }
        Relationships: []
      }
      tracking_domains: {
        Row: {
          created_at: string
          domain: string
          id: string
          last_checked_at: string | null
          status: string
          target: string
          updated_at: string
          user_id: string
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          id?: string
          last_checked_at?: string | null
          status?: string
          target: string
          updated_at?: string
          user_id: string
          verified?: boolean
        }
        Update: {
          created_at?: string
          domain?: string
          id?: string
          last_checked_at?: string | null
          status?: string
          target?: string
          updated_at?: string
          user_id?: string
          verified?: boolean
        }
        Relationships: []
      }
      treg_usage: {
        Row: {
          cost_micro: number
          created_at: string
          endpoint: string
          feature: string
          id: string
          status: number | null
          treg_call_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cost_micro?: number
          created_at?: string
          endpoint: string
          feature: string
          id?: string
          status?: number | null
          treg_call_id?: string | null
          user_id: string
        }
        Update: {
          cost_micro?: number
          created_at?: string
          endpoint?: string
          feature?: string
          id?: string
          status?: number | null
          treg_call_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_activation: {
        Row: {
          cohort: string
          completed_onboarding_at: string | null
          current_stage: string
          first_email_sent_at: string | null
          first_lead_saved_at: string | null
          first_search_at: string | null
          last_nudge_sent: string | null
          last_nudge_sent_at: string | null
          mailbox_connected_at: string | null
          milestones_hit: number
          signed_up_at: string
          updated_at: string
          user_id: string
          verified_email_at: string | null
        }
        ComputedFields: never
        Insert: {
          cohort?: string
          completed_onboarding_at?: string | null
          current_stage?: string
          first_email_sent_at?: string | null
          first_lead_saved_at?: string | null
          first_search_at?: string | null
          last_nudge_sent?: string | null
          last_nudge_sent_at?: string | null
          mailbox_connected_at?: string | null
          milestones_hit?: number
          signed_up_at?: string
          updated_at?: string
          user_id: string
          verified_email_at?: string | null
        }
        Update: {
          cohort?: string
          completed_onboarding_at?: string | null
          current_stage?: string
          first_email_sent_at?: string | null
          first_lead_saved_at?: string | null
          first_search_at?: string | null
          last_nudge_sent?: string | null
          last_nudge_sent_at?: string | null
          mailbox_connected_at?: string | null
          milestones_hit?: number
          signed_up_at?: string
          updated_at?: string
          user_id?: string
          verified_email_at?: string | null
        }
        Relationships: []
      }
      user_activity_sessions: {
        Row: {
          id: string
          is_mobile: boolean
          last_seen_at: string
          page_views: number
          path: string | null
          session_id: string
          started_at: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          is_mobile?: boolean
          last_seen_at?: string
          page_views?: number
          path?: string | null
          session_id: string
          started_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          id?: string
          is_mobile?: boolean
          last_seen_at?: string
          page_views?: number
          path?: string | null
          session_id?: string
          started_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_email_templates: {
        Row: {
          created_at: string
          goal: string | null
          id: string
          name: string
          social_proof: string | null
          suggested_subject: string | null
          trigger_context: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          goal?: string | null
          id?: string
          name: string
          social_proof?: string | null
          suggested_subject?: string | null
          trigger_context?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          goal?: string | null
          id?: string
          name?: string
          social_proof?: string | null
          suggested_subject?: string | null
          trigger_context?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_page_views: {
        Row: {
          duration_seconds: number | null
          id: string
          path: string
          session_id: string
          user_id: string
          viewed_at: string
        }
        ComputedFields: never
        Insert: {
          duration_seconds?: number | null
          id?: string
          path: string
          session_id: string
          user_id: string
          viewed_at?: string
        }
        Update: {
          duration_seconds?: number | null
          id?: string
          path?: string
          session_id?: string
          user_id?: string
          viewed_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      visitor_access_requests: {
        Row: {
          created_at: string
          email: string | null
          feature: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          feature?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          feature?: string
          user_id?: string
        }
        Relationships: []
      }
      visitor_company_matches: {
        Row: {
          classification: string
          company_domain: string | null
          company_id: string | null
          company_name: string | null
          confidence: number | null
          evidence: NonNullable<Json>
          first_seen: string
          id: string
          last_seen: string
          lead_id: string | null
          network_prefix: string | null
          person_id: string | null
          resolved_at: string | null
          site_id: string
          status: string
          unknown_reason: string | null
          user_id: string
          visitor_key: string
        }
        ComputedFields: never
        Insert: {
          classification?: string
          company_domain?: string | null
          company_id?: string | null
          company_name?: string | null
          confidence?: number | null
          evidence?: NonNullable<Json>
          first_seen?: string
          id?: string
          last_seen?: string
          lead_id?: string | null
          network_prefix?: string | null
          person_id?: string | null
          resolved_at?: string | null
          site_id: string
          status: string
          unknown_reason?: string | null
          user_id: string
          visitor_key: string
        }
        Update: {
          classification?: string
          company_domain?: string | null
          company_id?: string | null
          company_name?: string | null
          confidence?: number | null
          evidence?: NonNullable<Json>
          first_seen?: string
          id?: string
          last_seen?: string
          lead_id?: string | null
          network_prefix?: string | null
          person_id?: string | null
          resolved_at?: string | null
          site_id?: string
          status?: string
          unknown_reason?: string | null
          user_id?: string
          visitor_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_company_matches_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "visitor_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_events: {
        Row: {
          engagement: Json | null
          event_id: string
          event_name: string
          id: string
          is_returning: boolean
          is_test: boolean
          page_type: string
          path: string
          props: NonNullable<Json>
          received_at: string
          referrer_host: string | null
          session_id: string
          site_id: string
          user_id: string
          utm: NonNullable<Json>
          visitor_key: string
        }
        ComputedFields: never
        Insert: {
          engagement?: Json | null
          event_id: string
          event_name: string
          id?: string
          is_returning?: boolean
          is_test?: boolean
          page_type?: string
          path?: string
          props?: NonNullable<Json>
          received_at?: string
          referrer_host?: string | null
          session_id: string
          site_id: string
          user_id: string
          utm?: NonNullable<Json>
          visitor_key: string
        }
        Update: {
          engagement?: Json | null
          event_id?: string
          event_name?: string
          id?: string
          is_returning?: boolean
          is_test?: boolean
          page_type?: string
          path?: string
          props?: NonNullable<Json>
          received_at?: string
          referrer_host?: string | null
          session_id?: string
          site_id?: string
          user_id?: string
          utm?: NonNullable<Json>
          visitor_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_events_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "visitor_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_ip_cache: {
        Row: {
          classification: string
          company_domain: string | null
          company_name: string | null
          confidence: number | null
          evidence: NonNullable<Json>
          expires_at: string
          fetched_at: string
          ip_hash: string
          network_prefix: string | null
          status: string
          unknown_reason: string | null
        }
        ComputedFields: never
        Insert: {
          classification: string
          company_domain?: string | null
          company_name?: string | null
          confidence?: number | null
          evidence?: NonNullable<Json>
          expires_at: string
          fetched_at?: string
          ip_hash: string
          network_prefix?: string | null
          status: string
          unknown_reason?: string | null
        }
        Update: {
          classification?: string
          company_domain?: string | null
          company_name?: string | null
          confidence?: number | null
          evidence?: NonNullable<Json>
          expires_at?: string
          fetched_at?: string
          ip_hash?: string
          network_prefix?: string | null
          status?: string
          unknown_reason?: string | null
        }
        Relationships: []
      }
      visitor_network_cache: {
        Row: {
          classification: string
          evidence: NonNullable<Json>
          expires_at: string
          fetched_at: string
          network_prefix: string
          unknown_reason: string | null
        }
        ComputedFields: never
        Insert: {
          classification: string
          evidence?: NonNullable<Json>
          expires_at: string
          fetched_at?: string
          network_prefix: string
          unknown_reason?: string | null
        }
        Update: {
          classification?: string
          evidence?: NonNullable<Json>
          expires_at?: string
          fetched_at?: string
          network_prefix?: string
          unknown_reason?: string | null
        }
        Relationships: []
      }
      visitor_resolve_jobs: {
        Row: {
          attempts: number
          available_at: string
          claimed_at: string | null
          created_at: string
          finished_at: string | null
          id: string
          ip_hash: string
          ip_raw: string | null
          ip_raw_until: string | null
          last_error: string | null
          network_prefix: string | null
          site_id: string
          status: string
          user_id: string
          visitor_key: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          available_at?: string
          claimed_at?: string | null
          created_at?: string
          finished_at?: string | null
          id?: string
          ip_hash: string
          ip_raw?: string | null
          ip_raw_until?: string | null
          last_error?: string | null
          network_prefix?: string | null
          site_id: string
          status?: string
          user_id: string
          visitor_key: string
        }
        Update: {
          attempts?: number
          available_at?: string
          claimed_at?: string | null
          created_at?: string
          finished_at?: string | null
          id?: string
          ip_hash?: string
          ip_raw?: string | null
          ip_raw_until?: string | null
          last_error?: string | null
          network_prefix?: string | null
          site_id?: string
          status?: string
          user_id?: string
          visitor_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_resolve_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "visitor_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_rule_runs: {
        Row: {
          actions_taken: NonNullable<Json>
          created_at: string
          finished_at: string | null
          id: string
          match_id: string
          rule_id: string
          skip_reason: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actions_taken?: NonNullable<Json>
          created_at?: string
          finished_at?: string | null
          id?: string
          match_id: string
          rule_id: string
          skip_reason?: string | null
          status: string
          user_id: string
        }
        Update: {
          actions_taken?: NonNullable<Json>
          created_at?: string
          finished_at?: string | null
          id?: string
          match_id?: string
          rule_id?: string
          skip_reason?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_rule_runs_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "visitor_company_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_rule_runs_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "visitor_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_rules: {
        Row: {
          actions: string[]
          created_at: string
          daily_cap: number
          enabled: boolean
          event_names: string[]
          id: string
          min_confidence: number
          name: string
          page_types: string[]
          sequence_id: string | null
          site_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actions?: string[]
          created_at?: string
          daily_cap?: number
          enabled?: boolean
          event_names?: string[]
          id?: string
          min_confidence?: number
          name: string
          page_types?: string[]
          sequence_id?: string | null
          site_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          actions?: string[]
          created_at?: string
          daily_cap?: number
          enabled?: boolean
          event_names?: string[]
          id?: string
          min_confidence?: number
          name?: string
          page_types?: string[]
          sequence_id?: string | null
          site_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_rules_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "visitor_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_rules_site_user_fkey"
            columns: ["site_id", "user_id"]
            isOneToOne: false
            referencedRelation: "visitor_sites"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      visitor_sites: {
        Row: {
          allowed_domains: string[]
          consent_mode: string
          created_at: string
          enabled: boolean
          excluded_ips: string[]
          excluded_paths: string[]
          id: string
          name: string
          retention_days: number
          updated_at: string
          user_id: string
          verified_hosts: string[]
        }
        ComputedFields: never
        Insert: {
          allowed_domains?: string[]
          consent_mode?: string
          created_at?: string
          enabled?: boolean
          excluded_ips?: string[]
          excluded_paths?: string[]
          id?: string
          name?: string
          retention_days?: number
          updated_at?: string
          user_id: string
          verified_hosts?: string[]
        }
        Update: {
          allowed_domains?: string[]
          consent_mode?: string
          created_at?: string
          enabled?: boolean
          excluded_ips?: string[]
          excluded_paths?: string[]
          id?: string
          name?: string
          retention_days?: number
          updated_at?: string
          user_id?: string
          verified_hosts?: string[]
        }
        Relationships: []
      }
      visitor_workspace_grants: {
        Row: {
          created_at: string
          enabled: boolean
          enabled_by: string | null
          note: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          enabled_by?: string | null
          note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          enabled_by?: string | null
          note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      warmup_messages: {
        Row: {
          created_at: string
          folder_detected: string | null
          from_account_id: string | null
          from_user_id: string | null
          gmail_message_id: string | null
          gmail_thread_id: string | null
          id: string
          recipient_message_id: string | null
          recovered_at: string | null
          replied_at: string | null
          sent_at: string
          subject: string | null
          to_account_id: string | null
          to_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          folder_detected?: string | null
          from_account_id?: string | null
          from_user_id?: string | null
          gmail_message_id?: string | null
          gmail_thread_id?: string | null
          id?: string
          recipient_message_id?: string | null
          recovered_at?: string | null
          replied_at?: string | null
          sent_at?: string
          subject?: string | null
          to_account_id?: string | null
          to_user_id?: string | null
        }
        Update: {
          created_at?: string
          folder_detected?: string | null
          from_account_id?: string | null
          from_user_id?: string | null
          gmail_message_id?: string | null
          gmail_thread_id?: string | null
          id?: string
          recipient_message_id?: string | null
          recovered_at?: string | null
          replied_at?: string | null
          sent_at?: string
          subject?: string | null
          to_account_id?: string | null
          to_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "warmup_messages_from_account_id_fkey"
            columns: ["from_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "warmup_messages_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      warmup_pool: {
        Row: {
          active: boolean
          daily_target: number
          email: string
          id: string
          joined_at: string
          last_scan_at: string | null
          reputation_score: number | null
          sending_account_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          daily_target?: number
          email: string
          id?: string
          joined_at?: string
          last_scan_at?: string | null
          reputation_score?: number | null
          sending_account_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          daily_target?: number
          email?: string
          id?: string
          joined_at?: string
          last_scan_at?: string | null
          reputation_score?: number | null
          sending_account_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "warmup_pool_sending_account_id_fkey"
            columns: ["sending_account_id"]
            isOneToOne: true
            referencedRelation: "sending_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_deliveries: {
        Row: {
          attempt_count: number
          completed_at: string | null
          created_at: string
          direction: string
          event: string
          id: string
          last_attempt_at: string | null
          max_attempts: number
          next_retry_at: string | null
          payload: NonNullable<Json>
          response_body: string | null
          response_status: number | null
          status: string
          user_id: string | null
          webhook_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          completed_at?: string | null
          created_at?: string
          direction?: string
          event: string
          id?: string
          last_attempt_at?: string | null
          max_attempts?: number
          next_retry_at?: string | null
          payload: NonNullable<Json>
          response_body?: string | null
          response_status?: number | null
          status?: string
          user_id?: string | null
          webhook_id: string
        }
        Update: {
          attempt_count?: number
          completed_at?: string | null
          created_at?: string
          direction?: string
          event?: string
          id?: string
          last_attempt_at?: string | null
          max_attempts?: number
          next_retry_at?: string | null
          payload?: NonNullable<Json>
          response_body?: string | null
          response_status?: number | null
          status?: string
          user_id?: string | null
          webhook_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "webhooks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "webhooks_safe"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_tests: {
        Row: {
          created_at: string
          expected_response_contains: string | null
          expected_status_code: number | null
          id: string
          last_run_at: string | null
          passed: boolean | null
          test_name: string
          test_payload: NonNullable<Json>
          test_result: Json | null
          validate_signature: boolean
          webhook_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expected_response_contains?: string | null
          expected_status_code?: number | null
          id?: string
          last_run_at?: string | null
          passed?: boolean | null
          test_name: string
          test_payload: NonNullable<Json>
          test_result?: Json | null
          validate_signature?: boolean
          webhook_id: string
        }
        Update: {
          created_at?: string
          expected_response_contains?: string | null
          expected_status_code?: number | null
          id?: string
          last_run_at?: string | null
          passed?: boolean | null
          test_name?: string
          test_payload?: NonNullable<Json>
          test_result?: Json | null
          validate_signature?: boolean
          webhook_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_tests_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "webhooks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_tests_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "webhooks_safe"
            referencedColumns: ["id"]
          },
        ]
      }
      webhooks: {
        Row: {
          created_at: string
          default_source: string | null
          direction: string
          endpoint_token: string | null
          events: string[]
          id: string
          is_active: boolean
          last_received_at: string | null
          last_triggered_at: string | null
          name: string
          secret: string
          total_received: number
          total_triggers: number
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_source?: string | null
          direction?: string
          endpoint_token?: string | null
          events: string[]
          id?: string
          is_active?: boolean
          last_received_at?: string | null
          last_triggered_at?: string | null
          name: string
          secret: string
          total_received?: number
          total_triggers?: number
          url?: string
          user_id: string
        }
        Update: {
          created_at?: string
          default_source?: string | null
          direction?: string
          endpoint_token?: string | null
          events?: string[]
          id?: string
          is_active?: boolean
          last_received_at?: string | null
          last_triggered_at?: string | null
          name?: string
          secret?: string
          total_received?: number
          total_triggers?: number
          url?: string
          user_id?: string
        }
        Relationships: []
      }
      white_label_settings: {
        Row: {
          accent_color: string | null
          company_name: string | null
          created_at: string
          custom_domain: string | null
          domain_verification_token: string | null
          domain_verified: boolean | null
          id: string
          logo_url: string | null
          primary_color: string | null
          referral_code: string | null
          secondary_color: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          company_name?: string | null
          created_at?: string
          custom_domain?: string | null
          domain_verification_token?: string | null
          domain_verified?: boolean | null
          id?: string
          logo_url?: string | null
          primary_color?: string | null
          referral_code?: string | null
          secondary_color?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          accent_color?: string | null
          company_name?: string | null
          created_at?: string
          custom_domain?: string | null
          domain_verification_token?: string | null
          domain_verified?: boolean | null
          id?: string
          logo_url?: string | null
          primary_color?: string | null
          referral_code?: string | null
          secondary_color?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      why_now_research: {
        Row: {
          claims: NonNullable<Json>
          company_id: string
          id: string
          researched_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claims?: NonNullable<Json>
          company_id: string
          id?: string
          researched_at?: string
          user_id: string
        }
        Update: {
          claims?: NonNullable<Json>
          company_id?: string
          id?: string
          researched_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "why_now_research_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      youtube_creator_grants: {
        Row: {
          created_at: string
          enabled: boolean
          enabled_by: string | null
          note: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          enabled_by?: string | null
          note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          enabled_by?: string | null
          note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      lead_conversation_events: {
        Row: {
          body_text: string | null
          channel: string | null
          direction: string | null
          kind: string | null
          lead_id: string | null
          occurred_at: string | null
          read: boolean | null
          source_id: string | null
          source_table: string | null
          subject: string | null
          thread_key: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      reply_labels_resolved: {
        Row: {
          classifier_version: string | null
          confidence: number | null
          label: string | null
          labeled_at: string | null
          labeled_by: string | null
          lead_id: string | null
          objection_type: string | null
          reply_analysis_id: string | null
          sent_email_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "reply_analysis_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_analysis_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "sent_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_analysis_sent_email_id_fkey"
            columns: ["sent_email_id"]
            isOneToOne: false
            referencedRelation: "training_examples"
            referencedColumns: ["send_id"]
          },
        ]
      }
      template_performance: {
        Row: {
          click_rate: number | null
          open_rate: number | null
          reply_rate: number | null
          template_id: string | null
          template_name: string | null
          total_clicked: number | null
          total_opened: number | null
          total_replied: number | null
          total_sent: number | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      training_examples: {
        Row: {
          agent_tier: string | null
          ai_generated: boolean | null
          body_word_count: number | null
          buying_intent: string | null
          buying_intent_confidence: number | null
          company_size_band: string | null
          country: string | null
          department: string | null
          edit_ratio: number | null
          email_priority: string | null
          email_verification_status: string | null
          enrollment_id: string | null
          fit_score: number | null
          has_link: boolean | null
          has_question_cta: boolean | null
          human_labelled: number | null
          human_replies: number | null
          icp_fit: string | null
          icp_fit_confidence: number | null
          industry: string | null
          intent_score: number | null
          is_backfilled: boolean | null
          is_final: boolean | null
          labelled: number | null
          last_sent_at: string | null
          lead_id: string | null
          outcome: string | null
          personalization_type: string | null
          positives: number | null
          quality_checker_score: number | null
          scorer: string | null
          scorer_version: string | null
          send_hour_local: number | null
          send_id: string | null
          send_recommendation: string | null
          send_recommendation_confidence: number | null
          send_weekday: number | null
          seniority: string | null
          sent_at: string | null
          sent_by: string | null
          sequence_id: string | null
          signal_count: number | null
          signal_recency_days: number | null
          signal_score: number | null
          signal_types: string[] | null
          snapshot_id: string | null
          source: string | null
          strongest_signal_type: string | null
          subject_word_count: number | null
          tier: string | null
          touches: number | null
          unlabelled_replies: number | null
          user_edited: boolean | null
          user_id: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sent_emails_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "sequence_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sent_emails_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "lead_feature_snapshots"
            referencedColumns: ["id"]
          },
        ]
      }
      webhooks_safe: {
        Row: {
          created_at: string | null
          default_source: string | null
          direction: string | null
          endpoint_token: string | null
          events: string[] | null
          has_secret: boolean | null
          id: string | null
          is_active: boolean | null
          last_received_at: string | null
          last_triggered_at: string | null
          name: string | null
          secret_masked: string | null
          total_received: number | null
          total_triggers: number | null
          url: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          default_source?: string | null
          direction?: string | null
          endpoint_token?: string | null
          events?: string[] | null
          has_secret?: never
          id?: string | null
          is_active?: boolean | null
          last_received_at?: string | null
          last_triggered_at?: string | null
          name?: string | null
          secret_masked?: never
          total_received?: number | null
          total_triggers?: number | null
          url?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          default_source?: string | null
          direction?: string | null
          endpoint_token?: string | null
          events?: string[] | null
          has_secret?: never
          id?: string | null
          is_active?: boolean | null
          last_received_at?: string | null
          last_triggered_at?: string | null
          name?: string | null
          secret_masked?: never
          total_received?: number | null
          total_triggers?: number | null
          url?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      _system_health_checks: { Args: Record<PropertyKey, never>; Returns: Json }
      acquire_bulk_run_lease: {
        Args: { p_run: string; p_seconds: number }
        Returns: string
      }
      activation_stage_rank: { Args: { _stage: string }; Returns: number }
      active_sequence_limit: { Args: { p_plan: string }; Returns: number }
      admin_delete_signup_response: {
        Args: { _id: string }
        Returns: undefined
      }
      admin_delete_user: { Args: { _user_id: string }; Returns: undefined }
      admin_get_activation_dropoff_alerts: {
        Args: Record<PropertyKey, never>
        Returns: {
          alert_type: string
          current_stage: string
          days_since: number
          email: string
          milestones_hit: number
          signed_up_at: string
          user_id: string
        }[]
      }
      admin_get_activation_funnel: {
        Args: { _days?: number; _include_internal?: boolean }
        Returns: Json
      }
      admin_get_all_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_status: string
          created_at: string
          current_period_end: string
          email: string
          full_name: string
          last_sign_in_at: string
          leads_limit: number
          plan: Database["public"]["Enums"]["subscription_plan"]
          signup_source: string
          status: string
          stripe_customer_id: string
          trial_end_date: string
          user_id: string
        }[]
      }
      admin_get_billing_audit: {
        Args: {
          _limit?: number
          _offset?: number
          _search?: string
          _source?: string
        }
        Returns: {
          action: string
          actor_email: string
          actor_id: string
          details: Json
          event_at: string
          id: string
          source: string
          status: string
          target_email: string
          target_user_id: string
        }[]
      }
      admin_get_billing_issues: {
        Args: { _include_resolved?: boolean }
        Returns: {
          account_status: string
          alert_id: string
          cancel_at_period_end: boolean
          category: string
          created_at: string
          current_period_end: string
          details: Json
          email: string
          full_name: string
          is_locked: boolean
          message: string
          payment_failed_at: string
          plan: string
          resolved: boolean
          severity: string
          subscription_status: string
          user_id: string
        }[]
      }
      admin_get_billing_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          cancelled: number
          cancelling_soon: number
          chargebacks: number
          new_subscriptions: number
          payment_issues: number
        }[]
      }
      admin_get_cron_runs: {
        Args: { jobnames: string[] }
        Returns: {
          jobname: string
          last_run: string
          last_status: string
          last_success: string
        }[]
      }
      admin_get_dashboard_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          active_subscriptions: number
          active_trials: number
          locked_accounts: number
          monthly_revenue: number
          total_revenue: number
          total_users: number
        }[]
      }
      admin_get_email_send_logs: {
        Args: { _limit?: number; _since?: string }
        Returns: {
          created_at: string
          error_message: string
          id: string
          last_opened_at: string
          message_id: string
          metadata: Json
          open_count: number
          opened_at: string
          recipient_email: string
          reply_to: string
          status: string
          template_name: string
        }[]
      }
      admin_get_lead_intelligence_outcomes: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket: string
          dimension: string
          emails_sent: number
          leads: number
          replies: number
        }[]
      }
      admin_get_lead_intelligence_stats: {
        Args: { _days?: number }
        Returns: Json
      }
      admin_get_live_usage: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_get_realtime_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          in_publication: boolean
          replica_identity: string
          table_name: string
        }[]
      }
      admin_get_seo_dashboard: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_get_signup_channels: {
        Args: Record<PropertyKey, never>
        Returns: {
          channel: string
          last_signup: string
          signups: number
        }[]
      }
      admin_get_user_activity: {
        Args: { _user_id: string }
        Returns: {
          duration_seconds: number
          path: string
          session_id: string
          viewed_at: string
        }[]
      }
      admin_get_user_timeline: {
        Args: { _user_id: string }
        Returns: {
          description: string
          event_at: string
          event_type: string
          meta: Json
        }[]
      }
      admin_list_activation_users: {
        Args: {
          _cohort?: string
          _days?: number
          _include_internal?: boolean
          _limit?: number
        }
        Returns: {
          cohort: string
          completed_onboarding_at: string
          current_stage: string
          days_since_signup: number
          email: string
          first_email_sent_at: string
          first_lead_saved_at: string
          first_search_at: string
          full_name: string
          mailbox_connected_at: string
          milestones_hit: number
          plan: string
          signed_up_at: string
          user_id: string
          verified_email_at: string
        }[]
      }
      admin_list_active_users: { Args: { _days: number }; Returns: Json }
      admin_list_signup_responses: {
        Args: { _limit?: number }
        Returns: {
          channel: string
          company_type: string
          completed_at: string
          created_at: string
          current_tooling: string
          discovery_channel: string
          discovery_channel_other: string
          email: string
          full_name: string
          goals: Json
          id: string
          monthly_prospect_volume: string
          role: string
          team_size: string
          user_id: string
        }[]
      }
      admin_list_user_activity_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          last_active_at: string
          minutes_7d: number
          page_views_30d: number
          sessions_30d: number
          top_paths: string[]
          user_id: string
        }[]
      }
      admin_lock_user: {
        Args: { _reason?: string; _user_id: string }
        Returns: undefined
      }
      admin_realtime_heartbeat: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      admin_set_admin: {
        Args: { _make_admin: boolean; _user_id: string }
        Returns: undefined
      }
      admin_set_trial: {
        Args: { _trial_days?: number; _user_id: string }
        Returns: undefined
      }
      admin_system_healthcheck: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_traffic_sources: {
        Args: { p_days?: number }
        Returns: {
          first_visits: number
          last_seen: string
          utm_campaign: string
          utm_medium: string
          utm_source: string
          visits: number
        }[]
      }
      admin_unlock_user: { Args: { _user_id: string }; Returns: undefined }
      admin_update_signup_response: {
        Args: {
          _discovery_channel?: string
          _discovery_channel_other?: string
          _id: string
        }
        Returns: undefined
      }
      admin_update_subscription: {
        Args: {
          _plan: Database["public"]["Enums"]["subscription_plan"]
          _status?: string
          _user_id: string
        }
        Returns: undefined
      }
      admin_upsert_vault_secret: {
        Args: { _name: string; _secret: string }
        Returns: undefined
      }
      advance_lead_stage: {
        Args: { _lead_id: string; _target: string }
        Returns: undefined
      }
      agency_client_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          client_id: string
          client_user_id: string
          emails_sent_count: number
          last_activity_at: string
          leads_count: number
          sequences_count: number
        }[]
      }
      agent_mission_ensure_job: { Args: { p_run_id: string }; Returns: string }
      agent_mission_next_run: {
        Args: {
          p_days: number[]
          p_from: string
          p_hour: number
          p_minute: number
          p_timezone: string
        }
        Returns: string
      }
      agent_mission_window_key: {
        Args: { p_at: string; p_timezone: string }
        Returns: string
      }
      agent_mission_workspace_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      agent_missions_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      agent_reply_plan_limit: { Args: { p_user_id: string }; Returns: number }
      agent_skills_workspace_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      agent_step_owned: {
        Args: { p_owner: string; p_step_id: string }
        Returns: boolean
      }
      api_tier_limits: {
        Args: { _plan: Database["public"]["Enums"]["subscription_plan"] }
        Returns: {
          per_day: number
          per_minute: number
        }[]
      }
      apply_reply_to_sequence: {
        Args: {
          p_check_back_at?: string
          p_lead_id: string
          p_triage: string
          p_user_id: string
        }
        Returns: Json
      }
      apply_search_meter: {
        Args: {
          p_credit_delta: number
          p_daily_cap?: number
          p_daily_delta: number
          p_description: string
          p_gate?: boolean
          p_user_id: string
        }
        Returns: Json
      }
      apply_stripe_event_to_subscription: {
        Args: {
          _event_created_at: string
          _event_id: string
          _updates: Json
          _user_id: string
        }
        Returns: {
          applied: boolean
          reason: string
        }[]
      }
      appsumo_apply_event: { Args: { payload: Json }; Returns: Json }
      appsumo_claim_license: {
        Args: { claim_hash: string; owner_id: string }
        Returns: Json
      }
      appsumo_refresh_credits: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      appsumo_sync_subscription: {
        Args: { owner_id: string }
        Returns: undefined
      }
      attach_support_auth_session: {
        Args: { p_event_id: string; p_session_id: string }
        Returns: boolean
      }
      attach_verdict_to_send: {
        Args: {
          p_sent_email_id: string
          p_user_id: string
          p_verdict_id: string
        }
        Returns: boolean
      }
      begin_research_run: {
        Args: { p_force?: boolean; p_lead_id: string; p_user_id: string }
        Returns: string
      }
      begin_scheduled_email_send: {
        Args: { p_id: string }
        Returns: {
          id: string
        }[]
      }
      billing_bump_failed_invoice_count: {
        Args: { _user_id: string }
        Returns: number
      }
      billing_downgrade_to_free: {
        Args: { _details?: Json; _reason: string; _user_id: string }
        Returns: boolean
      }
      billing_expire_grace_periods: {
        Args: Record<PropertyKey, never>
        Returns: {
          paused: boolean
          user_id: string
        }[]
      }
      billing_record_auto_pause: {
        Args: { _details?: Json; _reason: string; _user_id: string }
        Returns: undefined
      }
      billing_record_auto_resume: {
        Args: { _details?: Json; _reason?: string; _user_id: string }
        Returns: boolean
      }
      billing_reset_failed_invoice_count: {
        Args: { _user_id: string }
        Returns: undefined
      }
      billing_restore_previous_plan: {
        Args: { _details?: Json; _reason?: string; _user_id: string }
        Returns: boolean
      }
      billing_start_grace_period: {
        Args: {
          _days?: number
          _details?: Json
          _reason?: string
          _user_id: string
        }
        Returns: string
      }
      bump_bulk_run: {
        Args: {
          p_drafted: number
          p_failed: number
          p_researched: number
          p_run: string
          p_skipped: number
        }
        Returns: undefined
      }
      cancel_agent_run: {
        Args: { p_run_id: string; p_user_id: string }
        Returns: number
      }
      cancel_queued_sequence_mail: {
        Args: { p_enrollment_id: string; p_reason: string }
        Returns: number
      }
      capture_send_snapshot: {
        Args: {
          p_copy?: Json
          p_scorer_version?: string
          p_sent_email_id: string
          p_user_id: string
        }
        Returns: string
      }
      channel_action_has_consent: {
        Args: {
          p_kind: string
          p_lead_id: string
          p_source: string
          p_user_id: string
        }
        Returns: boolean
      }
      channel_action_limit: {
        Args: { p_connection_id: string; p_kind: string }
        Returns: number
      }
      channel_action_still_sendable: {
        Args: { p_action_id: string; p_worker_id: string }
        Returns: Json
      }
      channel_actions_remaining: {
        Args: { p_connection_id: string; p_kind: string }
        Returns: number
      }
      channel_connection_limit: { Args: { p_owner: string }; Returns: number }
      channel_pool_for: { Args: { p_user_id: string }; Returns: string }
      channel_record_action: {
        Args: { p_connection_id: string; p_kind: string }
        Returns: undefined
      }
      channel_under_cap: {
        Args: { p_connection_id: string; p_kind: string }
        Returns: boolean
      }
      channel_within_hours: {
        Args: { p_connection_id: string }
        Returns: boolean
      }
      check_ai_gateway_usage_alert: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      check_expiring_api_keys: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      claim_agent_events: {
        Args: { p_limit?: number }
        Returns: {
          agent_config_id: string | null
          attempts: number
          claimed_at: string | null
          created_at: string
          id: string
          kind: string
          not_before: string
          payload: NonNullable<Json>
          processed_at: string | null
          ref_id: string
          result: Json | null
          status: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "agent_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_agent_job_items: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          claimed_at: string | null
          created_at: string
          draft_id: string | null
          error: string | null
          finished_at: string | null
          id: string
          job_id: string
          lead_id: string | null
          not_before: string | null
          payload: Json | null
          scheduled_at: string | null
          scheduled_email_id: string | null
          status: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "agent_job_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_agent_mission_run: {
        Args: { p_mission_id: string }
        Returns: string
      }
      claim_agent_run_step: {
        Args: {
          p_lead_id: string
          p_lease_seconds: number
          p_max_attempts: number
          p_owner: string
          p_phase: string
          p_run_id: string
          p_subject_key?: string
          p_user_id: string
        }
        Returns: {
          attempt_count: number
          payload: Json
          step_id: string
          step_status: string
        }[]
      }
      claim_ai_coach_message: {
        Args: { p_limit: number; p_period_start: string; p_user_id: string }
        Returns: Json
      }
      claim_blog_mailchimp_delivery: {
        Args: Record<PropertyKey, never>
        Returns: {
          article: NonNullable<Json>
          available_at: string
          campaign_id: string | null
          created_at: string
          error: string | null
          id: string
          post_id: string
          status: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "blog_mailchimp_deliveries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_bulk_run_items: {
        Args: { p_limit: number; p_run: string }
        Returns: {
          attempts: number
          claimed_at: string | null
          created_at: string
          draft_id: string | null
          error: string | null
          finished_at: string | null
          id: string
          lead_id: string
          next_attempt_at: string
          research_done: boolean
          run_id: string
          stage: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "bulk_run_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_channel_actions: {
        Args: { p_limit?: number; p_worker_id: string }
        Returns: {
          approval_id: string | null
          attempts: number
          body_text: string | null
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          connection_id: string
          created_at: string
          demo_seed: boolean
          enrollment_id: string | null
          error_message: string | null
          external_message_id: string | null
          id: string
          idempotency_key: string | null
          kind: string
          lead_id: string
          run_after: string
          sequence_id: string | null
          sequence_step: number | null
          source: string
          status: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "channel_actions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_channel_actions_for_connections: {
        Args: {
          p_connection_ids?: string[]
          p_limit?: number
          p_worker_id: string
        }
        Returns: {
          approval_id: string | null
          attempts: number
          body_text: string | null
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          connection_id: string
          created_at: string
          demo_seed: boolean
          enrollment_id: string | null
          error_message: string | null
          external_message_id: string | null
          id: string
          idempotency_key: string | null
          kind: string
          lead_id: string
          run_after: string
          sequence_id: string | null
          sequence_step: number | null
          source: string
          status: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "channel_actions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_due_scheduled_emails: {
        Args: { p_limit?: number }
        Returns: {
          agent_last_synced_at: string | null
          agent_thread_status: string | null
          agent_tier: string | null
          ai_generated: boolean | null
          body_html: string | null
          body_text: string | null
          body_word_count: number | null
          clicked_at: string | null
          created_at: string | null
          demo_seed: boolean
          edit_ratio: number | null
          enrollment_id: string | null
          error_message: string | null
          failed_at: string | null
          gmail_message_id: string | null
          gmail_thread_id: string | null
          has_link: boolean | null
          has_question_cta: boolean | null
          id: string
          last_opened_at: string | null
          lead_id: string | null
          open_count: number
          opened_at: string | null
          personalization_type: string | null
          quality_checker_score: number | null
          replied_at: string | null
          reply_to_gmail_thread_id: string | null
          scheduled_at: string | null
          send_attempted_at: string | null
          send_claimed_at: string | null
          send_hour_local: number | null
          send_weekday: number | null
          sending_account_id: string | null
          sent_at: string | null
          sent_by: string | null
          sequence_id: string | null
          sequence_step: number | null
          snapshot_id: string | null
          status: string | null
          subject: string
          subject_word_count: number | null
          template_id: string | null
          to_email: string
          tracking_pixel_id: string | null
          user_edited: boolean | null
          user_id: string
          variant_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "sent_emails"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_inbox_sync_sweep: {
        Args: { p_ttl_seconds: number }
        Returns: boolean
      }
      claim_mailchimp_signup_import: {
        Args: Record<PropertyKey, never>
        Returns: {
          attempts: number
          email: string
          updated_at: string
          user_id: string
        }[]
      }
      claim_reply_for_agent: {
        Args: { p_id: string; p_received_at: string; p_user_id: string }
        Returns: boolean
      }
      claim_rescore_items: {
        Args: { p_limit?: number }
        Returns: {
          id: string
          lead_id: string
          user_id: string
        }[]
      }
      claim_signal_finder_manual: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      claim_signal_finder_user: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      claim_stripe_webhook_event: {
        Args: {
          _event_id: string
          _event_type: string
          _idempotency_key?: string
          _payload: Json
        }
        Returns: {
          already_succeeded: boolean
          attempts: number
          claimed: boolean
          in_progress: boolean
          max_attempts: number
          row_id: string
        }[]
      }
      claim_visitor_resolve_jobs: {
        Args: { p_limit: number }
        Returns: {
          attempts: number
          available_at: string
          claimed_at: string | null
          created_at: string
          finished_at: string | null
          id: string
          ip_hash: string
          ip_raw: string | null
          ip_raw_until: string | null
          last_error: string | null
          network_prefix: string | null
          site_id: string
          status: string
          user_id: string
          visitor_key: string
        }[]
        SetofOptions: {
          from: "*"
          to: "visitor_resolve_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_visitor_rule_run: {
        Args: { p_match_id: string; p_rule_id: string; p_user_id: string }
        Returns: boolean
      }
      claim_warmup_sends: {
        Args: {
          p_daily_target: number
          p_from_account: string
          p_per_run: number
          p_to_accounts: string[]
        }
        Returns: {
          id: string
          to_account_id: string
        }[]
      }
      cleanup_expired_cache: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_rl_buckets: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_user_activity: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      close_outbound_run: {
        Args: { p_run_id: string; p_user_id: string }
        Returns: boolean
      }
      complete_agent_run_step: {
        Args: { p_owner: string; p_payload?: Json; p_step_id: string }
        Returns: boolean
      }
      consume_ai_coach_message: {
        Args: { p_id: string; p_user_id: string }
        Returns: boolean
      }
      consume_rate_limit: {
        Args: { _key: string; _max: number; _window_seconds: number }
        Returns: boolean
      }
      consume_research: {
        Args: { p_cap: number; p_user_id: string }
        Returns: number
      }
      credit_bounced_send: {
        Args: { _sent_email_id: string }
        Returns: undefined
      }
      cron_http_post: {
        Args: {
          body?: Json
          headers?: Json
          params?: Json
          timeout_milliseconds?: number
          url: string
        }
        Returns: number
      }
      current_month_start_utc: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      custom_skill_limit: { Args: { p_plan: string }; Returns: number }
      dataset_breakdown: {
        Args: { p_dimension: string }
        Returns: {
          finalized: number
          positive_rate: number
          positives: number
          value: string
        }[]
      }
      dataset_readiness: { Args: Record<PropertyKey, never>; Returns: Json }
      dataset_target_examples: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dataset_target_positives: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      deduct_search_credits: {
        Args: { _amount: number; _description?: string }
        Returns: Json
      }
      delete_recorded_support_session: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      deliverability_call_edge: {
        Args: { p_function_name: string; p_payload?: Json }
        Returns: number
      }
      enqueue_due_agent_missions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      enqueue_webhook_event: {
        Args: { _event: string; _payload: Json; _user_id: string }
        Returns: number
      }
      enroll_auto_followup: {
        Args: { p_lead_id: string; p_sent_at?: string; p_user_id: string }
        Returns: string
      }
      ensure_auto_followup_sequence: {
        Args: { p_user_id: string }
        Returns: string
      }
      get_api_key_value: { Args: { _id: string }; Returns: string }
      get_daily_email_count: { Args: { p_user_id: string }; Returns: number }
      get_deliverability_live_stats: {
        Args: { p_days?: number }
        Returns: {
          bounce_rate: number
          bounced: number
          complaint_rate: number
          complaints: number
          open_rate: number
          opened: number
          outreach_sent: number
          reputation_score: number
          sending_account_id: string
          volume: number
          warmup_inbox: number
          warmup_inbox_rate: number
          warmup_replied: number
          warmup_reply_rate: number
          warmup_sent: number
          warmup_spam: number
        }[]
      }
      get_email_send_trend: {
        Args: { _days?: number }
        Returns: {
          day: string
          sent: number
        }[]
      }
      get_expiring_trials: {
        Args: { _days_until_expiry: number }
        Returns: {
          days_remaining: number
          email: string
          full_name: string
          trial_end_date: string
          user_id: string
        }[]
      }
      get_integration_connection_state: {
        Args: Record<PropertyKey, never>
        Returns: {
          connected_email: string
          has_refresh_token: boolean
          id: string
          integration_id: string
          is_active: boolean
          token_expires_at: number
        }[]
      }
      get_maintenance_message: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_maintenance_status: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      get_monthly_email_count: { Args: { p_user_id: string }; Returns: number }
      get_monthly_email_limit: {
        Args: { _plan: Database["public"]["Enums"]["subscription_plan"] }
        Returns: number
      }
      get_monthly_email_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          daily_limit: number
          daily_remaining: number
          daily_sent: number
          monthly_limit: number
          monthly_remaining: number
          monthly_reset_at: string
          monthly_sent: number
          plan: Database["public"]["Enums"]["subscription_plan"]
        }[]
      }
      get_my_referral_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_reputation_inputs: {
        Args: { p_days?: number }
        Returns: {
          bounced: number
          complaints: number
          opened: number
          sending_account_id: string
          sent: number
          user_id: string
          warmup_inbox: number
          warmup_replied: number
          warmup_sent: number
          warmup_spam: number
        }[]
      }
      get_sequence_monthly_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          sent_this_month: number
          sequence_id: string
          sequence_name: string
        }[]
      }
      get_service_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          severity: string
          since: string
        }[]
      }
      get_user_leads_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          leads_count: number
          leads_limit: number
          plan: Database["public"]["Enums"]["subscription_plan"]
        }[]
      }
      get_user_plan: {
        Args: Record<PropertyKey, never>
        Returns: {
          has_ai_coach: boolean
          has_analytics: boolean
          has_api_access: boolean
          has_automations: boolean
          leads_limit: number
          plan: Database["public"]["Enums"]["subscription_plan"]
        }[]
      }
      get_webhook_secret: { Args: { webhook_id: string }; Returns: string }
      grant_topup_credits: {
        Args: {
          p_amount_paid: number
          p_prospects: number
          p_session_id: string
          p_user_id: string
        }
        Returns: Json
      }
      has_active_support_grant: {
        Args: { _scope?: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      increment_account_send: {
        Args: { p_account_id: string }
        Returns: boolean
      }
      increment_ai_gateway_usage: {
        Args: { p_credits?: number }
        Returns: undefined
      }
      increment_daily_emails_sent: {
        Args: { _sent_email_id?: string; _user_id: string }
        Returns: undefined
      }
      internal_job_key: { Args: Record<PropertyKey, never>; Returns: string }
      is_demo_mode: { Args: { _user_id: string }; Returns: boolean }
      latest_outbound_verdict: {
        Args: { p_content_hash: string; p_user_id: string }
        Returns: {
          content_hash: string
          gate_status: string
          id: string
          prompt_hash: string
          rubric_prompt_hash: string
        }[]
      }
      lead_intelligence_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      leads_due_for_hiring_refresh: {
        Args: { p_limit?: number }
        Returns: {
          lead_id: string
          user_id: string
        }[]
      }
      lease_channel_connections: {
        Args: {
          p_channel: string
          p_connection_id?: string
          p_max: number
          p_pool: string
          p_ttl_seconds?: number
          p_worker_id: string
        }
        Returns: {
          channel: string
          connected_by: string | null
          counters: NonNullable<Json>
          counters_date: string | null
          created_at: string
          daily_limits: NonNullable<Json>
          demo_seed: boolean
          display_name: string | null
          external_account_id: string | null
          id: string
          last_heartbeat_at: string | null
          lease_expires_at: string | null
          provider: string
          proxy_id: string | null
          proxy_source: string | null
          qr_expires_at: string | null
          qr_payload: string | null
          risk_accepted_at: string | null
          risk_terms_version: string | null
          sign_in_method: string | null
          status: string
          status_detail: string | null
          timezone: string
          updated_at: string
          user_id: string
          verification_expires_at: string | null
          verification_kind: string | null
          warmup_started_at: string | null
          weekly_invites: number
          weekly_invites_week: string | null
          worker_id: string | null
          worker_pool: string
          working_hours: NonNullable<Json>
        }[]
        SetofOptions: {
          from: "*"
          to: "channel_connections"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      list_agent_tool_receipts: {
        Args: { p_run_id: string; p_user_id: string }
        Returns: {
          detail: string
          status: string
          tool_name: string
        }[]
      }
      lock_expired_trials: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      log_security_event: {
        Args: {
          _details?: Json
          _event_type: string
          _ip_address?: string
          _severity?: string
          _user_agent?: string
          _user_id?: string
        }
        Returns: string
      }
      log_signup_event: {
        Args: {
          _details?: Json
          _email?: string
          _message?: string
          _source?: string
          _stage?: string
          _status?: string
          _user_id: string
        }
        Returns: undefined
      }
      mcp_consume_call: { Args: { _tool: string }; Returns: Json }
      next_inbox_sync_users: {
        Args: { p_limit: number }
        Returns: {
          user_id: string
        }[]
      }
      next_month_start_utc: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      note_inbox_sync_started: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      open_outbound_run: { Args: { p_user_id: string }; Returns: string }
      outbound_canary_enabled: { Args: { p_user_id: string }; Returns: boolean }
      outbound_durable_enabled: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      outcome_company_size_band:
        | { Args: { p_employees: number; p_raw: string }; Returns: string }
        | { Args: { p_employees: string; p_raw: string }; Returns: string }
      outcome_consent_state: { Args: { p_user_id: string }; Returns: Json }
      outcome_consent_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      outcome_seniority_band: { Args: { p_raw: string }; Returns: string }
      outcome_silence_days: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      pick_sending_account: { Args: { p_user_id: string }; Returns: string }
      pin_new_auth_session: {
        Args: { p_session_id: string; p_user_id: string }
        Returns: boolean
      }
      plan_for_user: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["subscription_plan"]
      }
      plan_search_credits: {
        Args: { _plan: Database["public"]["Enums"]["subscription_plan"] }
        Returns: number
      }
      queue_saved_draft_outbox: {
        Args: { p_items: Json; p_user_id: string }
        Returns: Json
      }
      recompute_activation: { Args: { _user_id: string }; Returns: undefined }
      record_agent_tool_receipt: {
        Args: {
          p_detail: string
          p_run_id: string
          p_status: string
          p_tool_name: string
          p_user_id: string
        }
        Returns: string
      }
      record_ai_usage: {
        Args: {
          p_completion_tokens?: number
          p_cost_usd?: number
          p_fn: string
          p_model: string
          p_prompt_tokens?: number
          p_provider: string
          p_user_id?: string
        }
        Returns: number
      }
      record_dataset_stats: { Args: { p_as_of?: string }; Returns: number }
      record_inbox_sync_result: {
        Args: { p_error: string; p_user_id: string }
        Returns: number
      }
      record_marketing_email_consent: {
        Args: { p_opt_in: boolean }
        Returns: undefined
      }
      record_outbound_verdict: {
        Args: {
          p_body: string
          p_content_hash: string
          p_findings: Json
          p_gate_status: string
          p_lead_id: string
          p_prompt_hash: string
          p_rubric: Json
          p_rubric_availability: string
          p_rubric_prompt_hash: string
          p_shadow: boolean
          p_shadow_mismatch: boolean
          p_subject: string
          p_user_id: string
        }
        Returns: string
      }
      record_user_login: {
        Args: {
          p_ip_address?: string
          p_login_method?: string
          p_status?: string
          p_user_agent?: string
          p_user_email?: string
          p_user_id: string
        }
        Returns: undefined
      }
      reengagement_candidates: {
        Args: { p_inactive_days?: number; p_limit?: number }
        Returns: {
          created_at: string
          days_inactive: number
          email: string
          full_name: string
          id: string
          last_sign_in_at: string
          never_signed_in: boolean
        }[]
      }
      release_agent_job_items: { Args: { p_ids: string[] }; Returns: number }
      release_ai_coach_message: {
        Args: { p_id: string; p_user_id: string }
        Returns: boolean
      }
      release_bulk_run_lease: {
        Args: { p_run: string; p_token: string }
        Returns: undefined
      }
      release_channel_action: {
        Args: { p_action_id: string; p_worker_id: string }
        Returns: boolean
      }
      release_channel_connection: {
        Args: { p_connection_id: string; p_worker_id: string }
        Returns: boolean
      }
      release_inbox_sync_sweep: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      release_rescore_items: { Args: { p_ids: string[] }; Returns: number }
      release_scheduled_email_claims: {
        Args: { p_ids: string[] }
        Returns: number
      }
      release_stale_agent_job_items: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      release_stale_rescore_items: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      release_stale_scheduled_email_claims: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      replace_research_snapshots: {
        Args: {
          p_lead_id: string
          p_receipt: Json
          p_rows: Json
          p_user_id: string
        }
        Returns: undefined
      }
      reset_daily_email_counters: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      resume_due_enrollments: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      revoke_support_auth_session: {
        Args: { p_session_id: string }
        Returns: boolean
      }
      revoke_support_sessions_for_grant: {
        Args: { p_grant_id: string }
        Returns: number
      }
      save_signal_lead: {
        Args: {
          p_charge: boolean
          p_description: string
          p_lead: Json
          p_signal: Json
          p_user_id: string
        }
        Returns: Json
      }
      saved_lead_facets: { Args: Record<PropertyKey, never>; Returns: Json }
      search_saved_leads: {
        Args: {
          p_company_size?: string
          p_desc?: boolean
          p_enriched?: string
          p_industry?: string
          p_intent_label?: string
          p_limit?: number
          p_next_step?: string
          p_offset?: number
          p_priority?: string
          p_search?: string
          p_seniority?: string
          p_show?: string
          p_sort?: string
          p_stage?: string
          p_tier?: string
        }
        Returns: {
          company_name: string
          company_size: string
          company_website: string
          contact_email: string
          contact_name: string
          contact_phone: string
          contact_phone_type: string
          created_at: string
          department: string
          enriched_at: string
          enrichment_status: string
          fit_score: number
          icp_score: number
          id: string
          industry: string
          intent_label: string
          intent_score: number
          job_title: string
          last_contacted_at: string
          linkedin_url: string
          pipeline_stage: string
          recommended_angle: string
          seniority: string
          signal_date: string
          source: string
          tier: string
          total_count: number
          updated_at: string
          user_id: string
        }[]
      }
      seed_objection_entries: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      seed_personas: { Args: { p_user_id: string }; Returns: undefined }
      set_outcome_consent: {
        Args: { p_consent: boolean; p_source?: string; p_user_id: string }
        Returns: Json
      }
      store_research_snapshots: {
        Args: {
          p_lead_id: string
          p_receipt: Json
          p_rows: Json
          p_run_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      support_auth_session_state: {
        Args: { p_session_id: string }
        Returns: Json
      }
      sweep_lead_no_response: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      sync_channel_worker_pool: { Args: { p_user_id: string }; Returns: number }
      system_health_alert: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      touch_last_active: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trg_activation_ensure_row: {
        Args: { _signed_up: string; _uid: string }
        Returns: undefined
      }
      trigger_agent_events: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trigger_agent_jobs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trigger_bulk_runs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trigger_hiring_refresh: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trigger_rescore_queue: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trigger_signal_finder: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      trigger_visitor_resolve: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      visitor_apply_retention: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      visitor_intelligence_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      visitor_workspace_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      webhook_has_secret: { Args: { _webhook_id: string }; Returns: boolean }
      webhook_secret_masked: { Args: { _webhook_id: string }; Returns: string }
      youtube_creator_workspace_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "user"
      subscription_plan:
        | "free"
        | "starter"
        | "growth"
        | "pro"
        | "elite"
        | "agency"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
      subscription_plan: [
        "free",
        "starter",
        "growth",
        "pro",
        "elite",
        "agency",
      ],
    },
  },
} as const
