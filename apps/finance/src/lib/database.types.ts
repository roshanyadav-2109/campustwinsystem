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
    PostgrestVersion: "14.18"
  }
  core: {
    Tables: {
      audit_event: {
        Row: {
          action: string
          actor_email: string | null
          actor_user_id: string | null
          at: string
          data: Json
          entity: string | null
          entity_id: string | null
          id: number
          org_id: string | null
          product_code: string | null
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_user_id?: string | null
          at?: string
          data?: Json
          entity?: string | null
          entity_id?: string | null
          id?: never
          org_id?: string | null
          product_code?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_user_id?: string | null
          at?: string
          data?: Json
          entity?: string | null
          entity_id?: string | null
          id?: never
          org_id?: string | null
          product_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_event_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisation"
            referencedColumns: ["id"]
          },
        ]
      }
      auth_throttle: {
        Row: {
          fails: number
          key: string
          locked_until: string | null
          updated_at: string
        }
        Insert: {
          fails?: number
          key: string
          locked_until?: string | null
          updated_at?: string
        }
        Update: {
          fails?: number
          key?: string
          locked_until?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      device: {
        Row: {
          browser: string | null
          device_key_hash: string
          first_seen: string
          id: string
          last_city: string | null
          last_ip: unknown
          last_region: string | null
          last_seen: string
          name: string | null
          os: string | null
          prompted: boolean
          revoked_at: string | null
          user_agent: string | null
          user_id: string
        }
        Insert: {
          browser?: string | null
          device_key_hash: string
          first_seen?: string
          id?: string
          last_city?: string | null
          last_ip?: unknown
          last_region?: string | null
          last_seen?: string
          name?: string | null
          os?: string | null
          prompted?: boolean
          revoked_at?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          browser?: string | null
          device_key_hash?: string
          first_seen?: string
          id?: string
          last_city?: string | null
          last_ip?: unknown
          last_region?: string | null
          last_seen?: string
          name?: string | null
          os?: string | null
          prompted?: boolean
          revoked_at?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      device_session: {
        Row: {
          device_id: string
          session_id: string
        }
        Insert: {
          device_id: string
          session_id: string
        }
        Update: {
          device_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_session_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "device"
            referencedColumns: ["id"]
          },
        ]
      }
      device_signin: {
        Row: {
          at: string
          city: string | null
          device_id: string
          id: number
          ip: unknown
        }
        Insert: {
          at?: string
          city?: string | null
          device_id: string
          id?: number
          ip?: unknown
        }
        Update: {
          at?: string
          city?: string | null
          device_id?: string
          id?: number
          ip?: unknown
        }
        Relationships: [
          {
            foreignKeyName: "device_signin_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "device"
            referencedColumns: ["id"]
          },
        ]
      }
      membership: {
        Row: {
          created_at: string
          id: string
          org_id: string
          role: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          role?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          role?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "membership_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisation"
            referencedColumns: ["id"]
          },
        ]
      }
      mfa_backup_code: {
        Row: {
          code_hash: string
          created_at: string
          id: number
          salt: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          id?: number
          salt: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: number
          salt?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      organisation: {
        Row: {
          address: string | null
          billing_email: string | null
          country: string
          created_at: string
          gstin: string | null
          id: string
          kind: string
          legal_name: string | null
          name: string
          pan: string | null
          parent_id: string | null
          phone: string | null
          slug: string | null
          state: string | null
          status: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          billing_email?: string | null
          country?: string
          created_at?: string
          gstin?: string | null
          id?: string
          kind?: string
          legal_name?: string | null
          name: string
          pan?: string | null
          parent_id?: string | null
          phone?: string | null
          slug?: string | null
          state?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          billing_email?: string | null
          country?: string
          created_at?: string
          gstin?: string | null
          id?: string
          kind?: string
          legal_name?: string | null
          name?: string
          pan?: string | null
          parent_id?: string | null
          phone?: string | null
          slug?: string | null
          state?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organisation_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "organisation"
            referencedColumns: ["id"]
          },
        ]
      }
      passkey: {
        Row: {
          backed_up: boolean
          counter: number
          created_at: string
          credential_id: string
          device_type: string | null
          id: string
          last_used_at: string | null
          name: string | null
          public_key: string
          transports: string[]
          user_id: string
        }
        Insert: {
          backed_up?: boolean
          counter?: number
          created_at?: string
          credential_id: string
          device_type?: string | null
          id?: string
          last_used_at?: string | null
          name?: string | null
          public_key: string
          transports?: string[]
          user_id: string
        }
        Update: {
          backed_up?: boolean
          counter?: number
          created_at?: string
          credential_id?: string
          device_type?: string | null
          id?: string
          last_used_at?: string | null
          name?: string | null
          public_key?: string
          transports?: string[]
          user_id?: string
        }
        Relationships: []
      }
      password_set_link: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: number
          school_id: number | null
          token_hash: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: number
          school_id?: number | null
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: number
          school_id?: number | null
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      plan: {
        Row: {
          active: boolean
          code: string
          created_at: string
          features: Json
          id: string
          name: string
          period: string
          price_paise: number
          product_code: string
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          features?: Json
          id?: string
          name: string
          period?: string
          price_paise?: number
          product_code: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          features?: Json
          id?: string
          name?: string
          period?: string
          price_paise?: number
          product_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_product_code_fkey"
            columns: ["product_code"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["code"]
          },
        ]
      }
      product: {
        Row: {
          code: string
          created_at: string
          name: string
          sort: number
          status: string
          unit: string
        }
        Insert: {
          code: string
          created_at?: string
          name: string
          sort?: number
          status?: string
          unit: string
        }
        Update: {
          code?: string
          created_at?: string
          name?: string
          sort?: number
          status?: string
          unit?: string
        }
        Relationships: []
      }
      product_access: {
        Row: {
          granted_at: string
          membership_id: string
          product_code: string
        }
        Insert: {
          granted_at?: string
          membership_id: string
          product_code: string
        }
        Update: {
          granted_at?: string
          membership_id?: string
          product_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_access_membership_id_fkey"
            columns: ["membership_id"]
            isOneToOne: false
            referencedRelation: "membership"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_access_product_code_fkey"
            columns: ["product_code"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["code"]
          },
        ]
      }
      reserved_name: {
        Row: {
          name: string
        }
        Insert: {
          name: string
        }
        Update: {
          name?: string
        }
        Relationships: []
      }
      second_step_done: {
        Row: {
          at: string
          method: string
          session_id: string
          user_id: string
        }
        Insert: {
          at?: string
          method: string
          session_id: string
          user_id: string
        }
        Update: {
          at?: string
          method?: string
          session_id?: string
          user_id?: string
        }
        Relationships: []
      }
      signup_intent: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          kind: string
          org_id: string | null
          org_name: string
          state: string | null
          used_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          expires_at: string
          kind: string
          org_id?: string | null
          org_name: string
          state?: string | null
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          kind?: string
          org_id?: string | null
          org_name?: string
          state?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signup_intent_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisation"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription: {
        Row: {
          cancelled_at: string | null
          created_at: string
          current_period_end: string | null
          id: string
          notes: string | null
          org_id: string
          plan_id: string | null
          product_code: string
          quantity: number | null
          started_at: string
          status: string
          trial_ends_at: string | null
          updated_at: string
        }
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          id?: string
          notes?: string | null
          org_id: string
          plan_id?: string | null
          product_code: string
          quantity?: number | null
          started_at?: string
          status?: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          id?: string
          notes?: string | null
          org_id?: string
          plan_id?: string | null
          product_code?: string
          quantity?: number | null
          started_at?: string
          status?: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisation"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plan"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_product_code_fkey"
            columns: ["product_code"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["code"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      app_person_access: {
        Args: {
          p_action: string
          p_org: string
          p_product: string
          p_target: string
        }
        Returns: string
      }
      app_person_state: {
        Args: { p_users: string[] }
        Returns: {
          has_password: boolean
          passkeys: number
          totp: number
          user_id: string
          via_provider: boolean
        }[]
      }
      auth_throttle_check: { Args: { p_key: string }; Returns: number }
      auth_throttle_clear: { Args: { p_key: string }; Returns: undefined }
      auth_throttle_fail: {
        Args: { p_free?: number; p_key: string }
        Returns: number
      }
      device_list: { Args: { p_this?: string; p_user: string }; Returns: Json }
      device_name: {
        Args: { p_key_hash: string; p_user: string }
        Returns: string
      }
      device_purge: { Args: never; Returns: number }
      device_register: {
        Args: {
          p_browser: string
          p_city: string
          p_ip: string
          p_key_hash: string
          p_os: string
          p_region: string
          p_session: string
          p_ua: string
          p_user: string
        }
        Returns: Json
      }
      device_rename: {
        Args: { p_device: string; p_name: string; p_user: string }
        Returns: boolean
      }
      device_revoke: {
        Args: { p_device: string; p_user: string }
        Returns: number
      }
      device_revoke_others: {
        Args: { p_keep_key_hash: string; p_user: string }
        Returns: number
      }
      device_skip: {
        Args: { p_key_hash: string; p_user: string }
        Returns: undefined
      }
      ensure_campustwin_subscription: {
        Args: { p_org: string }
        Returns: undefined
      }
      login_for_email: { Args: { p_email: string }; Returns: string }
      mfa_backup_issue: { Args: never; Returns: string[] }
      mfa_backup_left: { Args: never; Returns: number }
      mfa_backup_use: { Args: { p_code: string }; Returns: boolean }
      mfa_reset: { Args: { p_keep?: string; p_user: string }; Returns: number }
      org_status: { Args: { p: string }; Returns: string }
      password_set_issue: {
        Args: { p_by?: string; p_school?: number; p_user: string }
        Returns: string
      }
      password_set_peek: { Args: { p_token: string }; Returns: string }
      password_set_use: { Args: { p_token: string }; Returns: string }
      release_org: { Args: { p_org: string }; Returns: undefined }
      second_step_mark: {
        Args: { p_method?: string; p_session: string; p_user: string }
        Returns: boolean
      }
      second_step_methods: { Args: { p_user: string }; Returns: Json }
      session_alive: { Args: { p_session: string }; Returns: boolean }
      signup_begin: {
        Args: {
          p_email: string
          p_kind: string
          p_name: string
          p_state: string
        }
        Returns: undefined
      }
      signup_finish: { Args: { p_email: string }; Returns: string }
      signup_organisation: {
        Args: {
          p_kind: string
          p_name: string
          p_owner_email: string
          p_state: string
        }
        Returns: string
      }
      user_has_password: { Args: { p_user: string }; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  fin: {
    Tables: {
      account: {
        Row: {
          account_type: string | null
          active: boolean
          bank_account_no: string | null
          code: string
          cost_centre_required: boolean
          created_at: string
          fund_id: number | null
          id: number
          ifsc: string | null
          is_group: boolean
          name: string
          org_id: string
          parent_id: number | null
          root_type: string
          tally_group: string | null
        }
        Insert: {
          account_type?: string | null
          active?: boolean
          bank_account_no?: string | null
          code: string
          cost_centre_required?: boolean
          created_at?: string
          fund_id?: number | null
          id?: never
          ifsc?: string | null
          is_group?: boolean
          name: string
          org_id: string
          parent_id?: number | null
          root_type: string
          tally_group?: string | null
        }
        Update: {
          account_type?: string | null
          active?: boolean
          bank_account_no?: string | null
          code?: string
          cost_centre_required?: boolean
          created_at?: string
          fund_id?: number | null
          id?: never
          ifsc?: string | null
          is_group?: boolean
          name?: string
          org_id?: string
          parent_id?: number | null
          root_type?: string
          tally_group?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_fund_fk"
            columns: ["org_id", "fund_id"]
            isOneToOne: false
            referencedRelation: "fund"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "account_org_id_parent_id_fkey"
            columns: ["org_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      allocation: {
        Row: {
          against_id: number
          amount: number
          id: number
          org_id: string
          voucher_id: number
        }
        Insert: {
          against_id: number
          amount: number
          id?: never
          org_id: string
          voucher_id: number
        }
        Update: {
          against_id?: number
          amount?: number
          id?: never
          org_id?: string
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "allocation_org_id_against_id_fkey"
            columns: ["org_id", "against_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "allocation_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      approval: {
        Row: {
          amount: number | null
          checker_id: string | null
          checker_role: string
          created_at: string
          decided_at: string | null
          id: number
          kind: string
          maker_id: string
          org_id: string
          payload: Json
          reason: string | null
          ref: string
          status: string
          summary: string | null
          used_at: string | null
        }
        Insert: {
          amount?: number | null
          checker_id?: string | null
          checker_role?: string
          created_at?: string
          decided_at?: string | null
          id?: never
          kind: string
          maker_id: string
          org_id: string
          payload?: Json
          reason?: string | null
          ref: string
          status?: string
          summary?: string | null
          used_at?: string | null
        }
        Update: {
          amount?: number | null
          checker_id?: string | null
          checker_role?: string
          created_at?: string
          decided_at?: string | null
          id?: never
          kind?: string
          maker_id?: string
          org_id?: string
          payload?: Json
          reason?: string | null
          ref?: string
          status?: string
          summary?: string | null
          used_at?: string | null
        }
        Relationships: []
      }
      approval_policy: {
        Row: {
          checker_role: string
          kind: string
          org_id: string
          required: boolean
          threshold: number | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          checker_role?: string
          kind: string
          org_id: string
          required?: boolean
          threshold?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          checker_role?: string
          kind?: string
          org_id?: string
          required?: boolean
          threshold?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      asset: {
        Row: {
          book_rate: number | null
          class_id: number
          cost: number
          cost_centre_id: number | null
          created_at: string
          created_by: string | null
          disposed_on: string | null
          fund_id: number | null
          id: number
          in_use_from: string
          life_years: number | null
          location: string | null
          method: string | null
          name: string
          opening_accum: number
          org_id: string
          party_id: number | null
          purchase_date: string | null
          residual: number
          serial_no: string | null
          source_item_id: number | null
          status: string
          tag: string
          verified_note: string | null
          verified_on: string | null
        }
        Insert: {
          book_rate?: number | null
          class_id: number
          cost: number
          cost_centre_id?: number | null
          created_at?: string
          created_by?: string | null
          disposed_on?: string | null
          fund_id?: number | null
          id?: never
          in_use_from: string
          life_years?: number | null
          location?: string | null
          method?: string | null
          name: string
          opening_accum?: number
          org_id: string
          party_id?: number | null
          purchase_date?: string | null
          residual?: number
          serial_no?: string | null
          source_item_id?: number | null
          status?: string
          tag: string
          verified_note?: string | null
          verified_on?: string | null
        }
        Update: {
          book_rate?: number | null
          class_id?: number
          cost?: number
          cost_centre_id?: number | null
          created_at?: string
          created_by?: string | null
          disposed_on?: string | null
          fund_id?: number | null
          id?: never
          in_use_from?: string
          life_years?: number | null
          location?: string | null
          method?: string | null
          name?: string
          opening_accum?: number
          org_id?: string
          party_id?: number | null
          purchase_date?: string | null
          residual?: number
          serial_no?: string | null
          source_item_id?: number | null
          status?: string
          tag?: string
          verified_note?: string | null
          verified_on?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_org_id_class_id_fkey"
            columns: ["org_id", "class_id"]
            isOneToOne: false
            referencedRelation: "asset_class"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_org_id_cost_centre_id_fkey"
            columns: ["org_id", "cost_centre_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_org_id_fund_id_fkey"
            columns: ["org_id", "fund_id"]
            isOneToOne: false
            referencedRelation: "fund"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      asset_class: {
        Row: {
          accum_account_id: number
          active: boolean
          asset_account_id: number
          book_rate: number | null
          created_at: string
          expense_account_id: number
          id: number
          life_years: number | null
          method: string
          name: string
          note: string | null
          org_id: string
          residual_pct: number
          tax_block: string | null
          tax_rate: number | null
        }
        Insert: {
          accum_account_id: number
          active?: boolean
          asset_account_id: number
          book_rate?: number | null
          created_at?: string
          expense_account_id: number
          id?: never
          life_years?: number | null
          method?: string
          name: string
          note?: string | null
          org_id: string
          residual_pct?: number
          tax_block?: string | null
          tax_rate?: number | null
        }
        Update: {
          accum_account_id?: number
          active?: boolean
          asset_account_id?: number
          book_rate?: number | null
          created_at?: string
          expense_account_id?: number
          id?: never
          life_years?: number | null
          method?: string
          name?: string
          note?: string | null
          org_id?: string
          residual_pct?: number
          tax_block?: string | null
          tax_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_class_org_id_accum_account_id_fkey"
            columns: ["org_id", "accum_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_class_org_id_asset_account_id_fkey"
            columns: ["org_id", "asset_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_class_org_id_expense_account_id_fkey"
            columns: ["org_id", "expense_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      asset_dep: {
        Row: {
          amount: number
          asset_id: number
          disposal_id: number | null
          id: number
          org_id: string
          run_id: number | null
          upto: string
        }
        Insert: {
          amount: number
          asset_id: number
          disposal_id?: number | null
          id?: never
          org_id: string
          run_id?: number | null
          upto: string
        }
        Update: {
          amount?: number
          asset_id?: number
          disposal_id?: number | null
          id?: never
          org_id?: string
          run_id?: number | null
          upto?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_dep_org_id_asset_id_fkey"
            columns: ["org_id", "asset_id"]
            isOneToOne: false
            referencedRelation: "asset"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_dep_org_id_disposal_id_fkey"
            columns: ["org_id", "disposal_id"]
            isOneToOne: false
            referencedRelation: "asset_disposal"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "asset_dep_org_id_run_id_fkey"
            columns: ["org_id", "run_id"]
            isOneToOne: false
            referencedRelation: "asset_run"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      asset_disposal: {
        Row: {
          asset_id: number
          catchup: number
          created_at: string
          created_by: string | null
          date: string
          gain_loss: number | null
          id: number
          narration: string | null
          org_id: string
          proceeds: number
          proceeds_account_id: number | null
          status: string
          voucher_id: number | null
          wdv: number | null
        }
        Insert: {
          asset_id: number
          catchup?: number
          created_at?: string
          created_by?: string | null
          date: string
          gain_loss?: number | null
          id?: never
          narration?: string | null
          org_id: string
          proceeds?: number
          proceeds_account_id?: number | null
          status?: string
          voucher_id?: number | null
          wdv?: number | null
        }
        Update: {
          asset_id?: number
          catchup?: number
          created_at?: string
          created_by?: string | null
          date?: string
          gain_loss?: number | null
          id?: never
          narration?: string | null
          org_id?: string
          proceeds?: number
          proceeds_account_id?: number | null
          status?: string
          voucher_id?: number | null
          wdv?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_disposal_org_id_asset_id_fkey"
            columns: ["org_id", "asset_id"]
            isOneToOne: false
            referencedRelation: "asset"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      asset_run: {
        Row: {
          as_of: string
          assets: number
          created_at: string
          created_by: string | null
          id: number
          kind: string
          org_id: string
          posted_at: string | null
          status: string
          total: number
          voucher_id: number | null
        }
        Insert: {
          as_of: string
          assets?: number
          created_at?: string
          created_by?: string | null
          id?: never
          kind?: string
          org_id: string
          posted_at?: string | null
          status?: string
          total?: number
          voucher_id?: number | null
        }
        Update: {
          as_of?: string
          assets?: number
          created_at?: string
          created_by?: string | null
          id?: never
          kind?: string
          org_id?: string
          posted_at?: string | null
          status?: string
          total?: number
          voucher_id?: number | null
        }
        Relationships: []
      }
      audit_event: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2026_10: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2026_11: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2026_12: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_01: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_02: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_03: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_04: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_05: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_06: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_07: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_08: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_09: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_10: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_11: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2027_12: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_2028_01: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      audit_event_default: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          new_data: Json | null
          old_data: Json | null
          org_id: string
          ua: string | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id: string
          ua?: string | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          new_data?: Json | null
          old_data?: Json | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      bank_account: {
        Row: {
          account_id: number
          active: boolean
          bank_account_no: string | null
          bank_name: string | null
          branch: string | null
          created_at: string
          id: number
          ifsc: string | null
          label: string
          opening_balance: number | null
          opening_date: string | null
          org_id: string
          pay_format: string
          statement_format: string
        }
        Insert: {
          account_id: number
          active?: boolean
          bank_account_no?: string | null
          bank_name?: string | null
          branch?: string | null
          created_at?: string
          id?: never
          ifsc?: string | null
          label: string
          opening_balance?: number | null
          opening_date?: string | null
          org_id: string
          pay_format?: string
          statement_format?: string
        }
        Update: {
          account_id?: number
          active?: boolean
          bank_account_no?: string | null
          bank_name?: string | null
          branch?: string | null
          created_at?: string
          id?: never
          ifsc?: string | null
          label?: string
          opening_balance?: number | null
          opening_date?: string | null
          org_id?: string
          pay_format?: string
          statement_format?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_account_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: true
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      bank_import: {
        Row: {
          added: number
          bank_account_id: number
          duplicates: number
          file_name: string | null
          first_date: string | null
          id: number
          imported_at: string
          imported_by: string | null
          invalid: number
          last_date: string | null
          org_id: string
          received: number
        }
        Insert: {
          added?: number
          bank_account_id: number
          duplicates?: number
          file_name?: string | null
          first_date?: string | null
          id?: never
          imported_at?: string
          imported_by?: string | null
          invalid?: number
          last_date?: string | null
          org_id: string
          received?: number
        }
        Update: {
          added?: number
          bank_account_id?: number
          duplicates?: number
          file_name?: string | null
          first_date?: string | null
          id?: never
          imported_at?: string
          imported_by?: string | null
          invalid?: number
          last_date?: string | null
          org_id?: string
          received?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_import_org_id_bank_account_id_fkey"
            columns: ["org_id", "bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      bank_match: {
        Row: {
          bank_account_id: number
          booked_on: string
          cleared_on: string
          gl_id: number | null
          grp: string
          how: string
          id: number
          line_id: number | null
          matched_at: string
          matched_by: string | null
          org_id: string
        }
        Insert: {
          bank_account_id: number
          booked_on: string
          cleared_on: string
          gl_id?: number | null
          grp: string
          how: string
          id?: never
          line_id?: number | null
          matched_at?: string
          matched_by?: string | null
          org_id: string
        }
        Update: {
          bank_account_id?: number
          booked_on?: string
          cleared_on?: string
          gl_id?: number | null
          grp?: string
          how?: string
          id?: never
          line_id?: number | null
          matched_at?: string
          matched_by?: string | null
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_match_gl_id_fkey"
            columns: ["gl_id"]
            isOneToOne: false
            referencedRelation: "gl_entry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_match_org_id_bank_account_id_fkey"
            columns: ["org_id", "bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "bank_match_org_id_line_id_fkey"
            columns: ["org_id", "line_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_line"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      bank_rule: {
        Row: {
          account_id: number
          active: boolean
          auto_apply: boolean
          bank_account_id: number | null
          contains: string
          created_at: string
          direction: string
          id: number
          max_amount: number | null
          min_amount: number | null
          name: string
          org_id: string
          party_id: number | null
          priority: number
        }
        Insert: {
          account_id: number
          active?: boolean
          auto_apply?: boolean
          bank_account_id?: number | null
          contains: string
          created_at?: string
          direction?: string
          id?: never
          max_amount?: number | null
          min_amount?: number | null
          name: string
          org_id: string
          party_id?: number | null
          priority?: number
        }
        Update: {
          account_id?: number
          active?: boolean
          auto_apply?: boolean
          bank_account_id?: number | null
          contains?: string
          created_at?: string
          direction?: string
          id?: never
          max_amount?: number | null
          min_amount?: number | null
          name?: string
          org_id?: string
          party_id?: number | null
          priority?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_rule_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "bank_rule_org_id_bank_account_id_fkey"
            columns: ["org_id", "bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "bank_rule_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      bank_statement_line: {
        Row: {
          balance: number | null
          bank_account_id: number
          created_at: string
          credit: number
          debit: number
          description: string
          dup: number
          hash: string
          id: number
          import_id: number
          note: string | null
          org_id: string
          reference: string | null
          seq: number
          status: string
          txn_date: string
          value_date: string | null
          voucher_id: number | null
        }
        Insert: {
          balance?: number | null
          bank_account_id: number
          created_at?: string
          credit?: number
          debit?: number
          description?: string
          dup?: number
          hash: string
          id?: never
          import_id: number
          note?: string | null
          org_id: string
          reference?: string | null
          seq: number
          status?: string
          txn_date: string
          value_date?: string | null
          voucher_id?: number | null
        }
        Update: {
          balance?: number | null
          bank_account_id?: number
          created_at?: string
          credit?: number
          debit?: number
          description?: string
          dup?: number
          hash?: string
          id?: never
          import_id?: number
          note?: string | null
          org_id?: string
          reference?: string | null
          seq?: number
          status?: string
          txn_date?: string
          value_date?: string | null
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_statement_line_org_id_bank_account_id_fkey"
            columns: ["org_id", "bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "bank_statement_line_org_id_import_id_fkey"
            columns: ["org_id", "import_id"]
            isOneToOne: false
            referencedRelation: "bank_import"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      billing_event: {
        Row: {
          actor_id: string | null
          actor_label: string | null
          amount_paise: number | null
          at: string
          detail: Json
          id: number
          kind: string
          org_id: string
        }
        Insert: {
          actor_id?: string | null
          actor_label?: string | null
          amount_paise?: number | null
          at?: string
          detail?: Json
          id?: never
          kind: string
          org_id: string
        }
        Update: {
          actor_id?: string | null
          actor_label?: string | null
          amount_paise?: number | null
          at?: string
          detail?: Json
          id?: never
          kind?: string
          org_id?: string
        }
        Relationships: []
      }
      budget: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          created_by: string | null
          fy: string
          id: number
          name: string
          note: string | null
          org_id: string
          status: string
          version: number
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          fy: string
          id?: never
          name: string
          note?: string | null
          org_id: string
          status?: string
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          fy?: string
          id?: never
          name?: string
          note?: string | null
          org_id?: string
          status?: string
          version?: number
        }
        Relationships: []
      }
      budget_line: {
        Row: {
          account_id: number
          amount: number
          budget_id: number
          cost_centre_id: number | null
          fund_id: number | null
          id: number
          month: string
          org_id: string
        }
        Insert: {
          account_id: number
          amount: number
          budget_id: number
          cost_centre_id?: number | null
          fund_id?: number | null
          id?: never
          month: string
          org_id: string
        }
        Update: {
          account_id?: number
          amount?: number
          budget_id?: number
          cost_centre_id?: number | null
          fund_id?: number | null
          id?: never
          month?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_line_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "budget_line_org_id_budget_id_fkey"
            columns: ["org_id", "budget_id"]
            isOneToOne: false
            referencedRelation: "budget"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "budget_line_org_id_cost_centre_id_fkey"
            columns: ["org_id", "cost_centre_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "budget_line_org_id_fund_id_fkey"
            columns: ["org_id", "fund_id"]
            isOneToOne: false
            referencedRelation: "fund"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      chart_push: {
        Row: {
          accounts: number
          detail: Json | null
          from_org: string
          group_id: number
          id: number
          org_id: string
          pushed_at: string
          pushed_by: string | null
          version: number
        }
        Insert: {
          accounts?: number
          detail?: Json | null
          from_org: string
          group_id: number
          id?: never
          org_id: string
          pushed_at?: string
          pushed_by?: string | null
          version: number
        }
        Update: {
          accounts?: number
          detail?: Json | null
          from_org?: string
          group_id?: number
          id?: never
          org_id?: string
          pushed_at?: string
          pushed_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "chart_push_org_id_group_id_fkey"
            columns: ["org_id", "group_id"]
            isOneToOne: false
            referencedRelation: "entity_group"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      concession_rule: {
        Row: {
          active: boolean
          approval_needed: boolean
          flat: number | null
          head_id: number | null
          id: number
          kind: string
          name: string
          org_id: string
          pct: number | null
        }
        Insert: {
          active?: boolean
          approval_needed?: boolean
          flat?: number | null
          head_id?: number | null
          id?: never
          kind?: string
          name: string
          org_id: string
          pct?: number | null
        }
        Update: {
          active?: boolean
          approval_needed?: boolean
          flat?: number | null
          head_id?: number | null
          id?: never
          kind?: string
          name?: string
          org_id?: string
          pct?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "concession_rule_org_id_head_id_fkey"
            columns: ["org_id", "head_id"]
            isOneToOne: false
            referencedRelation: "fee_head"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      cost_centre: {
        Row: {
          active: boolean
          category: string | null
          code: string
          created_at: string
          id: number
          name: string
          org_id: string
          parent_id: number | null
        }
        Insert: {
          active?: boolean
          category?: string | null
          code: string
          created_at?: string
          id?: never
          name: string
          org_id: string
          parent_id?: number | null
        }
        Update: {
          active?: boolean
          category?: string | null
          code?: string
          created_at?: string
          id?: never
          name?: string
          org_id?: string
          parent_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cost_centre_org_id_parent_id_fkey"
            columns: ["org_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      demo_site: {
        Row: {
          one: boolean
          org_id: string
        }
        Insert: {
          one?: boolean
          org_id: string
        }
        Update: {
          one?: boolean
          org_id?: string
        }
        Relationships: []
      }
      entity_group: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: never
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: never
          name?: string
          org_id?: string
        }
        Relationships: []
      }
      entity_group_member: {
        Row: {
          added_at: string
          added_by: string | null
          group_id: number
          id: number
          label: string | null
          member_org_id: string
          org_id: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          group_id: number
          id?: never
          label?: string | null
          member_org_id: string
          org_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          group_id?: number
          id?: never
          label?: string | null
          member_org_id?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entity_group_member_org_id_group_id_fkey"
            columns: ["org_id", "group_id"]
            isOneToOne: false
            referencedRelation: "entity_group"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_adjustment: {
        Row: {
          account_id: number | null
          amount: number
          approval_id: number | null
          checker_id: string | null
          created_at: string
          demand_id: number | null
          id: number
          kind: string
          line_id: number | null
          maker_id: string | null
          org_id: string
          payer_id: number
          reason: string
          receipt_id: number | null
          voucher_id: number | null
        }
        Insert: {
          account_id?: number | null
          amount?: number
          approval_id?: number | null
          checker_id?: string | null
          created_at?: string
          demand_id?: number | null
          id?: never
          kind: string
          line_id?: number | null
          maker_id?: string | null
          org_id: string
          payer_id: number
          reason: string
          receipt_id?: number | null
          voucher_id?: number | null
        }
        Update: {
          account_id?: number | null
          amount?: number
          approval_id?: number | null
          checker_id?: string | null
          created_at?: string
          demand_id?: number | null
          id?: never
          kind?: string
          line_id?: number | null
          maker_id?: string | null
          org_id?: string
          payer_id?: number
          reason?: string
          receipt_id?: number | null
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fee_adjustment_org_id_payer_id_fkey"
            columns: ["org_id", "payer_id"]
            isOneToOne: false
            referencedRelation: "payer"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_batch: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          instalment_no: number | null
          kind: string
          label: string | null
          org_id: string
          payers: number
          run_on: string
          structure_id: number | null
          total: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: never
          instalment_no?: number | null
          kind: string
          label?: string | null
          org_id: string
          payers?: number
          run_on: string
          structure_id?: number | null
          total?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: never
          instalment_no?: number | null
          kind?: string
          label?: string | null
          org_id?: string
          payers?: number
          run_on?: string
          structure_id?: number | null
          total?: number
        }
        Relationships: []
      }
      fee_cheque: {
        Row: {
          bank: string | null
          bounce_charge: number
          bounce_reason: string | null
          bounced_on: string | null
          cheque_date: string | null
          cheque_no: string
          cleared_on: string | null
          created_at: string
          deposited_on: string | null
          id: number
          org_id: string
          receipt_id: number
          status: string
        }
        Insert: {
          bank?: string | null
          bounce_charge?: number
          bounce_reason?: string | null
          bounced_on?: string | null
          cheque_date?: string | null
          cheque_no: string
          cleared_on?: string | null
          created_at?: string
          deposited_on?: string | null
          id?: never
          org_id: string
          receipt_id: number
          status?: string
        }
        Update: {
          bank?: string | null
          bounce_charge?: number
          bounce_reason?: string | null
          bounced_on?: string | null
          cheque_date?: string | null
          cheque_no?: string
          cleared_on?: string | null
          created_at?: string
          deposited_on?: string | null
          id?: never
          org_id?: string
          receipt_id?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_cheque_org_id_receipt_id_fkey"
            columns: ["org_id", "receipt_id"]
            isOneToOne: false
            referencedRelation: "fee_receipt"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_day_close: {
        Row: {
          cashier_id: string
          closed_at: string
          counted_cash: number
          day: string
          difference: number | null
          id: number
          note: string | null
          org_id: string
          receipts: number
          reopen_reason: string | null
          reopened_by: string | null
          status: string
          system_cash: number
          system_other: number
        }
        Insert: {
          cashier_id: string
          closed_at?: string
          counted_cash: number
          day: string
          difference?: number | null
          id?: never
          note?: string | null
          org_id: string
          receipts?: number
          reopen_reason?: string | null
          reopened_by?: string | null
          status?: string
          system_cash?: number
          system_other?: number
        }
        Update: {
          cashier_id?: string
          closed_at?: string
          counted_cash?: number
          day?: string
          difference?: number | null
          id?: never
          note?: string | null
          org_id?: string
          receipts?: number
          reopen_reason?: string | null
          reopened_by?: string | null
          status?: string
          system_cash?: number
          system_other?: number
        }
        Relationships: []
      }
      fee_demand: {
        Row: {
          batch_id: number | null
          concession: number
          created_at: string
          demand_date: string
          due_date: string
          fine_assessed: number
          gross: number
          id: number
          instalment_no: number | null
          kind: string
          label: string
          net: number | null
          org_id: string
          paid: number
          parent_id: number | null
          payer_id: number
          status: string
          structure_id: number | null
          voucher_id: number | null
          waived: number
        }
        Insert: {
          batch_id?: number | null
          concession?: number
          created_at?: string
          demand_date: string
          due_date: string
          fine_assessed?: number
          gross?: number
          id?: never
          instalment_no?: number | null
          kind?: string
          label: string
          net?: number | null
          org_id: string
          paid?: number
          parent_id?: number | null
          payer_id: number
          status?: string
          structure_id?: number | null
          voucher_id?: number | null
          waived?: number
        }
        Update: {
          batch_id?: number | null
          concession?: number
          created_at?: string
          demand_date?: string
          due_date?: string
          fine_assessed?: number
          gross?: number
          id?: never
          instalment_no?: number | null
          kind?: string
          label?: string
          net?: number | null
          org_id?: string
          paid?: number
          parent_id?: number | null
          payer_id?: number
          status?: string
          structure_id?: number | null
          voucher_id?: number | null
          waived?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_demand_org_id_batch_id_fkey"
            columns: ["org_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "fee_batch"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fee_demand_org_id_payer_id_fkey"
            columns: ["org_id", "payer_id"]
            isOneToOne: false
            referencedRelation: "payer"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fee_demand_org_id_structure_id_fkey"
            columns: ["org_id", "structure_id"]
            isOneToOne: false
            referencedRelation: "fee_structure"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fee_demand_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_demand_line: {
        Row: {
          balance: number | null
          concession: number
          demand_id: number
          due_date: string
          gross: number
          head_id: number
          id: number
          org_id: string
          paid: number
          payer_id: number
          refunded: number
          waived: number
        }
        Insert: {
          balance?: number | null
          concession?: number
          demand_id: number
          due_date: string
          gross: number
          head_id: number
          id?: never
          org_id: string
          paid?: number
          payer_id: number
          refunded?: number
          waived?: number
        }
        Update: {
          balance?: number | null
          concession?: number
          demand_id?: number
          due_date?: string
          gross?: number
          head_id?: number
          id?: never
          org_id?: string
          paid?: number
          payer_id?: number
          refunded?: number
          waived?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_demand_line_org_id_demand_id_fkey"
            columns: ["org_id", "demand_id"]
            isOneToOne: false
            referencedRelation: "fee_demand"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fee_demand_line_org_id_head_id_fkey"
            columns: ["org_id", "head_id"]
            isOneToOne: false
            referencedRelation: "fee_head"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_head: {
        Row: {
          account_id: number
          active: boolean
          created_at: string
          fund_id: number | null
          gst_rate: number
          id: number
          kind: string
          name: string
          org_id: string
          taxable: boolean
        }
        Insert: {
          account_id: number
          active?: boolean
          created_at?: string
          fund_id?: number | null
          gst_rate?: number
          id?: never
          kind?: string
          name: string
          org_id: string
          taxable?: boolean
        }
        Update: {
          account_id?: number
          active?: boolean
          created_at?: string
          fund_id?: number | null
          gst_rate?: number
          id?: never
          kind?: string
          name?: string
          org_id?: string
          taxable?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "fee_head_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_instalment: {
        Row: {
          due_date: string
          id: number
          label: string
          no: number
          org_id: string
          percent: number
          structure_id: number
        }
        Insert: {
          due_date: string
          id?: never
          label: string
          no: number
          org_id: string
          percent: number
          structure_id: number
        }
        Update: {
          due_date?: string
          id?: never
          label?: string
          no?: number
          org_id?: string
          percent?: number
          structure_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_instalment_org_id_structure_id_fkey"
            columns: ["org_id", "structure_id"]
            isOneToOne: false
            referencedRelation: "fee_structure"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_receipt: {
        Row: {
          account_id: number
          adv_refunded: number
          advance: number | null
          allocated: number
          amount: number
          cancel_reason: string | null
          cashier_id: string | null
          counter: string | null
          created_at: string
          id: number
          mode: string
          narration: string | null
          number: string
          org_id: string
          payer_id: number
          receipt_date: string
          reference: string | null
          status: string
          voucher_id: number
        }
        Insert: {
          account_id: number
          adv_refunded?: number
          advance?: number | null
          allocated?: number
          amount: number
          cancel_reason?: string | null
          cashier_id?: string | null
          counter?: string | null
          created_at?: string
          id?: never
          mode: string
          narration?: string | null
          number: string
          org_id: string
          payer_id: number
          receipt_date: string
          reference?: string | null
          status?: string
          voucher_id: number
        }
        Update: {
          account_id?: number
          adv_refunded?: number
          advance?: number | null
          allocated?: number
          amount?: number
          cancel_reason?: string | null
          cashier_id?: string | null
          counter?: string | null
          created_at?: string
          id?: never
          mode?: string
          narration?: string | null
          number?: string
          org_id?: string
          payer_id?: number
          receipt_date?: string
          reference?: string | null
          status?: string
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_receipt_org_id_payer_id_fkey"
            columns: ["org_id", "payer_id"]
            isOneToOne: false
            referencedRelation: "payer"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fee_receipt_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_receipt_alloc: {
        Row: {
          amount: number
          created_at: string
          id: number
          line_id: number
          org_id: string
          receipt_id: number
          reversed: boolean
        }
        Insert: {
          amount: number
          created_at?: string
          id?: never
          line_id: number
          org_id: string
          receipt_id: number
          reversed?: boolean
        }
        Update: {
          amount?: number
          created_at?: string
          id?: never
          line_id?: number
          org_id?: string
          receipt_id?: number
          reversed?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "fee_receipt_alloc_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "fee_demand_line"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_receipt_alloc_org_id_receipt_id_fkey"
            columns: ["org_id", "receipt_id"]
            isOneToOne: false
            referencedRelation: "fee_receipt"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fee_settings: {
        Row: {
          concession_account: number | null
          default_bank_account: number | null
          default_cash_account: number | null
          fine_account: number | null
          org_id: string
          receipt_footer: string | null
          receipt_title: string | null
          reg_text: string | null
          updated_at: string
        }
        Insert: {
          concession_account?: number | null
          default_bank_account?: number | null
          default_cash_account?: number | null
          fine_account?: number | null
          org_id: string
          receipt_footer?: string | null
          receipt_title?: string | null
          reg_text?: string | null
          updated_at?: string
        }
        Update: {
          concession_account?: number | null
          default_bank_account?: number | null
          default_cash_account?: number | null
          fine_account?: number | null
          org_id?: string
          receipt_footer?: string | null
          receipt_title?: string | null
          reg_text?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      fee_structure: {
        Row: {
          active: boolean
          class_key: string
          created_at: string
          fy: string
          id: number
          name: string
          org_id: string
        }
        Insert: {
          active?: boolean
          class_key: string
          created_at?: string
          fy: string
          id?: never
          name: string
          org_id: string
        }
        Update: {
          active?: boolean
          class_key?: string
          created_at?: string
          fy?: string
          id?: never
          name?: string
          org_id?: string
        }
        Relationships: []
      }
      fee_structure_line: {
        Row: {
          amount: number
          head_id: number
          id: number
          org_id: string
          split: boolean
          structure_id: number
        }
        Insert: {
          amount: number
          head_id: number
          id?: never
          org_id: string
          split?: boolean
          structure_id: number
        }
        Update: {
          amount?: number
          head_id?: number
          id?: never
          org_id?: string
          split?: boolean
          structure_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_structure_line_org_id_head_id_fkey"
            columns: ["org_id", "head_id"]
            isOneToOne: false
            referencedRelation: "fee_head"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fee_structure_line_org_id_structure_id_fkey"
            columns: ["org_id", "structure_id"]
            isOneToOne: false
            referencedRelation: "fee_structure"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fine_rule: {
        Row: {
          active: boolean
          amount: number
          cap: number | null
          grace_days: number
          head_id: number
          id: number
          mode: string
          name: string
          org_id: string
        }
        Insert: {
          active?: boolean
          amount: number
          cap?: number | null
          grace_days?: number
          head_id: number
          id?: never
          mode: string
          name: string
          org_id: string
        }
        Update: {
          active?: boolean
          amount?: number
          cap?: number | null
          grace_days?: number
          head_id?: number
          id?: never
          mode?: string
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fine_rule_org_id_head_id_fkey"
            columns: ["org_id", "head_id"]
            isOneToOne: false
            referencedRelation: "fee_head"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      fund: {
        Row: {
          active: boolean
          bank_account_id: number | null
          code: string
          created_at: string
          id: number
          kind: string
          name: string
          note: string | null
          org_id: string
          surplus_account_id: number | null
        }
        Insert: {
          active?: boolean
          bank_account_id?: number | null
          code: string
          created_at?: string
          id?: never
          kind?: string
          name: string
          note?: string | null
          org_id: string
          surplus_account_id?: number | null
        }
        Update: {
          active?: boolean
          bank_account_id?: number | null
          code?: string
          created_at?: string
          id?: never
          kind?: string
          name?: string
          note?: string | null
          org_id?: string
          surplus_account_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fund_bank_fk"
            columns: ["org_id", "bank_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "fund_surplus_fk"
            columns: ["org_id", "surplus_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      gateway_event: {
        Row: {
          detail: Json | null
          event: string
          event_id: string
          id: number
          org_id: string
          received_at: string
          rzp_id: string | null
        }
        Insert: {
          detail?: Json | null
          event: string
          event_id: string
          id?: never
          org_id: string
          received_at?: string
          rzp_id?: string | null
        }
        Update: {
          detail?: Json | null
          event?: string
          event_id?: string
          id?: never
          org_id?: string
          received_at?: string
          rzp_id?: string | null
        }
        Relationships: []
      }
      gateway_setting: {
        Row: {
          enabled: boolean
          hints: Json
          key_id: string
          mode: string
          org_id: string
          provider: string
          receipt_account: number | null
          tested_at: string | null
          tested_ok: boolean | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          enabled?: boolean
          hints?: Json
          key_id: string
          mode: string
          org_id: string
          provider?: string
          receipt_account?: number | null
          tested_at?: string | null
          tested_ok?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          hints?: Json
          key_id?: string
          mode?: string
          org_id?: string
          provider?: string
          receipt_account?: number | null
          tested_at?: string | null
          tested_ok?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gateway_setting_org_id_receipt_account_fkey"
            columns: ["org_id", "receipt_account"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      gl_entry: {
        Row: {
          account_id: number
          cost_centre_id: number | null
          created_at: string
          credit: number
          date: string
          debit: number
          fund_id: number | null
          id: number
          is_closing: boolean
          is_reversal: boolean
          narration: string | null
          org_id: string
          party_id: number | null
          voucher_id: number
        }
        Insert: {
          account_id: number
          cost_centre_id?: number | null
          created_at?: string
          credit?: number
          date: string
          debit?: number
          fund_id?: number | null
          id?: never
          is_closing?: boolean
          is_reversal?: boolean
          narration?: string | null
          org_id: string
          party_id?: number | null
          voucher_id: number
        }
        Update: {
          account_id?: number
          cost_centre_id?: number | null
          created_at?: string
          credit?: number
          date?: string
          debit?: number
          fund_id?: number | null
          id?: never
          is_closing?: boolean
          is_reversal?: boolean
          narration?: string | null
          org_id?: string
          party_id?: number | null
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "gl_cc_fk"
            columns: ["org_id", "cost_centre_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "gl_entry_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "gl_entry_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "gl_entry_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "gl_fund_fk"
            columns: ["org_id", "fund_id"]
            isOneToOne: false
            referencedRelation: "fund"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      group_role: {
        Row: {
          granted_at: string
          granted_by: string | null
          group_id: number
          org_id: string
          role: string
          user_id: string
        }
        Insert: {
          granted_at?: string
          granted_by?: string | null
          group_id: number
          org_id: string
          role?: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          group_id?: number
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_role_org_id_group_id_fkey"
            columns: ["org_id", "group_id"]
            isOneToOne: false
            referencedRelation: "entity_group"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      gst_adjustment: {
        Row: {
          cess: number
          cgst: number
          created_at: string
          created_by: string | null
          id: number
          igst: number
          kind: string
          note: string | null
          org_id: string
          period: string
          sgst: number
        }
        Insert: {
          cess?: number
          cgst?: number
          created_at?: string
          created_by?: string | null
          id?: never
          igst?: number
          kind: string
          note?: string | null
          org_id: string
          period: string
          sgst?: number
        }
        Update: {
          cess?: number
          cgst?: number
          created_at?: string
          created_by?: string | null
          id?: never
          igst?: number
          kind?: string
          note?: string | null
          org_id?: string
          period?: string
          sgst?: number
        }
        Relationships: []
      }
      gst_rate_ref: {
        Row: {
          note: string | null
          rate: number
          valid_from: string
          valid_to: string | null
        }
        Insert: {
          note?: string | null
          rate: number
          valid_from: string
          valid_to?: string | null
        }
        Update: {
          note?: string | null
          rate?: number
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: []
      }
      ic_account: {
        Row: {
          account_id: number
          counterparty_org: string
          note: string | null
          org_id: string
        }
        Insert: {
          account_id: number
          counterparty_org: string
          note?: string | null
          org_id: string
        }
        Update: {
          account_id?: number
          counterparty_org?: string
          note?: string | null
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ic_account_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      import_batch: {
        Row: {
          committed_at: string | null
          company: string | null
          counts: Json
          created_at: string
          created_by: string | null
          file_name: string | null
          fy: string | null
          id: number
          kind: string
          org_id: string
          status: string
        }
        Insert: {
          committed_at?: string | null
          company?: string | null
          counts?: Json
          created_at?: string
          created_by?: string | null
          file_name?: string | null
          fy?: string | null
          id?: never
          kind: string
          org_id: string
          status?: string
        }
        Update: {
          committed_at?: string | null
          company?: string | null
          counts?: Json
          created_at?: string
          created_by?: string | null
          file_name?: string | null
          fy?: string | null
          id?: never
          kind?: string
          org_id?: string
          status?: string
        }
        Relationships: []
      }
      import_row: {
        Row: {
          batch_id: number
          data: Json
          error: string | null
          id: number
          kind: string
          org_id: string
          row_no: number
          status: string
          target_id: number | null
          voucher_id: number | null
        }
        Insert: {
          batch_id: number
          data: Json
          error?: string | null
          id?: never
          kind: string
          org_id: string
          row_no: number
          status?: string
          target_id?: number | null
          voucher_id?: number | null
        }
        Update: {
          batch_id?: number
          data?: Json
          error?: string | null
          id?: never
          kind?: string
          org_id?: string
          row_no?: number
          status?: string
          target_id?: number | null
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "import_row_org_id_batch_id_fkey"
            columns: ["org_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "import_batch"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      invoice: {
        Row: {
          amount_paise: number
          due_on: string
          extra_user_paise: number
          free_users: number
          id: number
          issued_at: string
          note: string | null
          number: string
          org_id: string
          paid_at: string | null
          payment_method: string | null
          payment_ref: string | null
          period_end: string
          period_start: string
          plan_code: string
          quantity: number
          razorpay_order: string | null
          status: string
          unit_paise: number
        }
        Insert: {
          amount_paise: number
          due_on: string
          extra_user_paise?: number
          free_users?: number
          id?: never
          issued_at?: string
          note?: string | null
          number: string
          org_id: string
          paid_at?: string | null
          payment_method?: string | null
          payment_ref?: string | null
          period_end: string
          period_start: string
          plan_code: string
          quantity: number
          razorpay_order?: string | null
          status?: string
          unit_paise: number
        }
        Update: {
          amount_paise?: number
          due_on?: string
          extra_user_paise?: number
          free_users?: number
          id?: never
          issued_at?: string
          note?: string | null
          number?: string
          org_id?: string
          paid_at?: string | null
          payment_method?: string | null
          payment_ref?: string | null
          period_end?: string
          period_start?: string
          plan_code?: string
          quantity?: number
          razorpay_order?: string | null
          status?: string
          unit_paise?: number
        }
        Relationships: []
      }
      journal_line: {
        Row: {
          account_id: number
          cost_centre_id: number | null
          credit: number
          debit: number
          fund_id: number | null
          id: number
          line_no: number
          memo: string | null
          org_id: string
          party_id: number | null
          voucher_id: number
        }
        Insert: {
          account_id: number
          cost_centre_id?: number | null
          credit?: number
          debit?: number
          fund_id?: number | null
          id?: never
          line_no: number
          memo?: string | null
          org_id: string
          party_id?: number | null
          voucher_id: number
        }
        Update: {
          account_id?: number
          cost_centre_id?: number | null
          credit?: number
          debit?: number
          fund_id?: number | null
          id?: never
          line_no?: number
          memo?: string | null
          org_id?: string
          party_id?: number | null
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "jl_cc_fk"
            columns: ["org_id", "cost_centre_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "jl_fund_fk"
            columns: ["org_id", "fund_id"]
            isOneToOne: false
            referencedRelation: "fund"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "journal_line_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "journal_line_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "journal_line_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      opening_balance: {
        Row: {
          account_id: number
          created_at: string
          credit: number
          debit: number
          fy: string
          id: number
          memo: string | null
          org_id: string
          party_id: number | null
        }
        Insert: {
          account_id: number
          created_at?: string
          credit?: number
          debit?: number
          fy: string
          id?: never
          memo?: string | null
          org_id: string
          party_id?: number | null
        }
        Update: {
          account_id?: number
          created_at?: string
          credit?: number
          debit?: number
          fy?: string
          id?: never
          memo?: string | null
          org_id?: string
          party_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "opening_balance_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "opening_balance_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      party: {
        Row: {
          active: boolean
          address: string | null
          created_at: string
          email: string | null
          gstin: string | null
          id: number
          kind: string
          name: string
          org_id: string
          phone: string | null
          state_code: string | null
        }
        Insert: {
          active?: boolean
          address?: string | null
          created_at?: string
          email?: string | null
          gstin?: string | null
          id?: never
          kind?: string
          name: string
          org_id: string
          phone?: string | null
          state_code?: string | null
        }
        Update: {
          active?: boolean
          address?: string | null
          created_at?: string
          email?: string | null
          gstin?: string | null
          id?: never
          kind?: string
          name?: string
          org_id?: string
          phone?: string | null
          state_code?: string | null
        }
        Relationships: []
      }
      party_bank: {
        Row: {
          account_last4: string
          account_number_enc: string
          bank_name: string | null
          holder: string
          ifsc: string
          org_id: string
          party_id: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          account_last4: string
          account_number_enc: string
          bank_name?: string | null
          holder: string
          ifsc: string
          org_id: string
          party_id: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          account_last4?: string
          account_number_enc?: string
          bank_name?: string | null
          holder?: string
          ifsc?: string
          org_id?: string
          party_id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "party_bank_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: true
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      party_tax: {
        Row: {
          gst_registration: string | null
          lower_cert_no: string | null
          lower_from: string | null
          lower_limit: number | null
          lower_rate: number | null
          lower_to: string | null
          no_deduction_until: string | null
          org_id: string
          pan: string | null
          pan_status: string | null
          party_id: number
          tds_section: string | null
          updated_at: string
        }
        Insert: {
          gst_registration?: string | null
          lower_cert_no?: string | null
          lower_from?: string | null
          lower_limit?: number | null
          lower_rate?: number | null
          lower_to?: string | null
          no_deduction_until?: string | null
          org_id: string
          pan?: string | null
          pan_status?: string | null
          party_id: number
          tds_section?: string | null
          updated_at?: string
        }
        Update: {
          gst_registration?: string | null
          lower_cert_no?: string | null
          lower_from?: string | null
          lower_limit?: number | null
          lower_rate?: number | null
          lower_to?: string | null
          no_deduction_until?: string | null
          org_id?: string
          pan?: string | null
          pan_status?: string | null
          party_id?: number
          tds_section?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "party_tax_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: true
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      pay_batch: {
        Row: {
          approval_id: number | null
          bank_account_id: number
          created_at: string
          export_count: number
          exported_at: string | null
          exported_by: string | null
          id: number
          item_count: number
          maker_id: string | null
          note: string | null
          org_id: string
          pay_format: string
          settled_at: string | null
          settled_by: string | null
          status: string
          submitted_at: string | null
          title: string
          total: number
          value_date: string
        }
        Insert: {
          approval_id?: number | null
          bank_account_id: number
          created_at?: string
          export_count?: number
          exported_at?: string | null
          exported_by?: string | null
          id?: never
          item_count?: number
          maker_id?: string | null
          note?: string | null
          org_id: string
          pay_format?: string
          settled_at?: string | null
          settled_by?: string | null
          status?: string
          submitted_at?: string | null
          title: string
          total?: number
          value_date: string
        }
        Update: {
          approval_id?: number | null
          bank_account_id?: number
          created_at?: string
          export_count?: number
          exported_at?: string | null
          exported_by?: string | null
          id?: never
          item_count?: number
          maker_id?: string | null
          note?: string | null
          org_id?: string
          pay_format?: string
          settled_at?: string | null
          settled_by?: string | null
          status?: string
          submitted_at?: string | null
          title?: string
          total?: number
          value_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "pay_batch_org_id_bank_account_id_fkey"
            columns: ["org_id", "bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      pay_item: {
        Row: {
          account_last4: string | null
          account_number_enc: string | null
          amount: number
          bank_changed_recently: boolean
          bank_name: string | null
          batch_id: number
          bill_id: number | null
          id: number
          ifsc: string | null
          live: boolean
          narration: string | null
          org_id: string
          party_id: number
          payee_name: string
          voucher_id: number | null
        }
        Insert: {
          account_last4?: string | null
          account_number_enc?: string | null
          amount: number
          bank_changed_recently?: boolean
          bank_name?: string | null
          batch_id: number
          bill_id?: number | null
          id?: never
          ifsc?: string | null
          live?: boolean
          narration?: string | null
          org_id: string
          party_id: number
          payee_name: string
          voucher_id?: number | null
        }
        Update: {
          account_last4?: string | null
          account_number_enc?: string | null
          amount?: number
          bank_changed_recently?: boolean
          bank_name?: string | null
          batch_id?: number
          bill_id?: number | null
          id?: never
          ifsc?: string | null
          live?: boolean
          narration?: string | null
          org_id?: string
          party_id?: number
          payee_name?: string
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pay_item_org_id_batch_id_fkey"
            columns: ["org_id", "batch_id"]
            isOneToOne: false
            referencedRelation: "pay_batch"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "pay_item_org_id_bill_id_fkey"
            columns: ["org_id", "bill_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "pay_item_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      pay_link: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          description: string
          error: string | null
          expires_at: string | null
          id: number
          org_id: string
          paid_amount: number
          paid_at: string | null
          party_id: number | null
          payer_email: string | null
          payer_name: string
          payer_phone: string | null
          payment_id: string | null
          receipt_voucher_id: number | null
          reference_id: string
          rzp_id: string | null
          short_url: string | null
          source_product: string | null
          source_ref: string | null
          status: string
          voucher_id: number | null
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          description: string
          error?: string | null
          expires_at?: string | null
          id?: never
          org_id: string
          paid_amount?: number
          paid_at?: string | null
          party_id?: number | null
          payer_email?: string | null
          payer_name: string
          payer_phone?: string | null
          payment_id?: string | null
          receipt_voucher_id?: number | null
          reference_id: string
          rzp_id?: string | null
          short_url?: string | null
          source_product?: string | null
          source_ref?: string | null
          status?: string
          voucher_id?: number | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          description?: string
          error?: string | null
          expires_at?: string | null
          id?: never
          org_id?: string
          paid_amount?: number
          paid_at?: string | null
          party_id?: number | null
          payer_email?: string | null
          payer_name?: string
          payer_phone?: string | null
          payment_id?: string | null
          receipt_voucher_id?: number | null
          reference_id?: string
          rzp_id?: string | null
          short_url?: string | null
          source_product?: string | null
          source_ref?: string | null
          status?: string
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pay_link_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "pay_link_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      payer: {
        Row: {
          admission_no: string
          category: string | null
          class_key: string | null
          created_at: string
          email: string | null
          guardian_name: string | null
          id: number
          name: string
          org_id: string
          party_id: number
          phone: string | null
          section: string | null
          source_product: string | null
          source_ref: string | null
          status: string
        }
        Insert: {
          admission_no: string
          category?: string | null
          class_key?: string | null
          created_at?: string
          email?: string | null
          guardian_name?: string | null
          id?: never
          name: string
          org_id: string
          party_id: number
          phone?: string | null
          section?: string | null
          source_product?: string | null
          source_ref?: string | null
          status?: string
        }
        Update: {
          admission_no?: string
          category?: string | null
          class_key?: string | null
          created_at?: string
          email?: string | null
          guardian_name?: string | null
          id?: never
          name?: string
          org_id?: string
          party_id?: number
          phone?: string | null
          section?: string | null
          source_product?: string | null
          source_ref?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payer_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      payer_concession: {
        Row: {
          created_at: string
          id: number
          maker_id: string | null
          note: string | null
          org_id: string
          payer_id: number
          rule_id: number
          status: string
        }
        Insert: {
          created_at?: string
          id?: never
          maker_id?: string | null
          note?: string | null
          org_id: string
          payer_id: number
          rule_id: number
          status?: string
        }
        Update: {
          created_at?: string
          id?: never
          maker_id?: string | null
          note?: string | null
          org_id?: string
          payer_id?: number
          rule_id?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payer_concession_org_id_payer_id_fkey"
            columns: ["org_id", "payer_id"]
            isOneToOne: false
            referencedRelation: "payer"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "payer_concession_org_id_rule_id_fkey"
            columns: ["org_id", "rule_id"]
            isOneToOne: false
            referencedRelation: "concession_rule"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      period: {
        Row: {
          changed_at: string
          changed_by: string | null
          month: string
          org_id: string
          reason: string | null
          status: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          month: string
          org_id: string
          reason?: string | null
          status?: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          month?: string
          org_id?: string
          reason?: string | null
          status?: string
        }
        Relationships: []
      }
      role_grant: {
        Row: {
          granted_at: string
          granted_by: string | null
          org_id: string
          role: string
          user_id: string
        }
        Insert: {
          granted_at?: string
          granted_by?: string | null
          org_id: string
          role: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      series: {
        Row: {
          current: number
          fy: string
          org_id: string
          prefix: string
        }
        Insert: {
          current: number
          fy: string
          org_id: string
          prefix: string
        }
        Update: {
          current?: number
          fy?: string
          org_id?: string
          prefix?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          books_locked_until: string | null
          brand_name: string | null
          colour: string
          gstin: string | null
          input_cgst: number | null
          input_igst: number | null
          input_sgst: number | null
          legal_name: string | null
          logo_data: string | null
          logo_version: number
          org_id: string
          org_kind: string | null
          output_cgst: number | null
          output_igst: number | null
          output_sgst: number | null
          payable_account: number | null
          receivable_account: number | null
          round_off_account: number | null
          state_code: string | null
          sub_address: string | null
          surplus_account: number | null
          updated_at: string
        }
        Insert: {
          books_locked_until?: string | null
          brand_name?: string | null
          colour?: string
          gstin?: string | null
          input_cgst?: number | null
          input_igst?: number | null
          input_sgst?: number | null
          legal_name?: string | null
          logo_data?: string | null
          logo_version?: number
          org_id: string
          org_kind?: string | null
          output_cgst?: number | null
          output_igst?: number | null
          output_sgst?: number | null
          payable_account?: number | null
          receivable_account?: number | null
          round_off_account?: number | null
          state_code?: string | null
          sub_address?: string | null
          surplus_account?: number | null
          updated_at?: string
        }
        Update: {
          books_locked_until?: string | null
          brand_name?: string | null
          colour?: string
          gstin?: string | null
          input_cgst?: number | null
          input_igst?: number | null
          input_sgst?: number | null
          legal_name?: string | null
          logo_data?: string | null
          logo_version?: number
          org_id?: string
          org_kind?: string | null
          output_cgst?: number | null
          output_igst?: number | null
          output_sgst?: number | null
          payable_account?: number | null
          receivable_account?: number | null
          round_off_account?: number | null
          state_code?: string | null
          sub_address?: string | null
          surplus_account?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      signup_intent: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          kind: string
          org_id: string | null
          org_name: string
          state: string | null
          used_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          expires_at: string
          kind: string
          org_id?: string | null
          org_name: string
          state?: string | null
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          kind?: string
          org_id?: string | null
          org_name?: string
          state?: string | null
          used_at?: string | null
        }
        Relationships: []
      }
      state_ref: {
        Row: {
          gst_code: string
          name: string
          tds_code: string | null
        }
        Insert: {
          gst_code: string
          name: string
          tds_code?: string | null
        }
        Update: {
          gst_code?: string
          name?: string
          tds_code?: string | null
        }
        Relationships: []
      }
      tax_item: {
        Row: {
          account_id: number | null
          active: boolean
          category: string
          created_at: string
          default_rate: number
          hsn_sac: string
          id: number
          is_service: boolean
          name: string
          org_id: string
          uqc: string
        }
        Insert: {
          account_id?: number | null
          active?: boolean
          category?: string
          created_at?: string
          default_rate?: number
          hsn_sac: string
          id?: never
          is_service?: boolean
          name: string
          org_id: string
          uqc?: string
        }
        Update: {
          account_id?: number | null
          active?: boolean
          category?: string
          created_at?: string
          default_rate?: number
          hsn_sac?: string
          id?: never
          is_service?: boolean
          name?: string
          org_id?: string
          uqc?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_item_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      tax_param: {
        Row: {
          key: string
          note: string | null
          source: string | null
          valid_from: string
          value: number | null
          verified: boolean
        }
        Insert: {
          key: string
          note?: string | null
          source?: string | null
          valid_from: string
          value?: number | null
          verified?: boolean
        }
        Update: {
          key?: string
          note?: string | null
          source?: string | null
          valid_from?: string
          value?: number | null
          verified?: boolean
        }
        Relationships: []
      }
      tax_profile: {
        Row: {
          ain: string | null
          d_addr1: string | null
          d_addr2: string | null
          d_addr3: string | null
          d_district: string | null
          d_email: string | null
          d_phone: string | null
          d_pin: string | null
          d_state: string | null
          deductor_name: string | null
          deductor_type: string | null
          gst_type: string
          highest_turnover: number | null
          itc_default: string
          itc_ineligible_account: number | null
          org_id: string
          pan: string | null
          prev_fy_turnover: number | null
          r_addr1: string | null
          r_addr2: string | null
          r_addr3: string | null
          r_designation: string | null
          r_district: string | null
          r_email: string | null
          r_name: string | null
          r_pan: string | null
          r_phone: string | null
          r_pin: string | null
          r_state: string | null
          tan: string | null
          updated_at: string
        }
        Insert: {
          ain?: string | null
          d_addr1?: string | null
          d_addr2?: string | null
          d_addr3?: string | null
          d_district?: string | null
          d_email?: string | null
          d_phone?: string | null
          d_pin?: string | null
          d_state?: string | null
          deductor_name?: string | null
          deductor_type?: string | null
          gst_type?: string
          highest_turnover?: number | null
          itc_default?: string
          itc_ineligible_account?: number | null
          org_id: string
          pan?: string | null
          prev_fy_turnover?: number | null
          r_addr1?: string | null
          r_addr2?: string | null
          r_addr3?: string | null
          r_designation?: string | null
          r_district?: string | null
          r_email?: string | null
          r_name?: string | null
          r_pan?: string | null
          r_phone?: string | null
          r_pin?: string | null
          r_state?: string | null
          tan?: string | null
          updated_at?: string
        }
        Update: {
          ain?: string | null
          d_addr1?: string | null
          d_addr2?: string | null
          d_addr3?: string | null
          d_district?: string | null
          d_email?: string | null
          d_phone?: string | null
          d_pin?: string | null
          d_state?: string | null
          deductor_name?: string | null
          deductor_type?: string | null
          gst_type?: string
          highest_turnover?: number | null
          itc_default?: string
          itc_ineligible_account?: number | null
          org_id?: string
          pan?: string | null
          prev_fy_turnover?: number | null
          r_addr1?: string | null
          r_addr2?: string | null
          r_addr3?: string | null
          r_designation?: string | null
          r_district?: string | null
          r_email?: string | null
          r_name?: string | null
          r_pan?: string | null
          r_phone?: string | null
          r_pin?: string | null
          r_state?: string | null
          tan?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_profile_org_id_itc_ineligible_account_fkey"
            columns: ["org_id", "itc_ineligible_account"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      tds_challan: {
        Row: {
          bsr_code: string
          created_at: string
          created_by: string | null
          deposit_date: string
          fee: number
          id: number
          interest: number
          journal_id: number | null
          minor_head: string
          org_id: string
          other: number
          serial_no: string
          status: string
          tax: number
        }
        Insert: {
          bsr_code: string
          created_at?: string
          created_by?: string | null
          deposit_date: string
          fee?: number
          id?: never
          interest?: number
          journal_id?: number | null
          minor_head?: string
          org_id: string
          other?: number
          serial_no: string
          status?: string
          tax: number
        }
        Update: {
          bsr_code?: string
          created_at?: string
          created_by?: string | null
          deposit_date?: string
          fee?: number
          id?: never
          interest?: number
          journal_id?: number | null
          minor_head?: string
          org_id?: string
          other?: number
          serial_no?: string
          status?: string
          tax?: number
        }
        Relationships: []
      }
      tds_deduction: {
        Row: {
          amount_paid: number
          cert_no: string | null
          challan_id: number | null
          created_at: string
          created_by: string | null
          credit_date: string
          deduct_date: string
          id: number
          journal_id: number | null
          note: string | null
          org_id: string
          pan_used: string | null
          party_id: number
          quarter: number
          rate: number
          reason: string | null
          section_code: string
          status: string
          tax_base: number
          tax_year: number
          tds_amount: number
          voucher_id: number | null
        }
        Insert: {
          amount_paid: number
          cert_no?: string | null
          challan_id?: number | null
          created_at?: string
          created_by?: string | null
          credit_date: string
          deduct_date: string
          id?: never
          journal_id?: number | null
          note?: string | null
          org_id: string
          pan_used?: string | null
          party_id: number
          quarter: number
          rate: number
          reason?: string | null
          section_code: string
          status?: string
          tax_base: number
          tax_year: number
          tds_amount: number
          voucher_id?: number | null
        }
        Update: {
          amount_paid?: number
          cert_no?: string | null
          challan_id?: number | null
          created_at?: string
          created_by?: string | null
          credit_date?: string
          deduct_date?: string
          id?: never
          journal_id?: number | null
          note?: string | null
          org_id?: string
          pan_used?: string | null
          party_id?: number
          quarter?: number
          rate?: number
          reason?: string | null
          section_code?: string
          status?: string
          tax_base?: number
          tax_year?: number
          tds_amount?: number
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tds_deduction_org_id_challan_id_fkey"
            columns: ["org_id", "challan_id"]
            isOneToOne: false
            referencedRelation: "tds_challan"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "tds_deduction_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "tds_deduction_section_code_fkey"
            columns: ["section_code"]
            isOneToOne: false
            referencedRelation: "tds_section_ref"
            referencedColumns: ["section_code"]
          },
        ]
      }
      tds_flag_meaning: {
        Row: {
          flag: string
          meaning: string
        }
        Insert: {
          flag: string
          meaning: string
        }
        Update: {
          flag?: string
          meaning?: string
        }
        Relationships: []
      }
      tds_flag_ref: {
        Row: {
          flag: string
          section_code: string
        }
        Insert: {
          flag: string
          section_code: string
        }
        Update: {
          flag?: string
          section_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "tds_flag_ref_section_code_fkey"
            columns: ["section_code"]
            isOneToOne: false
            referencedRelation: "tds_section_ref"
            referencedColumns: ["section_code"]
          },
        ]
      }
      tds_rate_ref: {
        Row: {
          min_prev_turnover: number | null
          rate: number
          rate_no_pan: number
          section_code: string
          source: string | null
          threshold_single: number | null
          threshold_year: number | null
          valid_from: string
          valid_to: string | null
          verified: boolean
        }
        Insert: {
          min_prev_turnover?: number | null
          rate: number
          rate_no_pan: number
          section_code: string
          source?: string | null
          threshold_single?: number | null
          threshold_year?: number | null
          valid_from: string
          valid_to?: string | null
          verified?: boolean
        }
        Update: {
          min_prev_turnover?: number | null
          rate?: number
          rate_no_pan?: number
          section_code?: string
          source?: string | null
          threshold_single?: number | null
          threshold_year?: number | null
          valid_from?: string
          valid_to?: string | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "tds_rate_ref_section_code_fkey"
            columns: ["section_code"]
            isOneToOne: false
            referencedRelation: "tds_section_ref"
            referencedColumns: ["section_code"]
          },
        ]
      }
      tds_receivable: {
        Row: {
          amount: number
          certificate_no: string | null
          created_at: string
          created_by: string | null
          deducted_on: string
          deductor_tan: string | null
          id: number
          journal_id: number | null
          matched_26as: boolean
          matched_on: string | null
          note: string | null
          org_id: string
          party_id: number
          quarter: number
          section: string | null
          status: string
          tax_year: number
          voucher_id: number | null
        }
        Insert: {
          amount: number
          certificate_no?: string | null
          created_at?: string
          created_by?: string | null
          deducted_on: string
          deductor_tan?: string | null
          id?: never
          journal_id?: number | null
          matched_26as?: boolean
          matched_on?: string | null
          note?: string | null
          org_id: string
          party_id: number
          quarter: number
          section?: string | null
          status?: string
          tax_year: number
          voucher_id?: number | null
        }
        Update: {
          amount?: number
          certificate_no?: string | null
          created_at?: string
          created_by?: string | null
          deducted_on?: string
          deductor_tan?: string | null
          id?: never
          journal_id?: number | null
          matched_26as?: boolean
          matched_on?: string | null
          note?: string | null
          org_id?: string
          party_id?: number
          quarter?: number
          section?: string | null
          status?: string
          tax_year?: number
          voucher_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tds_receivable_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      tds_section_ref: {
        Row: {
          name: string
          new_section: string
          old_section: string | null
          section_code: string
        }
        Insert: {
          name: string
          new_section: string
          old_section?: string | null
          section_code: string
        }
        Update: {
          name?: string
          new_section?: string
          old_section?: string | null
          section_code?: string
        }
        Relationships: []
      }
      team: {
        Row: {
          added_at: string
          org_id: string
          role: string
          user_id: string
        }
        Insert: {
          added_at?: string
          org_id: string
          role: string
          user_id: string
        }
        Update: {
          added_at?: string
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      voucher: {
        Row: {
          amount: number | null
          cancelled_at: string | null
          cancelled_by: string | null
          cash_account_id: number | null
          cost_centre_id: number | null
          created_at: string
          created_by: string | null
          date: string
          due_date: string | null
          fund_id: number | null
          id: number
          interstate: boolean | null
          kind: string
          narration: string | null
          number: string | null
          org_id: string
          original_id: number | null
          party_id: number | null
          posted_at: string | null
          posted_by: string | null
          reference: string | null
          source_product: string | null
          source_ref: string | null
          status: string
          subtotal: number | null
          tax_total: number | null
          to_account_id: number | null
          total: number | null
        }
        Insert: {
          amount?: number | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cash_account_id?: number | null
          cost_centre_id?: number | null
          created_at?: string
          created_by?: string | null
          date: string
          due_date?: string | null
          fund_id?: number | null
          id?: never
          interstate?: boolean | null
          kind: string
          narration?: string | null
          number?: string | null
          org_id: string
          original_id?: number | null
          party_id?: number | null
          posted_at?: string | null
          posted_by?: string | null
          reference?: string | null
          source_product?: string | null
          source_ref?: string | null
          status?: string
          subtotal?: number | null
          tax_total?: number | null
          to_account_id?: number | null
          total?: number | null
        }
        Update: {
          amount?: number | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cash_account_id?: number | null
          cost_centre_id?: number | null
          created_at?: string
          created_by?: string | null
          date?: string
          due_date?: string | null
          fund_id?: number | null
          id?: never
          interstate?: boolean | null
          kind?: string
          narration?: string | null
          number?: string | null
          org_id?: string
          original_id?: number | null
          party_id?: number | null
          posted_at?: string | null
          posted_by?: string | null
          reference?: string | null
          source_product?: string | null
          source_ref?: string | null
          status?: string
          subtotal?: number | null
          tax_total?: number | null
          to_account_id?: number | null
          total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "voucher_cc_fk"
            columns: ["org_id", "cost_centre_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_fund_fk"
            columns: ["org_id", "fund_id"]
            isOneToOne: false
            referencedRelation: "fund"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_org_id_cash_account_id_fkey"
            columns: ["org_id", "cash_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_org_id_party_id_fkey"
            columns: ["org_id", "party_id"]
            isOneToOne: false
            referencedRelation: "party"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_orig_fk"
            columns: ["org_id", "original_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_to_fk"
            columns: ["org_id", "to_account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      voucher_item: {
        Row: {
          account_id: number
          amount: number | null
          cost_centre_id: number | null
          description: string
          id: number
          line_no: number
          org_id: string
          qty: number
          rate: number
          tax_rate: number
          voucher_id: number
        }
        Insert: {
          account_id: number
          amount?: number | null
          cost_centre_id?: number | null
          description: string
          id?: never
          line_no: number
          org_id: string
          qty?: number
          rate: number
          tax_rate?: number
          voucher_id: number
        }
        Update: {
          account_id?: number
          amount?: number | null
          cost_centre_id?: number | null
          description?: string
          id?: never
          line_no?: number
          org_id?: string
          qty?: number
          rate?: number
          tax_rate?: number
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_cc_fk"
            columns: ["org_id", "cost_centre_id"]
            isOneToOne: false
            referencedRelation: "cost_centre"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_item_org_id_account_id_fkey"
            columns: ["org_id", "account_id"]
            isOneToOne: false
            referencedRelation: "account"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "voucher_item_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      voucher_item_tax: {
        Row: {
          category: string
          hsn_sac: string | null
          line_no: number
          org_id: string
          rcm_rate: number
          uqc: string
          voucher_id: number
        }
        Insert: {
          category?: string
          hsn_sac?: string | null
          line_no: number
          org_id: string
          rcm_rate?: number
          uqc?: string
          voucher_id: number
        }
        Update: {
          category?: string
          hsn_sac?: string | null
          line_no?: number
          org_id?: string
          rcm_rate?: number
          uqc?: string
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "voucher_item_tax_voucher_id_line_no_fkey"
            columns: ["voucher_id", "line_no"]
            isOneToOne: true
            referencedRelation: "voucher_item"
            referencedColumns: ["voucher_id", "line_no"]
          },
        ]
      }
      voucher_tax: {
        Row: {
          ack_date: string | null
          ack_no: string | null
          einvoice_qr: string | null
          invoice_type: string
          irn: string | null
          itc: string | null
          itc_journal_id: number | null
          org_id: string
          place_of_supply: string | null
          rcm_journal_id: number | null
          reverse_charge: boolean
          tds_apply: boolean
          tds_journal_id: number | null
          tds_section: string | null
          voucher_id: number
        }
        Insert: {
          ack_date?: string | null
          ack_no?: string | null
          einvoice_qr?: string | null
          invoice_type?: string
          irn?: string | null
          itc?: string | null
          itc_journal_id?: number | null
          org_id: string
          place_of_supply?: string | null
          rcm_journal_id?: number | null
          reverse_charge?: boolean
          tds_apply?: boolean
          tds_journal_id?: number | null
          tds_section?: string | null
          voucher_id: number
        }
        Update: {
          ack_date?: string | null
          ack_no?: string | null
          einvoice_qr?: string | null
          invoice_type?: string
          irn?: string | null
          itc?: string | null
          itc_journal_id?: number | null
          org_id?: string
          place_of_supply?: string | null
          rcm_journal_id?: number | null
          reverse_charge?: boolean
          tds_apply?: boolean
          tds_journal_id?: number | null
          tds_section?: string | null
          voucher_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "voucher_tax_org_id_voucher_id_fkey"
            columns: ["org_id", "voucher_id"]
            isOneToOne: true
            referencedRelation: "voucher"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      year_close: {
        Row: {
          closed_at: string
          closed_by: string | null
          fy: string
          id: number
          org_id: string
          override_reason: string | null
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          surplus: number
          voucher_id: number | null
        }
        Insert: {
          closed_at?: string
          closed_by?: string | null
          fy: string
          id?: never
          org_id: string
          override_reason?: string | null
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          surplus?: number
          voucher_id?: number | null
        }
        Update: {
          closed_at?: string
          closed_by?: string | null
          fy?: string
          id?: never
          org_id?: string
          override_reason?: string | null
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          surplus?: number
          voucher_id?: number | null
        }
        Relationships: []
      }
    }
    Views: {
      v_asset_dep: {
        Row: {
          amount: number | null
          asset_id: number | null
          id: number | null
          org_id: string | null
          upto: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_dep_org_id_asset_id_fkey"
            columns: ["org_id", "asset_id"]
            isOneToOne: false
            referencedRelation: "asset"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
    }
    Functions: {
      _acct_by_code: {
        Args: { p_code: string; p_org: string }
        Returns: number
      }
      _actor: { Args: never; Returns: string }
      _approval_rule: {
        Args: { p_amount: number; p_kind: string; p_org: string }
        Returns: {
          checker_role: string
          needed: boolean
        }[]
      }
      _bank_book: {
        Args: { p_account: number; p_org: string }
        Returns: {
          credit: number
          date: string
          debit: number
          id: number
          net: number
          voucher_id: number
        }[]
      }
      _bank_date: { Args: { p: string }; Returns: string }
      _bank_key: { Args: { p_org: string }; Returns: string }
      _bank_line_voucher: {
        Args: {
          p_account: number
          p_line: number
          p_narr: string
          p_party: number
        }
        Returns: string
      }
      _bank_manage: { Args: { p_org: string }; Returns: boolean }
      _bank_norm: { Args: { p: string }; Returns: string }
      _bank_rule_hits: {
        Args: { p_bank: number }
        Returns: {
          account_id: number
          auto_apply: boolean
          line_id: number
          party_id: number
          rule_id: number
          rule_name: string
        }[]
      }
      _bank_secret_admin: { Args: { p_org: string }; Returns: boolean }
      _bank_view: { Args: { p_org: string }; Returns: boolean }
      _csv_num: { Args: { p: string }; Returns: number }
      _demand_refresh: { Args: { p_ids: number[] }; Returns: undefined }
      _demo_as: { Args: { p_user: string }; Returns: undefined }
      _demo_doc: {
        Args: {
          p_account: string
          p_date: string
          p_desc: string
          p_kind: string
          p_org: string
          p_party: number
          p_rate: number
          p_tax: number
        }
        Returns: number
      }
      _demo_jv: {
        Args: {
          p_amount: number
          p_cr: string
          p_date: string
          p_dr: string
          p_memo: string
          p_org: string
        }
        Returns: number
      }
      _demo_settle: {
        Args: {
          p_against: number
          p_amount: number
          p_date: string
          p_kind: string
          p_org: string
          p_party: number
          p_ref: string
        }
        Returns: number
      }
      _demo_wipe: { Args: { p_org: string }; Returns: undefined }
      _dep_cum: {
        Args: {
          p_asof: string
          p_cost: number
          p_life: number
          p_method: string
          p_rate: number
          p_resid: number
          p_start: string
        }
        Returns: number
      }
      _dim: { Args: { d: string }; Returns: number }
      _ensure_account: {
        Args: {
          p_code: string
          p_name: string
          p_org: string
          p_parent_code: string
          p_root: string
          p_type: string
        }
        Returns: number
      }
      _export_clean: { Args: { j: Json }; Returns: Json }
      _f140_amt: { Args: { n: number }; Returns: string }
      _f140_date: { Args: { d: string }; Returns: string }
      _f140_rec: { Args: { p_n: number; p_set: Json }; Returns: string }
      _fee_all: { Args: { p_org: string }; Returns: boolean }
      _fee_alloc: {
        Args: { p_amount: number; p_lines?: number[]; p_receipt: number }
        Returns: number
      }
      _fee_approve: { Args: { p_org: string }; Returns: boolean }
      _fee_collect: { Args: { p_org: string }; Returns: boolean }
      _fee_journal: {
        Args: { p_date: string; p_lines: Json; p_narr: string; p_org: string }
        Returns: number
      }
      _fee_lock_payer: {
        Args: { p_org: string; p_payer: number }
        Returns: {
          admission_no: string
          category: string | null
          class_key: string | null
          created_at: string
          email: string | null
          guardian_name: string | null
          id: number
          name: string
          org_id: string
          party_id: number
          phone: string | null
          section: string | null
          source_product: string | null
          source_ref: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "payer"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _fee_post_batch: {
        Args: { p_batch: number; p_max?: number }
        Returns: number
      }
      _fee_read: { Args: { p_org: string }; Returns: boolean }
      _fee_setup: { Args: { p_org: string }; Returns: boolean }
      _fee_unalloc: { Args: { p_receipt: number }; Returns: undefined }
      _group_access: { Args: { p_group: number }; Returns: string }
      _group_rows: {
        Args: { p_elim: boolean; p_from: string; p_group: number; p_to: string }
        Returns: {
          closing: number
          code: string
          credit: number
          debit: number
          elim_closing: number
          elim_movement: number
          entities: number
          name: string
          opening: number
          root_type: string
        }[]
      }
      _gst_lines: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          cat: string
          ctin: string
          descr: string
          hsn: string
          inter: boolean
          inv_type: string
          itc: string
          kind: string
          line_no: number
          number: string
          orig_total: number
          original_id: number
          pos: string
          qty: number
          rate: number
          rcm_rate: number
          rcm_tax: number
          reverse: boolean
          tax: number
          taxable: number
          uqc: string
          vdate: string
          vid: number
          vtax: number
          vtotal: number
        }[]
      }
      _gst_rate_rows: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          camt: number
          ctin: string
          iamt: number
          inter: boolean
          inv_type: string
          kind: string
          number: string
          orig_total: number
          original_id: number
          pos: string
          rate: number
          samt: number
          taxable: number
          vdate: string
          vid: number
          vtotal: number
        }[]
      }
      _gw_secret: { Args: { p_field: string; p_org: string }; Returns: string }
      _link_create: { Args: { p_org: string }; Returns: boolean }
      _link_view: { Args: { p_org: string }; Returns: boolean }
      _log: {
        Args: {
          p_action: string
          p_detail?: Json
          p_diff?: Json
          p_entity: string
          p_entity_id: string
          p_kind: string
          p_label: string
          p_new?: Json
          p_old?: Json
          p_org: string
        }
        Returns: undefined
      }
      _mark_paid: {
        Args: {
          p_invoice: number
          p_method: string
          p_paid_on: string
          p_ref: string
        }
        Returns: undefined
      }
      _mask: { Args: { j: Json }; Returns: Json }
      _months_used: {
        Args: { p_asof: string; p_start: string }
        Returns: number
      }
      _operator: { Args: never; Returns: undefined }
      _pan_ind: { Args: { p_pan: string }; Returns: boolean }
      _pay_link_apply: {
        Args: {
          p_link: Database["fin"]["Tables"]["pay_link"]["Row"]
          p_paid_paise: number
          p_payment_id: string
          p_status: string
        }
        Returns: undefined
      }
      _period_check: {
        Args: { p_date: string; p_org: string }
        Returns: undefined
      }
      _period_range: { Args: { p_period: string }; Returns: unknown }
      _pf_core: {
        Args: { p_batch: number; p_content: boolean; p_fmt: string }
        Returns: Json
      }
      _pf_csv: { Args: { p: string }; Returns: string }
      _pf_head: { Args: { p_fmt: string }; Returns: string }
      _pf_issue: {
        Args: { p_acct: string; p_amt: number; p_ifsc: string; p_name: string }
        Returns: string
      }
      _pf_line: {
        Args: {
          p_acct: string
          p_amt: number
          p_bank: string
          p_date: string
          p_fmt: string
          p_ifsc: string
          p_mode: string
          p_name: string
          p_narr: string
          p_ref: string
        }
        Returns: string
      }
      _pf_mode: {
        Args: { p_amt: number; p_ifsc: string; p_own: string }
        Returns: string
      }
      _pf_name: { Args: { p: string; p_max: number }; Returns: string }
      _pf_own: { Args: { p_fmt: string }; Returns: string }
      _raise_invoice: {
        Args: { p_month: string; p_org: string }
        Returns: number
      }
      _safe_date: { Args: { p: string }; Returns: string }
      _seats: { Args: { p_org: string }; Returns: number }
      _sub: {
        Args: { p_org: string }
        Returns: Database["core"]["Tables"]["subscription"]["Row"]
        SetofOptions: {
          from: "*"
          to: "subscription"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _tally_amt: { Args: { p: string }; Returns: number }
      _tally_class: {
        Args: { p_batch: number; p_group: string }
        Returns: Json
      }
      _tally_date: { Args: { p: string }; Returns: string }
      _tally_group: {
        Args: { a: Database["fin"]["Tables"]["account"]["Row"] }
        Returns: string
      }
      _tally_primary: { Args: { p_name: string }; Returns: Json }
      _tax_after_post: { Args: { p_voucher: number }; Returns: undefined }
      _tax_before_cancel: { Args: { p_voucher: number }; Returns: undefined }
      _tax_journal: {
        Args: {
          p_against?: Json
          p_date: string
          p_lines: Json
          p_narration: string
          p_org: string
          p_ref: string
        }
        Returns: number
      }
      _tax_read: { Args: { p_org: string }; Returns: boolean }
      _tds_calc: {
        Args: {
          p_base: number
          p_code: string
          p_date: string
          p_exclude?: number
          p_org: string
          p_party: number
        }
        Returns: Json
      }
      _tds_deduct: {
        Args: { p_code: string; p_voucher: number }
        Returns: number
      }
      _ua_family: { Args: { p: string }; Returns: string }
      _xesc: { Args: { p: string }; Returns: string }
      _xml_parse: { Args: { p: string }; Returns: unknown }
      _xs: { Args: { p_node: unknown; p_path: string }; Returns: string }
      _xunesc: { Args: { p: string }; Returns: string }
      add_charge: {
        Args: {
          p_amount: number
          p_due?: string
          p_head: number
          p_label?: string
          p_org: string
          p_payer: number
        }
        Returns: number
      }
      add_payers: { Args: { p_org: string; p_rows: Json }; Returns: number }
      apply_advance: {
        Args: { p_org: string; p_payer: number }
        Returns: number
      }
      approval_cancel: { Args: { p_id: number }; Returns: undefined }
      approval_decide: {
        Args: { p_approve: boolean; p_id: number; p_reason?: string }
        Returns: undefined
      }
      approval_needed: {
        Args: { p_amount?: number; p_kind: string; p_org: string }
        Returns: boolean
      }
      approval_policy_set: {
        Args: {
          p_checker: string
          p_kind: string
          p_org: string
          p_required: boolean
          p_threshold: number
        }
        Returns: undefined
      }
      approval_request: {
        Args: {
          p_amount?: number
          p_kind: string
          p_org: string
          p_payload?: Json
          p_ref: string
          p_summary?: string
        }
        Returns: number
      }
      assess_fines: {
        Args: {
          p_as_of?: string
          p_org: string
          p_post?: boolean
          p_rule: number
        }
        Returns: number
      }
      asset_depreciation_run: {
        Args: { p_asof: string; p_kind?: string; p_org: string }
        Returns: string
      }
      asset_dispose: {
        Args: {
          p_account: number
          p_asset: number
          p_date: string
          p_narration?: string
          p_proceeds: number
        }
        Returns: string
      }
      asset_run_cancel: { Args: { p_run: number }; Returns: undefined }
      assets_setup: { Args: { p_org: string }; Returns: undefined }
      assign_concession: {
        Args: {
          p_note?: string
          p_org: string
          p_payer: number
          p_rule: number
        }
        Returns: number
      }
      attach_write_guard: { Args: { p_table: unknown }; Returns: undefined }
      audit_attach: { Args: { p_table: unknown }; Returns: undefined }
      audit_ensure_partitions: { Args: never; Returns: undefined }
      audit_event: {
        Args: {
          p_action: string
          p_detail?: Json
          p_entity: string
          p_entity_id?: string
          p_kind: string
          p_label?: string
          p_org: string
        }
        Returns: undefined
      }
      bank_apply_rules: {
        Args: { p_all?: boolean; p_bank: number; p_limit?: number }
        Returns: Json
      }
      bank_auto_match: {
        Args: { p_bank: number; p_window?: number }
        Returns: Json
      }
      bank_brs: { Args: { p_bank: number; p_date?: string }; Returns: Json }
      bank_create_voucher: {
        Args: {
          p_account: number
          p_line: number
          p_narr?: string
          p_party?: number
        }
        Returns: string
      }
      bank_ignore: {
        Args: { p_ignore: boolean; p_line: number; p_note?: string }
        Returns: undefined
      }
      bank_import_rows: {
        Args: { p_bank: number; p_file: string; p_import: number; p_rows: Json }
        Returns: Json
      }
      bank_match_manual: {
        Args: { p_bank: number; p_gls: number[]; p_lines: number[] }
        Returns: string
      }
      bank_open_bills: {
        Args: { p_limit?: number; p_org: string }
        Returns: {
          bank_changed: boolean
          date: string
          due_date: string
          has_bank: boolean
          id: number
          in_batch: boolean
          number: string
          outstanding: number
          party: string
          party_id: number
          total: number
        }[]
      }
      bank_open_book: {
        Args: {
          p_bank: number
          p_from?: string
          p_limit?: number
          p_to?: string
        }
        Returns: {
          credit: number
          date: string
          debit: number
          gl_id: number
          kind: string
          narration: string
          number: string
          party: string
          reference: string
          voucher_id: number
        }[]
      }
      bank_rule_preview: {
        Args: { p_bank: number; p_limit?: number }
        Returns: {
          account_id: number
          auto_apply: boolean
          credit: number
          debit: number
          description: string
          line_id: number
          party_id: number
          rule_id: number
          rule_name: string
          txn_date: string
        }[]
      }
      bank_suggest: {
        Args: { p_days?: number; p_line: number }
        Returns: {
          amount: number
          date: string
          gl_id: number
          narration: string
          number: string
          party: string
          reference: string
          score: number
          voucher_id: number
        }[]
      }
      bank_unmatch: { Args: { p_bank: number; p_grp: string }; Returns: number }
      billing_state: { Args: { p_org: string }; Returns: Json }
      budget_approve: { Args: { p_budget: number }; Returns: undefined }
      budget_check: {
        Args: {
          p_account: number
          p_amount: number
          p_cc?: number
          p_date: string
          p_fund?: number
          p_org: string
        }
        Returns: Json
      }
      budget_copy: { Args: { p_budget: number }; Returns: number }
      budget_set_annual: {
        Args: {
          p_account: number
          p_annual: number
          p_budget: number
          p_cc: number
          p_fund: number
          p_weights?: number[]
        }
        Returns: undefined
      }
      can_write: { Args: { p_org: string }; Returns: boolean }
      cancel_voucher: { Args: { p_voucher: number }; Returns: undefined }
      cancel_with_tax: { Args: { p_voucher: number }; Returns: undefined }
      cheque_bounce: {
        Args: {
          p_charge?: number
          p_charge_head?: number
          p_cheque: number
          p_reason: string
        }
        Returns: undefined
      }
      cheque_move: {
        Args: { p_cheque: number; p_on?: string; p_status: string }
        Returns: undefined
      }
      choose_plan: {
        Args: { p_org: string; p_plan: string }
        Returns: undefined
      }
      close_year: {
        Args: { p_fy: string; p_org: string; p_override?: string }
        Returns: string
      }
      collect_fee: {
        Args: {
          p_account?: number
          p_amount: number
          p_cheque_bank?: string
          p_cheque_date?: string
          p_cheque_no?: string
          p_counter?: string
          p_date?: string
          p_lines?: number[]
          p_mode: string
          p_narration?: string
          p_org: string
          p_payer: number
          p_reference?: string
        }
        Returns: number
      }
      console_extend_trial: {
        Args: { p_days: number; p_org: string }
        Returns: undefined
      }
      console_orgs: {
        Args: never
        Returns: {
          created_at: string
          kind: string
          name: string
          open_invoices: number
          org_id: string
          owner_email: string
          paid_until: string
          plan_name: string
          state: string
          status: string
          trial_ends_at: string
          users: number
          writable: boolean
        }[]
      }
      console_raise_all: { Args: { p_month?: string }; Returns: number }
      console_raise_invoice: {
        Args: { p_month?: string; p_org: string }
        Returns: number
      }
      console_reactivate: { Args: { p_org: string }; Returns: undefined }
      console_record_payment: {
        Args: {
          p_invoice: number
          p_method: string
          p_paid_on?: string
          p_ref: string
        }
        Returns: undefined
      }
      console_set_plan: {
        Args: { p_org: string; p_plan: string }
        Returns: undefined
      }
      console_suspend: {
        Args: { p_org: string; p_reason?: string }
        Returns: undefined
      }
      console_void_invoice: {
        Args: { p_invoice: number; p_note?: string }
        Returns: undefined
      }
      day_close: {
        Args: {
          p_counted: number
          p_day: string
          p_note?: string
          p_org: string
        }
        Returns: number
      }
      day_reopen: {
        Args: { p_close: number; p_reason: string }
        Returns: undefined
      }
      demo_extend_assets: {
        Args: { p_org: string; p_users: Json }
        Returns: undefined
      }
      demo_extend_fees: {
        Args: { p_org: string; p_users: Json }
        Returns: undefined
      }
      demo_extend_tax: {
        Args: { p_org: string; p_users: Json }
        Returns: undefined
      }
      demo_flag: { Args: { p_email: string }; Returns: boolean }
      demo_login_ok: { Args: { p_email: string }; Returns: boolean }
      demo_rebuild: { Args: never; Returns: Json }
      demo_remove: { Args: never; Returns: undefined }
      einvoice_status: {
        Args: { p_date?: string; p_org: string }
        Returns: Json
      }
      end_concession: { Args: { p_id: number }; Returns: undefined }
      export_begin: {
        Args: { p_org: string }
        Returns: {
          name: string
          paged: boolean
          rows: number
        }[]
      }
      export_begin_names: { Args: { p_org: string }; Returns: string[] }
      export_table: {
        Args: {
          p_after?: number
          p_limit?: number
          p_org: string
          p_table: string
        }
        Returns: Json
      }
      export_tally: {
        Args: { p_fy: string; p_org: string; p_part?: string }
        Returns: string
      }
      fee_ageing: {
        Args: { p_as_of?: string; p_org: string }
        Returns: {
          age_0_30: number
          age_31_60: number
          age_61_90: number
          age_over_90: number
          class_key: string
          not_yet_due: number
          payers: number
          total: number
        }[]
      }
      fee_by_head: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          collected: number
          concession: number
          demanded: number
          head: string
          kind: string
          outstanding: number
          waived: number
        }[]
      }
      fee_cancel_receipt: {
        Args: { p_org: string; p_reason: string; p_receipt: number }
        Returns: number
      }
      fee_caps: { Args: { p_org: string }; Returns: Json }
      fee_collection: {
        Args: {
          p_by?: string
          p_cashier?: string
          p_from: string
          p_org: string
          p_to: string
        }
        Returns: {
          amount: number
          bucket: string
          receipts: number
        }[]
      }
      fee_concessions: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          admission_no: string
          category: string
          class_key: string
          concession: number
          gross: number
          name: string
          payer_id: number
          waived: number
        }[]
      }
      fee_day_summary: {
        Args: { p_cashier?: string; p_day: string; p_org: string }
        Returns: {
          amount: number
          mode: string
          receipts: number
        }[]
      }
      fee_defaulters: {
        Args: {
          p_as_of?: string
          p_class?: string
          p_limit?: number
          p_min_days?: number
          p_offset?: number
          p_org: string
        }
        Returns: {
          admission_no: string
          age_0_30: number
          age_31_60: number
          age_61_90: number
          age_over_90: number
          class_key: string
          days_overdue: number
          email: string
          guardian_name: string
          name: string
          not_yet_due: number
          oldest_due: string
          overdue: number
          payer_id: number
          phone: string
          section: string
          total_rows: number
        }[]
      }
      fee_payer_statement: {
        Args: { p_org: string; p_payer: number }
        Returns: {
          balance: number
          credit: number
          date: string
          debit: number
          kind: string
          narration: string
          voucher: string
        }[]
      }
      fee_post_pending: {
        Args: { p_batch: number; p_chunks?: number; p_org: string }
        Returns: number
      }
      fee_receivable_check: {
        Args: { p_org: string }
        Returns: {
          advance_held: number
          demand_balance: number
          difference: number
          fee_position: number
          ledger_balance: number
        }[]
      }
      fee_refund: {
        Args: {
          p_account: number
          p_amount: number
          p_line: number
          p_org: string
          p_payer: number
          p_reason: string
        }
        Returns: number
      }
      fee_setup: { Args: { p_org: string }; Returns: undefined }
      fee_waive: {
        Args: {
          p_amount: number
          p_demand: number
          p_org: string
          p_reason: string
        }
        Returns: number
      }
      fy: { Args: { d: string }; Returns: string }
      fy_start: { Args: { p_fy: string }; Returns: string }
      gateway_get: { Args: { p_org: string }; Returns: Json }
      gateway_note_test: {
        Args: { p_ok: boolean; p_org: string }
        Returns: undefined
      }
      gateway_remove: { Args: { p_org: string }; Returns: undefined }
      gateway_save: {
        Args: {
          p_confirm?: string
          p_enabled: boolean
          p_key_id: string
          p_key_secret: string
          p_org: string
          p_receipt_account: number
          p_webhook_secret: string
        }
        Returns: undefined
      }
      gateway_svc_creds: { Args: { p_org: string }; Returns: Json }
      gateway_svc_event: {
        Args: {
          p_event: string
          p_event_id: string
          p_org: string
          p_paid_paise: number
          p_payment_id: string
          p_rzp_id: string
          p_status: string
        }
        Returns: boolean
      }
      generate_demands: {
        Args: {
          p_date?: string
          p_instalment: number
          p_org: string
          p_payers?: number[]
          p_post?: boolean
          p_structure: number
        }
        Returns: number
      }
      grant_role: {
        Args: { p_email: string; p_org: string; p_role: string }
        Returns: undefined
      }
      group_add_member: {
        Args: { p_group: number; p_label?: string; p_member: string }
        Returns: undefined
      }
      group_create: { Args: { p_name: string; p_org: string }; Returns: number }
      group_grant: {
        Args: { p_email: string; p_group: number; p_role?: string }
        Returns: undefined
      }
      group_members: {
        Args: { p_group: number }
        Returns: {
          added_at: string
          label: string
          member_org_id: string
          mine: boolean
          name: string
        }[]
      }
      group_push_chart: {
        Args: { p_group: number; p_source: string }
        Returns: Json
      }
      group_remove_member: {
        Args: { p_group: number; p_member: string }
        Returns: undefined
      }
      group_revoke: {
        Args: { p_group: number; p_user: string }
        Returns: undefined
      }
      gst_ledger_check: {
        Args: { p_org: string; p_period: string }
        Returns: {
          cgst: number
          igst: number
          sgst: number
          side: string
        }[]
      }
      gst_summary: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          cgst: number
          igst: number
          sgst: number
          side: string
          tax_rate: number
          taxable: number
        }[]
      }
      gstr1_json: { Args: { p_org: string; p_period: string }; Returns: Json }
      gstr1_summary: {
        Args: { p_org: string; p_period: string }
        Returns: {
          cgst: number
          docs: number
          igst: number
          section: string
          sgst: number
          taxable: number
        }[]
      }
      gstr3b_json: { Args: { p_org: string; p_period: string }; Returns: Json }
      has_role: { Args: { p_org: string; p_role: string }; Returns: boolean }
      ic_tag: {
        Args: { p_account: number; p_counterparty: string; p_note?: string }
        Returns: undefined
      }
      import_cancel: { Args: { p_batch: number }; Returns: undefined }
      import_csv_commit: { Args: { p_batch: number }; Returns: string }
      import_csv_stage: {
        Args: {
          p_file?: string
          p_fy?: string
          p_kind: string
          p_org: string
          p_rows: Json
        }
        Returns: number
      }
      import_map_ledger: {
        Args: { p_account: number; p_row: number }
        Returns: undefined
      }
      import_tally_masters: { Args: { p_batch: number }; Returns: Json }
      import_tally_openings: {
        Args: { p_batch: number; p_fy: string }
        Returns: string
      }
      import_tally_stage: {
        Args: { p_file?: string; p_org: string; p_xml: string }
        Returns: number
      }
      import_tally_vouchers: {
        Args: { p_batch: number; p_limit?: number }
        Returns: Json
      }
      import_tb_compare: {
        Args: { p_batch: number }
        Returns: {
          books_closing: number
          diff: number
          kind: string
          ledger: string
          source_closing: number
        }[]
      }
      is_demo: { Args: never; Returns: boolean }
      is_platform_owner: { Args: never; Returns: boolean }
      list_roles: {
        Args: { p_org: string }
        Returns: {
          email: string
          granted_at: string
          name: string
          role: string
          user_id: string
        }[]
      }
      lock_period: {
        Args: {
          p_lock: boolean
          p_month: string
          p_org: string
          p_reason?: string
        }
        Returns: string
      }
      my_context: { Args: { p_org: string }; Returns: Json }
      my_groups: {
        Args: never
        Returns: {
          entities: number
          head: boolean
          id: number
          name: string
          org_id: string
        }[]
      }
      my_org_list: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      my_orgs: { Args: never; Returns: string[] }
      my_roles: { Args: { p_org: string }; Returns: string[] }
      outstanding: { Args: { p_voucher: number }; Returns: number }
      party_bank_remove: { Args: { p_party: number }; Returns: undefined }
      party_bank_save: {
        Args: {
          p_account: string
          p_bank?: string
          p_holder: string
          p_ifsc: string
          p_party: number
        }
        Returns: undefined
      }
      pay_batch_cancel: {
        Args: { p_batch: number; p_reason?: string }
        Returns: undefined
      }
      pay_batch_check: { Args: { p_batch: number }; Returns: Json }
      pay_batch_create: {
        Args: {
          p_bank: number
          p_items: Json
          p_title: string
          p_value_date: string
        }
        Returns: number
      }
      pay_batch_file: { Args: { p_batch: number }; Returns: Json }
      pay_batch_settle: {
        Args: { p_batch: number; p_date?: string }
        Returns: Json
      }
      pay_batch_submit: { Args: { p_batch: number }; Returns: Json }
      pay_batch_sync: { Args: { p_batch: number }; Returns: string }
      pay_link_cancel: { Args: { p_id: number }; Returns: undefined }
      pay_link_draft: {
        Args: {
          p_amount: number
          p_desc: string
          p_email: string
          p_expires?: string
          p_name: string
          p_org: string
          p_party: number
          p_phone: string
          p_source_product?: string
          p_source_ref?: string
          p_voucher: number
        }
        Returns: Json
      }
      pay_link_receipt: {
        Args: { p_account?: number; p_id: number }
        Returns: number
      }
      pay_link_set: {
        Args: {
          p_error?: string
          p_id: number
          p_rzp_id: string
          p_short_url: string
          p_status: string
        }
        Returns: undefined
      }
      pay_link_sync: {
        Args: {
          p_id: number
          p_paid_paise: number
          p_payment_id?: string
          p_status: string
        }
        Returns: undefined
      }
      person_access: {
        Args: { p_action: string; p_org: string; p_target: string }
        Returns: string
      }
      post_opening: { Args: { p_fy: string; p_org: string }; Returns: string }
      post_voucher: { Args: { p_voucher: number }; Returns: string }
      post_with_tax: { Args: { p_voucher: number }; Returns: string }
      postable: { Args: { p_account: number; p_org: string }; Returns: boolean }
      public_brand: { Args: { p_sub: string }; Returns: Json }
      record_online_payment: {
        Args: { p_invoice: number; p_ref: string }
        Returns: undefined
      }
      reopen_year: {
        Args: { p_fy: string; p_org: string; p_reason: string }
        Returns: string
      }
      retained_until: {
        Args: { p_date: string; p_org: string }
        Returns: number
      }
      revoke_role: {
        Args: { p_org: string; p_role: string; p_user: string }
        Returns: undefined
      }
      role: { Args: { p_org: string }; Returns: string }
      rpt_asset_register: {
        Args: { p_class?: number; p_from: string; p_org: string; p_to: string }
        Returns: {
          asset_id: number
          class_name: string
          closing_accum: number
          cost: number
          cost_centre: string
          dep_period: number
          disposed_on: string
          fund: string
          in_use_from: string
          location: string
          name: string
          opening_accum: number
          serial_no: string
          status: string
          tag: string
          verified_on: string
          wdv: number
        }[]
      }
      rpt_balance_sheet: {
        Args: { p_as_on: string; p_format?: string; p_org: string }
        Returns: {
          account_id: number
          amount: number
          code: string
          name: string
          section: string
          sort: number
        }[]
      }
      rpt_budget_vs_actual: {
        Args: {
          p_budget: number
          p_dim?: string
          p_from: string
          p_org: string
          p_to: string
        }
        Returns: {
          actual: number
          budget: number
          code: string
          key_id: number
          name: string
          pct: number
          root_type: string
          variance: number
        }[]
      }
      rpt_cost_centre_summary: {
        Args: { p_from: string; p_fund?: number; p_org: string; p_to: string }
        Returns: {
          category: string
          code: string
          cost_centre_id: number
          expense: number
          income: number
          name: string
          net: number
        }[]
      }
      rpt_day_book: {
        Args: {
          p_from: string
          p_kinds?: string[]
          p_limit?: number
          p_offset?: number
          p_org: string
          p_to: string
        }
        Returns: {
          amount: number
          date: string
          kind: string
          narration: string
          number: string
          party_name: string
          status: string
          voucher_id: number
        }[]
      }
      rpt_fund_summary: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          closing: number
          code: string
          expense: number
          fund_id: number
          income: number
          kind: string
          name: string
          opening: number
        }[]
      }
      rpt_group_bs: {
        Args: { p_as_on: string; p_eliminate?: boolean; p_group: number }
        Returns: {
          amount: number
          code: string
          name: string
          section: string
        }[]
      }
      rpt_group_ic: {
        Args: { p_as_on: string; p_group: number }
        Returns: {
          balance_a: number
          balance_b: number
          difference: number
          name_a: string
          name_b: string
          org_a: string
          org_b: string
        }[]
      }
      rpt_group_pnl: {
        Args: {
          p_eliminate?: boolean
          p_from: string
          p_group: number
          p_to: string
        }
        Returns: {
          amount: number
          code: string
          eliminated: number
          name: string
          root_type: string
        }[]
      }
      rpt_group_summary: {
        Args: { p_from: string; p_group: number; p_to: string }
        Returns: {
          cash_bank: number
          expense: number
          income: number
          label: string
          member_org_id: string
          name: string
          payable: number
          receivable: number
        }[]
      }
      rpt_group_tb: {
        Args: {
          p_eliminate?: boolean
          p_from: string
          p_group: number
          p_to: string
        }
        Returns: {
          closing: number
          code: string
          consolidated: number
          credit: number
          debit: number
          eliminated: number
          entities: number
          name: string
          opening: number
          root_type: string
        }[]
      }
      rpt_ledger: {
        Args: {
          p_account?: number
          p_cc?: number
          p_from: string
          p_fund?: number
          p_limit?: number
          p_offset?: number
          p_org: string
          p_party?: number
          p_to: string
          p_type?: string
        }
        Returns: {
          account_id: number
          balance: number
          code: string
          counter: string
          credit: number
          date: string
          debit: number
          entry_id: number
          is_reversal: boolean
          name: string
          narration: string
          party_name: string
          row_type: string
          voucher_id: number
          voucher_kind: string
          voucher_number: string
        }[]
      }
      rpt_pnl: {
        Args: {
          p_cc?: number
          p_from: string
          p_fund?: number
          p_org: string
          p_prev_from?: string
          p_prev_to?: string
          p_to: string
        }
        Returns: {
          account_id: number
          amount: number
          code: string
          group_code: string
          group_name: string
          name: string
          parent_id: number
          prev_amount: number
          root_type: string
        }[]
      }
      rpt_receipts_payments: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          account_id: number
          amount: number
          code: string
          name: string
          side: string
        }[]
      }
      rpt_tax_block: {
        Args: { p_fy: string; p_org: string }
        Returns: {
          additions_full: number
          additions_half: number
          class_id: number
          class_name: string
          closing_wdv: number
          depreciation: number
          opening_wdv: number
          rate: number
          sales: number
          tax_block: string
        }[]
      }
      rpt_trial_balance: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          account_id: number
          account_type: string
          closing: number
          code: string
          credit: number
          debit: number
          name: string
          opening: number
          root_type: string
        }[]
      }
      setup: {
        Args: { p_gstin?: string; p_org: string; p_state?: string }
        Returns: undefined
      }
      signup_begin: {
        Args: {
          p_email: string
          p_kind: string
          p_name: string
          p_state: string
        }
        Returns: undefined
      }
      signup_finish: { Args: { p_email: string }; Returns: string }
      signup_organisation: {
        Args: {
          p_kind: string
          p_name: string
          p_owner_email: string
          p_state: string
        }
        Returns: string
      }
      state_code: { Args: { p_name: string }; Returns: string }
      subscribed: { Args: { p_org: string }; Returns: boolean }
      tax_check_and_interstate: {
        Args: { p_org_state: string; p_party_state: string; p_voucher: number }
        Returns: boolean
      }
      tax_param_at: { Args: { p_date: string; p_key: string }; Returns: number }
      tax_profile_save: {
        Args: {
          p_gst_type: string
          p_highest: number
          p_itc_default: string
          p_org: string
          p_prev: number
        }
        Returns: undefined
      }
      tax_save_document: {
        Args: { p_doc: Json; p_org: string }
        Returns: number
      }
      tax_set_einvoice: {
        Args: {
          p_ack_date: string
          p_ack_no: string
          p_irn: string
          p_qr: string
          p_voucher: number
        }
        Returns: undefined
      }
      tax_setup: { Args: { p_org: string }; Returns: undefined }
      tds_cancel_challan: { Args: { p_challan: number }; Returns: undefined }
      tds_certificate_data: {
        Args: { p_org: string; p_party: number; p_ty: number }
        Returns: Json
      }
      tds_deduct_payment: {
        Args: {
          p_code: string
          p_date: string
          p_gross: number
          p_note?: string
          p_org: string
          p_party: number
        }
        Returns: Json
      }
      tds_form140: {
        Args: {
          p_org: string
          p_prev_token?: string
          p_quarter: number
          p_ty: number
        }
        Returns: Json
      }
      tds_interest_report: {
        Args: { p_org: string; p_ty: number }
        Returns: {
          deduct_date: string
          deposit_date: string
          deposited: boolean
          due_date: string
          id: number
          interest: number
          months: number
          party: string
          tds_amount: number
        }[]
      }
      tds_preview: {
        Args: {
          p_base: number
          p_code: string
          p_date: string
          p_org: string
          p_party: number
        }
        Returns: Json
      }
      tds_profile_save: {
        Args: { p_org: string; p_p: Json }
        Returns: undefined
      }
      tds_quarter: { Args: { d: string }; Returns: number }
      tds_receivable_cancel: { Args: { p_id: number }; Returns: undefined }
      tds_receivable_match: {
        Args: { p_id: number; p_matched: boolean }
        Returns: undefined
      }
      tds_receivable_record: {
        Args: {
          p_amount: number
          p_cert: string
          p_date: string
          p_invoice: number
          p_note: string
          p_org: string
          p_party: number
          p_section: string
          p_tan: string
        }
        Returns: number
      }
      tds_record_challan: {
        Args: {
          p_bank: number
          p_bsr: string
          p_date: string
          p_deductions: number[]
          p_fee: number
          p_interest: number
          p_org: string
          p_other: number
          p_serial: string
          p_tax: number
        }
        Returns: Json
      }
      tds_register: {
        Args: { p_org: string; p_quarter?: number; p_ty: number }
        Returns: {
          amount_paid: number
          bsr_code: string
          challan_id: number
          credit_date: string
          deposit_date: string
          id: number
          pan: string
          party: string
          party_id: number
          quarter: number
          rate: number
          reason: string
          section_code: string
          serial_no: string
          status: string
          tds_amount: number
        }[]
      }
      tds_sections: {
        Args: { p_date?: string }
        Returns: {
          name: string
          new_section: string
          old_section: string
          rate: number
          rate_no_pan: number
          section_code: string
          threshold_single: number
          threshold_year: number
          verified: boolean
        }[]
      }
      tds_ty: { Args: { d: string }; Returns: number }
      today: { Args: never; Returns: string }
      trial_balance: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          account_id: number
          account_type: string
          closing: number
          code: string
          credit: number
          debit: number
          name: string
          opening: number
          root_type: string
        }[]
      }
      user_id_for_email: { Args: { p_email: string }; Returns: string }
      writable: { Args: { p_org: string }; Returns: boolean }
      year_close_blockers: {
        Args: { p_fy: string; p_org: string }
        Returns: {
          blocker: string
          detail: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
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
  core: {
    Enums: {},
  },
  fin: {
    Enums: {},
  },
} as const
