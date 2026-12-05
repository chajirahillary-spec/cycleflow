export interface PublicWebsiteSettings {
  isActive: boolean;
  comingSoonTitle?: string;
  comingSoonMessage?: string;
  launchDate?: string;
  contactEmail?: string;
  contactPhone?: string;
  allowAdminPreview?: boolean;
  lastUpdatedBy?: string;
  updatedAt?: string;
  activatedAt?: string;
  activatedBy?: string;
  deactivatedAt?: string;
  deactivatedBy?: string;
}

// ── COMMON & SHARED CMS TYPES ──────────────────────────────────────────────────

export type GalleryPlacement =
  | 'home_hero'
  | 'about_hero'
  | 'rides_hero'
  | 'events_hero'
  | 'gallery_hero'
  | 'blog_hero'
  | 'general'
  | 'gallery_only';

export type HeroContrastMode = 'auto' | 'medium' | 'high';

export type CmsPageKey =
  | 'home'
  | 'about'
  | 'rides'
  | 'events'
  | 'navigation'
  | 'footer'
  | 'gallery'
  | 'blog'
  | 'settings'
  | 'notFound'
  | 'platform_nav'
  | 'platform_footer'
  | 'platform_about'
  | 'platform_features'
  | 'platform_pricing'
  | 'platform_contact'
  | 'platform_blog'
  | 'platform_landing';

export type FontSizeToken = 'default' | 'xs' | 'sm' | 'base' | 'lg' | 'xl' | '2xl' | '3xl' | 'hero';
export type FontWeightToken = 'default' | 'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold';
export type TextAlignToken = 'default' | 'left' | 'center' | 'right';
export type LineHeightToken = 'default' | 'tight' | 'snug' | 'normal' | 'relaxed';
export type HeadingTagToken = 'default' | 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span';
export type PaddingToken = 'default' | 'compact' | 'standard' | 'spacious';
export type ObjectFitToken = 'cover' | 'contain';
export type ImageAspectToken = 'default' | 'video' | 'wide' | 'standard' | 'square' | 'portrait';

export interface ElementStyleOverride {
  fontSize?: FontSizeToken;
  fontWeight?: FontWeightToken;
  textAlign?: TextAlignToken;
  color?: string;
  lineHeight?: LineHeightToken;
  headingTag?: HeadingTagToken;
  visible?: boolean;
}

export interface ButtonStyleOverride {
  variant?: 'default' | 'primary' | 'secondary' | 'outline' | 'ghost';
  target?: '_self' | '_blank';
  visible?: boolean;
}

export interface ImageDisplayMeta {
  alt?: string;
  caption?: string;
  focalPoint?: string;
  objectFit?: ObjectFitToken;
  aspectRatio?: ImageAspectToken;
}

export interface SectionLayoutConfig {
  visible?: boolean;
  backgroundColor?: string;
  backgroundImage?: string;
  backgroundOverlayOpacity?: number;
  paddingY?: PaddingToken;
  textAlign?: TextAlignToken;
  layoutVariant?: 'grid' | 'carousel' | 'list';
  displayCount?: number;
}

export interface CustomPromoSectionItem {
  id: string;
  badge?: string;
  heading: string;
  description: string;
  ctaText?: string;
  ctaLink?: string;
  image?: string;
  backgroundColor?: string;
  visible?: boolean;
}

export interface BaseCmsPageExtensions {
  styles?: Record<string, ElementStyleOverride>;
  buttonStyles?: Record<string, ButtonStyleOverride>;
  imageMeta?: Record<string, ImageDisplayMeta>;
  sectionOrder?: string[];
  sectionConfigs?: Record<string, SectionLayoutConfig>;
  customSections?: CustomPromoSectionItem[];
}

export interface HeroSlideItem {
  id: string;
  image: string;
  alt: string;
  title: string;
  subtitle: string;
  focalPoint?: string;
  contrastMode?: HeroContrastMode;
  luminance?: number;
}

export interface StatItem {
  value: string;
  label: string;
  sublabel?: string;
}

export type BikeSpecField =
  | 'gears'
  | 'suspension'
  | 'wheelSize'
  | 'frameMaterial'
  | 'brakeType'
  | 'rate'
  | 'status';

