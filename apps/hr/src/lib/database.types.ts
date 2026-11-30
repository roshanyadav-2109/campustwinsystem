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
      ensure_campustwin_subscription: {
        Args: { p_org: string }
        Returns: undefined
      }
      login_for_email: { Args: { p_email: string }; Returns: string }
      org_status: { Args: { p: string }; Returns: string }
      release_org: { Args: { p_org: string }; Returns: undefined }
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
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  hr: {
    Tables: {
      access_event: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2026_10: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2026_11: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2026_12: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_01: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_02: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_03: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_04: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_05: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_06: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_07: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_08: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_09: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_10: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_11: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2027_12: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_2028_01: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      access_event_default: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          at: string
          country: string | null
          detail: Json | null
          diff: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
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
          diff?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          org_id?: string
          ua?: string | null
        }
        Relationships: []
      }
      approval_setting: {
        Row: {
          escalate_after_days: number
          org_id: string
        }
        Insert: {
          escalate_after_days?: number
          org_id: string
        }
        Update: {
          escalate_after_days?: number
          org_id?: string
        }
        Relationships: []
      }
      approver_delegate: {
        Row: {
          approver_id: number
          created_at: string
          created_by: string | null
          delegate_id: number
          from_date: string
          id: number
          org_id: string
          to_date: string
        }
        Insert: {
          approver_id: number
          created_at?: string
          created_by?: string | null
          delegate_id: number
          from_date: string
          id?: never
          org_id: string
          to_date: string
        }
        Update: {
          approver_id?: number
          created_at?: string
          created_by?: string | null
          delegate_id?: number
          from_date?: string
          id?: never
          org_id?: string
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "approver_delegate_org_id_approver_id_fkey"
            columns: ["org_id", "approver_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "approver_delegate_org_id_approver_id_fkey"
            columns: ["org_id", "approver_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "approver_delegate_org_id_delegate_id_fkey"
            columns: ["org_id", "delegate_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "approver_delegate_org_id_delegate_id_fkey"
            columns: ["org_id", "delegate_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      attendance: {
        Row: {
          check_in: string | null
          check_out: string | null
          day: string
          early_exit_minutes: number
          employee_id: number
          id: number
          late_minutes: number
          note: string | null
          org_id: string
          shift_id: number | null
          source: string
          status: string
          updated_at: string
          updated_by: string | null
          worked_minutes: number | null
        }
        Insert: {
          check_in?: string | null
          check_out?: string | null
          day: string
          early_exit_minutes?: number
          employee_id: number
          id?: never
          late_minutes?: number
          note?: string | null
          org_id: string
          shift_id?: number | null
          source?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          worked_minutes?: number | null
        }
        Update: {
          check_in?: string | null
          check_out?: string | null
          day?: string
          early_exit_minutes?: number
          employee_id?: number
          id?: never
          late_minutes?: number
          note?: string | null
          org_id?: string
          shift_id?: number | null
          source?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          worked_minutes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "attendance_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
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
      comp_off: {
        Row: {
          created_at: string
          days: number
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          employee_id: number
          id: number
          org_id: string
          reason: string
          status: string
          worked_on: string
        }
        Insert: {
          created_at?: string
          days?: number
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id: number
          id?: never
          org_id: string
          reason: string
          status?: string
          worked_on: string
        }
        Update: {
          created_at?: string
          days?: number
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id?: number
          id?: never
          org_id?: string
          reason?: string
          status?: string
          worked_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "comp_off_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "comp_off_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      department: {
        Row: {
          created_at: string
          id: number
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          id?: never
          name?: string
          org_id?: string
        }
        Relationships: []
      }
      designation: {
        Row: {
          created_at: string
          id: number
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          id?: never
          name?: string
          org_id?: string
        }
        Relationships: []
      }
      device_import: {
        Row: {
          created_at: string
          date_from: string | null
          date_to: string | null
          duplicates: number
          file_name: string | null
          finished_at: string | null
          id: number
          imported_by: string | null
          label: string | null
          mapping: Json
          matched: number
          org_id: string
          row_count: number
          status: string
          unmatched: number
        }
        Insert: {
          created_at?: string
          date_from?: string | null
          date_to?: string | null
          duplicates?: number
          file_name?: string | null
          finished_at?: string | null
          id?: never
          imported_by?: string | null
          label?: string | null
          mapping?: Json
          matched?: number
          org_id: string
          row_count?: number
          status?: string
          unmatched?: number
        }
        Update: {
          created_at?: string
          date_from?: string | null
          date_to?: string | null
          duplicates?: number
          file_name?: string | null
          finished_at?: string | null
          id?: never
          imported_by?: string | null
          label?: string | null
          mapping?: Json
          matched?: number
          org_id?: string
          row_count?: number
          status?: string
          unmatched?: number
        }
        Relationships: []
      }
      document: {
        Row: {
          content_type: string | null
          created_at: string
          employee_id: number
          expires_on: string | null
          id: number
          kind: string
          org_id: string
          size_bytes: number | null
          storage_key: string
          title: string | null
          uploaded_by: string | null
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          content_type?: string | null
          created_at?: string
          employee_id: number
          expires_on?: string | null
          id?: never
          kind: string
          org_id: string
          size_bytes?: number | null
          storage_key: string
          title?: string | null
          uploaded_by?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          content_type?: string | null
          created_at?: string
          employee_id?: number
          expires_on?: string | null
          id?: never
          kind?: string
          org_id?: string
          size_bytes?: number | null
          storage_key?: string
          title?: string | null
          uploaded_by?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "document_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "document_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      employee: {
        Row: {
          blood_group: string | null
          code: string
          confirmation_date: string | null
          created_at: string
          date_of_birth: string | null
          date_of_joining: string | null
          date_of_leaving: string | null
          department_id: number | null
          designation_id: number | null
          email: string | null
          employment_type: string
          esi_applicable: boolean
          full_name: string
          gender: string | null
          grade: string | null
          gratuity_applicable: boolean
          id: number
          location_id: number | null
          manager_id: number | null
          marital_status: string | null
          notice_days: number | null
          org_id: string
          personal_email: string | null
          pf_applicable: boolean
          phone: string | null
          photo_key: string | null
          post_type: string | null
          probation_end: string | null
          pt_applicable: boolean
          staff_category: string | null
          status: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          blood_group?: string | null
          code: string
          confirmation_date?: string | null
          created_at?: string
          date_of_birth?: string | null
          date_of_joining?: string | null
          date_of_leaving?: string | null
          department_id?: number | null
          designation_id?: number | null
          email?: string | null
          employment_type?: string
          esi_applicable?: boolean
          full_name: string
          gender?: string | null
          grade?: string | null
          gratuity_applicable?: boolean
          id?: never
          location_id?: number | null
          manager_id?: number | null
          marital_status?: string | null
          notice_days?: number | null
          org_id: string
          personal_email?: string | null
          pf_applicable?: boolean
          phone?: string | null
          photo_key?: string | null
          post_type?: string | null
          probation_end?: string | null
          pt_applicable?: boolean
          staff_category?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          blood_group?: string | null
          code?: string
          confirmation_date?: string | null
          created_at?: string
          date_of_birth?: string | null
          date_of_joining?: string | null
          date_of_leaving?: string | null
          department_id?: number | null
          designation_id?: number | null
          email?: string | null
          employment_type?: string
          esi_applicable?: boolean
          full_name?: string
          gender?: string | null
          grade?: string | null
          gratuity_applicable?: boolean
          id?: never
          location_id?: number | null
          manager_id?: number | null
          marital_status?: string | null
          notice_days?: number | null
          org_id?: string
          personal_email?: string | null
          pf_applicable?: boolean
          phone?: string | null
          photo_key?: string | null
          post_type?: string | null
          probation_end?: string | null
          pt_applicable?: boolean
          staff_category?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_location_fk"
            columns: ["org_id", "location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_org_id_department_id_fkey"
            columns: ["org_id", "department_id"]
            isOneToOne: false
            referencedRelation: "department"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_org_id_designation_id_fkey"
            columns: ["org_id", "designation_id"]
            isOneToOne: false
            referencedRelation: "designation"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_org_id_manager_id_fkey"
            columns: ["org_id", "manager_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_org_id_manager_id_fkey"
            columns: ["org_id", "manager_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      employee_private: {
        Row: {
          aadhaar_last4: string | null
          aadhaar_verified: boolean
          account_holder: string | null
          address_current: string | null
          address_permanent: string | null
          bank_account_masked: string | null
          bank_name: string | null
          emergency_name: string | null
          emergency_phone: string | null
          emergency_relation: string | null
          employee_id: number
          esi_ip: string | null
          ifsc_masked: string | null
          org_id: string
          pan_masked: string | null
          pincode: string | null
          uan: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          aadhaar_last4?: string | null
          aadhaar_verified?: boolean
          account_holder?: string | null
          address_current?: string | null
          address_permanent?: string | null
          bank_account_masked?: string | null
          bank_name?: string | null
          emergency_name?: string | null
          emergency_phone?: string | null
          emergency_relation?: string | null
          employee_id: number
          esi_ip?: string | null
          ifsc_masked?: string | null
          org_id: string
          pan_masked?: string | null
          pincode?: string | null
          uan?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          aadhaar_last4?: string | null
          aadhaar_verified?: boolean
          account_holder?: string | null
          address_current?: string | null
          address_permanent?: string | null
          bank_account_masked?: string | null
          bank_name?: string | null
          emergency_name?: string | null
          emergency_phone?: string | null
          emergency_relation?: string | null
          employee_id?: number
          esi_ip?: string | null
          ifsc_masked?: string | null
          org_id?: string
          pan_masked?: string | null
          pincode?: string | null
          uan?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_private_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_private_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      employee_secret: {
        Row: {
          bank_account_enc: string | null
          employee_id: number
          ifsc_enc: string | null
          org_id: string
          pan_enc: string | null
          updated_at: string
        }
        Insert: {
          bank_account_enc?: string | null
          employee_id: number
          ifsc_enc?: string | null
          org_id: string
          pan_enc?: string | null
          updated_at?: string
        }
        Update: {
          bank_account_enc?: string | null
          employee_id?: number
          ifsc_enc?: string | null
          org_id?: string
          pan_enc?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_secret_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_secret_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      employee_work: {
        Row: {
          device_code: string | null
          employee_id: number
          holiday_calendar_id: number | null
          leave_approver_id: number | null
          org_id: string
          vacation_staff: boolean
        }
        Insert: {
          device_code?: string | null
          employee_id: number
          holiday_calendar_id?: number | null
          leave_approver_id?: number | null
          org_id: string
          vacation_staff?: boolean
        }
        Update: {
          device_code?: string | null
          employee_id?: number
          holiday_calendar_id?: number | null
          leave_approver_id?: number | null
          org_id?: string
          vacation_staff?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "employee_work_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_work_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "employee_work_org_id_holiday_calendar_id_fkey"
            columns: ["org_id", "holiday_calendar_id"]
            isOneToOne: false
            referencedRelation: "holiday_calendar"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_work_org_id_leave_approver_id_fkey"
            columns: ["org_id", "leave_approver_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "employee_work_org_id_leave_approver_id_fkey"
            columns: ["org_id", "leave_approver_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      family_member: {
        Row: {
          created_at: string
          date_of_birth: string | null
          employee_id: number
          id: number
          name: string
          nominee_for: string
          nominee_share: number
          org_id: string
          relation: string
        }
        Insert: {
          created_at?: string
          date_of_birth?: string | null
          employee_id: number
          id?: never
          name: string
          nominee_for?: string
          nominee_share?: number
          org_id: string
          relation: string
        }
        Update: {
          created_at?: string
          date_of_birth?: string | null
          employee_id?: number
          id?: never
          name?: string
          nominee_for?: string
          nominee_share?: number
          org_id?: string
          relation?: string
        }
        Relationships: [
          {
            foreignKeyName: "family_member_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "family_member_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      holiday: {
        Row: {
          calendar_id: number
          day: string
          id: number
          name: string
          org_id: string
        }
        Insert: {
          calendar_id: number
          day: string
          id?: never
          name: string
          org_id: string
        }
        Update: {
          calendar_id?: number
          day?: string
          id?: never
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "holiday_calendar_fk"
            columns: ["org_id", "calendar_id"]
            isOneToOne: false
            referencedRelation: "holiday_calendar"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      holiday_calendar: {
        Row: {
          created_at: string
          id: number
          is_default: boolean
          location_id: number | null
          name: string
          org_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          is_default?: boolean
          location_id?: number | null
          name: string
          org_id: string
        }
        Update: {
          created_at?: string
          id?: never
          is_default?: boolean
          location_id?: number | null
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "holiday_calendar_location_fk"
            columns: ["org_id", "location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      import_job: {
        Row: {
          created_at: string
          created_by: string | null
          errors: Json
          failed: number
          file_name: string | null
          finished_at: string | null
          id: number
          imported: number
          org_id: string
          status: string
          total_rows: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          errors?: Json
          failed?: number
          file_name?: string | null
          finished_at?: string | null
          id?: never
          imported?: number
          org_id: string
          status?: string
          total_rows?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          errors?: Json
          failed?: number
          file_name?: string | null
          finished_at?: string | null
          id?: never
          imported?: number
          org_id?: string
          status?: string
          total_rows?: number
        }
        Relationships: []
      }
      invoice: {
        Row: {
          amount_paise: number
          due_on: string
          free_employees: number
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
          free_employees?: number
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
          free_employees?: number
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
      leave_day: {
        Row: {
          day: string
          employee_id: number
          fraction: number
          org_id: string
          request_id: number
        }
        Insert: {
          day: string
          employee_id: number
          fraction: number
          org_id: string
          request_id: number
        }
        Update: {
          day?: string
          employee_id?: number
          fraction?: number
          org_id?: string
          request_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "leave_day_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "leave_day_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "leave_day_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "leave_request"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_ledger: {
        Row: {
          created_at: string
          created_by: string | null
          days: number
          employee_id: number
          id: number
          kind: string
          leave_type_id: number
          note: string | null
          org_id: string
          request_id: number | null
          year: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          days: number
          employee_id: number
          id?: never
          kind: string
          leave_type_id: number
          note?: string | null
          org_id: string
          request_id?: number | null
          year: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          days?: number
          employee_id?: number
          id?: never
          kind?: string
          leave_type_id?: number
          note?: string | null
          org_id?: string
          request_id?: number | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "leave_ledger_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "leave_ledger_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "leave_ledger_org_id_leave_type_id_fkey"
            columns: ["org_id", "leave_type_id"]
            isOneToOne: false
            referencedRelation: "leave_type"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "leave_ledger_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "leave_request"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_request: {
        Row: {
          created_at: string
          days: number
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          employee_id: number
          from_date: string
          half_day: boolean
          id: number
          leave_type_id: number
          org_id: string
          reason: string
          status: string
          to_date: string
        }
        Insert: {
          created_at?: string
          days: number
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id: number
          from_date: string
          half_day?: boolean
          id?: never
          leave_type_id: number
          org_id: string
          reason: string
          status?: string
          to_date: string
        }
        Update: {
          created_at?: string
          days?: number
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id?: number
          from_date?: string
          half_day?: boolean
          id?: never
          leave_type_id?: number
          org_id?: string
          reason?: string
          status?: string
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "leave_request_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "leave_request_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "leave_request_org_id_leave_type_id_fkey"
            columns: ["org_id", "leave_type_id"]
            isOneToOne: false
            referencedRelation: "leave_type"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      leave_type: {
        Row: {
          accrual: string
          accrual_days: number | null
          accrual_per_days: number | null
          active: boolean
          allow_negative: boolean
          annual_quota: number
          applies_to: string
          carry_forward: boolean
          carry_forward_cap: number | null
          code: string
          created_at: string
          cycle_start_month: number
          encashable: boolean
          half_day_allowed: boolean
          id: number
          is_comp_off: boolean
          is_paid: boolean
          name: string
          only_employment: string[] | null
          only_gender: string | null
          org_id: string
          sandwich_rule: boolean
        }
        Insert: {
          accrual?: string
          accrual_days?: number | null
          accrual_per_days?: number | null
          active?: boolean
          allow_negative?: boolean
          annual_quota?: number
          applies_to?: string
          carry_forward?: boolean
          carry_forward_cap?: number | null
          code: string
          created_at?: string
          cycle_start_month?: number
          encashable?: boolean
          half_day_allowed?: boolean
          id?: never
          is_comp_off?: boolean
          is_paid?: boolean
          name: string
          only_employment?: string[] | null
          only_gender?: string | null
          org_id: string
          sandwich_rule?: boolean
        }
        Update: {
          accrual?: string
          accrual_days?: number | null
          accrual_per_days?: number | null
          active?: boolean
          allow_negative?: boolean
          annual_quota?: number
          applies_to?: string
          carry_forward?: boolean
          carry_forward_cap?: number | null
          code?: string
          created_at?: string
          cycle_start_month?: number
          encashable?: boolean
          half_day_allowed?: boolean
          id?: never
          is_comp_off?: boolean
          is_paid?: boolean
          name?: string
          only_employment?: string[] | null
          only_gender?: string | null
          org_id?: string
          sandwich_rule?: boolean
        }
        Relationships: []
      }
      letter: {
        Row: {
          body: string
          created_at: string
          employee_id: number
          id: number
          issued_by: string | null
          issued_on: string
          kind: string
          number: string
          org_id: string
          subject: string | null
          template_id: number | null
        }
        Insert: {
          body: string
          created_at?: string
          employee_id: number
          id?: never
          issued_by?: string | null
          issued_on: string
          kind: string
          number: string
          org_id: string
          subject?: string | null
          template_id?: number | null
        }
        Update: {
          body?: string
          created_at?: string
          employee_id?: number
          id?: never
          issued_by?: string | null
          issued_on?: string
          kind?: string
          number?: string
          org_id?: string
          subject?: string | null
          template_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "letter_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "letter_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "letter_org_id_template_id_fkey"
            columns: ["org_id", "template_id"]
            isOneToOne: false
            referencedRelation: "letter_template"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      letter_counter: {
        Row: {
          last_no: number
          org_id: string
          year: number
        }
        Insert: {
          last_no?: number
          org_id: string
          year: number
        }
        Update: {
          last_no?: number
          org_id?: string
          year?: number
        }
        Relationships: []
      }
      letter_template: {
        Row: {
          active: boolean
          body: string
          id: number
          kind: string
          name: string
          org_id: string
          subject: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          body: string
          id?: never
          kind: string
          name: string
          org_id: string
          subject?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          body?: string
          id?: never
          kind?: string
          name?: string
          org_id?: string
          subject?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      location: {
        Row: {
          active: boolean
          created_at: string
          id: number
          is_head_office: boolean
          name: string
          org_id: string
          state: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: never
          is_head_office?: boolean
          name: string
          org_id: string
          state?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: never
          is_head_office?: boolean
          name?: string
          org_id?: string
          state?: string | null
        }
        Relationships: []
      }
      past_employment: {
        Row: {
          created_at: string
          designation: string | null
          employee_id: number
          employer: string
          from_date: string | null
          id: number
          is_teaching: boolean
          org_id: string
          reason_left: string | null
          to_date: string | null
        }
        Insert: {
          created_at?: string
          designation?: string | null
          employee_id: number
          employer: string
          from_date?: string | null
          id?: never
          is_teaching?: boolean
          org_id: string
          reason_left?: string | null
          to_date?: string | null
        }
        Update: {
          created_at?: string
          designation?: string | null
          employee_id?: number
          employer?: string
          from_date?: string | null
          id?: never
          is_teaching?: boolean
          org_id?: string
          reason_left?: string | null
          to_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "past_employment_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "past_employment_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      private_access_log: {
        Row: {
          at: string
          employee_id: number | null
          id: number
          org_id: string
          user_id: string | null
          what: string
        }
        Insert: {
          at?: string
          employee_id?: number | null
          id?: never
          org_id: string
          user_id?: string | null
          what: string
        }
        Update: {
          at?: string
          employee_id?: number | null
          id?: never
          org_id?: string
          user_id?: string | null
          what?: string
        }
        Relationships: []
      }
      private_change_request: {
        Row: {
          account_holder: string | null
          bank_account_masked: string | null
          bank_name: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          employee_id: number
          id: number
          ifsc_masked: string | null
          note: string | null
          org_id: string
          pan_masked: string | null
          status: string
        }
        Insert: {
          account_holder?: string | null
          bank_account_masked?: string | null
          bank_name?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          employee_id: number
          id?: never
          ifsc_masked?: string | null
          note?: string | null
          org_id: string
          pan_masked?: string | null
          status?: string
        }
        Update: {
          account_holder?: string | null
          bank_account_masked?: string | null
          bank_name?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          employee_id?: number
          id?: never
          ifsc_masked?: string | null
          note?: string | null
          org_id?: string
          pan_masked?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "private_change_request_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "private_change_request_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      private_change_secret: {
        Row: {
          bank_account_enc: string | null
          ifsc_enc: string | null
          org_id: string
          pan_enc: string | null
          request_id: number
        }
        Insert: {
          bank_account_enc?: string | null
          ifsc_enc?: string | null
          org_id: string
          pan_enc?: string | null
          request_id: number
        }
        Update: {
          bank_account_enc?: string | null
          ifsc_enc?: string | null
          org_id?: string
          pan_enc?: string | null
          request_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "private_change_secret_org_id_request_id_fkey"
            columns: ["org_id", "request_id"]
            isOneToOne: true
            referencedRelation: "private_change_request"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      punch: {
        Row: {
          created_at: string
          employee_id: number
          id: number
          import_id: number | null
          org_id: string
          punched_at: string
          qr_point_id: number | null
          source: string
        }
        Insert: {
          created_at?: string
          employee_id: number
          id?: never
          import_id?: number | null
          org_id: string
          punched_at: string
          qr_point_id?: number | null
          source: string
        }
        Update: {
          created_at?: string
          employee_id?: number
          id?: never
          import_id?: number | null
          org_id?: string
          punched_at?: string
          qr_point_id?: number | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "punch_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "punch_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "punch_org_id_import_id_fkey"
            columns: ["org_id", "import_id"]
            isOneToOne: false
            referencedRelation: "device_import"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      qr_point: {
        Row: {
          active: boolean
          created_at: string
          id: number
          name: string
          org_id: string
          secret: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: never
          name: string
          org_id: string
          secret?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: never
          name?: string
          org_id?: string
          secret?: string
        }
        Relationships: []
      }
      qualification: {
        Row: {
          created_at: string
          employee_id: number
          id: number
          institution: string | null
          level: string
          org_id: string
          result: string | null
          title: string
          verified: boolean
          year_passed: number | null
        }
        Insert: {
          created_at?: string
          employee_id: number
          id?: never
          institution?: string | null
          level: string
          org_id: string
          result?: string | null
          title: string
          verified?: boolean
          year_passed?: number | null
        }
        Update: {
          created_at?: string
          employee_id?: number
          id?: never
          institution?: string | null
          level?: string
          org_id?: string
          result?: string | null
          title?: string
          verified?: boolean
          year_passed?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "qualification_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "qualification_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      regularisation: {
        Row: {
          created_at: string
          day: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          employee_id: number
          id: number
          in_time: string | null
          new_status: string
          org_id: string
          out_time: string | null
          reason: string
          status: string
        }
        Insert: {
          created_at?: string
          day: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id: number
          id?: never
          in_time?: string | null
          new_status?: string
          org_id: string
          out_time?: string | null
          reason: string
          status?: string
        }
        Update: {
          created_at?: string
          day?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id?: number
          id?: never
          in_time?: string | null
          new_status?: string
          org_id?: string
          out_time?: string | null
          reason?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "regularisation_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "regularisation_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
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
      roster_entry: {
        Row: {
          day: string
          employee_id: number
          org_id: string
          shift_id: number | null
        }
        Insert: {
          day: string
          employee_id: number
          org_id: string
          shift_id?: number | null
        }
        Update: {
          day?: string
          employee_id?: number
          org_id?: string
          shift_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "roster_entry_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "roster_entry_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "roster_entry_org_id_shift_id_fkey"
            columns: ["org_id", "shift_id"]
            isOneToOne: false
            referencedRelation: "shift"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      saved_view: {
        Row: {
          created_at: string
          id: number
          name: string
          org_id: string
          query: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          name: string
          org_id: string
          query: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: never
          name?: string
          org_id?: string
          query?: string
          user_id?: string
        }
        Relationships: []
      }
      service_event: {
        Row: {
          created_at: string
          created_by: string | null
          effective_on: string
          employee_id: number
          from_value: string | null
          id: number
          kind: string
          note: string | null
          order_ref: string | null
          org_id: string
          title: string | null
          to_value: string | null
          until_on: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_on: string
          employee_id: number
          from_value?: string | null
          id?: never
          kind: string
          note?: string | null
          order_ref?: string | null
          org_id: string
          title?: string | null
          to_value?: string | null
          until_on?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_on?: string
          employee_id?: number
          from_value?: string | null
          id?: never
          kind?: string
          note?: string | null
          order_ref?: string | null
          org_id?: string
          title?: string | null
          to_value?: string | null
          until_on?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_event_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "service_event_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
        ]
      }
      settings: {
        Row: {
          brand_name: string
          colour: string
          created_at: string
          default_state: string | null
          fy_start_month: number
          leave_year: string
          logo_data: string | null
          logo_version: number
          onboarding_done: boolean
          onboarding_step: number
          org_id: string
          sub_address: string | null
          updated_at: string
          week_offs: number[]
        }
        Insert: {
          brand_name: string
          colour?: string
          created_at?: string
          default_state?: string | null
          fy_start_month?: number
          leave_year?: string
          logo_data?: string | null
          logo_version?: number
          onboarding_done?: boolean
          onboarding_step?: number
          org_id: string
          sub_address?: string | null
          updated_at?: string
          week_offs?: number[]
        }
        Update: {
          brand_name?: string
          colour?: string
          created_at?: string
          default_state?: string | null
          fy_start_month?: number
          leave_year?: string
          logo_data?: string | null
          logo_version?: number
          onboarding_done?: boolean
          onboarding_step?: number
          org_id?: string
          sub_address?: string | null
          updated_at?: string
          week_offs?: number[]
        }
        Relationships: []
      }
      shift: {
        Row: {
          active: boolean
          created_at: string
          end_time: string
          full_day_minutes: number
          grace_minutes: number
          half_day_minutes: number
          id: number
          is_default: boolean
          name: string
          org_id: string
          start_time: string
          week_offs: number[]
        }
        Insert: {
          active?: boolean
          created_at?: string
          end_time?: string
          full_day_minutes?: number
          grace_minutes?: number
          half_day_minutes?: number
          id?: never
          is_default?: boolean
          name: string
          org_id: string
          start_time?: string
          week_offs?: number[]
        }
        Update: {
          active?: boolean
          created_at?: string
          end_time?: string
          full_day_minutes?: number
          grace_minutes?: number
          half_day_minutes?: number
          id?: never
          is_default?: boolean
          name?: string
          org_id?: string
          start_time?: string
          week_offs?: number[]
        }
        Relationships: []
      }
      shift_assignment: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: number
          from_date: string
          id: number
          org_id: string
          shift_id: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: number
          from_date: string
          id?: never
          org_id: string
          shift_id: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: number
          from_date?: string
          id?: never
          org_id?: string
          shift_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "shift_assignment_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "shift_assignment_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "shift_assignment_org_id_shift_id_fkey"
            columns: ["org_id", "shift_id"]
            isOneToOne: false
            referencedRelation: "shift"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      team: {
        Row: {
          added_at: string
          org_id: string
          user_id: string
        }
        Insert: {
          added_at?: string
          org_id: string
          user_id: string
        }
        Update: {
          added_at?: string
          org_id?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      leave_balance: {
        Row: {
          balance: number | null
          employee_id: number | null
          leave_type_id: number | null
          org_id: string | null
          year: number | null
        }
        Relationships: [
          {
            foreignKeyName: "leave_ledger_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employee"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "leave_ledger_org_id_employee_id_fkey"
            columns: ["org_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "v_away_today"
            referencedColumns: ["org_id", "employee_id"]
          },
          {
            foreignKeyName: "leave_ledger_org_id_leave_type_id_fkey"
            columns: ["org_id", "leave_type_id"]
            isOneToOne: false
            referencedRelation: "leave_type"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      v_away_today: {
        Row: {
          code: string | null
          employee_id: number | null
          fraction: number | null
          full_name: string | null
          leave_type: string | null
          org_id: string | null
          until: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      _active_count: { Args: { p_on: string; p_org: string }; Returns: number }
      _actor: { Args: never; Returns: string }
      _check_statutory: { Args: { p_data: Json }; Returns: undefined }
      _d: { Args: { p: string }; Returns: string }
      _enc: { Args: { p_key: string; p_text: string }; Returns: string }
      _fmt_date: { Args: { p: string }; Returns: string }
      _free_employees: { Args: { p_org: string }; Returns: number }
      _has_role: { Args: { p_org: string; p_role: string }; Returns: boolean }
      _import_parse: {
        Args: { p_codes?: string[]; p_org: string; p_rows: Json }
        Returns: {
          aadhaar_last4: string
          bank_account: string
          bank_name: string
          blood_group: string
          code: string
          confirmation_date: string
          date_of_birth: string
          date_of_joining: string
          department: string
          designation: string
          email: string
          employment_type: string
          err: string
          esi_ip: string
          full_name: string
          gender: string
          ifsc: string
          location_id: number
          manager_code: string
          marital_status: string
          pan: string
          personal_email: string
          phone: string
          post_type: string
          probation_end: string
          rn: number
          staff_category: string
          uan: string
        }[]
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
      _mask: { Args: { p: string; p_keep: number }; Returns: string }
      _operator: { Args: never; Returns: undefined }
      _org_key: { Args: { p_org: string }; Returns: string }
      _pii_log: {
        Args: { p_employee: number; p_org: string; p_what: string }
        Returns: undefined
      }
      _raise_invoice: {
        Args: { p_month: string; p_org: string }
        Returns: number
      }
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
      access_ensure_partitions: { Args: never; Returns: undefined }
      access_masked: { Args: { k: string }; Returns: boolean }
      add_service_event: {
        Args: {
          p_department?: number
          p_designation?: number
          p_effective: string
          p_employee: number
          p_from?: string
          p_kind: string
          p_location?: number
          p_note?: string
          p_order_ref?: string
          p_title?: string
          p_to?: string
          p_until?: string
        }
        Returns: number
      }
      allocate_year: {
        Args: { p_org: string; p_year: number }
        Returns: number
      }
      approval_inbox: {
        Args: { p_org: string }
        Returns: {
          created_at: string
          days: number
          detail: string
          employee_code: string
          employee_id: number
          employee_name: string
          escalated: boolean
          from_date: string
          id: number
          kind: string
          title: string
          to_date: string
        }[]
      }
      approver_of: { Args: { p_employee: number }; Returns: number }
      attach_audit: { Args: { p_table: unknown }; Returns: undefined }
      attach_write_guard: { Args: { p_table: unknown }; Returns: undefined }
      attendance_summary: {
        Args: { p_month: string; p_org: string }
        Returns: {
          absent_days: number
          days_in_month: number
          early_exit_days: number
          employed_days: number
          employee_id: number
          holiday_days: number
          late_days: number
          lwp_days: number
          month: string
          month_complete: boolean
          org_id: string
          paid_leave_days: number
          payable_days: number
          pending_days: number
          present_days: number
          week_off_days: number
          working_days: number
        }[]
      }
      attendance_summary_core: {
        Args: { p_month: string; p_org: string }
        Returns: {
          absent_days: number
          days_in_month: number
          early_exit_days: number
          employed_days: number
          employee_id: number
          holiday_days: number
          late_days: number
          lwp_days: number
          month: string
          month_complete: boolean
          org_id: string
          paid_leave_days: number
          payable_days: number
          pending_days: number
          present_days: number
          week_off_days: number
          working_days: number
        }[]
      }
      away_today: {
        Args: { p_org: string }
        Returns: {
          code: string
          employee_id: number
          fraction: number
          full_name: string
          leave_type: string
          until: string
        }[]
      }
      billing_quantity: {
        Args: { p_on?: string; p_org: string }
        Returns: number
      }
      billing_state: { Args: { p_org: string }; Returns: Json }
      can_approve: {
        Args: { p_employee: number; p_org: string; p_since?: string }
        Returns: boolean
      }
      can_edit_records: { Args: { p_org: string }; Returns: boolean }
      can_read_private: {
        Args: { p_employee: number; p_org: string }
        Returns: boolean
      }
      can_reveal: {
        Args: { p_employee: number; p_org: string }
        Returns: boolean
      }
      can_see_employee: {
        Args: { p_employee: number; p_org: string }
        Returns: boolean
      }
      can_see_pay: {
        Args: { p_employee: number; p_org: string }
        Returns: boolean
      }
      can_see_record: {
        Args: { p_employee: number; p_org: string }
        Returns: boolean
      }
      cancel_comp_off: { Args: { p_request: number }; Returns: undefined }
      cancel_leave: { Args: { p_request: number }; Returns: undefined }
      cancel_regularisation: { Args: { p_request: number }; Returns: undefined }
      check_in: { Args: { p_org: string }; Returns: undefined }
      check_out: { Args: { p_org: string }; Returns: undefined }
      choose_plan: {
        Args: { p_org: string; p_plan: string }
        Returns: undefined
      }
      close_year: { Args: { p_org: string; p_year: number }; Returns: number }
      colleagues: {
        Args: { p_org: string }
        Returns: {
          code: string
          full_name: string
          id: number
        }[]
      }
      console_extend_trial: {
        Args: { p_days: number; p_org: string }
        Returns: undefined
      }
      console_orgs: {
        Args: never
        Returns: {
          created_at: string
          employees: number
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
      day_plan: {
        Args: {
          p_employee?: number
          p_from: string
          p_org: string
          p_to: string
        }
        Returns: {
          day: string
          employee_id: number
          end_time: string
          full_day_minutes: number
          grace_minutes: number
          half_day_minutes: number
          holiday_name: string
          plan: string
          shift_id: number
          start_time: string
        }[]
      }
      decide_comp_off: {
        Args: { p_approve: boolean; p_note?: string; p_request: number }
        Returns: undefined
      }
      decide_leave: {
        Args: { p_approve: boolean; p_note?: string; p_request: number }
        Returns: undefined
      }
      decide_private_change: {
        Args: { p_approve: boolean; p_note?: string; p_request: number }
        Returns: undefined
      }
      decide_regularisation: {
        Args: { p_approve: boolean; p_note?: string; p_request: number }
        Returns: undefined
      }
      employee_plan: {
        Args: {
          p_employee: number
          p_from: string
          p_org: string
          p_to: string
        }
        Returns: {
          day: string
          end_time: string
          holiday_name: string
          leave_code: string
          leave_fraction: number
          leave_status: string
          plan: string
          shift_name: string
          start_time: string
        }[]
      }
      encash_leave: {
        Args: {
          p_days: number
          p_employee: number
          p_note?: string
          p_org: string
          p_type: number
          p_year: number
        }
        Returns: undefined
      }
      finish_import: {
        Args: { p_import: number; p_org: string }
        Returns: number
      }
      grant_role: {
        Args: { p_email: string; p_org: string; p_role: string }
        Returns: undefined
      }
      has_role: { Args: { p_org: string; p_role: string }; Returns: boolean }
      import_check: {
        Args: { p_codes?: string[]; p_org: string; p_rows: Json }
        Returns: Json
      }
      import_chunk: { Args: { p_job: number; p_rows: Json }; Returns: Json }
      import_punches: {
        Args: { p_import: number; p_org: string; p_rows: Json }
        Returns: Json
      }
      import_start: {
        Args: { p_file: string; p_org: string; p_total: number }
        Returns: number
      }
      is_admin: { Args: { p_org: string }; Returns: boolean }
      is_hr_admin: { Args: { p_org: string }; Returns: boolean }
      is_platform_owner: { Args: never; Returns: boolean }
      issue_letter: {
        Args: {
          p_employee: number
          p_extras?: Json
          p_issued_on?: string
          p_template: number
        }
        Returns: number
      }
      leave_balances: {
        Args: { p_employee: number; p_on?: string; p_org: string }
        Returns: {
          code: string
          credited: number
          is_paid: boolean
          leave_type_id: number
          name: string
          remaining: number
          used: number
          year: number
        }[]
      }
      leave_eligible: {
        Args: { p_employee: number; p_type: number }
        Returns: boolean
      }
      leave_span: {
        Args: {
          p_employee: number
          p_from: string
          p_half: boolean
          p_org: string
          p_sandwich: boolean
          p_to: string
        }
        Returns: {
          day: string
          fraction: number
        }[]
      }
      leave_year: {
        Args: { p_day: string; p_start_month: number }
        Returns: number
      }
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
      log_event: {
        Args: {
          p_action: string
          p_detail?: Json
          p_diff?: Json
          p_entity: string
          p_entity_id: string
          p_kind: string
          p_label: string
          p_org: string
        }
        Returns: undefined
      }
      log_export: {
        Args: { p_entity: string; p_org: string; p_rows?: number }
        Returns: undefined
      }
      log_view: {
        Args: {
          p_entity: string
          p_entity_id?: string
          p_label?: string
          p_org: string
        }
        Returns: undefined
      }
      manages: { Args: { p_employee: number }; Returns: boolean }
      my_context: { Args: { p_org: string }; Returns: Json }
      my_employee: { Args: { p_org: string }; Returns: number }
      my_org_list: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      my_orgs: { Args: never; Returns: string[] }
      note_private_view: {
        Args: { p_employee: number; p_org: string; p_what: string }
        Returns: undefined
      }
      pay_access: {
        Args: { p_employee: number; p_entity?: string; p_org: string }
        Returns: boolean
      }
      public_brand: { Args: { p_sub: string }; Returns: Json }
      qr_code: { Args: { p_org: string; p_point: number }; Returns: string }
      qr_code_value: {
        Args: { p_secret: string; p_window: number }
        Returns: string
      }
      qr_punch: {
        Args: { p_code: string; p_org: string; p_point: number }
        Returns: string
      }
      recompute_attendance: {
        Args: {
          p_employee?: number
          p_from: string
          p_org: string
          p_to: string
        }
        Returns: number
      }
      record_online_payment: {
        Args: { p_invoice: number; p_ref: string }
        Returns: undefined
      }
      remove_delegate: { Args: { p_id: number }; Returns: undefined }
      request_comp_off: {
        Args: { p_day: string; p_days: number; p_org: string; p_reason: string }
        Returns: number
      }
      request_private_change: {
        Args: { p_data: Json; p_org: string }
        Returns: number
      }
      request_regularisation: {
        Args: {
          p_day: string
          p_in: string
          p_org: string
          p_out: string
          p_reason: string
          p_status: string
        }
        Returns: number
      }
      require_pay_access: {
        Args: { p_employee: number; p_entity?: string; p_org: string }
        Returns: undefined
      }
      reveal_statutory: {
        Args: { p_employee: number }
        Returns: {
          o_account: string
          o_ifsc: string
          o_pan: string
        }[]
      }
      revoke_role: {
        Args: { p_org: string; p_role: string; p_user: string }
        Returns: undefined
      }
      run_accrual: {
        Args: { p_as_of?: string; p_org: string }
        Returns: number
      }
      save_personal: {
        Args: { p_data: Json; p_employee: number }
        Returns: undefined
      }
      save_statutory: {
        Args: { p_data: Json; p_employee: number }
        Returns: undefined
      }
      seed_defaults: { Args: { p_org: string }; Returns: undefined }
      seed_letter_templates: { Args: { p_org: string }; Returns: number }
      set_delegate: {
        Args: {
          p_approver?: number
          p_delegate: number
          p_from: string
          p_org: string
          p_to: string
        }
        Returns: number
      }
      start_import: {
        Args: {
          p_file: string
          p_label: string
          p_mapping: Json
          p_org: string
        }
        Returns: number
      }
      states: { Args: never; Returns: string[] }
      subscribed: { Args: { p_org: string }; Returns: boolean }
      team_leave: {
        Args: { p_from: string; p_org: string; p_to: string }
        Returns: {
          day: string
          employee_code: string
          employee_id: number
          employee_name: string
          fraction: number
          leave_code: string
          status: string
        }[]
      }
      today: { Args: never; Returns: string }
      ua_family: { Args: { p: string }; Returns: string }
      writable: { Args: { p_extra?: number; p_org: string }; Returns: boolean }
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
  hr: {
    Enums: {},
  },
} as const
