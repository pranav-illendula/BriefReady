export const FINDING_STATUSES = ["confirmed", "unclear", "missing"] as const;

export type FindingStatus = (typeof FINDING_STATUSES)[number];

export type SourceCitation = {
  quote: string;
  start: number;
  end: number;
};

export type AnalysisFinding = {
  category: string;
  content: string;
  status: FindingStatus;
  citations: SourceCitation[];
};

export type AnalysisQuestion = {
  text: string;
  priority: 1 | 2 | 3;
};

export type AnalysisResult = {
  findings: AnalysisFinding[];
  questions: AnalysisQuestion[];
};