export interface FeaturedFleetConfig {
  enabled: boolean;
  heading: string;
  badge: string;
  description: string;
  selectionStrategy: 'automatic' | 'manual' | 'hybrid';
  displayCount: number;
  manualBikeIds: string[];
  visibleSpecs: BikeSpecField[];
  cardCtaText: string;
  cardCtaTarget?: 'details' | 'reserve';
  layoutVariant?: 'grid' | 'carousel';
  imageAspectRatio?: 'standard' | 'widescreen';
}

export interface BikeFleetItem {
  id: string;
  name: string;
  type: string;
  hourlyRate: string;
  dailyRate: string;
  image: string;
  features: string[];
  description: string;
  terrainBadge?: string;
}

export interface SignatureRouteItem {
  id: string;
  title: string;
  gradeBadge: string;
  distance: string;
  elevation: string;
  surface: string;
  image: string;
  description: string;
}

export interface EthosPillarItem {
  id: string;
  icon: string;
  title: string;
  description: string;
}

export interface GalleryItem {
  id: string;
  image: string;
  title: string;
  category: string;
  span?: string;
}

export interface EgertonHomePageContent {
  heroBadge: string;
  heroHeadline: string;
  heroDescription: string;
  heroPrimaryCtaText: string;
  heroPrimaryCtaLink: string;
  heroSecondaryCtaText: string;
  heroSecondaryCtaLink: string;
  heroSlides: HeroSlideItem[];

  liveStats: {
    stat1Value: string;
    stat1Label: string;
    stat2Value: string;
    stat2Label: string;
    stat3Value: string;
    stat3Label: string;
  };

  fleetBadge: string;
  fleetHeading: string;
  fleetDescription: string;
  fleetItems: BikeFleetItem[];
  featuredFleet?: FeaturedFleetConfig;

  routesBadge: string;
  routesHeading: string;
  routesDescription: string;
  routesItems: SignatureRouteItem[];

  ethosBadge: string;
  ethosHeading: string;
  ethosDescription: string;
  ethosPillars: EthosPillarItem[];

  galleryBadge: string;
  galleryHeading: string;
  galleryDescription: string;
  galleryItems: GalleryItem[];

  dispatchHeading: string;
  dispatchQuote: string;
  dispatchCtaText: string;
  dispatchCtaLink: string;

  // Active Dispatch Stamp Card
  dispatchCardTitle?: string;
  dispatchCardBadge?: string;
  dispatchStationsLabel?: string;
  dispatchStationsValue?: string;
  dispatchHoursLabel?: string;
  dispatchHoursValue?: string;
  dispatchSafetyLabel?: string;
  dispatchSafetyValue?: string;
  dispatchButtonText?: string;
  dispatchButtonUrl?: string;

  // Student Club Quick Facts
  quickFactsTitle?: string;
  quickFact1Label?: string;
  quickFact1Value?: string;
  quickFact2Label?: string;
  quickFact2Value?: string;
  quickFact3Label?: string;
  quickFact3Value?: string;
  quickFact4Label?: string;
  quickFact4Value?: string;

  // Extended Visual Edit labels & metadata
  routesAllLinkText?: string;
  routesAllLinkUrl?: string;
  routeDossierButtonText?: string;
  routeModalScheduleHeading?: string;
  routeModalScheduleBody?: string;
  routeModalReserveButtonText?: string;
  routeModalReserveButtonUrl?: string;
  liveFleetBadgeSuffix?: string;
  ethosShowIcon?: boolean;
  styles?: Record<string, ElementStyleOverride>;
  buttonStyles?: Record<string, ButtonStyleOverride>;
  imageMeta?: Record<string, ImageDisplayMeta>;
  sectionOrder?: string[];
  sectionConfigs?: Record<string, SectionLayoutConfig>;
  customSections?: CustomPromoSectionItem[];

  // Section Visibility & Layout Toggles
  showHeroSection?: boolean;
  showStatsSection?: boolean;
  showFleetSection?: boolean;
  showRoutesSection?: boolean;
  showEthosSection?: boolean;
  showActivitiesSection?: boolean;
  showCommunitySection?: boolean;
  showGallerySection?: boolean;
  showGalleryPreview?: boolean;
  showDispatchBanner?: boolean;
  heroSecondaryCtaVisible?: boolean;
  seoTitle?: string;
  seoDescription?: string;

