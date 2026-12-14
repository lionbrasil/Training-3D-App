export type UserRole = 'admin' | 'instructor' | 'user' | 'student' | 'visitor';

export type CanonicalUserRole = 'admin' | 'instructor' | 'user';

export interface InstructorPermissions {
  canViewCentralLibrary: boolean;
  canManageEquipment: boolean;
  canManageTrainings: boolean;
  canGenerateApps: boolean;
  allowedEquipmentIds: string[]; // Empty array with allEquipmentAccess=true means all; otherwise strict allowlist
  allEquipmentAccess: boolean;
}

export interface ManagedUserRecord {
  id: string;
  name: string;
  email: string;
  username?: string;
  role: CanonicalUserRole;
  active: boolean;
  authProvider: 'google';
  instructorPermissions?: InstructorPermissions;
  allowedAppIds?: string[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export type ContentAccessLevel = 'public' | 'restricted';

export type LinkOpenMode = 'external' | 'internal';

export type SyncStatus = 'synced' | 'pending' | 'conflict';

export type ThemePreference = 'light' | 'dark' | 'system';

export type DeviceDisplayMode = 'auto' | 'mobile' | 'desktop';

export interface AppCustomization {
  appName: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  heroImage: string;
  logoImage: string;
  accentColor: string;
  updatedAt?: string;
}

export interface GitHubStatusInfo {
  configured: boolean;
  missingEnvVars: string[];
  owner: string;
  repo: string;
  branch: string;
  repositoryUrl: string | null;
  lastSyncedAt: string | null;
  lastCommitSha: string | null;
  lastError: string | null;
  localBackupCount?: number;
}

export interface GitHubHealthInfo {
  ok: boolean;
  configured: boolean;
  missingEnvVars: string[];
  owner: string;
  repo: string;
  branch: string;
  repositoryReachable: boolean;
  branchReachable: boolean;
  writable: boolean;
  initialized: boolean;
  latencyMs: number;
  checkedAt: string;
  error?: string;
  errorCode?: string;
}

export interface PlatformBackupItem {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  source: 'github' | 'local';
  commitSha?: string;
  counts: {
    equipment: number;
    contents: number;
    categories: number;
    apps: number;
    auditLogs: number;
  };
}

export interface PlatformHistoryData {
  configured: boolean;
  commits: Array<{
    sha: string;
    message: string;
    authorName: string;
    date: string;
    htmlUrl?: string;
  }>;
  changes: Array<{
    id: string;
    action: string;
    collection?: string;
    entityId?: string;
    summary: string;
    actor: string;
    commitSha?: string;
    timestamp: string;
  }>;
}

export interface AttachmentFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'pdf' | 'image' | 'video' | 'document';
  dataUrl?: string; // Stored locally in IndexedDB for offline access
  externalUrl?: string;
  addedAt: string;
}

export interface TrainingContent {
  id: string;
  title: string;
  description: string;
  manufacturer: string;
  equipmentModel: string;
  categoryId: string;
  categoryName: string;
  subcategory: string;
  url: string;
  linkOpenMode: LinkOpenMode;
  coverImage: string;
  relatedImage: string;
  qrCodeImage: string;
  qrCodePayload: string;
  videoUrl: string;
  keywords: string[];
  attachments: AttachmentFile[];
  isFavorite: boolean;
  isOfflineAvailable: boolean;
  accessLevel: ContentAccessLevel;
  createdBy: string;
  createdByRole: UserRole;
  createdAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
  isTemplate?: boolean;
  hidden?: boolean;
}

export interface Model3DAttachedImage {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  ai3DImageUrl?: string;
  aiBlueprintNote?: string;
  addedAt: string;
}

export interface Model3DAsset {
  id: string;
  name: string;
  sourceKind: 'procedural' | 'glb' | 'gltf' | 'stl' | 'obj' | 'ai_image_3d';
  fileName?: string;
  fileSize?: number;
  fileDataUrl?: string;
  fileServerUrl?: string;
  hasLocalBlob?: boolean;
  ai3DImageUrl?: string;
  aiDetectedKind?: 'excavator' | 'haul_truck' | 'hydraulic_unit';
  aiPartsSummary?: string[];
  attachedImages: Model3DAttachedImage[];
  createdAt: string;
}

export type Equipment3DModelRole = 'original' | 'custom' | 'component' | 'complementary';

export type Equipment3DModelSource =
  | 'builtin'
  | 'device'
  | 'google_drive'
  | 'library'
  | 'remote_url';

export type Model3DLibrarySourceType =
  | 'auto'
  | 'google_drive'
  | 'json_manifest'
  | 'github'
  | 'direct_glb';

export type Model3DLibraryConnectionStatus =
  | 'untested'
  | 'connected'
  | 'auth_required'
  | 'error';

export type Model3DSyncStatusBadge =
  | 'NOVO MODELO DISPONÍVEL'
  | 'MODELO JÁ INSTALADO'
  | 'ATUALIZAÇÃO DISPONÍVEL'
  | 'MODELO ATUALIZADO';

export interface AppModel3DLibraryConfig {
  libraryName: string;
  equipmentId: string;
  sourceUrl: string;
  sourceType?: Model3DLibrarySourceType;
  description?: string;
  connectionStatus?: Model3DLibraryConnectionStatus;
  lastSyncAt?: string;
  lastSyncCount?: number;
  lastError?: string;
}

export interface RemoteModel3DItem {
  id: string;
  name: string;
  fileName: string;
  downloadUrl: string;
  proxyRequired?: boolean;
  mimeType?: string;
  sizeBytes?: number;
  updatedAt?: string;
  versionTag?: string;
  equipmentId?: string;
  format: 'glb' | 'gltf' | 'stl' | 'obj';
  sourceType: Exclude<Model3DLibrarySourceType, 'auto'>;
  driveFileId?: string;
  sha256Hint?: string;
  description?: string;
}

export interface LocalEquipment3DModelRecord {
  id: string;
  equipmentId: string;
  equipmentLabel: string;
  name: string;
  fileName: string;
  format: 'glb' | 'gltf' | 'stl' | 'obj';
  sizeBytes: number;
  source: Equipment3DModelSource;
  role: Equipment3DModelRole;
  isDefault: boolean;
  installedOffline: boolean;
  sha256?: string;
  meshCount?: number;
  materialCount?: number;
  textureCount?: number;
  triangleCount?: number;
  partNames?: string[];
  driveFileId?: string;
  driveFolderId?: string;
  fileServerUrl?: string;
  fileDataUrl?: string;
  remoteUrl?: string;
  remoteFileId?: string;
  remoteVersionTag?: string;
  remoteUpdatedAt?: string;
  sourceUrlOrigin?: string;
  importedAt: string;
  updatedAt: string;
}

export interface Equipment3DOverrideState {
  equipmentId: string;
  activeModelId: string | null;
  defaultModelId: string | null;
  hideOriginalModel: boolean;
  driveFolderUrl?: string;
  models: LocalEquipment3DModelRecord[];
  updatedAt: string;
}

export type Model3DCategoryKey =
  | 'excavators'
  | 'trucks'
  | 'engines'
  | 'hydraulic-systems'
  | 'electrical-systems'
  | 'general';

export interface LibraryModel3DRecord {
  id: string;
  name: string;
  category: Model3DCategoryKey;
  equipmentId?: string;
  equipmentModel?: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  sizeBytes: number;
  fileName: string;
  fileServerUrl?: string;
  fileDataUrl?: string;
  thumbnailDataUrl?: string;
  sha256?: string;
  meshCount?: number;
  isSingleMesh?: boolean;
  version: number;
  offlineCached?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedMediaViewerItem {
  id?: string;
  title: string;
  subtitle?: string;
  kind: 'pdf' | 'video' | 'image' | 'link' | 'document';
  url?: string;
  dataUrl?: string;
  mimeType?: string;
  description?: string;
  componentId?: string;
  sourceLabel?: string;
}

export type Scene3DImagePlacement = 'stand' | 'backdrop' | 'floor' | 'floating';

export interface Scene3DImageItem {
  id: string;
  name: string;
  imageUrl: string;
  placement: Scene3DImagePlacement;
  position: [number, number, number];
  rotationY: number;
  scale: number;
  opacity: number;
  visible: boolean;
  addedAt: string;
}

export type TrainingWorkspaceMode = 'instructor' | 'student';

export type ComponentAttachmentKind =
  | 'pdf'
  | 'hydraulic_diagram'
  | 'electrical_diagram'
  | 'video_operation'
  | 'video_maintenance'
  | 'url'
  | 'inspection'
  | 'checklist'
  | 'presentation'
  | 'image';

export interface ComponentAttachmentItem {
  id: string;
  title: string;
  kind: ComponentAttachmentKind;
  url?: string;
  dataUrl?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  linkedContentId?: string;
  linkedAttachmentId?: string;
  description?: string;
  addedAt: string;
}

export interface Component3DMetadata {
  componentId: string;
  name: string;
  technicalCode: string;
  functionDesc: string;
  locationDesc: string;
  operationDesc: string;
  characteristics: string;
  possibleFailures: string;
  inspectionProcedures: string;
  complementaryInfo: string;
  opacity?: number;
  hidden?: boolean;
  xray?: boolean;
  offset?: [number, number, number];
  attachments: ComponentAttachmentItem[];
  updatedAt: string;
}

export type Annotation3DType =
  | 'arrow'
  | 'curved_arrow'
  | 'leader_line'
  | 'numbered_marker'
  | 'icon_marker'
  | 'text_box'
  | 'info_balloon'
  | 'circle'
  | 'color_zone'
  | 'inspection_point'
  | 'safety_warning'
  | 'interactive_box'
  | 'component_label'
  | 'pin';

export type AnnotationAnchorMode = 'global' | 'component_surface' | 'model_point';

export interface AnnotationAttachmentItem {
  id: string;
  title: string;
  kind: ComponentAttachmentKind | 'library_content' | 'app_builder';
  url?: string;
  dataUrl?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  description?: string;
  linkedContentId?: string;
  linkedAppSlug?: string;
  addedAt: string;
}

export interface Annotation3DItem {
  id: string;
  type: Annotation3DType;
  labelNumber?: number;
  name?: string;
  code?: string;
  description?: string;
  category?: string;
  text: string;
  componentId?: string;
  componentName?: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scaleVec?: [number, number, number];
  targetPosition?: [number, number, number];
  anchorMode?: AnnotationAnchorMode;
  localOffset?: [number, number, number];
  color: string;
  size: number;
  thickness: number;
  opacity?: number;
  iconKey?: string;
  locked?: boolean;
  highlightAnimation?: boolean;
  visible: boolean;
  technicalInfo?: string;
  attachments?: AnnotationAttachmentItem[];
  createdBy: string;
  updatedAt: string;
}

export type ScenarioPresetId =
  | 'workshop'
  | 'open_pit'
  | 'loading_face'
  | 'fueling'
  | 'hydraulic_running'
  | 'inspection_bay'
  | 'training_room'
  | 'disassembly_bay';

export type ScenarioPropKind =
  | 'workbench'
  | 'tool_cabinet'
  | 'safety_barrier'
  | 'light_tower'
  | 'rock_pile'
  | 'fuel_tank'
  | 'hydraulic_bench'
  | 'wall_panel';

export interface ScenarioPropItem {
  id: string;
  kind: ScenarioPropKind;
  label: string;
  position: [number, number, number];
  rotationY: number;
  scale: number;
  color?: string;
}

export interface Scenario3DConfig {
  id: string;
  name: string;
  preset: ScenarioPresetId;
  machinePos: [number, number, number];
  machineRotY: number;
  floorColor: string;
  wallEnabled: boolean;
  lightIntensity: number;
  showFloorGrid: boolean;
  props: ScenarioPropItem[];
  savedAt: string;
}

export type GestureCommandType =
  | 'none'
  | 'point'
  | 'pinch_select'
  | 'pinch_move'
  | 'two_hand_rotate'
  | 'two_hand_zoom'
  | 'open_palm_close'
  | 'open_content'
  | 'any';

export interface Interaction3DSettings {
  cameraEnabled: boolean;
  handTrackingEnabled: boolean;
  preferFrontCamera: boolean;
  showGestureCursor?: boolean;
  sensitivity: number;
  moveSpeed: number;
  rotateSpeed: number;
  selectDistance: number;
  gestureConfirmMs: number;
  calibratedNeutral?: {
    palmScale: number;
    centerX: number;
    centerY: number;
  } | null;
}

export interface GuidedStepItem {
  id: string;
  order: number;
  title: string;
  componentId?: string;
  componentName?: string;
  instruction: string;
  inspectionPoints: string;
  expectedGesture?: GestureCommandType;
  requiredObjectId?: string;
  linkedContentId?: string;
  linkedAttachmentUrl?: string;
  mediaImageUrl?: string;
  mediaVideoUrl?: string;
  narrationText?: string;
  checkQuestion?: string;
  checkOptions?: string[];
  correctOptionIndex?: number;
}

export interface GuidedTrainingModule {
  id: string;
  title: string;
  description: string;
  steps: GuidedStepItem[];
  createdBy: string;
  updatedAt: string;
}

export type FaultCategory =
  | 'hydraulic_leak'
  | 'damaged_hose'
  | 'electrical_fault'
  | 'disconnected_connector'
  | 'defective_sensor'
  | 'clogged_filter'
  | 'high_temperature'
  | 'component_wear'
  | 'other';

export interface FaultSimulationCase {
  id: string;
  title: string;
  componentId: string;
  componentName: string;
  faultCategory: FaultCategory;
  severity: 'low' | 'medium' | 'high' | 'critical';
  symptom: string;
  probableCause: string;
  consequence: string;
  identificationMethod: string;
  diagnosticProcedure: string;
  correctiveAction: string;
  showVisualIndicator?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface AssessmentQuestion {
  id: string;
  question: string;
  componentId?: string;
  componentName?: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
}

export interface StudentProgressRecord {
  completedStepIds: string[];
  completedTrainingIds: string[];
  solvedFaultIds: string[];
  answeredQuestionIds: string[];
  correctAnswersCount: number;
  lastActivityAt: string;
}

export interface Equipment3DTrainingProject {
  components: Record<string, Component3DMetadata>;
  annotations: Annotation3DItem[];
  scenarios: Scenario3DConfig[];
  activeScenarioId?: string;
  guidedTrainings: GuidedTrainingModule[];
  faultSimulations: FaultSimulationCase[];
  assessments: AssessmentQuestion[];
  studentProgress?: StudentProgressRecord;
  interactionSettings?: Interaction3DSettings;
  updatedAt: string;
}

export interface EquipmentGalleryImage {
  id: string;
  title: string;
  url: string;
  angle?: string;
  addedAt: string;
}

export interface EquipmentSubsystemSpecs {
  generalInfo?: string;
  engine?: string;
  hydraulicSystem?: string;
  electricalSystem?: string;
  coolingSystem?: string;
  undercarriage?: string;
  inspectionProcedures?: string;
}

export interface EquipmentModel {
  id: string;
  manufacturer: string;
  model: string;
  category: string;
  model3DType: 'excavator' | 'haul_truck' | 'hydraulic_unit';
  image: string;
  operatingWeight: string;
  enginePower: string;
  bucketOrPayload: string;
  hydraulicPressure: string;
  description: string;
  subsystems?: EquipmentSubsystemSpecs;
  galleryImages?: EquipmentGalleryImage[];
  updatedAt: string;
  hidden?: boolean;
  model3DAssets?: Model3DAsset[];
  active3DAssetId?: string;
  hideDefaultProceduralModel?: boolean;
  scene3DImages?: Scene3DImageItem[];
  trainingProject?: Equipment3DTrainingProject;
}

export interface TechnicalCategory {
  id: string;
  name: string;
  description: string;
  iconKey: string;
  order: number;
  hidden?: boolean;
}

export interface SyncQueueItem {
  id: string;
  entityType: 'content' | 'equipment' | 'category';
  operation: 'upsert' | 'delete';
  entityId: string;
  payload?: unknown;
  queuedAt: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  targetTitle: string;
  actorName: string;
  actorRole: UserRole;
  timestamp: string;
}

export interface UserSession {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isGoogleConnected: boolean;
  instructorPermissions?: InstructorPermissions;
  allowedAppIds?: string[];
  authenticated?: boolean;
}

export type ScopedAppType = 'equipment' | 'category' | 'content';

export type AppAccessMode = 'public' | 'authenticated' | 'private';

export type AppModuleSectionId =
  | 'model3d'
  | 'manuals'
  | 'diagrams'
  | 'trainings'
  | 'videos'
  | 'links'
  | 'assessments'
  | 'library';

export interface AppExternalLinkItem {
  id: string;
  title: string;
  url: string;
  category?: string;
}

export interface AppAccessLogEntry {
  id: string;
  appId: string;
  appName: string;
  deviceType: 'Android' | 'iOS' | 'Desktop';
  userRole: UserRole | 'visitor';
  actorName: string;
  accessedAt: string;
}

export type EquipmentSpecFieldKey =
  | 'operatingWeight'
  | 'enginePower'
  | 'bucketOrPayload'
  | 'hydraulicPressure';

export type PublicationStatus = 'draft' | 'published' | 'unpublished' | 'revoked';

export type EquipmentPublicationFieldKey =
  | 'mainImage'
  | 'model3d'
  | 'generalInfo'
  | 'technicalSpecs'
  | 'engine'
  | 'hydraulicSystem'
  | 'electricalSystem'
  | 'coolingSystem'
  | 'undercarriage'
  | 'components'
  | 'diagrams'
  | 'manuals'
  | 'videos'
  | 'inspectionProcedures'
  | 'trainingContents'
  | 'externalLinks'
  | 'imageGallery';

export type EquipmentPublicationSections = Record<EquipmentPublicationFieldKey, boolean>;

export const ALL_EQUIPMENT_PUBLICATION_FIELDS: EquipmentPublicationFieldKey[] = [
  'mainImage',
  'model3d',
  'generalInfo',
  'technicalSpecs',
  'engine',
  'hydraulicSystem',
  'electricalSystem',
  'coolingSystem',
  'undercarriage',
  'components',
  'diagrams',
  'manuals',
  'videos',
  'inspectionProcedures',
  'trainingContents',
  'externalLinks',
  'imageGallery',
];

export interface ScopedEquipmentDataSelection {
  specFields: EquipmentSpecFieldKey[];
  includeDescription: boolean;
  includePhoto: boolean;
  include3DModel: boolean;
  selected3DAssetIds: string[];
}

export interface EquipmentPublishedSnapshot {
  version: number;
  publishedAt: string;
  publishedBy: string;
  appName: string;
  shortName: string;
  subtitle?: string;
  description: string;
  accentColor: string;
  themeColor?: string;
  iconUrl?: string;
  bannerImageUrl?: string;
  publicationSections: EquipmentPublicationSections;
  sectionOrder: EquipmentPublicationFieldKey[];
  selectedEquipmentData: ScopedEquipmentDataSelection;
  selectedContentIds: string[];
  allowedComponentIds: string[];
  allowedAttachmentIds: string[];
  selectedGalleryIds: string[];
  externalLinks: AppExternalLinkItem[];
  enabledSections: AppModuleSectionId[];
  model3DLibraryConfig?: AppModel3DLibraryConfig;
  equipment: EquipmentModel | null;
  categories: TechnicalCategory[];
  contents: TrainingContent[];
  allowedFileNames: string[];
}

export interface ScopedAppPackage {
  id: string;
  publicationCode: string; // Ex.: APP_EX5600_001
  slug: string;
  scopeType: ScopedAppType;
  targetId: string;
  targetLabel: string;
  ownerId?: string;
  ownerRole?: UserRole;
  appName: string;
  shortName: string;
  subtitle?: string;
  description: string;
  accentColor: string;
  themeColor?: string;
  iconUrl?: string;
  bannerImageUrl?: string;
  selectedContentIds?: string[];
  selectedEquipmentData?: ScopedEquipmentDataSelection;
  publicationSections?: EquipmentPublicationSections;
  sectionOrder?: EquipmentPublicationFieldKey[];
  allowedComponentIds?: string[];
  allowedAttachmentIds?: string[];
  selectedGalleryIds?: string[];
  allowedUserIds?: string[];
  enabledSections?: AppModuleSectionId[];
  externalLinks?: AppExternalLinkItem[];
  model3DLibraryConfig?: AppModel3DLibraryConfig;
  version: number;
  publishedVersion?: number;
  publishedAt?: string;
  lastEditedAt?: string;
  publicationStatus?: PublicationStatus;
  hasUnpublishedChanges?: boolean;
  publishedSnapshot?: EquipmentPublishedSnapshot | null;
  published: boolean;
  accessMode: AppAccessMode;
  allowedRoles: Array<UserRole | 'visitor'>;
  expiresAt?: string;
  accessCount: number;
  lastAccessedAt?: string;
  librarySyncVersion?: string;
  shareUrl: string;
  qrCodeImage: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicVisitorAppSummary {
  id: string;
  slug: string;
  publicationCode?: string;
  scopeType: ScopedAppType;
  targetId: string;
  targetLabel: string;
  appName: string;
  shortName: string;
  subtitle?: string;
  description: string;
  accentColor?: string;
  themeColor?: string;
  iconUrl?: string;
  bannerImageUrl?: string;
  accessMode: AppAccessMode;
  version: number;
  createdBy?: string;
  ownerRole?: UserRole;
  updatedAt?: string;
}

export interface IsolatedAppBundle {
  app: ScopedAppPackage;
  equipment: EquipmentModel | null;
  categories: TechnicalCategory[];
  contents: TrainingContent[];
  appScopeToken: string;
  serverTime: string;
}

export type LibraryLifecycleStatus =
  | 'initializing'
  | 'connecting_github'
  | 'syncing'
  | 'loaded'
  | 'offline_cache'
  | 'connection_error'
  | 'auth_error'
  | 'read_error'
  | 'sync_failed';

export type LibraryDataOrigin =
  | 'GitHub'
  | 'Cache Local'
  | 'Cache Offline IndexedDB'
  | 'Padrão Inicial'
  | 'Memória Temporária';

export interface LibraryCounts {
  equipment: number;
  components: number;
  trainings: number;
  documents: number;
  categories: number;
}

export interface LibraryGitHubState {
  configured: boolean;
  status: 'connected' | 'not_configured' | 'auth_error' | 'read_error' | 'connection_error';
  owner?: string;
  repo?: string;
  branch?: string;
  commitSha?: string | null;
  error?: string;
  code?: string;
}
