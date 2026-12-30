export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type Table<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        {
          id: string;
          email: string | null;
          display_name: string | null;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          email?: string | null;
          display_name?: string | null;
          avatar_url?: string | null;
        },
        {
          email?: string | null;
          display_name?: string | null;
          avatar_url?: string | null;
          updated_at?: string;
        }
      >;
      briefs: Table<
        {
          id: string;
          user_id: string;
          title: string;
          source_text: string;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          user_id: string;
          title?: string;
          source_text: string;
        },
        {
          title?: string;
          source_text?: string;
          updated_at?: string;
        }
      >;
      brief_findings: Table<
        {
          id: string;
          brief_id: string;
          user_id: string;
          category: string;
          content: string;
          status: Database["public"]["Enums"]["brief_finding_status"];
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          brief_id: string;
          user_id: string;
          category: string;
          content: string;
          status: Database["public"]["Enums"]["brief_finding_status"];
        },
        {
          category?: string;
          content?: string;
          status?: Database["public"]["Enums"]["brief_finding_status"];
          updated_at?: string;
        }
      >;
      brief_citations: Table<
        {
          id: string;
          finding_id: string;
          brief_id: string;
          user_id: string;
          source_quote: string;
          source_start: number;
          source_end: number;
          created_at: string;
        },
        {
          id?: string;
          finding_id: string;
          brief_id: string;
          user_id: string;
          source_quote: string;
          source_start: number;
          source_end: number;
        },
        {
          source_quote?: string;
          source_start?: number;
          source_end?: number;
        }
      >;
      brief_questions: Table<
        {
          id: string;
          brief_id: string;
          user_id: string;
          question: string;
          priority: number;
          sort_order: number;
          created_at: string;
        },
        {
          id?: string;
          brief_id: string;
          user_id: string;
          question: string;
          priority: number;
          sort_order?: number;
        },
        {
          question?: string;
          priority?: number;
          sort_order?: number;
        }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      reserve_hosted_ai_request: {
        Args: {
          p_client_hash: string;
          p_client_daily_limit: number;
          p_global_daily_limit: number;
        };
        Returns: boolean;
      };
      record_hosted_ai_usage: {
        Args: {
          p_client_hash: string;
          p_input_tokens: number;
          p_output_tokens: number;
        };
        Returns: undefined;
      };
    };
    Enums: {
      brief_finding_status: "confirmed" | "unclear" | "missing";
    };
    CompositeTypes: Record<string, never>;
  };
};
