// Names and enum values mirror RapidEye's public Partner API docs exactly.

export type InspectionStatus = 'pending' | 'recording' | 'processing' | 'completed' | 'failed';

export type FailureReason =
  | 'analysis failed'
  | 'analysis cancelled'
  | 'inspection too short'
  | 'inspection could not be completed';

export type DeliveryReason = 'findings' | 'missed_checklist_steps' | 'below_threshold' | 'clean';

export type FindingSeverity = 'MINOR' | 'MODERATE' | 'MAJOR';
export type FindingCategory = 'damage' | 'cleaning' | 'lost_item';
export type FindingComparison = 'new' | 'pre_existing' | 'not_compared';

export type ChecklistItemState = 'verified' | 'missed' | 'explained' | 'not_checked' | 'pending';

export interface ChecklistCounts {
  verified: number;
  missed: number;
  explained: number;
  not_checked: number;
  pending: number;
}

export interface ChecklistItem {
  id: string;
  name: string;
  state: ChecklistItemState;
  timestamp?: number;
  image_url?: string;
  reason?: string; // only present when state === 'explained'
}

export interface Checklist {
  status: 'in_progress' | 'complete';
  counts: ChecklistCounts;
  items: ChecklistItem[];
}

export interface Evidence {
  before: { url: string }[];
  after: { url: string }[];
}

export interface Finding {
  id: string;
  inspectionId: string;
  accountId: string;
  propertyId: string;
  description: string;
  room: string;
  severity: FindingSeverity;
  category: FindingCategory;
  comparison: FindingComparison;
  evidence: Evidence;
  video_timestamp_seconds: number;
  /** Whole days since the finding was detected (0 = today). */
  detectedDaysAgo: number;
  /** Turned into a work order or a claim. */
  actioned: boolean;
  /** Estimated repair / replacement cost in USD. */
  estimatedCost: number;
}

export type Pms = 'Breezeway' | 'Guesty' | 'Hostaway' | 'Hospitable' | 'OwnerRez' | 'Boom' | 'Streamline';
export type Tier = 'Photos' | 'Operations' | 'Scale';
export type Language = 'en' | 'es';

export interface Account {
  id: string;
  name: string;
  pms: Pms;
  tier: Tier;
  homeCount: number;
  connectedDaysAgo: number;
  opsLead: { name: string; email: string };
}

export interface Property {
  id: string;
  accountId: string;
  name: string;
  baselineCount: number; // 0..4 (RapidEye allows up to 4 baselines per home)
}

export interface Cleaner {
  id: string;
  accountId: string;
  name: string;
  language: Language;
}

export interface Reservation {
  id: string;
  propertyId: string;
  guest: string;
  checkInDaysAgo: number;
  checkOutDaysAgo: number;
}

export interface Turnover {
  id: string;
  accountId: string;
  propertyId: string;
  reservationId: string;
  cleanerId: string;
  dayAgo: number;
  taskType: string;
}

export interface Inspection {
  id: string;
  accountId: string;
  propertyId: string;
  turnoverId: string;
  cleanerId: string;
  dayAgo: number;
  /** Epoch ms when the recording started. */
  createdAt: number;
  status: InspectionStatus;
  failureReason?: FailureReason;
  checklistCounts: ChecklistCounts;
  hasReport: boolean;
  deliveryReason?: DeliveryReason;
  findingIds: string[];
}

export interface Dataset {
  seed: number;
  now: number;
  accounts: Account[];
  properties: Property[];
  cleaners: Cleaner[];
  reservations: Reservation[];
  turnovers: Turnover[];
  inspections: Inspection[];
  findings: Finding[];
}
