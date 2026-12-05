import { PlatformPricingTier } from '@/lib/cms/types';

export const DEFAULT_PRICING_TIERS: PlatformPricingTier[] = [
  {
    id: 'tier-starter',
    name: 'Starter',
    price: '$29',
    period: '/month',
    description: 'Ideal for boutique rental shops, beach stands, and independent operators.',
    badge: '',
    features: [
      'Up to 15 active bicycles',
      'Online reservation portal',
      'Walk-in counter POS dispatch & returns',
      'Automated minute-by-minute rate tiers',
      'Customer phone & registration lookup',
      'Standard email support',
    ],
    ctaText: 'Start Free 14-Day Trial',
    ctaHref: '/signup',
    highlighted: false,
  },
  {
    id: 'tier-pro',
    name: 'Professional',
    price: '$79',
    period: '/month',
    description: 'Engineered for busy rental stations, multi-staff shops, and campus mobility fleets.',
    badge: 'Most Popular',
    features: [
      'Up to 60 active bicycles',
      'Anti-conflict atomic reservation locks',
      'Wear-balancing rotation engine',
      'Workshop maintenance tickets & checklists',
      'Spare parts & refreshment inventory POS',
      'Daily cashier shift closeout & drawer audit',
      'Role-based staff permissions (RBAC)',
      'Priority support',
    ],
    ctaText: 'Start Free 14-Day Trial',
    ctaHref: '/signup',
    highlighted: true,
  },
  {
    id: 'tier-fleet',
    name: 'Fleet & Multi-Station',
    price: '$179',
    period: '/month',
    description: 'For large commercial fleets, municipal networks, and multi-location operators.',
    badge: 'High Capacity',
    features: [
      'Unlimited active bicycles',
      'Multi-station branch inventory transfers',
      'Custom safety guideline waivers',
      'Advanced financial reporting & exports',
      'Financial privacy cashier masking mode',
      'Custom domain setup support',
      'Dedicated onboarding specialist',
      '99.9% uptime SLA',
    ],
    ctaText: 'Contact Fleet Sales',
    ctaHref: '/contact',
    highlighted: false,
  },
];

export const DEFAULT_PRICING_FAQS: { id: string; question: string; answer: string }[] = [
  {
    id: 'faq-1',
    question: 'Does Cycleflow charge a percentage commission on my rentals?',
    answer:
      'Never. Unlike travel booking marketplaces that take 15% to 25% of your rental gross, Cycleflow is 100% flat subscription software. You keep every single dollar or shilling your fleet earns.',
  },
  {
    id: 'faq-2',
    question: 'Can I change my plan during seasonal high or low periods?',
    answer:
      'Yes. You can upgrade or downgrade your subscription at any time directly from your organization settings. Your billing automatically prorates without penalties.',
  },
  {
    id: 'faq-3',
    question: 'What specialized hardware do I need to purchase?',
    answer:
      'None! Cycleflow is cloud-native and responsive. You can run counter checkouts on an iPad, Android tablet, laptop, or smartphone using any standard web browser.',
  },
  {
    id: 'faq-4',
    question: 'How does the 14-day free trial work?',
    answer:
      'You get full access to all features for 14 days without entering a credit card. You can register your fleet, test online bookings, and train your staff before deciding on a plan.',
  },
  {
    id: 'faq-5',
    question: 'Can I import my existing bikes and customer database?',
    answer:
      'Yes. Our team can help you batch import your fleet serial numbers, frame specifications, and customer phone records seamlessly.',
  },
];
