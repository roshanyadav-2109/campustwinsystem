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
  public: {
    Tables: {
      absence_notice: {
        Row: {
          academic_year_id: number
          created_at: string
          explained_at: string | null
          explained_by: string | null
          id: number
          on_date: string
          reason: string | null
          school_id: number
          section_id: number
          status: string
          student_id: number
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          explained_at?: string | null
          explained_by?: string | null
          id?: never
          on_date: string
          reason?: string | null
          school_id?: number
          section_id: number
          status?: string
          student_id: number
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          explained_at?: string | null
          explained_by?: string | null
          id?: never
          on_date?: string
          reason?: string | null
          school_id?: number
          section_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "absence_notice_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "absence_notice_explained_by_fkey"
            columns: ["explained_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "absence_notice_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "absence_notice_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "absence_notice_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      academic_unit: {
        Row: {
          code: string
          id: number
          kind: string
          name: string
          parent_id: number | null
          school_id: number
        }
        Insert: {
          code: string
          id?: never
          kind?: string
          name: string
          parent_id?: number | null
          school_id?: number
        }
        Update: {
          code?: string
          id?: never
          kind?: string
          name?: string
          parent_id?: number | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "academic_unit_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "academic_unit"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "academic_unit_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      academic_year: {
        Row: {
          created_at: string
          end_date: string
          id: number
          is_current: boolean
          name: string
          school_id: number
          start_date: string
        }
        Insert: {
          created_at?: string
          end_date: string
          id?: never
          is_current?: boolean
          name: string
          school_id?: number
          start_date: string
        }
        Update: {
          created_at?: string
          end_date?: string
          id?: never
          is_current?: boolean
          name?: string
          school_id?: number
          start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "academic_year_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      access_daily: {
        Row: {
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          after_publish_n: number
          day: string
          failed_n: number
          kind: string
          n: number
          odd_n: number
          school_id: number
          sensitive_n: number
        }
        Insert: {
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          after_publish_n?: number
          day: string
          failed_n: number
          kind: string
          n: number
          odd_n: number
          school_id: number
          sensitive_n?: number
        }
        Update: {
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          after_publish_n?: number
          day?: string
          failed_n?: number
          kind?: string
          n?: number
          odd_n?: number
          school_id?: number
          sensitive_n?: number
        }
        Relationships: [
          {
            foreignKeyName: "access_daily_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      access_event: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          email: string | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          ok: boolean
          school_id: number
          secret: Json | null
          ua: string | null
          university_id: number | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          ok?: boolean
          school_id: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          ok?: boolean
          school_id?: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Relationships: []
      }
      access_event_2026_10: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          email: string | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          ok: boolean
          school_id: number
          secret: Json | null
          ua: string | null
          university_id: number | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          ok?: boolean
          school_id: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          ok?: boolean
          school_id?: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Relationships: []
      }
      access_event_2026_11: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          email: string | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          ok: boolean
          school_id: number
          secret: Json | null
          ua: string | null
          university_id: number | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          ok?: boolean
          school_id: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          ok?: boolean
          school_id?: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Relationships: []
      }
      access_event_2026_12: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          email: string | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          ok: boolean
          school_id: number
          secret: Json | null
          ua: string | null
          university_id: number | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          ok?: boolean
          school_id: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          ok?: boolean
          school_id?: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Relationships: []
      }
      access_event_2027_01: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          email: string | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          ok: boolean
          school_id: number
          secret: Json | null
          ua: string | null
          university_id: number | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          ok?: boolean
          school_id: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          ok?: boolean
          school_id?: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Relationships: []
      }
      access_event_default: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          at: string
          country: string | null
          detail: Json | null
          device: string | null
          diff: Json | null
          email: string | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: unknown
          kind: string
          label: string | null
          ok: boolean
          school_id: number
          secret: Json | null
          ua: string | null
          university_id: number | null
        }
        Insert: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind: string
          label?: string | null
          ok?: boolean
          school_id: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Update: {
          action?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_role?: string | null
          at?: string
          country?: string | null
          detail?: Json | null
          device?: string | null
          diff?: Json | null
          email?: string | null
          entity?: string | null
          entity_id?: string | null
          id?: number
          ip?: unknown
          kind?: string
          label?: string | null
          ok?: boolean
          school_id?: number
          secret?: Json | null
          ua?: string | null
          university_id?: number | null
        }
        Relationships: []
      }
      access_log_setting: {
        Row: {
          keep_changes_months: number
          keep_views_months: number
          office_can_view: boolean
          reveal_allowed: boolean
          school_id: number
          updated_at: string
        }
        Insert: {
          keep_changes_months?: number
          keep_views_months?: number
          office_can_view?: boolean
          reveal_allowed?: boolean
          school_id: number
          updated_at?: string
        }
        Update: {
          keep_changes_months?: number
          keep_views_months?: number
          office_can_view?: boolean
          reveal_allowed?: boolean
          school_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "access_log_setting_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      admission_booking: {
        Row: {
          attended: boolean | null
          enquiry_id: number
          id: number
          kind: string
          school_id: number
          slot_id: number
        }
        Insert: {
          attended?: boolean | null
          enquiry_id: number
          id?: never
          kind: string
          school_id?: number
          slot_id: number
        }
        Update: {
          attended?: boolean | null
          enquiry_id?: number
          id?: never
          kind?: string
          school_id?: number
          slot_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "admission_booking_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_booking_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_booking_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "admission_slot"
            referencedColumns: ["id"]
          },
        ]
      }
      admission_document: {
        Row: {
          created_at: string
          enquiry_id: number
          file_key: string
          id: number
          kind: string
          school_id: number
          uploaded_by: number | null
          verified: boolean
        }
        Insert: {
          created_at?: string
          enquiry_id: number
          file_key: string
          id?: never
          kind: string
          school_id?: number
          uploaded_by?: number | null
          verified?: boolean
        }
        Update: {
          created_at?: string
          enquiry_id?: number
          file_key?: string
          id?: never
          kind?: string
          school_id?: number
          uploaded_by?: number | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "admission_document_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_document_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_document_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      admission_enquiry: {
        Row: {
          academic_year_id: number
          address: string | null
          app_fee_amount: number | null
          app_fee_paid_on: string | null
          app_fee_ref: string | null
          assigned_to: number | null
          child_name: string
          class_id: number
          created_at: string
          created_by: number | null
          date_of_birth: string | null
          decided_at: string | null
          decision_note: string | null
          email: string | null
          guardian_name: string
          id: number
          message: string | null
          next_follow_up: string | null
          offer_expires_on: string | null
          offer_no: string | null
          offered_at: string | null
          phone: string
          previous_school: string | null
          public_token: string | null
          school_id: number
          score: number | null
          score_note: string | null
          seat_claimed_at: string | null
          source: string
          status: string
          student_id: number | null
          updated_at: string
          waitlisted_at: string | null
        }
        Insert: {
          academic_year_id?: number
          address?: string | null
          app_fee_amount?: number | null
          app_fee_paid_on?: string | null
          app_fee_ref?: string | null
          assigned_to?: number | null
          child_name: string
          class_id: number
          created_at?: string
          created_by?: number | null
          date_of_birth?: string | null
          decided_at?: string | null
          decision_note?: string | null
          email?: string | null
          guardian_name: string
          id?: never
          message?: string | null
          next_follow_up?: string | null
          offer_expires_on?: string | null
          offer_no?: string | null
          offered_at?: string | null
          phone: string
          previous_school?: string | null
          public_token?: string | null
          school_id?: number
          score?: number | null
          score_note?: string | null
          seat_claimed_at?: string | null
          source?: string
          status?: string
          student_id?: number | null
          updated_at?: string
          waitlisted_at?: string | null
        }
        Update: {
          academic_year_id?: number
          address?: string | null
          app_fee_amount?: number | null
          app_fee_paid_on?: string | null
          app_fee_ref?: string | null
          assigned_to?: number | null
          child_name?: string
          class_id?: number
          created_at?: string
          created_by?: number | null
          date_of_birth?: string | null
          decided_at?: string | null
          decision_note?: string | null
          email?: string | null
          guardian_name?: string
          id?: never
          message?: string | null
          next_follow_up?: string | null
          offer_expires_on?: string | null
          offer_no?: string | null
          offered_at?: string | null
          phone?: string
          previous_school?: string | null
          public_token?: string | null
          school_id?: number
          score?: number | null
          score_note?: string | null
          seat_claimed_at?: string | null
          source?: string
          status?: string
          student_id?: number | null
          updated_at?: string
          waitlisted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admission_enquiry_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_enquiry_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_enquiry_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_enquiry_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_enquiry_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_enquiry_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      admission_followup: {
        Row: {
          by_staff: number
          created_at: string
          enquiry_id: number
          id: number
          next_follow_up: string | null
          note: string
          school_id: number
        }
        Insert: {
          by_staff: number
          created_at?: string
          enquiry_id: number
          id?: never
          next_follow_up?: string | null
          note: string
          school_id?: number
        }
        Update: {
          by_staff?: number
          created_at?: string
          enquiry_id?: number
          id?: never
          next_follow_up?: string | null
          note?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "admission_followup_by_staff_fkey"
            columns: ["by_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_followup_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_followup_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      admission_seat: {
        Row: {
          academic_year_id: number
          class_id: number
          school_id: number
          seats: number
        }
        Insert: {
          academic_year_id: number
          class_id: number
          school_id?: number
          seats: number
        }
        Update: {
          academic_year_id?: number
          class_id?: number
          school_id?: number
          seats?: number
        }
        Relationships: [
          {
            foreignKeyName: "admission_seat_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_seat_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_seat_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      admission_slot: {
        Row: {
          academic_year_id: number
          capacity: number
          class_id: number | null
          id: number
          kind: string
          school_id: number
          starts_at: string
          venue: string | null
        }
        Insert: {
          academic_year_id: number
          capacity: number
          class_id?: number | null
          id?: never
          kind: string
          school_id?: number
          starts_at: string
          venue?: string | null
        }
        Update: {
          academic_year_id?: number
          capacity?: number
          class_id?: number | null
          id?: never
          kind?: string
          school_id?: number
          starts_at?: string
          venue?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admission_slot_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_slot_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admission_slot_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement: {
        Row: {
          academic_year_id: number | null
          body: string
          class_id: number | null
          course_id: number | null
          created_at: string
          created_by: number | null
          id: number
          image_url: string | null
          published_at: string
          school_id: number
          scope: Database["public"]["Enums"]["announcement_scope"]
          section_id: number | null
          section_ids: number[] | null
          semester_id: number | null
          title: string
        }
        Insert: {
          academic_year_id?: number | null
          body: string
          class_id?: number | null
          course_id?: number | null
          created_at?: string
          created_by?: number | null
          id?: never
          image_url?: string | null
          published_at?: string
          school_id?: number
          scope?: Database["public"]["Enums"]["announcement_scope"]
          section_id?: number | null
          section_ids?: number[] | null
          semester_id?: number | null
          title: string
        }
        Update: {
          academic_year_id?: number | null
          body?: string
          class_id?: number | null
          course_id?: number | null
          created_at?: string
          created_by?: number | null
          id?: never
          image_url?: string | null
          published_at?: string
          school_id?: number
          scope?: Database["public"]["Enums"]["announcement_scope"]
          section_id?: number | null
          section_ids?: number[] | null
          semester_id?: number | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment: {
        Row: {
          academic_year_id: number
          approval: string
          approval_note: string | null
          assessed_on: string
          assessment_type_id: number
          backlog_batch_id: number | null
          created_at: string
          created_by: number | null
          exam_paper_id: number | null
          id: number
          is_published: boolean
          max_marks: number
          name: string
          published_at: string | null
          released_by: number | null
          school_id: number
          section_id: number
          subject_id: number
          submitted_at: string | null
          submitted_by: number | null
          term: number | null
        }
        Insert: {
          academic_year_id: number
          approval?: string
          approval_note?: string | null
          assessed_on: string
          assessment_type_id: number
          backlog_batch_id?: number | null
          created_at?: string
          created_by?: number | null
          exam_paper_id?: number | null
          id?: never
          is_published?: boolean
          max_marks?: number
          name: string
          published_at?: string | null
          released_by?: number | null
          school_id?: number
          section_id: number
          subject_id: number
          submitted_at?: string | null
          submitted_by?: number | null
          term?: number | null
        }
        Update: {
          academic_year_id?: number
          approval?: string
          approval_note?: string | null
          assessed_on?: string
          assessment_type_id?: number
          backlog_batch_id?: number | null
          created_at?: string
          created_by?: number | null
          exam_paper_id?: number | null
          id?: never
          is_published?: boolean
          max_marks?: number
          name?: string
          published_at?: string | null
          released_by?: number | null
          school_id?: number
          section_id?: number
          subject_id?: number
          submitted_at?: string | null
          submitted_by?: number | null
          term?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_assessment_type_id_fkey"
            columns: ["assessment_type_id"]
            isOneToOne: false
            referencedRelation: "assessment_type"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_backlog_batch_fk"
            columns: ["backlog_batch_id"]
            isOneToOne: false
            referencedRelation: "backlog_batch"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_exam_paper_id_fkey"
            columns: ["exam_paper_id"]
            isOneToOne: false
            referencedRelation: "exam_paper"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_released_by_fkey"
            columns: ["released_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment_co: {
        Row: {
          assessment_id: number
          co_id: number
          school_id: number
        }
        Insert: {
          assessment_id: number
          co_id: number
          school_id?: number
        }
        Update: {
          assessment_id?: number
          co_id?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "assessment_co_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "assessment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_co_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "v_mark_detail"
            referencedColumns: ["assessment_id"]
          },
          {
            foreignKeyName: "assessment_co_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "v_student_subject_trend"
            referencedColumns: ["assessment_id"]
          },
          {
            foreignKeyName: "assessment_co_co_id_fkey"
            columns: ["co_id"]
            isOneToOne: false
            referencedRelation: "course_outcome"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_co_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment_type: {
        Row: {
          code: string
          id: number
          is_numeric: boolean
          name: string
          school_id: number
          weightage: number | null
        }
        Insert: {
          code: string
          id?: never
          is_numeric?: boolean
          name: string
          school_id?: number
          weightage?: number | null
        }
        Update: {
          code?: string
          id?: never
          is_numeric?: boolean
          name?: string
          school_id?: number
          weightage?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_type_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_change_log: {
        Row: {
          at: string
          changed_by: number | null
          component: string | null
          id: number
          new_absent: number[]
          old_absent: number[]
          on_date: string
          period: number
          reason: string | null
          school_id: number
          section_id: number
          subject_id: number
        }
        Insert: {
          at?: string
          changed_by?: number | null
          component?: string | null
          id?: never
          new_absent: number[]
          old_absent: number[]
          on_date: string
          period: number
          reason?: string | null
          school_id: number
          section_id: number
          subject_id: number
        }
        Update: {
          at?: string
          changed_by?: number | null
          component?: string | null
          id?: never
          new_absent?: number[]
          old_absent?: number[]
          on_date?: string
          period?: number
          reason?: string | null
          school_id?: number
          section_id?: number
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_change_log_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_change_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_condonation: {
        Row: {
          approved_by: number | null
          created_at: string
          id: number
          reason: string
          school_id: number
          semester_id: number
          student_id: number
          subject_id: number
        }
        Insert: {
          approved_by?: number | null
          created_at?: string
          id?: never
          reason: string
          school_id?: number
          semester_id: number
          student_id: number
          subject_id: number
        }
        Update: {
          approved_by?: number | null
          created_at?: string
          id?: never
          reason?: string
          school_id?: number
          semester_id?: number
          student_id?: number
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_condonation_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_condonation_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_condonation_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_condonation_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_condonation_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_correction: {
        Row: {
          by_parent: boolean
          created_at: string
          decided_at: string | null
          decided_by: number | null
          decision_note: string | null
          id: number
          on_date: string
          period: number | null
          reason: string
          requested_by: string | null
          school_id: number
          section_id: number
          status: string
          student_id: number
          subject_id: number | null
        }
        Insert: {
          by_parent?: boolean
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          id?: never
          on_date: string
          period?: number | null
          reason: string
          requested_by?: string | null
          school_id?: number
          section_id: number
          status?: string
          student_id: number
          subject_id?: number | null
        }
        Update: {
          by_parent?: boolean
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          id?: never
          on_date?: string
          period?: number | null
          reason?: string
          requested_by?: string | null
          school_id?: number
          section_id?: number
          status?: string
          student_id?: number
          subject_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_correction_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_correction_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_correction_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_correction_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_correction_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_record: {
        Row: {
          academic_year_id: number
          component: string | null
          created_at: string
          id: number
          marked_by: number | null
          on_date: string
          period: number | null
          school_id: number
          section_id: number
          source: string
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: number
          subject_id: number | null
        }
        Insert: {
          academic_year_id: number
          component?: string | null
          created_at?: string
          id?: never
          marked_by?: number | null
          on_date: string
          period?: number | null
          school_id?: number
          section_id: number
          source?: string
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: number
          subject_id?: number | null
        }
        Update: {
          academic_year_id?: number
          component?: string | null
          created_at?: string
          id?: never
          marked_by?: number | null
          on_date?: string
          period?: number | null
          school_id?: number
          section_id?: number
          source?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          student_id?: number
          subject_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_record_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_record_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_record_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_record_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_record_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_record_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string
          at: string
          entity: string
          entity_id: string | null
          fields: string[]
          id: number
          label: string | null
          school_id: number | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_name: string
          at?: string
          entity: string
          entity_id?: string | null
          fields?: string[]
          id?: never
          label?: string | null
          school_id?: number | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string
          at?: string
          entity?: string
          entity_id?: string | null
          fields?: string[]
          id?: never
          label?: string | null
          school_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      backlog_batch: {
        Row: {
          course_id: number
          created_at: string
          id: number
          name: string
          note: string | null
          school_id: number
          semester_id: number
          subject_id: number
          teacher_ids: number[]
        }
        Insert: {
          course_id: number
          created_at?: string
          id?: never
          name: string
          note?: string | null
          school_id?: number
          semester_id: number
          subject_id: number
          teacher_ids?: number[]
        }
        Update: {
          course_id?: number
          created_at?: string
          id?: never
          name?: string
          note?: string | null
          school_id?: number
          semester_id?: number
          subject_id?: number
          teacher_ids?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "backlog_batch_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backlog_batch_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backlog_batch_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backlog_batch_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      backlog_batch_member: {
        Row: {
          batch_id: number
          school_id: number
          student_id: number
        }
        Insert: {
          batch_id: number
          school_id?: number
          student_id: number
        }
        Update: {
          batch_id?: number
          school_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "backlog_batch_member_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "backlog_batch"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backlog_batch_member_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backlog_batch_member_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      bus: {
        Row: {
          capacity: number | null
          code: string
          created_at: string
          id: number
          is_active: boolean
          registration_no: string | null
          school_id: number
          updated_at: string
        }
        Insert: {
          capacity?: number | null
          code: string
          created_at?: string
          id?: never
          is_active?: boolean
          registration_no?: string | null
          school_id?: number
          updated_at?: string
        }
        Update: {
          capacity?: number | null
          code?: string
          created_at?: string
          id?: never
          is_active?: boolean
          registration_no?: string | null
          school_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bus_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      bus_assignment: {
        Row: {
          academic_year_id: number
          bus_id: number
          conductor_staff_id: number | null
          created_at: string
          driver_staff_id: number | null
          id: number
          is_active: boolean
          route_id: number
          school_id: number
          updated_at: string
        }
        Insert: {
          academic_year_id: number
          bus_id: number
          conductor_staff_id?: number | null
          created_at?: string
          driver_staff_id?: number | null
          id?: never
          is_active?: boolean
          route_id: number
          school_id?: number
          updated_at?: string
        }
        Update: {
          academic_year_id?: number
          bus_id?: number
          conductor_staff_id?: number | null
          created_at?: string
          driver_staff_id?: number | null
          id?: never
          is_active?: boolean
          route_id?: number
          school_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bus_assignment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_assignment_bus_id_fkey"
            columns: ["bus_id"]
            isOneToOne: false
            referencedRelation: "bus"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_assignment_conductor_staff_id_fkey"
            columns: ["conductor_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_assignment_driver_staff_id_fkey"
            columns: ["driver_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_assignment_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_assignment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      bus_live: {
        Row: {
          bus_id: number
          eta_seconds: number | null
          heading: number | null
          is_running: boolean
          lat: number | null
          lng: number | null
          next_stop_id: number | null
          route_id: number | null
          school_id: number
          speed_kmh: number | null
          stops_remaining: number | null
          trip_id: number | null
          updated_at: string
        }
        Insert: {
          bus_id: number
          eta_seconds?: number | null
          heading?: number | null
          is_running?: boolean
          lat?: number | null
          lng?: number | null
          next_stop_id?: number | null
          route_id?: number | null
          school_id?: number
          speed_kmh?: number | null
          stops_remaining?: number | null
          trip_id?: number | null
          updated_at?: string
        }
        Update: {
          bus_id?: number
          eta_seconds?: number | null
          heading?: number | null
          is_running?: boolean
          lat?: number | null
          lng?: number | null
          next_stop_id?: number | null
          route_id?: number | null
          school_id?: number
          speed_kmh?: number | null
          stops_remaining?: number | null
          trip_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bus_live_bus_id_fkey"
            columns: ["bus_id"]
            isOneToOne: true
            referencedRelation: "bus"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_live_next_stop_id_fkey"
            columns: ["next_stop_id"]
            isOneToOne: false
            referencedRelation: "route_stop"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_live_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_live_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bus_live_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trip"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          content: Json
          copies: number
          file_key: string | null
          format: string | null
          id: number
          issued_at: string
          issued_by: number | null
          issued_on: string | null
          kind: string
          number: string | null
          school_id: number
          source: string
          status: string
          student_id: number
          verify_token: string
        }
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          content: Json
          copies?: number
          file_key?: string | null
          format?: string | null
          id?: never
          issued_at?: string
          issued_by?: number | null
          issued_on?: string | null
          kind: string
          number?: string | null
          school_id?: number
          source?: string
          status?: string
          student_id: number
          verify_token?: string
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          content?: Json
          copies?: number
          file_key?: string | null
          format?: string | null
          id?: never
          issued_at?: string
          issued_by?: number | null
          issued_on?: string | null
          kind?: string
          number?: string | null
          school_id?: number
          source?: string
          status?: string
          student_id?: number
          verify_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificate_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      cia_signoff: {
        Row: {
          id: number
          school_id: number
          section_id: number
          semester_id: number
          signed_at: string
          signed_by: number | null
          subject_id: number
        }
        Insert: {
          id?: never
          school_id?: number
          section_id: number
          semester_id: number
          signed_at?: string
          signed_by?: number | null
          subject_id: number
        }
        Update: {
          id?: never
          school_id?: number
          section_id?: number
          semester_id?: number
          signed_at?: string
          signed_by?: number | null
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "cia_signoff_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cia_signoff_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cia_signoff_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cia_signoff_signed_by_fkey"
            columns: ["signed_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cia_signoff_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      class: {
        Row: {
          created_at: string
          id: number
          level: number
          name: string
          programme_id: number | null
          school_id: number
          stage: Database["public"]["Enums"]["nep_stage"]
          year_no: number | null
        }
        Insert: {
          created_at?: string
          id?: never
          level: number
          name: string
          programme_id?: number | null
          school_id?: number
          stage: Database["public"]["Enums"]["nep_stage"]
          year_no?: number | null
        }
        Update: {
          created_at?: string
          id?: never
          level?: number
          name?: string
          programme_id?: number | null
          school_id?: number
          stage?: Database["public"]["Enums"]["nep_stage"]
          year_no?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "class_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      class_subject: {
        Row: {
          class_id: number
          school_id: number
          subject_id: number
        }
        Insert: {
          class_id: number
          school_id?: number
          subject_id: number
        }
        Update: {
          class_id?: number
          school_id?: number
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "class_subject_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_subject_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_subject_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      co_po_map: {
        Row: {
          co_id: number
          level: number
          po_id: number
          school_id: number
        }
        Insert: {
          co_id: number
          level: number
          po_id: number
          school_id?: number
        }
        Update: {
          co_id?: number
          level?: number
          po_id?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "co_po_map_co_id_fkey"
            columns: ["co_id"]
            isOneToOne: false
            referencedRelation: "course_outcome"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "co_po_map_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "programme_outcome"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "co_po_map_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      course: {
        Row: {
          backlog_mode: string
          code: string
          credits: number
          department_id: number | null
          id: number
          kind: string
          lecture: number
          name: string
          practical: number
          school_id: number
          shared_seat_limit: number | null
          tutorial: number
        }
        Insert: {
          backlog_mode?: string
          code: string
          credits: number
          department_id?: number | null
          id?: never
          kind?: string
          lecture?: number
          name: string
          practical?: number
          school_id?: number
          shared_seat_limit?: number | null
          tutorial?: number
        }
        Update: {
          backlog_mode?: string
          code?: string
          credits?: number
          department_id?: number | null
          id?: never
          kind?: string
          lecture?: number
          name?: string
          practical?: number
          school_id?: number
          shared_seat_limit?: number | null
          tutorial?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "department"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      course_equivalence: {
        Row: {
          from_course_id: number
          to_course_id: number
          to_school: number
          university_id: number
        }
        Insert: {
          from_course_id: number
          to_course_id: number
          to_school: number
          university_id: number
        }
        Update: {
          from_course_id?: number
          to_course_id?: number
          to_school?: number
          university_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_equivalence_from_course_id_fkey"
            columns: ["from_course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_equivalence_to_course_id_fkey"
            columns: ["to_course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_equivalence_to_school_fkey"
            columns: ["to_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_equivalence_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      course_flag: {
        Row: {
          created_at: string
          id: number
          reason: string
          reply_id: number | null
          resolved_at: string | null
          school_id: number
          thread_id: number
          uid: string
        }
        Insert: {
          created_at?: string
          id?: never
          reason: string
          reply_id?: number | null
          resolved_at?: string | null
          school_id?: number
          thread_id: number
          uid?: string
        }
        Update: {
          created_at?: string
          id?: never
          reason?: string
          reply_id?: number | null
          resolved_at?: string | null
          school_id?: number
          thread_id?: number
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_flag_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "course_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_flag_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_flag_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "course_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      course_outcome: {
        Row: {
          bloom: string | null
          code: string
          course_id: number
          id: number
          school_id: number
          sort: number
          statement: string
        }
        Insert: {
          bloom?: string | null
          code: string
          course_id: number
          id?: never
          school_id?: number
          sort?: number
          statement: string
        }
        Update: {
          bloom?: string | null
          code?: string
          course_id?: number
          id?: never
          school_id?: number
          sort?: number
          statement?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_outcome_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_outcome_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      course_prerequisite: {
        Row: {
          course_id: number
          created_at: string
          id: number
          kind: string
          needs_course_id: number
          school_id: number
        }
        Insert: {
          course_id: number
          created_at?: string
          id?: never
          kind?: string
          needs_course_id: number
          school_id?: number
        }
        Update: {
          course_id?: number
          created_at?: string
          id?: never
          kind?: string
          needs_course_id?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_prerequisite_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_prerequisite_needs_course_id_fkey"
            columns: ["needs_course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_prerequisite_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      course_registration: {
        Row: {
          allotted: boolean
          attend_section_id: number | null
          created_at: string
          drop_reason: string | null
          id: number
          invoice_id: number | null
          is_repeat: boolean
          programme_course_id: number
          school_id: number
          semester_id: number
          status: string
          student_id: number
          withdrawn_at: string | null
        }
        Insert: {
          allotted?: boolean
          attend_section_id?: number | null
          created_at?: string
          drop_reason?: string | null
          id?: never
          invoice_id?: number | null
          is_repeat?: boolean
          programme_course_id: number
          school_id?: number
          semester_id: number
          status?: string
          student_id: number
          withdrawn_at?: string | null
        }
        Update: {
          allotted?: boolean
          attend_section_id?: number | null
          created_at?: string
          drop_reason?: string | null
          id?: never
          invoice_id?: number | null
          is_repeat?: boolean
          programme_course_id?: number
          school_id?: number
          semester_id?: number
          status?: string
          student_id?: number
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "course_registration_attend_section_id_fkey"
            columns: ["attend_section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_registration_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_registration_programme_course_id_fkey"
            columns: ["programme_course_id"]
            isOneToOne: false
            referencedRelation: "programme_course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_registration_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_registration_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_registration_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      course_reply: {
        Row: {
          anonymous: boolean
          author_staff: number | null
          author_student: number | null
          author_uid: string
          body: string
          created_at: string
          hidden: boolean
          hidden_reason: string | null
          id: number
          school_id: number
          thread_id: number
          upvotes: number
        }
        Insert: {
          anonymous?: boolean
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body: string
          created_at?: string
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          school_id?: number
          thread_id: number
          upvotes?: number
        }
        Update: {
          anonymous?: boolean
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body?: string
          created_at?: string
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          school_id?: number
          thread_id?: number
          upvotes?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_reply_author_staff_fkey"
            columns: ["author_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_reply_author_student_fkey"
            columns: ["author_student"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_reply_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_reply_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "course_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      course_result: {
        Row: {
          attempt: number
          cia: number | null
          cia_max: number | null
          counts: boolean
          course_id: number
          credits: number
          ese: number | null
          ese_max: number | null
          grace: number | null
          grade: string
          id: number
          kind: string
          passed: boolean
          percent: number | null
          point: number
          published_at: string
          school_id: number
          semester_id: number
          student_id: number
        }
        Insert: {
          attempt?: number
          cia?: number | null
          cia_max?: number | null
          counts?: boolean
          course_id: number
          credits: number
          ese?: number | null
          ese_max?: number | null
          grace?: number | null
          grade: string
          id?: never
          kind?: string
          passed: boolean
          percent?: number | null
          point: number
          published_at?: string
          school_id: number
          semester_id: number
          student_id: number
        }
        Update: {
          attempt?: number
          cia?: number | null
          cia_max?: number | null
          counts?: boolean
          course_id?: number
          credits?: number
          ese?: number | null
          ese_max?: number | null
          grace?: number | null
          grade?: string
          id?: never
          kind?: string
          passed?: boolean
          percent?: number | null
          point?: number
          published_at?: string
          school_id?: number
          semester_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_result_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_result_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_result_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_result_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      course_result_revision: {
        Row: {
          id: number
          old: Json
          reason: string
          revised_at: string
          revised_by: number | null
          school_id: number
        }
        Insert: {
          id?: never
          old: Json
          reason: string
          revised_at?: string
          revised_by?: number | null
          school_id: number
        }
        Update: {
          id?: never
          old?: Json
          reason?: string
          revised_at?: string
          revised_by?: number | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_result_revision_revised_by_fkey"
            columns: ["revised_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_result_revision_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      course_ta: {
        Row: {
          course_id: number
          created_at: string
          named_by: number | null
          school_id: number
          semester_id: number
          student_id: number
        }
        Insert: {
          course_id: number
          created_at?: string
          named_by?: number | null
          school_id?: number
          semester_id: number
          student_id: number
        }
        Update: {
          course_id?: number
          created_at?: string
          named_by?: number | null
          school_id?: number
          semester_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_ta_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_ta_named_by_fkey"
            columns: ["named_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_ta_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_ta_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_ta_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      course_thread: {
        Row: {
          accepted_reply_id: number | null
          anonymous: boolean
          author_staff: number | null
          author_student: number | null
          author_uid: string
          body: string
          closed: boolean
          course_id: number
          created_at: string
          hidden: boolean
          hidden_reason: string | null
          id: number
          kind: string
          last_activity_at: string
          locked_until: string | null
          pinned: boolean
          reply_count: number
          school_id: number
          search: unknown
          section_id: number | null
          semester_id: number
          staff_replied: boolean
          tags: string[]
          title: string
          upvotes: number
          week: number | null
        }
        Insert: {
          accepted_reply_id?: number | null
          anonymous?: boolean
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body: string
          closed?: boolean
          course_id: number
          created_at?: string
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          kind?: string
          last_activity_at?: string
          locked_until?: string | null
          pinned?: boolean
          reply_count?: number
          school_id?: number
          search?: unknown
          section_id?: number | null
          semester_id: number
          staff_replied?: boolean
          tags?: string[]
          title: string
          upvotes?: number
          week?: number | null
        }
        Update: {
          accepted_reply_id?: number | null
          anonymous?: boolean
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body?: string
          closed?: boolean
          course_id?: number
          created_at?: string
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          kind?: string
          last_activity_at?: string
          locked_until?: string | null
          pinned?: boolean
          reply_count?: number
          school_id?: number
          search?: unknown
          section_id?: number | null
          semester_id?: number
          staff_replied?: boolean
          tags?: string[]
          title?: string
          upvotes?: number
          week?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "course_thread_accepted_fk"
            columns: ["accepted_reply_id"]
            isOneToOne: false
            referencedRelation: "course_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_thread_author_staff_fkey"
            columns: ["author_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_thread_author_student_fkey"
            columns: ["author_student"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_thread_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_thread_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_thread_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_thread_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
        ]
      }
      course_vote: {
        Row: {
          created_at: string
          reply_id: number | null
          school_id: number
          thread_id: number | null
          uid: string
        }
        Insert: {
          created_at?: string
          reply_id?: number | null
          school_id?: number
          thread_id?: number | null
          uid?: string
        }
        Update: {
          created_at?: string
          reply_id?: number | null
          school_id?: number
          thread_id?: number | null
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_vote_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "course_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_vote_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_vote_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "course_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      department: {
        Row: {
          code: string
          id: number
          name: string
          school_id: number
          unit_id: number | null
        }
        Insert: {
          code: string
          id?: never
          name: string
          school_id?: number
          unit_id?: number | null
        }
        Update: {
          code?: string
          id?: never
          name?: string
          school_id?: number
          unit_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "department_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "department_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "academic_unit"
            referencedColumns: ["id"]
          },
        ]
      }
      discipline_incident: {
        Row: {
          action_taken: string | null
          category: string
          created_at: string
          description: string
          id: number
          occurred_on: string
          recorded_by: number | null
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          action_taken?: string | null
          category?: string
          created_at?: string
          description: string
          id?: never
          occurred_on?: string
          recorded_by?: number | null
          school_id?: number
          status?: string
          student_id: number
        }
        Update: {
          action_taken?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: never
          occurred_on?: string
          recorded_by?: number | null
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "discipline_incident_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discipline_incident_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discipline_incident_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      drive_connection: {
        Row: {
          broken_reason: string | null
          connected_at: string
          connected_by: string | null
          google_email: string
          root_folder_id: string
          school_id: number
          secret_id: string
          status: string
        }
        Insert: {
          broken_reason?: string | null
          connected_at?: string
          connected_by?: string | null
          google_email: string
          root_folder_id: string
          school_id: number
          secret_id: string
          status?: string
        }
        Update: {
          broken_reason?: string | null
          connected_at?: string
          connected_by?: string | null
          google_email?: string
          root_folder_id?: string
          school_id?: number
          secret_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "drive_connection_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      drive_folder: {
        Row: {
          folder_id: string
          path: string
          school_id: number
        }
        Insert: {
          folder_id: string
          path: string
          school_id: number
        }
        Update: {
          folder_id?: string
          path?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "drive_folder_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      drive_invite: {
        Row: {
          cancelled_at: string | null
          created_at: string
          created_by: number
          created_user: string
          email: string
          emailed: boolean
          expires_at: string
          id: number
          provider: string
          school_id: number
          token_hash: string
          used_at: string | null
        }
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          created_by: number
          created_user: string
          email: string
          emailed?: boolean
          expires_at?: string
          id?: never
          provider?: string
          school_id: number
          token_hash: string
          used_at?: string | null
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          created_by?: number
          created_user?: string
          email?: string
          emailed?: boolean
          expires_at?: string
          id?: never
          provider?: string
          school_id?: number
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "drive_invite_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drive_invite_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      elective_preference: {
        Row: {
          created_at: string
          elective_group: string
          first_ranked_at: string | null
          id: number
          programme_course_id: number
          rank: number
          school_id: number
          semester_id: number
          student_id: number
        }
        Insert: {
          created_at?: string
          elective_group: string
          first_ranked_at?: string | null
          id?: never
          programme_course_id: number
          rank: number
          school_id?: number
          semester_id: number
          student_id: number
        }
        Update: {
          created_at?: string
          elective_group?: string
          first_ranked_at?: string | null
          id?: never
          programme_course_id?: number
          rank?: number
          school_id?: number
          semester_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "elective_preference_programme_course_id_fkey"
            columns: ["programme_course_id"]
            isOneToOne: false
            referencedRelation: "programme_course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "elective_preference_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "elective_preference_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "elective_preference_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_component: {
        Row: {
          assessment_type_id: number
          best_n: number | null
          id: number
          name: string
          part: string
          rule: string
          scheme_id: number
          school_id: number
          weight: number
        }
        Insert: {
          assessment_type_id: number
          best_n?: number | null
          id?: never
          name: string
          part: string
          rule?: string
          scheme_id: number
          school_id?: number
          weight: number
        }
        Update: {
          assessment_type_id?: number
          best_n?: number | null
          id?: never
          name?: string
          part?: string
          rule?: string
          scheme_id?: number
          school_id?: number
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "eval_component_assessment_type_id_fkey"
            columns: ["assessment_type_id"]
            isOneToOne: false
            referencedRelation: "assessment_type"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eval_component_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "eval_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eval_component_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_grade: {
        Row: {
          grade: string
          id: number
          min_percent: number
          point: number
          scheme_id: number
          school_id: number
        }
        Insert: {
          grade: string
          id?: never
          min_percent: number
          point: number
          scheme_id: number
          school_id?: number
        }
        Update: {
          grade?: string
          id?: never
          min_percent?: number
          point?: number
          scheme_id?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "eval_grade_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "eval_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eval_grade_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_scheme: {
        Row: {
          ese_min_percent: number | null
          fail_counts_in_gpa: boolean
          grace_per_course: number | null
          grace_total: number | null
          id: number
          name: string
          pass_percent: number
          school_id: number
          supp_max_point: number | null
        }
        Insert: {
          ese_min_percent?: number | null
          fail_counts_in_gpa?: boolean
          grace_per_course?: number | null
          grace_total?: number | null
          id?: never
          name: string
          pass_percent?: number
          school_id?: number
          supp_max_point?: number | null
        }
        Update: {
          ese_min_percent?: number | null
          fail_counts_in_gpa?: boolean
          grace_per_course?: number | null
          grace_total?: number | null
          id?: never
          name?: string
          pass_percent?: number
          school_id?: number
          supp_max_point?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "eval_scheme_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      event: {
        Row: {
          academic_year_id: number | null
          class_id: number | null
          created_at: string
          created_by: number | null
          description: string | null
          end_date: string | null
          event_type: Database["public"]["Enums"]["event_type"]
          id: number
          remind_before_days: number
          school_id: number
          section_id: number | null
          start_date: string
          title: string
        }
        Insert: {
          academic_year_id?: number | null
          class_id?: number | null
          created_at?: string
          created_by?: number | null
          description?: string | null
          end_date?: string | null
          event_type?: Database["public"]["Enums"]["event_type"]
          id?: never
          remind_before_days?: number
          school_id?: number
          section_id?: number | null
          start_date: string
          title: string
        }
        Update: {
          academic_year_id?: number | null
          class_id?: number | null
          created_at?: string
          created_by?: number | null
          description?: string | null
          end_date?: string | null
          event_type?: Database["public"]["Enums"]["event_type"]
          id?: never
          remind_before_days?: number
          school_id?: number
          section_id?: number | null
          start_date?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_accommodation: {
        Row: {
          extra_minutes: number
          id: number
          note: string | null
          school_id: number
          scribe: boolean
          scribe_name: string | null
          session_id: number | null
          student_id: number
        }
        Insert: {
          extra_minutes?: number
          id?: never
          note?: string | null
          school_id?: number
          scribe?: boolean
          scribe_name?: string | null
          session_id?: number | null
          student_id: number
        }
        Update: {
          extra_minutes?: number
          id?: never
          note?: string | null
          school_id?: number
          scribe?: boolean
          scribe_name?: string | null
          session_id?: number | null
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_accommodation_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_accommodation_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_accommodation_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_admit_card: {
        Row: {
          created_at: string
          id: number
          school_id: number
          session_id: number
          student_id: number
          verify_token: string
        }
        Insert: {
          created_at?: string
          id?: never
          school_id?: number
          session_id: number
          student_id: number
          verify_token?: string
        }
        Update: {
          created_at?: string
          id?: never
          school_id?: number
          session_id?: number
          student_id?: number
          verify_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_admit_card_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_admit_card_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_admit_card_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_duty: {
        Row: {
          exam_date: string
          id: number
          role: string
          room_id: number
          school_id: number
          session_id: number
          staff_id: number
          starts_at: string
        }
        Insert: {
          exam_date: string
          id?: never
          role?: string
          room_id: number
          school_id?: number
          session_id: number
          staff_id: number
          starts_at: string
        }
        Update: {
          exam_date?: string
          id?: never
          role?: string
          room_id?: number
          school_id?: number
          session_id?: number
          staff_id?: number
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_duty_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "exam_room"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_duty_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_duty_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_duty_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_incident: {
        Row: {
          created_at: string
          decided_by: number | null
          decision: string | null
          description: string
          exam_date: string
          id: number
          penalty: string | null
          reported_by: number | null
          school_id: number
          session_id: number
          starts_at: string
          status: string
          student_id: number
        }
        Insert: {
          created_at?: string
          decided_by?: number | null
          decision?: string | null
          description: string
          exam_date: string
          id?: never
          penalty?: string | null
          reported_by?: number | null
          school_id?: number
          session_id: number
          starts_at: string
          status?: string
          student_id: number
        }
        Update: {
          created_at?: string
          decided_by?: number | null
          decision?: string | null
          description?: string
          exam_date?: string
          id?: never
          penalty?: string | null
          reported_by?: number | null
          school_id?: number
          session_id?: number
          starts_at?: string
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_incident_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_incident_reported_by_fkey"
            columns: ["reported_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_incident_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_incident_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_incident_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_paper: {
        Row: {
          class_id: number | null
          component: string
          ends_at: string
          exam_date: string
          id: number
          max_marks: number
          note: string | null
          optional_group: string | null
          school_id: number
          session_id: number
          source_paper_id: number | null
          starts_at: string
          subject_id: number
        }
        Insert: {
          class_id?: number | null
          component?: string
          ends_at: string
          exam_date: string
          id?: never
          max_marks: number
          note?: string | null
          optional_group?: string | null
          school_id?: number
          session_id: number
          source_paper_id?: number | null
          starts_at: string
          subject_id: number
        }
        Update: {
          class_id?: number | null
          component?: string
          ends_at?: string
          exam_date?: string
          id?: never
          max_marks?: number
          note?: string | null
          optional_group?: string | null
          school_id?: number
          session_id?: number
          source_paper_id?: number | null
          starts_at?: string
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_paper_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_source_paper_id_fkey"
            columns: ["source_paper_id"]
            isOneToOne: false
            referencedRelation: "exam_paper"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_rate: {
        Row: {
          amount: number
          kind: string
          school_id: number
          session_id: number | null
        }
        Insert: {
          amount: number
          kind: string
          school_id?: number
          session_id?: number | null
        }
        Update: {
          amount?: number
          kind?: string
          school_id?: number
          session_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_rate_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_rate_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_registration: {
        Row: {
          cancelled_at: string | null
          created_at: string
          id: number
          invoice_id: number | null
          registered_by: string | null
          school_id: number
          session_id: number
          student_id: number
        }
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          id?: never
          invoice_id?: number | null
          registered_by?: string | null
          school_id?: number
          session_id: number
          student_id: number
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          id?: never
          invoice_id?: number | null
          registered_by?: string | null
          school_id?: number
          session_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_registration_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_registration_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_registration_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_registration_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_remuneration_paid: {
        Row: {
          amount: number
          paid_on: string
          reference: string | null
          school_id: number
          session_id: number
          staff_id: number
        }
        Insert: {
          amount: number
          paid_on: string
          reference?: string | null
          school_id?: number
          session_id: number
          staff_id: number
        }
        Update: {
          amount?: number
          paid_on?: string
          reference?: string | null
          school_id?: number
          session_id?: number
          staff_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_remuneration_paid_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_remuneration_paid_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_remuneration_paid_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_room: {
        Row: {
          active: boolean
          benches_n: number | null
          capacity: number
          id: number
          name: string
          per_bench: number
          rows_n: number | null
          school_id: number
          sort: number
          special: boolean
        }
        Insert: {
          active?: boolean
          benches_n?: number | null
          capacity: number
          id?: never
          name: string
          per_bench?: number
          rows_n?: number | null
          school_id?: number
          sort?: number
          special?: boolean
        }
        Update: {
          active?: boolean
          benches_n?: number | null
          capacity?: number
          id?: never
          name?: string
          per_bench?: number
          rows_n?: number | null
          school_id?: number
          sort?: number
          special?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "exam_room_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_script: {
        Row: {
          code: string
          decoded_at: string | null
          evaluator_id: number | null
          id: number
          is_absent: boolean
          marked_at: string | null
          marks: number | null
          paper_id: number
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          code: string
          decoded_at?: string | null
          evaluator_id?: number | null
          id?: never
          is_absent?: boolean
          marked_at?: string | null
          marks?: number | null
          paper_id: number
          school_id: number
          status?: string
          student_id: number
        }
        Update: {
          code?: string
          decoded_at?: string | null
          evaluator_id?: number | null
          id?: never
          is_absent?: boolean
          marked_at?: string | null
          marks?: number | null
          paper_id?: number
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_script_evaluator_id_fkey"
            columns: ["evaluator_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_script_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "exam_paper"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_script_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_script_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_seat: {
        Row: {
          booklet_no: string | null
          exam_date: string
          extra_sheets: number | null
          id: number
          late: boolean
          present: boolean | null
          room_id: number
          school_id: number
          seat_label: string | null
          seat_no: number
          session_id: number
          starts_at: string
          student_id: number
        }
        Insert: {
          booklet_no?: string | null
          exam_date: string
          extra_sheets?: number | null
          id?: never
          late?: boolean
          present?: boolean | null
          room_id: number
          school_id: number
          seat_label?: string | null
          seat_no: number
          session_id: number
          starts_at: string
          student_id: number
        }
        Update: {
          booklet_no?: string | null
          exam_date?: string
          extra_sheets?: number | null
          id?: never
          late?: boolean
          present?: boolean | null
          room_id?: number
          school_id?: number
          seat_label?: string | null
          seat_no?: number
          session_id?: number
          starts_at?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_seat_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "exam_room"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_seat_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_seat_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_seat_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_session: {
        Row: {
          academic_year_id: number
          assessment_type_id: number
          created_at: string
          exam_fee: number | null
          fee_per_course: number | null
          for_semester_id: number | null
          id: number
          instructions: string | null
          kind: string
          name: string
          needs_registration: boolean
          paper_max: number
          published_at: string | null
          registration_closes: string | null
          school_id: number
          self_registration: boolean
          shortage_rule: string
          source_session_id: number | null
          term: number
          withhold_fee_dues: boolean
        }
        Insert: {
          academic_year_id: number
          assessment_type_id: number
          created_at?: string
          exam_fee?: number | null
          fee_per_course?: number | null
          for_semester_id?: number | null
          id?: never
          instructions?: string | null
          kind?: string
          name: string
          needs_registration?: boolean
          paper_max?: number
          published_at?: string | null
          registration_closes?: string | null
          school_id?: number
          self_registration?: boolean
          shortage_rule?: string
          source_session_id?: number | null
          term: number
          withhold_fee_dues?: boolean
        }
        Update: {
          academic_year_id?: number
          assessment_type_id?: number
          created_at?: string
          exam_fee?: number | null
          fee_per_course?: number | null
          for_semester_id?: number | null
          id?: never
          instructions?: string | null
          kind?: string
          name?: string
          needs_registration?: boolean
          paper_max?: number
          published_at?: string | null
          registration_closes?: string | null
          school_id?: number
          self_registration?: boolean
          shortage_rule?: string
          source_session_id?: number | null
          term?: number
          withhold_fee_dues?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "exam_session_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_session_assessment_type_id_fkey"
            columns: ["assessment_type_id"]
            isOneToOne: false
            referencedRelation: "assessment_type"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_session_for_semester_id_fkey"
            columns: ["for_semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_session_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_session_source_session_id_fkey"
            columns: ["source_session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_short_block: {
        Row: {
          school_id: number
          session_id: number
          student_id: number
        }
        Insert: {
          school_id: number
          session_id: number
          student_id: number
        }
        Update: {
          school_id?: number
          session_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_short_block_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_short_block_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_short_block_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_shortage_allow: {
        Row: {
          allowed_by: number | null
          created_at: string
          id: number
          reason: string
          school_id: number
          session_id: number
          student_id: number
        }
        Insert: {
          allowed_by?: number | null
          created_at?: string
          id?: never
          reason: string
          school_id?: number
          session_id: number
          student_id: number
        }
        Update: {
          allowed_by?: number | null
          created_at?: string
          id?: never
          reason?: string
          school_id?: number
          session_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_shortage_allow_allowed_by_fkey"
            columns: ["allowed_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_shortage_allow_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_shortage_allow_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_shortage_allow_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_concession_type: {
        Row: {
          active: boolean
          auto_rule: string | null
          created_at: string
          head_ids: number[] | null
          id: number
          kind: string
          name: string
          school_id: number
          value: number
        }
        Insert: {
          active?: boolean
          auto_rule?: string | null
          created_at?: string
          head_ids?: number[] | null
          id?: never
          kind: string
          name: string
          school_id?: number
          value: number
        }
        Update: {
          active?: boolean
          auto_rule?: string | null
          created_at?: string
          head_ids?: number[] | null
          id?: never
          kind?: string
          name?: string
          school_id?: number
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_concession_type_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_head: {
        Row: {
          charge: string
          created_at: string
          id: number
          is_active: boolean
          is_tuition: boolean
          name: string
          school_id: number
        }
        Insert: {
          charge?: string
          created_at?: string
          id?: never
          is_active?: boolean
          is_tuition?: boolean
          name: string
          school_id?: number
        }
        Update: {
          charge?: string
          created_at?: string
          id?: never
          is_active?: boolean
          is_tuition?: boolean
          name?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_head_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_instalment: {
        Row: {
          academic_year_id: number
          auto_raise: boolean
          created_at: string
          due_date: string
          id: number
          name: string
          raise_days_before: number
          raised_at: string | null
          school_id: number
          seq: number
          share_pct: number
        }
        Insert: {
          academic_year_id: number
          auto_raise?: boolean
          created_at?: string
          due_date: string
          id?: never
          name: string
          raise_days_before?: number
          raised_at?: string | null
          school_id?: number
          seq: number
          share_pct: number
        }
        Update: {
          academic_year_id?: number
          auto_raise?: boolean
          created_at?: string
          due_date?: string
          id?: never
          name?: string
          raise_days_before?: number
          raised_at?: string | null
          school_id?: number
          seq?: number
          share_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_instalment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_instalment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_invoice: {
        Row: {
          academic_year_id: number
          amount: number
          created_at: string
          created_by: number | null
          due_date: string
          id: number
          instalment_id: number | null
          paid_amount: number
          school_id: number
          section_id: number | null
          status: string
          student_id: number
          title: string
        }
        Insert: {
          academic_year_id: number
          amount: number
          created_at?: string
          created_by?: number | null
          due_date: string
          id?: never
          instalment_id?: number | null
          paid_amount?: number
          school_id?: number
          section_id?: number | null
          status?: string
          student_id: number
          title: string
        }
        Update: {
          academic_year_id?: number
          amount?: number
          created_at?: string
          created_by?: number | null
          due_date?: string
          id?: never
          instalment_id?: number | null
          paid_amount?: number
          school_id?: number
          section_id?: number | null
          status?: string
          student_id?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_invoice_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_instalment_id_fkey"
            columns: ["instalment_id"]
            isOneToOne: false
            referencedRelation: "fee_instalment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_invoice_line: {
        Row: {
          amount: number
          fee_head_id: number | null
          id: number
          invoice_id: number
          kind: string
          label: string | null
          school_id: number
          waive_reason: string | null
          waived: boolean
        }
        Insert: {
          amount: number
          fee_head_id?: number | null
          id?: never
          invoice_id: number
          kind?: string
          label?: string | null
          school_id?: number
          waive_reason?: string | null
          waived?: boolean
        }
        Update: {
          amount?: number
          fee_head_id?: number | null
          id?: never
          invoice_id?: number
          kind?: string
          label?: string | null
          school_id?: number
          waive_reason?: string | null
          waived?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "fee_invoice_line_fee_head_id_fkey"
            columns: ["fee_head_id"]
            isOneToOne: false
            referencedRelation: "fee_head"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_line_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_invoice_line_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_late_rule: {
        Row: {
          amount: number
          applies_from: string | null
          enabled: boolean
          grace_days: number
          kind: string
          max_amount: number | null
          school_id: number
          updated_at: string
        }
        Insert: {
          amount?: number
          applies_from?: string | null
          enabled?: boolean
          grace_days?: number
          kind?: string
          max_amount?: number | null
          school_id?: number
          updated_at?: string
        }
        Update: {
          amount?: number
          applies_from?: string | null
          enabled?: boolean
          grace_days?: number
          kind?: string
          max_amount?: number | null
          school_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_late_rule_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_letter_request: {
        Row: {
          academic_year_id: number
          addressed_to: string | null
          content: Json | null
          created_at: string
          decided_at: string | null
          decided_by: number | null
          id: number
          letter_no: string | null
          note: string | null
          office_note: string | null
          purpose: string
          requested_by: string | null
          requested_name: string | null
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          academic_year_id: number
          addressed_to?: string | null
          content?: Json | null
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          id?: never
          letter_no?: string | null
          note?: string | null
          office_note?: string | null
          purpose: string
          requested_by?: string | null
          requested_name?: string | null
          school_id?: number
          status?: string
          student_id: number
        }
        Update: {
          academic_year_id?: number
          addressed_to?: string | null
          content?: Json | null
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          id?: never
          letter_no?: string | null
          note?: string | null
          office_note?: string | null
          purpose?: string
          requested_by?: string | null
          requested_name?: string | null
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_letter_request_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_letter_request_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_letter_request_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_letter_request_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_payment: {
        Row: {
          amount: number
          created_at: string
          fin_voucher_id: number | null
          id: number
          invoice_id: number
          is_refund: boolean
          is_test: boolean
          mode: string
          note: string | null
          paid_on: string
          receipt_no: string
          received_by: number | null
          reference: string | null
          school_id: number
          student_id: number
        }
        Insert: {
          amount: number
          created_at?: string
          fin_voucher_id?: number | null
          id?: never
          invoice_id: number
          is_refund?: boolean
          is_test?: boolean
          mode: string
          note?: string | null
          paid_on?: string
          receipt_no: string
          received_by?: number | null
          reference?: string | null
          school_id?: number
          student_id: number
        }
        Update: {
          amount?: number
          created_at?: string
          fin_voucher_id?: number | null
          id?: never
          invoice_id?: number
          is_refund?: boolean
          is_test?: boolean
          mode?: string
          note?: string | null
          paid_on?: string
          receipt_no?: string
          received_by?: number | null
          reference?: string | null
          school_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_payment_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_payment_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_payment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_payment_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_structure: {
        Row: {
          academic_year_id: number
          amount: number
          class_id: number
          created_at: string
          fee_head_id: number
          id: number
          school_id: number
        }
        Insert: {
          academic_year_id: number
          amount?: number
          class_id: number
          created_at?: string
          fee_head_id: number
          id?: never
          school_id?: number
        }
        Update: {
          academic_year_id?: number
          amount?: number
          class_id?: number
          created_at?: string
          fee_head_id?: number
          id?: never
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_structure_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_fee_head_id_fkey"
            columns: ["fee_head_id"]
            isOneToOne: false
            referencedRelation: "fee_head"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          body: string
          created_at: string
          from_profile: string | null
          id: number
          related_announcement_id: number | null
          responded_by: number | null
          response: string | null
          school_id: number
          section_id: number
          status: Database["public"]["Enums"]["feedback_status"]
          student_id: number
          subject: string
        }
        Insert: {
          body: string
          created_at?: string
          from_profile?: string | null
          id?: never
          related_announcement_id?: number | null
          responded_by?: number | null
          response?: string | null
          school_id?: number
          section_id: number
          status?: Database["public"]["Enums"]["feedback_status"]
          student_id: number
          subject: string
        }
        Update: {
          body?: string
          created_at?: string
          from_profile?: string | null
          id?: never
          related_announcement_id?: number | null
          responded_by?: number | null
          response?: string | null
          school_id?: number
          section_id?: number
          status?: Database["public"]["Enums"]["feedback_status"]
          student_id?: number
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_from_profile_fkey"
            columns: ["from_profile"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_related_announcement_id_fkey"
            columns: ["related_announcement_id"]
            isOneToOne: false
            referencedRelation: "announcement"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_responded_by_fkey"
            columns: ["responded_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      file_deletion_plan: {
        Row: {
          delete_after: string
          file_id: number
          planned_at: string
          school_id: number
        }
        Insert: {
          delete_after: string
          file_id: number
          planned_at?: string
          school_id: number
        }
        Update: {
          delete_after?: string
          file_id?: number
          planned_at?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "file_deletion_plan_file_id_fkey"
            columns: ["file_id"]
            isOneToOne: true
            referencedRelation: "homework_file"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_deletion_plan_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      file_hold: {
        Row: {
          created_at: string
          created_by: number | null
          homework_id: number | null
          id: number
          reason: string
          school_id: number
          student_id: number | null
        }
        Insert: {
          created_at?: string
          created_by?: number | null
          homework_id?: number | null
          id?: never
          reason?: string
          school_id: number
          student_id?: number | null
        }
        Update: {
          created_at?: string
          created_by?: number | null
          homework_id?: number | null
          id?: never
          reason?: string
          school_id?: number
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "file_hold_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_hold_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homework"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_hold_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_hold_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      file_policy: {
        Row: {
          keep_copy_after_check: boolean
          kinds: Json
          max_files: number
          school_id: number
          storage: string
          student_files: boolean
          student_storage: string | null
          teacher_files: boolean
          updated_at: string
          updated_by: number | null
        }
        Insert: {
          keep_copy_after_check?: boolean
          kinds?: Json
          max_files?: number
          school_id: number
          storage?: string
          student_files?: boolean
          student_storage?: string | null
          teacher_files?: boolean
          updated_at?: string
          updated_by?: number | null
        }
        Update: {
          keep_copy_after_check?: boolean
          kinds?: Json
          max_files?: number
          school_id?: number
          storage?: string
          student_files?: boolean
          student_storage?: string | null
          teacher_files?: boolean
          updated_at?: string
          updated_by?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "file_policy_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_policy_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      file_retention: {
        Row: {
          school_id: number
          student_days: number
          student_mode: string
          teacher_days: number
          teacher_mode: string
          updated_at: string
          updated_by: number | null
        }
        Insert: {
          school_id: number
          student_days?: number
          student_mode?: string
          teacher_days?: number
          teacher_mode?: string
          updated_at?: string
          updated_by?: number | null
        }
        Update: {
          school_id?: number
          student_days?: number
          student_mode?: string
          teacher_days?: number
          teacher_mode?: string
          updated_at?: string
          updated_by?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "file_retention_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_retention_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      form: {
        Row: {
          academic_year_id: number | null
          anonymous: boolean
          closes_at: string | null
          created_at: string
          created_by: number | null
          description: string | null
          done_message: string | null
          editable: boolean
          id: number
          opens_at: string
          published: boolean
          school_id: number
          section_ids: number[]
          staff_roles: string[]
          staff_titles: number[]
          title: string
          to_guardians: boolean
          to_staff: boolean
          to_students: boolean
        }
        Insert: {
          academic_year_id?: number | null
          anonymous?: boolean
          closes_at?: string | null
          created_at?: string
          created_by?: number | null
          description?: string | null
          done_message?: string | null
          editable?: boolean
          id?: never
          opens_at?: string
          published?: boolean
          school_id?: number
          section_ids?: number[]
          staff_roles?: string[]
          staff_titles?: number[]
          title: string
          to_guardians?: boolean
          to_staff?: boolean
          to_students?: boolean
        }
        Update: {
          academic_year_id?: number | null
          anonymous?: boolean
          closes_at?: string | null
          created_at?: string
          created_by?: number | null
          description?: string | null
          done_message?: string | null
          editable?: boolean
          id?: never
          opens_at?: string
          published?: boolean
          school_id?: number
          section_ids?: number[]
          staff_roles?: string[]
          staff_titles?: number[]
          title?: string
          to_guardians?: boolean
          to_staff?: boolean
          to_students?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "form_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      form_question: {
        Row: {
          config: Json
          form_id: number
          hint: string | null
          id: number
          image_url: string | null
          kind: string
          options: Json
          prompt: string
          required: boolean
          school_id: number
          section_note: string | null
          section_title: string | null
          seq: number
        }
        Insert: {
          config?: Json
          form_id: number
          hint?: string | null
          id?: never
          image_url?: string | null
          kind: string
          options?: Json
          prompt: string
          required?: boolean
          school_id: number
          section_note?: string | null
          section_title?: string | null
          seq: number
        }
        Update: {
          config?: Json
          form_id?: number
          hint?: string | null
          id?: never
          image_url?: string | null
          kind?: string
          options?: Json
          prompt?: string
          required?: boolean
          school_id?: number
          section_note?: string | null
          section_title?: string | null
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "form_question_form_id_fkey"
            columns: ["form_id"]
            isOneToOne: false
            referencedRelation: "form"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_question_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      form_response: {
        Row: {
          answers: Json
          form_id: number
          id: number
          role: string
          school_id: number
          section_id: number | null
          student_id: number | null
          submitted_at: string
          updated_at: string
          user_id: string
        }
        Insert: {
          answers?: Json
          form_id: number
          id?: never
          role: string
          school_id: number
          section_id?: number | null
          student_id?: number | null
          submitted_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          answers?: Json
          form_id?: number
          id?: never
          role?: string
          school_id?: number
          section_id?: number | null
          student_id?: number | null
          submitted_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "form_response_form_id_fkey"
            columns: ["form_id"]
            isOneToOne: false
            referencedRelation: "form"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_response_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_response_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_response_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      gate_pass: {
        Row: {
          created_at: string
          decided_by: number | null
          decision_note: string | null
          id: number
          leave_at: string
          left_at: string | null
          pickup_name: string
          pickup_phone: string | null
          pickup_relation: string | null
          reason: string
          requested_by: string
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          created_at?: string
          decided_by?: number | null
          decision_note?: string | null
          id?: never
          leave_at: string
          left_at?: string | null
          pickup_name: string
          pickup_phone?: string | null
          pickup_relation?: string | null
          reason: string
          requested_by?: string
          school_id?: number
          status?: string
          student_id: number
        }
        Update: {
          created_at?: string
          decided_by?: number | null
          decision_note?: string | null
          id?: never
          leave_at?: string
          left_at?: string | null
          pickup_name?: string
          pickup_phone?: string | null
          pickup_relation?: string | null
          reason?: string
          requested_by?: string
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "gate_pass_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gate_pass_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gate_pass_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      gate_scan_log: {
        Row: {
          at: string
          id: number
          result: string
          scanned_by: number | null
          school_id: number
          student_id: number | null
        }
        Insert: {
          at?: string
          id?: never
          result: string
          scanned_by?: number | null
          school_id: number
          student_id?: number | null
        }
        Update: {
          at?: string
          id?: never
          result?: string
          scanned_by?: number | null
          school_id?: number
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "gate_scan_log_scanned_by_fkey"
            columns: ["scanned_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gate_scan_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gate_scan_log_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      geo_zone: {
        Row: {
          active: boolean
          created_at: string
          id: number
          lat: number
          lng: number
          name: string
          radius_m: number
          school_id: number
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: never
          lat: number
          lng: number
          name: string
          radius_m: number
          school_id?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: never
          lat?: number
          lng?: number
          name?: string
          radius_m?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "geo_zone_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      guardian: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: number
          phone: string | null
          relation: string | null
          school_id: number
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name: string
          id?: never
          phone?: string | null
          relation?: string | null
          school_id?: number
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: never
          phone?: string | null
          relation?: string | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "guardian_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      guardian_student: {
        Row: {
          guardian_id: number
          is_primary: boolean
          school_id: number
          student_id: number
        }
        Insert: {
          guardian_id: number
          is_primary?: boolean
          school_id?: number
          student_id: number
        }
        Update: {
          guardian_id?: number
          is_primary?: boolean
          school_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "guardian_student_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "guardian"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guardian_student_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guardian_student_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      health_visit: {
        Row: {
          action_taken: string | null
          complaint: string
          id: number
          recorded_by: number | null
          school_id: number
          sent_home: boolean
          student_id: number
          tell_parent: boolean
          visited_at: string
        }
        Insert: {
          action_taken?: string | null
          complaint: string
          id?: never
          recorded_by?: number | null
          school_id?: number
          sent_home?: boolean
          student_id: number
          tell_parent?: boolean
          visited_at?: string
        }
        Update: {
          action_taken?: string | null
          complaint?: string
          id?: never
          recorded_by?: number | null
          school_id?: number
          sent_home?: boolean
          student_id?: number
          tell_parent?: boolean
          visited_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_visit_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_visit_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_visit_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      homework: {
        Row: {
          academic_year_id: number
          created_at: string
          created_by: number
          due_date: string
          id: number
          instructions: string
          link_url: string | null
          max_marks: number | null
          school_id: number
          section_id: number
          subject_id: number
          title: string
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          created_by: number
          due_date: string
          id?: never
          instructions?: string
          link_url?: string | null
          max_marks?: number | null
          school_id?: number
          section_id: number
          subject_id: number
          title: string
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          created_by?: number
          due_date?: string
          id?: never
          instructions?: string
          link_url?: string | null
          max_marks?: number | null
          school_id?: number
          section_id?: number
          subject_id?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      homework_file: {
        Row: {
          checksum: string | null
          copy_key: string | null
          copy_ref: string | null
          created_at: string
          declared_size: number
          folder_ref: string | null
          homework_id: number
          id: number
          kind: string
          mime: string
          missing_at: string | null
          name: string
          owner_user: string | null
          provider: string
          ready_at: string | null
          ref: string | null
          school_id: number
          size: number | null
          status: string
          student_id: number | null
          uploaded_by: string
        }
        Insert: {
          checksum?: string | null
          copy_key?: string | null
          copy_ref?: string | null
          created_at?: string
          declared_size: number
          folder_ref?: string | null
          homework_id: number
          id?: never
          kind: string
          mime: string
          missing_at?: string | null
          name: string
          owner_user?: string | null
          provider: string
          ready_at?: string | null
          ref?: string | null
          school_id: number
          size?: number | null
          status?: string
          student_id?: number | null
          uploaded_by: string
        }
        Update: {
          checksum?: string | null
          copy_key?: string | null
          copy_ref?: string | null
          created_at?: string
          declared_size?: number
          folder_ref?: string | null
          homework_id?: number
          id?: never
          kind?: string
          mime?: string
          missing_at?: string | null
          name?: string
          owner_user?: string | null
          provider?: string
          ready_at?: string | null
          ref?: string | null
          school_id?: number
          size?: number | null
          status?: string
          student_id?: number | null
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_file_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homework"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_file_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_file_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      homework_file_removed: {
        Row: {
          homework_id: number
          id: number
          kind: string
          name: string
          reason: string
          removed_at: string
          school_id: number
          size: number | null
          student_id: number | null
        }
        Insert: {
          homework_id: number
          id: number
          kind: string
          name: string
          reason?: string
          removed_at?: string
          school_id: number
          size?: number | null
          student_id?: number | null
        }
        Update: {
          homework_id?: number
          id?: number
          kind?: string
          name?: string
          reason?: string
          removed_at?: string
          school_id?: number
          size?: number | null
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "homework_file_removed_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homework"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_file_removed_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_file_removed_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      homework_submission: {
        Row: {
          checked_at: string | null
          checked_by: number | null
          homework_id: number
          id: number
          is_late: boolean
          link_url: string | null
          marks: number | null
          note: string | null
          remark: string | null
          school_id: number
          student_id: number
          submitted_at: string
        }
        Insert: {
          checked_at?: string | null
          checked_by?: number | null
          homework_id: number
          id?: never
          is_late?: boolean
          link_url?: string | null
          marks?: number | null
          note?: string | null
          remark?: string | null
          school_id?: number
          student_id: number
          submitted_at?: string
        }
        Update: {
          checked_at?: string | null
          checked_by?: number | null
          homework_id?: number
          id?: never
          is_late?: boolean
          link_url?: string | null
          marks?: number | null
          note?: string | null
          remark?: string | null
          school_id?: number
          student_id?: number
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_submission_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_submission_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homework"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_submission_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_submission_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel: {
        Row: {
          id: number
          kind: string
          name: string
          school_id: number
          warden: string | null
          warden_staff_id: number | null
        }
        Insert: {
          id?: never
          kind?: string
          name: string
          school_id?: number
          warden?: string | null
          warden_staff_id?: number | null
        }
        Update: {
          id?: never
          kind?: string
          name?: string
          school_id?: number
          warden?: string | null
          warden_staff_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "hostel_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_warden_staff_id_fkey"
            columns: ["warden_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_allocation: {
        Row: {
          bed_no: number
          from_date: string
          id: number
          room_id: number
          school_id: number
          student_id: number
          to_date: string | null
        }
        Insert: {
          bed_no: number
          from_date?: string
          id?: never
          room_id: number
          school_id?: number
          student_id: number
          to_date?: string | null
        }
        Update: {
          bed_no?: number
          from_date?: string
          id?: never
          room_id?: number
          school_id?: number
          student_id?: number
          to_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hostel_allocation_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "hostel_room"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_allocation_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_allocation_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_pass: {
        Row: {
          back_by: string
          created_at: string
          decided_by: number | null
          decision_note: string | null
          hostel_id: number
          id: number
          kind: string
          left_at: string | null
          out_at: string
          reason: string
          requested_by: string | null
          returned_at: string | null
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          back_by: string
          created_at?: string
          decided_by?: number | null
          decision_note?: string | null
          hostel_id: number
          id?: never
          kind: string
          left_at?: string | null
          out_at: string
          reason: string
          requested_by?: string | null
          returned_at?: string | null
          school_id?: number
          status?: string
          student_id: number
        }
        Update: {
          back_by?: string
          created_at?: string
          decided_by?: number | null
          decision_note?: string | null
          hostel_id?: number
          id?: never
          kind?: string
          left_at?: string | null
          out_at?: string
          reason?: string
          requested_by?: string | null
          returned_at?: string | null
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "hostel_pass_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_pass_hostel_id_fkey"
            columns: ["hostel_id"]
            isOneToOne: false
            referencedRelation: "hostel"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_pass_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_pass_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_roll: {
        Row: {
          hostel_id: number
          marked_at: string
          marked_by: number | null
          on_date: string
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          hostel_id: number
          marked_at?: string
          marked_by?: number | null
          on_date: string
          school_id?: number
          status: string
          student_id: number
        }
        Update: {
          hostel_id?: number
          marked_at?: string
          marked_by?: number | null
          on_date?: string
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "hostel_roll_hostel_id_fkey"
            columns: ["hostel_id"]
            isOneToOne: false
            referencedRelation: "hostel"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_roll_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_roll_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_roll_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_room: {
        Row: {
          beds: number
          hostel_id: number
          id: number
          name: string
          school_id: number
        }
        Insert: {
          beds: number
          hostel_id: number
          id?: never
          name: string
          school_id?: number
        }
        Update: {
          beds?: number
          hostel_id?: number
          id?: never
          name?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "hostel_room_hostel_id_fkey"
            columns: ["hostel_id"]
            isOneToOne: false
            referencedRelation: "hostel"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hostel_room_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      hpc_input: {
        Row: {
          academic_year_id: number
          competency: string
          created_at: string
          id: number
          note: string | null
          rating: number | null
          school_id: number
          source: Database["public"]["Enums"]["hpc_source"]
          student_id: number
          submitted_by: string | null
        }
        Insert: {
          academic_year_id: number
          competency: string
          created_at?: string
          id?: never
          note?: string | null
          rating?: number | null
          school_id?: number
          source: Database["public"]["Enums"]["hpc_source"]
          student_id: number
          submitted_by?: string | null
        }
        Update: {
          academic_year_id?: number
          competency?: string
          created_at?: string
          id?: never
          note?: string | null
          rating?: number | null
          school_id?: number
          source?: Database["public"]["Enums"]["hpc_source"]
          student_id?: number
          submitted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hpc_input_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hpc_input_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hpc_input_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hpc_input_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      id_card: {
        Row: {
          academic_year_id: number
          id: number
          issued_at: string
          prints: number
          revoke_reason: string | null
          revoked_at: string | null
          school_id: number
          status: string
          student_id: number
          verify_token: string
        }
        Insert: {
          academic_year_id: number
          id?: never
          issued_at?: string
          prints?: number
          revoke_reason?: string | null
          revoked_at?: string | null
          school_id?: number
          status?: string
          student_id: number
          verify_token?: string
        }
        Update: {
          academic_year_id?: number
          id?: never
          issued_at?: string
          prints?: number
          revoke_reason?: string | null
          revoked_at?: string | null
          school_id?: number
          status?: string
          student_id?: number
          verify_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "id_card_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "id_card_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "id_card_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_item: {
        Row: {
          category: string | null
          id: number
          min_stock: number
          name: string
          school_id: number
          stock: number
          unit: string
        }
        Insert: {
          category?: string | null
          id?: never
          min_stock?: number
          name: string
          school_id?: number
          stock?: number
          unit?: string
        }
        Update: {
          category?: string | null
          id?: never
          min_stock?: number
          name?: string
          school_id?: number
          stock?: number
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_item_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_move: {
        Row: {
          at: string
          by_staff: number | null
          id: number
          item_id: number
          kind: string
          note: string | null
          person: string | null
          qty: number
          school_id: number
        }
        Insert: {
          at?: string
          by_staff?: number | null
          id?: never
          item_id: number
          kind: string
          note?: string | null
          person?: string | null
          qty: number
          school_id?: number
        }
        Update: {
          at?: string
          by_staff?: number | null
          id?: never
          item_id?: number
          kind?: string
          note?: string | null
          person?: string | null
          qty?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "inventory_move_by_staff_fkey"
            columns: ["by_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_move_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_item"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_move_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_application: {
        Row: {
          academic_year_id: number
          applied_by: string | null
          created_at: string
          decided_at: string | null
          decided_by: number | null
          decision_note: string | null
          file_key: string | null
          from_date: string
          id: number
          kind: string
          reason: string
          school_id: number
          section_id: number
          status: Database["public"]["Enums"]["leave_status"]
          student_id: number
          to_date: string
        }
        Insert: {
          academic_year_id: number
          applied_by?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          file_key?: string | null
          from_date: string
          id?: never
          kind?: string
          reason: string
          school_id?: number
          section_id: number
          status?: Database["public"]["Enums"]["leave_status"]
          student_id: number
          to_date: string
        }
        Update: {
          academic_year_id?: number
          applied_by?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          file_key?: string | null
          from_date?: string
          id?: never
          kind?: string
          reason?: string
          school_id?: number
          section_id?: number
          status?: Database["public"]["Enums"]["leave_status"]
          student_id?: number
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "leave_application_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_application_applied_by_fkey"
            columns: ["applied_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_application_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_application_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_application_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_application_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_log: {
        Row: {
          academic_year_id: number
          component: string | null
          created_at: string
          id: number
          on_date: string
          period: number | null
          school_id: number
          section_id: number | null
          staff_id: number | null
          subject_id: number
          summary: string | null
          topic_ids: number[]
          updated_at: string
        }
        Insert: {
          academic_year_id: number
          component?: string | null
          created_at?: string
          id?: never
          on_date: string
          period?: number | null
          school_id?: number
          section_id?: number | null
          staff_id?: number | null
          subject_id: number
          summary?: string | null
          topic_ids?: number[]
          updated_at?: string
        }
        Update: {
          academic_year_id?: number
          component?: string | null
          created_at?: string
          id?: never
          on_date?: string
          period?: number | null
          school_id?: number
          section_id?: number | null
          staff_id?: number | null
          subject_id?: number
          summary?: string | null
          topic_ids?: number[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_log_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_log_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_log_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_log_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_material: {
        Row: {
          created_at: string
          file_key: string | null
          id: number
          lesson_id: number
          pinned: boolean
          school_id: number
          title: string
          url: string | null
        }
        Insert: {
          created_at?: string
          file_key?: string | null
          id?: never
          lesson_id: number
          pinned?: boolean
          school_id?: number
          title: string
          url?: string | null
        }
        Update: {
          created_at?: string
          file_key?: string | null
          id?: never
          lesson_id?: number
          pinned?: boolean
          school_id?: number
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lesson_material_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lesson_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_material_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      library_book: {
        Row: {
          accession_no: string
          added_by: number | null
          author: string
          category: string
          copies_total: number
          created_at: string
          id: number
          is_active: boolean
          isbn: string | null
          language: string | null
          publisher: string | null
          school_id: number
          shelf: string | null
          title: string
        }
        Insert: {
          accession_no: string
          added_by?: number | null
          author: string
          category: string
          copies_total?: number
          created_at?: string
          id?: never
          is_active?: boolean
          isbn?: string | null
          language?: string | null
          publisher?: string | null
          school_id?: number
          shelf?: string | null
          title: string
        }
        Update: {
          accession_no?: string
          added_by?: number | null
          author?: string
          category?: string
          copies_total?: number
          created_at?: string
          id?: never
          is_active?: boolean
          isbn?: string | null
          language?: string | null
          publisher?: string | null
          school_id?: number
          shelf?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_book_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_book_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      library_hold: {
        Row: {
          book_id: number
          created_at: string
          id: number
          ready_at: string | null
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          book_id: number
          created_at?: string
          id?: never
          ready_at?: string | null
          school_id?: number
          status?: string
          student_id: number
        }
        Update: {
          book_id?: number
          created_at?: string
          id?: never
          ready_at?: string | null
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_hold_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "library_book"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_hold_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "library_book_stock"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_hold_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_hold_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      library_issue: {
        Row: {
          book_id: number
          created_at: string
          due_on: string
          fine_amount: number
          fine_paid: boolean
          id: number
          issued_by: number | null
          issued_on: string
          note: string | null
          returned_on: string | null
          returned_to: number | null
          school_id: number
          staff_id: number | null
          student_id: number | null
        }
        Insert: {
          book_id: number
          created_at?: string
          due_on: string
          fine_amount?: number
          fine_paid?: boolean
          id?: never
          issued_by?: number | null
          issued_on: string
          note?: string | null
          returned_on?: string | null
          returned_to?: number | null
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
        }
        Update: {
          book_id?: number
          created_at?: string
          due_on?: string
          fine_amount?: number
          fine_paid?: boolean
          id?: never
          issued_by?: number | null
          issued_on?: string
          note?: string | null
          returned_on?: string | null
          returned_to?: number | null
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "library_issue_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "library_book"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_issue_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "library_book_stock"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_issue_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_issue_returned_to_fkey"
            columns: ["returned_to"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_issue_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_issue_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_issue_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      library_link: {
        Row: {
          created_at: string
          id: number
          kind: string
          note: string | null
          school_id: number
          title: string
          url: string
        }
        Insert: {
          created_at?: string
          id?: never
          kind: string
          note?: string | null
          school_id?: number
          title: string
          url: string
        }
        Update: {
          created_at?: string
          id?: never
          kind?: string
          note?: string | null
          school_id?: number
          title?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_link_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      library_setting: {
        Row: {
          fine_per_day: number
          id: number
          loan_days_staff: number
          loan_days_student: number
          max_books_staff: number
          max_books_student: number
          school_id: number
          updated_at: string
        }
        Insert: {
          fine_per_day?: number
          id?: number
          loan_days_staff?: number
          loan_days_student?: number
          max_books_staff?: number
          max_books_student?: number
          school_id?: number
          updated_at?: string
        }
        Update: {
          fine_per_day?: number
          id?: number
          loan_days_staff?: number
          loan_days_student?: number
          max_books_staff?: number
          max_books_student?: number
          school_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_setting_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      mark: {
        Row: {
          assessment_id: number
          created_at: string
          entered_by: number | null
          grade: string | null
          id: number
          is_absent: boolean
          is_exempt: boolean
          marks_obtained: number | null
          remark: string | null
          school_id: number
          student_id: number
          updated_at: string
        }
        Insert: {
          assessment_id: number
          created_at?: string
          entered_by?: number | null
          grade?: string | null
          id?: never
          is_absent?: boolean
          is_exempt?: boolean
          marks_obtained?: number | null
          remark?: string | null
          school_id?: number
          student_id: number
          updated_at?: string
        }
        Update: {
          assessment_id?: number
          created_at?: string
          entered_by?: number | null
          grade?: string | null
          id?: never
          is_absent?: boolean
          is_exempt?: boolean
          marks_obtained?: number | null
          remark?: string | null
          school_id?: number
          student_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mark_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "assessment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "v_mark_detail"
            referencedColumns: ["assessment_id"]
          },
          {
            foreignKeyName: "mark_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "v_student_subject_trend"
            referencedColumns: ["assessment_id"]
          },
          {
            foreignKeyName: "mark_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      medicine_dose: {
        Row: {
          due_at: string
          due_on: string
          given_at: string
          given_by: number | null
          id: number
          medicine_id: number
          note: string | null
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          due_at: string
          due_on: string
          given_at?: string
          given_by?: number | null
          id?: never
          medicine_id: number
          note?: string | null
          school_id?: number
          status: string
          student_id: number
        }
        Update: {
          due_at?: string
          due_on?: string
          given_at?: string
          given_by?: number | null
          id?: never
          medicine_id?: number
          note?: string | null
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "medicine_dose_given_by_fkey"
            columns: ["given_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medicine_dose_medicine_id_fkey"
            columns: ["medicine_id"]
            isOneToOne: false
            referencedRelation: "student_medicine"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medicine_dose_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medicine_dose_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      mentee_note: {
        Row: {
          created_at: string
          id: number
          note: string
          school_id: number
          staff_id: number
          student_id: number
        }
        Insert: {
          created_at?: string
          id?: never
          note: string
          school_id?: number
          staff_id: number
          student_id: number
        }
        Update: {
          created_at?: string
          id?: never
          note?: string
          school_id?: number
          staff_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "mentee_note_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentee_note_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentee_note_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      meritto_intake: {
        Row: {
          address: string | null
          application_no: string | null
          campus: string | null
          category: string | null
          child_name: string | null
          class_id: number | null
          created_at: string
          dob: string | null
          duplicate_enquiry: number | null
          email: string | null
          enquiry_id: number | null
          event: string | null
          external_id: string
          fee_amount: number | null
          gender: string | null
          guardian_name: string | null
          id: number
          lead_id: string | null
          pay_date: string | null
          pay_ref: string | null
          phone: string | null
          problems: string[]
          programme: string | null
          raw: Json | null
          reject_reason: string | null
          school_id: number
          source_text: string | null
          status: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          application_no?: string | null
          campus?: string | null
          category?: string | null
          child_name?: string | null
          class_id?: number | null
          created_at?: string
          dob?: string | null
          duplicate_enquiry?: number | null
          email?: string | null
          enquiry_id?: number | null
          event?: string | null
          external_id: string
          fee_amount?: number | null
          gender?: string | null
          guardian_name?: string | null
          id?: never
          lead_id?: string | null
          pay_date?: string | null
          pay_ref?: string | null
          phone?: string | null
          problems?: string[]
          programme?: string | null
          raw?: Json | null
          reject_reason?: string | null
          school_id?: number
          source_text?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          application_no?: string | null
          campus?: string | null
          category?: string | null
          child_name?: string | null
          class_id?: number | null
          created_at?: string
          dob?: string | null
          duplicate_enquiry?: number | null
          email?: string | null
          enquiry_id?: number | null
          event?: string | null
          external_id?: string
          fee_amount?: number | null
          gender?: string | null
          guardian_name?: string | null
          id?: never
          lead_id?: string | null
          pay_date?: string | null
          pay_ref?: string | null
          phone?: string | null
          problems?: string[]
          programme?: string | null
          raw?: Json | null
          reject_reason?: string | null
          school_id?: number
          source_text?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meritto_intake_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meritto_intake_duplicate_enquiry_fkey"
            columns: ["duplicate_enquiry"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meritto_intake_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meritto_intake_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      meritto_log: {
        Row: {
          detail: string | null
          event: string | null
          external_id: string | null
          id: number
          intake_id: number | null
          outcome: string
          payload: Json | null
          received_at: string
          school_id: number
        }
        Insert: {
          detail?: string | null
          event?: string | null
          external_id?: string | null
          id?: never
          intake_id?: number | null
          outcome: string
          payload?: Json | null
          received_at?: string
          school_id: number
        }
        Update: {
          detail?: string | null
          event?: string | null
          external_id?: string | null
          id?: never
          intake_id?: number | null
          outcome?: string
          payload?: Json | null
          received_at?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "meritto_log_intake_id_fkey"
            columns: ["intake_id"]
            isOneToOne: false
            referencedRelation: "meritto_intake"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meritto_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      meritto_setting: {
        Row: {
          auto_accept: boolean
          confirmed_events: string[]
          confirmed_values: string[]
          course_map: Json
          enabled: boolean
          events: string[]
          header_hash: string | null
          header_name: string | null
          mapping: Json
          school_id: number
          token_hash: string | null
          token_hint: string | null
          updated_at: string
        }
        Insert: {
          auto_accept?: boolean
          confirmed_events?: string[]
          confirmed_values?: string[]
          course_map?: Json
          enabled?: boolean
          events?: string[]
          header_hash?: string | null
          header_name?: string | null
          mapping?: Json
          school_id?: number
          token_hash?: string | null
          token_hint?: string | null
          updated_at?: string
        }
        Update: {
          auto_accept?: boolean
          confirmed_events?: string[]
          confirmed_values?: string[]
          course_map?: Json
          enabled?: boolean
          events?: string[]
          header_hash?: string | null
          header_name?: string | null
          mapping?: Json
          school_id?: number
          token_hash?: string | null
          token_hint?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meritto_setting_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_report: {
        Row: {
          academic_year_id: number
          emailed_at: string | null
          generated_at: string
          id: number
          month: string
          pdf_path: string | null
          school_id: number
          section_id: number
          student_id: number
          summary: Json | null
        }
        Insert: {
          academic_year_id: number
          emailed_at?: string | null
          generated_at?: string
          id?: never
          month: string
          pdf_path?: string | null
          school_id?: number
          section_id: number
          student_id: number
          summary?: Json | null
        }
        Update: {
          academic_year_id?: number
          emailed_at?: string | null
          generated_at?: string
          id?: never
          month?: string
          pdf_path?: string | null
          school_id?: number
          section_id?: number
          student_id?: number
          summary?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "monthly_report_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_report_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_report_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_report_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      ms_drive_connection: {
        Row: {
          broken_reason: string | null
          connected_at: string
          connected_by: string | null
          ms_email: string
          root_folder_id: string
          school_id: number
          secret_id: string
          status: string
        }
        Insert: {
          broken_reason?: string | null
          connected_at?: string
          connected_by?: string | null
          ms_email: string
          root_folder_id: string
          school_id: number
          secret_id: string
          status?: string
        }
        Update: {
          broken_reason?: string | null
          connected_at?: string
          connected_by?: string | null
          ms_email?: string
          root_folder_id?: string
          school_id?: number
          secret_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ms_drive_connection_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      ms_drive_folder: {
        Row: {
          folder_id: string
          path: string
          school_id: number
        }
        Insert: {
          folder_id: string
          path: string
          school_id: number
        }
        Update: {
          folder_id?: string
          path?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "ms_drive_folder_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      notification: {
        Row: {
          body: string
          created_at: string
          dedupe_key: string
          digest_pending: boolean
          enquiry_id: number | null
          event_key: string
          guardian_id: number | null
          id: number
          link: string | null
          read_at: string | null
          school_id: number
          staff_id: number | null
          student_id: number | null
          title: string
        }
        Insert: {
          body: string
          created_at?: string
          dedupe_key: string
          digest_pending?: boolean
          enquiry_id?: number | null
          event_key: string
          guardian_id?: number | null
          id?: never
          link?: string | null
          read_at?: string | null
          school_id: number
          staff_id?: number | null
          student_id?: number | null
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          dedupe_key?: string
          digest_pending?: boolean
          enquiry_id?: number | null
          event_key?: string
          guardian_id?: number | null
          id?: never
          link?: string | null
          read_at?: string | null
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "guardian"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_delivery: {
        Row: {
          attempts: number
          body: string
          channel: string
          created_at: string
          dedupe_key: string | null
          external_id: string | null
          id: number
          last_error: string | null
          next_attempt_at: string
          notification_id: number
          priority: number
          provider: string
          provider_ref: string | null
          school_id: number
          sent_at: string | null
          status: string
          subject: string | null
          taken_at: string | null
          to_address: string | null
        }
        Insert: {
          attempts?: number
          body: string
          channel: string
          created_at?: string
          dedupe_key?: string | null
          external_id?: string | null
          id?: never
          last_error?: string | null
          next_attempt_at?: string
          notification_id: number
          priority?: number
          provider: string
          provider_ref?: string | null
          school_id: number
          sent_at?: string | null
          status?: string
          subject?: string | null
          taken_at?: string | null
          to_address?: string | null
        }
        Update: {
          attempts?: number
          body?: string
          channel?: string
          created_at?: string
          dedupe_key?: string | null
          external_id?: string | null
          id?: never
          last_error?: string | null
          next_attempt_at?: string
          notification_id?: number
          priority?: number
          provider?: string
          provider_ref?: string | null
          school_id?: number
          sent_at?: string | null
          status?: string
          subject?: string | null
          taken_at?: string | null
          to_address?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_delivery_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notification"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_delivery_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_event_channel: {
        Row: {
          channel: string
          enabled: boolean
          event_key: string
          school_id: number
        }
        Insert: {
          channel: string
          enabled: boolean
          event_key: string
          school_id?: number
        }
        Update: {
          channel?: string
          enabled?: boolean
          event_key?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "notification_event_channel_event_key_fkey"
            columns: ["event_key"]
            isOneToOne: false
            referencedRelation: "notification_event_type"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "notification_event_channel_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_event_type: {
        Row: {
          channels: string[]
          key: string
          label: string
          sort: number
          urgent: boolean
        }
        Insert: {
          channels?: string[]
          key: string
          label: string
          sort?: number
          urgent?: boolean
        }
        Update: {
          channels?: string[]
          key?: string
          label?: string
          sort?: number
          urgent?: boolean
        }
        Relationships: []
      }
      notification_outbox: {
        Row: {
          attempts: number
          created_at: string
          cursor_id: number | null
          error: string | null
          event_key: string
          id: number
          not_before: string
          payload: Json
          processed_at: string | null
          ref_id: number
          school_id: number
          sent: number | null
        }
        Insert: {
          attempts?: number
          created_at?: string
          cursor_id?: number | null
          error?: string | null
          event_key: string
          id?: never
          not_before?: string
          payload?: Json
          processed_at?: string | null
          ref_id: number
          school_id: number
          sent?: number | null
        }
        Update: {
          attempts?: number
          created_at?: string
          cursor_id?: number | null
          error?: string | null
          event_key?: string
          id?: never
          not_before?: string
          payload?: Json
          processed_at?: string | null
          ref_id?: number
          school_id?: number
          sent?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_outbox_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_pref: {
        Row: {
          event_key: string
          guardian_id: number | null
          id: number
          mode: string
          school_id: number
          staff_id: number | null
          student_id: number | null
          updated_at: string
        }
        Insert: {
          event_key: string
          guardian_id?: number | null
          id?: never
          mode: string
          school_id: number
          staff_id?: number | null
          student_id?: number | null
          updated_at?: string
        }
        Update: {
          event_key?: string
          guardian_id?: number | null
          id?: never
          mode?: string
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_pref_event_key_fkey"
            columns: ["event_key"]
            isOneToOne: false
            referencedRelation: "notification_event_type"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "notification_pref_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "guardian"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_pref_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_pref_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_pref_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_setting: {
        Row: {
          channel: string
          config: Json
          daily_limit: number | null
          provider: string
          school_id: number
          secret_id: string | null
          updated_at: string
        }
        Insert: {
          channel: string
          config?: Json
          daily_limit?: number | null
          provider?: string
          school_id?: number
          secret_id?: string | null
          updated_at?: string
        }
        Update: {
          channel?: string
          config?: Json
          daily_limit?: number | null
          provider?: string
          school_id?: number
          secret_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_setting_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_template: {
        Row: {
          active: boolean
          body: string
          channel: string
          event_key: string
          external_id: string | null
          id: number
          school_id: number | null
          subject: string | null
        }
        Insert: {
          active?: boolean
          body: string
          channel: string
          event_key: string
          external_id?: string | null
          id?: never
          school_id?: number | null
          subject?: string | null
        }
        Update: {
          active?: boolean
          body?: string
          channel?: string
          event_key?: string
          external_id?: string | null
          id?: never
          school_id?: number | null
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_template_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      observation: {
        Row: {
          academic_year_id: number
          body: string
          category: Database["public"]["Enums"]["observation_category"]
          competency: string | null
          created_at: string
          id: number
          observed_on: string
          rating: number | null
          school_id: number
          staff_id: number
          student_id: number
          subject_id: number | null
          visible_to_guardian: boolean
        }
        Insert: {
          academic_year_id: number
          body: string
          category?: Database["public"]["Enums"]["observation_category"]
          competency?: string | null
          created_at?: string
          id?: never
          observed_on?: string
          rating?: number | null
          school_id?: number
          staff_id: number
          student_id: number
          subject_id?: number | null
          visible_to_guardian?: boolean
        }
        Update: {
          academic_year_id?: number
          body?: string
          category?: Database["public"]["Enums"]["observation_category"]
          competency?: string | null
          created_at?: string
          id?: never
          observed_on?: string
          rating?: number | null
          school_id?: number
          staff_id?: number
          student_id?: number
          subject_id?: number | null
          visible_to_guardian?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "observation_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "observation_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "observation_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "observation_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "observation_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_audit: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string | null
          area: string | null
          at: string
          detail: Json | null
          entity: string | null
          entity_id: string | null
          id: number
          ip: string | null
          label: string | null
          school_id: number
          ua: string | null
          unit_id: number | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_name?: string | null
          area?: string | null
          at?: string
          detail?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: never
          ip?: string | null
          label?: string | null
          school_id: number
          ua?: string | null
          unit_id?: number | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string | null
          area?: string | null
          at?: string
          detail?: Json | null
          entity?: string | null
          entity_id?: string | null
          id?: never
          ip?: string | null
          label?: string | null
          school_id?: number
          ua?: string | null
          unit_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ops_audit_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_role_grant: {
        Row: {
          created_at: string
          created_by: string | null
          ends_on: string | null
          id: number
          role: string
          school_id: number
          staff_id: number
          starts_on: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_on?: string | null
          id?: never
          role: string
          school_id: number
          staff_id: number
          starts_on?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_on?: string | null
          id?: never
          role?: string
          school_id?: number
          staff_id?: number
          starts_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "ops_role_grant_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ops_role_grant_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_unit: {
        Row: {
          active: boolean
          code: string | null
          created_at: string
          id: number
          kind: string
          legacy_ref: number | null
          name: string
          parent_id: number | null
          school_id: number
        }
        Insert: {
          active?: boolean
          code?: string | null
          created_at?: string
          id?: never
          kind: string
          legacy_ref?: number | null
          name: string
          parent_id?: number | null
          school_id: number
        }
        Update: {
          active?: boolean
          code?: string | null
          created_at?: string
          id?: never
          kind?: string
          legacy_ref?: number | null
          name?: string
          parent_id?: number | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "ops_unit_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "ops_unit"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ops_unit_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_unit_staff: {
        Row: {
          created_at: string
          created_by: string | null
          ends_on: string | null
          id: number
          legacy: boolean
          school_id: number
          staff_id: number
          starts_on: string
          unit_id: number
          unit_role: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_on?: string | null
          id?: never
          legacy?: boolean
          school_id: number
          staff_id: number
          starts_on?: string
          unit_id: number
          unit_role: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_on?: string | null
          id?: never
          legacy?: boolean
          school_id?: number
          staff_id?: number
          starts_on?: string
          unit_id?: number
          unit_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "ops_unit_staff_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ops_unit_staff_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ops_unit_staff_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "ops_unit"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_event: {
        Row: {
          at: string
          detail: Json
          id: number
          kind: string
          order_id: number | null
          school_id: number
        }
        Insert: {
          at?: string
          detail?: Json
          id?: never
          kind: string
          order_id?: number | null
          school_id: number
        }
        Update: {
          at?: string
          detail?: Json
          id?: never
          kind?: string
          order_id?: number | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "payment_event_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "payment_order"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_event_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_gateway: {
        Row: {
          active: boolean
          config: Json
          id: number
          label: string | null
          mode: string
          provider: string
          school_id: number
          secret_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          config?: Json
          id?: never
          label?: string | null
          mode?: string
          provider: string
          school_id?: number
          secret_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          config?: Json
          id?: never
          label?: string | null
          mode?: string
          provider?: string
          school_id?: number
          secret_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_gateway_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_order: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          credited_amount: number | null
          currency: string
          enquiry_id: number | null
          expires_at: string
          failure_reason: string | null
          fee_payment_id: number | null
          gateway_fee: number | null
          gateway_id: number
          id: number
          invoice_id: number | null
          method: string | null
          mode: string
          paid_at: string | null
          payer_email: string | null
          payer_name: string | null
          payer_phone: string | null
          provider: string
          provider_order_id: string | null
          provider_payment_id: string | null
          public_id: string
          received_amount: number | null
          refund_due: number
          refunded_amount: number
          school_id: number
          settled_on: string | null
          settlement_ref: string | null
          status: string
          student_id: number | null
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          credited_amount?: number | null
          currency?: string
          enquiry_id?: number | null
          expires_at?: string
          failure_reason?: string | null
          fee_payment_id?: number | null
          gateway_fee?: number | null
          gateway_id: number
          id?: never
          invoice_id?: number | null
          method?: string | null
          mode: string
          paid_at?: string | null
          payer_email?: string | null
          payer_name?: string | null
          payer_phone?: string | null
          provider: string
          provider_order_id?: string | null
          provider_payment_id?: string | null
          public_id?: string
          received_amount?: number | null
          refund_due?: number
          refunded_amount?: number
          school_id: number
          settled_on?: string | null
          settlement_ref?: string | null
          status?: string
          student_id?: number | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          credited_amount?: number | null
          currency?: string
          enquiry_id?: number | null
          expires_at?: string
          failure_reason?: string | null
          fee_payment_id?: number | null
          gateway_fee?: number | null
          gateway_id?: number
          id?: never
          invoice_id?: number | null
          method?: string | null
          mode?: string
          paid_at?: string | null
          payer_email?: string | null
          payer_name?: string | null
          payer_phone?: string | null
          provider?: string
          provider_order_id?: string | null
          provider_payment_id?: string | null
          public_id?: string
          received_amount?: number | null
          refund_due?: number
          refunded_amount?: number
          school_id?: number
          settled_on?: string | null
          settlement_ref?: string | null
          status?: string
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_order_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "admission_enquiry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_order_fee_payment_id_fkey"
            columns: ["fee_payment_id"]
            isOneToOne: false
            referencedRelation: "fee_payment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_order_gateway_id_fkey"
            columns: ["gateway_id"]
            isOneToOne: false
            referencedRelation: "payment_gateway"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_order_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_order_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_order_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_profile: {
        Row: {
          address: string | null
          admission_refundable: boolean
          bank_holder: string | null
          bank_ifsc: string | null
          bank_last4: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          entity_type: string | null
          expected_monthly: number | null
          extra_terms: string | null
          grievance_name: string | null
          gstin: string | null
          hostel_rule: string | null
          legal_name: string | null
          pan_last4: string | null
          refund_days: number
          registration_no: string | null
          school_id: number
          secret_id: string | null
          transport_rule: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          admission_refundable?: boolean
          bank_holder?: string | null
          bank_ifsc?: string | null
          bank_last4?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          entity_type?: string | null
          expected_monthly?: number | null
          extra_terms?: string | null
          grievance_name?: string | null
          gstin?: string | null
          hostel_rule?: string | null
          legal_name?: string | null
          pan_last4?: string | null
          refund_days?: number
          registration_no?: string | null
          school_id: number
          secret_id?: string | null
          transport_rule?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          admission_refundable?: boolean
          bank_holder?: string | null
          bank_ifsc?: string | null
          bank_last4?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          entity_type?: string | null
          expected_monthly?: number | null
          extra_terms?: string | null
          grievance_name?: string | null
          gstin?: string | null
          hostel_rule?: string | null
          legal_name?: string | null
          pan_last4?: string | null
          refund_days?: number
          registration_no?: string | null
          school_id?: number
          secret_id?: string | null
          transport_rule?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_profile_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_run: {
        Row: {
          created_at: string
          created_by: number | null
          finalised_at: string | null
          id: number
          month: string
          school_id: number
          status: string
        }
        Insert: {
          created_at?: string
          created_by?: number | null
          finalised_at?: string | null
          id?: never
          month: string
          school_id?: number
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: number | null
          finalised_at?: string | null
          id?: never
          month?: string
          school_id?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_run_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      payslip: {
        Row: {
          basic: number
          created_at: string
          da: number
          gross: number
          hra: number
          id: number
          lwp_deduction: number
          month: string
          net: number
          other_allowance: number
          other_deduction: number
          pf_deduction: number
          run_id: number
          school_id: number
          staff_id: number
          tax_deduction: number
          unpaid_leave_days: number
          working_days: number
        }
        Insert: {
          basic?: number
          created_at?: string
          da?: number
          gross?: number
          hra?: number
          id?: never
          lwp_deduction?: number
          month: string
          net?: number
          other_allowance?: number
          other_deduction?: number
          pf_deduction?: number
          run_id: number
          school_id?: number
          staff_id: number
          tax_deduction?: number
          unpaid_leave_days?: number
          working_days?: number
        }
        Update: {
          basic?: number
          created_at?: string
          da?: number
          gross?: number
          hra?: number
          id?: never
          lwp_deduction?: number
          month?: string
          net?: number
          other_allowance?: number
          other_deduction?: number
          pf_deduction?: number
          run_id?: number
          school_id?: number
          staff_id?: number
          tax_deduction?: number
          unpaid_leave_days?: number
          working_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "payslip_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_run"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payslip_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payslip_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      person_membership: {
        Row: {
          created_at: string
          guardian_id: number | null
          id: number
          role: string
          school_id: number
          staff_id: number | null
          student_id: number | null
          user_id: string
        }
        Insert: {
          created_at?: string
          guardian_id?: number | null
          id?: never
          role: string
          school_id: number
          staff_id?: number | null
          student_id?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          guardian_id?: number | null
          id?: never
          role?: string
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_membership_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "guardian"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_membership_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_membership_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_membership_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_drive_connection: {
        Row: {
          broken_reason: string | null
          connected_at: string
          google_email: string
          root_folder_id: string
          secret_id: string
          status: string
          user_id: string
        }
        Insert: {
          broken_reason?: string | null
          connected_at?: string
          google_email: string
          root_folder_id: string
          secret_id: string
          status?: string
          user_id: string
        }
        Update: {
          broken_reason?: string | null
          connected_at?: string
          google_email?: string
          root_folder_id?: string
          secret_id?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      personal_drive_folder: {
        Row: {
          folder_id: string
          path: string
          user_id: string
        }
        Insert: {
          folder_id: string
          path: string
          user_id: string
        }
        Update: {
          folder_id?: string
          path?: string
          user_id?: string
        }
        Relationships: []
      }
      personal_ms_connection: {
        Row: {
          broken_reason: string | null
          connected_at: string
          ms_email: string
          root_folder_id: string
          secret_id: string
          status: string
          user_id: string
        }
        Insert: {
          broken_reason?: string | null
          connected_at?: string
          ms_email: string
          root_folder_id: string
          secret_id: string
          status?: string
          user_id: string
        }
        Update: {
          broken_reason?: string | null
          connected_at?: string
          ms_email?: string
          root_folder_id?: string
          secret_id?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      personal_ms_folder: {
        Row: {
          folder_id: string
          path: string
          user_id: string
        }
        Insert: {
          folder_id: string
          path: string
          user_id: string
        }
        Update: {
          folder_id?: string
          path?: string
          user_id?: string
        }
        Relationships: []
      }
      plan_request: {
        Row: {
          created_at: string
          decided_at: string | null
          id: number
          note: string | null
          requested_by: number | null
          requested_plan: string
          school_id: number
          status: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          id?: never
          note?: string | null
          requested_by?: number | null
          requested_plan: string
          school_id?: number
          status?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          id?: never
          note?: string | null
          requested_by?: number | null
          requested_plan?: string
          school_id?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_request_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_request_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_owner: {
        Row: {
          created_at: string | null
          email: string
          note: string | null
        }
        Insert: {
          created_at?: string | null
          email: string
          note?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      position_log: {
        Row: {
          action: string
          at: string
          by_staff: number | null
          detail: string
          id: number
          school_id: number
          staff_id: number | null
        }
        Insert: {
          action: string
          at?: string
          by_staff?: number | null
          detail: string
          id?: never
          school_id: number
          staff_id?: number | null
        }
        Update: {
          action?: string
          at?: string
          by_staff?: number | null
          detail?: string
          id?: never
          school_id?: number
          staff_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "position_log_by_staff_fkey"
            columns: ["by_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "position_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "position_log_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      position_title: {
        Row: {
          access_type: string
          active: boolean
          id: number
          name: string
          school_id: number
          scope_level: string
          sort: number
        }
        Insert: {
          access_type: string
          active?: boolean
          id?: never
          name: string
          school_id?: number
          scope_level: string
          sort?: number
        }
        Update: {
          access_type?: string
          active?: boolean
          id?: never
          name?: string
          school_id?: number
          scope_level?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "position_title_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      prerequisite_waiver: {
        Row: {
          course_id: number
          created_at: string
          id: number
          reason: string
          school_id: number
          student_id: number
          waived_by: number | null
        }
        Insert: {
          course_id: number
          created_at?: string
          id?: never
          reason: string
          school_id?: number
          student_id: number
          waived_by?: number | null
        }
        Update: {
          course_id?: number
          created_at?: string
          id?: never
          reason?: string
          school_id?: number
          student_id?: number
          waived_by?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "prerequisite_waiver_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prerequisite_waiver_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prerequisite_waiver_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prerequisite_waiver_waived_by_fkey"
            columns: ["waived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      profile: {
        Row: {
          active_campus_id: number | null
          created_at: string
          full_name: string
          guardian_id: number | null
          id: string
          locale: string
          role: Database["public"]["Enums"]["profile_role"]
          school_id: number
          staff_id: number | null
          student_id: number | null
          university_id: number | null
        }
        Insert: {
          active_campus_id?: number | null
          created_at?: string
          full_name: string
          guardian_id?: number | null
          id: string
          locale?: string
          role: Database["public"]["Enums"]["profile_role"]
          school_id: number
          staff_id?: number | null
          student_id?: number | null
          university_id?: number | null
        }
        Update: {
          active_campus_id?: number | null
          created_at?: string
          full_name?: string
          guardian_id?: number | null
          id?: string
          locale?: string
          role?: Database["public"]["Enums"]["profile_role"]
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
          university_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profile_active_campus_id_fkey"
            columns: ["active_campus_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: true
            referencedRelation: "guardian"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: true
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      programme: {
        Row: {
          code: string
          department_id: number | null
          eval_scheme_id: number | null
          id: number
          intake: number | null
          level: string
          max_credits_per_semester: number | null
          min_credits_per_semester: number | null
          name: string
          regulation: string
          school_id: number
          semesters: number
          total_credits: number | null
          years: number
        }
        Insert: {
          code: string
          department_id?: number | null
          eval_scheme_id?: number | null
          id?: never
          intake?: number | null
          level?: string
          max_credits_per_semester?: number | null
          min_credits_per_semester?: number | null
          name: string
          regulation?: string
          school_id?: number
          semesters: number
          total_credits?: number | null
          years: number
        }
        Update: {
          code?: string
          department_id?: number | null
          eval_scheme_id?: number | null
          id?: never
          intake?: number | null
          level?: string
          max_credits_per_semester?: number | null
          min_credits_per_semester?: number | null
          name?: string
          regulation?: string
          school_id?: number
          semesters?: number
          total_credits?: number | null
          years?: number
        }
        Relationships: [
          {
            foreignKeyName: "programme_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "department"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_eval_scheme_id_fkey"
            columns: ["eval_scheme_id"]
            isOneToOne: false
            referencedRelation: "eval_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      programme_course: {
        Row: {
          course_id: number
          elective_group: string | null
          id: number
          programme_id: number
          school_id: number
          seat_limit: number | null
          semester_no: number
        }
        Insert: {
          course_id: number
          elective_group?: string | null
          id?: never
          programme_id: number
          school_id?: number
          seat_limit?: number | null
          semester_no: number
        }
        Update: {
          course_id?: number
          elective_group?: string | null
          id?: never
          programme_id?: number
          school_id?: number
          seat_limit?: number | null
          semester_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "programme_course_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_course_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_course_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      programme_outcome: {
        Row: {
          code: string
          id: number
          kind: string
          programme_id: number
          school_id: number
          sort: number
          statement: string
        }
        Insert: {
          code: string
          id?: never
          kind?: string
          programme_id: number
          school_id?: number
          sort?: number
          statement: string
        }
        Update: {
          code?: string
          id?: never
          kind?: string
          programme_id?: number
          school_id?: number
          sort?: number
          statement?: string
        }
        Relationships: [
          {
            foreignKeyName: "programme_outcome_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "programme_outcome_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion: {
        Row: {
          created_at: string
          decided_by: number | null
          from_section_id: number | null
          from_year_id: number | null
          id: number
          outcome: string
          school_id: number
          student_id: number
          to_section_id: number | null
          to_year_id: number
        }
        Insert: {
          created_at?: string
          decided_by?: number | null
          from_section_id?: number | null
          from_year_id?: number | null
          id?: never
          outcome: string
          school_id?: number
          student_id: number
          to_section_id?: number | null
          to_year_id: number
        }
        Update: {
          created_at?: string
          decided_by?: number | null
          from_section_id?: number | null
          from_year_id?: number | null
          id?: never
          outcome?: string
          school_id?: number
          student_id?: number
          to_section_id?: number | null
          to_year_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "promotion_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_from_section_id_fkey"
            columns: ["from_section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_from_year_id_fkey"
            columns: ["from_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_to_section_id_fkey"
            columns: ["to_section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_to_year_id_fkey"
            columns: ["to_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_recommendation: {
        Row: {
          decided_at: string | null
          decided_by: number | null
          decision_note: string | null
          from_year_id: number
          id: number
          outcome: string
          recommended_at: string
          recommended_by: number | null
          remark: string | null
          school_id: number
          section_id: number
          status: string
          student_id: number
          to_year_id: number
        }
        Insert: {
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          from_year_id: number
          id?: never
          outcome: string
          recommended_at?: string
          recommended_by?: number | null
          remark?: string | null
          school_id?: number
          section_id: number
          status?: string
          student_id: number
          to_year_id: number
        }
        Update: {
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          from_year_id?: number
          id?: never
          outcome?: string
          recommended_at?: string
          recommended_by?: number | null
          remark?: string | null
          school_id?: number
          section_id?: number
          status?: string
          student_id?: number
          to_year_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "promotion_recommendation_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_recommendation_from_year_id_fkey"
            columns: ["from_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_recommendation_recommended_by_fkey"
            columns: ["recommended_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_recommendation_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_recommendation_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_recommendation_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_recommendation_to_year_id_fkey"
            columns: ["to_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
        ]
      }
      question_paper: {
        Row: {
          approved_at: string | null
          created_at: string
          file_key: string | null
          id: number
          moderator_id: number | null
          note: string | null
          paper_id: number
          release_minutes: number
          school_id: number
          setter_id: number
          status: string
          submitted_at: string | null
        }
        Insert: {
          approved_at?: string | null
          created_at?: string
          file_key?: string | null
          id?: never
          moderator_id?: number | null
          note?: string | null
          paper_id: number
          release_minutes?: number
          school_id: number
          setter_id: number
          status?: string
          submitted_at?: string | null
        }
        Update: {
          approved_at?: string | null
          created_at?: string
          file_key?: string | null
          id?: never
          moderator_id?: number | null
          note?: string | null
          paper_id?: number
          release_minutes?: number
          school_id?: number
          setter_id?: number
          status?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "question_paper_moderator_id_fkey"
            columns: ["moderator_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_paper_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: true
            referencedRelation: "exam_paper"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_paper_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_paper_setter_id_fkey"
            columns: ["setter_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      question_paper_access: {
        Row: {
          at: string
          by_user: string | null
          id: number
          qp_id: number
          school_id: number | null
        }
        Insert: {
          at?: string
          by_user?: string | null
          id?: never
          qp_id: number
          school_id?: number | null
        }
        Update: {
          at?: string
          by_user?: string | null
          id?: never
          qp_id?: number
          school_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "question_paper_access_qp_id_fkey"
            columns: ["qp_id"]
            isOneToOne: false
            referencedRelation: "question_paper"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_paper_access_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      relaxation_request: {
        Row: {
          chain: string[]
          created_at: string
          decided_at: string | null
          id: number
          kind: string
          on_date: string | null
          reason: string
          requested_by: string | null
          school_id: number
          section_id: number | null
          semester_id: number
          status: string
          step: number
          student_id: number | null
          subject_id: number | null
          until: string | null
        }
        Insert: {
          chain: string[]
          created_at?: string
          decided_at?: string | null
          id?: never
          kind: string
          on_date?: string | null
          reason: string
          requested_by?: string | null
          school_id?: number
          section_id?: number | null
          semester_id: number
          status?: string
          step?: number
          student_id?: number | null
          subject_id?: number | null
          until?: string | null
        }
        Update: {
          chain?: string[]
          created_at?: string
          decided_at?: string | null
          id?: never
          kind?: string
          on_date?: string | null
          reason?: string
          requested_by?: string | null
          school_id?: number
          section_id?: number | null
          semester_id?: number
          status?: string
          step?: number
          student_id?: number | null
          subject_id?: number | null
          until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "relaxation_request_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relaxation_request_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relaxation_request_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relaxation_request_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relaxation_request_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      relaxation_step: {
        Row: {
          as_type: string
          at: string
          decision: string
          id: number
          note: string | null
          request_id: number
          school_id: number
          staff_id: number | null
          step_no: number
        }
        Insert: {
          as_type: string
          at?: string
          decision: string
          id?: never
          note?: string | null
          request_id: number
          school_id: number
          staff_id?: number | null
          step_no: number
        }
        Update: {
          as_type?: string
          at?: string
          decision?: string
          id?: never
          note?: string | null
          request_id?: number
          school_id?: number
          staff_id?: number | null
          step_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "relaxation_step_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "relaxation_request"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relaxation_step_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relaxation_step_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      report_attendance: {
        Row: {
          academic_year_id: number
          present: number
          school_id: number
          student_id: number
          term: number
          working: number
        }
        Insert: {
          academic_year_id: number
          present: number
          school_id?: number
          student_id: number
          term: number
          working: number
        }
        Update: {
          academic_year_id?: number
          present?: number
          school_id?: number
          student_id?: number
          term?: number
          working?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_attendance_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_attendance_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_attendance_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      report_card: {
        Row: {
          academic_year_id: number
          id: number
          published_at: string
          published_by: number | null
          scheme_id: number | null
          school_id: number
          section_id: number
          snapshot: Json
          status: string
          student_id: number
          term: number
          verify_token: string
          withdrawn_reason: string | null
        }
        Insert: {
          academic_year_id: number
          id?: never
          published_at?: string
          published_by?: number | null
          scheme_id?: number | null
          school_id?: number
          section_id: number
          snapshot: Json
          status?: string
          student_id: number
          term: number
          verify_token?: string
          withdrawn_reason?: string | null
        }
        Update: {
          academic_year_id?: number
          id?: never
          published_at?: string
          published_by?: number | null
          scheme_id?: number | null
          school_id?: number
          section_id?: number
          snapshot?: Json
          status?: string
          student_id?: number
          term?: number
          verify_token?: string
          withdrawn_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "report_card_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_card_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_card_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_card_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_card_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_card_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      report_coscholastic_area: {
        Row: {
          grades: string[]
          id: number
          name: string
          scheme_id: number
          school_id: number
          sort: number
        }
        Insert: {
          grades?: string[]
          id?: never
          name: string
          scheme_id: number
          school_id?: number
          sort?: number
        }
        Update: {
          grades?: string[]
          id?: never
          name?: string
          scheme_id?: number
          school_id?: number
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_coscholastic_area_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_coscholastic_area_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      report_coscholastic_grade: {
        Row: {
          academic_year_id: number
          area_id: number
          entered_by: number | null
          grade: string
          id: number
          school_id: number
          student_id: number
          term: number
          updated_at: string
        }
        Insert: {
          academic_year_id: number
          area_id: number
          entered_by?: number | null
          grade: string
          id?: never
          school_id?: number
          student_id: number
          term: number
          updated_at?: string
        }
        Update: {
          academic_year_id?: number
          area_id?: number
          entered_by?: number | null
          grade?: string
          id?: never
          school_id?: number
          student_id?: number
          term?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_coscholastic_grade_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_coscholastic_grade_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "report_coscholastic_area"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_coscholastic_grade_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_coscholastic_grade_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_coscholastic_grade_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      report_grade_band: {
        Row: {
          grade: string
          grade_point: number | null
          id: number
          min_percent: number
          remark: string | null
          scheme_id: number
          school_id: number
        }
        Insert: {
          grade: string
          grade_point?: number | null
          id?: never
          min_percent: number
          remark?: string | null
          scheme_id: number
          school_id?: number
        }
        Update: {
          grade?: string
          grade_point?: number | null
          id?: never
          min_percent?: number
          remark?: string | null
          scheme_id?: number
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_grade_band_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_grade_band_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      report_lock: {
        Row: {
          academic_year_id: number
          locked_at: string
          locked_by: number | null
          school_id: number
          section_id: number
          term: number
        }
        Insert: {
          academic_year_id: number
          locked_at?: string
          locked_by?: number | null
          school_id?: number
          section_id: number
          term: number
        }
        Update: {
          academic_year_id?: number
          locked_at?: string
          locked_by?: number | null
          school_id?: number
          section_id?: number
          term?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_lock_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_lock_locked_by_fkey"
            columns: ["locked_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_lock_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_lock_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
        ]
      }
      report_remark: {
        Row: {
          academic_year_id: number
          entered_by: number | null
          id: number
          remark: string
          result_text: string | null
          school_id: number
          student_id: number
          term: number
          updated_at: string
        }
        Insert: {
          academic_year_id: number
          entered_by?: number | null
          id?: never
          remark: string
          result_text?: string | null
          school_id?: number
          student_id: number
          term: number
          updated_at?: string
        }
        Update: {
          academic_year_id?: number
          entered_by?: number | null
          id?: never
          remark?: string
          result_text?: string | null
          school_id?: number
          student_id?: number
          term?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_remark_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_remark_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_remark_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_remark_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      report_scheme: {
        Row: {
          active: boolean
          board: string | null
          created_at: string
          final_label: string
          id: number
          name: string
          notes: string | null
          overall_pass_percent: number | null
          pass_percent: number | null
          school_id: number
          show_grades: boolean
          show_marks: boolean
          show_percent: boolean
        }
        Insert: {
          active?: boolean
          board?: string | null
          created_at?: string
          final_label?: string
          id?: never
          name: string
          notes?: string | null
          overall_pass_percent?: number | null
          pass_percent?: number | null
          school_id?: number
          show_grades?: boolean
          show_marks?: boolean
          show_percent?: boolean
        }
        Update: {
          active?: boolean
          board?: string | null
          created_at?: string
          final_label?: string
          id?: never
          name?: string
          notes?: string | null
          overall_pass_percent?: number | null
          pass_percent?: number | null
          school_id?: number
          show_grades?: boolean
          show_marks?: boolean
          show_percent?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "report_scheme_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      report_scheme_assignment: {
        Row: {
          academic_year_id: number
          class_id: number
          id: number
          scheme_id: number
          school_id: number
          section_id: number | null
        }
        Insert: {
          academic_year_id: number
          class_id: number
          id?: never
          scheme_id: number
          school_id?: number
          section_id?: number | null
        }
        Update: {
          academic_year_id?: number
          class_id?: number
          id?: never
          scheme_id?: number
          school_id?: number
          section_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "report_scheme_assignment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_assignment_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_assignment_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_assignment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_assignment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
        ]
      }
      report_scheme_component: {
        Row: {
          assessment_type_id: number
          best_n: number | null
          id: number
          name: string
          out_of: number
          rule: string
          scheme_id: number
          school_id: number
          sort: number
          subject_ids: number[] | null
          term: number
        }
        Insert: {
          assessment_type_id: number
          best_n?: number | null
          id?: never
          name: string
          out_of: number
          rule?: string
          scheme_id: number
          school_id?: number
          sort?: number
          subject_ids?: number[] | null
          term: number
        }
        Update: {
          assessment_type_id?: number
          best_n?: number | null
          id?: never
          name?: string
          out_of?: number
          rule?: string
          scheme_id?: number
          school_id?: number
          sort?: number
          subject_ids?: number[] | null
          term?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_scheme_component_assessment_type_id_fkey"
            columns: ["assessment_type_id"]
            isOneToOne: false
            referencedRelation: "assessment_type"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_component_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_component_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_component_term_fk"
            columns: ["scheme_id", "term"]
            isOneToOne: false
            referencedRelation: "report_scheme_term"
            referencedColumns: ["scheme_id", "term"]
          },
        ]
      }
      report_scheme_subject: {
        Row: {
          mode: string
          scheme_id: number
          school_id: number
          sort: number
          subject_id: number
        }
        Insert: {
          mode?: string
          scheme_id: number
          school_id?: number
          sort?: number
          subject_id: number
        }
        Update: {
          mode?: string
          scheme_id?: number
          school_id?: number
          sort?: number
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_scheme_subject_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_subject_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_subject_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      report_scheme_term: {
        Row: {
          ends_on: string | null
          id: number
          name: string
          scheme_id: number
          school_id: number
          starts_on: string | null
          term: number
        }
        Insert: {
          ends_on?: string | null
          id?: never
          name: string
          scheme_id: number
          school_id?: number
          starts_on?: string | null
          term: number
        }
        Update: {
          ends_on?: string | null
          id?: never
          name?: string
          scheme_id?: number
          school_id?: number
          starts_on?: string | null
          term?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_scheme_term_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "report_scheme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_scheme_term_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      reval_request: {
        Row: {
          course_id: number | null
          created_at: string
          decided_at: string | null
          decided_by: number | null
          file_key: string | null
          id: number
          invoice_id: number | null
          kind: string
          new_ese: number | null
          new_grade: string | null
          note: string | null
          old_ese: number | null
          old_grade: string | null
          requested_by: string | null
          result_id: number | null
          school_id: number
          semester_id: number | null
          status: string
          student_id: number
        }
        Insert: {
          course_id?: number | null
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          file_key?: string | null
          id?: never
          invoice_id?: number | null
          kind: string
          new_ese?: number | null
          new_grade?: string | null
          note?: string | null
          old_ese?: number | null
          old_grade?: string | null
          requested_by?: string | null
          result_id?: number | null
          school_id?: number
          semester_id?: number | null
          status?: string
          student_id: number
        }
        Update: {
          course_id?: number | null
          created_at?: string
          decided_at?: string | null
          decided_by?: number | null
          file_key?: string | null
          id?: never
          invoice_id?: number | null
          kind?: string
          new_ese?: number | null
          new_grade?: string | null
          note?: string | null
          old_ese?: number | null
          old_grade?: string | null
          requested_by?: string | null
          result_id?: number | null
          school_id?: number
          semester_id?: number | null
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "reval_request_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reval_request_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reval_request_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reval_request_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: false
            referencedRelation: "course_result"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reval_request_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reval_request_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reval_request_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      route: {
        Row: {
          annual_fee: number
          code: string
          created_at: string
          id: number
          is_active: boolean
          name: string
          notes: string | null
          school_id: number
          updated_at: string
        }
        Insert: {
          annual_fee?: number
          code: string
          created_at?: string
          id?: never
          is_active?: boolean
          name: string
          notes?: string | null
          school_id?: number
          updated_at?: string
        }
        Update: {
          annual_fee?: number
          code?: string
          created_at?: string
          id?: never
          is_active?: boolean
          name?: string
          notes?: string | null
          school_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      route_stop: {
        Row: {
          created_at: string
          cum_distance_m: number
          geofence_m: number
          id: number
          landmark: string | null
          lat: number
          lng: number
          name: string
          route_id: number
          sched_am: string | null
          sched_pm: string | null
          school_id: number
          seq: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          cum_distance_m?: number
          geofence_m?: number
          id?: never
          landmark?: string | null
          lat: number
          lng: number
          name: string
          route_id: number
          sched_am?: string | null
          sched_pm?: string | null
          school_id?: number
          seq: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          cum_distance_m?: number
          geofence_m?: number
          id?: never
          landmark?: string | null
          lat?: number
          lng?: number
          name?: string
          route_id?: number
          sched_am?: string | null
          sched_pm?: string | null
          school_id?: number
          seq?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_stop_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stop_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      school: {
        Row: {
          accreditation_by_registrar: boolean
          address: string | null
          affiliation_board: string | null
          affiliation_no: string | null
          allow_own_teacher_evaluation: boolean
          allowed_email_domains: string[] | null
          application_fee: number | null
          attendance_edit_days: number
          attendance_lock_mode: string
          attendance_minimum: number
          auto_waitlist: boolean
          backlog_redo: boolean
          board_school_code: string | null
          cgpa_pct_multiplier: number | null
          cgpa_pct_offset: number
          code: string | null
          condonation_fee: number | null
          condone_floor: number | null
          course_announce_parents: boolean
          created_at: string
          email: string | null
          emblem_path: string | null
          hold_results_fees: boolean
          id: number
          institution_type: string
          is_sample: boolean
          late_after: string | null
          login_image_url: string | null
          login_video_id: string | null
          logo_url: string | null
          management_title: string | null
          max_attempts: number | null
          max_twin_messages: number | null
          max_users: number | null
          module_overrides: Json
          modules: Json
          monogram: string | null
          name: string
          notify_guardians: boolean
          obe_target_percent: number
          offer_days: number
          org_id: string | null
          phone: string | null
          photocopy_fee: number | null
          place: string | null
          plan: string
          primary_color: string
          relax_chain: Json
          repeat_fee: number | null
          require_cia_signoff: boolean
          retotal_fee: number | null
          reval_fee: number | null
          reval_window_days: number
          short_name: string | null
          sign_in_methods: string[]
          signatory_name: string | null
          signatory_title: string | null
          slug: string
          status: string
          storage_follows_sign_in: boolean | null
          talk_host: string | null
          talk_name: string | null
          tc_format: string
          tier: string
          transcript_fee: number | null
          transfer_fee: number | null
          tt_blocked: Json
          tt_class_teacher_first: boolean
          tt_day_periods: Json
          tt_days: number[]
          tt_max_consecutive: number
          tt_teacher_max_day: number
          udise_code: string | null
          university_id: number | null
          website: string | null
          withdraw_core: boolean
          workload_max_hours: number
          workload_min_hours: number
        }
        Insert: {
          accreditation_by_registrar?: boolean
          address?: string | null
          affiliation_board?: string | null
          affiliation_no?: string | null
          allow_own_teacher_evaluation?: boolean
          allowed_email_domains?: string[] | null
          application_fee?: number | null
          attendance_edit_days?: number
          attendance_lock_mode?: string
          attendance_minimum?: number
          auto_waitlist?: boolean
          backlog_redo?: boolean
          board_school_code?: string | null
          cgpa_pct_multiplier?: number | null
          cgpa_pct_offset?: number
          code?: string | null
          condonation_fee?: number | null
          condone_floor?: number | null
          course_announce_parents?: boolean
          created_at?: string
          email?: string | null
          emblem_path?: string | null
          hold_results_fees?: boolean
          id?: never
          institution_type?: string
          is_sample?: boolean
          late_after?: string | null
          login_image_url?: string | null
          login_video_id?: string | null
          logo_url?: string | null
          management_title?: string | null
          max_attempts?: number | null
          max_twin_messages?: number | null
          max_users?: number | null
          module_overrides?: Json
          modules?: Json
          monogram?: string | null
          name: string
          notify_guardians?: boolean
          obe_target_percent?: number
          offer_days?: number
          org_id?: string | null
          phone?: string | null
          photocopy_fee?: number | null
          place?: string | null
          plan?: string
          primary_color?: string
          relax_chain?: Json
          repeat_fee?: number | null
          require_cia_signoff?: boolean
          retotal_fee?: number | null
          reval_fee?: number | null
          reval_window_days?: number
          short_name?: string | null
          sign_in_methods?: string[]
          signatory_name?: string | null
          signatory_title?: string | null
          slug: string
          status?: string
          storage_follows_sign_in?: boolean | null
          talk_host?: string | null
          talk_name?: string | null
          tc_format?: string
          tier?: string
          transcript_fee?: number | null
          transfer_fee?: number | null
          tt_blocked?: Json
          tt_class_teacher_first?: boolean
          tt_day_periods?: Json
          tt_days?: number[]
          tt_max_consecutive?: number
          tt_teacher_max_day?: number
          udise_code?: string | null
          university_id?: number | null
          website?: string | null
          withdraw_core?: boolean
          workload_max_hours?: number
          workload_min_hours?: number
        }
        Update: {
          accreditation_by_registrar?: boolean
          address?: string | null
          affiliation_board?: string | null
          affiliation_no?: string | null
          allow_own_teacher_evaluation?: boolean
          allowed_email_domains?: string[] | null
          application_fee?: number | null
          attendance_edit_days?: number
          attendance_lock_mode?: string
          attendance_minimum?: number
          auto_waitlist?: boolean
          backlog_redo?: boolean
          board_school_code?: string | null
          cgpa_pct_multiplier?: number | null
          cgpa_pct_offset?: number
          code?: string | null
          condonation_fee?: number | null
          condone_floor?: number | null
          course_announce_parents?: boolean
          created_at?: string
          email?: string | null
          emblem_path?: string | null
          hold_results_fees?: boolean
          id?: never
          institution_type?: string
          is_sample?: boolean
          late_after?: string | null
          login_image_url?: string | null
          login_video_id?: string | null
          logo_url?: string | null
          management_title?: string | null
          max_attempts?: number | null
          max_twin_messages?: number | null
          max_users?: number | null
          module_overrides?: Json
          modules?: Json
          monogram?: string | null
          name?: string
          notify_guardians?: boolean
          obe_target_percent?: number
          offer_days?: number
          org_id?: string | null
          phone?: string | null
          photocopy_fee?: number | null
          place?: string | null
          plan?: string
          primary_color?: string
          relax_chain?: Json
          repeat_fee?: number | null
          require_cia_signoff?: boolean
          retotal_fee?: number | null
          reval_fee?: number | null
          reval_window_days?: number
          short_name?: string | null
          sign_in_methods?: string[]
          signatory_name?: string | null
          signatory_title?: string | null
          slug?: string
          status?: string
          storage_follows_sign_in?: boolean | null
          talk_host?: string | null
          talk_name?: string | null
          tc_format?: string
          tier?: string
          transcript_fee?: number | null
          transfer_fee?: number | null
          tt_blocked?: Json
          tt_class_teacher_first?: boolean
          tt_day_periods?: Json
          tt_days?: number[]
          tt_max_consecutive?: number
          tt_teacher_max_day?: number
          udise_code?: string | null
          university_id?: number | null
          website?: string | null
          withdraw_core?: boolean
          workload_max_hours?: number
          workload_min_hours?: number
        }
        Relationships: [
          {
            foreignKeyName: "school_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      section: {
        Row: {
          class_id: number
          created_at: string
          id: number
          name: string
          school_id: number
        }
        Insert: {
          class_id: number
          created_at?: string
          id?: never
          name: string
          school_id?: number
        }
        Update: {
          class_id?: number
          created_at?: string
          id?: never
          name?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "section_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      section_batch_member: {
        Row: {
          label: string
          school_id: number
          section_id: number
          student_id: number
        }
        Insert: {
          label: string
          school_id?: number
          section_id: number
          student_id: number
        }
        Update: {
          label?: string
          school_id?: number
          section_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "section_batch_member_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_batch_member_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_batch_member_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      semester: {
        Row: {
          academic_year_id: number
          add_drop_until: string | null
          attendance_cutoff: string | null
          elective_mode: string
          electives_allotted_at: string | null
          ends_on: string
          id: number
          is_current: boolean
          kind: string
          late_fine: number | null
          late_until: string | null
          registration_closes: string | null
          registration_opens: string | null
          school_id: number
          starts_on: string
          withdraw_until: string | null
        }
        Insert: {
          academic_year_id: number
          add_drop_until?: string | null
          attendance_cutoff?: string | null
          elective_mode?: string
          electives_allotted_at?: string | null
          ends_on: string
          id?: never
          is_current?: boolean
          kind: string
          late_fine?: number | null
          late_until?: string | null
          registration_closes?: string | null
          registration_opens?: string | null
          school_id?: number
          starts_on: string
          withdraw_until?: string | null
        }
        Update: {
          academic_year_id?: number
          add_drop_until?: string | null
          attendance_cutoff?: string | null
          elective_mode?: string
          electives_allotted_at?: string | null
          ends_on?: string
          id?: never
          is_current?: boolean
          kind?: string
          late_fine?: number | null
          late_until?: string | null
          registration_closes?: string | null
          registration_opens?: string | null
          school_id?: number
          starts_on?: string
          withdraw_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "semester_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      semester_registration: {
        Row: {
          approved_at: string | null
          approved_by: number | null
          created_at: string
          fine_invoice_id: number | null
          holds: string[]
          id: number
          late: boolean
          late_fine: number | null
          office_hold: string | null
          programme_id: number | null
          registered_at: string | null
          registered_by: string | null
          school_id: number
          section_id: number | null
          semester_id: number
          semester_no: number | null
          status: string
          student_id: number
        }
        Insert: {
          approved_at?: string | null
          approved_by?: number | null
          created_at?: string
          fine_invoice_id?: number | null
          holds?: string[]
          id?: never
          late?: boolean
          late_fine?: number | null
          office_hold?: string | null
          programme_id?: number | null
          registered_at?: string | null
          registered_by?: string | null
          school_id?: number
          section_id?: number | null
          semester_id: number
          semester_no?: number | null
          status?: string
          student_id: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: number | null
          created_at?: string
          fine_invoice_id?: number | null
          holds?: string[]
          id?: never
          late?: boolean
          late_fine?: number | null
          office_hold?: string | null
          programme_id?: number | null
          registered_at?: string | null
          registered_by?: string | null
          school_id?: number
          section_id?: number | null
          semester_id?: number
          semester_no?: number | null
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "semester_registration_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_registration_fine_invoice_id_fkey"
            columns: ["fine_invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_registration_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_registration_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_registration_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_registration_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_registration_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      semester_result: {
        Row: {
          backlogs: number
          cgpa: number | null
          credits_earned: number
          credits_registered: number
          id: number
          published_as: string | null
          published_at: string
          published_by: number | null
          school_id: number
          semester_id: number
          semester_no: number | null
          sgpa: number | null
          student_id: number
          verify_token: string
          withheld_reason: string | null
        }
        Insert: {
          backlogs?: number
          cgpa?: number | null
          credits_earned: number
          credits_registered: number
          id?: never
          published_as?: string | null
          published_at?: string
          published_by?: number | null
          school_id: number
          semester_id: number
          semester_no?: number | null
          sgpa?: number | null
          student_id: number
          verify_token?: string
          withheld_reason?: string | null
        }
        Update: {
          backlogs?: number
          cgpa?: number | null
          credits_earned?: number
          credits_registered?: number
          id?: never
          published_as?: string | null
          published_at?: string
          published_by?: number | null
          school_id?: number
          semester_id?: number
          semester_no?: number | null
          sgpa?: number | null
          student_id?: number
          verify_token?: string
          withheld_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "semester_result_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_result_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_result_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "semester_result_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      sign_in_log: {
        Row: {
          at: string
          id: number
          school_id: number | null
          user_id: string
        }
        Insert: {
          at?: string
          id?: never
          school_id?: number | null
          user_id: string
        }
        Update: {
          at?: string
          id?: never
          school_id?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sign_in_log_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      slippage_flag: {
        Row: {
          academic_year_id: number
          computed_at: string
          id: number
          is_active: boolean
          reason: string | null
          school_id: number
          section_id: number
          student_id: number
          subject_id: number | null
          trend_delta: number | null
          window_size: number
        }
        Insert: {
          academic_year_id: number
          computed_at?: string
          id?: never
          is_active?: boolean
          reason?: string | null
          school_id?: number
          section_id: number
          student_id: number
          subject_id?: number | null
          trend_delta?: number | null
          window_size?: number
        }
        Update: {
          academic_year_id?: number
          computed_at?: string
          id?: never
          is_active?: boolean
          reason?: string | null
          school_id?: number
          section_id?: number
          student_id?: number
          subject_id?: number | null
          trend_delta?: number | null
          window_size?: number
        }
        Relationships: [
          {
            foreignKeyName: "slippage_flag_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slippage_flag_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slippage_flag_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slippage_flag_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slippage_flag_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      staff: {
        Row: {
          appointment: string | null
          created_at: string
          email: string | null
          employee_code: string | null
          erp_coordinator: boolean
          full_name: string
          gender: string | null
          id: number
          joined_on: string | null
          left_on: string | null
          medical_officer: boolean
          phone: string | null
          photo_path: string | null
          qualification: string | null
          role: Database["public"]["Enums"]["staff_role"]
          school_id: number
          transport_head: boolean
          updated_at: string
        }
        Insert: {
          appointment?: string | null
          created_at?: string
          email?: string | null
          employee_code?: string | null
          erp_coordinator?: boolean
          full_name: string
          gender?: string | null
          id?: never
          joined_on?: string | null
          left_on?: string | null
          medical_officer?: boolean
          phone?: string | null
          photo_path?: string | null
          qualification?: string | null
          role: Database["public"]["Enums"]["staff_role"]
          school_id?: number
          transport_head?: boolean
          updated_at?: string
        }
        Update: {
          appointment?: string | null
          created_at?: string
          email?: string | null
          employee_code?: string | null
          erp_coordinator?: boolean
          full_name?: string
          gender?: string | null
          id?: never
          joined_on?: string | null
          left_on?: string | null
          medical_officer?: boolean
          phone?: string | null
          photo_path?: string | null
          qualification?: string | null
          role?: Database["public"]["Enums"]["staff_role"]
          school_id?: number
          transport_head?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_attendance: {
        Row: {
          id: number
          in_time: string | null
          marked_by: number | null
          note: string | null
          on_date: string
          out_time: string | null
          school_id: number
          staff_id: number
          status: string
          updated_at: string
        }
        Insert: {
          id?: never
          in_time?: string | null
          marked_by?: number | null
          note?: string | null
          on_date: string
          out_time?: string | null
          school_id?: number
          staff_id: number
          status: string
          updated_at?: string
        }
        Update: {
          id?: never
          in_time?: string | null
          marked_by?: number | null
          note?: string | null
          on_date?: string
          out_time?: string | null
          school_id?: number
          staff_id?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_attendance_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_contact_card: {
        Row: {
          hours: string | null
          office_room: string | null
          school_id: number
          staff_id: number
          updated_at: string
          updated_by: number | null
          work_email: string | null
          work_phone: string | null
        }
        Insert: {
          hours?: string | null
          office_room?: string | null
          school_id: number
          staff_id: number
          updated_at?: string
          updated_by?: number | null
          work_email?: string | null
          work_phone?: string | null
        }
        Update: {
          hours?: string | null
          office_room?: string | null
          school_id?: number
          staff_id?: number
          updated_at?: string
          updated_by?: number | null
          work_email?: string | null
          work_phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_contact_card_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_contact_card_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: true
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_contact_card_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_leave: {
        Row: {
          academic_year_id: number
          created_at: string
          days: number
          decided_at: string | null
          decided_by: number | null
          decision_note: string | null
          from_date: string
          id: number
          leave_type_id: number
          reason: string
          school_id: number
          staff_id: number
          status: string
          step: string | null
          step_log: Json
          step_since: string | null
          steps: string[] | null
          to_date: string
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          days: number
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          from_date: string
          id?: never
          leave_type_id: number
          reason: string
          school_id?: number
          staff_id: number
          status?: string
          step?: string | null
          step_log?: Json
          step_since?: string | null
          steps?: string[] | null
          to_date: string
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          days?: number
          decided_at?: string | null
          decided_by?: number | null
          decision_note?: string | null
          from_date?: string
          id?: never
          leave_type_id?: number
          reason?: string
          school_id?: number
          staff_id?: number
          status?: string
          step?: string | null
          step_log?: Json
          step_since?: string | null
          steps?: string[] | null
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_leave_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leave_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leave_leave_type_id_fkey"
            columns: ["leave_type_id"]
            isOneToOne: false
            referencedRelation: "staff_leave_type"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leave_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_leave_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_leave_type: {
        Row: {
          active: boolean
          chain: string
          code: string
          created_at: string
          days_per_year: number
          id: number
          is_paid: boolean
          name: string
          school_id: number
        }
        Insert: {
          active?: boolean
          chain?: string
          code: string
          created_at?: string
          days_per_year?: number
          id?: never
          is_paid?: boolean
          name: string
          school_id?: number
        }
        Update: {
          active?: boolean
          chain?: string
          code?: string
          created_at?: string
          days_per_year?: number
          id?: never
          is_paid?: boolean
          name?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "staff_leave_type_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_position: {
        Row: {
          acting: boolean
          created_at: string
          department_id: number | null
          ends_on: string | null
          id: number
          programme_id: number | null
          school_id: number
          staff_id: number
          starts_on: string
          title_id: number
          unit_id: number | null
        }
        Insert: {
          acting?: boolean
          created_at?: string
          department_id?: number | null
          ends_on?: string | null
          id?: never
          programme_id?: number | null
          school_id?: number
          staff_id: number
          starts_on?: string
          title_id: number
          unit_id?: number | null
        }
        Update: {
          acting?: boolean
          created_at?: string
          department_id?: number | null
          ends_on?: string | null
          id?: never
          programme_id?: number | null
          school_id?: number
          staff_id?: number
          starts_on?: string
          title_id?: number
          unit_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_position_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "department"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_position_programme_id_fkey"
            columns: ["programme_id"]
            isOneToOne: false
            referencedRelation: "programme"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_position_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_position_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_position_title_id_fkey"
            columns: ["title_id"]
            isOneToOne: false
            referencedRelation: "position_title"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_position_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "academic_unit"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_salary: {
        Row: {
          account_last4: string | null
          bank_name: string | null
          basic: number
          da: number
          effective_from: string
          hra: number
          id: number
          other_allowance: number
          other_deduction: number
          pf_deduction: number
          school_id: number
          staff_id: number
          tax_deduction: number
          updated_at: string
          updated_by: number | null
        }
        Insert: {
          account_last4?: string | null
          bank_name?: string | null
          basic?: number
          da?: number
          effective_from?: string
          hra?: number
          id?: never
          other_allowance?: number
          other_deduction?: number
          pf_deduction?: number
          school_id?: number
          staff_id: number
          tax_deduction?: number
          updated_at?: string
          updated_by?: number | null
        }
        Update: {
          account_last4?: string | null
          bank_name?: string | null
          basic?: number
          da?: number
          effective_from?: string
          hra?: number
          id?: never
          other_allowance?: number
          other_deduction?: number
          pf_deduction?: number
          school_id?: number
          staff_id?: number
          tax_deduction?: number
          updated_at?: string
          updated_by?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_salary_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_salary_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: true
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_salary_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_unavailable: {
        Row: {
          day_of_week: number
          period_no: number
          school_id: number
          staff_id: number
        }
        Insert: {
          day_of_week: number
          period_no: number
          school_id?: number
          staff_id: number
        }
        Update: {
          day_of_week?: number
          period_no?: number
          school_id?: number
          staff_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "staff_unavailable_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_unavailable_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      student: {
        Row: {
          admission_no: string
          created_at: string
          dob: string | null
          email: string | null
          exit_remark: string | null
          full_name: string
          gender: Database["public"]["Enums"]["gender_type"] | null
          id: number
          left_on: string | null
          phone: string | null
          photo_path: string | null
          school_id: number
          status: string
          university_reg_no: string | null
          updated_at: string
        }
        Insert: {
          admission_no: string
          created_at?: string
          dob?: string | null
          email?: string | null
          exit_remark?: string | null
          full_name: string
          gender?: Database["public"]["Enums"]["gender_type"] | null
          id?: never
          left_on?: string | null
          phone?: string | null
          photo_path?: string | null
          school_id?: number
          status?: string
          university_reg_no?: string | null
          updated_at?: string
        }
        Update: {
          admission_no?: string
          created_at?: string
          dob?: string | null
          email?: string | null
          exit_remark?: string | null
          full_name?: string
          gender?: Database["public"]["Enums"]["gender_type"] | null
          id?: never
          left_on?: string | null
          phone?: string | null
          photo_path?: string | null
          school_id?: number
          status?: string
          university_reg_no?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      student_checkup: {
        Row: {
          bmi: number | null
          checked_on: string
          created_at: string
          dental: string | null
          doctor: string | null
          hearing: string | null
          height_cm: number | null
          id: number
          notes: string | null
          school_id: number
          student_id: number
          vision_left: string | null
          vision_right: string | null
          weight_kg: number | null
        }
        Insert: {
          bmi?: number | null
          checked_on: string
          created_at?: string
          dental?: string | null
          doctor?: string | null
          hearing?: string | null
          height_cm?: number | null
          id?: never
          notes?: string | null
          school_id?: number
          student_id: number
          vision_left?: string | null
          vision_right?: string | null
          weight_kg?: number | null
        }
        Update: {
          bmi?: number | null
          checked_on?: string
          created_at?: string
          dental?: string | null
          doctor?: string | null
          hearing?: string | null
          height_cm?: number | null
          id?: never
          notes?: string | null
          school_id?: number
          student_id?: number
          vision_left?: string | null
          vision_right?: string | null
          weight_kg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "student_checkup_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_checkup_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_concession: {
        Row: {
          academic_year_id: number
          concession_type_id: number
          created_at: string
          granted_by: number | null
          id: number
          is_auto: boolean
          note: string | null
          school_id: number
          status: string
          student_id: number
        }
        Insert: {
          academic_year_id: number
          concession_type_id: number
          created_at?: string
          granted_by?: number | null
          id?: never
          is_auto?: boolean
          note?: string | null
          school_id?: number
          status?: string
          student_id: number
        }
        Update: {
          academic_year_id?: number
          concession_type_id?: number
          created_at?: string
          granted_by?: number | null
          id?: never
          is_auto?: boolean
          note?: string | null
          school_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_concession_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_concession_concession_type_id_fkey"
            columns: ["concession_type_id"]
            isOneToOne: false
            referencedRelation: "fee_concession_type"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_concession_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_concession_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_concession_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_condition: {
        Row: {
          active: boolean
          care_plan: string | null
          created_at: string
          created_by: number | null
          emergency_instruction: string | null
          id: number
          kind: string
          name: string
          school_id: number
          student_id: number
        }
        Insert: {
          active?: boolean
          care_plan?: string | null
          created_at?: string
          created_by?: number | null
          emergency_instruction?: string | null
          id?: never
          kind: string
          name: string
          school_id?: number
          student_id: number
        }
        Update: {
          active?: boolean
          care_plan?: string | null
          created_at?: string
          created_by?: number | null
          emergency_instruction?: string | null
          id?: never
          kind?: string
          name?: string
          school_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_condition_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_condition_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_condition_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_enrollment: {
        Row: {
          academic_year_id: number
          created_at: string
          id: number
          roll_no: number | null
          school_id: number
          section_id: number
          status: string
          student_id: number
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          id?: never
          roll_no?: number | null
          school_id?: number
          section_id: number
          status?: string
          student_id: number
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          id?: never
          roll_no?: number | null
          school_id?: number
          section_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_enrollment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_enrollment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_enrollment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_enrollment_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_identity: {
        Row: {
          aadhaar_last4: string | null
          aadhaar_name: string | null
          aay: boolean
          apaar_id: string | null
          bpl: boolean
          category: string | null
          disability_type: string | null
          disadvantaged: boolean
          minority: string | null
          pen: string | null
          religion: string | null
          rte_admission: boolean
          school_id: number
          special_needs: boolean
          special_needs_note: string | null
          student_id: number
          udid_no: string | null
          updated_at: string
        }
        Insert: {
          aadhaar_last4?: string | null
          aadhaar_name?: string | null
          aay?: boolean
          apaar_id?: string | null
          bpl?: boolean
          category?: string | null
          disability_type?: string | null
          disadvantaged?: boolean
          minority?: string | null
          pen?: string | null
          religion?: string | null
          rte_admission?: boolean
          school_id?: number
          special_needs?: boolean
          special_needs_note?: string | null
          student_id: number
          udid_no?: string | null
          updated_at?: string
        }
        Update: {
          aadhaar_last4?: string | null
          aadhaar_name?: string | null
          aay?: boolean
          apaar_id?: string | null
          bpl?: boolean
          category?: string | null
          disability_type?: string | null
          disadvantaged?: boolean
          minority?: string | null
          pen?: string | null
          religion?: string | null
          rte_admission?: boolean
          school_id?: number
          special_needs?: boolean
          special_needs_note?: string | null
          student_id?: number
          udid_no?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_identity_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_identity_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_medical_document: {
        Row: {
          file_key: string
          id: number
          mime: string
          school_id: number
          size: number | null
          student_id: number
          title: string
          uploaded_at: string
          uploaded_by: string | null
        }
        Insert: {
          file_key: string
          id?: never
          mime: string
          school_id?: number
          size?: number | null
          student_id: number
          title: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          file_key?: string
          id?: never
          mime?: string
          school_id?: number
          size?: number | null
          student_id?: number
          title?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_medical_document_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_medical_document_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_medical_note: {
        Row: {
          body: string
          created_at: string
          doctor: string | null
          id: number
          kind: string
          noted_on: string
          school_id: number
          student_id: number
        }
        Insert: {
          body: string
          created_at?: string
          doctor?: string | null
          id?: never
          kind?: string
          noted_on?: string
          school_id?: number
          student_id: number
        }
        Update: {
          body?: string
          created_at?: string
          doctor?: string | null
          id?: never
          kind?: string
          noted_on?: string
          school_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_medical_note_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_medical_note_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_medicine: {
        Row: {
          added_by: string | null
          consent: boolean
          created_at: string
          doctor: string | null
          dose: string
          from_date: string
          id: number
          instructions: string | null
          medicine: string
          school_id: number
          status: string
          student_id: number
          times: string[]
          to_date: string
        }
        Insert: {
          added_by?: string | null
          consent?: boolean
          created_at?: string
          doctor?: string | null
          dose: string
          from_date: string
          id?: never
          instructions?: string | null
          medicine: string
          school_id?: number
          status?: string
          student_id: number
          times: string[]
          to_date: string
        }
        Update: {
          added_by?: string | null
          consent?: boolean
          created_at?: string
          doctor?: string | null
          dose?: string
          from_date?: string
          id?: never
          instructions?: string | null
          medicine?: string
          school_id?: number
          status?: string
          student_id?: number
          times?: string[]
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_medicine_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_medicine_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_mentor: {
        Row: {
          assigned_by: number | null
          created_at: string
          school_id: number
          staff_id: number
          student_id: number
        }
        Insert: {
          assigned_by?: number | null
          created_at?: string
          school_id?: number
          staff_id: number
          student_id: number
        }
        Update: {
          assigned_by?: number | null
          created_at?: string
          school_id?: number
          staff_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_mentor_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_mentor_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_mentor_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_mentor_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_profile: {
        Row: {
          address_line: string | null
          admission_date: string | null
          admitted_class: string | null
          allergies: string | null
          blood_group: string | null
          city: string | null
          emergency_name: string | null
          emergency_phone: string | null
          facilities: string[]
          father_name: string | null
          height_cm: number | null
          house: string | null
          medical_notes: string | null
          medium: string | null
          mother_name: string | null
          mother_tongue: string | null
          nationality: string | null
          pincode: string | null
          place_of_birth: string | null
          prev_attendance_days: number | null
          prev_percent: number | null
          prev_result: string | null
          previous_school: string | null
          school_id: number
          state: string | null
          stream: string | null
          student_id: number
          updated_at: string
          weight_kg: number | null
        }
        Insert: {
          address_line?: string | null
          admission_date?: string | null
          admitted_class?: string | null
          allergies?: string | null
          blood_group?: string | null
          city?: string | null
          emergency_name?: string | null
          emergency_phone?: string | null
          facilities?: string[]
          father_name?: string | null
          height_cm?: number | null
          house?: string | null
          medical_notes?: string | null
          medium?: string | null
          mother_name?: string | null
          mother_tongue?: string | null
          nationality?: string | null
          pincode?: string | null
          place_of_birth?: string | null
          prev_attendance_days?: number | null
          prev_percent?: number | null
          prev_result?: string | null
          previous_school?: string | null
          school_id?: number
          state?: string | null
          stream?: string | null
          student_id: number
          updated_at?: string
          weight_kg?: number | null
        }
        Update: {
          address_line?: string | null
          admission_date?: string | null
          admitted_class?: string | null
          allergies?: string | null
          blood_group?: string | null
          city?: string | null
          emergency_name?: string | null
          emergency_phone?: string | null
          facilities?: string[]
          father_name?: string | null
          height_cm?: number | null
          house?: string | null
          medical_notes?: string | null
          medium?: string | null
          mother_name?: string | null
          mother_tongue?: string | null
          nationality?: string | null
          pincode?: string | null
          place_of_birth?: string | null
          prev_attendance_days?: number | null
          prev_percent?: number | null
          prev_result?: string | null
          previous_school?: string | null
          school_id?: number
          state?: string | null
          stream?: string | null
          student_id?: number
          updated_at?: string
          weight_kg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "student_profile_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_profile_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_sports_fitness: {
        Row: {
          fit: boolean
          id: number
          note: string | null
          school_id: number
          student_id: number
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          fit: boolean
          id?: never
          note?: string | null
          school_id?: number
          student_id: number
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          fit?: boolean
          id?: never
          note?: string | null
          school_id?: number
          student_id?: number
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_sports_fitness_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_sports_fitness_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_transfer: {
        Row: {
          admission_no: string | null
          carried: number
          carried_courses: number[]
          cgpa_after: number | null
          cgpa_before: number | null
          done_at: string
          done_by: string | null
          from_school: number
          from_student: number | null
          id: number
          not_carried: string | null
          note: string | null
          student_name: string | null
          to_school: number
          to_student: number | null
          university_id: number
        }
        Insert: {
          admission_no?: string | null
          carried?: number
          carried_courses?: number[]
          cgpa_after?: number | null
          cgpa_before?: number | null
          done_at?: string
          done_by?: string | null
          from_school: number
          from_student?: number | null
          id?: never
          not_carried?: string | null
          note?: string | null
          student_name?: string | null
          to_school: number
          to_student?: number | null
          university_id: number
        }
        Update: {
          admission_no?: string | null
          carried?: number
          carried_courses?: number[]
          cgpa_after?: number | null
          cgpa_before?: number | null
          done_at?: string
          done_by?: string | null
          from_school?: number
          from_student?: number | null
          id?: never
          not_carried?: string | null
          note?: string | null
          student_name?: string | null
          to_school?: number
          to_student?: number | null
          university_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_transfer_from_school_fkey"
            columns: ["from_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transfer_from_student_fkey"
            columns: ["from_student"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transfer_to_school_fkey"
            columns: ["to_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transfer_to_student_fkey"
            columns: ["to_student"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transfer_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      student_transport: {
        Row: {
          academic_year_id: number
          created_at: string
          drop_stop_id: number
          id: number
          is_active: boolean
          pickup_stop_id: number
          route_id: number
          school_id: number
          student_id: number
          updated_at: string
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          drop_stop_id: number
          id?: never
          is_active?: boolean
          pickup_stop_id: number
          route_id: number
          school_id?: number
          student_id: number
          updated_at?: string
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          drop_stop_id?: number
          id?: never
          is_active?: boolean
          pickup_stop_id?: number
          route_id?: number
          school_id?: number
          student_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_transport_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transport_drop_stop_id_fkey"
            columns: ["drop_stop_id"]
            isOneToOne: false
            referencedRelation: "route_stop"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transport_pickup_stop_id_fkey"
            columns: ["pickup_stop_id"]
            isOneToOne: false
            referencedRelation: "route_stop"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transport_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transport_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_transport_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      student_vaccination: {
        Row: {
          created_at: string
          dose: string | null
          given_on: string | null
          id: number
          next_due: string | null
          notes: string | null
          school_id: number
          student_id: number
          vaccine: string
        }
        Insert: {
          created_at?: string
          dose?: string | null
          given_on?: string | null
          id?: never
          next_due?: string | null
          notes?: string | null
          school_id?: number
          student_id: number
          vaccine: string
        }
        Update: {
          created_at?: string
          dose?: string | null
          given_on?: string | null
          id?: never
          next_due?: string | null
          notes?: string | null
          school_id?: number
          student_id?: number
          vaccine?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_vaccination_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_vaccination_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      subject: {
        Row: {
          attendance_minimum: number | null
          code: string
          components: string[]
          course_id: number | null
          created_at: string
          id: number
          minimum_by_exams: boolean
          name: string
          part_minimum: Json
          parts_count: string
          rule_set_at: string | null
          rule_set_by: number | null
          school_id: number
        }
        Insert: {
          attendance_minimum?: number | null
          code: string
          components?: string[]
          course_id?: number | null
          created_at?: string
          id?: never
          minimum_by_exams?: boolean
          name: string
          part_minimum?: Json
          parts_count?: string
          rule_set_at?: string | null
          rule_set_by?: number | null
          school_id?: number
        }
        Update: {
          attendance_minimum?: number | null
          code?: string
          components?: string[]
          course_id?: number | null
          created_at?: string
          id?: never
          minimum_by_exams?: boolean
          name?: string
          part_minimum?: Json
          parts_count?: string
          rule_set_at?: string | null
          rule_set_by?: number | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "subject_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subject_rule_set_by_fkey"
            columns: ["rule_set_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subject_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      substitution: {
        Row: {
          absent_staff_id: number | null
          created_at: string
          created_by: number | null
          id: number
          note: string | null
          on_date: string
          school_id: number
          slot_id: number
          substitute_staff_id: number
        }
        Insert: {
          absent_staff_id?: number | null
          created_at?: string
          created_by?: number | null
          id?: never
          note?: string | null
          on_date: string
          school_id?: number
          slot_id: number
          substitute_staff_id: number
        }
        Update: {
          absent_staff_id?: number | null
          created_at?: string
          created_by?: number | null
          id?: never
          note?: string | null
          on_date?: string
          school_id?: number
          slot_id?: number
          substitute_staff_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "substitution_absent_staff_id_fkey"
            columns: ["absent_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitution_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitution_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitution_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "timetable_slot"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitution_substitute_staff_id_fkey"
            columns: ["substitute_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      supp_registration: {
        Row: {
          attempt: number
          cia: number | null
          cia_max: number | null
          course_id: number
          created_at: string
          ese_marks: number | null
          ese_max: number
          id: number
          invoice_id: number | null
          is_absent: boolean
          result_id: number | null
          school_id: number
          semester_id: number
          session_id: number
          status: string
          student_id: number
        }
        Insert: {
          attempt: number
          cia?: number | null
          cia_max?: number | null
          course_id: number
          created_at?: string
          ese_marks?: number | null
          ese_max?: number
          id?: never
          invoice_id?: number | null
          is_absent?: boolean
          result_id?: number | null
          school_id?: number
          semester_id: number
          session_id: number
          status?: string
          student_id: number
        }
        Update: {
          attempt?: number
          cia?: number | null
          cia_max?: number | null
          course_id?: number
          created_at?: string
          ese_marks?: number | null
          ese_max?: number
          id?: never
          invoice_id?: number | null
          is_absent?: boolean
          result_id?: number | null
          school_id?: number
          semester_id?: number
          session_id?: number
          status?: string
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "supp_registration_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "course"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supp_registration_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supp_registration_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: false
            referencedRelation: "course_result"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supp_registration_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supp_registration_semester_id_fkey"
            columns: ["semester_id"]
            isOneToOne: false
            referencedRelation: "semester"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supp_registration_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "exam_session"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supp_registration_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      support_assignment: {
        Row: {
          created_at: string
          id: number
          officer_id: number
          school_id: number | null
          university_id: number | null
        }
        Insert: {
          created_at?: string
          id?: never
          officer_id: number
          school_id?: number | null
          university_id?: number | null
        }
        Update: {
          created_at?: string
          id?: never
          officer_id?: number
          school_id?: number | null
          university_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "support_assignment_officer_id_fkey"
            columns: ["officer_id"]
            isOneToOne: false
            referencedRelation: "support_officer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_assignment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_assignment_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      support_grant: {
        Row: {
          can_write: boolean
          created_at: string
          expires_at: string
          granted_by: string | null
          granted_by_name: string | null
          id: number
          officer_id: number
          revoked_at: string | null
          revoked_by_name: string | null
          school_id: number
        }
        Insert: {
          can_write?: boolean
          created_at?: string
          expires_at: string
          granted_by?: string | null
          granted_by_name?: string | null
          id?: never
          officer_id: number
          revoked_at?: string | null
          revoked_by_name?: string | null
          school_id: number
        }
        Update: {
          can_write?: boolean
          created_at?: string
          expires_at?: string
          granted_by?: string | null
          granted_by_name?: string | null
          id?: never
          officer_id?: number
          revoked_at?: string | null
          revoked_by_name?: string | null
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "support_grant_officer_id_fkey"
            columns: ["officer_id"]
            isOneToOne: false
            referencedRelation: "support_officer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_grant_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      support_officer: {
        Row: {
          active: boolean
          created_at: string
          email: string
          full_name: string
          id: number
          phone: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          email: string
          full_name: string
          id?: never
          phone?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          email?: string
          full_name?: string
          id?: never
          phone?: string | null
        }
        Relationships: []
      }
      support_request: {
        Row: {
          created_at: string
          id: number
          note: string | null
          officer_id: number
          school_id: number
          status: string
        }
        Insert: {
          created_at?: string
          id?: never
          note?: string | null
          officer_id: number
          school_id: number
          status?: string
        }
        Update: {
          created_at?: string
          id?: never
          note?: string | null
          officer_id?: number
          school_id?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_request_officer_id_fkey"
            columns: ["officer_id"]
            isOneToOne: false
            referencedRelation: "support_officer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_request_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      syllabus_topic: {
        Row: {
          id: number
          school_id: number
          seq: number
          title: string
          unit_id: number
        }
        Insert: {
          id?: never
          school_id?: number
          seq: number
          title: string
          unit_id: number
        }
        Update: {
          id?: never
          school_id?: number
          seq?: number
          title?: string
          unit_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "syllabus_topic_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "syllabus_topic_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "syllabus_unit"
            referencedColumns: ["id"]
          },
        ]
      }
      syllabus_unit: {
        Row: {
          class_id: number | null
          id: number
          school_id: number
          seq: number
          subject_id: number
          title: string
        }
        Insert: {
          class_id?: number | null
          id?: never
          school_id?: number
          seq: number
          subject_id: number
          title: string
        }
        Update: {
          class_id?: number | null
          id?: never
          school_id?: number
          seq?: number
          subject_id?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "syllabus_unit_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "syllabus_unit_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "syllabus_unit_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_category: {
        Row: {
          answers: boolean
          archived: boolean
          created_at: string
          id: number
          name: string
          sort: number
          space_id: number
          staff_only: boolean
        }
        Insert: {
          answers?: boolean
          archived?: boolean
          created_at?: string
          id?: never
          name: string
          sort?: number
          space_id: number
          staff_only?: boolean
        }
        Update: {
          answers?: boolean
          archived?: boolean
          created_at?: string
          id?: never
          name?: string
          sort?: number
          space_id?: number
          staff_only?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "talk_category_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_flag: {
        Row: {
          created_at: string
          id: number
          reason: string
          reply_id: number | null
          resolved_at: string | null
          thread_id: number
          uid: string
        }
        Insert: {
          created_at?: string
          id?: never
          reason: string
          reply_id?: number | null
          resolved_at?: string | null
          thread_id: number
          uid?: string
        }
        Update: {
          created_at?: string
          id?: never
          reason?: string
          reply_id?: number | null
          resolved_at?: string | null
          thread_id?: number
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "talk_flag_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "talk_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_flag_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_mention: {
        Row: {
          created_at: string
          reply_id: number | null
          staff_id: number | null
          student_id: number | null
          thread_id: number
        }
        Insert: {
          created_at?: string
          reply_id?: number | null
          staff_id?: number | null
          student_id?: number | null
          thread_id: number
        }
        Update: {
          created_at?: string
          reply_id?: number | null
          staff_id?: number | null
          student_id?: number | null
          thread_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "talk_mention_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "talk_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_mention_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_mention_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_mention_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_moderator: {
        Row: {
          campus_id: number | null
          created_at: string
          id: number
          named_by: string | null
          space_id: number
          staff_id: number | null
          student_id: number | null
        }
        Insert: {
          campus_id?: number | null
          created_at?: string
          id?: never
          named_by?: string | null
          space_id: number
          staff_id?: number | null
          student_id?: number | null
        }
        Update: {
          campus_id?: number | null
          created_at?: string
          id?: never
          named_by?: string | null
          space_id?: number
          staff_id?: number | null
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "talk_moderator_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_moderator_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_moderator_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_moderator_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_post_edit: {
        Row: {
          at: string
          body: string
          by_uid: string
          id: number
          kind: string
          reply_id: number | null
          space_id: number
          thread_id: number
          title: string | null
        }
        Insert: {
          at?: string
          body: string
          by_uid?: string
          id?: never
          kind: string
          reply_id?: number | null
          space_id: number
          thread_id: number
          title?: string | null
        }
        Update: {
          at?: string
          body?: string
          by_uid?: string
          id?: never
          kind?: string
          reply_id?: number | null
          space_id?: number
          thread_id?: number
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "talk_post_edit_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "talk_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_post_edit_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_post_edit_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_read: {
        Row: {
          read_at: string
          thread_id: number
          uid: string
        }
        Insert: {
          read_at?: string
          thread_id: number
          uid: string
        }
        Update: {
          read_at?: string
          thread_id?: number
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "talk_read_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_reply: {
        Row: {
          author_school: number
          author_staff: number | null
          author_student: number | null
          author_uid: string
          body: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          hidden: boolean
          hidden_reason: string | null
          id: number
          space_id: number
          thread_id: number
          upvotes: number
        }
        Insert: {
          author_school: number
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          space_id: number
          thread_id: number
          upvotes?: number
        }
        Update: {
          author_school?: number
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          space_id?: number
          thread_id?: number
          upvotes?: number
        }
        Relationships: [
          {
            foreignKeyName: "talk_reply_author_school_fkey"
            columns: ["author_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_reply_author_staff_fkey"
            columns: ["author_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_reply_author_student_fkey"
            columns: ["author_student"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_reply_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_reply_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_seen: {
        Row: {
          seen_at: string
          space_id: number
          uid: string
        }
        Insert: {
          seen_at?: string
          space_id: number
          uid: string
        }
        Update: {
          seen_at?: string
          space_id?: number
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "talk_seen_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_space: {
        Row: {
          color: string | null
          created_at: string
          description: string
          edit_hours: number
          host_label: string | null
          id: number
          name: string
          school_id: number | null
          staff_on: boolean
          students_on: boolean
          university_id: number | null
        }
        Insert: {
          color?: string | null
          created_at?: string
          description?: string
          edit_hours?: number
          host_label?: string | null
          id?: never
          name: string
          school_id?: number | null
          staff_on?: boolean
          students_on?: boolean
          university_id?: number | null
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string
          edit_hours?: number
          host_label?: string | null
          id?: never
          name?: string
          school_id?: number | null
          staff_on?: boolean
          students_on?: boolean
          university_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "talk_space_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: true
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_space_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: true
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_tag: {
        Row: {
          campus_id: number | null
          created_at: string
          id: number
          name: string
          space_id: number
        }
        Insert: {
          campus_id?: number | null
          created_at?: string
          id?: never
          name: string
          space_id: number
        }
        Update: {
          campus_id?: number | null
          created_at?: string
          id?: never
          name?: string
          space_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "talk_tag_campus_id_fkey"
            columns: ["campus_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_tag_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_thread: {
        Row: {
          accepted_reply_id: number | null
          author_school: number
          author_staff: number | null
          author_student: number | null
          author_uid: string
          body: string
          category_id: number
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          hidden: boolean
          hidden_reason: string | null
          id: number
          last_activity_at: string
          locked: boolean
          pinned: boolean
          reply_count: number
          search: unknown
          space_id: number
          title: string
          upvotes: number
        }
        Insert: {
          accepted_reply_id?: number | null
          author_school: number
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body: string
          category_id: number
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          last_activity_at?: string
          locked?: boolean
          pinned?: boolean
          reply_count?: number
          search?: unknown
          space_id: number
          title: string
          upvotes?: number
        }
        Update: {
          accepted_reply_id?: number | null
          author_school?: number
          author_staff?: number | null
          author_student?: number | null
          author_uid?: string
          body?: string
          category_id?: number
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          hidden?: boolean
          hidden_reason?: string | null
          id?: never
          last_activity_at?: string
          locked?: boolean
          pinned?: boolean
          reply_count?: number
          search?: unknown
          space_id?: number
          title?: string
          upvotes?: number
        }
        Relationships: [
          {
            foreignKeyName: "talk_thread_accepted_fk"
            columns: ["accepted_reply_id"]
            isOneToOne: false
            referencedRelation: "talk_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_thread_author_school_fkey"
            columns: ["author_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_thread_author_staff_fkey"
            columns: ["author_staff"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_thread_author_student_fkey"
            columns: ["author_student"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_thread_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "talk_category"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_thread_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "talk_space"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_thread_tag: {
        Row: {
          tag_id: number
          thread_id: number
        }
        Insert: {
          tag_id: number
          thread_id: number
        }
        Update: {
          tag_id?: number
          thread_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "talk_thread_tag_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "talk_tag"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_thread_tag_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_vote: {
        Row: {
          created_at: string
          reply_id: number | null
          thread_id: number | null
          uid: string
        }
        Insert: {
          created_at?: string
          reply_id?: number | null
          thread_id?: number | null
          uid?: string
        }
        Update: {
          created_at?: string
          reply_id?: number | null
          thread_id?: number | null
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "talk_vote_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "talk_reply"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_vote_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      talk_watch: {
        Row: {
          created_at: string
          school_id: number
          staff_id: number | null
          student_id: number | null
          thread_id: number
          uid: string
        }
        Insert: {
          created_at?: string
          school_id: number
          staff_id?: number | null
          student_id?: number | null
          thread_id: number
          uid: string
        }
        Update: {
          created_at?: string
          school_id?: number
          staff_id?: number | null
          student_id?: number | null
          thread_id?: number
          uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "talk_watch_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_watch_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_watch_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talk_watch_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "talk_thread"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_allotment: {
        Row: {
          academic_year_id: number
          batch: string | null
          component: string | null
          created_at: string
          id: number
          is_class_teacher: boolean
          school_id: number
          section_id: number
          staff_id: number
          subject_id: number | null
        }
        Insert: {
          academic_year_id: number
          batch?: string | null
          component?: string | null
          created_at?: string
          id?: never
          is_class_teacher?: boolean
          school_id?: number
          section_id: number
          staff_id: number
          subject_id?: number | null
        }
        Update: {
          academic_year_id?: number
          batch?: string | null
          component?: string | null
          created_at?: string
          id?: never
          is_class_teacher?: boolean
          school_id?: number
          section_id?: number
          staff_id?: number
          subject_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "teacher_allotment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_allotment_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_allotment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_allotment_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_allotment_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      test_attempt: {
        Row: {
          answers: Json
          attempt_no: number
          auto_reason: string | null
          cur_pos: number | null
          deadline: string
          device: string | null
          id: number
          ip: string | null
          last_acc: number | null
          last_dist: number | null
          last_inside: boolean | null
          last_lat: number | null
          last_lng: number | null
          last_loc_at: string | null
          last_seen: string | null
          leaves: number
          loc_off: boolean
          option_orders: Json
          order_ids: number[]
          outside_count: number
          pos: number
          school_id: number
          score: number | null
          scores: Json
          start_acc: number | null
          start_dist: number | null
          start_inside: boolean | null
          start_lat: number | null
          start_lng: number | null
          started_at: string
          student_id: number
          submitted_at: string | null
          test_id: number
          to_mark: number
          total: number | null
          visible: boolean
        }
        Insert: {
          answers?: Json
          attempt_no: number
          auto_reason?: string | null
          cur_pos?: number | null
          deadline: string
          device?: string | null
          id?: never
          ip?: string | null
          last_acc?: number | null
          last_dist?: number | null
          last_inside?: boolean | null
          last_lat?: number | null
          last_lng?: number | null
          last_loc_at?: string | null
          last_seen?: string | null
          leaves?: number
          loc_off?: boolean
          option_orders?: Json
          order_ids?: number[]
          outside_count?: number
          pos?: number
          school_id?: number
          score?: number | null
          scores?: Json
          start_acc?: number | null
          start_dist?: number | null
          start_inside?: boolean | null
          start_lat?: number | null
          start_lng?: number | null
          started_at?: string
          student_id: number
          submitted_at?: string | null
          test_id: number
          to_mark?: number
          total?: number | null
          visible?: boolean
        }
        Update: {
          answers?: Json
          attempt_no?: number
          auto_reason?: string | null
          cur_pos?: number | null
          deadline?: string
          device?: string | null
          id?: never
          ip?: string | null
          last_acc?: number | null
          last_dist?: number | null
          last_inside?: boolean | null
          last_lat?: number | null
          last_lng?: number | null
          last_loc_at?: string | null
          last_seen?: string | null
          leaves?: number
          loc_off?: boolean
          option_orders?: Json
          order_ids?: number[]
          outside_count?: number
          pos?: number
          school_id?: number
          score?: number | null
          scores?: Json
          start_acc?: number | null
          start_dist?: number | null
          start_inside?: boolean | null
          start_lat?: number | null
          start_lng?: number | null
          started_at?: string
          student_id?: number
          submitted_at?: string | null
          test_id?: number
          to_mark?: number
          total?: number | null
          visible?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "test_attempt_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_attempt_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_attempt_test_id_fkey"
            columns: ["test_id"]
            isOneToOne: false
            referencedRelation: "test_paper"
            referencedColumns: ["id"]
          },
        ]
      }
      test_code_try: {
        Row: {
          last_at: string
          school_id: number
          student_id: number
          test_id: number
          tries: number
        }
        Insert: {
          last_at?: string
          school_id?: number
          student_id: number
          test_id: number
          tries?: number
        }
        Update: {
          last_at?: string
          school_id?: number
          student_id?: number
          test_id?: number
          tries?: number
        }
        Relationships: [
          {
            foreignKeyName: "test_code_try_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_code_try_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_code_try_test_id_fkey"
            columns: ["test_id"]
            isOneToOne: false
            referencedRelation: "test_paper"
            referencedColumns: ["id"]
          },
        ]
      }
      test_event: {
        Row: {
          at: string
          attempt_id: number
          data: Json
          id: number
          kind: string
          school_id: number
        }
        Insert: {
          at?: string
          attempt_id: number
          data?: Json
          id?: never
          kind: string
          school_id: number
        }
        Update: {
          at?: string
          attempt_id?: number
          data?: Json
          id?: never
          kind?: string
          school_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "test_event_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "test_attempt"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_event_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      test_invigilator: {
        Row: {
          school_id: number
          staff_id: number
          test_id: number
        }
        Insert: {
          school_id: number
          staff_id: number
          test_id: number
        }
        Update: {
          school_id?: number
          staff_id?: number
          test_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "test_invigilator_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_invigilator_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_invigilator_test_id_fkey"
            columns: ["test_id"]
            isOneToOne: false
            referencedRelation: "test_paper"
            referencedColumns: ["id"]
          },
        ]
      }
      test_paper: {
        Row: {
          academic_year_id: number
          access_code: string | null
          anonymous: boolean
          attempts: number
          closes_at: string
          created_at: string
          created_by: number | null
          done_message: string | null
          id: number
          instructions: string | null
          kind: string
          location_mode: string
          max_leaves: number | null
          minutes: number
          no_back: boolean
          one_per_page: boolean
          opens_at: string
          pass_marks: number | null
          pick_count: number | null
          published: boolean
          school_id: number
          section_ids: number[]
          show_answers: string
          shuffle: boolean
          shuffle_options: boolean
          source_test_id: number | null
          subject_id: number
          title: string
          zone_ids: number[]
        }
        Insert: {
          academic_year_id: number
          access_code?: string | null
          anonymous?: boolean
          attempts?: number
          closes_at: string
          created_at?: string
          created_by?: number | null
          done_message?: string | null
          id?: never
          instructions?: string | null
          kind?: string
          location_mode?: string
          max_leaves?: number | null
          minutes: number
          no_back?: boolean
          one_per_page?: boolean
          opens_at: string
          pass_marks?: number | null
          pick_count?: number | null
          published?: boolean
          school_id?: number
          section_ids: number[]
          show_answers?: string
          shuffle?: boolean
          shuffle_options?: boolean
          source_test_id?: number | null
          subject_id: number
          title: string
          zone_ids?: number[]
        }
        Update: {
          academic_year_id?: number
          access_code?: string | null
          anonymous?: boolean
          attempts?: number
          closes_at?: string
          created_at?: string
          created_by?: number | null
          done_message?: string | null
          id?: never
          instructions?: string | null
          kind?: string
          location_mode?: string
          max_leaves?: number | null
          minutes?: number
          no_back?: boolean
          one_per_page?: boolean
          opens_at?: string
          pass_marks?: number | null
          pick_count?: number | null
          published?: boolean
          school_id?: number
          section_ids?: number[]
          show_answers?: string
          shuffle?: boolean
          shuffle_options?: boolean
          source_test_id?: number | null
          subject_id?: number
          title?: string
          zone_ids?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "test_paper_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_paper_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_paper_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_paper_source_test_id_fkey"
            columns: ["source_test_id"]
            isOneToOne: false
            referencedRelation: "test_paper"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_paper_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      test_question: {
        Row: {
          answer: Json | null
          config: Json
          feedback: string | null
          hint: string | null
          id: number
          image_url: string | null
          kind: string
          marks: number
          negative: number
          options: Json
          prompt: string
          required: boolean
          school_id: number
          section_note: string | null
          section_title: string | null
          seq: number
          test_id: number
        }
        Insert: {
          answer?: Json | null
          config?: Json
          feedback?: string | null
          hint?: string | null
          id?: never
          image_url?: string | null
          kind: string
          marks?: number
          negative?: number
          options?: Json
          prompt: string
          required?: boolean
          school_id?: number
          section_note?: string | null
          section_title?: string | null
          seq: number
          test_id: number
        }
        Update: {
          answer?: Json | null
          config?: Json
          feedback?: string | null
          hint?: string | null
          id?: never
          image_url?: string | null
          kind?: string
          marks?: number
          negative?: number
          options?: Json
          prompt?: string
          required?: boolean
          school_id?: number
          section_note?: string | null
          section_title?: string | null
          seq?: number
          test_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "test_question_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_question_test_id_fkey"
            columns: ["test_id"]
            isOneToOne: false
            referencedRelation: "test_paper"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_draft: {
        Row: {
          academic_year_id: number
          created_at: string
          id: number
          name: string
          rows: Json
          school_id: number
          section_ids: number[]
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          id?: never
          name: string
          rows: Json
          school_id?: number
          section_ids: number[]
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          id?: never
          name?: string
          rows?: Json
          school_id?: number
          section_ids?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "timetable_draft_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_draft_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_group: {
        Row: {
          academic_year_id: number
          double_period: boolean
          id: number
          label: string
          max_per_day: number | null
          periods: number
          room: string | null
          school_id: number
          section_ids: number[]
        }
        Insert: {
          academic_year_id: number
          double_period?: boolean
          id?: never
          label: string
          max_per_day?: number | null
          periods: number
          room?: string | null
          school_id?: number
          section_ids: number[]
        }
        Update: {
          academic_year_id?: number
          double_period?: boolean
          id?: never
          label?: string
          max_per_day?: number | null
          periods?: number
          room?: string | null
          school_id?: number
          section_ids?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "timetable_group_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_group_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_group_item: {
        Row: {
          group_id: number
          school_id: number
          staff_id: number | null
          subject_id: number
        }
        Insert: {
          group_id: number
          school_id?: number
          staff_id?: number | null
          subject_id: number
        }
        Update: {
          group_id?: number
          school_id?: number
          staff_id?: number | null
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_group_item_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "timetable_group"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_group_item_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_group_item_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_group_item_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_load: {
        Row: {
          academic_year_id: number
          class_id: number
          double_period: boolean
          max_per_day: number | null
          periods: number
          room: string | null
          school_id: number
          subject_id: number
        }
        Insert: {
          academic_year_id: number
          class_id: number
          double_period?: boolean
          max_per_day?: number | null
          periods: number
          room?: string | null
          school_id?: number
          subject_id: number
        }
        Update: {
          academic_year_id?: number
          class_id?: number
          double_period?: boolean
          max_per_day?: number | null
          periods?: number
          room?: string | null
          school_id?: number
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_load_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_load_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_load_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_load_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_period: {
        Row: {
          created_at: string
          end_time: string
          id: number
          is_break: boolean
          label: string
          period_no: number
          school_id: number
          start_time: string
        }
        Insert: {
          created_at?: string
          end_time: string
          id?: never
          is_break?: boolean
          label: string
          period_no: number
          school_id?: number
          start_time: string
        }
        Update: {
          created_at?: string
          end_time?: string
          id?: never
          is_break?: boolean
          label?: string
          period_no?: number
          school_id?: number
          start_time?: string
        }
        Relationships: [
          {
            foreignKeyName: "timetable_period_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_slot: {
        Row: {
          academic_year_id: number
          created_at: string
          day_of_week: number
          group_id: number | null
          id: number
          period_no: number
          room: string | null
          school_id: number
          section_id: number
          staff_id: number | null
          subject_id: number | null
          updated_at: string
        }
        Insert: {
          academic_year_id: number
          created_at?: string
          day_of_week: number
          group_id?: number | null
          id?: never
          period_no: number
          room?: string | null
          school_id?: number
          section_id: number
          staff_id?: number | null
          subject_id?: number | null
          updated_at?: string
        }
        Update: {
          academic_year_id?: number
          created_at?: string
          day_of_week?: number
          group_id?: number | null
          id?: never
          period_no?: number
          room?: string | null
          school_id?: number
          section_id?: number
          staff_id?: number | null
          subject_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "timetable_slot_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "timetable_group"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_school_period_fkey"
            columns: ["school_id", "period_no"]
            isOneToOne: false
            referencedRelation: "timetable_period"
            referencedColumns: ["school_id", "period_no"]
          },
          {
            foreignKeyName: "timetable_slot_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_slot_extra: {
        Row: {
          school_id: number
          slot_id: number
          staff_id: number | null
          subject_id: number
        }
        Insert: {
          school_id?: number
          slot_id: number
          staff_id?: number | null
          subject_id: number
        }
        Update: {
          school_id?: number
          slot_id?: number
          staff_id?: number | null
          subject_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_slot_extra_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_extra_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "timetable_slot"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_extra_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slot_extra_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      transcript_issue: {
        Row: {
          cgpa: number | null
          credits: number | null
          id: number
          issued_at: string
          issued_by: number | null
          revoked_at: string | null
          school_id: number
          serial: string | null
          snapshot: Json | null
          student_id: number
          verify_token: string
        }
        Insert: {
          cgpa?: number | null
          credits?: number | null
          id?: never
          issued_at?: string
          issued_by?: number | null
          revoked_at?: string | null
          school_id?: number
          serial?: string | null
          snapshot?: Json | null
          student_id: number
          verify_token?: string
        }
        Update: {
          cgpa?: number | null
          credits?: number | null
          id?: never
          issued_at?: string
          issued_by?: number | null
          revoked_at?: string | null
          school_id?: number
          serial?: string | null
          snapshot?: Json | null
          student_id?: number
          verify_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "transcript_issue_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_issue_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_issue_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
        ]
      }
      transcript_request: {
        Row: {
          address: string | null
          copies: number
          created_at: string
          decided_at: string | null
          delivery: string
          id: number
          invoice_id: number | null
          note: string | null
          purpose: string | null
          requested_by: string | null
          school_id: number
          sealed: boolean
          status: string
          student_id: number
          transcript_id: number | null
        }
        Insert: {
          address?: string | null
          copies?: number
          created_at?: string
          decided_at?: string | null
          delivery?: string
          id?: never
          invoice_id?: number | null
          note?: string | null
          purpose?: string | null
          requested_by?: string | null
          school_id?: number
          sealed?: boolean
          status?: string
          student_id: number
          transcript_id?: number | null
        }
        Update: {
          address?: string | null
          copies?: number
          created_at?: string
          decided_at?: string | null
          delivery?: string
          id?: never
          invoice_id?: number | null
          note?: string | null
          purpose?: string | null
          requested_by?: string | null
          school_id?: number
          sealed?: boolean
          status?: string
          student_id?: number
          transcript_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "transcript_request_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_request_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_request_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_request_transcript_id_fkey"
            columns: ["transcript_id"]
            isOneToOne: false
            referencedRelation: "transcript_issue"
            referencedColumns: ["id"]
          },
        ]
      }
      transfer_request: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          detail: Json | null
          from_school: number
          id: number
          invoice_id: number | null
          order_no: string | null
          reason: string | null
          receiving_note: string | null
          receiving_ok: boolean | null
          requested_by: string | null
          status: string
          student_id: number
          to_school: number
          transfer_id: number | null
          university_id: number
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          detail?: Json | null
          from_school: number
          id?: never
          invoice_id?: number | null
          order_no?: string | null
          reason?: string | null
          receiving_note?: string | null
          receiving_ok?: boolean | null
          requested_by?: string | null
          status?: string
          student_id: number
          to_school: number
          transfer_id?: number | null
          university_id: number
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          detail?: Json | null
          from_school?: number
          id?: never
          invoice_id?: number | null
          order_no?: string | null
          reason?: string | null
          receiving_note?: string | null
          receiving_ok?: boolean | null
          requested_by?: string | null
          status?: string
          student_id?: number
          to_school?: number
          transfer_id?: number | null
          university_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "transfer_request_from_school_fkey"
            columns: ["from_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_request_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "fee_invoice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_request_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_request_to_school_fkey"
            columns: ["to_school"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_request_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "student_transfer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_request_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "university"
            referencedColumns: ["id"]
          },
        ]
      }
      transport_alert: {
        Row: {
          channel: string | null
          created_at: string
          id: number
          kind: Database["public"]["Enums"]["transport_alert_kind"]
          payload: Json
          route_stop_id: number | null
          school_id: number
          sent_at: string | null
          student_id: number
          trip_id: number
        }
        Insert: {
          channel?: string | null
          created_at?: string
          id?: never
          kind: Database["public"]["Enums"]["transport_alert_kind"]
          payload?: Json
          route_stop_id?: number | null
          school_id?: number
          sent_at?: string | null
          student_id: number
          trip_id: number
        }
        Update: {
          channel?: string | null
          created_at?: string
          id?: never
          kind?: Database["public"]["Enums"]["transport_alert_kind"]
          payload?: Json
          route_stop_id?: number | null
          school_id?: number
          sent_at?: string | null
          student_id?: number
          trip_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "transport_alert_route_stop_id_fkey"
            columns: ["route_stop_id"]
            isOneToOne: false
            referencedRelation: "route_stop"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_alert_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_alert_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_alert_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trip"
            referencedColumns: ["id"]
          },
        ]
      }
      trip: {
        Row: {
          bus_assignment_id: number
          created_at: string
          ended_at: string | null
          id: number
          school_id: number
          service_date: string
          shift: Database["public"]["Enums"]["trip_shift"]
          started_at: string
          started_by: string | null
          status: Database["public"]["Enums"]["trip_status"]
          updated_at: string
        }
        Insert: {
          bus_assignment_id: number
          created_at?: string
          ended_at?: string | null
          id?: never
          school_id?: number
          service_date?: string
          shift: Database["public"]["Enums"]["trip_shift"]
          started_at?: string
          started_by?: string | null
          status?: Database["public"]["Enums"]["trip_status"]
          updated_at?: string
        }
        Update: {
          bus_assignment_id?: number
          created_at?: string
          ended_at?: string | null
          id?: never
          school_id?: number
          service_date?: string
          shift?: Database["public"]["Enums"]["trip_shift"]
          started_at?: string
          started_by?: string | null
          status?: Database["public"]["Enums"]["trip_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_bus_assignment_id_fkey"
            columns: ["bus_assignment_id"]
            isOneToOne: false
            referencedRelation: "bus_assignment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_ping: {
        Row: {
          accuracy_m: number | null
          battery_pct: number | null
          captured_at: string
          device_at: string | null
          heading: number | null
          id: number
          lat: number
          lng: number
          school_id: number
          speed_kmh: number | null
          trip_id: number
        }
        Insert: {
          accuracy_m?: number | null
          battery_pct?: number | null
          captured_at?: string
          device_at?: string | null
          heading?: number | null
          id?: never
          lat: number
          lng: number
          school_id?: number
          speed_kmh?: number | null
          trip_id: number
        }
        Update: {
          accuracy_m?: number | null
          battery_pct?: number | null
          captured_at?: string
          device_at?: string | null
          heading?: number | null
          id?: never
          lat?: number
          lng?: number
          school_id?: number
          speed_kmh?: number | null
          trip_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "trip_ping_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_ping_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trip"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_stop_event: {
        Row: {
          at: string
          event: Database["public"]["Enums"]["stop_event_kind"]
          id: number
          is_manual: boolean
          route_stop_id: number
          school_id: number
          trip_id: number
        }
        Insert: {
          at?: string
          event: Database["public"]["Enums"]["stop_event_kind"]
          id?: never
          is_manual?: boolean
          route_stop_id: number
          school_id?: number
          trip_id: number
        }
        Update: {
          at?: string
          event?: Database["public"]["Enums"]["stop_event_kind"]
          id?: never
          is_manual?: boolean
          route_stop_id?: number
          school_id?: number
          trip_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "trip_stop_event_route_stop_id_fkey"
            columns: ["route_stop_id"]
            isOneToOne: false
            referencedRelation: "route_stop"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_stop_event_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_stop_event_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trip"
            referencedColumns: ["id"]
          },
        ]
      }
      university: {
        Row: {
          created_at: string | null
          id: number
          logo_url: string | null
          module_overrides: Json
          modules: Json | null
          name: string
          org_id: string | null
          plan: string | null
          primary_color: string | null
          short_name: string | null
          slug: string
          status: string | null
        }
        Insert: {
          created_at?: string | null
          id?: number
          logo_url?: string | null
          module_overrides?: Json
          modules?: Json | null
          name: string
          org_id?: string | null
          plan?: string | null
          primary_color?: string | null
          short_name?: string | null
          slug: string
          status?: string | null
        }
        Update: {
          created_at?: string | null
          id?: number
          logo_url?: string | null
          module_overrides?: Json
          modules?: Json | null
          name?: string
          org_id?: string | null
          plan?: string | null
          primary_color?: string | null
          short_name?: string | null
          slug?: string
          status?: string | null
        }
        Relationships: []
      }
      visitor: {
        Row: {
          badge_no: string | null
          created_by: number | null
          id: number
          id_proof: string | null
          in_at: string
          meeting: string | null
          name: string
          out_at: string | null
          phone: string | null
          purpose: string | null
          school_id: number
          vehicle: string | null
        }
        Insert: {
          badge_no?: string | null
          created_by?: number | null
          id?: never
          id_proof?: string | null
          in_at?: string
          meeting?: string | null
          name: string
          out_at?: string | null
          phone?: string | null
          purpose?: string | null
          school_id?: number
          vehicle?: string | null
        }
        Update: {
          badge_no?: string | null
          created_by?: number | null
          id?: never
          id_proof?: string | null
          in_at?: string
          meeting?: string | null
          name?: string
          out_at?: string | null
          phone?: string | null
          purpose?: string | null
          school_id?: number
          vehicle?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "visitor_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "school"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      library_book_stock: {
        Row: {
          accession_no: string | null
          author: string | null
          category: string | null
          copies_available: number | null
          copies_out: number | null
          copies_total: number | null
          created_at: string | null
          id: number | null
          is_active: boolean | null
          isbn: string | null
          language: string | null
          publisher: string | null
          shelf: string | null
          title: string | null
        }
        Relationships: []
      }
      v_mark_detail: {
        Row: {
          academic_year_id: number | null
          assessed_on: string | null
          assessment_id: number | null
          assessment_name: string | null
          band: string | null
          class_id: number | null
          class_level: number | null
          class_name: string | null
          is_absent: boolean | null
          is_current: boolean | null
          is_numeric: boolean | null
          mark_id: number | null
          marks_obtained: number | null
          max_marks: number | null
          percent: number | null
          section_id: number | null
          section_name: string | null
          student_id: number | null
          student_name: string | null
          subject_code: string | null
          subject_id: number | null
          subject_name: string | null
          term: number | null
          type_code: string | null
          year_name: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
        ]
      }
      v_section_distribution: {
        Row: {
          academic_year_id: number | null
          band: string | null
          n: number | null
          section_id: number | null
          subject_id: number | null
          term: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
        ]
      }
      v_section_subject_summary: {
        Row: {
          academic_year_id: number | null
          avg_percent: number | null
          class_id: number | null
          class_level: number | null
          class_name: string | null
          max_percent: number | null
          min_percent: number | null
          n_marks: number | null
          n_students: number | null
          section_id: number | null
          section_name: string | null
          subject_code: string | null
          subject_id: number | null
          subject_name: string | null
          term: number | null
          year_name: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
        ]
      }
      v_student_subject_trend: {
        Row: {
          academic_year_id: number | null
          assessed_on: string | null
          assessment_id: number | null
          assessment_name: string | null
          band: string | null
          class_id: number | null
          class_level: number | null
          class_name: string | null
          delta: number | null
          is_absent: boolean | null
          is_current: boolean | null
          is_numeric: boolean | null
          mark_id: number | null
          marks_obtained: number | null
          max_marks: number | null
          percent: number | null
          prev_percent: number | null
          section_id: number | null
          section_name: string | null
          seq: number | null
          student_id: number | null
          student_name: string | null
          subject_code: string | null
          subject_id: number | null
          subject_name: string | null
          term: number | null
          type_code: string | null
          year_name: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_year"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessment_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subject"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "student"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "class"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_offer: { Args: { p_enquiry: number }; Returns: undefined }
      accept_offer_at_office: {
        Args: { p_enquiry: number }
        Returns: undefined
      }
      accept_reply: { Args: { p_reply: number }; Returns: boolean }
      access_events: {
        Args: {
          p_actor?: string
          p_before_at?: string
          p_before_id?: number
          p_entity?: string
          p_from?: string
          p_kind?: string
          p_limit?: number
          p_q?: string
          p_role?: string
          p_school?: number
          p_to?: string
        }
        Returns: {
          action: string
          actor_id: string
          actor_name: string
          actor_role: string
          at: string
          campus: string
          country: string
          detail: Json
          device: string
          diff: Json
          email: string
          entity: string
          entity_id: string
          id: number
          ip: string
          kind: string
          label: string
          masked: boolean
          ok: boolean
          school_id: number
          ua: string
        }[]
      }
      access_facets: { Args: { p_school?: number }; Returns: Json }
      access_insights: {
        Args: { p_days?: number; p_school?: number }
        Returns: Json
      }
      access_log_me: { Args: never; Returns: Json }
      access_log_security: {
        Args: {
          p_action: string
          p_actor: string
          p_country?: string
          p_ip?: string
          p_label: string
          p_school: number
          p_target: string
          p_ua?: string
        }
        Returns: undefined
      }
      access_log_settings_save: {
        Args: {
          p_keep_changes: number
          p_keep_views: number
          p_office_can_view: boolean
          p_reveal_allowed: boolean
        }
        Returns: undefined
      }
      access_log_sign_in: {
        Args: {
          p_country: string
          p_device?: string
          p_email: string
          p_ip: string
          p_kind?: string
          p_ok: boolean
          p_provider: string
          p_reason: string
          p_slug: string
          p_ua: string
          p_user: string
        }
        Returns: undefined
      }
      access_reveal: { Args: { p_at: string; p_id: number }; Returns: Json }
      access_rollup: { Args: { p_day: string }; Returns: number }
      accreditation_summary: { Args: never; Returns: Json }
      add_lesson_file: {
        Args: { p_key: string; p_lesson: number; p_title: string }
        Returns: number
      }
      add_medical_document: {
        Args: {
          p_key: string
          p_mime: string
          p_size: number
          p_student: number
          p_title: string
        }
        Returns: number
      }
      add_medicine: {
        Args: {
          p_consent: boolean
          p_doctor: string
          p_dose: string
          p_from: string
          p_instructions: string
          p_medicine: string
          p_student: number
          p_times: string[]
          p_to: string
        }
        Returns: number
      }
      add_mentee_note: {
        Args: { p_note: string; p_student: number }
        Returns: number
      }
      add_usual_titles: { Args: never; Returns: number }
      admission_merit: {
        Args: { p_class: number; p_year: number }
        Returns: {
          child_name: string
          enquired_on: string
          enquiry_id: number
          rank: number
          score: number
          sibling: boolean
          status: string
          within_seats: boolean
        }[]
      }
      admission_seats: {
        Args: { p_year: number }
        Returns: {
          available: number
          class_id: number
          class_name: string
          seats: number
          taken: number
        }[]
      }
      admission_slot_usage: {
        Args: { p_year: number }
        Returns: {
          slot_id: number
          used: number
        }[]
      }
      admission_taken: {
        Args: { p_class: number; p_year: number }
        Returns: number
      }
      advance_staff_leave: {
        Args: { p_approve: boolean; p_id: number; p_note?: string }
        Returns: string
      }
      after_quiet_hours: { Args: { p_at: string }; Returns: string }
      allot_electives: {
        Args: { p_method?: string; p_programme?: number; p_semester: number }
        Returns: Json
      }
      allot_evaluators: {
        Args: { p_paper: number; p_staff: number[] }
        Returns: number
      }
      allow_short_student: {
        Args: { p_reason: string; p_session: number; p_student: number }
        Returns: undefined
      }
      applicant_link: { Args: { p_enquiry: number }; Returns: string }
      applicant_status: {
        Args: { p_token: string }
        Returns: {
          application_fee: number
          child_name: string
          class_name: string
          fee_paid: boolean
          guardian_name: string
          offer_expires_on: string
          offer_no: string
          online_payment: boolean
          school_name: string
          slots: Json
          status: string
          waitlist_position: number
          year_name: string
        }[]
      }
      apply_grace: {
        Args: { p_semester: number; p_students: number[] }
        Returns: undefined
      }
      apply_grace_repeat: {
        Args: { p_semester: number; p_students: number[] }
        Returns: undefined
      }
      apply_late_fees: { Args: { p_school?: number }; Returns: number }
      apply_late_fees_guard: { Args: { p_school: number }; Returns: undefined }
      apply_student_leave: {
        Args: {
          p_file_key?: string
          p_from: string
          p_kind?: string
          p_reason: string
          p_student: number
          p_to: string
        }
        Returns: number
      }
      approve_registrations: {
        Args: { p_ids: number[]; p_semester: number }
        Returns: number
      }
      approve_semester_registrations: {
        Args: { p_semester: number; p_students: number[] }
        Returns: number
      }
      ask_hostel_pass: {
        Args: {
          p_back: string
          p_kind: string
          p_out: string
          p_reason: string
          p_student: number
        }
        Returns: number
      }
      assign_duties: {
        Args: { p_per_room?: number; p_session: number }
        Returns: Json
      }
      assign_position: {
        Args: {
          p_acting: boolean
          p_department: number
          p_from: string
          p_programme: number
          p_staff: number
          p_title: number
          p_to: string
          p_unit: number
        }
        Returns: number
      }
      assign_question_setter: {
        Args: {
          p_moderator: number
          p_paper: number
          p_release?: number
          p_setter: number
        }
        Returns: number
      }
      attendance_overview: {
        Args: { p_date: string; p_year: number }
        Returns: {
          class_id: number
          class_level: number
          class_name: string
          present: number
          section_id: number
          section_name: string
          total: number
        }[]
      }
      attendance_overview_range: {
        Args: { p_end: string; p_start: string; p_year: number }
        Returns: {
          class_id: number
          class_level: number
          class_name: string
          present: number
          section_id: number
          section_name: string
          total: number
        }[]
      }
      attendance_shortage: {
        Args: { p_semester: number; p_student: number }
        Returns: string
      }
      auth_user_for_email: { Args: { p_email: string }; Returns: string }
      auto_conclusions: {
        Args: { p_section: number; p_year: number }
        Returns: string[]
      }
      backlog_batch_roster: {
        Args: { p_batch: number }
        Returns: {
          admission_no: string
          attended: number
          held: number
          percent: number
          section_label: string
          student_id: number
          student_name: string
        }[]
      }
      backlog_batches: {
        Args: { p_semester: number }
        Returns: {
          can_manage: boolean
          course_code: string
          course_id: number
          course_name: string
          id: number
          lectures: number
          members: number
          mine: boolean
          name: string
          note: string
          subject_id: number
          teacher_ids: number[]
          teachers: string
        }[]
      }
      backlog_lectures: {
        Args: { p_batch: number }
        Returns: {
          absent: number
          absent_ids: number[]
          hour: number
          on_date: string
          present: number
        }[]
      }
      backlog_marks: {
        Args: { p_batch: number }
        Returns: {
          absent: boolean
          assessed_on: string
          marks: number
          max_marks: number
          student_id: number
          test_name: string
          type_id: number
        }[]
      }
      backlog_waiting: {
        Args: { p_semester: number }
        Returns: {
          admission_no: string
          batch_id: number
          course_code: string
          course_id: number
          course_name: string
          section_label: string
          student_id: number
          student_name: string
        }[]
      }
      board_queue: {
        Args: never
        Returns: {
          course_code: string
          course_id: number
          created_at: string
          kind: string
          thread_id: number
          title: string
          why: string
        }[]
      }
      board_vote: {
        Args: { p_reply?: number; p_thread: number }
        Returns: boolean
      }
      campus_courses: {
        Args: { p_school: number }
        Returns: {
          code: string
          credits: number
          id: number
          name: string
        }[]
      }
      campus_exam_sessions: {
        Args: { p_school: number }
        Returns: {
          id: number
          name: string
          papers: number
        }[]
      }
      campus_sections: {
        Args: { p_school: number }
        Returns: {
          id: number
          label: string
        }[]
      }
      campus_student: {
        Args: { p_admission_no: string; p_school: number }
        Returns: {
          class_label: string
          full_name: string
          status: string
        }[]
      }
      campus_test_origins: {
        Args: never
        Returns: {
          closes_at: string
          from_campus: string
          location_mode: string
          my_closes: string
          my_location: string
          my_opens: string
          my_zones: number[]
          opens_at: string
          published: boolean
          test_id: number
          university: string
        }[]
      }
      campustwin_plan_catalog: {
        Args: never
        Returns: {
          code: string
          modules: Json
          name: string
          price_paise: number
        }[]
      }
      can_publish_results: { Args: never; Returns: boolean }
      cancel_exam_registration: {
        Args: { p_session: number; p_student: number }
        Returns: undefined
      }
      cancel_hold: { Args: { p_id: number }; Returns: undefined }
      cancel_relaxation: { Args: { p_id: number }; Returns: undefined }
      cancel_repeat_course: {
        Args: { p_pc: number; p_semester: number; p_student: number }
        Returns: undefined
      }
      central_allot: {
        Args: { p_paper: number; p_staff: number[] }
        Returns: number
      }
      central_valuation: {
        Args: { p_session: number }
        Returns: {
          absent: number
          campuses: number
          class_name: string
          decoded: number
          evaluators: number
          exam_date: string
          marked: number
          paper_id: number
          scripts: number
          subject: string
          unassigned: number
        }[]
      }
      cgpa_percent: { Args: { p_cgpa: number }; Returns: number }
      chain_labels: { Args: never; Returns: Json }
      check_cia_signoff: {
        Args: { p_section: number; p_semester: number }
        Returns: undefined
      }
      check_university_position: {
        Args: { p_title: number }
        Returns: undefined
      }
      cia_signoff_status: {
        Args: { p_semester: number }
        Returns: {
          section_id: number
          section_label: string
          signed: boolean
          signed_at: string
          subject_id: number
          subject_name: string
        }[]
      }
      claim_admission_seat: { Args: { p_enquiry: number }; Returns: undefined }
      class_care_plans: {
        Args: never
        Returns: {
          allergies: string
          blood_group: string
          class_label: string
          plans: Json
          student_id: number
          student_name: string
        }[]
      }
      class_comparison: {
        Args: { p_subject: number; p_year: number }
        Returns: {
          avg_percent: number
          class_id: number
          class_level: number
          class_name: string
          n_students: number
        }[]
      }
      class_overview: {
        Args: { p_year: number }
        Returns: {
          avg_percent: number
          class_id: number
          class_level: number
          class_name: string
          students: number
        }[]
      }
      class_summary: { Args: { p_section: number }; Returns: Json }
      close_offer: {
        Args: { p_enquiry: number; p_note: string }
        Returns: undefined
      }
      close_supplementary: { Args: { p_session: number }; Returns: number }
      collect_hold: { Args: { p_id: number }; Returns: undefined }
      commit_promotion: {
        Args: { p_from_year: number; p_rows: Json; p_to_year: number }
        Returns: number
      }
      common_exams: {
        Args: never
        Returns: {
          copies: number
          id: number
          name: string
        }[]
      }
      complete_log_deliveries: { Args: never; Returns: number }
      complete_payment_order: {
        Args: {
          p_amount: number
          p_gateway_fee?: number
          p_method?: string
          p_paid_at?: string
          p_provider_order_id?: string
          p_provider_payment_id: string
          p_public_id: string
        }
        Returns: {
          message: string
          ok: boolean
          receipt_no: string
        }[]
      }
      compute_course_results: {
        Args: { p_section: number; p_semester: number }
        Returns: {
          cia: number
          cia_max: number
          course_code: string
          course_id: number
          course_name: string
          credits: number
          ese: number
          ese_max: number
          grade: string
          is_repeat: boolean
          passed: boolean
          percent: number
          point: number
          roll_no: number
          status: string
          student_id: number
          student_name: string
        }[]
      }
      compute_report: {
        Args: { p_section: number; p_term: number; p_year: number }
        Returns: {
          report: Json
          student_id: number
        }[]
      }
      confirm_elective_allotment: {
        Args: { p_confirm?: boolean; p_semester: number }
        Returns: undefined
      }
      contact_chart: {
        Args: never
        Returns: {
          access: string
          campus: string
          campus_id: number
          dept: string
          dept_id: number
          faculty_unit: string
          grp: string
          handles: string
          hours: string
          office_room: string
          person: string
          photo: string
          role: string
          section: string
          section_id: number
          sort: number
          staff_id: number
          tier: string
          university_level: boolean
          work_email: string
          work_phone: string
        }[]
      }
      contacts_for_me: {
        Args: never
        Returns: {
          campus: string
          for_student: number
          grp: string
          handles: string
          hours: string
          office_room: string
          person: string
          role: string
          sort: number
          staff_id: number
          student_name: string
          unit: string
          work_email: string
          work_phone: string
        }[]
      }
      copy_backlog_papers: {
        Args: { p_regular: number; p_supp: number }
        Returns: number
      }
      copy_catalogue: {
        Args: { p_from: number; p_to: number; p_update?: boolean }
        Returns: Json
      }
      copy_exam_session: {
        Args: { p_session: number; p_to: number }
        Returns: Json
      }
      copy_test: { Args: { p_id: number }; Returns: number }
      correct_supp_result: {
        Args: {
          p_absent: boolean
          p_marks: number
          p_reason: string
          p_reg: number
        }
        Returns: undefined
      }
      course_attendance: {
        Args: { p_section?: number; p_student?: number }
        Returns: {
          attended: number
          condoned: boolean
          held: number
          needs: number
          percent: number
          short: boolean
          student_id: number
          student_name: string
          subject: string
          subject_id: number
          why: string
        }[]
      }
      course_attendance_parts: {
        Args: { p_section?: number; p_student?: number }
        Returns: {
          attended: number
          component: string
          held: number
          needs: number
          percent: number
          short: boolean
          student_id: number
          subject_id: number
        }[]
      }
      course_backlog_modes: {
        Args: never
        Returns: {
          backlog_mode: string
          can_change: boolean
          code: string
          course_id: number
          name: string
        }[]
      }
      course_change_rules: { Args: never; Returns: Json }
      course_changes: {
        Args: { p_semester: number; p_student: number }
        Returns: Json
      }
      course_changes_list: {
        Args: { p_semester: number }
        Returns: {
          admission_no: string
          at: string
          attend_section: string
          course_code: string
          course_name: string
          kind: string
          reason: string
          section_label: string
          status: string
          student_id: number
          student_name: string
        }[]
      }
      course_co_attainment: {
        Args: { p_course: number; p_year?: number }
        Returns: {
          bloom: string
          co_id: number
          code: string
          level: number
          pct: number
          reached: number
          statement: string
          students: number
          tests: number
        }[]
      }
      course_registration_counts: {
        Args: { p_semester: number }
        Returns: {
          approved: number
          code: string
          course_id: number
          department: string
          name: string
          programmes: string
          registered: number
          seat_limit: number
          shared: boolean
        }[]
      }
      course_roster: {
        Args: { p_subject: number }
        Returns: {
          roll_no: number
          section_id: number
          section_label: string
          student_id: number
          student_name: string
        }[]
      }
      course_seat_usage: {
        Args: { p_semester: number }
        Returns: {
          programme_course_id: number
          shared_limit: number
          shared_used: number
          used: number
        }[]
      }
      course_tas: {
        Args: { p_course: number; p_semester: number }
        Returns: {
          admission_no: string
          name: string
          student_id: number
        }[]
      }
      course_threads: {
        Args: {
          p_course: number
          p_filter?: string
          p_offset?: number
          p_q?: string
          p_semester: number
          p_tag?: string
          p_week?: number
        }
        Returns: {
          accepted: boolean
          answered: boolean
          author: string
          closed: boolean
          created_at: string
          flags: number
          hidden: boolean
          id: number
          kind: string
          last_activity_at: string
          locked_until: string
          mine: boolean
          pinned: boolean
          reply_count: number
          section_only: boolean
          snippet: string
          tags: string[]
          title: string
          upvotes: number
          voted: boolean
          week: number
        }[]
      }
      create_application_payment: {
        Args: { p_token: string }
        Returns: {
          amount: number
          mode: string
          order_public_id: string
          provider: string
        }[]
      }
      create_class_exam: {
        Args: {
          p_class: number
          p_date: string
          p_max: number
          p_name: string
          p_subject: number
          p_term: number
          p_type?: string
          p_year: number
        }
        Returns: number
      }
      create_payment_order: {
        Args: { p_invoice: number }
        Returns: {
          amount: number
          mode: string
          order_public_id: string
          provider: string
        }[]
      }
      crew_stop_rider_counts: {
        Args: { p_route: number }
        Returns: {
          afternoon_count: number
          morning_count: number
          route_stop_id: number
        }[]
      }
      current_holds: {
        Args: { p_section?: number }
        Returns: {
          admission_no: string
          kind: string
          reason: string
          section_label: string
          student_id: number
          student_name: string
        }[]
      }
      current_membership: {
        Args: never
        Returns: {
          created_at: string
          guardian_id: number | null
          id: number
          role: string
          school_id: number
          staff_id: number | null
          student_id: number | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "person_membership"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      current_school_id: { Args: never; Returns: number }
      current_university_id: { Args: never; Returns: number }
      decide_attendance_correction: {
        Args: { p_accept: boolean; p_id: number; p_note: string }
        Returns: undefined
      }
      decide_incident: {
        Args: {
          p_decision: string
          p_id: number
          p_penalty?: string
          p_status: string
        }
        Returns: undefined
      }
      decide_marks: {
        Args: { p_assessment: number; p_note?: string; p_release: boolean }
        Returns: undefined
      }
      decide_promotion: {
        Args: { p_approve: boolean; p_ids: number[]; p_note?: string }
        Returns: number
      }
      decide_relaxation: {
        Args: { p_approve: boolean; p_id: number; p_note?: string }
        Returns: string
      }
      decide_relaxations: {
        Args: { p_ids: number[]; p_note?: string }
        Returns: number
      }
      decide_revaluation: {
        Args: { p_id: number; p_new_ese: number; p_note?: string }
        Returns: string
      }
      decide_transcript_request: {
        Args: {
          p_id: number
          p_issue: boolean
          p_note?: string
          p_waive?: string
        }
        Returns: string
      }
      decide_transfer_request: {
        Args: {
          p_allow_partial?: boolean
          p_approve: boolean
          p_id: number
          p_map: Json
          p_note: string
          p_section: number
        }
        Returns: Json
      }
      decode_scripts: { Args: { p_paper: number }; Returns: Json }
      delete_backlog_batch: { Args: { p_batch: number }; Returns: undefined }
      delete_form: { Args: { p_id: number }; Returns: undefined }
      delivery_result: {
        Args: { p_error: string; p_id: number; p_ok: boolean; p_ref: string }
        Returns: undefined
      }
      demo_login_school: { Args: { p_email: string }; Returns: number }
      dispatch_notifications: { Args: never; Returns: string }
      does_accreditation: { Args: never; Returns: boolean }
      drain_transport_alerts: { Args: never; Returns: string }
      drive_disconnect: { Args: { p_school: number }; Returns: undefined }
      drive_folder_forget: {
        Args: { p_path: string; p_school: number }
        Returns: undefined
      }
      drive_folder_get: {
        Args: { p_path: string; p_school: number }
        Returns: string
      }
      drive_folder_put: {
        Args: { p_folder: string; p_path: string; p_school: number }
        Returns: undefined
      }
      drive_get_token: {
        Args: { p_school: number }
        Returns: {
          google_email: string
          refresh_token: string
          root_folder_id: string
        }[]
      }
      drive_invite_cancel: { Args: { p_id: number }; Returns: undefined }
      drive_invite_create: {
        Args: {
          p_email: string
          p_link: string
          p_provider?: string
          p_token_hash: string
        }
        Returns: Json
      }
      drive_invite_open: {
        Args: { p_token_hash: string }
        Returns: {
          created_by: number
          created_user: string
          email: string
          id: number
          provider: string
          school_id: number
          school_name: string
        }[]
      }
      drive_invite_still_open: {
        Args: { p_id: number; p_school: number }
        Returns: boolean
      }
      drive_invite_used: {
        Args: { p_id: number; p_school: number }
        Returns: boolean
      }
      drive_invites: {
        Args: never
        Returns: {
          by_name: string
          created_at: string
          email: string
          emailed: boolean
          expires_at: string
          id: number
          provider: string
          state: string
        }[]
      }
      drive_mark_broken: {
        Args: { p_reason: string; p_school: number }
        Returns: undefined
      }
      drive_save_connection: {
        Args: {
          p_by: string
          p_email: string
          p_refresh: string
          p_root: string
          p_school: number
        }
        Returns: undefined
      }
      drive_status: {
        Args: never
        Returns: {
          broken_reason: string
          connected: boolean
          connected_at: string
          google_email: string
          status: string
        }[]
      }
      drop_course: {
        Args: { p_pc: number; p_semester: number; p_student: number }
        Returns: undefined
      }
      duties_on_leave: {
        Args: { p_session: number }
        Returns: {
          duty_id: number
          exam_date: string
          staff_name: string
        }[]
      }
      effective_modules: {
        Args: { p_overrides: Json; p_plan: string }
        Returns: Json
      }
      emergency_card: { Args: { p_student: number }; Returns: Json }
      end_position: { Args: { p_id: number; p_on: string }; Returns: undefined }
      end_stale_trips: { Args: never; Returns: number }
      erp_setup_health: { Args: never; Returns: Json }
      escalate_staff_leave: { Args: never; Returns: number }
      eval_scale_check: { Args: { p_scheme: number }; Returns: undefined }
      exam_cell_overview: { Args: never; Returns: Json }
      exam_registration_summary: {
        Args: { p_session: number }
        Returns: {
          class_id: number
          class_name: string
          eligible: number
          fee_unpaid: number
          registered: number
        }[]
      }
      exam_remuneration: {
        Args: { p_session: number }
        Returns: {
          duties: number
          duty_amount: number
          employee_code: string
          paid_on: string
          paid_ref: string
          script_amount: number
          scripts: number
          staff_id: number
          staff_name: string
          total: number
        }[]
      }
      exam_short_list: {
        Args: { p_session: number }
        Returns: {
          admission_no: string
          allowed: boolean
          class_label: string
          reason: string
          short_in: string
          student_id: number
          student_name: string
        }[]
      }
      expire_admission_offers: { Args: never; Returns: number }
      expire_stale_alerts: { Args: never; Returns: number }
      faculty_workload: {
        Args: { p_semester: number }
        Returns: {
          clashes: number
          courses: string
          department: string
          load: string
          planned_hours: number
          sections: number
          staff_id: number
          staff_name: string
          timetabled_periods: number
        }[]
      }
      fail_payment_order: {
        Args: { p_public_id: string; p_reason: string }
        Returns: undefined
      }
      fan_out_course: {
        Args: { o: Database["public"]["Tables"]["notification_outbox"]["Row"] }
        Returns: number
      }
      fan_out_exam: {
        Args: { o: Database["public"]["Tables"]["notification_outbox"]["Row"] }
        Returns: number
      }
      fan_out_notifications: { Args: { p_limit?: number }; Returns: number }
      fan_out_one: {
        Args: { o: Database["public"]["Tables"]["notification_outbox"]["Row"] }
        Returns: number
      }
      fan_out_result: {
        Args: { o: Database["public"]["Tables"]["notification_outbox"]["Row"] }
        Returns: number
      }
      fee_defaulter_counts: {
        Args: never
        Returns: {
          class_name: string
          due: number
          students: number
        }[]
      }
      fee_invoice_total: { Args: { p_invoice: number }; Returns: number }
      fee_relaxed: {
        Args: { p_on: string; p_student: number }
        Returns: boolean
      }
      fee_status: {
        Args: { p_amount: number; p_paid: number }
        Returns: string
      }
      file_hold_add: {
        Args: { p_homework: number; p_reason: string; p_student: number }
        Returns: undefined
      }
      file_hold_remove: { Args: { p_id: number }; Returns: undefined }
      file_holds: {
        Args: never
        Returns: {
          created_at: string
          homework_id: number
          id: number
          label: string
          reason: string
          student_id: number
        }[]
      }
      file_policy_get: { Args: never; Returns: Json }
      file_policy_set: {
        Args: {
          p_kinds: Json
          p_max_files: number
          p_storage: string
          p_student: boolean
          p_teacher: boolean
        }
        Returns: undefined
      }
      file_retention_get: { Args: never; Returns: Json }
      file_retention_set: {
        Args: {
          p_student_days: number
          p_student_mode: string
          p_teacher_days: number
          p_teacher_mode: string
        }
        Returns: undefined
      }
      file_student_policy_get: { Args: never; Returns: Json }
      file_student_policy_set: {
        Args: { p_keep_copy: boolean; p_student_storage: string }
        Returns: undefined
      }
      files_due_for_deletion: {
        Args: { p_limit?: number }
        Returns: {
          f: Json
          id: number
          reason: string
          school_id: number
        }[]
      }
      files_mark_deleted: { Args: { p_ids: number[] }; Returns: number }
      files_to_be_deleted: {
        Args: { p_limit?: number }
        Returns: {
          class_section: string
          delete_after: string
          homework: string
          homework_id: number
          id: number
          name: string
          size: number
          student: string
          student_id: number
        }[]
      }
      flag_post: {
        Args: { p_reason: string; p_reply: number; p_thread: number }
        Returns: undefined
      }
      form_for_editing: { Args: { p_id: number }; Returns: Json }
      form_positions: {
        Args: never
        Returns: {
          id: number
          name: string
        }[]
      }
      form_results: { Args: { p_id: number }; Returns: Json }
      form_rows: {
        Args: { p_id: number; p_limit?: number; p_offset?: number }
        Returns: {
          answers: Json
          at: string
          child: string
          name: string
          role: string
          section: string
          total: number
        }[]
      }
      form_sections: {
        Args: never
        Returns: {
          id: number
          label: string
        }[]
      }
      forms_i_run: {
        Args: { p_year?: number }
        Returns: {
          academic_year_id: number
          anonymous: boolean
          audience: string
          closes_at: string
          id: number
          opens_at: string
          published: boolean
          responses: number
          title: string
        }[]
      }
      generate_scripts: { Args: { p_paper: number }; Returns: number }
      generate_seating: { Args: { p_session: number }; Returns: number }
      grade_band: { Args: { pct: number }; Returns: string }
      grade_course: {
        Args: {
          p_absent?: boolean
          p_cia: number
          p_cia_max: number
          p_ese: number
          p_ese_max: number
          p_scheme: number
        }
        Returns: {
          grade: string
          passed: boolean
          percent: number
          point: number
        }[]
      }
      guardian_home: { Args: never; Returns: Json }
      has_approved_leave: {
        Args: { p_date: string; p_student: number }
        Returns: boolean
      }
      he_affairs_summary: { Args: never; Returns: Json }
      he_coe_summary: { Args: never; Returns: Json }
      he_department_summary: { Args: never; Returns: Json }
      he_faculty_today: { Args: never; Returns: Json }
      he_finance_summary: { Args: never; Returns: Json }
      he_head_summary: { Args: never; Returns: Json }
      he_mentees: { Args: never; Returns: Json }
      he_registrar_summary: { Args: never; Returns: Json }
      he_warden_summary: { Args: never; Returns: Json }
      health_room_today: { Args: never; Returns: Json }
      hold_book: { Args: { p_book: number }; Returns: number }
      homework_check: {
        Args: { p_marks: number; p_remark: string; p_submission: number }
        Returns: number
      }
      homework_file_abandon: { Args: { p_id: number }; Returns: undefined }
      homework_file_begin: {
        Args: {
          p_homework: number
          p_mime: string
          p_name: string
          p_size: number
          p_student: number
        }
        Returns: Json
      }
      homework_file_get: {
        Args: { p_id: number }
        Returns: {
          mime: string
          name: string
          provider: string
          ref: string
          school_id: number
        }[]
      }
      homework_file_pending: {
        Args: { p_id: number }
        Returns: {
          folder_ref: string
          kind: string
          provider: string
          ref: string
          school_id: number
        }[]
      }
      homework_file_ready: {
        Args: {
          p_id: number
          p_mime: string
          p_real_size: number
          p_ref: string
        }
        Returns: string
      }
      homework_file_remove: {
        Args: { p_id: number }
        Returns: {
          provider: string
          ref: string
          school_id: number
        }[]
      }
      homework_file_target: {
        Args: { p_folder: string; p_id: number; p_ref: string }
        Returns: undefined
      }
      homework_files: {
        Args: { p_homework: number; p_student?: number }
        Returns: {
          can_remove: boolean
          created_at: string
          id: number
          kind: string
          mime: string
          name: string
          size: number
          student_id: number
        }[]
      }
      homework_files_many: {
        Args: { p_ids: number[]; p_student?: number }
        Returns: {
          can_remove: boolean
          created_at: string
          homework_id: number
          id: number
          kind: string
          mime: string
          name: string
          size: number
          student_id: number
        }[]
      }
      homework_files_removed: {
        Args: { p_homework: number; p_student?: number }
        Returns: {
          id: number
          kind: string
          name: string
          reason: string
          removed_at: string
          size: number
          student_id: number
        }[]
      }
      homework_files_removed_many: {
        Args: { p_ids: number[]; p_student?: number }
        Returns: {
          homework_id: number
          id: number
          kind: string
          name: string
          reason: string
          removed_at: string
          size: number
          student_id: number
        }[]
      }
      homework_section_sizes: {
        Args: { p_year: number }
        Returns: {
          section_id: number
          students: number
        }[]
      }
      homework_submission_counts: {
        Args: { p_ids: number[] }
        Returns: {
          checked: number
          homework_id: number
          submitted: number
        }[]
      }
      homework_submit: {
        Args: {
          p_homework: number
          p_link: string
          p_note: string
          p_student: number
        }
        Returns: number
      }
      hostel_late_returns: {
        Args: { p_hostel: number }
        Returns: {
          back_by: string
          id: number
          kind: string
          late_minutes: number
          out_at: string
          returned_at: string
          student_id: number
          student_name: string
          what: string
        }[]
      }
      hostel_open_passes: {
        Args: { p_hostel: number }
        Returns: {
          back_by: string
          decision_note: string
          id: number
          kind: string
          left_at: string
          out_at: string
          reason: string
          returned_at: string
          status: string
          student_id: number
          student_name: string
        }[]
      }
      hostel_pass_step: {
        Args: { p_id: number; p_note?: string; p_step: string }
        Returns: undefined
      }
      hostel_roll_sheet: {
        Args: { p_day: string; p_hostel: number }
        Returns: {
          on_pass: boolean
          room: string
          status: string
          student_id: number
          student_name: string
        }[]
      }
      housekeeping: { Args: never; Returns: undefined }
      import_university_results: {
        Args: { p_kind?: string; p_rows: Json; p_semester: number }
        Returns: number
      }
      in_hostel: { Args: never; Returns: boolean }
      incoming_transfers: {
        Args: never
        Returns: {
          created_at: string
          from_campus: string
          id: number
          programme: string
          reason: string
          receiving_ok: boolean
          student_name: string
        }[]
      }
      institution_contact: {
        Args: never
        Returns: {
          email: string
          name: string
          phone: string
        }[]
      }
      institution_statistics: { Args: never; Returns: Json }
      is_higher_ed: { Args: { p_school: number }; Returns: boolean }
      issue_offer: {
        Args: { p_enquiry: number; p_until: string }
        Returns: string
      }
      issue_transcript: { Args: { p_student: number }; Returns: string }
      lapse_library_holds: { Args: never; Returns: number }
      late_fee_for: {
        Args: {
          p_amount: number
          p_due: string
          p_grace: number
          p_kind: string
          p_max: number
          p_today: string
        }
        Returns: number
      }
      late_fee_preview: {
        Args: {
          p_amount: number
          p_from: string
          p_grace: number
          p_kind: string
          p_max: number
        }
        Returns: {
          extra: number
          invoices: number
        }[]
      }
      leave_file_key: { Args: { p_leave: number }; Returns: string }
      leave_upload_ok: { Args: { p_student: number }; Returns: number }
      lecture_clash: {
        Args: {
          p_date: string
          p_period: number
          p_section: number
          p_subject: number
        }
        Returns: string
      }
      lecture_lock_reason: {
        Args: { p_date: string; p_section: number; p_subject: number }
        Returns: string
      }
      lesson_feed: {
        Args: { p_section: number; p_student?: number; p_subject: number }
        Returns: {
          attended: string
          course_wide: boolean
          id: number
          materials: Json
          on_date: string
          period: number
          summary: string
          teacher: string
          topics: Json
        }[]
      }
      lesson_material_key: { Args: { p_id: number }; Returns: string }
      lesson_resources: {
        Args: { p_section: number; p_subject: number }
        Returns: {
          file: boolean
          id: number
          on_date: string
          title: string
          url: string
        }[]
      }
      lesson_subjects: {
        Args: { p_student: number }
        Returns: {
          class_id: number
          section_id: number
          subject: string
          subject_id: number
        }[]
      }
      lesson_upload_ok: { Args: { p_lesson: number }; Returns: number }
      library_categories: { Args: never; Returns: string[] }
      library_totals: {
        Args: never
        Returns: {
          copies: number
          titles: number
        }[]
      }
      list_geo_zones: {
        Args: never
        Returns: {
          id: number
          lat: number
          lng: number
          name: string
          radius_m: number
        }[]
      }
      log_access: {
        Args: {
          p_detail?: Json
          p_entity: string
          p_entity_id?: string
          p_kind: string
          p_label?: string
        }
        Returns: undefined
      }
      log_export: {
        Args: { p_scope: string; p_what: string }
        Returns: undefined
      }
      log_lesson: {
        Args: {
          p_date: string
          p_links?: Json
          p_period: number
          p_section: number
          p_subject: number
          p_summary: string
          p_topics: number[]
        }
        Returns: number
      }
      make_offer: {
        Args: { p_enquiry: number; p_until?: string }
        Returns: string
      }
      management_overview: { Args: never; Returns: Json }
      mark_backlog_lecture: {
        Args: {
          p_absent: number[]
          p_batch: number
          p_date: string
          p_reason?: string
          p_start: string
        }
        Returns: number
      }
      mark_course_lecture: {
        Args: {
          p_absent: number[]
          p_component?: string
          p_date: string
          p_period: number
          p_reason?: string
          p_subject: number
        }
        Returns: number
      }
      mark_exam_attendance: {
        Args: { p_present: boolean[]; p_seats: number[] }
        Returns: number
      }
      mark_hostel_roll: {
        Args: { p_absent: number[]; p_day: string; p_hostel: number }
        Returns: number
      }
      mark_lecture: {
        Args: {
          p_absent: number[]
          p_batch?: string
          p_component?: string
          p_date: string
          p_period: number
          p_reason?: string
          p_section: number
          p_subject: number
        }
        Returns: number
      }
      mark_notifications_read: { Args: { p_ids: number[] }; Returns: number }
      mark_payment_pending: {
        Args: { p_note: string; p_public_id: string }
        Returns: undefined
      }
      mark_remuneration_paid: {
        Args: {
          p_paid_on: string
          p_ref: string
          p_session: number
          p_staff: number[]
        }
        Returns: number
      }
      mark_short_answer: {
        Args: { p_attempt: number; p_marks: number; p_question: number }
        Returns: undefined
      }
      marks_for_approval: { Args: never; Returns: Json }
      medical_document_key: { Args: { p_id: number }; Returns: string }
      medical_find_students: {
        Args: { p_q: string }
        Returns: {
          admission_no: string
          class_label: string
          full_name: string
          id: number
        }[]
      }
      medical_record: { Args: { p_student: number }; Returns: Json }
      medical_summary: { Args: never; Returns: Json }
      medicine_due: {
        Args: { p_day?: string }
        Returns: {
          allergies: string
          class_label: string
          dose: string
          due_at: string
          given_by: string
          instructions: string
          medicine: string
          medicine_id: number
          note: string
          status: string
          student_id: number
          student_name: string
        }[]
      }
      meritto_accept: {
        Args: { p_class: number; p_intake: number; p_merge: number }
        Returns: number
      }
      meritto_date: { Args: { s: string }; Returns: string }
      meritto_do_accept: {
        Args: { p_class: number; p_intake: number; p_merge: number }
        Returns: number
      }
      meritto_ingest: {
        Args: { p_body: Json; p_header: string; p_token: string }
        Returns: Json
      }
      meritto_ingest_h: {
        Args: { p_body: Json; p_headers: Json; p_token: string }
        Returns: Json
      }
      meritto_mask: { Args: { d?: number; p: Json }; Returns: Json }
      meritto_mask_str: { Args: { s: string }; Returns: string }
      meritto_phone: { Args: { s: string }; Returns: string }
      meritto_purge: { Args: never; Returns: string }
      meritto_reject: {
        Args: { p_intake: number; p_reason: string }
        Returns: undefined
      }
      meritto_rotate: { Args: { p_header_name: string }; Returns: Json }
      meritto_setup_get: { Args: never; Returns: Json }
      meritto_setup_save: {
        Args: {
          p_auto: boolean
          p_conf_events: string[]
          p_enabled: boolean
          p_events: string[]
          p_mapping: Json
          p_values: string[]
        }
        Returns: undefined
      }
      meritto_val: { Args: { p: Json; path: string }; Returns: string }
      mfa_backup_issue: { Args: never; Returns: string[] }
      mfa_backup_left: { Args: never; Returns: number }
      mfa_backup_use: { Args: { p_code: string }; Returns: boolean }
      moderate_post: {
        Args: {
          p_action: string
          p_reason?: string
          p_reply: number
          p_thread: number
          p_until?: string
        }
        Returns: undefined
      }
      moderate_question_paper: {
        Args: { p_approve: boolean; p_note: string; p_qp: number }
        Returns: undefined
      }
      ms_drive_status: {
        Args: never
        Returns: {
          broken_reason: string
          connected: boolean
          connected_at: string
          ms_email: string
          status: string
        }[]
      }
      msdrive_disconnect: { Args: { p_school: number }; Returns: undefined }
      msdrive_folder_forget: {
        Args: { p_path: string; p_school: number }
        Returns: undefined
      }
      msdrive_folder_get: {
        Args: { p_path: string; p_school: number }
        Returns: string
      }
      msdrive_folder_put: {
        Args: { p_folder: string; p_path: string; p_school: number }
        Returns: undefined
      }
      msdrive_get_token: {
        Args: { p_school: number }
        Returns: {
          ms_email: string
          refresh_token: string
          root_folder_id: string
        }[]
      }
      msdrive_mark_broken: {
        Args: { p_reason: string; p_school: number }
        Returns: undefined
      }
      msdrive_save_connection: {
        Args: {
          p_by: string
          p_email: string
          p_refresh: string
          p_root: string
          p_school: number
        }
        Returns: undefined
      }
      msdrive_set_refresh: {
        Args: { p_refresh: string; p_school: number }
        Returns: undefined
      }
      my_access_types: { Args: never; Returns: string[] }
      my_announce_courses: {
        Args: never
        Returns: {
          code: string
          course_id: number
          name: string
          semester_id: number
          students: number
        }[]
      }
      my_backlog_classes: {
        Args: { p_student: number }
        Returns: {
          attended: number
          batch_name: string
          course_code: string
          course_name: string
          held: number
          teachers: string
        }[]
      }
      my_contact_card: {
        Args: never
        Returns: {
          full_name: string
          hours: string
          office_room: string
          staff_id: number
          work_email: string
          work_phone: string
        }[]
      }
      my_course_boards: {
        Args: never
        Returns: {
          code: string
          course_id: number
          flagged: number
          name: string
          role: string
          semester_id: number
          threads: number
          unanswered: number
        }[]
      }
      my_drive_status: {
        Args: never
        Returns: {
          connected: boolean
          google_email: string
          status: string
        }[]
      }
      my_duties: {
        Args: never
        Returns: {
          candidates: number
          exam_date: string
          room: string
          session_name: string
          starts_at: string
        }[]
      }
      my_elective_courses: {
        Args: never
        Returns: {
          sections: number
          subject_id: number
          subject_name: string
        }[]
      }
      my_exam_offers: {
        Args: { p_student: number }
        Returns: {
          closes: string
          course_code: string
          course_id: number
          course_name: string
          ends_at: string
          exam_date: string
          fee: number
          kind: string
          mine: string
          needs_registration: boolean
          registered: boolean
          session_id: number
          session_name: string
          starts_at: string
        }[]
      }
      my_family_cards: {
        Args: never
        Returns: {
          card: Json
          student_id: number
        }[]
      }
      my_file_roles: { Args: never; Returns: Json }
      my_forms: {
        Args: never
        Returns: {
          anonymous: boolean
          answered: boolean
          children: Json
          closes_at: string
          description: string
          editable: boolean
          id: number
          open: boolean
          opens_at: string
          title: string
        }[]
      }
      my_hostels: {
        Args: never
        Returns: {
          id: number
          kind: string
          name: string
          warden: string
          warden_staff_id: number
        }[]
      }
      my_institutions: {
        Args: never
        Returns: {
          current: boolean
          name: string
          role: string
          school_id: number
          slug: string
        }[]
      }
      my_leave_steps: {
        Args: never
        Returns: {
          balance_left: number
          covered: number
          days: number
          from_date: string
          id: number
          leave_type: string
          lessons: number
          reason: string
          staff_name: string
          step: string
          to_date: string
        }[]
      }
      my_menu_facts: { Args: never; Returns: Json }
      my_ms_drive_status: {
        Args: never
        Returns: {
          connected: boolean
          ms_email: string
          status: string
        }[]
      }
      my_notification_prefs: {
        Args: never
        Returns: {
          event_key: string
          label: string
          mode: string
          urgent: boolean
        }[]
      }
      my_notifications: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          created_at: string
          dedupe_key: string
          digest_pending: boolean
          enquiry_id: number | null
          event_key: string
          guardian_id: number | null
          id: number
          link: string | null
          read_at: string | null
          school_id: number
          staff_id: number | null
          student_id: number | null
          title: string
        }[]
        SetofOptions: {
          from: "*"
          to: "notification"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_owner_settings: { Args: never; Returns: Json }
      my_question_papers: {
        Args: never
        Returns: {
          class_name: string
          exam: string
          exam_date: string
          has_file: boolean
          institution: string
          note: string
          qp_id: number
          role: string
          status: string
          subject: string
        }[]
      }
      my_relaxation_queue: { Args: never; Returns: number[] }
      my_repeat_papers: {
        Args: { p_student: number }
        Returns: {
          ends_at: string
          exam_date: string
          id: number
          max_marks: number
          note: string
          session_id: number
          starts_at: string
          subject_id: number
          subject_name: string
        }[]
      }
      my_result_holds: {
        Args: { p_student: number }
        Returns: {
          reason: string
          semester_id: number
          semester_no: number
        }[]
      }
      my_role_flags: {
        Args: never
        Returns: {
          can_publish: boolean
          deputy_only: boolean
          is_head: boolean
        }[]
      }
      my_room_roster: {
        Args: {
          p_date: string
          p_room?: number
          p_session: number
          p_start: string
        }
        Returns: {
          admission_no: string
          booklet_no: string
          extra_sheets: number
          late: boolean
          needs: string
          present: boolean
          room: string
          seat_id: number
          seat_label: string
          seat_no: number
          student_name: string
        }[]
      }
      my_school_logins: {
        Args: never
        Returns: {
          created_at: string
          email: string
          full_name: string
          last_sign_in_at: string
          role: string
        }[]
      }
      my_school_sign_ins: {
        Args: { p_limit?: number }
        Returns: {
          at: string
          email: string
          full_name: string
          role: string
        }[]
      }
      my_scope_programmes: {
        Args: never
        Returns: {
          id: number
        }[]
      }
      my_scope_sections: {
        Args: never
        Returns: {
          id: number
          label: string
        }[]
      }
      my_scripts: {
        Args: never
        Returns: {
          code: string
          exam_date: string
          id: number
          is_absent: boolean
          marks: number
          max_marks: number
          status: string
          subject: string
        }[]
      }
      my_semester_registration: {
        Args: { p_semester: number; p_student: number }
        Returns: Json
      }
      my_set_tests: {
        Args: never
        Returns: {
          anonymous: boolean
          attempts: number
          closes_at: string
          id: number
          kind: string
          location_mode: string
          my_role: string
          opens_at: string
          published: boolean
          sections: string
          subject: string
          title: string
          to_mark: number
        }[]
      }
      my_setup_roles: { Args: never; Returns: Json }
      my_signin_provider: { Args: never; Returns: string }
      my_supp_papers: {
        Args: { p_student: number }
        Returns: {
          ends_at: string
          exam_date: string
          id: number
          max_marks: number
          note: string
          session_id: number
          starts_at: string
          subject_id: number
          subject_name: string
        }[]
      }
      my_supp_registrations: {
        Args: { p_student: number }
        Returns: {
          course_code: string
          course_id: number
          fee_due: number
          id: number
          session_id: number
          session_name: string
          status: string
        }[]
      }
      my_support_access: { Args: never; Returns: Json }
      my_test_attempts: {
        Args: never
        Returns: {
          attempt_id: number
          test_id: number
        }[]
      }
      my_tests: {
        Args: never
        Returns: {
          attempts: number
          best: number
          can_review: boolean
          closes_at: string
          has_code: boolean
          id: number
          kind: string
          location_mode: string
          minutes: number
          open_attempt: number
          opens_at: string
          pass_marks: number
          questions: number
          subject: string
          title: string
          to_mark: number
          total: number
          used: number
        }[]
      }
      my_unread_notifications: { Args: never; Returns: number }
      needs_support: {
        Args: { p_section: number; p_threshold?: number; p_year: number }
        Returns: {
          avg_percent: number
          reason: string
          recent_trend: number
          student_id: number
          student_name: string
          weak_subjects: string
        }[]
      }
      needs_support_class: {
        Args: { p_class: number; p_threshold?: number; p_year: number }
        Returns: {
          avg_percent: number
          reason: string
          recent_trend: number
          section_name: string
          student_id: number
          student_name: string
          weak_subjects: string
        }[]
      }
      normalise_phone: { Args: { p: string }; Returns: string }
      notify: {
        Args: {
          p_body: string
          p_dedupe: string
          p_event: string
          p_guardian: number
          p_link?: string
          p_school: number
          p_staff: number
          p_student: number
          p_title: string
          p_vars: Json
        }
        Returns: number
      }
      notify_applicant: {
        Args: {
          p_body: string
          p_dedupe: string
          p_enquiry: number
          p_event: string
          p_link?: string
          p_school: number
          p_title: string
          p_vars: Json
        }
        Returns: number
      }
      notify_family: {
        Args: {
          p_body: string
          p_dedupe: string
          p_event: string
          p_link: string
          p_school: number
          p_student: number
          p_title: string
          p_vars: Json
        }
        Returns: number
      }
      notify_safe: {
        Args: {
          p_body: string
          p_dedupe: string
          p_event: string
          p_guardian: number
          p_link?: string
          p_school: number
          p_staff: number
          p_student: number
          p_title: string
          p_vars: Json
        }
        Returns: number
      }
      office_today: { Args: never; Returns: Json }
      online_payment_available: {
        Args: never
        Returns: {
          mode: string
          provider: string
        }[]
      }
      open_form: { Args: { p_id: number; p_student?: number }; Returns: Json }
      open_semester_registration: {
        Args: {
          p_closes: string
          p_late_fine: number
          p_late_until: string
          p_opens: string
          p_semester: number
        }
        Returns: number
      }
      open_supplementary: {
        Args: { p_student: number }
        Returns: {
          all_semesters: boolean
          course_ids: number[]
          fee_per_course: number
          for_semester_id: number
          kind: string
          registration_closes: string
          session_id: number
          session_name: string
        }[]
      }
      ops_add_titles: { Args: never; Returns: number }
      ops_grant_end: {
        Args: { p_id: number; p_remove?: boolean }
        Returns: undefined
      }
      ops_grant_set: {
        Args: {
          p_ends?: string
          p_role: string
          p_staff: number
          p_starts?: string
        }
        Returns: number
      }
      ops_my_institutions: { Args: never; Returns: Json }
      ops_nav: { Args: never; Returns: Json }
      ops_staff_options: {
        Args: never
        Returns: {
          employee_code: string
          full_name: string
          id: number
          role: string
        }[]
      }
      ops_unit_save: {
        Args: {
          p_active?: boolean
          p_code?: string
          p_id: number
          p_kind: string
          p_name: string
          p_parent?: number
        }
        Returns: number
      }
      ops_unit_staff_end: {
        Args: { p_id: number; p_remove?: boolean }
        Returns: undefined
      }
      ops_unit_staff_set: {
        Args: {
          p_ends?: string
          p_role: string
          p_staff: number
          p_starts?: string
          p_unit: number
        }
        Returns: number
      }
      org_chart: { Args: never; Returns: Json }
      overdue_fees: {
        Args: { p_before: string; p_student: number }
        Returns: number
      }
      paper_candidates: {
        Args: { p_paper: number }
        Returns: {
          student_id: number
        }[]
      }
      payment_gateway_keys: {
        Args: { p_gateway: number; p_school: number }
        Returns: {
          config: Json
          mode: string
          provider: string
          secret: string
        }[]
      }
      payment_log: {
        Args: { p_detail: Json; p_kind: string; p_public_id: string }
        Returns: undefined
      }
      payment_order_for_gateway: {
        Args: { p_public_id: string }
        Returns: {
          amount: number
          config: Json
          currency: string
          expires_at: string
          id: number
          mode: string
          payer_email: string
          payer_name: string
          payer_phone: string
          provider: string
          provider_order_id: string
          public_id: string
          school_id: number
          school_name: string
          school_slug: string
          secret: string
          status: string
          student_name: string
        }[]
      }
      pdrive_disconnect: { Args: { p_user: string }; Returns: undefined }
      pdrive_folder_forget: {
        Args: { p_path: string; p_user: string }
        Returns: undefined
      }
      pdrive_folder_get: {
        Args: { p_path: string; p_user: string }
        Returns: string
      }
      pdrive_folder_put: {
        Args: { p_folder: string; p_path: string; p_user: string }
        Returns: undefined
      }
      pdrive_get_token: {
        Args: { p_user: string }
        Returns: {
          google_email: string
          refresh_token: string
          root_folder_id: string
        }[]
      }
      pdrive_mark_broken: {
        Args: { p_reason: string; p_user: string }
        Returns: undefined
      }
      pdrive_save_connection: {
        Args: {
          p_email: string
          p_refresh: string
          p_root: string
          p_user: string
        }
        Returns: undefined
      }
      photocopy_key: { Args: { p_id: number }; Returns: string }
      photocopy_upload_ok: { Args: { p_id: number }; Returns: number }
      pin_lesson_material: {
        Args: { p_id: number; p_on: boolean }
        Returns: undefined
      }
      plan_file_deletions: { Args: never; Returns: number }
      plan_modules: { Args: { p_plan: string }; Returns: Json }
      pmsdrive_disconnect: { Args: { p_user: string }; Returns: undefined }
      pmsdrive_folder_forget: {
        Args: { p_path: string; p_user: string }
        Returns: undefined
      }
      pmsdrive_folder_get: {
        Args: { p_path: string; p_user: string }
        Returns: string
      }
      pmsdrive_folder_put: {
        Args: { p_folder: string; p_path: string; p_user: string }
        Returns: undefined
      }
      pmsdrive_get_token: {
        Args: { p_user: string }
        Returns: {
          ms_email: string
          refresh_token: string
          root_folder_id: string
        }[]
      }
      pmsdrive_mark_broken: {
        Args: { p_reason: string; p_user: string }
        Returns: undefined
      }
      pmsdrive_save_connection: {
        Args: {
          p_email: string
          p_refresh: string
          p_root: string
          p_user: string
        }
        Returns: undefined
      }
      pmsdrive_set_refresh: {
        Args: { p_refresh: string; p_user: string }
        Returns: undefined
      }
      policy_details: {
        Args: { p_school: number }
        Returns: {
          address: string
          admission_refundable: boolean
          email: string
          entity_type: string
          extra_terms: string
          grievance_name: string
          gstin: string
          higher_ed: boolean
          hostel_rule: string
          legal_name: string
          name: string
          phone: string
          refund_days: number
          transport_rule: string
          updated_at: string
          website: string
        }[]
      }
      position_place: {
        Args: { p: Database["public"]["Tables"]["staff_position"]["Row"] }
        Returns: string
      }
      positions_here: {
        Args: never
        Returns: {
          acting: boolean
          created_at: string
          department_id: number | null
          ends_on: string | null
          id: number
          programme_id: number | null
          school_id: number
          staff_id: number
          starts_on: string
          title_id: number
          unit_id: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "staff_position"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      post_course_announcement: {
        Args: {
          p_body: string
          p_course: number
          p_semester: number
          p_title: string
        }
        Returns: number
      }
      post_fees_to_finance: { Args: { p_school?: number }; Returns: number }
      post_reply: {
        Args: { p_anonymous?: boolean; p_body: string; p_thread: number }
        Returns: number
      }
      post_thread: {
        Args: {
          p_anonymous?: boolean
          p_body: string
          p_course: number
          p_kind?: string
          p_section_only?: boolean
          p_semester: number
          p_tags?: string[]
          p_title: string
          p_week?: number
        }
        Returns: number
      }
      prepare_admit_cards: {
        Args: { p_section: number; p_session: number; p_student?: number }
        Returns: {
          admission_no: string
          class_label: string
          photo_path: string
          reason: string
          roll_no: number
          student_id: number
          student_name: string
          subject_ids: number[]
          verify_token: string
          withheld: boolean
        }[]
      }
      prepare_supp_admit_cards: {
        Args: { p_session: number }
        Returns: {
          admission_no: string
          class_label: string
          photo_path: string
          reason: string
          roll_no: number
          student_id: number
          student_name: string
          subject_ids: number[]
          verify_token: string
          withheld: boolean
        }[]
      }
      programme_credits: {
        Args: { p_programme: number }
        Returns: {
          courses: number
          credits: number
          semester_no: number
        }[]
      }
      programme_po_attainment: {
        Args: { p_programme: number; p_year?: number }
        Returns: {
          attainment: number
          code: string
          kind: string
          mapped_cos: number
          measured_cos: number
          po_id: number
          statement: string
        }[]
      }
      promotable_classes: {
        Args: { p_from_year: number; p_to_year: number }
        Returns: {
          class_id: number
          class_level: number
          class_name: string
          promoted: number
          students: number
        }[]
      }
      promote_waitlist: {
        Args: { p_class: number; p_exclude?: number; p_year: number }
        Returns: number
      }
      promotion_roster: {
        Args: { p_class: number; p_from_year: number; p_to_year: number }
        Returns: {
          full_name: string
          outcome: string
          roll_no: number
          section_id: number
          section_name: string
          status: string
          student_id: number
          to_section_id: number
        }[]
      }
      promotion_summary: {
        Args: { p_to_year: number }
        Returns: {
          class_id: number
          class_level: number
          class_name: string
          graduated: number
          promoted: number
          retained: number
          total: number
          transferred: number
        }[]
      }
      prove_login_email: { Args: { p_email: string }; Returns: number }
      publish_form: {
        Args: { p_id: number; p_publish: boolean }
        Returns: undefined
      }
      publish_report_cards: {
        Args: {
          p_section: number
          p_students?: number[]
          p_term: number
          p_year: number
        }
        Returns: number
      }
      publish_semester_results: {
        Args: {
          p_revise_reason?: string
          p_section: number
          p_semester: number
        }
        Returns: number
      }
      publish_supplementary: { Args: { p_session: number }; Returns: number }
      publish_test: {
        Args: { p_id: number; p_publish: boolean }
        Returns: undefined
      }
      purge_old_pings: { Args: never; Returns: number }
      question_paper_key: {
        Args: { p_paper?: number; p_qp: number }
        Returns: string
      }
      question_paper_log: {
        Args: { p_qp: number }
        Returns: {
          at: string
          campus: string
          who: string
        }[]
      }
      question_paper_upload_ok: { Args: { p_qp: number }; Returns: number }
      queue_attendance_missing: { Args: never; Returns: number }
      queue_fee_due_reminders: { Args: never; Returns: number }
      raise_instalment: {
        Args: { p_class?: number; p_instalment: number; p_section?: number }
        Returns: number
      }
      rank_list: {
        Args: { p_programme?: number; p_semester: number }
        Returns: {
          admission_no: string
          programme: string
          rank: number
          semester_no: number
          sgpa: number
          student_id: number
          student_name: string
        }[]
      }
      reapply_revaluations: {
        Args: { p_semester: number; p_students: number[] }
        Returns: undefined
      }
      receive_transfer: {
        Args: { p_id: number; p_note: string; p_ok: boolean }
        Returns: undefined
      }
      recommend_promotion: {
        Args: { p_from_year: number; p_rows: Json; p_to_year: number }
        Returns: number
      }
      recompute_cgpa: { Args: { p_student: number }; Returns: undefined }
      recompute_route_distances: {
        Args: { p_route: number }
        Returns: undefined
      }
      record_dose: {
        Args: {
          p_at: string
          p_medicine: number
          p_note?: string
          p_status: string
        }
        Returns: undefined
      }
      refresh_cgpa: { Args: { p_students: number[] }; Returns: undefined }
      refresh_semester_line: {
        Args: { p_semester: number; p_student: number }
        Returns: undefined
      }
      refresh_slippage_flags: {
        Args: { p_threshold?: number; p_window?: number }
        Returns: number
      }
      refund_payment_order: {
        Args: {
          p_amount: number
          p_kind?: string
          p_public_id: string
          p_ref: string
        }
        Returns: {
          message: string
          ok: boolean
        }[]
      }
      register_backlogs: {
        Args: { p_course?: number; p_session: number; p_student?: number }
        Returns: number
      }
      register_core_courses: { Args: { p_semester: number }; Returns: number }
      register_course: {
        Args: { p_pc: number; p_semester: number; p_student: number }
        Returns: string
      }
      register_for_exam: {
        Args: { p_session: number; p_student?: number }
        Returns: number
      }
      register_for_semester: {
        Args: { p_semester: number; p_student: number }
        Returns: Json
      }
      register_repeat_course: {
        Args: {
          p_pc: number
          p_section?: number
          p_semester: number
          p_student: number
        }
        Returns: string
      }
      registration_report: {
        Args: { p_semester: number }
        Returns: {
          approved: number
          department: string
          electives_open: number
          held: number
          open: number
          programme: string
          registered: number
          section: string
          section_id: number
          total: number
        }[]
      }
      reject_registrations: {
        Args: { p_ids: number[]; p_reason: string; p_semester: number }
        Returns: number
      }
      relax_apply: { Args: { p_id: number }; Returns: undefined }
      relax_can_act: { Args: { p_id: number }; Returns: boolean }
      relax_chain_ok: { Args: { c: Json }; Returns: boolean }
      relax_notify: { Args: { p_id: number }; Returns: undefined }
      relax_step_staff: { Args: { p_id: number }; Returns: number[] }
      relax_step_vacant: { Args: { p_id: number }; Returns: boolean }
      release_admission_seat: {
        Args: { p_enquiry: number }
        Returns: undefined
      }
      release_login_email: {
        Args: { p_email: string; p_keep: string }
        Returns: undefined
      }
      remove_course_prerequisite: { Args: { p_id: number }; Returns: undefined }
      remove_geo_zone: { Args: { p_id: number }; Returns: undefined }
      remove_lesson_material: { Args: { p_id: number }; Returns: undefined }
      remove_library_link: { Args: { p_id: number }; Returns: undefined }
      remove_prerequisite_waiver: {
        Args: { p_course: number; p_student: number }
        Returns: undefined
      }
      render_template: {
        Args: { p_text: string; p_vars: Json }
        Returns: string
      }
      repeat_issues: {
        Args: { p_semester: number }
        Returns: {
          course_code: string
          issue: string
          student_id: number
          student_name: string
        }[]
      }
      report_incident: {
        Args: { p_description: string; p_seat: number }
        Returns: number
      }
      report_scheme_for: {
        Args: { p_section: number; p_year: number }
        Returns: number
      }
      report_term_names: { Args: { p_scheme: number }; Returns: Json }
      report_test_leave: { Args: { p_attempt: number }; Returns: Json }
      request_attendance_correction: {
        Args: {
          p_date: string
          p_period: number
          p_reason: string
          p_student: number
          p_subject: number
        }
        Returns: number
      }
      request_campus_transfer: {
        Args: { p_reason: string; p_student: number; p_to: number }
        Returns: number
      }
      request_relaxation: {
        Args: {
          p_date: string
          p_kind: string
          p_override?: boolean
          p_reason: string
          p_section: number
          p_student: number
          p_subject: number
          p_until: string
        }
        Returns: number
      }
      request_revaluation: {
        Args: { p_kind: string; p_result: number }
        Returns: number
      }
      request_transcript: {
        Args: {
          p_address?: string
          p_copies: number
          p_delivery?: string
          p_purpose: string
          p_sealed: boolean
          p_student: number
        }
        Returns: number
      }
      requested_school_id: { Args: never; Returns: number }
      resolve_payment_order: {
        Args: { p_note: string; p_order: number }
        Returns: undefined
      }
      respond_offer: {
        Args: { p_accept: boolean; p_token: string }
        Returns: string
      }
      result_hold: {
        Args: { p_semester: number; p_student: number }
        Returns: string
      }
      result_hold_reason: {
        Args: { p_fees?: boolean; p_semester: number; p_student: number }
        Returns: string
      }
      resync_exam_copies: { Args: { p_session: number }; Returns: Json }
      review_attempt: { Args: { p_attempt: number }; Returns: Json }
      revoke_relaxation: {
        Args: { p_id: number; p_reason: string }
        Returns: undefined
      }
      revoke_short_student: {
        Args: { p_session: number; p_student: number }
        Returns: undefined
      }
      revoke_transcript: { Args: { p_id: number }; Returns: undefined }
      run_access_log: { Args: never; Returns: string }
      run_file_retention: { Args: never; Returns: string }
      save_backlog_batch: {
        Args: {
          p_course: number
          p_id: number
          p_name: string
          p_note?: string
          p_semester: number
          p_teachers: number[]
        }
        Returns: number
      }
      save_backlog_marks: {
        Args: {
          p_absent: boolean[]
          p_batch: number
          p_date: string
          p_marks: number[]
          p_max: number
          p_name: string
          p_students: number[]
          p_type: number
        }
        Returns: number
      }
      save_booklets: {
        Args: {
          p_booklets: string[]
          p_extra: number[]
          p_late: boolean[]
          p_seats: number[]
        }
        Returns: number
      }
      save_contact_card: {
        Args: {
          p_email: string
          p_hours: string
          p_phone: string
          p_room: string
          p_staff: number
        }
        Returns: undefined
      }
      save_course_prerequisite: {
        Args: { p_course: number; p_kind?: string; p_needs: number }
        Returns: number
      }
      save_elective_preferences: {
        Args: {
          p_group: string
          p_pcs: number[]
          p_semester: number
          p_student: number
        }
        Returns: number
      }
      save_form: { Args: { p: Json; p_id: number }; Returns: number }
      save_generated_timetable: {
        Args: { p_rows: Json; p_sections: number[]; p_year: number }
        Returns: number
      }
      save_geo_zone: {
        Args: {
          p_id: number
          p_lat: number
          p_lng: number
          p_name: string
          p_radius: number
        }
        Returns: number
      }
      save_library_link: {
        Args: {
          p_id: number
          p_kind: string
          p_note: string
          p_title: string
          p_url: string
        }
        Returns: number
      }
      save_payment_profile: {
        Args: { p: Json; p_bank_account?: string; p_pan?: string }
        Returns: undefined
      }
      save_report_entries: {
        Args: { p_rows: Json; p_term: number; p_year: number }
        Returns: number
      }
      save_report_scheme: { Args: { p: Json }; Returns: number }
      save_script_marks: {
        Args: { p_absent: boolean[]; p_ids: number[]; p_marks: number[] }
        Returns: number
      }
      save_section_batches: {
        Args: { p_batches: Json; p_section: number }
        Returns: number
      }
      save_supp_marks: {
        Args: { p_absent: boolean[]; p_ids: number[]; p_marks: number[] }
        Returns: number
      }
      save_syllabus: {
        Args: { p_class: number; p_subject: number; p_units: Json }
        Returns: number
      }
      save_test: { Args: { p: Json; p_id: number }; Returns: number }
      save_test_answer: {
        Args: { p_attempt: number; p_question: number; p_value: Json }
        Returns: undefined
      }
      scan_student_card: {
        Args: { p_token: string }
        Returns: {
          class_label: string
          message: string
          ok: boolean
          photo: string
          status: string
          student_name: string
        }[]
      }
      school_overview: {
        Args: { p_year: number }
        Returns: {
          attendance_pct: number
          avg_percent: number
          slippage: number
          students: number
        }[]
      }
      school_report_summary: {
        Args: {
          p_end?: string
          p_exam?: string
          p_start?: string
          p_year: number
        }
        Returns: {
          avg_percent: number
          present: number
          section_id: number
          student_id: number
          total: number
        }[]
      }
      script_progress: {
        Args: { p_session: number }
        Returns: {
          allotted: number
          class_name: string
          decoded: number
          exam_date: string
          marked: number
          paper_id: number
          scripts: number
          subject: string
        }[]
      }
      seating_chart: {
        Args: { p_session: number }
        Returns: {
          admission_no: string
          exam_date: string
          invigilators: string
          needs: string
          room: string
          seat_label: string
          seat_no: number
          starts_at: string
          student_name: string
        }[]
      }
      section_attendance_range: {
        Args: {
          p_end: string
          p_section: number
          p_start: string
          p_year: number
        }
        Returns: {
          full_name: string
          present: number
          roll_no: number
          student_id: number
          total: number
        }[]
      }
      section_comparison: {
        Args: { p_class: number; p_subject: number; p_year: number }
        Returns: {
          avg_percent: number
          n_students: number
          section_id: number
          section_name: string
        }[]
      }
      section_department: { Args: { p_section: number }; Returns: number }
      section_in_semester: {
        Args: { p_semester: number; p_student: number }
        Returns: number
      }
      section_repeaters: {
        Args: { p_section: number; p_subject: number }
        Returns: {
          admission_no: string
          own_section: string
          student_id: number
          student_name: string
        }[]
      }
      section_working_days: {
        Args: { p_section: number; p_year: number }
        Returns: number
      }
      sections_marked_on: { Args: { p_date: string }; Returns: number }
      seed_position_titles: { Args: { p_school: number }; Returns: number }
      seed_staff_leave_types: { Args: { p_school: number }; Returns: undefined }
      semester_backlogs: {
        Args: { p_semester: number }
        Returns: {
          admission_no: string
          attempts: number
          course_code: string
          course_id: number
          course_name: string
          student_id: number
          student_name: string
        }[]
      }
      semester_reg_blockers: {
        Args: { p_semester: number; p_student: number }
        Returns: string[]
      }
      semester_registration_board: {
        Args: { p_section: number; p_semester: number; p_status?: string }
        Returns: {
          admission_no: string
          approved_at: string
          courses: number
          credits: number
          groups_open: number
          holds: string[]
          late: boolean
          late_fine: number
          min_credits: number
          office_hold: string
          prereq_missing: string
          registered_at: string
          roll_no: number
          section: string
          section_id: number
          status: string
          student_id: number
          student_name: string
        }[]
      }
      semester_registration_sections: {
        Args: { p_semester: number }
        Returns: {
          approved: number
          held: number
          open: number
          registered: number
          section: string
          section_id: number
          total: number
        }[]
      }
      send_notification_digests: { Args: never; Returns: number }
      send_test_notification: { Args: never; Returns: number }
      send_test_to_campuses: {
        Args: { p_campuses: number[]; p_test: number }
        Returns: Json
      }
      session_open_backlogs: { Args: { p_session: number }; Returns: number }
      session_question_papers: {
        Args: { p_session: number }
        Returns: {
          can_manage: boolean
          central: boolean
          class_name: string
          ends_at: string
          exam_date: string
          has_file: boolean
          moderator: string
          moderator_id: number
          note: string
          paper_id: number
          qp_id: number
          release_minutes: number
          setter: string
          setter_id: number
          starts_at: string
          status: string
          subject: string
        }[]
      }
      session_seats: {
        Args: { p_section?: number; p_session: number; p_student?: number }
        Returns: {
          exam_date: string
          room: string
          seat_label: string
          seat_no: number
          starts_at: string
          student_id: number
        }[]
      }
      set_accreditation_settings: {
        Args: { p_registrar: boolean; p_target: number }
        Returns: undefined
      }
      set_active_gateway: {
        Args: { p_connected: string[]; p_gateway: number }
        Returns: undefined
      }
      set_admission_rules: {
        Args: { p_auto: boolean; p_fee: number; p_offer_days: number }
        Returns: undefined
      }
      set_attendance_rules: {
        Args: {
          p_chain: Json
          p_cutoff: string
          p_days: number
          p_floor: number
          p_hold_fees: boolean
          p_minimum: number
          p_mode: string
        }
        Returns: undefined
      }
      set_backlog_batch_members: {
        Args: { p_batch: number; p_students: number[] }
        Returns: number
      }
      set_campus_test: {
        Args: {
          p_closes: string
          p_location: string
          p_opens: string
          p_publish: boolean
          p_test: number
          p_zones: number[]
        }
        Returns: undefined
      }
      set_cia_signoff_required: {
        Args: { p_required: boolean }
        Returns: undefined
      }
      set_condonation_fee: { Args: { p_fee: number }; Returns: undefined }
      set_course_announce_parents: {
        Args: { p_on: boolean }
        Returns: undefined
      }
      set_course_backlog_mode: {
        Args: { p_course: number; p_mode: string }
        Returns: undefined
      }
      set_course_change_rules: {
        Args: {
          p_max_attempts: number
          p_redo: boolean
          p_repeat_fee: number
          p_withdraw_core: boolean
        }
        Returns: undefined
      }
      set_course_shared_seats: {
        Args: { p_course: number; p_limit: number }
        Returns: undefined
      }
      set_course_ta: {
        Args: {
          p_course: number
          p_on: boolean
          p_semester: number
          p_student: number
        }
        Returns: undefined
      }
      set_current_semester: { Args: { p_semester: number }; Returns: undefined }
      set_duty_role: {
        Args: { p_duty: number; p_role: string }
        Returns: undefined
      }
      set_elective_mode: {
        Args: { p_mode: string; p_semester: number }
        Returns: undefined
      }
      set_erp_coordinator: {
        Args: { p_on: boolean; p_staff: number }
        Returns: undefined
      }
      set_exam_rates: {
        Args: { p_rates: Json; p_session: number }
        Returns: undefined
      }
      set_exam_rules: {
        Args: {
          p_mult: number
          p_offset: number
          p_retotal_fee: number
          p_reval_fee: number
          p_school?: number
          p_window: number
        }
        Returns: undefined
      }
      set_hostel_warden: {
        Args: { p_hostel: number; p_staff: number }
        Returns: undefined
      }
      set_management_title: { Args: { p_title: string }; Returns: undefined }
      set_medical_officer: {
        Args: { p_on: boolean; p_staff: number }
        Returns: undefined
      }
      set_notification_pref: {
        Args: { p_event: string; p_mode: string }
        Returns: undefined
      }
      set_notification_secret: {
        Args: { p_channel: string; p_secret: string }
        Returns: undefined
      }
      set_notify_guardians: { Args: { p_on: boolean }; Returns: undefined }
      set_own_teacher_evaluation: {
        Args: { p_on: boolean }
        Returns: undefined
      }
      set_payment_gateway_config: {
        Args: { p_config: Json; p_gateway: number }
        Returns: undefined
      }
      set_payment_gateway_keys: {
        Args: { p_config: Json; p_gateway: number; p_secret: string }
        Returns: undefined
      }
      set_payment_gateway_secret: {
        Args: { p_gateway: number; p_secret: string }
        Returns: undefined
      }
      set_payment_order_ref: {
        Args: { p_provider_order_id: string; p_public_id: string }
        Returns: undefined
      }
      set_photocopy_fee: { Args: { p_fee: number }; Returns: undefined }
      set_register_numbers: { Args: { p_rows: Json }; Returns: number }
      set_registrar_accreditation: {
        Args: { p_on: boolean }
        Returns: undefined
      }
      set_registration_hold: {
        Args: { p_reason: string; p_semester: number; p_student: number }
        Returns: undefined
      }
      set_report_assignment: {
        Args: {
          p_class: number
          p_scheme: number
          p_section: number
          p_year: number
        }
        Returns: undefined
      }
      set_shortage_rule: {
        Args: { p_rule: string; p_session: number }
        Returns: number
      }
      set_student_mentor: {
        Args: { p_staff: number; p_student: number }
        Returns: undefined
      }
      set_student_views: {
        Args: { p_fees: boolean; p_leave: boolean }
        Returns: undefined
      }
      set_subject_attendance: {
        Args: {
          p_count: string
          p_lock?: boolean
          p_minimum: number
          p_parts?: Json
          p_subject: number
        }
        Returns: undefined
      }
      set_subject_components: {
        Args: { p_components: string[]; p_subject: number }
        Returns: undefined
      }
      set_test_invigilators: {
        Args: { p_staff: number[]; p_test: number }
        Returns: undefined
      }
      set_timetable_consecutive: { Args: { p_max: number }; Returns: undefined }
      set_timetable_rules: {
        Args: { p_ct_first: boolean; p_days: number[]; p_max: number }
        Returns: undefined
      }
      set_timetable_shape: {
        Args: { p_blocked: Json; p_day_periods: Json }
        Returns: undefined
      }
      set_transcript_fee: { Args: { p_fee: number }; Returns: undefined }
      set_transfer_fee: { Args: { p_fee: number }; Returns: undefined }
      set_transport_head: {
        Args: { p_on: boolean; p_staff: number }
        Returns: undefined
      }
      set_withdraw_until: {
        Args: { p_date: string; p_semester: number }
        Returns: undefined
      }
      set_workload_limits: {
        Args: { p_max: number; p_min: number }
        Returns: undefined
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      sibling_campuses: {
        Args: never
        Returns: {
          id: number
          name: string
        }[]
      }
      sibling_rank: {
        Args: { p_student: number; p_year: number }
        Returns: number
      }
      sign_cia: {
        Args: {
          p_section: number
          p_semester: number
          p_subject: number
          p_undo?: boolean
        }
        Returns: undefined
      }
      sign_in_options: {
        Args: { p_slug: string }
        Returns: {
          methods: string[]
          storage_follows: boolean
        }[]
      }
      sign_in_settings_get: { Args: never; Returns: Json }
      sign_in_settings_set: {
        Args: { p_methods: string[]; p_storage_follows: boolean }
        Returns: undefined
      }
      signatory: {
        Args: { p_type: string }
        Returns: {
          name: string
          title: string
        }[]
      }
      similar_threads: {
        Args: { p_course: number; p_semester: number; p_title: string }
        Returns: {
          answered: boolean
          id: number
          reply_count: number
          title: string
        }[]
      }
      slot_candidates: {
        Args: { p_date: string; p_session: number; p_start: string }
        Returns: {
          sort_key: string
          student_id: number
        }[]
      }
      staff_attendance_month: {
        Args: { p_month: string }
        Returns: {
          absent: number
          full_name: string
          half_day: number
          late: number
          leave: number
          present: number
          role: string
          staff_id: number
          unmarked: number
          working_days: number
        }[]
      }
      staff_attendance_register: {
        Args: { p_date: string }
        Returns: {
          full_name: string
          holiday: string
          in_time: string
          note: string
          on_leave: boolean
          out_time: string
          role: string
          saved: boolean
          staff_id: number
          status: string
        }[]
      }
      staff_away: {
        Args: { p_date: string; p_staff: number }
        Returns: boolean
      }
      staff_sees_student: { Args: { p_student: number }; Returns: boolean }
      staff_titles: { Args: { p_staff: number }; Returns: string }
      start_test: {
        Args: { p_code?: string; p_test: number; p_where?: Json }
        Returns: Json
      }
      statistics_for: { Args: { p_school: number }; Returns: Json }
      stop_medicine: { Args: { p_id: number }; Returns: undefined }
      storage_usage: {
        Args: { p_school: number }
        Returns: {
          bytes: number
          files: number
          provider: string
        }[]
      }
      student_backlogs: {
        Args: { p_student: number }
        Returns: {
          attempts: number
          course_code: string
          course_id: number
          course_name: string
          credits: number
          last_grade: string
          semester_id: number
          semester_no: number
        }[]
      }
      student_consolidated: {
        Args: { p_student: number }
        Returns: {
          attempt: number
          campus: string
          course_code: string
          course_name: string
          credits: number
          grade: string
          kind: string
          passed: boolean
          point: number
          semester_id: number
          semester_no: number
        }[]
      }
      student_copy_key: {
        Args: {
          p_body: string
          p_event: string
          p_student: number
          p_title: string
          p_vars: Json
        }
        Returns: string
      }
      student_semester: {
        Args: { p_semester: number; p_student: number }
        Returns: {
          programme_id: number
          semester_no: number
        }[]
      }
      student_standing:
        | {
            Args: { p_student: number }
            Returns: {
              backlogs: number
              cgpa: number
              credits_earned: number
            }[]
          }
        | {
            Args: { p_student: number; p_year: number }
            Returns: {
              class_avg: number
              class_rank: number
              class_size: number
              section_avg: number
              section_rank: number
              section_size: number
              student_avg: number
            }[]
          }
      student_supp_results: {
        Args: { p_student: number }
        Returns: {
          attempt: number
          counts: boolean
          course_code: string
          course_name: string
          credits: number
          grade: string
          kind: string
          passed: boolean
          point: number
          published_on: string
          session_id: number
          session_name: string
        }[]
      }
      student_today: { Args: never; Returns: Json }
      subject_is_elective: { Args: { p_subject: number }; Returns: boolean }
      submit_form: {
        Args: { p_answers: Json; p_id: number; p_student?: number }
        Returns: undefined
      }
      submit_marks_for_approval: {
        Args: { p_assessment: number; p_submit: boolean }
        Returns: undefined
      }
      submit_question_paper: {
        Args: { p_key: string; p_qp: number }
        Returns: undefined
      }
      submit_test: { Args: { p_attempt: number }; Returns: Json }
      substitution_candidates: {
        Args: { p_date: string; p_slot: number }
        Returns: {
          full_name: string
          lessons_today: number
          staff_id: number
          teaches_section: boolean
          teaches_subject: boolean
        }[]
      }
      substitution_needs: {
        Args: { p_date: string }
        Returns: {
          absent_name: string
          absent_staff_id: number
          end_time: string
          period_label: string
          period_no: number
          section_label: string
          slot_id: number
          start_time: string
          subject: string
          substitute_id: number
          substitute_name: string
          substitution_id: number
        }[]
      }
      supply_photocopy: {
        Args: { p_id: number; p_key: string }
        Returns: undefined
      }
      support_access_for: {
        Args: { p_email: string; p_school: number }
        Returns: {
          can_write: boolean
          expires_at: string
          grant_id: number
          officer_id: number
          officer_name: string
        }[]
      }
      support_access_info: { Args: never; Returns: Json }
      support_grant_access: {
        Args: { p_hours: number; p_officer: number; p_write?: boolean }
        Returns: number
      }
      support_log_activity: {
        Args: {
          p_detail?: Json
          p_email: string
          p_kind: string
          p_label: string
          p_school: number
        }
        Returns: undefined
      }
      support_my_institutions: {
        Args: { p_email: string }
        Returns: {
          can_write: boolean
          expires_at: string
          grant_id: number
          requested_at: string
          school_id: number
          school_name: string
          slug: string
          university_name: string
        }[]
      }
      support_request_access: {
        Args: { p_email: string; p_note?: string; p_school: number }
        Returns: number
      }
      support_revoke: { Args: { p_grant: number }; Returns: undefined }
      swap_duty: {
        Args: { p_duty: number; p_staff: number }
        Returns: undefined
      }
      switch_role: { Args: { p_role: string }; Returns: boolean }
      syllabus_progress: {
        Args: { p_section: number; p_subject: number }
        Returns: {
          covered_on: string
          topic: string
          topic_id: number
          topic_seq: number
          unit: string
          unit_id: number
          unit_seq: number
        }[]
      }
      take_deliveries: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          channel: string
          config: Json
          external_id: string
          id: number
          provider: string
          school_id: number
          secret: string
          subject: string
          to_address: string
        }[]
      }
      talk_accept: { Args: { p_reply: number }; Returns: boolean }
      talk_category_save: {
        Args: {
          p_answers: boolean
          p_archived: boolean
          p_id: number
          p_name: string
          p_sort: number
          p_staff_only: boolean
        }
        Returns: number
      }
      talk_delete: {
        Args: { p_reply: number; p_thread: number }
        Returns: undefined
      }
      talk_edit: {
        Args: {
          p_body: string
          p_reply: number
          p_thread: number
          p_title: string
        }
        Returns: undefined
      }
      talk_flag: {
        Args: { p_reason: string; p_reply: number; p_thread: number }
        Returns: undefined
      }
      talk_follow: {
        Args: { p_on: boolean; p_thread: number }
        Returns: boolean
      }
      talk_home: { Args: never; Returns: Json }
      talk_host_check: { Args: { p_label: string }; Returns: string }
      talk_host_entry: { Args: { p_label: string }; Returns: Json }
      talk_hosts: { Args: never; Returns: string[] }
      talk_mark_all_read: { Args: never; Returns: undefined }
      talk_mark_read: { Args: { p_thread: number }; Returns: undefined }
      talk_mention_search: {
        Args: { p_q: string }
        Returns: {
          campus: string
          key: string
          name: string
          role: string
        }[]
      }
      talk_moderate: {
        Args: {
          p_action: string
          p_campuses?: number[]
          p_category?: number
          p_reason?: string
          p_reply: number
          p_tags?: string[]
          p_thread: number
        }
        Returns: undefined
      }
      talk_moderator_set: {
        Args: {
          p_campus: number
          p_kind: string
          p_on: boolean
          p_person: number
        }
        Returns: undefined
      }
      talk_people: {
        Args: { p_q: string }
        Returns: {
          detail: string
          home: string
          id: number
          kind: string
          name: string
        }[]
      }
      talk_post_history: {
        Args: { p_reply?: number; p_thread: number }
        Returns: {
          at: string
          body: string
          by_name: string
          kind: string
          title: string
        }[]
      }
      talk_post_reply: {
        Args: { p_body: string; p_thread: number }
        Returns: number
      }
      talk_post_thread: {
        Args: {
          p_body: string
          p_campuses?: number[]
          p_category: number
          p_tags?: string[]
          p_title: string
        }
        Returns: number
      }
      talk_settings: { Args: never; Returns: Json }
      talk_settings_save: {
        Args: {
          p_color: string
          p_description: string
          p_edit_hours?: number
          p_host?: string
          p_name: string
          p_staff: boolean
          p_students: boolean
        }
        Returns: undefined
      }
      talk_thread_view: { Args: { p_thread: number }; Returns: Json }
      talk_threads: {
        Args: {
          p_campus?: number
          p_category?: number
          p_filter?: string
          p_offset?: number
          p_q?: string
          p_sort?: string
          p_tag?: number
        }
        Returns: {
          accepted: boolean
          author: string
          author_campus: string
          author_role: string
          category: string
          category_id: number
          created_at: string
          deleted: boolean
          edited: boolean
          flags: number
          hidden: boolean
          id: number
          last_activity_at: string
          locked: boolean
          mine: boolean
          pinned: boolean
          reply_count: number
          snippet: string
          tags: Json
          title: string
          unread: boolean
          upvotes: number
          voted: boolean
        }[]
      }
      talk_unread_count: { Args: never; Returns: number }
      talk_vote: {
        Args: { p_reply?: number; p_thread: number }
        Returns: boolean
      }
      teacher_my_day: { Args: never; Returns: Json }
      tell_timetable_saved: { Args: { p_sections: number[] }; Returns: number }
      tenant_prefix: { Args: { p_school: number }; Returns: string }
      term_locked: {
        Args: { p_section: number; p_term: number; p_year: number }
        Returns: boolean
      }
      test_advance: {
        Args: { p_attempt: number; p_pos: number }
        Returns: number
      }
      test_campuses: {
        Args: { p_test: number }
        Returns: {
          copy_id: number
          id: number
          name: string
          published: boolean
          started: number
        }[]
      }
      test_events: {
        Args: { p_attempt: number }
        Returns: {
          at: string
          data: Json
          kind: string
        }[]
      }
      test_for_teacher: { Args: { p_id: number }; Returns: Json }
      test_invigilator_ids: { Args: { p_test: number }; Returns: number[] }
      test_monitor: {
        Args: { p_test: number }
        Returns: {
          accuracy: number
          answered: number
          attempt_id: number
          attempt_no: number
          attempts: number
          auto_reason: string
          deadline: string
          device: string
          dist: number
          inside: boolean
          ip: string
          last_seen: string
          lat: number
          leaves: number
          lng: number
          loc_at: string
          loc_off: boolean
          on_page: boolean
          online: boolean
          outside_count: number
          questions: number
          roll_no: number
          score: number
          seconds_used: number
          section: string
          start_dist: number
          start_inside: boolean
          started_at: string
          status: string
          student_id: number
          student_name: string
          submitted_at: string
          total: number
          viewing: number
        }[]
      }
      test_next: { Args: { p_attempt: number }; Returns: Json }
      test_ping: {
        Args: {
          p_acc?: number
          p_attempt: number
          p_lat?: number
          p_lng?: number
          p_pos: number
          p_visible: boolean
        }
        Returns: Json
      }
      test_results: {
        Args: { p_test: number }
        Returns: {
          attempt_id: number
          attempt_no: number
          leaves: number
          pass_marks: number
          score: number
          section: string
          student_id: number
          student_name: string
          submitted_at: string
          to_mark: number
          total: number
        }[]
      }
      test_summary: { Args: { p_test: number }; Returns: Json }
      thread_view: { Args: { p_thread: number }; Returns: Json }
      top_performers: {
        Args: {
          p_limit?: number
          p_section: number
          p_subject?: number
          p_year: number
        }
        Returns: {
          avg_percent: number
          n_marks: number
          student_id: number
          student_name: string
        }[]
      }
      top_performers_class: {
        Args: {
          p_class: number
          p_limit?: number
          p_subject?: number
          p_year: number
        }
        Returns: {
          avg_percent: number
          n_marks: number
          section_name: string
          student_id: number
          student_name: string
        }[]
      }
      transfer_mapping: {
        Args: { p_from_student: number; p_to: number }
        Returns: {
          code: string
          credits: number
          from_course_id: number
          grade: string
          name: string
          suggested: number
        }[]
      }
      transfer_position: {
        Args: {
          p_acting?: boolean
          p_id: number
          p_on: string
          p_to_staff: number
        }
        Returns: number
      }
      transfer_request_students: {
        Args: never
        Returns: {
          admission_no: string
          full_name: string
          id: number
        }[]
      }
      transfer_student: {
        Args: {
          p_admission_no: string
          p_allow_partial?: boolean
          p_from: number
          p_map?: Json
          p_note?: string
          p_section: number
          p_to: number
        }
        Returns: Json
      }
      transport_head_summary: { Args: never; Returns: Json }
      tuition_paid: {
        Args: { p_fy_start: string; p_student: number }
        Returns: {
          paid: number
          tuition: number
        }[]
      }
      udise_student_rows: {
        Args: { p_section?: number }
        Returns: {
          aadhaar_last4: string
          aadhaar_name: string
          aay: boolean
          address: string
          admission_date: string
          admission_no: string
          apaar_id: string
          blood_group: string
          bpl: boolean
          class_name: string
          cwsn: boolean
          cwsn_note: string
          disability_type: string
          disadvantaged: boolean
          dob: string
          email: string
          facilities: string[]
          father_name: string
          gender: string
          guardian_name: string
          height_cm: number
          medium: string
          minority: string
          missing: string[]
          mobile: string
          mother_name: string
          mother_tongue: string
          nationality: string
          pen: string
          pincode: string
          prev_attendance_days: number
          prev_percent: number
          prev_result: string
          previous_school: string
          religion: string
          roll_no: number
          rte_admission: boolean
          section_name: string
          social_category: string
          stream: string
          student_name: string
          udid_no: string
          weight_kg: number
        }[]
      }
      unit_ancestors: { Args: { p_unit: number }; Returns: number[] }
      unit_descendants: { Args: { p_unit: number }; Returns: number[] }
      university_evaluators: {
        Args: { p_school: number }
        Returns: {
          campus: string
          name: string
          staff_id: number
        }[]
      }
      university_exam_overview: {
        Args: never
        Returns: {
          campus: string
          campus_id: number
          exams_this_year: number
          malpractice_open: number
          results_published: number
          revaluations_open: number
          scripts_pending: number
          supplementary_waiting: number
        }[]
      }
      university_org_chart: { Args: never; Returns: Json }
      university_overview: {
        Args: never
        Returns: {
          campus_id: number
          campus_name: string
          slug: string
          staff: number
          status: string
          students: number
        }[]
      }
      university_school_ids: { Args: never; Returns: number[] }
      university_school_ids_university: { Args: never; Returns: number[] }
      university_statistics: { Args: never; Returns: Json }
      university_test_summary: {
        Args: { p_test: number }
        Returns: {
          average: number
          average_percent: number
          campus: string
          is_source: boolean
          passed: number
          published: boolean
          started: number
          students: number
          submitted: number
          test_id: number
          total: number
        }[]
      }
      university_tests: {
        Args: never
        Returns: {
          closes_at: string
          copies: number
          id: number
          opens_at: string
          published: boolean
          subject: string
          title: string
        }[]
      }
      use_membership: { Args: { p_school: number }; Returns: boolean }
      verify_admit_card: {
        Args: { p_token: string }
        Returns: {
          class_label: string
          exam_name: string
          school_name: string
          student_name: string
          valid: boolean
        }[]
      }
      verify_certificate: {
        Args: { p_token: string }
        Returns: {
          admission_no: string
          copies: number
          issued_on: string
          kind: string
          number: string
          school_name: string
          school_place: string
          source: string
          status: string
          student_name: string
        }[]
      }
      verify_grade_card: {
        Args: { p_token: string }
        Returns: {
          cgpa: number
          programme: string
          published_on: string
          school_name: string
          semester_no: number
          sgpa: number
          student_name: string
          valid: boolean
        }[]
      }
      verify_id_card: {
        Args: { p_token: string }
        Returns: {
          class_label: string
          reason: string
          school_name: string
          school_place: string
          student_name: string
          valid: boolean
          year_name: string
        }[]
      }
      verify_report_card: {
        Args: { p_token: string }
        Returns: {
          class_label: string
          published_on: string
          reason: string
          school_name: string
          student_name: string
          term_name: string
          valid: boolean
          year_name: string
        }[]
      }
      verify_transcript: {
        Args: { p_token: string }
        Returns: {
          cgpa: number
          credits: number
          issued_on: string
          programme: string
          school_name: string
          semesters: string
          serial: string
          student_name: string
          valid: boolean
        }[]
      }
      waitlist_application: { Args: { p_enquiry: number }; Returns: number }
      waive_missing_prerequisites: {
        Args: { p_reason: string; p_semester: number; p_student: number }
        Returns: number
      }
      waive_prerequisite: {
        Args: { p_course: number; p_reason: string; p_student: number }
        Returns: undefined
      }
      withdraw_course: {
        Args: {
          p_pc: number
          p_reason: string
          p_semester: number
          p_student: number
        }
        Returns: string
      }
      withdraw_offer: {
        Args: { p_enquiry: number; p_note?: string }
        Returns: undefined
      }
      withdraw_revaluation: { Args: { p_id: number }; Returns: undefined }
      withdraw_supp: { Args: { p_id: number }; Returns: undefined }
      withdraw_transcript_request: {
        Args: { p_id: number }
        Returns: undefined
      }
      withhold_result: {
        Args: { p_reason: string; p_semester: number; p_student: number }
        Returns: undefined
      }
    }
    Enums: {
      announcement_scope: "school" | "class" | "section"
      attendance_status: "present" | "absent" | "late" | "leave" | "holiday"
      event_type: "holiday" | "exam" | "ptm" | "activity" | "other"
      feedback_status: "new" | "read" | "responded"
      gender_type: "male" | "female" | "other"
      hpc_source: "self" | "peer" | "parent" | "teacher"
      leave_status: "pending" | "approved" | "rejected" | "cancelled"
      nep_stage: "foundational" | "preparatory" | "middle" | "senior"
      observation_category:
        | "strength"
        | "difficulty"
        | "progress"
        | "behaviour"
        | "general"
      profile_role: "student" | "guardian" | "staff"
      staff_role:
        | "subject_teacher"
        | "class_teacher"
        | "principal"
        | "office"
        | "transport"
        | "management"
        | "support"
      stop_event_kind: "approaching" | "arrived" | "departed" | "skipped"
      transport_alert_kind:
        | "trip_started"
        | "approaching"
        | "arrived"
        | "delayed"
        | "trip_ended"
      trip_shift: "morning" | "afternoon"
      trip_status: "running" | "completed" | "cancelled" | "auto_closed"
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
      announcement_scope: ["school", "class", "section"],
      attendance_status: ["present", "absent", "late", "leave", "holiday"],
      event_type: ["holiday", "exam", "ptm", "activity", "other"],
      feedback_status: ["new", "read", "responded"],
      gender_type: ["male", "female", "other"],
      hpc_source: ["self", "peer", "parent", "teacher"],
      leave_status: ["pending", "approved", "rejected", "cancelled"],
      nep_stage: ["foundational", "preparatory", "middle", "senior"],
      observation_category: [
        "strength",
        "difficulty",
        "progress",
        "behaviour",
        "general",
      ],
      profile_role: ["student", "guardian", "staff"],
      staff_role: [
        "subject_teacher",
        "class_teacher",
        "principal",
        "office",
        "transport",
        "management",
        "support",
      ],
      stop_event_kind: ["approaching", "arrived", "departed", "skipped"],
      transport_alert_kind: [
        "trip_started",
        "approaching",
        "arrived",
        "delayed",
        "trip_ended",
      ],
      trip_shift: ["morning", "afternoon"],
      trip_status: ["running", "completed", "cancelled", "auto_closed"],
    },
  },
} as const