  updatedAt?: string;
  updatedBy?: string;
}

// ── 2. ABOUT PAGE CMS DATA MODEL ──────────────────────────────────────────────

export interface LeadershipTeamMember {
  id: string;
  name: string;
  role: string;
  course: string;
  desc: string;
  focus: string;
  image: string;
  badgeColor?: string;
  visible?: boolean;
}

export interface ValuePillarItem {
  id: string;
  icon: string;
  title: string;
  description: string;
}

export interface EgertonAboutPageContent extends BaseCmsPageExtensions {
  heroBadge: string;
  heroHeadline: string;
  heroSubtitle: string;
  heroBackgroundImage: string;
  heroSlides?: HeroSlideItem[];
  heroFocalPoint?: string;
  heroContrastMode?: HeroContrastMode;
  estBadge?: string;
  heroStats: {
    stat1: string;
    stat2: string;
    stat3: string;
  };

  originTag: string;
  originHeading: string;
  originQuote: string;
  originParagraph1: string;
  originParagraph2: string;
  originParagraph3: string;
  originImage: string;
  pillarPill1?: string;
  pillarPill2?: string;
  pillarPill3?: string;

  pillarsHeading: string;
  pillarsDescription: string;
  pillarsRefBadge?: string;
  pillars: ValuePillarItem[];
  originImageCaption?: string;
  originImageBadge?: string;

  teamBadge?: string;
  teamHeading: string;
  teamDescription: string;
  teamMembers: LeadershipTeamMember[];

  safetyBadge?: string;
  safetyHeading: string;
  safetyDescription: string;
  safetyPoints: string[];
  safetyDispatchTitle?: string;
  safetyDispatchText?: string;
  safetyDeskTitle?: string;
  safetyDeskPhone?: string;

  ctaBadge?: string;
  ctaHeading: string;
  ctaDescription: string;
  ctaButtonText: string;
  ctaButtonLink: string;
  ctaSecondaryButtonText?: string;
  ctaSecondaryButtonLink?: string;

  updatedAt?: string;
  updatedBy?: string;
}

// ── 3. RIDES & ADVENTURES CMS DATA MODEL ──────────────────────────────────────

export interface RideDossierItem {
  id: string;
  gradeKey: 'grade-a' | 'grade-b' | 'grade-c';
  gradeBadge: string;
  gradeBadgeBg: string;
  gradeBadgeText: string;
  distance: string;
  elevation: string;
  location: string;
  title: string;
  description: string;
  surfaceSummary: string;
  surfacePcts: { label: string; pct: number; colorClass: string }[];
  kit: string[];
  schedule: string;
  image: string;
  alt: string;
  logistics: string[];
  visible?: boolean;
}

export interface EgertonRidesPageContent extends BaseCmsPageExtensions {
  heroBadge: string;
  heroHeadline: string;
  heroDescription: string;
  heroBackgroundImage: string;
  heroSlides?: HeroSlideItem[];
  heroFocalPoint?: string;
  heroContrastMode?: HeroContrastMode;

  statusCardHeading?: string;
  statusBadge: string;
  fieldStatusLabel: string;
  weekendGroupLabel?: string;
  weekendRidersCount: string;
  riftAltitudeLabel?: string;
  riftAltitude: string;
  statusCardCtaText?: string;

  cultureBadge?: string;
  cultureHeading: string;
  cultureDescription: string;
  filterAllLabel?: string;
  filterGradeALabel?: string;
  filterGradeBLabel?: string;
  filterGradeCLabel?: string;

  rides: RideDossierItem[];

  dispatchBadge?: string;
  dispatchHeading: string;
  dispatchDescription: string;
  dispatchCtaText: string;
  dispatchCtaLink: string;
  dispatchSecondaryCtaText?: string;
  dispatchSecondaryCtaLink?: string;

  updatedAt?: string;
  updatedBy?: string;
}

// ── 4. ACTIVITIES & EVENTS CMS DATA MODEL ─────────────────────────────────────

export interface EventItem {
  id: string;
  title: string;
  category: 'Group Rides' | 'Workshops' | 'Social & Outreach' | 'Special Event';
  date: string;
  time: string;
  distance: string;
  elevation?: string;
  difficulty: string;
  pace: string;
  description: string;
  image: string;
  logistics: string;
  spotsLeft: number;
  badgeBg?: string;
  badgeText?: string;
  visible?: boolean;
}

