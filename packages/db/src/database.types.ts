export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      blocks: {
        Row: {
          blocked_id: string;
          blocker_id: string;
          created_at: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_id: string;
          blocker_id?: string;
          created_at?: string;
        };
        Update: {
          blocked_id?: string;
          blocker_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'blocks_blocked_id_fkey';
            columns: ['blocked_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'blocks_blocker_id_fkey';
            columns: ['blocker_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      collection_vehicle_models: {
        Row: {
          added_by: string | null;
          approved_at: string | null;
          approved_by: string | null;
          bytes: number;
          created_at: string;
          id: string;
          owner_id: string;
          status: string;
          storage_path: string;
          updated_at: string;
          vehicle_id: string;
        };
        ComputedFields: never;
        Insert: {
          added_by?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          bytes: number;
          created_at?: string;
          id?: string;
          owner_id: string;
          status?: string;
          storage_path: string;
          updated_at?: string;
          vehicle_id: string;
        };
        Update: {
          added_by?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          bytes?: number;
          created_at?: string;
          id?: string;
          owner_id?: string;
          status?: string;
          storage_path?: string;
          updated_at?: string;
          vehicle_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'collection_vehicle_models_added_by_fkey';
            columns: ['added_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_vehicle_models_approved_by_fkey';
            columns: ['approved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_vehicle_models_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_vehicle_models_vehicle_id_fkey';
            columns: ['vehicle_id'];
            isOneToOne: true;
            referencedRelation: 'collection_vehicles';
            referencedColumns: ['id'];
          },
        ];
      };
      collection_vehicles: {
        Row: {
          collection_id: string;
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          photo_front: string;
          photo_rear: string | null;
          photo_side: string | null;
          photo_top: string | null;
          public_value_usd: number | null;
          show_value: boolean;
          updated_at: string;
          value_usd: number | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          collection_id: string;
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
          photo_front: string;
          photo_rear?: string | null;
          photo_side?: string | null;
          photo_top?: string | null;
          public_value_usd?: never;
          show_value?: boolean;
          updated_at?: string;
          value_usd?: number | null;
          year: number;
        };
        Update: {
          collection_id?: string;
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          photo_front?: string;
          photo_rear?: string | null;
          photo_side?: string | null;
          photo_top?: string | null;
          public_value_usd?: never;
          show_value?: boolean;
          updated_at?: string;
          value_usd?: number | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'collection_vehicles_collection_id_owner_id_fkey';
            columns: ['collection_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'collections';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      collections: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          owner_id: string;
          public_value_usd: number | null;
          show_value: boolean;
          updated_at: string;
          value_usd: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          owner_id?: string;
          public_value_usd?: never;
          show_value?: boolean;
          updated_at?: string;
          value_usd?: number | null;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          owner_id?: string;
          public_value_usd?: never;
          show_value?: boolean;
          updated_at?: string;
          value_usd?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'collections_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      conversation_participants: {
        Row: {
          archived_at: string | null;
          conversation_id: string;
          last_emailed_at: string | null;
          last_read_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          conversation_id: string;
          last_emailed_at?: string | null;
          last_read_at?: string | null;
          user_id: string;
        };
        Update: {
          archived_at?: string | null;
          conversation_id?: string;
          last_emailed_at?: string | null;
          last_read_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'conversation_participants_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversation_participants_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      conversations: {
        Row: {
          created_at: string;
          created_by: string | null;
          dealership_id: string | null;
          dealership_last_read_at: string | null;
          dm_high: string | null;
          dm_low: string | null;
          id: string;
          last_message_at: string;
          lead_status: Database['public']['Enums']['lead_status'];
          listing_id: string | null;
          service_shop_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          dealership_id?: string | null;
          dealership_last_read_at?: string | null;
          dm_high?: string | null;
          dm_low?: string | null;
          id?: string;
          last_message_at?: string;
          lead_status?: Database['public']['Enums']['lead_status'];
          listing_id?: string | null;
          service_shop_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          dealership_id?: string | null;
          dealership_last_read_at?: string | null;
          dm_high?: string | null;
          dm_low?: string | null;
          id?: string;
          last_message_at?: string;
          lead_status?: Database['public']['Enums']['lead_status'];
          listing_id?: string | null;
          service_shop_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'conversations_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_dm_high_fkey';
            columns: ['dm_high'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_dm_low_fkey';
            columns: ['dm_low'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_service_shop_id_fkey';
            columns: ['service_shop_id'];
            isOneToOne: false;
            referencedRelation: 'service_shops';
            referencedColumns: ['dealership_id'];
          },
        ];
      };
      dealer_applications: {
        Row: {
          acknowledged_at: string;
          applicant_note: string | null;
          approved_at: string | null;
          created_at: string;
          dealership_id: string;
          legal_name: string;
          license_number: string;
          license_state: string;
          lot_size: Database['public']['Enums']['dealer_lot_size'];
          representative_name: string;
          representative_title: string;
          review_message: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          submitted_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string;
          applicant_note?: string | null;
          approved_at?: string | null;
          created_at?: string;
          dealership_id: string;
          legal_name: string;
          license_number: string;
          license_state: string;
          lot_size: Database['public']['Enums']['dealer_lot_size'];
          representative_name: string;
          representative_title: string;
          review_message?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          submitted_at?: string;
          updated_at?: string;
        };
        Update: {
          acknowledged_at?: string;
          applicant_note?: string | null;
          approved_at?: string | null;
          created_at?: string;
          dealership_id?: string;
          legal_name?: string;
          license_number?: string;
          license_state?: string;
          lot_size?: Database['public']['Enums']['dealer_lot_size'];
          representative_name?: string;
          representative_title?: string;
          review_message?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          submitted_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dealer_applications_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: true;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dealer_applications_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      dealer_documents: {
        Row: {
          content_type: string;
          created_at: string;
          dealership_id: string;
          file_name: string;
          id: string;
          kind: string;
          storage_path: string;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          content_type: string;
          created_at?: string;
          dealership_id: string;
          file_name: string;
          id?: string;
          kind: string;
          storage_path: string;
          uploaded_by?: string | null;
        };
        Update: {
          content_type?: string;
          created_at?: string;
          dealership_id?: string;
          file_name?: string;
          id?: string;
          kind?: string;
          storage_path?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'dealer_documents_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dealer_documents_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      dealership_audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_kind: string;
          carza_actor_id: string | null;
          created_at: string;
          data: NonNullable<Json>;
          dealership_id: string;
          detail: string | null;
          entity_id: string | null;
          entity_type: string;
          id: number;
          internal: boolean;
          summary: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_kind: string;
          carza_actor_id?: string | null;
          created_at?: string;
          data?: NonNullable<Json>;
          dealership_id: string;
          detail?: string | null;
          entity_id?: string | null;
          entity_type: string;
          id?: never;
          internal?: boolean;
          summary: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_kind?: string;
          carza_actor_id?: string | null;
          created_at?: string;
          data?: NonNullable<Json>;
          dealership_id?: string;
          detail?: string | null;
          entity_id?: string | null;
          entity_type?: string;
          id?: never;
          internal?: boolean;
          summary?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dealership_audit_log_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
        ];
      };
      dealership_invitations: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          dealership_id: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string | null;
          role: Database['public']['Enums']['dealer_role'];
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          dealership_id: string;
          email: string;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          role: Database['public']['Enums']['dealer_role'];
          token_hash: string;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          dealership_id?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          role?: Database['public']['Enums']['dealer_role'];
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dealership_invitations_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dealership_invitations_invited_by_fkey';
            columns: ['invited_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      dealership_members: {
        Row: {
          created_at: string;
          dealership_id: string;
          role: Database['public']['Enums']['dealer_role'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dealership_id: string;
          role: Database['public']['Enums']['dealer_role'];
          user_id: string;
        };
        Update: {
          created_at?: string;
          dealership_id?: string;
          role?: Database['public']['Enums']['dealer_role'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dealership_members_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dealership_members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      dealerships: {
        Row: {
          address_line1: string;
          address_line2: string | null;
          city: string;
          cover_path: string | null;
          created_at: string;
          created_by: string | null;
          description: string | null;
          email: string | null;
          id: string;
          location: unknown;
          logo_path: string | null;
          name: string;
          opening_hours: Json | null;
          phone: string | null;
          postal_code: string;
          region: string;
          slug: string;
          timezone: string;
          updated_at: string;
          verification_status: Database['public']['Enums']['verification_status'] | null;
          verified_at: string | null;
          website: string | null;
          website_reviewed_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          address_line1: string;
          address_line2?: string | null;
          city: string;
          cover_path?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          email?: string | null;
          id?: string;
          location: unknown;
          logo_path?: string | null;
          name: string;
          opening_hours?: Json | null;
          phone?: string | null;
          postal_code: string;
          region: string;
          slug: string;
          timezone: string;
          updated_at?: string;
          verification_status?: Database['public']['Enums']['verification_status'] | null;
          verified_at?: string | null;
          website?: string | null;
          website_reviewed_at?: string | null;
        };
        Update: {
          address_line1?: string;
          address_line2?: string | null;
          city?: string;
          cover_path?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          email?: string | null;
          id?: string;
          location?: unknown;
          logo_path?: string | null;
          name?: string;
          opening_hours?: Json | null;
          phone?: string | null;
          postal_code?: string;
          region?: string;
          slug?: string;
          timezone?: string;
          updated_at?: string;
          verification_status?: Database['public']['Enums']['verification_status'] | null;
          verified_at?: string | null;
          website?: string | null;
          website_reviewed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'dealerships_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      email_log: {
        Row: {
          attempts: number;
          created_at: string;
          dealership_id: string | null;
          dedupe_key: string | null;
          id: string;
          kind: string;
          last_error: string | null;
          notification_id: string | null;
          provider: string | null;
          provider_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          to_address: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          created_at?: string;
          dealership_id?: string | null;
          dedupe_key?: string | null;
          id?: string;
          kind: string;
          last_error?: string | null;
          notification_id?: string | null;
          provider?: string | null;
          provider_id?: string | null;
          sent_at?: string | null;
          status?: string;
          subject: string;
          to_address: string;
          user_id?: string | null;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          dealership_id?: string | null;
          dedupe_key?: string | null;
          id?: string;
          kind?: string;
          last_error?: string | null;
          notification_id?: string | null;
          provider?: string | null;
          provider_id?: string | null;
          sent_at?: string | null;
          status?: string;
          subject?: string;
          to_address?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'email_log_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'email_log_notification_id_fkey';
            columns: ['notification_id'];
            isOneToOne: false;
            referencedRelation: 'notifications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'email_log_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      event_invite_links: {
        Row: {
          created_at: string;
          created_by: string | null;
          event_id: string;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event_id: string;
          token: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event_id?: string;
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'event_invite_links_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'event_invite_links_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: true;
            referencedRelation: 'events';
            referencedColumns: ['id'];
          },
        ];
      };
      event_invites: {
        Row: {
          created_at: string;
          event_id: string;
          invited_by: string | null;
          is_admin: boolean;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event_id: string;
          invited_by?: string | null;
          is_admin?: boolean;
          user_id: string;
        };
        Update: {
          created_at?: string;
          event_id?: string;
          invited_by?: string | null;
          is_admin?: boolean;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'event_invites_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'events';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'event_invites_invited_by_fkey';
            columns: ['invited_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'event_invites_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      event_rsvp_cars: {
        Row: {
          car_id: string;
          created_at: string;
          event_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          car_id: string;
          created_at?: string;
          event_id: string;
          user_id?: string;
        };
        Update: {
          car_id?: string;
          created_at?: string;
          event_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'event_rsvp_cars_car_id_user_id_fkey';
            columns: ['car_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'garage_cars';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'event_rsvp_cars_event_id_user_id_fkey';
            columns: ['event_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'event_rsvps';
            referencedColumns: ['event_id', 'user_id'];
          },
        ];
      };
      event_rsvps: {
        Row: {
          created_at: string;
          event_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event_id: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          event_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'event_rsvps_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'events';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'event_rsvps_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      events: {
        Row: {
          address: string | null;
          cancelled_at: string | null;
          capacity: number | null;
          city: string | null;
          cover_path: string | null;
          created_at: string;
          description: string;
          ends_at: string | null;
          going_count: number;
          host_id: string;
          id: string;
          is_private: boolean;
          location: unknown;
          postal_code: string;
          region: string | null;
          reminded_at: string | null;
          starts_at: string;
          timezone: string;
          title: string;
          updated_at: string;
          venue_name: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          cancelled_at?: string | null;
          capacity?: number | null;
          city?: string | null;
          cover_path?: string | null;
          created_at?: string;
          description?: string;
          ends_at?: string | null;
          going_count?: number;
          host_id?: string;
          id?: string;
          is_private?: boolean;
          location?: unknown;
          postal_code: string;
          region?: string | null;
          reminded_at?: string | null;
          starts_at: string;
          timezone: string;
          title: string;
          updated_at?: string;
          venue_name: string;
        };
        Update: {
          address?: string | null;
          cancelled_at?: string | null;
          capacity?: number | null;
          city?: string | null;
          cover_path?: string | null;
          created_at?: string;
          description?: string;
          ends_at?: string | null;
          going_count?: number;
          host_id?: string;
          id?: string;
          is_private?: boolean;
          location?: unknown;
          postal_code?: string;
          region?: string | null;
          reminded_at?: string | null;
          starts_at?: string;
          timezone?: string;
          title?: string;
          updated_at?: string;
          venue_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'events_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      follows: {
        Row: {
          created_at: string;
          followee_id: string;
          follower_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          followee_id: string;
          follower_id?: string;
        };
        Update: {
          created_at?: string;
          followee_id?: string;
          follower_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'follows_followee_id_fkey';
            columns: ['followee_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'follows_follower_id_fkey';
            columns: ['follower_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      game_scores: {
        Row: {
          best_at: string | null;
          best_score: number;
          created_at: string;
          removed_at: string | null;
          removed_by: string | null;
          run_started_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          best_at?: string | null;
          best_score?: number;
          created_at?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          run_started_at?: string | null;
          user_id: string;
        };
        Update: {
          best_at?: string | null;
          best_score?: number;
          created_at?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          run_started_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'game_scores_removed_by_fkey';
            columns: ['removed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'game_scores_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      garage_cars: {
        Row: {
          cover_x: number;
          cover_y: number;
          cover_zoom: number;
          created_at: string;
          gallery_paths: string[];
          id: string;
          make_id: number;
          model_id: number;
          nickname: string | null;
          owner_id: string;
          photo_path: string | null;
          story: string | null;
          trim_level: string | null;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          cover_x?: number;
          cover_y?: number;
          cover_zoom?: number;
          created_at?: string;
          gallery_paths?: string[];
          id?: string;
          make_id: number;
          model_id: number;
          nickname?: string | null;
          owner_id?: string;
          photo_path?: string | null;
          story?: string | null;
          trim_level?: string | null;
          updated_at?: string;
          year: number;
        };
        Update: {
          cover_x?: number;
          cover_y?: number;
          cover_zoom?: number;
          created_at?: string;
          gallery_paths?: string[];
          id?: string;
          make_id?: number;
          model_id?: number;
          nickname?: string | null;
          owner_id?: string;
          photo_path?: string | null;
          story?: string | null;
          trim_level?: string | null;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'garage_cars_make_id_fkey';
            columns: ['make_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_makes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'garage_cars_make_id_model_id_fkey';
            columns: ['make_id', 'model_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_models';
            referencedColumns: ['make_id', 'id'];
          },
          {
            foreignKeyName: 'garage_cars_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      garage_mods: {
        Row: {
          car_id: string;
          category: Database['public']['Enums']['part_category'];
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
        };
        ComputedFields: never;
        Insert: {
          car_id: string;
          category: Database['public']['Enums']['part_category'];
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
        };
        Update: {
          car_id?: string;
          category?: Database['public']['Enums']['part_category'];
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'garage_mods_car_id_owner_id_fkey';
            columns: ['car_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'garage_cars';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'garage_mods_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      legal_agreements: {
        Row: {
          agreed_at: string;
          user_id: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          agreed_at?: string;
          user_id?: string;
          version: string;
        };
        Update: {
          agreed_at?: string;
          user_id?: string;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'legal_agreements_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_photos: {
        Row: {
          created_at: string;
          height: number | null;
          id: string;
          listing_id: string;
          position: number;
          storage_path: string;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          height?: number | null;
          id?: string;
          listing_id: string;
          position: number;
          storage_path: string;
          width?: number | null;
        };
        Update: {
          created_at?: string;
          height?: number | null;
          id?: string;
          listing_id?: string;
          position?: number;
          storage_path?: string;
          width?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_photos_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_private_locations: {
        Row: {
          listing_id: string;
          location: unknown;
          phone: string | null;
          postal_code: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          listing_id: string;
          location: unknown;
          phone?: string | null;
          postal_code?: string | null;
          updated_at?: string;
        };
        Update: {
          listing_id?: string;
          location?: unknown;
          phone?: string | null;
          postal_code?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_private_locations_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: true;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_sales: {
        Row: {
          amount_cents: number;
          created_at: string;
          dealership_id: string;
          listing_id: string;
          note: string | null;
          recorded_by: string | null;
          sold_at: string;
          source: Database['public']['Enums']['sale_source'];
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          created_at?: string;
          dealership_id: string;
          listing_id: string;
          note?: string | null;
          recorded_by?: string | null;
          sold_at?: string;
          source: Database['public']['Enums']['sale_source'];
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          dealership_id?: string;
          listing_id?: string;
          note?: string | null;
          recorded_by?: string | null;
          sold_at?: string;
          source?: Database['public']['Enums']['sale_source'];
        };
        Relationships: [
          {
            foreignKeyName: 'listing_sales_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listing_sales_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: true;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listing_sales_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_views_daily: {
        Row: {
          day: string;
          listing_id: string;
          views: number;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          listing_id: string;
          views?: number;
        };
        Update: {
          day?: string;
          listing_id?: string;
          views?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_views_daily_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listings: {
        Row: {
          city: string;
          condition: Database['public']['Enums']['listing_condition'];
          created_at: string;
          description: string | null;
          id: string;
          location: unknown;
          price_cents: number;
          published_at: string | null;
          region: string;
          seller_dealership_id: string | null;
          seller_user_id: string | null;
          sold_at: string | null;
          status: Database['public']['Enums']['listing_status'];
          stock_number: string | null;
          updated_at: string;
          vehicle_id: string;
        };
        ComputedFields: never;
        Insert: {
          city: string;
          condition?: Database['public']['Enums']['listing_condition'];
          created_at?: string;
          description?: string | null;
          id?: string;
          location: unknown;
          price_cents: number;
          published_at?: string | null;
          region: string;
          seller_dealership_id?: string | null;
          seller_user_id?: string | null;
          sold_at?: string | null;
          status?: Database['public']['Enums']['listing_status'];
          stock_number?: string | null;
          updated_at?: string;
          vehicle_id: string;
        };
        Update: {
          city?: string;
          condition?: Database['public']['Enums']['listing_condition'];
          created_at?: string;
          description?: string | null;
          id?: string;
          location?: unknown;
          price_cents?: number;
          published_at?: string | null;
          region?: string;
          seller_dealership_id?: string | null;
          seller_user_id?: string | null;
          sold_at?: string | null;
          status?: Database['public']['Enums']['listing_status'];
          stock_number?: string | null;
          updated_at?: string;
          vehicle_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'listings_seller_dealership_id_fkey';
            columns: ['seller_dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listings_seller_user_id_fkey';
            columns: ['seller_user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listings_vehicle_dealership_fk';
            columns: ['vehicle_id', 'seller_dealership_id'];
            isOneToOne: false;
            referencedRelation: 'vehicles';
            referencedColumns: ['id', 'owner_dealership_id'];
          },
          {
            foreignKeyName: 'listings_vehicle_id_fkey';
            columns: ['vehicle_id'];
            isOneToOne: false;
            referencedRelation: 'vehicles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listings_vehicle_user_fk';
            columns: ['vehicle_id', 'seller_user_id'];
            isOneToOne: false;
            referencedRelation: 'vehicles';
            referencedColumns: ['id', 'owner_user_id'];
          },
        ];
      };
      messages: {
        Row: {
          body: string;
          conversation_id: string;
          created_at: string;
          id: string;
          sender_id: string | null;
          shared_id: string | null;
          shared_kind: Database['public']['Enums']['shared_kind'] | null;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          conversation_id: string;
          created_at?: string;
          id?: string;
          sender_id?: string | null;
          shared_id?: string | null;
          shared_kind?: Database['public']['Enums']['shared_kind'] | null;
        };
        Update: {
          body?: string;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          sender_id?: string | null;
          shared_id?: string | null;
          shared_kind?: Database['public']['Enums']['shared_kind'] | null;
        };
        Relationships: [
          {
            foreignKeyName: 'messages_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_sender_id_fkey';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          created_at: string;
          data: NonNullable<Json>;
          emailed_at: string | null;
          id: string;
          pushed_at: string | null;
          read_at: string | null;
          type: Database['public']['Enums']['notification_type'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          data?: NonNullable<Json>;
          emailed_at?: string | null;
          id?: string;
          pushed_at?: string | null;
          read_at?: string | null;
          type: Database['public']['Enums']['notification_type'];
          user_id: string;
        };
        Update: {
          created_at?: string;
          data?: NonNullable<Json>;
          emailed_at?: string | null;
          id?: string;
          pushed_at?: string | null;
          read_at?: string | null;
          type?: Database['public']['Enums']['notification_type'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      offer_events: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_side: string;
          amount_cents: number | null;
          created_at: string;
          id: number;
          note: string | null;
          offer_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_side: string;
          amount_cents?: number | null;
          created_at?: string;
          id?: never;
          note?: string | null;
          offer_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_side?: string;
          amount_cents?: number | null;
          created_at?: string;
          id?: never;
          note?: string | null;
          offer_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'offer_events_offer_id_fkey';
            columns: ['offer_id'];
            isOneToOne: false;
            referencedRelation: 'offers';
            referencedColumns: ['id'];
          },
        ];
      };
      offers: {
        Row: {
          amount_cents: number;
          buyer_id: string | null;
          counter_cents: number | null;
          created_at: string;
          dealership_id: string;
          id: string;
          listing_id: string;
          message: string | null;
          status: Database['public']['Enums']['offer_status'];
          updated_at: string;
          vehicle_title: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          buyer_id?: string | null;
          counter_cents?: number | null;
          created_at?: string;
          dealership_id: string;
          id?: string;
          listing_id: string;
          message?: string | null;
          status?: Database['public']['Enums']['offer_status'];
          updated_at?: string;
          vehicle_title: string;
        };
        Update: {
          amount_cents?: number;
          buyer_id?: string | null;
          counter_cents?: number | null;
          created_at?: string;
          dealership_id?: string;
          id?: string;
          listing_id?: string;
          message?: string | null;
          status?: Database['public']['Enums']['offer_status'];
          updated_at?: string;
          vehicle_title?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'offers_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'offers_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'offers_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      part_fitments: {
        Row: {
          id: number;
          make_id: number | null;
          model_id: number | null;
          part_id: number;
          year_from: number | null;
          year_to: number | null;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          make_id?: number | null;
          model_id?: number | null;
          part_id: number;
          year_from?: number | null;
          year_to?: number | null;
        };
        Update: {
          id?: never;
          make_id?: number | null;
          model_id?: number | null;
          part_id?: number;
          year_from?: number | null;
          year_to?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'part_fitments_make_id_fkey';
            columns: ['make_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_makes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'part_fitments_make_id_model_id_fkey';
            columns: ['make_id', 'model_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_models';
            referencedColumns: ['make_id', 'id'];
          },
          {
            foreignKeyName: 'part_fitments_part_id_fkey';
            columns: ['part_id'];
            isOneToOne: false;
            referencedRelation: 'parts';
            referencedColumns: ['id'];
          },
        ];
      };
      part_offer_photos: {
        Row: {
          created_at: string;
          dealership_id: string;
          id: number;
          part_id: number;
          position: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dealership_id: string;
          id?: never;
          part_id: number;
          position?: number;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          dealership_id?: string;
          id?: never;
          part_id?: number;
          position?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'part_offer_photos_offer_fkey';
            columns: ['dealership_id', 'part_id'];
            isOneToOne: false;
            referencedRelation: 'part_offers';
            referencedColumns: ['dealership_id', 'part_id'];
          },
        ];
      };
      part_offers: {
        Row: {
          created_at: string;
          created_by: string | null;
          dealership_id: string;
          id: string;
          part_id: number;
          price_cents: number;
          updated_at: string;
          url: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          dealership_id: string;
          id?: string;
          part_id: number;
          price_cents: number;
          updated_at?: string;
          url: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          dealership_id?: string;
          id?: string;
          part_id?: number;
          price_cents?: number;
          updated_at?: string;
          url?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'part_offers_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'part_offers_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'parts_shops';
            referencedColumns: ['dealership_id'];
          },
          {
            foreignKeyName: 'part_offers_part_id_fkey';
            columns: ['part_id'];
            isOneToOne: false;
            referencedRelation: 'parts';
            referencedColumns: ['id'];
          },
        ];
      };
      part_reviews: {
        Row: {
          author_id: string;
          body: string;
          created_at: string;
          id: string;
          part_id: number;
          rating: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          author_id?: string;
          body?: string;
          created_at?: string;
          id?: string;
          part_id: number;
          rating: number;
          updated_at?: string;
        };
        Update: {
          author_id?: string;
          body?: string;
          created_at?: string;
          id?: string;
          part_id?: number;
          rating?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'part_reviews_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'part_reviews_part_id_fkey';
            columns: ['part_id'];
            isOneToOne: false;
            referencedRelation: 'parts';
            referencedColumns: ['id'];
          },
        ];
      };
      parts: {
        Row: {
          blurb: string;
          brand: string;
          carza_price_cents: number | null;
          category: Database['public']['Enums']['part_category'];
          id: number;
          name: string;
          photo: string | null;
          rank: number;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          blurb: string;
          brand: string;
          carza_price_cents?: number | null;
          category: Database['public']['Enums']['part_category'];
          id?: never;
          name: string;
          photo?: string | null;
          rank?: number;
          slug: string;
        };
        Update: {
          blurb?: string;
          brand?: string;
          carza_price_cents?: number | null;
          category?: Database['public']['Enums']['part_category'];
          id?: never;
          name?: string;
          photo?: string | null;
          rank?: number;
          slug?: string;
        };
        Relationships: [];
      };
      parts_shops: {
        Row: {
          categories: Database['public']['Enums']['part_category'][];
          city: string;
          cover_path: string | null;
          created_at: string;
          dealership_id: string;
          description: string | null;
          location: unknown;
          logo_path: string | null;
          name: string;
          paused: boolean;
          phone: string | null;
          postal_code: string;
          region: string;
          slug: string;
          status: Database['public']['Enums']['verification_status'];
          updated_at: string;
          website: string | null;
        };
        ComputedFields: never;
        Insert: {
          categories: Database['public']['Enums']['part_category'][];
          city: string;
          cover_path?: string | null;
          created_at?: string;
          dealership_id: string;
          description?: string | null;
          location: unknown;
          logo_path?: string | null;
          name: string;
          paused?: boolean;
          phone?: string | null;
          postal_code: string;
          region: string;
          slug: string;
          status?: Database['public']['Enums']['verification_status'];
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          categories?: Database['public']['Enums']['part_category'][];
          city?: string;
          cover_path?: string | null;
          created_at?: string;
          dealership_id?: string;
          description?: string | null;
          location?: unknown;
          logo_path?: string | null;
          name?: string;
          paused?: boolean;
          phone?: string | null;
          postal_code?: string;
          region?: string;
          slug?: string;
          status?: Database['public']['Enums']['verification_status'];
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'parts_shops_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: true;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
        ];
      };
      post_likes: {
        Row: {
          created_at: string;
          post_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          post_id: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          post_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'post_likes_post_id_fkey';
            columns: ['post_id'];
            isOneToOne: false;
            referencedRelation: 'posts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'post_likes_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      postal_codes: {
        Row: {
          city: string | null;
          code: string;
          lat: number;
          lng: number;
          region: string | null;
        };
        ComputedFields: never;
        Insert: {
          city?: string | null;
          code: string;
          lat: number;
          lng: number;
          region?: string | null;
        };
        Update: {
          city?: string | null;
          code?: string;
          lat?: number;
          lng?: number;
          region?: string | null;
        };
        Relationships: [];
      };
      posts: {
        Row: {
          author_id: string;
          body: string;
          created_at: string;
          event_id: string | null;
          id: string;
          like_count: number;
          others_like_count: number;
          photos: NonNullable<Json>;
          reel_id: string | null;
          reply_count: number;
          reply_to_id: string | null;
          tags: string[];
          thread_event_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          author_id?: string;
          body?: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          like_count?: number;
          others_like_count?: number;
          photos?: NonNullable<Json>;
          reel_id?: string | null;
          reply_count?: number;
          reply_to_id?: string | null;
          tags?: string[];
          thread_event_id?: string | null;
        };
        Update: {
          author_id?: string;
          body?: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          like_count?: number;
          others_like_count?: number;
          photos?: NonNullable<Json>;
          reel_id?: string | null;
          reply_count?: number;
          reply_to_id?: string | null;
          tags?: string[];
          thread_event_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'posts_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'posts_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'events';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'posts_reel_id_fkey';
            columns: ['reel_id'];
            isOneToOne: false;
            referencedRelation: 'reels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'posts_reply_to_id_fkey';
            columns: ['reply_to_id'];
            isOneToOne: false;
            referencedRelation: 'posts';
            referencedColumns: ['id'];
          },
        ];
      };
      profile_private: {
        Row: {
          email_off: boolean;
          invited_by: string | null;
          location: unknown;
          onboarded_at: string | null;
          postal_code: string | null;
          push_muted: Database['public']['Enums']['notification_type'][];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          email_off?: boolean;
          invited_by?: string | null;
          location?: unknown;
          onboarded_at?: string | null;
          postal_code?: string | null;
          push_muted?: Database['public']['Enums']['notification_type'][];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          email_off?: boolean;
          invited_by?: string | null;
          location?: unknown;
          onboarded_at?: string | null;
          postal_code?: string | null;
          push_muted?: Database['public']['Enums']['notification_type'][];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'profile_private_invited_by_fkey';
            columns: ['invited_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'profile_private_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_path: string | null;
          badge: Database['public']['Enums']['profile_badge'] | null;
          bio: string | null;
          city: string | null;
          cover_path: string | null;
          cover_x: number;
          cover_y: number;
          cover_zoom: number;
          created_at: string;
          creator_at: string | null;
          display_name: string;
          featured_at: string | null;
          founding_number: number | null;
          id: string;
          official: boolean;
          region: string | null;
          role: Database['public']['Enums']['app_role'];
          updated_at: string;
          username: string;
          verified_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          avatar_path?: string | null;
          badge?: never;
          bio?: string | null;
          city?: string | null;
          cover_path?: string | null;
          cover_x?: number;
          cover_y?: number;
          cover_zoom?: number;
          created_at?: string;
          creator_at?: string | null;
          display_name: string;
          featured_at?: string | null;
          founding_number?: number | null;
          id: string;
          official?: boolean;
          region?: string | null;
          role?: Database['public']['Enums']['app_role'];
          updated_at?: string;
          username: string;
          verified_at?: string | null;
        };
        Update: {
          avatar_path?: string | null;
          badge?: never;
          bio?: string | null;
          city?: string | null;
          cover_path?: string | null;
          cover_x?: number;
          cover_y?: number;
          cover_zoom?: number;
          created_at?: string;
          creator_at?: string | null;
          display_name?: string;
          featured_at?: string | null;
          founding_number?: number | null;
          id?: string;
          official?: boolean;
          region?: string | null;
          role?: Database['public']['Enums']['app_role'];
          updated_at?: string;
          username?: string;
          verified_at?: string | null;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          p256dh: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          p256dh: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          p256dh?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'push_subscriptions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      push_vapid_keys: {
        Row: {
          created_at: string;
          id: number;
          private_key: string;
          public_key: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          private_key: string;
          public_key: string;
        };
        Update: {
          created_at?: string;
          id?: number;
          private_key?: string;
          public_key?: string;
        };
        Relationships: [];
      };
      reel_likes: {
        Row: {
          created_at: string;
          reel_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          reel_id: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          reel_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'reel_likes_reel_id_fkey';
            columns: ['reel_id'];
            isOneToOne: false;
            referencedRelation: 'reels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reel_likes_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      reels: {
        Row: {
          author_id: string;
          caption: string;
          comment_count: number;
          created_at: string;
          duration_seconds: number;
          height: number;
          id: string;
          like_count: number;
          others_like_count: number;
          poster_path: string;
          video_path: string;
          view_count: number;
          width: number;
        };
        ComputedFields: never;
        Insert: {
          author_id?: string;
          caption?: string;
          comment_count?: number;
          created_at?: string;
          duration_seconds: number;
          height: number;
          id?: string;
          like_count?: number;
          others_like_count?: number;
          poster_path: string;
          video_path: string;
          view_count?: number;
          width: number;
        };
        Update: {
          author_id?: string;
          caption?: string;
          comment_count?: number;
          created_at?: string;
          duration_seconds?: number;
          height?: number;
          id?: string;
          like_count?: number;
          others_like_count?: number;
          poster_path?: string;
          video_path?: string;
          view_count?: number;
          width?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'reels_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      removal_requests: {
        Row: {
          closed_at: string | null;
          closed_by: string | null;
          created_at: string;
          details: string | null;
          email: string;
          for_someone_else: boolean;
          id: string;
          location: string;
          minor: boolean;
          name: string;
          note: string | null;
          sender_hash: string | null;
          taken_down: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          details?: string | null;
          email: string;
          for_someone_else: boolean;
          id?: string;
          location: string;
          minor: boolean;
          name: string;
          note?: string | null;
          sender_hash?: string | null;
          taken_down?: boolean | null;
        };
        Update: {
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          details?: string | null;
          email?: string;
          for_someone_else?: boolean;
          id?: string;
          location?: string;
          minor?: boolean;
          name?: string;
          note?: string | null;
          sender_hash?: string | null;
          taken_down?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: 'removal_requests_closed_by_fkey';
            columns: ['closed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      reports: {
        Row: {
          created_at: string;
          details: string | null;
          id: string;
          reason: Database['public']['Enums']['report_reason'];
          reporter_id: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          status: Database['public']['Enums']['report_status'];
          target_id: string;
          target_snapshot: NonNullable<Json>;
          target_type: Database['public']['Enums']['report_target'];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          details?: string | null;
          id?: string;
          reason: Database['public']['Enums']['report_reason'];
          reporter_id?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: Database['public']['Enums']['report_status'];
          target_id: string;
          target_snapshot?: NonNullable<Json>;
          target_type: Database['public']['Enums']['report_target'];
        };
        Update: {
          created_at?: string;
          details?: string | null;
          id?: string;
          reason?: Database['public']['Enums']['report_reason'];
          reporter_id?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: Database['public']['Enums']['report_status'];
          target_id?: string;
          target_snapshot?: NonNullable<Json>;
          target_type?: Database['public']['Enums']['report_target'];
        };
        Relationships: [
          {
            foreignKeyName: 'reports_reporter_id_fkey';
            columns: ['reporter_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reports_resolved_by_fkey';
            columns: ['resolved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      saved_listings: {
        Row: {
          created_at: string;
          listing_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          listing_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          listing_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'saved_listings_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'saved_listings_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      service_shop_portfolio: {
        Row: {
          created_at: string;
          dealership_id: string;
          duration_seconds: number | null;
          height: number | null;
          id: string;
          kind: string;
          position: number;
          poster_path: string | null;
          storage_path: string;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dealership_id: string;
          duration_seconds?: number | null;
          height?: number | null;
          id?: string;
          kind: string;
          position: number;
          poster_path?: string | null;
          storage_path: string;
          width?: number | null;
        };
        Update: {
          created_at?: string;
          dealership_id?: string;
          duration_seconds?: number | null;
          height?: number | null;
          id?: string;
          kind?: string;
          position?: number;
          poster_path?: string | null;
          storage_path?: string;
          width?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'service_shop_portfolio_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'service_shops';
            referencedColumns: ['dealership_id'];
          },
        ];
      };
      service_shops: {
        Row: {
          address_line1: string | null;
          address_line2: string | null;
          categories: Database['public']['Enums']['service_category'][];
          city: string;
          cover_path: string | null;
          created_at: string;
          dealership_id: string;
          description: string | null;
          location: unknown;
          logo_path: string | null;
          name: string;
          opening_hours: Json | null;
          paused: boolean;
          phone: string | null;
          postal_code: string;
          region: string;
          slug: string;
          status: Database['public']['Enums']['verification_status'];
          timezone: string;
          updated_at: string;
          website: string | null;
        };
        ComputedFields: never;
        Insert: {
          address_line1?: string | null;
          address_line2?: string | null;
          categories: Database['public']['Enums']['service_category'][];
          city: string;
          cover_path?: string | null;
          created_at?: string;
          dealership_id: string;
          description?: string | null;
          location: unknown;
          logo_path?: string | null;
          name: string;
          opening_hours?: Json | null;
          paused?: boolean;
          phone?: string | null;
          postal_code: string;
          region: string;
          slug: string;
          status?: Database['public']['Enums']['verification_status'];
          timezone: string;
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          address_line1?: string | null;
          address_line2?: string | null;
          categories?: Database['public']['Enums']['service_category'][];
          city?: string;
          cover_path?: string | null;
          created_at?: string;
          dealership_id?: string;
          description?: string | null;
          location?: unknown;
          logo_path?: string | null;
          name?: string;
          opening_hours?: Json | null;
          paused?: boolean;
          phone?: string | null;
          postal_code?: string;
          region?: string;
          slug?: string;
          status?: Database['public']['Enums']['verification_status'];
          timezone?: string;
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'service_shops_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: true;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
        ];
      };
      shop_applications: {
        Row: {
          acknowledged_at: string;
          applicant_note: string | null;
          approved_at: string | null;
          created_at: string;
          dealership_id: string;
          kind: string;
          legal_name: string;
          registration_number: string | null;
          registration_state: string;
          representative_name: string;
          representative_title: string;
          review_message: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          submitted_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string;
          applicant_note?: string | null;
          approved_at?: string | null;
          created_at?: string;
          dealership_id: string;
          kind: string;
          legal_name: string;
          registration_number?: string | null;
          registration_state: string;
          representative_name: string;
          representative_title: string;
          review_message?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          submitted_at?: string;
          updated_at?: string;
        };
        Update: {
          acknowledged_at?: string;
          applicant_note?: string | null;
          approved_at?: string | null;
          created_at?: string;
          dealership_id?: string;
          kind?: string;
          legal_name?: string;
          registration_number?: string | null;
          registration_state?: string;
          representative_name?: string;
          representative_title?: string;
          review_message?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          submitted_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'shop_applications_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'shop_applications_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      suspensions: {
        Row: {
          created_at: string;
          reason: string;
          suspended_by: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          reason: string;
          suspended_by?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          reason?: string;
          suspended_by?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'suspensions_suspended_by_fkey';
            columns: ['suspended_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'suspensions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      test_drive_requests: {
        Row: {
          confirmed_end: string | null;
          confirmed_time: string | null;
          created_at: string;
          dealer_note: string | null;
          dealership_id: string;
          duration_minutes: number;
          id: string;
          listing_id: string;
          proposed_times: string[];
          requester_id: string;
          requester_note: string | null;
          status: Database['public']['Enums']['test_drive_status'];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          confirmed_end?: string | null;
          confirmed_time?: string | null;
          created_at?: string;
          dealer_note?: string | null;
          dealership_id: string;
          duration_minutes?: number;
          id?: string;
          listing_id: string;
          proposed_times: string[];
          requester_id: string;
          requester_note?: string | null;
          status?: Database['public']['Enums']['test_drive_status'];
          updated_at?: string;
        };
        Update: {
          confirmed_end?: string | null;
          confirmed_time?: string | null;
          created_at?: string;
          dealer_note?: string | null;
          dealership_id?: string;
          duration_minutes?: number;
          id?: string;
          listing_id?: string;
          proposed_times?: string[];
          requester_id?: string;
          requester_note?: string | null;
          status?: Database['public']['Enums']['test_drive_status'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'test_drive_requests_dealership_id_fkey';
            columns: ['dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'test_drive_requests_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'test_drive_requests_requester_id_fkey';
            columns: ['requester_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_makes: {
        Row: {
          id: number;
          name: string;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          name: string;
          slug: string;
        };
        Update: {
          id?: never;
          name?: string;
          slug?: string;
        };
        Relationships: [];
      };
      vehicle_models: {
        Row: {
          id: number;
          make_id: number;
          name: string;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          make_id: number;
          name: string;
          slug: string;
        };
        Update: {
          id?: never;
          make_id?: number;
          name?: string;
          slug?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_models_make_id_fkey';
            columns: ['make_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_makes';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_search_recents: {
        Row: {
          searches: NonNullable<Json>;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          searches?: NonNullable<Json>;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          searches?: NonNullable<Json>;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_search_recents_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicles: {
        Row: {
          body_style: Database['public']['Enums']['body_style'] | null;
          created_at: string;
          drivetrain: Database['public']['Enums']['drivetrain'] | null;
          exterior_color: string | null;
          fuel_type: Database['public']['Enums']['fuel_type'] | null;
          id: string;
          interior_color: string | null;
          make_id: number;
          mileage: number;
          model_id: number;
          owner_dealership_id: string | null;
          owner_user_id: string | null;
          transmission: Database['public']['Enums']['transmission'] | null;
          trim_level: string | null;
          updated_at: string;
          vin: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          body_style?: Database['public']['Enums']['body_style'] | null;
          created_at?: string;
          drivetrain?: Database['public']['Enums']['drivetrain'] | null;
          exterior_color?: string | null;
          fuel_type?: Database['public']['Enums']['fuel_type'] | null;
          id?: string;
          interior_color?: string | null;
          make_id: number;
          mileage: number;
          model_id: number;
          owner_dealership_id?: string | null;
          owner_user_id?: string | null;
          transmission?: Database['public']['Enums']['transmission'] | null;
          trim_level?: string | null;
          updated_at?: string;
          vin?: string | null;
          year: number;
        };
        Update: {
          body_style?: Database['public']['Enums']['body_style'] | null;
          created_at?: string;
          drivetrain?: Database['public']['Enums']['drivetrain'] | null;
          exterior_color?: string | null;
          fuel_type?: Database['public']['Enums']['fuel_type'] | null;
          id?: string;
          interior_color?: string | null;
          make_id?: number;
          mileage?: number;
          model_id?: number;
          owner_dealership_id?: string | null;
          owner_user_id?: string | null;
          transmission?: Database['public']['Enums']['transmission'] | null;
          trim_level?: string | null;
          updated_at?: string;
          vin?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicles_model_fk';
            columns: ['make_id', 'model_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_models';
            referencedColumns: ['make_id', 'id'];
          },
          {
            foreignKeyName: 'vehicles_owner_dealership_id_fkey';
            columns: ['owner_dealership_id'];
            isOneToOne: false;
            referencedRelation: 'dealerships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vehicles_owner_user_id_fkey';
            columns: ['owner_user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      waitlist_game_scores: {
        Row: {
          best_at: string | null;
          best_score: number;
          created_at: string;
          name: string | null;
          pass_id: string;
          removed_at: string | null;
          removed_by: string | null;
          run_started_at: string | null;
          sender_hash: string;
        };
        ComputedFields: never;
        Insert: {
          best_at?: string | null;
          best_score?: number;
          created_at?: string;
          name?: string | null;
          pass_id: string;
          removed_at?: string | null;
          removed_by?: string | null;
          run_started_at?: string | null;
          sender_hash: string;
        };
        Update: {
          best_at?: string | null;
          best_score?: number;
          created_at?: string;
          name?: string | null;
          pass_id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          run_started_at?: string | null;
          sender_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'waitlist_game_scores_removed_by_fkey';
            columns: ['removed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      waitlist_signups: {
        Row: {
          created_at: string;
          email: string;
          first_name: string | null;
          id: string;
          sender_hash: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          first_name?: string | null;
          id?: string;
          sender_hash: string;
          source?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          first_name?: string | null;
          id?: string;
          sender_hash?: string;
          source?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_dealership_invitation: { Args: { p_token: string }; Returns: string };
      accept_invite: { Args: { p_username: string }; Returns: undefined };
      add_listing_photos: {
        Args: {
          p_heights?: number[];
          p_listing_id: string;
          p_paths: string[];
          p_widths?: number[];
        };
        Returns: undefined;
      };
      add_part_offer_photos: {
        Args: { p_dealership_id: string; p_part_id: number; p_paths: string[] };
        Returns: undefined;
      };
      add_parts_shop: {
        Args: {
          p_categories: Database['public']['Enums']['part_category'][];
          p_dealership_id: string;
          p_description?: string;
          p_name?: string;
          p_registration_number?: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
        };
        Returns: undefined;
      };
      add_service_shop: {
        Args: {
          p_categories: Database['public']['Enums']['service_category'][];
          p_dealership_id: string;
          p_description?: string;
          p_name?: string;
          p_registration_number?: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_address_line1?: string;
          p_shop_address_line2?: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
        };
        Returns: undefined;
      };
      add_shop_portfolio_photos: {
        Args: {
          p_dealership_id: string;
          p_heights?: number[];
          p_paths: string[];
          p_widths?: number[];
        };
        Returns: undefined;
      };
      add_shop_portfolio_video: {
        Args: {
          p_dealership_id: string;
          p_duration_seconds: number;
          p_height: number;
          p_poster_path: string;
          p_video_path: string;
          p_width: number;
        };
        Returns: string;
      };
      admin_attach_vehicle_model: {
        Args: { p_model_id: string; p_vehicle_id: string };
        Returns: string;
      };
      admin_dealership_owner: {
        Args: { p_dealership_id: string };
        Returns: {
          display_name: string;
          email: string;
          email_confirmed: boolean;
          user_id: string;
          username: string;
        }[];
      };
      admin_remove_listing: { Args: { p_listing_id: string }; Returns: undefined };
      admin_remove_vehicle_model: { Args: { p_model_id: string }; Returns: string };
      admin_set_vehicle_model_status: {
        Args: { p_model_id: string; p_status: string };
        Returns: undefined;
      };
      answer_offer: {
        Args: { p_action: string; p_amount_cents?: number; p_message?: string; p_offer_id: string };
        Returns: undefined;
      };
      apply_for_dealership: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_city: string;
          p_description?: string;
          p_email?: string;
          p_lat: number;
          p_lng: number;
          p_name: string;
          p_phone?: string;
          p_postal_code: string;
          p_region: string;
          p_timezone: string;
          p_website?: string;
        };
        Returns: string;
      };
      cancel_test_drive: { Args: { p_note?: string; p_request_id: string }; Returns: undefined };
      close_removal_request: {
        Args: { p_id: string; p_minor: boolean; p_note: string; p_taken_down: boolean };
        Returns: undefined;
      };
      complete_onboarding: { Args: Record<PropertyKey, never>; Returns: undefined };
      complete_test_drive: { Args: { p_request_id: string }; Returns: undefined };
      create_dealer_listing: {
        Args: {
          p_body_style?: Database['public']['Enums']['body_style'];
          p_condition: Database['public']['Enums']['listing_condition'];
          p_dealership_id: string;
          p_description?: string;
          p_drivetrain?: Database['public']['Enums']['drivetrain'];
          p_exterior_color?: string;
          p_fuel_type?: Database['public']['Enums']['fuel_type'];
          p_interior_color?: string;
          p_make_id: number;
          p_mileage: number;
          p_model_id: number;
          p_price_cents: number;
          p_publish: boolean;
          p_stock_number?: string;
          p_transmission?: Database['public']['Enums']['transmission'];
          p_trim_level?: string;
          p_vin?: string;
          p_year: number;
        };
        Returns: string;
      };
      create_dealership_invitation: {
        Args: {
          p_dealership_id: string;
          p_email: string;
          p_role?: Database['public']['Enums']['dealer_role'];
        };
        Returns: string;
      };
      create_private_listing: {
        Args: {
          p_body_style?: Database['public']['Enums']['body_style'];
          p_description?: string;
          p_drivetrain?: Database['public']['Enums']['drivetrain'];
          p_exterior_color?: string;
          p_fuel_type?: Database['public']['Enums']['fuel_type'];
          p_interior_color?: string;
          p_make_id: number;
          p_mileage: number;
          p_model_id: number;
          p_phone?: string;
          p_postal_code: string;
          p_price_cents: number;
          p_transmission?: Database['public']['Enums']['transmission'];
          p_trim_level?: string;
          p_vin?: string;
          p_year: number;
        };
        Returns: string;
      };
      dealer_listing_stats: {
        Args: { p_dealership_id: string };
        Returns: {
          leads: number;
          listing_id: string;
          offers: number;
          test_drives: number;
          views: number;
          views_30d: number;
        }[];
      };
      dealer_listing_views: {
        Args: { p_dealership_id: string };
        Returns: {
          listing_id: string;
          views: number;
        }[];
      };
      dealer_review_version: { Args: { p_dealership_id: string }; Returns: string };
      dealership_email: { Args: { p_dealership_id: string }; Returns: string };
      delete_my_account: { Args: Record<PropertyKey, never>; Returns: undefined };
      direct_inbox: {
        Args: { p_limit?: number };
        Returns: {
          conversation_id: string;
          last_body: string;
          last_message_at: string;
          last_sender_id: string;
          last_shared_kind: Database['public']['Enums']['shared_kind'];
          other_avatar_path: string;
          other_badge: Database['public']['Enums']['profile_badge'];
          other_display_name: string;
          other_id: string;
          other_official: boolean;
          other_username: string;
          unread: boolean;
        }[];
      };
      files_in_use: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bytes: number;
          file: string;
          type: string;
        }[];
      };
      files_of: { Args: { p_id: string; p_kind: string }; Returns: string[] };
      files_taken_down: {
        Args: Record<PropertyKey, never>;
        Returns: {
          file: string;
        }[];
      };
      following_feed: {
        Args: { p_before?: string; p_before_id?: string; p_limit?: number };
        Returns: {
          author_id: string;
          body: string;
          created_at: string;
          event_id: string | null;
          id: string;
          like_count: number;
          others_like_count: number;
          photos: NonNullable<Json>;
          reel_id: string | null;
          reply_count: number;
          reply_to_id: string | null;
          tags: string[];
          thread_event_id: string | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'posts';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      following_items: {
        Args: { p_before?: string; p_before_id?: string; p_limit?: number; p_reels?: boolean };
        Returns: {
          id: string;
          kind: string;
        }[];
      };
      for_you_feed: {
        Args: { p_limit?: number; p_offset?: number };
        Returns: {
          author_id: string;
          body: string;
          created_at: string;
          event_id: string | null;
          id: string;
          like_count: number;
          others_like_count: number;
          photos: NonNullable<Json>;
          reel_id: string | null;
          reply_count: number;
          reply_to_id: string | null;
          tags: string[];
          thread_event_id: string | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'posts';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      for_you_items: {
        Args: { p_limit?: number; p_offset?: number; p_reels?: boolean };
        Returns: {
          id: string;
          kind: string;
        }[];
      };
      game_leaderboard: {
        Args: Record<PropertyKey, never>;
        Returns: {
          place: number;
          score: number;
          username: string;
          you: boolean;
        }[];
      };
      held_for_removal: { Args: { p_id: string }; Returns: string[] };
      join_event_by_link: { Args: { p_event_id: string; p_token: string }; Returns: boolean };
      join_waitlist: {
        Args: { p_email: string; p_first_name: string; p_sender_hash: string; p_source: string };
        Returns: string;
      };
      lift_suspension: { Args: { p_user_id: string }; Returns: undefined };
      listing_insights: {
        Args: { p_listing_ids: string[] };
        Returns: {
          comparable_count: number;
          listing_id: string;
          market_price_cents: number;
          photo_count: number;
        }[];
      };
      listing_seller_phone: { Args: { p_listing_id: string }; Returns: string };
      make_offer: {
        Args: { p_amount_cents: number; p_listing_id: string; p_message?: string };
        Returns: string;
      };
      mark_conversation_read: { Args: { p_conversation_id: string }; Returns: undefined };
      message_test_drive_buyer: { Args: { p_body: string; p_request_id: string }; Returns: string };
      my_collection_values: {
        Args: { p_collection_id: string };
        Returns: {
          show_value: boolean;
          value_usd: number;
          vehicle_id: string;
        }[];
      };
      my_invite_count: { Args: Record<PropertyKey, never>; Returns: number };
      my_service_threads: {
        Args: { p_conversation_id?: string };
        Returns: {
          conversation_id: string;
          last_message_at: string;
          last_read_at: string;
          listed: boolean;
          open: boolean;
          shop_id: string;
          shop_name: string;
          shop_slug: string;
        }[];
      };
      part_offer_summary: {
        Args: Record<PropertyKey, never>;
        Returns: {
          from_cents: number;
          part_id: number;
          sellers: number;
        }[];
      };
      part_review_summary: {
        Args: { p_part_id: number };
        Returns: {
          average: number;
          reviews: number;
        }[];
      };
      part_reviews_for: {
        Args: { p_limit?: number; p_part_id: number };
        Returns: {
          author_id: string;
          avatar_path: string;
          badge: Database['public']['Enums']['profile_badge'];
          body: string;
          car_make: string;
          car_model: string;
          car_year: number;
          created_at: string;
          display_name: string;
          edited: boolean;
          id: string;
          rating: number;
          username: string;
        }[];
      };
      parts_for_car: {
        Args: { p_car_id: string; p_limit?: number };
        Returns: {
          blurb: string;
          brand: string;
          category: Database['public']['Enums']['part_category'];
          fit: string;
          id: number;
          installed: boolean;
          name: string;
          slug: string;
        }[];
      };
      places_of_files: {
        Args: { p_files: string[] };
        Returns: {
          copy: boolean;
          place: string;
        }[];
      };
      preview_dealership_invitation: {
        Args: { p_token: string };
        Returns: {
          dealer: boolean;
          dealership_name: string;
          email_hint: string;
          expires_at: string;
          role: Database['public']['Enums']['dealer_role'];
          timezone: string;
        }[];
      };
      private_event_host: {
        Args: { p_event_id: string };
        Returns: {
          avatar_path: string;
          badge: Database['public']['Enums']['profile_badge'];
          display_name: string;
          username: string;
        }[];
      };
      record_listing_sale: {
        Args: {
          p_amount_cents: number;
          p_listing_id: string;
          p_note?: string;
          p_sold_at?: string;
          p_source: Database['public']['Enums']['sale_source'];
        };
        Returns: undefined;
      };
      record_listing_view: { Args: { p_listing_id: string }; Returns: undefined };
      record_listing_visit: {
        Args: { p_listing_id: string; p_visitor: string };
        Returns: undefined;
      };
      record_reel_view: { Args: { p_guest_id?: string; p_reel_id: string }; Returns: undefined };
      remove_game_score: { Args: { p_username: string }; Returns: undefined };
      remove_shop_portfolio_item: {
        Args: { p_item_id: string };
        Returns: {
          created_at: string;
          dealership_id: string;
          duration_seconds: number | null;
          height: number | null;
          id: string;
          kind: string;
          position: number;
          poster_path: string | null;
          storage_path: string;
          width: number | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'service_shop_portfolio';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      reorder_listing_photos: {
        Args: { p_listing_id: string; p_photo_ids: string[] };
        Returns: undefined;
      };
      reorder_part_offer_photos: {
        Args: { p_dealership_id: string; p_part_id: number; p_photo_ids: number[] };
        Returns: undefined;
      };
      reorder_shop_portfolio: {
        Args: { p_dealership_id: string; p_item_ids: string[] };
        Returns: undefined;
      };
      request_image_removal: {
        Args: {
          p_details: string;
          p_email: string;
          p_for_someone_else: boolean;
          p_location: string;
          p_minor: boolean;
          p_name: string;
          p_sender_hash: string;
        };
        Returns: string;
      };
      request_test_drive: {
        Args: { p_listing_id: string; p_note?: string; p_proposed_times: string[] };
        Returns: string;
      };
      reschedule_test_drive: {
        Args: { p_note?: string; p_request_id: string; p_time: string };
        Returns: undefined;
      };
      reserve_upload: {
        Args: { p_bucket: string; p_content_type: string; p_target_id: string };
        Returns: string;
      };
      respond_test_drive: {
        Args: { p_confirm: boolean; p_note?: string; p_request_id: string; p_time?: string };
        Returns: undefined;
      };
      respond_to_offer: {
        Args: { p_action: string; p_counter_cents?: number; p_note?: string; p_offer_id: string };
        Returns: undefined;
      };
      review_dealer_application: {
        Args: {
          p_action: string;
          p_dealership_id: string;
          p_internal_note?: string;
          p_message?: string;
          p_seen_version: string;
        };
        Returns: Database['public']['Enums']['verification_status'];
      };
      review_shop_application: {
        Args: {
          p_action: string;
          p_dealership_id: string;
          p_internal_note?: string;
          p_kind: string;
          p_message?: string;
          p_seen_version: string;
        };
        Returns: Database['public']['Enums']['verification_status'];
      };
      save_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string };
        Returns: undefined;
      };
      search_listings: {
        Args: {
          p_body_styles?: Database['public']['Enums']['body_style'][];
          p_condition?: Database['public']['Enums']['listing_condition'];
          p_drivetrains?: Database['public']['Enums']['drivetrain'][];
          p_fuel_types?: Database['public']['Enums']['fuel_type'][];
          p_lat?: number;
          p_limit?: number;
          p_lng?: number;
          p_make_id?: number;
          p_mileage_max?: number;
          p_model_id?: number;
          p_offset?: number;
          p_price_max_cents?: number;
          p_price_min_cents?: number;
          p_q?: string;
          p_radius_miles?: number;
          p_seller_type?: string;
          p_sort?: string;
          p_transmissions?: Database['public']['Enums']['transmission'][];
          p_year_max?: number;
          p_year_min?: number;
        };
        Returns: {
          body_style: Database['public']['Enums']['body_style'];
          city: string;
          condition: Database['public']['Enums']['listing_condition'];
          distance_m: number;
          drivetrain: Database['public']['Enums']['drivetrain'];
          fuel_type: Database['public']['Enums']['fuel_type'];
          listing_id: string;
          make_name: string;
          mileage: number;
          model_name: string;
          photo_path: string;
          price_cents: number;
          published_at: string;
          region: string;
          seller_name: string;
          seller_type: string;
          total_count: number;
          transmission: Database['public']['Enums']['transmission'];
          trim_level: string;
          year: number;
        }[];
      };
      search_service_shops: {
        Args: {
          p_category?: Database['public']['Enums']['service_category'];
          p_lat?: number;
          p_limit?: number;
          p_lng?: number;
          p_offset?: number;
          p_q?: string;
          p_radius_miles?: number;
        };
        Returns: {
          address_line1: string;
          address_line2: string;
          categories: Database['public']['Enums']['service_category'][];
          city: string;
          cover_path: string;
          dealership_id: string;
          description: string;
          distance_m: number;
          logo_path: string;
          name: string;
          opening_hours: Json;
          phone: string;
          postal_code: string;
          region: string;
          slug: string;
          timezone: string;
          total_count: number;
          website: string;
        }[];
      };
      set_creator: { Args: { p_creator: boolean; p_user_id: string }; Returns: undefined };
      set_dealership_verification: {
        Args: {
          p_dealership_id: string;
          p_status: Database['public']['Enums']['verification_status'];
        };
        Returns: undefined;
      };
      set_event_invite_link: { Args: { p_event_id: string; p_on: boolean }; Returns: string };
      set_event_rsvp_cars: {
        Args: { p_car_ids: string[]; p_event_id: string };
        Returns: undefined;
      };
      set_featured: { Args: { p_featured: boolean; p_user_id: string }; Returns: undefined };
      set_lead_status: {
        Args: { p_conversation_id: string; p_status: Database['public']['Enums']['lead_status'] };
        Returns: undefined;
      };
      set_verified: { Args: { p_user_id: string; p_verified: boolean }; Returns: undefined };
      share_in_messages: {
        Args: {
          p_id: string;
          p_kind: Database['public']['Enums']['shared_kind'];
          p_note?: string;
          p_to: string[];
        };
        Returns: undefined;
      };
      shop_review_version: { Args: { p_dealership_id: string; p_kind: string }; Returns: string };
      start_conversation: { Args: { p_body: string; p_listing_id: string }; Returns: string };
      start_direct_conversation: { Args: { p_user_id: string }; Returns: string };
      start_game_run: { Args: Record<PropertyKey, never>; Returns: undefined };
      start_service_conversation: {
        Args: { p_body: string; p_dealership_id: string };
        Returns: string;
      };
      submit_dealer_application: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_city: string;
          p_email: string;
          p_lat: number;
          p_legal_name: string;
          p_license_number: string;
          p_license_state: string;
          p_lng: number;
          p_lot_size: Database['public']['Enums']['dealer_lot_size'];
          p_name?: string;
          p_phone: string;
          p_postal_code: string;
          p_region: string;
          p_representative_name: string;
          p_representative_title: string;
          p_timezone: string;
          p_website?: string;
        };
        Returns: string;
      };
      submit_game_score: {
        Args: { p_score: number };
        Returns: {
          best: number;
          status: string;
        }[];
      };
      submit_parts_application: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_categories: Database['public']['Enums']['part_category'][];
          p_description?: string;
          p_email: string;
          p_legal_name: string;
          p_name: string;
          p_phone: string;
          p_postal_code: string;
          p_registration_number?: string;
          p_registration_state: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
          p_timezone: string;
          p_website: string;
        };
        Returns: string;
      };
      submit_service_application: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_categories: Database['public']['Enums']['service_category'][];
          p_description?: string;
          p_email: string;
          p_legal_name: string;
          p_name: string;
          p_opening_hours?: Json;
          p_phone: string;
          p_postal_code: string;
          p_registration_number?: string;
          p_registration_state: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_address_line1?: string;
          p_shop_address_line2?: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
          p_timezone: string;
          p_website?: string;
        };
        Returns: string;
      };
      suggested_follows: {
        Args: { p_limit?: number };
        Returns: {
          avatar_path: string;
          badge: Database['public']['Enums']['profile_badge'];
          bio: string;
          city: string;
          display_name: string;
          featured: boolean;
          follower_count: number;
          id: string;
          nearby: boolean;
          official: boolean;
          region: string;
          shared_makes: number;
          username: string;
        }[];
      };
      suspend_member: { Args: { p_reason: string; p_user_id: string }; Returns: undefined };
      trending_tags: {
        Args: { p_days?: number; p_limit?: number };
        Returns: {
          post_count: number;
          tag: string;
        }[];
      };
      undo_listing_sale: { Args: { p_listing_id: string }; Returns: undefined };
      unread_direct_count: { Args: Record<PropertyKey, never>; Returns: number };
      upcoming_events: {
        Args: { p_lat?: number; p_limit?: number; p_lng?: number; p_radius_miles?: number };
        Returns: {
          address: string | null;
          cancelled_at: string | null;
          capacity: number | null;
          city: string | null;
          cover_path: string | null;
          created_at: string;
          description: string;
          ends_at: string | null;
          going_count: number;
          host_id: string;
          id: string;
          is_private: boolean;
          location: unknown;
          postal_code: string;
          region: string | null;
          reminded_at: string | null;
          starts_at: string;
          timezone: string;
          title: string;
          updated_at: string;
          venue_name: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'events';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      update_added_parts_shop: {
        Args: {
          p_categories: Database['public']['Enums']['part_category'][];
          p_dealership_id: string;
          p_description?: string;
          p_name?: string;
          p_note?: string;
          p_registration_number?: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
        };
        Returns: undefined;
      };
      update_added_service_shop: {
        Args: {
          p_categories: Database['public']['Enums']['service_category'][];
          p_dealership_id: string;
          p_description?: string;
          p_name?: string;
          p_note?: string;
          p_registration_number?: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_address_line1?: string;
          p_shop_address_line2?: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
        };
        Returns: undefined;
      };
      update_dealer_application: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_city: string;
          p_dealership_id: string;
          p_email: string;
          p_lat: number;
          p_legal_name: string;
          p_license_number: string;
          p_license_state: string;
          p_lng: number;
          p_lot_size: Database['public']['Enums']['dealer_lot_size'];
          p_name?: string;
          p_note?: string;
          p_phone: string;
          p_postal_code: string;
          p_region: string;
          p_representative_name: string;
          p_representative_title: string;
          p_timezone: string;
          p_website?: string;
        };
        Returns: undefined;
      };
      update_dealer_listing: {
        Args: {
          p_body_style?: Database['public']['Enums']['body_style'];
          p_condition: Database['public']['Enums']['listing_condition'];
          p_description?: string;
          p_drivetrain?: Database['public']['Enums']['drivetrain'];
          p_exterior_color?: string;
          p_fuel_type?: Database['public']['Enums']['fuel_type'];
          p_interior_color?: string;
          p_listing_id: string;
          p_make_id: number;
          p_mileage: number;
          p_model_id: number;
          p_price_cents: number;
          p_stock_number?: string;
          p_transmission?: Database['public']['Enums']['transmission'];
          p_trim_level?: string;
          p_vin?: string;
          p_year: number;
        };
        Returns: undefined;
      };
      update_parts_application: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_categories: Database['public']['Enums']['part_category'][];
          p_dealership_id: string;
          p_description?: string;
          p_email: string;
          p_legal_name: string;
          p_name: string;
          p_note?: string;
          p_phone: string;
          p_postal_code: string;
          p_registration_number?: string;
          p_registration_state: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
          p_timezone: string;
          p_website: string;
        };
        Returns: undefined;
      };
      update_private_listing: {
        Args: {
          p_body_style?: Database['public']['Enums']['body_style'];
          p_description?: string;
          p_drivetrain?: Database['public']['Enums']['drivetrain'];
          p_exterior_color?: string;
          p_fuel_type?: Database['public']['Enums']['fuel_type'];
          p_interior_color?: string;
          p_listing_id: string;
          p_make_id: number;
          p_mileage: number;
          p_model_id: number;
          p_phone?: string;
          p_postal_code: string;
          p_price_cents: number;
          p_transmission?: Database['public']['Enums']['transmission'];
          p_trim_level?: string;
          p_vin?: string;
          p_year: number;
        };
        Returns: undefined;
      };
      update_service_application: {
        Args: {
          p_address_line1: string;
          p_address_line2?: string;
          p_categories: Database['public']['Enums']['service_category'][];
          p_dealership_id: string;
          p_description?: string;
          p_email: string;
          p_legal_name: string;
          p_name: string;
          p_note?: string;
          p_opening_hours?: Json;
          p_phone: string;
          p_postal_code: string;
          p_registration_number?: string;
          p_registration_state: string;
          p_representative_name: string;
          p_representative_title: string;
          p_shop_address_line1?: string;
          p_shop_address_line2?: string;
          p_shop_phone?: string;
          p_shop_postal_code?: string;
          p_timezone: string;
          p_website?: string;
        };
        Returns: undefined;
      };
      username_available: { Args: { p_username: string }; Returns: boolean };
      waitlist_game_board: {
        Args: { p_pass?: string };
        Returns: {
          place: number;
          score: number;
          username: string;
          you: boolean;
        }[];
      };
      waitlist_game_name: { Args: { p_name: string; p_pass: string }; Returns: string };
      waitlist_game_remove: { Args: { p_name: string }; Returns: undefined };
      waitlist_game_start: { Args: { p_pass: string; p_sender_hash: string }; Returns: undefined };
      waitlist_game_submit: {
        Args: { p_pass: string; p_score: number };
        Returns: {
          best: number;
          status: string;
        }[];
      };
    };
    Enums: {
      app_role: 'user' | 'admin';
      body_style:
        | 'sedan'
        | 'coupe'
        | 'hatchback'
        | 'wagon'
        | 'convertible'
        | 'suv'
        | 'crossover'
        | 'pickup'
        | 'minivan'
        | 'van'
        | 'other';
      dealer_lot_size: '1-10' | '11-25' | '26-50' | '51-100' | '101-250' | '251+' | 'online';
      dealer_role: 'staff' | 'admin' | 'owner';
      drivetrain: 'fwd' | 'rwd' | 'awd' | '4wd';
      fuel_type:
        'gasoline' | 'diesel' | 'hybrid' | 'plug_in_hybrid' | 'electric' | 'flex' | 'other';
      lead_status: 'new' | 'in_progress' | 'won' | 'lost';
      listing_condition: 'new' | 'used' | 'certified';
      listing_status: 'draft' | 'active' | 'pending' | 'sold' | 'removed' | 'paused';
      notification_type:
        | 'new_message'
        | 'test_drive_requested'
        | 'test_drive_confirmed'
        | 'test_drive_declined'
        | 'test_drive_cancelled'
        | 'dealership_verified'
        | 'dealership_rejected'
        | 'dealership_invite'
        | 'new_follower'
        | 'post_like'
        | 'post_reply'
        | 'mention'
        | 'reel_like'
        | 'reel_comment'
        | 'event_rsvp'
        | 'event_reminder'
        | 'event_cancelled'
        | 'event_updated'
        | 'dealership_needs_info'
        | 'dealership_suspended'
        | 'offer_received'
        | 'offer_accepted'
        | 'offer_countered'
        | 'offer_declined'
        | 'offer_withdrawn'
        | 'shop_approved'
        | 'shop_needs_info'
        | 'shop_declined'
        | 'shop_suspended'
        | 'event_invite'
        | 'report_received'
        | 'application_received'
        | 'removal_requested';
      offer_status:
        'open' | 'countered' | 'accepted' | 'declined' | 'withdrawn' | 'closed' | 'completed';
      part_category:
        | 'tuning'
        | 'engine'
        | 'intake_exhaust'
        | 'suspension'
        | 'wheels_tires'
        | 'brakes'
        | 'exterior'
        | 'lighting'
        | 'interior'
        | 'electronics'
        | 'care';
      profile_badge: 'official' | 'verified';
      report_reason: 'scam' | 'spam' | 'offensive' | 'misleading' | 'stolen' | 'other';
      report_status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
      report_target:
        | 'listing'
        | 'user'
        | 'message'
        | 'dealership'
        | 'post'
        | 'reel'
        | 'event'
        | 'service_shop'
        | 'parts_shop'
        | 'part_review';
      sale_source: 'carza' | 'elsewhere';
      service_category:
        'mechanics' | 'auto-body' | 'detailing' | 'tires-wheels' | 'tint-wraps' | 'towing';
      shared_kind: 'post' | 'reel' | 'event';
      test_drive_status: 'requested' | 'confirmed' | 'declined' | 'cancelled' | 'completed';
      transmission: 'automatic' | 'manual' | 'cvt' | 'dct';
      verification_status: 'pending' | 'verified' | 'rejected' | 'suspended' | 'needs_info';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ['user', 'admin'],
      body_style: [
        'sedan',
        'coupe',
        'hatchback',
        'wagon',
        'convertible',
        'suv',
        'crossover',
        'pickup',
        'minivan',
        'van',
        'other',
      ],
      dealer_lot_size: ['1-10', '11-25', '26-50', '51-100', '101-250', '251+', 'online'],
      dealer_role: ['staff', 'admin', 'owner'],
      drivetrain: ['fwd', 'rwd', 'awd', '4wd'],
      fuel_type: ['gasoline', 'diesel', 'hybrid', 'plug_in_hybrid', 'electric', 'flex', 'other'],
      lead_status: ['new', 'in_progress', 'won', 'lost'],
      listing_condition: ['new', 'used', 'certified'],
      listing_status: ['draft', 'active', 'pending', 'sold', 'removed', 'paused'],
      notification_type: [
        'new_message',
        'test_drive_requested',
        'test_drive_confirmed',
        'test_drive_declined',
        'test_drive_cancelled',
        'dealership_verified',
        'dealership_rejected',
        'dealership_invite',
        'new_follower',
        'post_like',
        'post_reply',
        'mention',
        'reel_like',
        'reel_comment',
        'event_rsvp',
        'event_reminder',
        'event_cancelled',
        'event_updated',
        'dealership_needs_info',
        'dealership_suspended',
        'offer_received',
        'offer_accepted',
        'offer_countered',
        'offer_declined',
        'offer_withdrawn',
        'shop_approved',
        'shop_needs_info',
        'shop_declined',
        'shop_suspended',
        'event_invite',
        'report_received',
        'application_received',
        'removal_requested',
      ],
      offer_status: [
        'open',
        'countered',
        'accepted',
        'declined',
        'withdrawn',
        'closed',
        'completed',
      ],
      part_category: [
        'tuning',
        'engine',
        'intake_exhaust',
        'suspension',
        'wheels_tires',
        'brakes',
        'exterior',
        'lighting',
        'interior',
        'electronics',
        'care',
      ],
      profile_badge: ['official', 'verified'],
      report_reason: ['scam', 'spam', 'offensive', 'misleading', 'stolen', 'other'],
      report_status: ['open', 'reviewing', 'resolved', 'dismissed'],
      report_target: [
        'listing',
        'user',
        'message',
        'dealership',
        'post',
        'reel',
        'event',
        'service_shop',
        'parts_shop',
        'part_review',
      ],
      sale_source: ['carza', 'elsewhere'],
      service_category: [
        'mechanics',
        'auto-body',
        'detailing',
        'tires-wheels',
        'tint-wraps',
        'towing',
      ],
      shared_kind: ['post', 'reel', 'event'],
      test_drive_status: ['requested', 'confirmed', 'declined', 'cancelled', 'completed'],
      transmission: ['automatic', 'manual', 'cvt', 'dct'],
      verification_status: ['pending', 'verified', 'rejected', 'suspended', 'needs_info'],
    },
  },
} as const;