export interface WeeklyCadenceItem {
  id: string;
  day: string;
  title: string;
  time: string;
  location: string;
  pace: string;
  description: string;
  icon: string;
}

export interface EgertonEventsPageContent extends BaseCmsPageExtensions {
  heroBadge: string;
  heroHeadline: string;
  heroDescription: string;
  heroBackgroundImage: string;
  heroSlides?: HeroSlideItem[];
  heroFocalPoint?: string;
  heroContrastMode?: HeroContrastMode;
  heroPrimaryBtnText?: string;
  heroSecondaryBtnText?: string;

  nextRideStatus: string;
  nextRideDate: string;
  registeredCount: string;

  marqueeBadge: string;
  marqueeTitle: string;
  marqueeDate: string;
  marqueeLocation: string;
  marqueeDistance: string;
  marqueeElevation: string;
  marqueeDescription: string;
  marqueeImage: string;
  marqueeActivities: string[];
  marqueeRsvpText?: string;
  marqueeCalendarText?: string;

  eventsListBadge?: string;
  eventsListHeading: string;
  eventsListDescription: string;
  events: EventItem[];

  weeklyCadenceBadge?: string;
  weeklyCadenceHeading: string;
  weeklyCadenceDescription: string;
  weeklyCadence: WeeklyCadenceItem[];

  highlightsHeading: string;
  treesPlantedMetric: string;
  ladiesClinicMetric: string;

  pitchRideHeading: string;
  pitchRideDescription: string;
  pitchRideButtonText: string;
  protocolHeading?: string;
  protocolSteps?: { title: string; description: string }[];

  updatedAt?: string;
  updatedBy?: string;
}

// ── 5. NAVIGATION CMS DATA MODEL ──────────────────────────────────────────────

export interface NavSubLinkItem {
  id?: string;
  label: string;
  description?: string;
  href: string;
  target?: '_self' | '_blank';
  isVisible?: boolean;
}

export interface NavLinkItem {
  id?: string;
  label: string;
  href: string;
  badge?: string;
  isVisible?: boolean;
  target?: '_self' | '_blank';
  order?: number;
  children?: NavSubLinkItem[];
}

export interface EgertonNavContent extends BaseCmsPageExtensions {
  brandTitle: string;
  brandSubtitle: string;
  logoUrl?: string;
  alternateLogoUrl?: string;
  mobileLogoUrl?: string;
  links: NavLinkItem[];
  primaryCtaText: string;
  primaryCtaShortText?: string;
  primaryCtaLink: string;
  primaryCtaVisible?: boolean;
  secondaryCtaText?: string;
  secondaryCtaLink?: string;
  secondaryCtaVisible?: boolean;
  mobileBarPrimaryText?: string;
  mobileBarPrimaryLink?: string;
  mobileBarSecondaryText?: string;
  mobileBarSecondaryLink?: string;
  mobileBarVisible?: boolean;
  drawerStationTitle?: string;
  stationHoursText?: string;
  announcementActive?: boolean;
  announcementText?: string;
  announcementTimeText?: string;
  announcementLink?: string;
  supportPhone?: string;
  updatedAt?: string;
  updatedBy?: string;
}

// ── 6. FOOTER CMS DATA MODEL ──────────────────────────────────────────────────

export interface FooterLinkItem {
  label: string;
  href: string;
  target?: '_self' | '_blank';
}

export interface FooterColumn {
  title: string;
  links: FooterLinkItem[];
}

export interface SocialLinkItem {
  id: string;
  platform: 'instagram' | 'whatsapp' | 'twitter' | 'facebook' | 'youtube' | 'strava' | 'website' | string;
  label: string;
  href: string;
  isVisible?: boolean;
}

export interface EgertonFooterContent extends BaseCmsPageExtensions {
  brandTitle?: string;
  brandSubtitle?: string;
  footerLogoUrl?: string;
  brandQuote: string;
  topBannerVisible?: boolean;
  topBannerBadge?: string;
  topBannerNotice?: string;
  topBannerButtonText?: string;
  topBannerButtonLink?: string;
  locationAddress?: string;
  locationCoordinates?: string;
  stationHours?: string;
  dispatchEyebrow?: string;
  dispatchTitle: string;
  dispatchDescription: string;
  dispatchButtonText?: string;
  dispatchButtonLink?: string;
  emergencyCampusLabel?: string;
  emergencyContactCampus: string;
  emergencyMedicalLabel?: string;
  emergencyContactMedical: string;
  whatsappHotline: string;
  columns: FooterColumn[];
  socialLinks?: SocialLinkItem[];
  copyrightText: string;
  bottomLinks?: FooterLinkItem[];
  updatedAt?: string;
  updatedBy?: string;
}

// ── 7. GALLERY CMS DATA MODEL ─────────────────────────────────────────────────

export interface GalleryMediaItem {
  id: string;
  title: string;
  caption: string;
  category: 'Expeditions' | 'Campus Life' | 'Heritage' | 'Events' | 'Workshops' | 'Portraits' | string;
  imageUrl: string;
  thumbnailUrl?: string;
  storagePath?: string;
  altText?: string;
  photographer?: string;
  location?: string;
  width?: number;
  height?: number;
  luminance?: number;
  focalPoint?: string;
  placements?: GalleryPlacement[];
  aspectRatio?: 'landscape' | 'portrait' | 'square' | 'wide';
  featured?: boolean;
  isPublished: boolean;
  order?: number;
  fileSizeBytes?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface EgertonGalleryPageContent extends BaseCmsPageExtensions {
  heroBadge: string;
  heroHeadline: string;
  heroDescription: string;
  heroCoverImage: string;
  heroSlides?: HeroSlideItem[];
  heroFocalPoint?: string;
  heroContrastMode?: HeroContrastMode;
  statsFramesLabel?: string;
  statsCategoriesLabel?: string;
  statsLightboxLabel?: string;
  searchPlaceholder?: string;
  categories: string[];
  items: GalleryMediaItem[];
  submissionsBadge?: string;
  submissionsHeading?: string;
  submissionsDescription?: string;
  submissionsPrimaryText?: string;
  submissionsPrimaryLink?: string;
  submissionsSecondaryText?: string;
  submissionsSecondaryLink?: string;
  updatedAt?: string;
  updatedBy?: string;
}

// ── 8. BLOG CMS DATA MODEL ────────────────────────────────────────────────────

export type BlogPostType = 'Story' | 'Blog';
export type BlogArticleTemplate = 'default' | 'field-report' | 'guide';

export interface BlogPostDraftContent {
  title?: string;
  subtitle?: string;
  excerpt?: string;
  content?: string;
  coverImage?: string;
  coverImageAlt?: string;
  category?: string;
  authorName?: string;
  authorRole?: string;
  authorAvatar?: string;
  tags?: string[];
  seoTitle?: string;
  seoDescription?: string;
  updatedAt?: string;
}

export interface BlogPostItem {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  excerpt: string;
  content: string; // Structured editorial narrative with markdown / rich-text formatting
  coverImage: string;
  coverImageAlt?: string;
  category: 'Trail Guides' | 'Club News' | 'Maintenance' | 'Community' | 'Rider Stories' | string;
  authorName: string;
  authorRole: string;
  authorAvatar?: string;
  publishDate: string;
  readTime: string;
  isFeatured?: boolean;
  status: 'published' | 'draft' | 'scheduled';
  scheduledDate?: string;
  tags?: string[];
  seoTitle?: string;
  seoDescription?: string;
  ogImageUrl?: string;
  postType?: BlogPostType;
  template?: BlogArticleTemplate;
  hasDraftChanges?: boolean;
  draftContent?: BlogPostDraftContent;
  updatedAt?: string;
}

export interface EgertonBlogPageContent extends BaseCmsPageExtensions {
  heroBadge: string;
  heroHeadline: string;
  heroDescription: string;
  heroBackgroundImage?: string;
  heroSlides?: HeroSlideItem[];
  heroFocalPoint?: string;
  heroContrastMode?: HeroContrastMode;
  searchPlaceholder?: string;
  featuredBadgeText?: string;
  featuredCtaText?: string;
  listHeading?: string;
  detailAuthorBioText?: string;
  detailRelatedHeading?: string;
  detailRelatedSubheading?: string;
  detailRelatedAllText?: string;
  detailBackButtonText?: string;
  newsletterBadge?: string;
  newsletterHeading?: string;
  newsletterDescription?: string;
  newsletterPlaceholder?: string;
  newsletterButtonText?: string;
  newsletterVisible?: boolean;
  categories: string[];
  posts: BlogPostItem[];
  updatedAt?: string;
  updatedBy?: string;
}

// ── 9. BRANDING & SEO SETTINGS MODEL ──────────────────────────────────────────

export interface EgertonSettingsContent extends BaseCmsPageExtensions {
  brandTitle?: string;
  brandSubtitle?: string;
  primaryLogoUrl: string;
  alternateLogoUrl?: string;
  mobileLogoUrl?: string;
  faviconUrl?: string;
  ogImageUrl?: string;
  metaTitle: string;
  metaDescription: string;
  metaKeywords: string[];
  canonicalUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  whatsappNumber?: string;
  primaryColor?: string;
  secondaryColor?: string;
  updatedAt?: string;
  updatedBy?: string;
}

// ── 10. 404 / STAGING / PLATFORM SAAS MARKETING MODELS ────────────────────────

export interface EgertonNotFoundContent extends BaseCmsPageExtensions {
  badge: string;
  headline: string;
  description: string;
  primaryButtonText: string;
  primaryButtonUrl: string;
  secondaryButtonText: string;
  secondaryButtonUrl: string;
  portalButtonText: string;
  portalButtonUrl: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PlatformFeatureCard {
  id: string;
  category?: string;
  title: string;
  description: string;
  bullets?: string[];
  icon?: string;
  badge?: string;
}

export interface PlatformPricingTier {
  id: string;
  name: string;
  price: string;
  period: string;
  description: string;
  badge?: string | null;
  features: string[];
  ctaText: string;
  ctaHref: string;
  highlighted?: boolean;
}

export interface PlatformMarketingPageContent extends BaseCmsPageExtensions {
  heroBadge: string;
  heroHeadline: string;
  heroDescription: string;
  heroPrimaryCtaText?: string;
  heroPrimaryCtaLink?: string;
  heroSecondaryCtaText?: string;
  heroSecondaryCtaLink?: string;
  heroImage?: string;
  section1Heading?: string;
  section1Description?: string;
  section1Body?: string[];
  section1Bullets?: string[];
  cards?: PlatformFeatureCard[];
  tiers?: PlatformPricingTier[];
  faqs?: { id: string; question: string; answer: string }[];
  calloutHeading?: string;
  calloutDescription?: string;
  calloutButtonText?: string;
  calloutButtonLink?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactLocation?: string;
  contactHours?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PlatformNavContent extends BaseCmsPageExtensions {
  brandName: string;
  brandTag: string;
  logoUrl?: string;
  links: NavLinkItem[];
  loginText: string;
  loginHref: string;
  ctaText: string;
  ctaHref: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PlatformFooterContent extends BaseCmsPageExtensions {
  brandName: string;
  logoUrl?: string;
  description: string;
  contactEmail: string;
  locationText: string;
  columns: FooterColumn[];
  copyrightText: string;
  bottomNote?: string;
  updatedAt?: string;
  updatedBy?: string;
}

// ── UNIFIED CMS DOCUMENT MAP ──────────────────────────────────────────────────

export interface EgertonCmsDocMap {
  home: EgertonHomePageContent;
  about: EgertonAboutPageContent;
  rides: EgertonRidesPageContent;
  events: EgertonEventsPageContent;
  navigation: EgertonNavContent;
  footer: EgertonFooterContent;
  gallery: EgertonGalleryPageContent;
  blog: EgertonBlogPageContent;
  settings: EgertonSettingsContent;
  notFound: EgertonNotFoundContent;
  platform_nav: PlatformNavContent;
  platform_footer: PlatformFooterContent;
  platform_about: PlatformMarketingPageContent;
  platform_features: PlatformMarketingPageContent;
  platform_pricing: PlatformMarketingPageContent;
  platform_contact: PlatformMarketingPageContent;
  platform_blog: PlatformMarketingPageContent;
  platform_landing: PlatformMarketingPageContent;
}

export type WithDraft<T> = T & {
  _draft?: Partial<T>;
  _hasDraft?: boolean;
  _publishedAt?: string;
};
